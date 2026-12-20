use axum::{
    Extension, Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

use crate::{
    auth::{extract_session_token, hash_password, require_admin, verify_password},
    error::AppError,
    handlers::audit::log_audit,
    models::{AuthUser, UserRole},
    state::AppState,
};

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct UserListItem {
    pub id: Uuid,
    pub username: String,
    pub role: UserRole,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Deserialize)]
pub struct CreateUserPayload {
    pub username: String,
    pub password: String,
    pub role: UserRole,
}

#[derive(Debug, Deserialize)]
pub struct UpdateUserPayload {
    pub role: Option<UserRole>,
    pub password: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct ChangePasswordPayload {
    pub current_password: String,
    pub new_password: String,
}

fn validate_username(raw: &str) -> Result<String, AppError> {
    let trimmed = raw.trim();
    if trimmed.chars().count() < 3 || trimmed.chars().count() > 100 {
        return Err(AppError::BadRequest(
            "ชื่อผู้ใช้ต้องยาวระหว่าง 3 ถึง 100 ตัวอักษร".to_string(),
        ));
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-' || c == '.')
    {
        return Err(AppError::BadRequest(
            "ชื่อผู้ใช้ใช้ได้เฉพาะตัวอักษรภาษาอังกฤษ ตัวเลข และ _ - .".to_string(),
        ));
    }
    Ok(trimmed.to_string())
}

fn validate_password(raw: &str) -> Result<(), AppError> {
    if raw.len() < 8 {
        return Err(AppError::BadRequest(
            "รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร".to_string(),
        ));
    }
    if raw.len() > 128 {
        return Err(AppError::BadRequest(
            "รหัสผ่านต้องยาวไม่เกิน 128 ตัวอักษร".to_string(),
        ));
    }
    Ok(())
}

pub async fn list_users(
    State(state): State<AppState>,
    Extension(user): Extension<AuthUser>,
) -> Result<Json<Vec<UserListItem>>, AppError> {
    require_admin(&user)?;
    let rows = sqlx::query_as::<_, UserListItem>(
        r#"
        SELECT id, username, role, created_at, updated_at
        FROM users
        ORDER BY
            CASE role WHEN 'ADMIN' THEN 0 WHEN 'OPERATOR' THEN 1 ELSE 2 END ASC,
            username ASC
        "#,
    )
    .fetch_all(&state.db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "list users"))?;

    Ok(Json(rows))
}

pub async fn create_user(
    State(state): State<AppState>,
    Extension(user): Extension<AuthUser>,
    Json(payload): Json<CreateUserPayload>,
) -> Result<(StatusCode, Json<UserListItem>), AppError> {
    require_admin(&user)?;
    let username = validate_username(&payload.username)?;
    validate_password(&payload.password)?;

    let hash = hash_password(&payload.password)?;
    let created = sqlx::query_as::<_, UserListItem>(
        r#"
        INSERT INTO users (username, password_hash, role)
        VALUES ($1, $2, $3)
        RETURNING id, username, role, created_at, updated_at
        "#,
    )
    .bind(&username)
    .bind(&hash)
    .bind(payload.role)
    .fetch_one(&state.db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "create user"))?;

    let id_str = created.id.to_string();
    log_audit(
        &state.db,
        &user,
        "USER_CREATE",
        "USER",
        Some(&id_str),
        &format!("สร้างบัญชีผู้ใช้ {} ({:?})", created.username, created.role),
        Some(json!({ "username": created.username, "role": created.role })),
    )
    .await;

    Ok((StatusCode::CREATED, Json(created)))
}

#[derive(sqlx::FromRow)]
struct TargetUserRow {
    username: String,
    role: UserRole,
}

pub async fn update_user(
    State(state): State<AppState>,
    Extension(user): Extension<AuthUser>,
    Path(target_id): Path<Uuid>,
    Json(payload): Json<UpdateUserPayload>,
) -> Result<Json<UserListItem>, AppError> {
    require_admin(&user)?;

    let existing = sqlx::query_as::<_, TargetUserRow>(
        "SELECT username, role FROM users WHERE id = $1",
    )
    .bind(target_id)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "lookup user for update"))?
    .ok_or_else(|| AppError::NotFound("ไม่พบบัญชีผู้ใช้".to_string()))?;

    let next_role = payload.role.unwrap_or(existing.role);
    if existing.role == UserRole::Admin && next_role != UserRole::Admin {
        if target_id == user.id {
            return Err(AppError::BadRequest(
                "ไม่สามารถลดสิทธิ์บัญชี ADMIN ของตนเองได้".to_string(),
            ));
        }
        let admin_count: i64 =
            sqlx::query_scalar("SELECT COUNT(*)::BIGINT FROM users WHERE role = 'ADMIN'")
                .fetch_one(&state.db)
                .await
                .map_err(|e| AppError::from_sqlx(e, "count admins"))?;
        if admin_count <= 1 {
            return Err(AppError::BadRequest(
                "ระบบต้องมีบัญชี ADMIN อย่างน้อย 1 บัญชี".to_string(),
            ));
        }
    }

    let password_reset = payload
        .password
        .as_deref()
        .map(str::trim)
        .filter(|p| !p.is_empty());

    let updated = if let Some(raw_pw) = password_reset {
        validate_password(raw_pw)?;
        let hash = hash_password(raw_pw)?;
        let row = sqlx::query_as::<_, UserListItem>(
            r#"
            UPDATE users
            SET role = $2, password_hash = $3
            WHERE id = $1
            RETURNING id, username, role, created_at, updated_at
            "#,
        )
        .bind(target_id)
        .bind(next_role)
        .bind(&hash)
        .fetch_one(&state.db)
        .await
        .map_err(|e| AppError::from_sqlx(e, "update user with password"))?;

        let _ = sqlx::query("DELETE FROM sessions WHERE user_id = $1")
            .bind(target_id)
            .execute(&state.db)
            .await;

        row
    } else {
        sqlx::query_as::<_, UserListItem>(
            r#"
            UPDATE users
            SET role = $2
            WHERE id = $1
            RETURNING id, username, role, created_at, updated_at
            "#,
        )
        .bind(target_id)
        .bind(next_role)
        .fetch_one(&state.db)
        .await
        .map_err(|e| AppError::from_sqlx(e, "update user role"))?
    };

    let id_str = target_id.to_string();
    log_audit(
        &state.db,
        &user,
        "USER_UPDATE",
        "USER",
        Some(&id_str),
        &format!(
            "อัปเดตผู้ใช้ {} (สิทธิ์ {:?}{})",
            existing.username,
            next_role,
            if password_reset.is_some() {
                ", รีเซ็ตรหัสผ่าน"
            } else {
                ""
            }
        ),
        Some(json!({
            "username": existing.username,
            "previous_role": existing.role,
            "role": next_role,
            "password_reset": password_reset.is_some()
        })),
    )
    .await;

    Ok(Json(updated))
}

