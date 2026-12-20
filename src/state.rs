use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use sqlx::PgPool;

use crate::security::SecurityGuard;

const LOGIN_WINDOW: Duration = Duration::from_secs(300); // 5 minutes
pub const MAX_FAILED_LOGIN_ATTEMPTS: usize = 10;
pub const MAX_FAILED_LOGIN_ATTEMPTS_PER_IP: usize = 20;

#[derive(Clone, Default)]
pub struct LoginRateLimiter {
    attempts: Arc<Mutex<HashMap<String, Vec<Instant>>>>,
}

impl LoginRateLimiter {
    pub fn check_limited_secs(&self, key: &str, max_attempts: usize) -> Option<u64> {
        let Ok(mut map) = self.attempts.lock() else {
            return None;
        };
        let now = Instant::now();
        let Some(entries) = map.get_mut(key) else {
            return None;
        };
        entries.retain(|t| now.duration_since(*t) < LOGIN_WINDOW);
        if entries.is_empty() {
            map.remove(key);
            return None;
        }
        if entries.len() >= max_attempts {
            let oldest = entries[0];
            let elapsed = now.duration_since(oldest);
            let remaining = LOGIN_WINDOW
                .checked_sub(elapsed)
                .map(|d| d.as_secs().max(1))
                .unwrap_or(1);
            return Some(remaining);
        }
        None
    }

    pub fn record_failure(&self, key: &str) {
        let Ok(mut map) = self.attempts.lock() else {
            return;
        };
        let now = Instant::now();
        if map.len() > 2_000 {
            map.retain(|_, entries| {
                entries.retain(|t| now.duration_since(*t) < LOGIN_WINDOW);
                !entries.is_empty()
            });
        }
        let entries = map.entry(key.to_string()).or_default();
        entries.retain(|t| now.duration_since(*t) < LOGIN_WINDOW);
        entries.push(now);
    }

    pub fn clear(&self, key: &str) {
        if let Ok(mut map) = self.attempts.lock() {
            map.remove(key);
        }
    }
}

#[derive(Clone)]
pub struct AppState {
    pub db: PgPool,
    pub storage_dir: PathBuf,
    pub login_limiter: LoginRateLimiter,
    pub security: SecurityGuard,
}
