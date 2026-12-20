use std::{
    collections::{HashMap, VecDeque},
    net::{IpAddr, SocketAddr},
    sync::{
        Arc, Mutex,
        atomic::{AtomicU64, Ordering},
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use axum::{
    Json,
    extract::{ConnectInfo, Request, State},
    http::{HeaderMap, HeaderName, HeaderValue, Method, StatusCode, header},
    middleware::Next,
    response::{IntoResponse, Response},
};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::{
    auth::{get_authenticated_user, require_admin},
    error::AppError,
    handlers::audit::log_security_event,
    models::AuthUser,
    state::AppState,
};

pub const CLIENT_SIG_COOKIE: &str = "postal_client_sig";
pub const CLIENT_TOKEN_HEADER: &str = "x-client-token";
pub const REQUESTED_WITH_HEADER: &str = "x-requested-with";
pub const REQUEST_TS_HEADER: &str = "x-request-ts";
pub const REQUEST_NONCE_HEADER: &str = "x-request-nonce";
pub const REQUEST_SIG_HEADER: &str = "x-request-sig";
pub const EXPECTED_REQUESTED_WITH: &str = "PostalFleetApp";

const CLIENT_TOKEN_TTL_SECS: u64 = 60 * 30; // 30 minutes
const REQUEST_TS_SKEW_SECS: u64 = 120; // ±2 minutes clock skew tolerance
const NONCE_REPLAY_WINDOW: Duration = Duration::from_secs(180);
const MAX_CONCURRENT_API_PER_IP: usize = 16;
const STRIKE_WINDOW: Duration = Duration::from_secs(15 * 60); // 15 minutes
const FIRST_BAN_DURATION: Duration = Duration::from_secs(5 * 60); // 5 minutes
const REPEAT_BAN_DURATION: Duration = Duration::from_secs(15 * 60); // 15 minutes
const HONEYPOT_BAN_DURATION: Duration = Duration::from_secs(15 * 60); // 15 minutes
const MAX_URI_LEN: usize = 2048;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum RateBucket {
    GlobalApi,
    PublicMap,
    ContractPdf,
    GeometryWrite,
    Handshake,
    Auth,
    Backoffice,
}

impl RateBucket {
    fn limits(self) -> (usize, Duration, usize, Duration) {
        // (max_per_window, window, max_burst, burst_window)
        match self {
            RateBucket::GlobalApi => (240, Duration::from_secs(60), 60, Duration::from_secs(5)),
            RateBucket::PublicMap => (45, Duration::from_secs(60), 15, Duration::from_secs(5)),
            RateBucket::ContractPdf => (15, Duration::from_secs(60), 5, Duration::from_secs(5)),
            RateBucket::GeometryWrite => (40, Duration::from_secs(60), 15, Duration::from_secs(5)),
            RateBucket::Handshake => (20, Duration::from_secs(60), 6, Duration::from_secs(5)),
            RateBucket::Auth => (20, Duration::from_secs(60), 8, Duration::from_secs(5)),
            RateBucket::Backoffice => (180, Duration::from_secs(60), 40, Duration::from_secs(5)),
        }
    }

    fn as_str(self) -> &'static str {
        match self {
            RateBucket::GlobalApi => "GLOBAL_API",
            RateBucket::PublicMap => "PUBLIC_MAP",
            RateBucket::ContractPdf => "CONTRACT_PDF",
            RateBucket::GeometryWrite => "GEOMETRY_WRITE",
            RateBucket::Handshake => "HANDSHAKE",
            RateBucket::Auth => "AUTH",
            RateBucket::Backoffice => "BACKOFFICE",
        }
    }
}

#[derive(Debug, Clone)]
struct BanRecord {
    until: Instant,
    reason: String,
    offense_count: u32,
}

#[derive(Default)]
struct GuardInner {
    requests: HashMap<(String, RateBucket), VecDeque<Instant>>,
    strikes: HashMap<String, VecDeque<Instant>>,
    bans: HashMap<String, BanRecord>,
    audit_dedup: HashMap<String, Instant>,
    seen_nonces: HashMap<String, Instant>,
    inflight_per_ip: HashMap<String, usize>,
}

struct InflightSlotGuard {
    inner: Arc<Mutex<GuardInner>>,
    ip: String,
}

impl Drop for InflightSlotGuard {
    fn drop(&mut self) {
        if let Ok(mut guard) = self.inner.lock()
            && let Some(cnt) = guard.inflight_per_ip.get_mut(&self.ip)
        {
            if *cnt <= 1 {
                guard.inflight_per_ip.remove(&self.ip);
            } else {
                *cnt -= 1;
            }
        }
    }
}

#[derive(Clone)]
pub struct SecurityGuard {
    secret: Arc<[u8; 32]>,
    trust_proxy: bool,
    inner: Arc<Mutex<GuardInner>>,
    blocked_rate_limit: Arc<AtomicU64>,
    blocked_bot: Arc<AtomicU64>,
    blocked_waf: Arc<AtomicU64>,
    blocked_honeypot: Arc<AtomicU64>,
    blocked_token: Arc<AtomicU64>,
    blocked_replay: Arc<AtomicU64>,
    blocked_concurrency: Arc<AtomicU64>,
}

impl SecurityGuard {
    pub fn from_env() -> Self {
        let secret_bytes = match std::env::var("SECURITY_SECRET") {
            Ok(s) if s.len() >= 16 => sha256(s.as_bytes()),
            _ => {
                let mut key = [0u8; 32];
                rand::thread_rng().fill_bytes(&mut key);
                key
            }
        };
        let trust_proxy = std::env::var("TRUST_PROXY")
            .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
            .unwrap_or(false);

        Self {
            secret: Arc::new(secret_bytes),
            trust_proxy,
            inner: Arc::new(Mutex::new(GuardInner::default())),
            blocked_rate_limit: Arc::new(AtomicU64::new(0)),
            blocked_bot: Arc::new(AtomicU64::new(0)),
            blocked_waf: Arc::new(AtomicU64::new(0)),
            blocked_honeypot: Arc::new(AtomicU64::new(0)),
            blocked_token: Arc::new(AtomicU64::new(0)),
            blocked_replay: Arc::new(AtomicU64::new(0)),
            blocked_concurrency: Arc::new(AtomicU64::new(0)),
        }
    }

    pub fn trust_proxy(&self) -> bool {
        self.trust_proxy
    }

    pub fn is_banned(&self, ip: &str) -> Option<(u64, String)> {
        let Ok(mut guard) = self.inner.lock() else {
            return None;
        };
        let now = Instant::now();
        if let Some(rec) = guard.bans.get(ip) {
            if rec.until > now {
                let remaining = rec.until.duration_since(now).as_secs().max(1);
                return Some((remaining, rec.reason.clone()));
            }
            guard.bans.remove(ip);
        }
        None
    }

    pub fn check_rate_limit(&self, ip: &str, bucket: RateBucket) -> Result<(), u64> {
        let (max_win, win_dur, max_burst, burst_dur) = bucket.limits();
        let Ok(mut guard) = self.inner.lock() else {
            return Ok(());
        };
        let now = Instant::now();

        if guard.requests.len() > 4_000 {
            guard.requests.retain(|_, q| {
                while let Some(front) = q.front() {
                    if now.duration_since(*front) > Duration::from_secs(120) {
                        q.pop_front();
                    } else {
                        break;
                    }
                }
                !q.is_empty()
            });
        }

        let q = guard.requests.entry((ip.to_string(), bucket)).or_default();
        while let Some(front) = q.front() {
            if now.duration_since(*front) >= win_dur {
                q.pop_front();
            } else {
                break;
            }
        }

        let burst_count = q
            .iter()
            .rev()
            .take_while(|t| now.duration_since(**t) < burst_dur)
            .count();

        if q.len() >= max_win || burst_count >= max_burst {
            let retry_after = if burst_count >= max_burst {
                burst_dur.as_secs().max(2)
            } else {
                q.front()
                    .map(|oldest| {
                        win_dur
                            .saturating_sub(now.duration_since(*oldest))
                            .as_secs()
                            .max(1)
                    })
                    .unwrap_or(10)
            };
            self.blocked_rate_limit.fetch_add(1, Ordering::Relaxed);
            return Err(retry_after);
        }

        q.push_back(now);
        Ok(())
    }

    /// Record a suspicious strike; returns `Some(ban_secs)` if the IP crossed the ban threshold.
    pub fn record_strike(&self, ip: &str, reason: &str, immediate_ban: bool) -> Option<u64> {
        let Ok(mut guard) = self.inner.lock() else {
            return None;
        };
        let now = Instant::now();

        if guard.strikes.len() > 4_000 {
            guard.strikes.retain(|_, q| {
                while let Some(front) = q.front() {
                    if now.duration_since(*front) > STRIKE_WINDOW {
                        q.pop_front();
                    } else {
                        break;
                    }
                }
                !q.is_empty()
            });
        }

        let strike_count = {
            let q = guard.strikes.entry(ip.to_string()).or_default();
            while let Some(front) = q.front() {
                if now.duration_since(*front) > STRIKE_WINDOW {
                    q.pop_front();
                } else {
                    break;
                }
            }
            q.push_back(now);
            q.len()
        };

        let prev_offenses = guard.bans.get(ip).map(|b| b.offense_count).unwrap_or(0);

        if immediate_ban || strike_count >= 4 {
            let dur = if immediate_ban {
                HONEYPOT_BAN_DURATION
            } else if prev_offenses >= 1 {
                REPEAT_BAN_DURATION
            } else {
                FIRST_BAN_DURATION
            };
            guard.bans.insert(
                ip.to_string(),
                BanRecord {
                    until: now + dur,
                    reason: reason.to_string(),
                    offense_count: prev_offenses + 1,
                },
            );
            guard.strikes.remove(ip);
            return Some(dur.as_secs());
        }

        None
    }

    /// Deduplicates security audit writes so an attacker cannot flood the audit_logs table.
    pub fn should_log_audit(&self, dedup_key: &str) -> bool {
        let Ok(mut guard) = self.inner.lock() else {
            return false;
        };
        let now = Instant::now();
        if guard.audit_dedup.len() > 2_000 {
            guard
                .audit_dedup
                .retain(|_, ts| now.duration_since(*ts) < Duration::from_secs(120));
        }
        if let Some(prev) = guard.audit_dedup.get(dedup_key)
            && now.duration_since(*prev) < Duration::from_secs(60)
        {
            return false;
        }
        guard.audit_dedup.insert(dedup_key.to_string(), now);
        true
    }

    pub fn mint_client_token(&self, ip: &str, user_agent: &str) -> (String, u64) {
        let now = unix_now();
        let exp = now + CLIENT_TOKEN_TTL_SECS;
        let mut nonce = [0u8; 8];
        rand::thread_rng().fill_bytes(&mut nonce);
        let nonce_hex = hex::encode(nonce);
        let ua_fp = ua_fingerprint(user_agent);
        let msg = format!("{exp}.{nonce_hex}.{ip}.{ua_fp}");
        let sig = hex::encode(&hmac_sha256(self.secret.as_ref(), msg.as_bytes())[..16]);
        (format!("{exp}.{nonce_hex}.{sig}"), CLIENT_TOKEN_TTL_SECS)
    }

    pub fn verify_client_token(&self, token: &str, ip: &str, user_agent: &str) -> bool {
        let mut parts = token.split('.');
        let (Some(exp_str), Some(nonce_hex), Some(sig_hex), None) =
            (parts.next(), parts.next(), parts.next(), parts.next())
        else {
            return false;
        };
        let Ok(exp) = exp_str.parse::<u64>() else {
            return false;
        };
        if exp < unix_now() || nonce_hex.len() != 16 || sig_hex.len() != 32 {
            return false;
        }
        let Ok(provided_sig) = hex::decode(sig_hex) else {
            return false;
        };
        let ua_fp = ua_fingerprint(user_agent);
        let msg = format!("{exp}.{nonce_hex}.{ip}.{ua_fp}");
        let expected = hmac_sha256(self.secret.as_ref(), msg.as_bytes());
        constant_time_eq(&provided_sig, &expected[..16])
    }

    /// Derives the ephemeral per-token HMAC-SHA256 signing key (hex) issued to the browser
    /// during `/api/security/handshake` for per-request anti-replay signing.
    pub fn derive_signing_key_hex(&self, token: &str) -> String {
        let input = format!("reqsig:{token}");
        hex::encode(hmac_sha256(self.secret.as_ref(), input.as_bytes()))
    }

    /// Verifies per-request timestamp freshness, one-time nonce uniqueness, and HMAC-SHA256 signature.
    pub fn verify_signed_request(
        &self,
        token: &str,
        ip: &str,
        method: &str,
        path: &str,
        ts_str: &str,
        nonce: &str,
        sig_hex: &str,
    ) -> Result<(), &'static str> {
        let ts = ts_str.parse::<u64>().map_err(|_| "INVALID_TS")?;
        let now = unix_now();
        if now.abs_diff(ts) > REQUEST_TS_SKEW_SECS {
            return Err("EXPIRED_TS");
        }
        if nonce.len() < 12
            || nonce.len() > 64
            || !nonce.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        {
            return Err("INVALID_NONCE");
        }
        if sig_hex.len() != 64 {
            return Err("INVALID_SIG_LEN");
        }
        let provided_sig = hex::decode(sig_hex).map_err(|_| "INVALID_SIG_HEX")?;

        let signing_key = self.derive_signing_key_hex(token);
        let canonical = format!("{method}:{path}:{ts_str}:{nonce}");
        let expected = hmac_sha256(signing_key.as_bytes(), canonical.as_bytes());
        if !constant_time_eq(&provided_sig, &expected) {
            return Err("SIG_MISMATCH");
        }

        // Enforce one-time nonce replay cache
        let Ok(mut guard) = self.inner.lock() else {
            return Ok(());
        };
        let inst_now = Instant::now();
        if guard.seen_nonces.len() > 8_000 {
            guard
                .seen_nonces
                .retain(|_, seen| inst_now.duration_since(*seen) < NONCE_REPLAY_WINDOW);
        }
        let nonce_key = format!("{ip}:{nonce}");
        if let Some(prev) = guard.seen_nonces.get(&nonce_key)
            && inst_now.duration_since(*prev) < NONCE_REPLAY_WINDOW
        {
            return Err("REPLAYED_NONCE");
        }
        guard.seen_nonces.insert(nonce_key, inst_now);
        Ok(())
    }

    fn acquire_inflight(&self, ip: &str) -> Result<InflightSlotGuard, ()> {
        let Ok(mut guard) = self.inner.lock() else {
            return Ok(InflightSlotGuard {
                inner: self.inner.clone(),
                ip: ip.to_string(),
            });
        };
        let current = guard.inflight_per_ip.get(ip).copied().unwrap_or(0);
        if current >= MAX_CONCURRENT_API_PER_IP {
            self.blocked_concurrency.fetch_add(1, Ordering::Relaxed);
            return Err(());
        }
        guard.inflight_per_ip.insert(ip.to_string(), current + 1);
        Ok(InflightSlotGuard {
            inner: self.inner.clone(),
            ip: ip.to_string(),
        })
    }

    pub fn unban_ip(&self, ip: &str) -> bool {
        let Ok(mut guard) = self.inner.lock() else {
            return false;
        };
        guard.strikes.remove(ip);
        guard.bans.remove(ip).is_some()
    }

    pub fn snapshot(&self) -> SecurityStatusSnapshot {
        let now = Instant::now();
        let mut active_bans = Vec::new();
        if let Ok(mut guard) = self.inner.lock() {
            guard.bans.retain(|_, rec| rec.until > now);
            for (ip, rec) in &guard.bans {
                active_bans.push(ActiveBanInfo {
                    ip: ip.clone(),
                    reason: rec.reason.clone(),
                    remaining_secs: rec.until.duration_since(now).as_secs(),
                    offense_count: rec.offense_count,
                });
            }
        }
        active_bans.sort_by(|a, b| b.remaining_secs.cmp(&a.remaining_secs));

        SecurityStatusSnapshot {
            trust_proxy: self.trust_proxy,
            blocked_rate_limit: self.blocked_rate_limit.load(Ordering::Relaxed),
            blocked_bot: self.blocked_bot.load(Ordering::Relaxed),
            blocked_waf: self.blocked_waf.load(Ordering::Relaxed),
            blocked_honeypot: self.blocked_honeypot.load(Ordering::Relaxed),
            blocked_token: self.blocked_token.load(Ordering::Relaxed),
            blocked_replay: self.blocked_replay.load(Ordering::Relaxed),
            blocked_concurrency: self.blocked_concurrency.load(Ordering::Relaxed),
            active_bans,
        }
    }
}

