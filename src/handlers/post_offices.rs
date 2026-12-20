use axum::{
    Extension, Json,
    extract::{Path, Query, State},
    http::StatusCode,
};
use serde::Deserialize;
use uuid::Uuid;

use crate::{
    auth::require_editor,
    error::AppError,
    handlers::audit::log_audit,
    models::{AuthUser, PostOfficePayload, PostOfficeRow},
    state::AppState,
};

#[derive(Debug, Deserialize)]
pub struct SearchQuery {
    pub q: Option<String>,
}

fn validate_post_office(payload: &PostOfficePayload) -> Result<(), AppError> {
    let code = payload.office_code.trim();
    let name = payload.name.trim();
    if code.is_empty() || name.is_empty() {
        return Err(AppError::BadRequest(
            "กรุณากรอกรหัสที่ทำการและชื่อที่ทำการไปรษณีย์".to_string(),
        ));
    }
    if code.chars().count() > 20 || name.chars().count() > 255 {
        return Err(AppError::BadRequest(
            "รหัสที่ทำการต้องไม่เกิน 20 ตัวอักษร และชื่อที่ทำการต้องไม่เกิน 255 ตัวอักษร".to_string(),
        ));
    }
    if !payload.latitude.is_finite()
        || !payload.longitude.is_finite()
        || !(-90.0..=90.0).contains(&payload.latitude)
        || !(-180.0..=180.0).contains(&payload.longitude)
    {
        return Err(AppError::BadRequest(
            "พิกัด Latitude (-90 ถึง 90) หรือ Longitude (-180 ถึง 180) ไม่ถูกต้อง".to_string(),
        ));
    }
    Ok(())
}

pub async fn list_post_offices(
    State(state): State<AppState>,
    Query(query): Query<SearchQuery>,
) -> Result<Json<Vec<PostOfficeRow>>, AppError> {
    let q = query.q.unwrap_or_default().trim().to_string();
    let pattern = format!("%{q}%");

    let rows = sqlx::query_as::<_, PostOfficeRow>(
        r#"
        SELECT
            po.id,
            po.office_code,
            po.name,
            po.latitude,
            po.longitude,
            po.created_at,
            po.updated_at,
            COUNT(cs.id)::BIGINT AS stop_ref_count
        FROM post_offices po
        LEFT JOIN contract_stops cs ON cs.post_office_id = po.id
        WHERE ($1 = '' OR po.office_code ILIKE $2 OR po.name ILIKE $2)
        GROUP BY po.id
        ORDER BY po.office_code ASC
        "#,
    )
    .bind(&q)
    .bind(&pattern)
    .fetch_all(&state.db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "list post offices"))?;

    Ok(Json(rows))
}

pub async fn create_post_office(
    State(state): State<AppState>,
    Extension(user): Extension<AuthUser>,
    Json(payload): Json<PostOfficePayload>,
) -> Result<(StatusCode, Json<PostOfficeRow>), AppError> {
    require_editor(&user)?;
    validate_post_office(&payload)?;

    let row = sqlx::query_as::<_, PostOfficeRow>(
        r#"
        INSERT INTO post_offices (office_code, name, latitude, longitude)
        VALUES ($1, $2, $3, $4)
        RETURNING id, office_code, name, latitude, longitude, created_at, updated_at, 0::BIGINT AS stop_ref_count
        "#,
    )
    .bind(payload.office_code.trim())
    .bind(payload.name.trim())
    .bind(payload.latitude)
    .bind(payload.longitude)
    .fetch_one(&state.db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "create post office"))?;

    let id_str = row.id.to_string();
    log_audit(
        &state.db,
        &user,
        "POST_OFFICE_CREATE",
        "POST_OFFICE",
        Some(&id_str),
        &format!("เพิ่มที่ทำการไปรษณีย์ [{}] {}", row.office_code, row.name),
        Some(serde_json::json!({
            "office_code": row.office_code,
            "name": row.name,
            "latitude": row.latitude,
            "longitude": row.longitude
        })),
    )
    .await;

    Ok((StatusCode::CREATED, Json(row)))
}

pub async fn update_post_office(
    State(state): State<AppState>,
    Extension(user): Extension<AuthUser>,
    Path(id): Path<Uuid>,
    Json(payload): Json<PostOfficePayload>,
) -> Result<Json<PostOfficeRow>, AppError> {
    require_editor(&user)?;
    validate_post_office(&payload)?;

    let row = sqlx::query_as::<_, PostOfficeRow>(
        r#"
        UPDATE post_offices
        SET office_code = $2, name = $3, latitude = $4, longitude = $5
        WHERE id = $1
        RETURNING
            id,
            office_code,
            name,
            latitude,
            longitude,
            created_at,
            updated_at,
            (SELECT COUNT(*)::BIGINT FROM contract_stops cs WHERE cs.post_office_id = post_offices.id) AS stop_ref_count
        "#,
    )
    .bind(id)
    .bind(payload.office_code.trim())
    .bind(payload.name.trim())
    .bind(payload.latitude)
    .bind(payload.longitude)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "update post office"))?
    .ok_or_else(|| AppError::NotFound("ไม่พบที่ทำการไปรษณีย์".to_string()))?;

    let id_str = row.id.to_string();
    log_audit(
        &state.db,
        &user,
        "POST_OFFICE_UPDATE",
        "POST_OFFICE",
        Some(&id_str),
        &format!("แก้ไขที่ทำการไปรษณีย์ [{}] {}", row.office_code, row.name),
        Some(serde_json::json!({
            "office_code": row.office_code,
            "name": row.name,
            "latitude": row.latitude,
            "longitude": row.longitude
        })),
    )
    .await;

    Ok(Json(row))
}

pub async fn delete_post_office(
    State(state): State<AppState>,
    Extension(user): Extension<AuthUser>,
    Path(id): Path<Uuid>,
) -> Result<StatusCode, AppError> {
    require_editor(&user)?;

    let ref_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*)::BIGINT FROM contract_stops WHERE post_office_id = $1",
    )
    .bind(id)
    .fetch_one(&state.db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "check post office refs"))?;

    if ref_count > 0 {
        return Err(AppError::Conflict(format!(
            "ไม่สามารถลบที่ทำการไปรษณีย์นี้ได้ เนื่องจากถูกอ้างอิงในจุดจอดสัญญาจำนวน {ref_count} รายการ"
        )));
    }

    let result = sqlx::query("DELETE FROM post_offices WHERE id = $1")
        .bind(id)
        .execute(&state.db)
        .await
        .map_err(|e| AppError::from_sqlx(e, "delete post office"))?;

    if result.rows_affected() == 0 {
        return Err(AppError::NotFound("ไม่พบที่ทำการไปรษณีย์".to_string()));
    }

    let id_str = id.to_string();
    log_audit(
        &state.db,
        &user,
        "POST_OFFICE_DELETE",
        "POST_OFFICE",
        Some(&id_str),
        &format!("ลบที่ทำการไปรษณีย์รหัส {id_str}"),
        None,
    )
    .await;

    Ok(StatusCode::NO_CONTENT)
}

