use std::{net::SocketAddr, sync::OnceLock};

use argon2::{
    Argon2,
    password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString, rand_core::OsRng},
};
use axum::{
    Extension, Json,
    extract::{ConnectInfo, Path, Request, State},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    middleware::Next,
    response::{IntoResponse, Response},
};
use chrono::{DateTime, Duration, Utc};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

use crate::{
    error::AppError,
    handlers::audit::{log_audit, log_security_event},
    models::{AuthUser, UserRole},
    security::extract_client_ip,
    state::{AppState, MAX_FAILED_LOGIN_ATTEMPTS, MAX_FAILED_LOGIN_ATTEMPTS_PER_IP},
};

pub const SESSION_COOKIE_NAME: &str = "postal_session";

static DUMMY_PASSWORD_HASH: OnceLock<String> = OnceLock::new();

fn dummy_password_hash() -> &'static str {
    DUMMY_PASSWORD_HASH.get_or_init(|| {
        let salt = SaltString::generate(&mut OsRng);
        Argon2::default()
            .hash_password(b"dummy_constant_time_check_password", &salt)
            .expect("dummy argon2 hash")
            .to_string()
    })
}

#[derive(Debug, Deserialize)]
pub struct LoginPayload {
    pub username: String,
    pub password: String,
    #[serde(default)]
    pub remember_me: bool,
}

#[derive(Debug, sqlx::FromRow)]
struct UserCredentialsRow {
    id: Uuid,
    username: String,
    password_hash: String,
    role: UserRole,
}

pub fn hash_password(password: &str) -> Result<String, AppError> {
    let salt = SaltString::generate(&mut OsRng);
    let argon2 = Argon2::default();
    argon2
        .hash_password(password.as_bytes(), &salt)
        .map(|h| h.to_string())
        .map_err(|e| AppError::Internal(format!("Password hashing failed: {e}")))
}

pub fn verify_password(password: &str, hash: &str) -> bool {
    let Ok(parsed) = PasswordHash::new(hash) else {
        return false;
    };
    Argon2::default()
        .verify_password(password.as_bytes(), &parsed)
        .is_ok()
}