#[derive(Debug, Serialize)]
pub struct ActiveBanInfo {
    pub ip: String,
    pub reason: String,
    pub remaining_secs: u64,
    pub offense_count: u32,
}

#[derive(Debug, Serialize)]
pub struct SecurityStatusSnapshot {
    pub trust_proxy: bool,
    pub blocked_rate_limit: u64,
    pub blocked_bot: u64,
    pub blocked_waf: u64,
    pub blocked_honeypot: u64,
    pub blocked_token: u64,
    pub blocked_replay: u64,
    pub blocked_concurrency: u64,
    pub active_bans: Vec<ActiveBanInfo>,
}

fn unix_now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn ua_fingerprint(ua: &str) -> String {
    hex::encode(&sha256(ua.trim().as_bytes())[..8])
}

pub fn extract_client_ip(
    headers: &HeaderMap,
    connect_ip: Option<IpAddr>,
    trust_proxy: bool,
) -> String {
    if trust_proxy {
        if let Some(ip) = headers
            .get("x-forwarded-for")
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.split(',').next())
            .map(str::trim)
            .filter(|s| !s.is_empty() && s.len() <= 64)
        {
            return ip.to_string();
        }
        if let Some(ip) = headers
            .get("x-real-ip")
            .and_then(|v| v.to_str().ok())
            .map(str::trim)
            .filter(|s| !s.is_empty() && s.len() <= 64)
        {
            return ip.to_string();
        }
    }
    connect_ip
        .map(|ip| ip.to_string())
        .unwrap_or_else(|| "127.0.0.1".to_string())
}

