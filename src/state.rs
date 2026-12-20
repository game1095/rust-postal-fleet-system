use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use sqlx::PgPool;

use crate::security::SecurityGuard;

const LOGIN_WINDOW: Duration = Duration::from_secs(300); // 5 minutes
const MAX_FAILED_LOGIN_ATTEMPTS: usize = 10;

#[derive(Clone, Default)]
pub struct LoginRateLimiter {
    attempts: Arc<Mutex<HashMap<String, Vec<Instant>>>>,
}

impl LoginRateLimiter {
    pub fn check_limited(&self, key: &str) -> bool {
        let Ok(mut map) = self.attempts.lock() else {
            return false;
        };
        let now = Instant::now();
        let Some(entries) = map.get_mut(key) else {
            return false;
        };
        entries.retain(|t| now.duration_since(*t) < LOGIN_WINDOW);
        let limited = entries.len() >= MAX_FAILED_LOGIN_ATTEMPTS;
        if entries.is_empty() {
            map.remove(key);
        }
        limited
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
