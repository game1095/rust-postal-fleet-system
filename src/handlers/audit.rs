use axum::{
    Extension, Json,
    extract::{Query, State},
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::PgPool;
use uuid::Uuid;

use crate::{
    error::AppError,
    models::{AuthUser, UserRole},
    state::AppState,
};

fn role_label(role: UserRole) -> &'static str {
    match role {
        UserRole::Admin => "ADMIN",
        UserRole::Operator => "OPERATOR",
        UserRole::Viewer => "VIEWER",
    }
}

pub async fn log_audit(
    db: &PgPool,
    user: &AuthUser,
    action: &str,
    entity_type: &str,
    entity_id: Option<&str>,
    summary: &str,
    details: Option<Value>,
) {
    let res = sqlx::query(
        r#"
        INSERT INTO audit_logs (
            user_id, username, user_role, action, entity_type, entity_id, summary, details
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        "#,
    )
    .bind(user.id)
    .bind(&user.username)
    .bind(role_label(user.role))
    .bind(action)
    .bind(entity_type)
    .bind(entity_id)
    .bind(summary)
    .bind(details)
    .execute(db)
    .await;

    if let Err(err) = res {
        tracing::warn!(error = %err, action, entity_type, "Failed to write audit_log entry");
    }
}

pub async fn log_security_event(
    db: &PgPool,
    action: &str,
    client_ip: &str,
    summary: &str,
    details: Option<Value>,
) {
    let res = sqlx::query(
        r#"
        INSERT INTO audit_logs (
            user_id, username, user_role, action, entity_type, entity_id, summary, details
        )
        VALUES (NULL, 'SECURITY_GUARD', 'SYSTEM', $1, 'SECURITY', $2, $3, $4)
        "#,
    )
    .bind(action)
    .bind(client_ip)
    .bind(summary)
    .bind(details)
    .execute(db)
    .await;

    if let Err(err) = res {
        tracing::warn!(error = %err, action, client_ip, "Failed to write security audit_log entry");
    }
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct AuditLogRow {
    pub id: Uuid,
    pub user_id: Option<Uuid>,
    pub username: String,
    pub user_role: String,
    pub action: String,
    pub entity_type: String,
    pub entity_id: Option<String>,
    pub summary: String,
    pub details: Option<Value>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Deserialize)]
pub struct AuditLogQuery {
    pub q: Option<String>,
    pub action: Option<String>,
    pub entity_type: Option<String>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

#[derive(Debug, Serialize)]
pub struct AuditLogListResponse {
    pub total: i64,
    pub items: Vec<AuditLogRow>,
}

pub async fn list_audit_logs(
    State(state): State<AppState>,
    Extension(user): Extension<AuthUser>,
    Query(query): Query<AuditLogQuery>,
) -> Result<Json<AuditLogListResponse>, AppError> {
    let q = query.q.unwrap_or_default().trim().to_string();
    let pattern = format!("%{q}%");
    let action = query.action.unwrap_or_default().trim().to_string();
    let entity_type = query.entity_type.unwrap_or_default().trim().to_string();
    let limit = query.limit.unwrap_or(100).clamp(1, 300);
    let offset = query.offset.unwrap_or(0).max(0);
    let is_admin = user.role == UserRole::Admin;

    let total: i64 = sqlx::query_scalar(
        r#"
        SELECT COUNT(*)::BIGINT
        FROM audit_logs
        WHERE ($1 = '' OR username ILIKE $2 OR summary ILIKE $2 OR COALESCE(entity_id, '') ILIKE $2)
          AND ($3 = '' OR action = $3)
          AND ($4 = '' OR entity_type = $4)
          AND ($5 OR entity_type NOT IN ('SECURITY', 'AUTH'))
        "#,
    )
    .bind(&q)
    .bind(&pattern)
    .bind(&action)
    .bind(&entity_type)
    .bind(is_admin)
    .fetch_one(&state.db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "count audit logs"))?;

    let items = sqlx::query_as::<_, AuditLogRow>(
        r#"
        SELECT
            id, user_id, username, user_role, action, entity_type, entity_id,
            summary, details, created_at
        FROM audit_logs
        WHERE ($1 = '' OR username ILIKE $2 OR summary ILIKE $2 OR COALESCE(entity_id, '') ILIKE $2)
          AND ($3 = '' OR action = $3)
          AND ($4 = '' OR entity_type = $4)
          AND ($5 OR entity_type NOT IN ('SECURITY', 'AUTH'))
        ORDER BY created_at DESC
        LIMIT $6 OFFSET $7
        "#,
    )
    .bind(&q)
    .bind(&pattern)
    .bind(&action)
    .bind(&entity_type)
    .bind(is_admin)
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "list audit logs"))?;

    Ok(Json(AuditLogListResponse { total, items }))
}