fn extract_cookie(headers: &HeaderMap, name: &str) -> Option<String> {
    let cookie_header = headers.get(header::COOKIE)?.to_str().ok()?;
    let prefix = format!("{name}=");
    for part in cookie_header.split(';') {
        let trimmed = part.trim();
        if let Some(val) = trimmed.strip_prefix(&prefix)
            && !val.is_empty()
        {
            return Some(val.to_string());
        }
    }
    None
}

fn is_https(headers: &HeaderMap) -> bool {
    if std::env::var("COOKIE_SECURE")
        .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
        .unwrap_or(false)
    {
        return true;
    }
    headers
        .get("x-forwarded-proto")
        .and_then(|v| v.to_str().ok())
        .map(|v| {
            v.split(',')
                .next()
                .map(|p| p.trim().eq_ignore_ascii_case("https"))
                .unwrap_or(false)
        })
        .unwrap_or(false)
}

fn build_client_sig_cookie(token: &str, max_age_secs: u64, secure: bool) -> HeaderValue {
    let secure_attr = if secure { "; Secure" } else { "" };
    let val = format!(
        "{CLIENT_SIG_COOKIE}={token}; HttpOnly; SameSite=Strict; Path=/; Max-Age={max_age_secs}{secure_attr}"
    );
    HeaderValue::from_str(&val).expect("valid client sig cookie header")
}

/// Detects known automated HTTP scrapers, CLI dump tools, headless browsers, and vulnerability scanners.
pub fn is_blocked_user_agent(ua: &str) -> Option<&'static str> {
    let trimmed = ua.trim();
    if trimmed.is_empty() {
        return Some("EMPTY_USER_AGENT");
    }
    let lower = trimmed.to_ascii_lowercase();
    const BLOCKED_SIGNATURES: &[&str] = &[
        "curl/",
        "wget/",
        "python-requests",
        "python-urllib",
        "httpx/",
        "aiohttp/",
        "scrapy",
        "go-http-client",
        "java/",
        "libwww-perl",
        "okhttp/",
        "node-fetch",
        "undici",
        "axios/",
        "postmanruntime",
        "insomnia/",
        "httpie/",
        "headlesschrome",
        "phantomjs",
        "selenium",
        "playwright",
        "puppeteer",
        "sqlmap",
        "nikto",
        "nmap",
        "dirbuster",
        "gobuster",
        "ffuf",
        "nuclei",
        "burpsuite",
        "zgrab",
        "masscan",
        "httrack",
        "webcopier",
        "teleport",
        "offline explorer",
        "k6/",
        "wrk/",
        "apachebench",
        "vegeta",
        "locust",
        "jmeter",
        "feroxbuster",
        "katana/",
        "httprobe",
        "dalfox",
        "colly",
        "mechanize",
        "resty/",
        "got/",
        "superagent",
        "libcurl",
        "pycurl",
        "aria2/",
        "zaproxy",
        "acunetix",
        "nessus",
        "openvas",
    ];
    for sig in BLOCKED_SIGNATURES {
        if lower.contains(sig) {
            return Some(sig);
        }
    }
    None
}

