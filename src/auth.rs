use argon2::{
    Argon2,
    password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString, rand_core::OsRng},
};
use axum::{
    Json,
    extract::{Request, State},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    middleware::Next,
    response::{IntoResponse, Response},
};
use chrono::{Duration, Utc};
use rand::RngCore;
use serde::Deserialize;
use uuid::Uuid;

use crate::{
    error::AppError,
    models::{AuthUser, UserRole},
    state::AppState,
};

pub const SESSION_COOKIE_NAME: &str = "postal_session";

#[derive(Debug, Deserialize)]
pub struct LoginPayload {
    pub username: String,
    pub password: String,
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
    headers
        .get("x-forwarded-proto")
        .and_then(|v| v.to_str().ok())
        .map(|v| v.eq_ignore_ascii_case("https"))
        .unwrap_or(false)
}

fn build_session_cookie(token: &str, max_age_secs: i64, secure: bool) -> HeaderValue {
    let secure_attr = if secure { "; Secure" } else { "" };
    let val = format!(
        "{SESSION_COOKIE_NAME}={token}; HttpOnly; SameSite=Lax; Path=/; Max-Age={max_age_secs}{secure_attr}"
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

pub async fn login(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<LoginPayload>,
) -> Result<impl IntoResponse, AppError> {
    let username = payload.username.trim();
    if username.is_empty() || payload.password.is_empty() {
        return Err(AppError::BadRequest(
            "กรุณากรอกชื่อผู้ใช้และรหัสผ่าน".to_string(),
        ));
    }

    let user = sqlx::query_as::<_, UserCredentialsRow>(
        "SELECT id, username, password_hash, role FROM users WHERE username = $1",
    )
    .bind(username)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "login lookup"))?
    .ok_or_else(|| AppError::Unauthorized("ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง".to_string()))?;

    if !verify_password(&payload.password, &user.password_hash) {
        return Err(AppError::Unauthorized(
            "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง".to_string(),
        ));
    }

    let mut raw_bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut raw_bytes);
    let token = hex::encode(raw_bytes);
    let expires_at = Utc::now() + Duration::days(7);

    sqlx::query("INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, $3)")
        .bind(&token)
        .bind(user.id)
        .bind(expires_at)
        .execute(&state.db)
        .await
        .map_err(|e| AppError::from_sqlx(e, "create session"))?;

    let cookie = build_session_cookie(&token, 60 * 60 * 24 * 7, is_https(&headers));
    let auth_user = AuthUser {
        id: user.id,
        username: user.username,
        role: user.role,
    };

    Ok((
        StatusCode::OK,
        [(header::SET_COOKIE, cookie)],
        Json(auth_user),
    ))
}

pub async fn logout(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, AppError> {
    if let Some(token) = extract_session_token(&headers) {
        sqlx::query("DELETE FROM sessions WHERE id = $1")
            .bind(&token)
            .execute(&state.db)
            .await
            .map_err(|e| AppError::from_sqlx(e, "delete session"))?;
    }

    let cookie = build_session_cookie("", 0, is_https(&headers));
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