pub async fn delete_user(
    State(state): State<AppState>,
    Extension(user): Extension<AuthUser>,
    Path(target_id): Path<Uuid>,
) -> Result<StatusCode, AppError> {
    require_admin(&user)?;

    if target_id == user.id {
        return Err(AppError::BadRequest(
            "ไม่สามารถลบบัญชีที่กำลังเข้าสู่ระบบอยู่ได้".to_string(),
        ));
    }

    let existing = sqlx::query_as::<_, TargetUserRow>(
        "SELECT username, role FROM users WHERE id = $1",
    )
    .bind(target_id)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "lookup user for delete"))?
    .ok_or_else(|| AppError::NotFound("ไม่พบบัญชีผู้ใช้".to_string()))?;

    if existing.role == UserRole::Admin {
        let admin_count: i64 =
            sqlx::query_scalar("SELECT COUNT(*)::BIGINT FROM users WHERE role = 'ADMIN'")
                .fetch_one(&state.db)
                .await
                .map_err(|e| AppError::from_sqlx(e, "count admins"))?;
        if admin_count <= 1 {
            return Err(AppError::BadRequest(
                "ระบบต้องมีบัญชี ADMIN อย่างน้อย 1 บัญชี".to_string(),
            ));
        }
    }

    sqlx::query("DELETE FROM users WHERE id = $1")
        .bind(target_id)
        .execute(&state.db)
        .await
        .map_err(|e| AppError::from_sqlx(e, "delete user"))?;

    let id_str = target_id.to_string();
    log_audit(
        &state.db,
        &user,
        "USER_DELETE",
        "USER",
        Some(&id_str),
        &format!("ลบบัญชีผู้ใช้ {} ({:?})", existing.username, existing.role),
        Some(json!({ "username": existing.username, "role": existing.role })),
    )
    .await;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn change_own_password(
    State(state): State<AppState>,
    Extension(user): Extension<AuthUser>,
    headers: HeaderMap,
    Json(payload): Json<ChangePasswordPayload>,
) -> Result<Json<serde_json::Value>, AppError> {
    validate_password(&payload.new_password)?;
    if payload.current_password == payload.new_password {
        return Err(AppError::BadRequest(
            "รหัสผ่านใหม่ต้องแตกต่างจากรหัสผ่านปัจจุบัน".to_string(),
        ));
    }

    let current_hash: String =
        sqlx::query_scalar("SELECT password_hash FROM users WHERE id = $1")
            .bind(user.id)
            .fetch_optional(&state.db)
            .await
            .map_err(|e| AppError::from_sqlx(e, "lookup own password hash"))?
            .ok_or_else(|| AppError::Unauthorized("ไม่พบบัญชีผู้ใช้".to_string()))?;

    if !verify_password(&payload.current_password, &current_hash) {
        return Err(AppError::BadRequest("รหัสผ่านปัจจุบันไม่ถูกต้อง".to_string()));
    }

    let new_hash = hash_password(&payload.new_password)?;
    sqlx::query("UPDATE users SET password_hash = $2 WHERE id = $1")
        .bind(user.id)
        .bind(&new_hash)
        .execute(&state.db)
        .await
        .map_err(|e| AppError::from_sqlx(e, "update own password"))?;

    // Revoke other active sessions while keeping the current session alive
    if let Some(current_token) = extract_session_token(&headers) {
        let _ = sqlx::query("DELETE FROM sessions WHERE user_id = $1 AND id <> $2")
            .bind(user.id)
            .bind(&current_token)
            .execute(&state.db)
            .await;
    }

    let id_str = user.id.to_string();
    log_audit(
        &state.db,
        &user,
        "PASSWORD_CHANGE",
        "USER",
        Some(&id_str),
        &format!("ผู้ใช้ {} เปลี่ยนรหัสผ่านด้วยตนเอง", user.username),
        None,
    )
    .await;

    Ok(Json(json!({ "ok": true })))
}