/// Detects common scanner / honeypot trap paths.
pub fn is_honeypot_path(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    const HONEYPOT_EXACT_OR_PREFIX: &[&str] = &[
        "/.env",
        "/.git",
        "/.svn",
        "/.htaccess",
        "/wp-admin",
        "/wp-login.php",
        "/wp-content",
        "/xmlrpc.php",
        "/phpmyadmin",
        "/pma",
        "/admin.php",
        "/config.json",
        "/config.php",
        "/backup.sql",
        "/dump.sql",
        "/database.sql",
        "/actuator",
        "/swagger",
        "/api-docs",
        "/graphql",
        "/server-status",
        "/api/internal/export-all",
        "/api/v1/dump",
        "/api/export/all",
    ];
    HONEYPOT_EXACT_OR_PREFIX
        .iter()
        .any(|p| lower == *p || lower.starts_with(&format!("{p}/")))
}

/// Lightweight WAF inspection against path traversal, SQLi probes, and XSS probes in URI.
pub fn detect_intrusion_uri(raw_uri: &str) -> Option<&'static str> {
    if raw_uri.len() > MAX_URI_LEN {
        return Some("OVERSIZED_URI");
    }
    let lower = raw_uri.to_ascii_lowercase();
    const PATTERNS: &[(&str, &str)] = &[
        ("../", "PATH_TRAVERSAL"),
        ("..\\", "PATH_TRAVERSAL"),
        ("%2e%2e", "PATH_TRAVERSAL"),
        ("%252e", "PATH_TRAVERSAL"),
        ("%00", "NULL_BYTE"),
        ("union%20select", "SQLI_PROBE"),
        ("union+select", "SQLI_PROBE"),
        ("union select", "SQLI_PROBE"),
        ("information_schema", "SQLI_PROBE"),
        ("pg_sleep", "SQLI_PROBE"),
        ("waitfor%20delay", "SQLI_PROBE"),
        ("waitfor+delay", "SQLI_PROBE"),
        ("benchmark(", "SQLI_PROBE"),
        ("sleep(", "SQLI_PROBE"),
        ("'%20or%201=1", "SQLI_PROBE"),
        ("'+or+1=1", "SQLI_PROBE"),
        ("' or 1=1", "SQLI_PROBE"),
        ("' or '1'='1", "SQLI_PROBE"),
        ("<script", "XSS_PROBE"),
        ("%3cscript", "XSS_PROBE"),
        ("javascript:", "XSS_PROBE"),
        ("onerror=", "XSS_PROBE"),
        ("onload=", "XSS_PROBE"),
    ];
    for (needle, label) in PATTERNS {
        if lower.contains(needle) {
            return Some(label);
        }
    }
    None
}

fn origin_host_matches(headers: &HeaderMap) -> bool {
    let Some(host) = headers
        .get(header::HOST)
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    else {
        return true;
    };

    let extract_authority = |raw: &str| -> Option<String> {
        let after_scheme = raw.split_once("://").map(|(_, rest)| rest)?;
        let auth = after_scheme.split('/').next()?;
        Some(auth.to_ascii_lowercase())
    };

    let host_lower = host.to_ascii_lowercase();

    if let Some(origin) = headers.get(header::ORIGIN).and_then(|v| v.to_str().ok()) {
        if origin == "null" {
            return false;
        }
        if let Some(origin_auth) = extract_authority(origin) {
            // Allow local Vite dev proxy (localhost:5173 -> 127.0.0.1:3000) while blocking external domains
            let both_local = is_local_authority(&origin_auth) && is_local_authority(&host_lower);
            if origin_auth != host_lower && !both_local {
                return false;
            }
        }
    }

    if let Some(referer) = headers.get(header::REFERER).and_then(|v| v.to_str().ok())
        && let Some(ref_auth) = extract_authority(referer)
    {
        let both_local = is_local_authority(&ref_auth) && is_local_authority(&host_lower);
        if ref_auth != host_lower && !both_local {
            return false;
        }
    }

    true
}

fn is_local_authority(auth: &str) -> bool {
    let host_only = auth.split(':').next().unwrap_or(auth);
    matches!(host_only, "localhost" | "127.0.0.1" | "[::1]")
}

fn classify_api_bucket(path: &str) -> RateBucket {
    if path.starts_with("/api/backoffice/") {
        RateBucket::Backoffice
    } else if path.starts_with("/api/auth/") {
        RateBucket::Auth
    } else if path == "/api/security/handshake" {
        RateBucket::Handshake
    } else if path == "/api/map/route-geometry" {
        RateBucket::GeometryWrite
    } else if path.starts_with("/api/contracts/") && path.ends_with("/pdf") {
        RateBucket::ContractPdf
    } else {
        RateBucket::PublicMap
    }
}

fn apply_security_headers(headers: &mut HeaderMap, path: &str, secure_transport: bool) {
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(
        header::X_FRAME_OPTIONS,
        HeaderValue::from_static("SAMEORIGIN"),
    );
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("strict-origin-when-cross-origin"),
    );
    headers.insert(
        HeaderName::from_static("permissions-policy"),
        HeaderValue::from_static("camera=(), microphone=(), geolocation=(), payment=()"),
    );
    headers.insert(
        HeaderName::from_static("cross-origin-resource-policy"),
        HeaderValue::from_static("same-origin"),
    );
    headers.insert(
        HeaderName::from_static("cross-origin-opener-policy"),
        HeaderValue::from_static("same-origin"),
    );
    headers.insert(
        HeaderName::from_static("x-dns-prefetch-control"),
        HeaderValue::from_static("off"),
    );
    headers.insert(
        HeaderName::from_static("x-permitted-cross-domain-policies"),
        HeaderValue::from_static("none"),
    );
    if secure_transport {
        headers.insert(
            header::STRICT_TRANSPORT_SECURITY,
            HeaderValue::from_static("max-age=31536000; includeSubDomains"),
        );
    }

    if path.starts_with("/api/") {
        headers.insert(
            HeaderName::from_static("x-robots-tag"),
            HeaderValue::from_static("noindex, nofollow, noarchive, nosnippet"),
        );
    }

    let is_pdf_endpoint = path.starts_with("/api/contracts/") && path.ends_with("/pdf");
    if (path.starts_with("/api/auth/")
        || path.starts_with("/api/backoffice/")
        || path.starts_with("/api/security/")
        || path.starts_with("/api/map/")
        || path.starts_with("/api/contracts/"))
        && !is_pdf_endpoint
    {
        headers.insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static("no-store, no-cache, must-revalidate, private"),
        );
    }

    // Strict CSP on HTML responses tuned for MapLibre GL WebGL workers, OpenFreeMap tiles, and OSRM
    if !path.starts_with("/api/") && !path.starts_with("/assets/") {
        headers.insert(
            header::CONTENT_SECURITY_POLICY,
            HeaderValue::from_static(
                "default-src 'self'; \
                 script-src 'self'; \
                 style-src 'self' 'unsafe-inline'; \
                 img-src 'self' data: blob:; \
                 font-src 'self' data:; \
                 worker-src 'self' blob:; \
                 connect-src 'self' https://tiles.openfreemap.org https://*.openfreemap.org https://router.project-osrm.org; \
                 frame-ancestors 'self'; \
                 base-uri 'self'; \
                 form-action 'self'; \
                 object-src 'none'",
            ),
        );
        if path.starts_with("/backoffice") {
            headers.insert(
                HeaderName::from_static("x-robots-tag"),
                HeaderValue::from_static("noindex, nofollow, noarchive"),
            );
        }
    }
}