pub fn extract_session_token(headers: &HeaderMap) -> Option<String> {
    let cookie_header = headers.get(header::COOKIE)?.to_str().ok()?;
    for part in cookie_header.split(';') {
        let trimmed = part.trim();
        if let Some(val) = trimmed.strip_prefix(&format!("{SESSION_COOKIE_NAME}="))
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

fn client_rate_limit_key(
    headers: &HeaderMap,
    connect_ip: std::net::IpAddr,
    trust_proxy: bool,
    username: &str,
) -> String {
    let client_ip = extract_client_ip(headers, Some(connect_ip), trust_proxy);
    format!("{client_ip}:{}", username.to_lowercase())
}

fn build_session_cookie(token: &str, max_age_secs: Option<i64>, secure: bool) -> HeaderValue {
    let secure_attr = if secure { "; Secure" } else { "" };
    let max_age_attr = match max_age_secs {
        Some(secs) => format!("; Max-Age={secs}"),
        None => String::new(),
    };
    let val = format!(
        "{SESSION_COOKIE_NAME}={token}; HttpOnly; SameSite=Lax; Path=/{max_age_attr}{secure_attr}"
    );
    HeaderValue::from_str(&val).expect("valid cookie header")
}

pub async fn get_authenticated_user(
    db: &sqlx::PgPool,
    headers: &HeaderMap,
) -> Result<AuthUser, AppError> {
    let token = extract_session_token(headers)
        .ok_or_else(|| AppError::Unauthorized("กรุณาเข้าสู่ระบบก่อนใช้งาน".to_string()))?;

    let user = sqlx::query_as::<_, AuthUser>(
        r#"
        SELECT u.id, u.username, u.role
        FROM sessions s
        JOIN users u ON u.id = s.user_id
        WHERE s.id = $1 AND s.expires_at > NOW()
        "#,
    )
    .bind(&token)
    .fetch_optional(db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "auth lookup"))?
    .ok_or_else(|| AppError::Unauthorized("เซสชันหมดอายุหรือไม่ถูกต้อง".to_string()))?;

    Ok(user)
}

pub async fn require_auth(
    State(state): State<AppState>,
    mut request: Request,
    next: Next,
) -> Result<Response, AppError> {
    let user = get_authenticated_user(&state.db, request.headers()).await?;
    request.extensions_mut().insert(user);
    Ok(next.run(request).await)
}

pub fn require_editor(user: &AuthUser) -> Result<(), AppError> {
    match user.role {
        UserRole::Admin | UserRole::Operator => Ok(()),
        UserRole::Viewer => Err(AppError::Forbidden(
            "สิทธิ์ VIEWER ไม่สามารถแก้ไขข้อมูลได้".to_string(),
        )),
    }
}

pub fn require_admin(user: &AuthUser) -> Result<(), AppError> {
    match user.role {
        UserRole::Admin => Ok(()),
        UserRole::Operator | UserRole::Viewer => Err(AppError::Forbidden(
            "เฉพาะสิทธิ์ ADMIN เท่านั้นที่สามารถจัดการบัญชีผู้ใช้ได้".to_string(),
        )),
    }
}

pub async fn login(
    State(state): State<AppState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(payload): Json<LoginPayload>,
) -> Result<Response, AppError> {
    let username = payload.username.trim();
    if username.is_empty() || payload.password.is_empty() {
        return Err(AppError::BadRequest(
            "กรุณากรอกชื่อผู้ใช้และรหัสผ่าน".to_string(),
        ));
    }
    if username.chars().count() > 100 || payload.password.len() > 128 {
        return Err(AppError::BadRequest(
            "ชื่อผู้ใช้หรือรหัสผ่านมีความยาวเกินกำหนด".to_string(),
        ));
    }

    let client_ip = extract_client_ip(&headers, Some(addr.ip()), state.security.trust_proxy());
    let user_agent: String = headers
        .get(header::USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .trim()
        .chars()
        .take(250)
        .collect();

    let ip_rate_key = format!("ip:{client_ip}");
    let rate_key = client_rate_limit_key(
        &headers,
        addr.ip(),
        state.security.trust_proxy(),
        username,
    );
    let user_limited = state
        .login_limiter
        .check_limited_secs(&rate_key, MAX_FAILED_LOGIN_ATTEMPTS);
    let ip_limited = state
        .login_limiter
        .check_limited_secs(&ip_rate_key, MAX_FAILED_LOGIN_ATTEMPTS_PER_IP);
    if let Some(retry_after_secs) = user_limited.or(ip_limited) {
        let limit_reason = if ip_limited.is_some() && user_limited.is_none() {
            "IP_SPRAY_RATE_LIMITED"
        } else {
            "RATE_LIMITED"
        };
        if state.security.should_log_audit(&format!("LOGIN_RL:{client_ip}:{username}")) {
            let db = state.db.clone();
            let ip_c = client_ip.clone();
            let uname_c = username.to_string();
            let ua_c = user_agent.clone();
            tokio::spawn(async move {
                log_security_event(
                    &db,
                    "LOGIN_FAILED",
                    &ip_c,
                    &format!("ระงับการเข้าสู่ระบบชั่วคราว (ลองผิดหลายครั้ง) บัญชี {uname_c} จาก IP {ip_c}"),
                    Some(json!({ "username": uname_c, "ip": ip_c, "user_agent": ua_c, "reason": limit_reason })),
                )
                .await;
            });
        }
        let msg = "พยายามเข้าสู่ระบบผิดพลาดหลายครั้ง กรุณารอสักครู่แล้วลองใหม่อีกครั้ง";
        let retry_header = HeaderValue::from_str(&retry_after_secs.to_string())
            .unwrap_or_else(|_| HeaderValue::from_static("300"));
        return Ok((
            StatusCode::TOO_MANY_REQUESTS,
            [(header::RETRY_AFTER, retry_header)],
            Json(json!({
                "error": msg,
                "retry_after_secs": retry_after_secs,
            })),
        )
            .into_response());
    }

    let maybe_user = sqlx::query_as::<_, UserCredentialsRow>(
        "SELECT id, username, password_hash, role FROM users WHERE username = $1",
    )
    .bind(username)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "login lookup"))?;

    let Some(user) = maybe_user else {
        // Constant-time mitigation against username enumeration
        let _ = verify_password(&payload.password, dummy_password_hash());
        state.login_limiter.record_failure(&rate_key);
        state.login_limiter.record_failure(&ip_rate_key);
        if state.security.should_log_audit(&format!("LOGIN_FAIL:{client_ip}:{username}")) {
            let db = state.db.clone();
            let ip_c = client_ip.clone();
            let uname_c = username.to_string();
            let ua_c = user_agent.clone();
            tokio::spawn(async move {
                let _ = sqlx::query(
                    r#"
                    INSERT INTO audit_logs (
                        user_id, username, user_role, action, entity_type, entity_id, summary, details
                    )
                    VALUES (NULL, $1, 'ANONYMOUS', 'LOGIN_FAILED', 'AUTH', $2, $3, $4)
                    "#,
                )
                .bind(&uname_c)
                .bind(&ip_c)
                .bind(format!("เข้าสู่ระบบไม่สำเร็จ (ไม่พบบัญชี {uname_c}) จาก IP {ip_c}"))
                .bind(json!({ "username": uname_c, "ip": ip_c, "user_agent": ua_c, "reason": "USER_NOT_FOUND" }))
                .execute(&db)
                .await;
            });
        }
        return Err(AppError::Unauthorized(
            "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง".to_string(),
        ));
    };

    if !verify_password(&payload.password, &user.password_hash) {
        state.login_limiter.record_failure(&rate_key);
        state.login_limiter.record_failure(&ip_rate_key);
        let auth_user_for_log = AuthUser {
            id: user.id,
            username: user.username.clone(),
            role: user.role,
        };
        log_audit(
            &state.db,
            &auth_user_for_log,
            "LOGIN_FAILED",
            "AUTH",
            Some(&client_ip),
            &format!("รหัสผ่านไม่ถูกต้องสำหรับบัญชี {} จาก IP {client_ip}", user.username),
            Some(json!({ "ip": client_ip, "user_agent": user_agent, "reason": "INVALID_PASSWORD" })),
        )
        .await;
        return Err(AppError::Unauthorized(
            "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง".to_string(),
        ));
    }

    state.login_limiter.clear(&rate_key);

    // Prune expired sessions opportunistically to prevent unbounded table growth
    let _ = sqlx::query("DELETE FROM sessions WHERE expires_at <= NOW()")
        .execute(&state.db)
        .await;

    let mut raw_bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut raw_bytes);
    let token = hex::encode(raw_bytes);
    let (expires_at, cookie_max_age) = if payload.remember_me {
        (Utc::now() + Duration::days(7), Some(60 * 60 * 24 * 7))
    } else {
        (Utc::now() + Duration::hours(12), None)
    };

    sqlx::query(
        r#"
        INSERT INTO sessions (id, user_id, client_ip, user_agent, expires_at)
        VALUES ($1, $2, $3, $4, $5)
        "#,
    )
    .bind(&token)
    .bind(user.id)
    .bind(&client_ip)
    .bind(if user_agent.is_empty() { None } else { Some(&user_agent) })
    .bind(expires_at)
    .execute(&state.db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "create session"))?;

    let cookie = build_session_cookie(&token, cookie_max_age, is_https(&headers));
    let auth_user = AuthUser {
        id: user.id,
        username: user.username,
        role: user.role,
    };

    log_audit(
        &state.db,
        &auth_user,
        "LOGIN_SUCCESS",
        "AUTH",
        Some(&client_ip),
        &format!("เข้าสู่ระบบสำเร็จจาก IP {client_ip}"),
        Some(json!({ "ip": client_ip, "user_agent": user_agent, "remember_me": payload.remember_me })),
    )
    .await;

    Ok((
        StatusCode::OK,
        [(header::SET_COOKIE, cookie)],
        Json(auth_user),
    )
        .into_response())
}