fn json_error_response(
    status: StatusCode,
    message: &str,
    retry_after: Option<u64>,
    path: &str,
    secure_transport: bool,
) -> Response {
    let mut res = (status, Json(json!({ "error": message }))).into_response();
    if let Some(secs) = retry_after
        && let Ok(val) = HeaderValue::from_str(&secs.to_string())
    {
        res.headers_mut().insert(header::RETRY_AFTER, val);
    }
    apply_security_headers(res.headers_mut(), path, secure_transport);
    res
}

/// Primary Defense-in-Depth middleware protecting all routes against:
/// 1. IP auto-bans & tiered sliding-window/burst rate limiting
/// 2. Honeypot scanner traps (instant IP ban)
/// 3. URI intrusion payload probes (SQLi, Path Traversal, XSS)
/// 4. Automated scraper / CLI tool User-Agent blocking
/// 5. Cross-site / cross-origin API hotlinking & CSRF
/// 6. Signed ephemeral client token + HttpOnly cookie verification on public data APIs
pub async fn security_guard_middleware(
    State(state): State<AppState>,
    request: Request,
    next: Next,
) -> Response {
    let path = request.uri().path().to_string();
    let raw_uri = request.uri().to_string();
    let method = request.method().clone();
    let secure_transport = is_https(request.headers());
    let connect_ip = request
        .extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .map(|ci| ci.0.ip());
    let ip = extract_client_ip(
        request.headers(),
        connect_ip,
        state.security.trust_proxy(),
    );
    let user_agent = request
        .headers()
        .get(header::USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();

    // 1. Check active IP auto-ban first (always enforce on API & traps)
    if let Some((remaining, reason)) = state.security.is_banned(&ip) {
        tracing::warn!(%ip, %path, %reason, remaining, "Blocked banned IP");
        return json_error_response(
            StatusCode::TOO_MANY_REQUESTS,
            &format!(
                "IP ของคุณถูกระงับการใช้งานชั่วคราวเนื่องจากตรวจพบพฤติกรรมผิดปกติ กรุณารอ {remaining} วินาที"
            ),
            Some(remaining),
            &path,
            secure_transport,
        );
    }

    // 2. Honeypot trap check -> instant 15-minute IP ban + audit log
    if is_honeypot_path(&path) {
        state.security.blocked_honeypot.fetch_add(1, Ordering::Relaxed);
        let ban_secs = state
            .security
            .record_strike(&ip, &format!("HONEYPOT:{path}"), true)
            .unwrap_or(HONEYPOT_BAN_DURATION.as_secs());
        tracing::warn!(%ip, %path, %user_agent, "Honeypot trap triggered — IP banned");
        if state.security.should_log_audit(&format!("HONEYPOT:{ip}")) {
            let db = state.db.clone();
            let ip_c = ip.clone();
            let path_c = path.clone();
            let ua_c = user_agent.clone();
            tokio::spawn(async move {
                log_security_event(
                    &db,
                    "HONEYPOT_TRAP",
                    &ip_c,
                    &format!("ตรวจพบการสแกน/ดักข้อมูลที่พาธกับดัก {path_c} — ระงับ IP ชั่วคราว {ban_secs} วินาที"),
                    Some(json!({ "ip": ip_c, "path": path_c, "user_agent": ua_c, "ban_secs": ban_secs })),
                )
                .await;
            });
        }
        return json_error_response(
            StatusCode::FORBIDDEN,
            "Access denied",
            Some(ban_secs),
            &path,
            secure_transport,
        );
    }

    // 3. WAF-lite URI intrusion probe check
    if let Some(rule) = detect_intrusion_uri(&raw_uri) {
        state.security.blocked_waf.fetch_add(1, Ordering::Relaxed);
        let ban_secs = state
            .security
            .record_strike(&ip, &format!("WAF:{rule}"), false);
        tracing::warn!(%ip, %path, %rule, "Blocked intrusion payload probe");
        if state.security.should_log_audit(&format!("WAF:{ip}:{rule}")) {
            let db = state.db.clone();
            let ip_c = ip.clone();
            let path_c = path.clone();
            let ua_c = user_agent.clone();
            tokio::spawn(async move {
                log_security_event(
                    &db,
                    "SECURITY_BLOCK",
                    &ip_c,
                    &format!("สกัดกั้นรูปแบบคำขอต้องสงสัย ({rule}) ที่ {path_c}"),
                    Some(json!({ "ip": ip_c, "rule": rule, "path": path_c, "user_agent": ua_c, "banned_secs": ban_secs })),
                )
                .await;
            });
        }
        return json_error_response(
            StatusCode::FORBIDDEN,
            "คำขอถูกปฏิเสธเนื่องจากพบรูปแบบข้อมูลที่ไม่ปลอดภัย",
            ban_secs,
            &path,
            secure_transport,
        );
    }

    // 4. API-specific anti-scraping, anti-bot, anti-replay, CSRF, concurrency & rate-limit enforcement
    let mut _inflight_guard: Option<InflightSlotGuard> = None;
    if path.starts_with("/api/") {
        let is_pdf_download =
            method == Method::GET && path.starts_with("/api/contracts/") && path.ends_with("/pdf");

        // 4a. Block known scraping/CLI/load-testing/scanner User-Agents
        if let Some(sig) = is_blocked_user_agent(&user_agent) {
            state.security.blocked_bot.fetch_add(1, Ordering::Relaxed);
            let ban_secs = state
                .security
                .record_strike(&ip, &format!("BOT_UA:{sig}"), false);
            tracing::warn!(%ip, %path, %sig, "Blocked automated client User-Agent");
            if state.security.should_log_audit(&format!("BOT:{ip}:{sig}")) {
                let db = state.db.clone();
                let ip_c = ip.clone();
                let path_c = path.clone();
                let ua_c = user_agent.clone();
                tokio::spawn(async move {
                    log_security_event(
                        &db,
                        "SECURITY_BLOCK",
                        &ip_c,
                        &format!("บล็อกเครื่องมือดึงข้อมูลอัตโนมัติ/สคริปต์ ({sig}) ที่ {path_c}"),
                        Some(json!({ "ip": ip_c, "signature": sig, "path": path_c, "user_agent": ua_c, "banned_secs": ban_secs })),
                    )
                    .await;
                });
            }
            return json_error_response(
                StatusCode::FORBIDDEN,
                "ไม่อนุญาตให้เข้าถึง API ด้วยเครื่องมืออัตโนมัติหรือสคริปต์ดึงข้อมูล",
                ban_secs,
                &path,
                secure_transport,
            );
        }

        // 4b. Block flagged headless automation environment header from frontend sensor
        if request
            .headers()
            .get("x-client-env")
            .and_then(|v| v.to_str().ok())
            .map(|v| v.eq_ignore_ascii_case("automated"))
            .unwrap_or(false)
        {
            state.security.blocked_bot.fetch_add(1, Ordering::Relaxed);
            let ban_secs = state
                .security
                .record_strike(&ip, "HEADLESS_BROWSER", false);
            return json_error_response(
                StatusCode::FORBIDDEN,
                "ตรวจพบสภาพแวดล้อมบราวเซอร์อัตโนมัติ ไม่อนุญาตให้ดึงข้อมูล",
                ban_secs,
                &path,
                secure_transport,
            );
        }

        // 4c. Block direct browser address-bar navigation to JSON API endpoints
        if !is_pdf_download {
            let is_doc_nav = request
                .headers()
                .get("sec-fetch-mode")
                .and_then(|v| v.to_str().ok())
                .map(|v| v.eq_ignore_ascii_case("navigate"))
                .unwrap_or(false)
                || request
                    .headers()
                    .get("sec-fetch-dest")
                    .and_then(|v| v.to_str().ok())
                    .map(|v| v.eq_ignore_ascii_case("document"))
                    .unwrap_or(false);
            if is_doc_nav {
                state.security.blocked_token.fetch_add(1, Ordering::Relaxed);
                return json_error_response(
                    StatusCode::FORBIDDEN,
                    "ไม่อนุญาตให้เปิดดูข้อมูล API โดยตรงผ่านแถบที่อยู่เบราว์เซอร์",
                    None,
                    &path,
                    secure_transport,
                );
            }
        }

        // 4d. Cross-site / Cross-origin & CSRF protection on ALL API requests
        if let Some(sec_fetch_site) = request
            .headers()
            .get("sec-fetch-site")
            .and_then(|v| v.to_str().ok())
            && sec_fetch_site.eq_ignore_ascii_case("cross-site")
        {
            state.security.blocked_token.fetch_add(1, Ordering::Relaxed);
            return json_error_response(
                StatusCode::FORBIDDEN,
                "ไม่อนุญาตให้ส่งคำขอข้ามโดเมน (Cross-site request blocked)",
                None,
                &path,
                secure_transport,
            );
        }

        if !origin_host_matches(request.headers()) {
            state.security.blocked_token.fetch_add(1, Ordering::Relaxed);
            return json_error_response(
                StatusCode::FORBIDDEN,
                "Origin หรือ Referer ไม่ตรงกับโดเมนของระบบ",
                None,
                &path,
                secure_transport,
            );
        }

        let xrw_ok = request
            .headers()
            .get(REQUESTED_WITH_HEADER)
            .and_then(|v| v.to_str().ok())
            .map(|v| v == EXPECTED_REQUESTED_WITH)
            .unwrap_or(false);

        if matches!(
            method,
            Method::POST | Method::PUT | Method::DELETE | Method::PATCH
        ) && !xrw_ok
        {
            state.security.blocked_token.fetch_add(1, Ordering::Relaxed);
            return json_error_response(
                StatusCode::FORBIDDEN,
                "คำขอเปลี่ยนแปลงข้อมูลต้องส่งผ่านแอปพลิเคชันของระบบเท่านั้น",
                None,
                &path,
                secure_transport,
            );
        }

        // 4e. Global aggregate + per-bucket Sliding-Window & Burst Rate Limiting
        if let Err(retry_after) = state.security.check_rate_limit(&ip, RateBucket::GlobalApi) {
            let ban_secs = state
                .security
                .record_strike(&ip, "RATE_LIMIT:GLOBAL_API", false);
            return json_error_response(
                StatusCode::TOO_MANY_REQUESTS,
                "ตรวจพบการยิงคำขอรวมถี่เกินกำหนด กรุณารอสักครู่แล้วลองใหม่อีกครั้ง",
                Some(ban_secs.unwrap_or(retry_after)),
                &path,
                secure_transport,
            );
        }

        let bucket = classify_api_bucket(&path);
        if let Err(retry_after) = state.security.check_rate_limit(&ip, bucket) {
            let ban_secs = state
                .security
                .record_strike(&ip, &format!("RATE_LIMIT:{}", bucket.as_str()), false);
            tracing::warn!(%ip, %path, bucket = bucket.as_str(), retry_after, "Rate limit exceeded");
            if state
                .security
                .should_log_audit(&format!("RATE:{ip}:{}", bucket.as_str()))
            {
                let db = state.db.clone();
                let ip_c = ip.clone();
                let path_c = path.clone();
                let b_str = bucket.as_str().to_string();
                tokio::spawn(async move {
                    log_security_event(
                        &db,
                        if ban_secs.is_some() {
                            "RATE_LIMIT_BAN"
                        } else {
                            "SECURITY_BLOCK"
                        },
                        &ip_c,
                        &format!(
                            "ตรวจพบการยิงคำขอถี่เกินกำหนด ({b_str}) ที่ {path_c}{}",
                            ban_secs
                                .map(|s| format!(" — ระงับ IP ชั่วคราว {s} วินาที"))
                                .unwrap_or_default()
                        ),
                        Some(json!({ "ip": ip_c, "bucket": b_str, "path": path_c, "retry_after": retry_after, "ban_secs": ban_secs })),
                    )
                    .await;
                });
            }
            return json_error_response(
                StatusCode::TOO_MANY_REQUESTS,
                "ส่งคำขอถี่เกินกำหนด กรุณารอสักครู่แล้วลองใหม่อีกครั้ง",
                Some(ban_secs.unwrap_or(retry_after)),
                &path,
                secure_transport,
            );
        }

        // 4f. Per-IP concurrent in-flight API connection cap (blocks parallel flooders)
        match state.security.acquire_inflight(&ip) {
            Ok(slot) => {
                _inflight_guard = Some(slot);
            }
            Err(()) => {
                let ban_secs = state
                    .security
                    .record_strike(&ip, "CONCURRENCY_FLOOD", false);
                tracing::warn!(%ip, %path, "Blocked excessive concurrent API requests");
                return json_error_response(
                    StatusCode::TOO_MANY_REQUESTS,
                    "มีการเชื่อมต่อ API พร้อมกันมากเกินกำหนด กรุณารอสักครู่",
                    Some(ban_secs.unwrap_or(5)),
                    &path,
                    secure_transport,
                );
            }
        }

        // 4g. Require signed client handshake attestation + per-request anti-replay HMAC
        //     on public data endpoints (prevents direct scraping & scripted API replay)
        let is_public_data_api =
            path.starts_with("/api/map/") || path.starts_with("/api/contracts/");
        if is_public_data_api {
            let cookie_tok = extract_cookie(request.headers(), CLIENT_SIG_COOKIE);

            if is_pdf_download {
                let valid_cookie = cookie_tok
                    .as_deref()
                    .map(|t| state.security.verify_client_token(t, &ip, &user_agent))
                    .unwrap_or(false);
                let has_valid_session = if valid_cookie {
                    false
                } else {
                    get_authenticated_user(&state.db, request.headers())
                        .await
                        .is_ok()
                };
                if !valid_cookie && !has_valid_session {
                    state.security.blocked_token.fetch_add(1, Ordering::Relaxed);
                    return json_error_response(
                        StatusCode::FORBIDDEN,
                        "กรุณาเปิดดูไฟล์เอกสารสัญญาผ่านหน้าเว็บไซต์ของระบบเท่านั้น",
                        None,
                        &path,
                        secure_transport,
                    );
                }
            } else {
                let header_tok = request
                    .headers()
                    .get(CLIENT_TOKEN_HEADER)
                    .and_then(|v| v.to_str().ok());

                let token_ok = match (header_tok, cookie_tok.as_deref()) {
                    (Some(ht), Some(ct)) => {
                        constant_time_eq(ht.as_bytes(), ct.as_bytes())
                            && state.security.verify_client_token(ht, &ip, &user_agent)
                    }
                    _ => false,
                };
                let has_valid_session = if !xrw_ok || token_ok {
                    false
                } else {
                    get_authenticated_user(&state.db, request.headers())
                        .await
                        .is_ok()
                };

                if !xrw_ok || (!token_ok && !has_valid_session) {
                    state.security.blocked_token.fetch_add(1, Ordering::Relaxed);
                    let ban_secs = state
                        .security
                        .record_strike(&ip, "MISSING_OR_INVALID_CLIENT_TOKEN", false);
                    return json_error_response(
                        StatusCode::FORBIDDEN,
                        "ไม่สามารถยืนยันตัวตนเบราว์เซอร์ได้ (กรุณารีเฟรชหน้าเว็บ)",
                        ban_secs,
                        &path,
                        secure_transport,
                    );
                }

                // When authenticated via public handshake token (not Backoffice session),
                // enforce per-request HMAC-SHA256 signature + nonce anti-replay verification.
                if token_ok && let Some(ht) = header_tok {
                    let ts_hdr = request
                        .headers()
                        .get(REQUEST_TS_HEADER)
                        .and_then(|v| v.to_str().ok())
                        .unwrap_or("");
                    let nonce_hdr = request
                        .headers()
                        .get(REQUEST_NONCE_HEADER)
                        .and_then(|v| v.to_str().ok())
                        .unwrap_or("");
                    let sig_hdr = request
                        .headers()
                        .get(REQUEST_SIG_HEADER)
                        .and_then(|v| v.to_str().ok())
                        .unwrap_or("");

                    if let Err(reason) = state.security.verify_signed_request(
                        ht,
                        &ip,
                        method.as_str(),
                        &path,
                        ts_hdr,
                        nonce_hdr,
                        sig_hdr,
                    ) {
                        state.security.blocked_replay.fetch_add(1, Ordering::Relaxed);
                        let ban_secs = state
                            .security
                            .record_strike(&ip, &format!("REPLAY_SIG:{reason}"), false);
                        tracing::warn!(%ip, %path, reason, "Blocked invalid/replayed API request signature");
                        return json_error_response(
                            StatusCode::FORBIDDEN,
                            "ลายเซ็นคำขอไม่ถูกต้องหรือถูกส่งซ้ำ (กรุณารีเฟรชหน้าเว็บ)",
                            ban_secs,
                            &path,
                            secure_transport,
                        );
                    }
                }
            }
        }
    }

    let mut response = next.run(request).await;
    apply_security_headers(response.headers_mut(), &path, secure_transport);
    response
}

/// Issues a short-lived signed browser attestation token + HttpOnly SameSite=Strict cookie.
pub async fn client_handshake(
    State(state): State<AppState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, AppError> {
    let xrw_ok = headers
        .get(REQUESTED_WITH_HEADER)
        .and_then(|v| v.to_str().ok())
        .map(|v| v == EXPECTED_REQUESTED_WITH)
        .unwrap_or(false);

    if !xrw_ok {
        return Err(AppError::Forbidden(
            "Handshake requires browser application header".to_string(),
        ));
    }

    let ip = extract_client_ip(&headers, Some(addr.ip()), state.security.trust_proxy());
    let ua = headers
        .get(header::USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");

    let (token, expires_in) = state.security.mint_client_token(&ip, ua);
    let signing_key = state.security.derive_signing_key_hex(&token);
    let cookie = build_client_sig_cookie(&token, expires_in, is_https(&headers));

    Ok((
        StatusCode::OK,
        [(header::SET_COOKIE, cookie)],
        Json(json!({
            "token": token,
            "signing_key": signing_key,
            "expires_in": expires_in
        })),
    ))
}

/// Serves strict robots.txt to instruct well-behaved crawlers not to index API or Backoffice routes.
pub async fn robots_txt() -> impl IntoResponse {
    (
        StatusCode::OK,
        [(header::CONTENT_TYPE, "text/plain; charset=utf-8")],
        "User-agent: *\nDisallow: /api/\nDisallow: /backoffice/\n",
    )
}

/// Admin-only live security shield snapshot (counters + active temporary IP bans).
pub async fn get_security_status(
    State(state): State<AppState>,
    axum::Extension(user): axum::Extension<AuthUser>,
) -> Result<Json<SecurityStatusSnapshot>, AppError> {
    require_admin(&user)?;
    Ok(Json(state.security.snapshot()))
}

#[derive(Debug, Deserialize)]
pub struct UnbanIpPayload {
    pub ip: String,
}

/// Admin-only manual IP unban endpoint.
pub async fn unban_ip(
    State(state): State<AppState>,
    axum::Extension(user): axum::Extension<AuthUser>,
    Json(payload): Json<UnbanIpPayload>,
) -> Result<Json<serde_json::Value>, AppError> {
    require_admin(&user)?;
    let ip = payload.ip.trim();
    if ip.is_empty() || ip.len() > 64 {
        return Err(AppError::BadRequest("รูปแบบ IP ไม่ถูกต้อง".to_string()));
    }
    let removed = state.security.unban_ip(ip);
    if removed {
        crate::handlers::audit::log_audit(
            &state.db,
            &user,
            "SECURITY_UNBAN",
            "SECURITY",
            Some(ip),
            &format!("ปลดบล็อก IP {ip} ด้วยตนเอง"),
            None,
        )
        .await;
    }
    Ok(Json(json!({ "ok": true, "removed": removed })))
}

// ============================================================================
// Pure-Rust FIPS 180-4 SHA-256 & RFC 2104 HMAC-SHA256 (zero external crates)
// ============================================================================

const SHA256_K: [u32; 64] = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

fn sha256(data: &[u8]) -> [u8; 32] {
    let mut h: [u32; 8] = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab,
        0x5be0cd19,
    ];

    let bit_len = (data.len() as u64) * 8;
    let mut padded = Vec::with_capacity(data.len() + 72);
    padded.extend_from_slice(data);
    padded.push(0x80);
    while (padded.len() % 64) != 56 {
        padded.push(0);
    }
    padded.extend_from_slice(&bit_len.to_be_bytes());

    for chunk in padded.chunks_exact(64) {
        let mut w = [0u32; 64];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([
                chunk[i * 4],
                chunk[i * 4 + 1],
                chunk[i * 4 + 2],
                chunk[i * 4 + 3],
            ]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }

        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh] = h;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let temp1 = hh
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(SHA256_K[i])
                .wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);

            hh = g;
            g = f;
            f = e;
            e = d.wrapping_add(temp1);
            d = c;
            c = b;
            b = a;
            a = temp1.wrapping_add(temp2);
        }

        h[0] = h[0].wrapping_add(a);
        h[1] = h[1].wrapping_add(b);
        h[2] = h[2].wrapping_add(c);
        h[3] = h[3].wrapping_add(d);
        h[4] = h[4].wrapping_add(e);
        h[5] = h[5].wrapping_add(f);
        h[6] = h[6].wrapping_add(g);
        h[7] = h[7].wrapping_add(hh);
    }

    let mut out = [0u8; 32];
    for (i, word) in h.iter().enumerate() {
        out[i * 4..i * 4 + 4].copy_from_slice(&word.to_be_bytes());
    }
    out
}