pub async fn logout(
    State(state): State<AppState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, AppError> {
    if let Some(token) = extract_session_token(&headers) {
        let maybe_user = get_authenticated_user(&state.db, &headers).await.ok();
        sqlx::query("DELETE FROM sessions WHERE id = $1")
            .bind(&token)
            .execute(&state.db)
            .await
            .map_err(|e| AppError::from_sqlx(e, "delete session"))?;

        if let Some(user) = maybe_user {
            let client_ip =
                extract_client_ip(&headers, Some(addr.ip()), state.security.trust_proxy());
            log_audit(
                &state.db,
                &user,
                "LOGOUT",
                "AUTH",
                Some(&client_ip),
                &format!("ออกจากระบบจาก IP {client_ip}"),
                Some(json!({ "ip": client_ip })),
            )
            .await;
        }
    }

    let cookie = build_session_cookie("", Some(0), is_https(&headers));
    Ok((
        StatusCode::OK,
        [(header::SET_COOKIE, cookie)],
        Json(serde_json::json!({ "ok": true })),
    ))
}

pub async fn me(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<AuthUser>, AppError> {
    let user = get_authenticated_user(&state.db, &headers).await?;
    Ok(Json(user))
}

#[derive(Debug, sqlx::FromRow)]
struct ActiveSessionRow {
    session_key: Uuid,
    raw_id: String,
    user_id: Uuid,
    username: String,
    role: UserRole,
    client_ip: Option<String>,
    user_agent: Option<String>,
    created_at: DateTime<Utc>,
    expires_at: DateTime<Utc>,
}

#[derive(Debug, Serialize)]
pub struct ActiveSessionItem {
    pub session_key: Uuid,
    pub user_id: Uuid,
    pub username: String,
    pub role: UserRole,
    pub client_ip: Option<String>,
    pub user_agent: Option<String>,
    pub created_at: DateTime<Utc>,
    pub expires_at: DateTime<Utc>,
    pub is_current: bool,
}

/// Admin-only listing of currently active Backoffice sessions (never exposes raw session cookie tokens).
pub async fn list_active_sessions(
    State(state): State<AppState>,
    Extension(user): Extension<AuthUser>,
    headers: HeaderMap,
) -> Result<Json<Vec<ActiveSessionItem>>, AppError> {
    require_admin(&user)?;
    let current_token = extract_session_token(&headers);

    let _ = sqlx::query("DELETE FROM sessions WHERE expires_at <= NOW()")
        .execute(&state.db)
        .await;

    let rows = sqlx::query_as::<_, ActiveSessionRow>(
        r#"
        SELECT
            s.session_key,
            s.id AS raw_id,
            s.user_id,
            u.username,
            u.role,
            s.client_ip,
            s.user_agent,
            s.created_at,
            s.expires_at
        FROM sessions s
        JOIN users u ON u.id = s.user_id
        WHERE s.expires_at > NOW()
        ORDER BY s.created_at DESC
        LIMIT 200
        "#,
    )
    .fetch_all(&state.db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "list active sessions"))?;

    let items = rows
        .into_iter()
        .map(|r| {
            let is_current = current_token.as_deref() == Some(r.raw_id.as_str());
            ActiveSessionItem {
                session_key: r.session_key,
                user_id: r.user_id,
                username: r.username,
                role: r.role,
                client_ip: r.client_ip,
                user_agent: r.user_agent,
                created_at: r.created_at,
                expires_at: r.expires_at,
                is_current,
            }
        })
        .collect();

    Ok(Json(items))
}

#[derive(Debug, sqlx::FromRow)]
struct RevokedSessionMeta {
    username: String,
    client_ip: Option<String>,
}

/// Admin-only force-logout (revoke) of any active session by its opaque `session_key`.
pub async fn revoke_session(
    State(state): State<AppState>,
    Extension(user): Extension<AuthUser>,
    Path(session_key): Path<Uuid>,
) -> Result<StatusCode, AppError> {
    require_admin(&user)?;

    let target = sqlx::query_as::<_, RevokedSessionMeta>(
        r#"
        SELECT u.username, s.client_ip
        FROM sessions s
        JOIN users u ON u.id = s.user_id
        WHERE s.session_key = $1
        "#,
    )
    .bind(session_key)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "lookup session for revoke"))?
    .ok_or_else(|| AppError::NotFound("ไม่พบเซสชันที่ต้องการยกเลิก (อาจหมดอายุแล้ว)".to_string()))?;

    sqlx::query("DELETE FROM sessions WHERE session_key = $1")
        .bind(session_key)
        .execute(&state.db)
        .await
        .map_err(|e| AppError::from_sqlx(e, "revoke session"))?;

    let key_str = session_key.to_string();
    log_audit(
        &state.db,
        &user,
        "SESSION_REVOKE",
        "AUTH",
        Some(&key_str),
        &format!(
            "บังคับออกจากระบบเซสชันของบัญชี {} (IP: {})",
            target.username,
            target.client_ip.as_deref().unwrap_or("-")
        ),
        Some(json!({
            "target_username": target.username,
            "target_ip": target.client_ip,
            "session_key": key_str
        })),
    )
    .await;

    Ok(StatusCode::NO_CONTENT)
}