fn hmac_sha256(key: &[u8], msg: &[u8]) -> [u8; 32] {
    let mut k_block = [0u8; 64];
    if key.len() > 64 {
        let hashed = sha256(key);
        k_block[..32].copy_from_slice(&hashed);
    } else {
        k_block[..key.len()].copy_from_slice(key);
    }

    let mut ipad = [0u8; 64];
    let mut opad = [0u8; 64];
    for i in 0..64 {
        ipad[i] = k_block[i] ^ 0x36;
        opad[i] = k_block[i] ^ 0x5c;
    }

    let mut inner_data = Vec::with_capacity(64 + msg.len());
    inner_data.extend_from_slice(&ipad);
    inner_data.extend_from_slice(msg);
    let inner_hash = sha256(&inner_data);

    let mut outer_data = Vec::with_capacity(64 + 32);
    outer_data.extend_from_slice(&opad);
    outer_data.extend_from_slice(&inner_hash);
    sha256(&outer_data)
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sha256_and_hmac_match_standard_vectors() {
        // FIPS 180-4 SHA-256("abc")
        assert_eq!(
            hex::encode(sha256(b"abc")),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        // RFC 4231 Test Case 2: key="Jefe", data="what do ya want for nothing?"
        assert_eq!(
            hex::encode(hmac_sha256(b"Jefe", b"what do ya want for nothing?")),
            "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"
        );
    }

    #[test]
    fn client_token_validates_binding_and_rejects_tampering() {
        let guard = SecurityGuard::from_env();
        let ua = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36";
        let (tok, ttl) = guard.mint_client_token("10.0.0.5", ua);
        assert!(ttl > 0);
        assert!(guard.verify_client_token(&tok, "10.0.0.5", ua));
        // Wrong IP rejected
        assert!(!guard.verify_client_token(&tok, "10.0.0.6", ua));
        // Wrong User-Agent rejected
        assert!(!guard.verify_client_token(&tok, "10.0.0.5", "DifferentBrowser/1.0"));
        // Tampered token rejected
        assert!(!guard.verify_client_token(&format!("{tok}00"), "10.0.0.5", ua));
    }

    #[test]
    fn bot_waf_and_honeypot_detectors_work() {
        assert!(is_blocked_user_agent("curl/8.5.0").is_some());
        assert!(is_blocked_user_agent("python-requests/2.32.0").is_some());
        assert!(is_blocked_user_agent("HeadlessChrome/128.0").is_some());
        assert!(is_blocked_user_agent("").is_some());
        assert!(
            is_blocked_user_agent(
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36"
            )
            .is_none()
        );

        assert_eq!(detect_intrusion_uri("/api/routes?q=../../etc/passwd"), Some("PATH_TRAVERSAL"));
        assert_eq!(detect_intrusion_uri("/api/routes?q=1' UNION SELECT * FROM users"), Some("SQLI_PROBE"));
        assert_eq!(detect_intrusion_uri("/api/routes?q=<script>alert(1)</script>"), Some("XSS_PROBE"));
        assert!(detect_intrusion_uri("/api/map/active-routes").is_none());

        assert!(is_honeypot_path("/.env"));
        assert!(is_honeypot_path("/wp-login.php"));
        assert!(is_honeypot_path("/api/internal/export-all"));
        assert!(!is_honeypot_path("/api/map/active-routes"));
    }

    #[test]
    fn rate_limit_and_progressive_ban_enforce() {
        let guard = SecurityGuard::from_env();
        // ContractPdf burst limit is 5 req / 5s
        for _ in 0..5 {
            assert!(guard.check_rate_limit("192.168.1.99", RateBucket::ContractPdf).is_ok());
        }
        assert!(guard.check_rate_limit("192.168.1.99", RateBucket::ContractPdf).is_err());

        // Honeypot triggers immediate ban, and admin unban clears it
        assert!(guard.record_strike("192.168.1.77", "HONEYPOT:/.env", true).is_some());
        assert!(guard.is_banned("192.168.1.77").is_some());
        assert!(guard.unban_ip("192.168.1.77"));
        assert!(guard.is_banned("192.168.1.77").is_none());
    }

    #[test]
    fn request_signing_and_replay_protection_enforce() {
        let guard = SecurityGuard::from_env();
        let ua = "Mozilla/5.0 Chrome/131.0.0.0";
        let (tok, _) = guard.mint_client_token("10.0.0.9", ua);
        let sk = guard.derive_signing_key_hex(&tok);
        let ts = unix_now().to_string();
        let nonce = "a1b2c3d4e5f60708";
        let canonical = format!("GET:/api/map/active-routes:{ts}:{nonce}");
        let sig = hex::encode(hmac_sha256(sk.as_bytes(), canonical.as_bytes()));

        // First request succeeds
        assert!(
            guard
                .verify_signed_request(&tok, "10.0.0.9", "GET", "/api/map/active-routes", &ts, nonce, &sig)
                .is_ok()
        );
        // Exact replay rejected
        assert_eq!(
            guard.verify_signed_request(&tok, "10.0.0.9", "GET", "/api/map/active-routes", &ts, nonce, &sig),
            Err("REPLAYED_NONCE")
        );
        // Tampered path rejected
        assert_eq!(
            guard.verify_signed_request(&tok, "10.0.0.9", "GET", "/api/contracts/123", &ts, "ffff000011112222", &sig),
            Err("SIG_MISMATCH")
        );
        // Concurrency cap enforces max 16 in-flight per IP and releases on drop
        let mut slots = Vec::new();
        for _ in 0..MAX_CONCURRENT_API_PER_IP {
            slots.push(guard.acquire_inflight("10.0.0.9").expect("within cap"));
        }
        assert!(guard.acquire_inflight("10.0.0.9").is_err());
        drop(slots);
        assert!(guard.acquire_inflight("10.0.0.9").is_ok());
    }
}
