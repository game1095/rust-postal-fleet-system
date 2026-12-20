use axum::{
    Extension, Json,
    extract::{Path, State},
    http::StatusCode,
};
use rust_decimal::Decimal;
use uuid::Uuid;

use crate::{
    auth::require_editor,
    error::AppError,
    handlers::{audit::log_audit, contracts::fetch_contract_detail},
    models::{
        AuthUser, CareerSummary, ContractDetailResponse, CreateRoutePayload, RouteHistoryResponse,
        RouteListItem, UpdateRoutePayload,
    },
    state::AppState,
};

pub async fn list_routes(
    State(state): State<AppState>,
) -> Result<Json<Vec<RouteListItem>>, AppError> {
    let rows = sqlx::query_as::<_, RouteListItem>(
        r#"
        SELECT
            r.id,
            r.route_code,
            r.name,
            r.active_contract_id,
            r.created_at,
            r.updated_at,
            vcs.contract_number,
            vcs.vendor_name,
            vcs.employer_name,
            vcs.start_date,
            vcs.end_date,
            vcs.monthly_fee,
            vcs.total_contract_fee,
            vcs.duration_years,
            vcs.duration_months,
            vcs.total_months,
            vcs.vehicle_count,
            COALESCE(
                (
                    SELECT ARRAY_AGG(cv.license_plate::TEXT ORDER BY cv.created_at ASC, cv.id ASC)
                    FROM contract_vehicles cv
                    WHERE cv.contract_id = r.active_contract_id
                ),
                ARRAY[]::TEXT[]
            ) AS vehicle_plates,
            COALESCE(
                (
                    SELECT ARRAY_AGG(COALESCE(BTRIM(cv.vehicle_type), '')::TEXT ORDER BY cv.created_at ASC, cv.id ASC)
                    FROM contract_vehicles cv
                    WHERE cv.contract_id = r.active_contract_id
                ),
                ARRAY[]::TEXT[]
            ) AS vehicle_types,
            (
                SELECT COUNT(*)::BIGINT
                FROM contract_stops cs
                WHERE cs.contract_id = r.active_contract_id
            ) AS stop_count,
            (
                SELECT COUNT(*)::BIGINT
                FROM contract_stops cs
                WHERE cs.contract_id = r.active_contract_id
                  AND (cs.arrival_time IS NOT NULL OR cs.departure_time IS NOT NULL)
            ) AS timed_stop_count,
            (
                SELECT COUNT(DISTINCT cs.schedule_no)::BIGINT
                FROM contract_stops cs
                WHERE cs.contract_id = r.active_contract_id
            ) AS schedule_count,
            vcs.daily_distance_km,
            vcs.monthly_distance_km,
            vcs.contract_type,
            vcs.status AS contract_status,
            (vcs.pdf_file_path IS NOT NULL) AS has_pdf,
            CASE
                WHEN vcs.end_date IS NOT NULL THEN (vcs.end_date - CURRENT_DATE)::INT
                ELSE NULL
            END AS days_remaining,
            (SELECT COUNT(*)::BIGINT FROM contracts c WHERE c.route_id = r.id) AS history_count
        FROM routes r
        LEFT JOIN v_contracts_summary vcs ON vcs.id = r.active_contract_id
        ORDER BY r.route_code ASC
        "#,
    )
    .fetch_all(&state.db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "list routes"))?;

    Ok(Json(rows))
}

pub async fn create_route(
    State(state): State<AppState>,
    Extension(user): Extension<AuthUser>,
    Json(payload): Json<CreateRoutePayload>,
) -> Result<(StatusCode, Json<RouteListItem>), AppError> {
    require_editor(&user)?;
    let code = payload.route_code.trim();
    let name = payload.name.trim();
    if code.is_empty() || name.is_empty() {
        return Err(AppError::BadRequest(
            "กรุณากรอกรหัสเส้นทางและชื่อเส้นทาง".to_string(),
        ));
    }
    if code.chars().count() > 50 || name.chars().count() > 255 {
        return Err(AppError::BadRequest(
            "รหัสเส้นทางต้องไม่เกิน 50 ตัวอักษร และชื่อเส้นทางต้องไม่เกิน 255 ตัวอักษร".to_string(),
        ));
    }

    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO routes (route_code, name) VALUES ($1, $2) RETURNING id",
    )
    .bind(payload.route_code.trim())
    .bind(payload.name.trim())
    .fetch_one(&state.db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "create route"))?;

    let created = sqlx::query_as::<_, RouteListItem>(
        r#"
        SELECT
            id, route_code, name, active_contract_id, created_at, updated_at,
            NULL::VARCHAR AS contract_number,
            NULL::VARCHAR AS vendor_name,
            NULL::VARCHAR AS employer_name,
            NULL::DATE AS start_date,
            NULL::DATE AS end_date,
            NULL::NUMERIC AS monthly_fee,
            NULL::NUMERIC AS total_contract_fee,
            NULL::INT AS duration_years,
            NULL::INT AS duration_months,
            NULL::INT AS total_months,
            NULL::INT AS vehicle_count,
            ARRAY[]::TEXT[] AS vehicle_plates,
            ARRAY[]::TEXT[] AS vehicle_types,
            0::BIGINT AS stop_count,
            0::BIGINT AS timed_stop_count,
            0::BIGINT AS schedule_count,
            NULL::NUMERIC AS daily_distance_km,
            NULL::NUMERIC AS monthly_distance_km,
            NULL::contract_type AS contract_type,
            NULL::contract_status AS contract_status,
            FALSE AS has_pdf,
            NULL::INT AS days_remaining,
            0::BIGINT AS history_count
        FROM routes WHERE id = $1
        "#,
    )
    .bind(id)
    .fetch_one(&state.db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "fetch created route"))?;

    let id_str = created.id.to_string();
    log_audit(
        &state.db,
        &user,
        "ROUTE_CREATE",
        "ROUTE",
        Some(&id_str),
        &format!("สร้างเส้นทาง [{}] {}", created.route_code, created.name),
        Some(serde_json::json!({ "route_code": created.route_code, "name": created.name })),
    )
    .await;

    Ok((StatusCode::CREATED, Json(created)))
}

pub async fn update_route(
    State(state): State<AppState>,
    Extension(user): Extension<AuthUser>,
    Path(id): Path<Uuid>,
    Json(payload): Json<UpdateRoutePayload>,
) -> Result<Json<serde_json::Value>, AppError> {
    require_editor(&user)?;
    let name = payload.name.trim();
    if name.is_empty() {
        return Err(AppError::BadRequest("กรุณากรอกชื่อเส้นทาง".to_string()));
    }
    if name.chars().count() > 255 {
        return Err(AppError::BadRequest(
            "ชื่อเส้นทางต้องไม่เกิน 255 ตัวอักษร".to_string(),
        ));
    }
    if let Some(code) = payload.route_code.as_deref().map(str::trim)
        && code.chars().count() > 50
    {
        return Err(AppError::BadRequest(
            "รหัสเส้นทางต้องไม่เกิน 50 ตัวอักษร".to_string(),
        ));
    }

    let res = if let Some(code) = payload.route_code.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        sqlx::query("UPDATE routes SET route_code = $2, name = $3 WHERE id = $1")
            .bind(id)
            .bind(code)
            .bind(payload.name.trim())
            .execute(&state.db)
            .await
    } else {
        sqlx::query("UPDATE routes SET name = $2 WHERE id = $1")
            .bind(id)
            .bind(payload.name.trim())
            .execute(&state.db)
            .await
    }
    .map_err(|e| AppError::from_sqlx(e, "update route"))?;

    if res.rows_affected() == 0 {
        return Err(AppError::NotFound("ไม่พบเส้นทางขนส่ง".to_string()));
    }

    let id_str = id.to_string();
    log_audit(
        &state.db,
        &user,
        "ROUTE_UPDATE",
        "ROUTE",
        Some(&id_str),
        &format!("แก้ไขเส้นทางเป็น {}", payload.name.trim()),
        Some(serde_json::json!({
            "route_code": payload.route_code,
            "name": payload.name.trim()
        })),
    )
    .await;

    Ok(Json(serde_json::json!({ "ok": true })))
}

pub async fn delete_route(
    State(state): State<AppState>,
    Extension(user): Extension<AuthUser>,
    Path(id): Path<Uuid>,
) -> Result<StatusCode, AppError> {
    require_editor(&user)?;

    let mut tx = state
        .db
        .begin()
        .await
        .map_err(|e| AppError::from_sqlx(e, "begin delete route tx"))?;

    let exists: Option<Uuid> =
        sqlx::query_scalar("SELECT id FROM routes WHERE id = $1 FOR UPDATE")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|e| AppError::from_sqlx(e, "lock route for delete"))?;

    if exists.is_none() {
        return Err(AppError::NotFound("ไม่พบเส้นทางขนส่ง".to_string()));
    }

    let pdf_paths: Vec<Option<String>> =
        sqlx::query_scalar("SELECT pdf_file_path FROM contracts WHERE route_id = $1")
            .bind(id)
            .fetch_all(&mut *tx)
            .await
            .map_err(|e| AppError::from_sqlx(e, "collect route pdf paths"))?;

    sqlx::query("UPDATE routes SET active_contract_id = NULL WHERE id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(|e| AppError::from_sqlx(e, "clear active_contract_id"))?;

    sqlx::query("UPDATE contracts SET replaced_by_contract_id = NULL WHERE route_id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(|e| AppError::from_sqlx(e, "clear replaced_by_contract_id"))?;

    sqlx::query("DELETE FROM contracts WHERE route_id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(|e| AppError::from_sqlx(e, "delete route contracts"))?;

    sqlx::query("DELETE FROM routes WHERE id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(|e| AppError::from_sqlx(e, "delete route"))?;

    tx.commit()
        .await
        .map_err(|e| AppError::from_sqlx(e, "commit delete route tx"))?;

    if let Ok(storage_root) = tokio::fs::canonicalize(&state.storage_dir).await {
        for rel in pdf_paths.into_iter().flatten() {
            if let Ok(target) = tokio::fs::canonicalize(state.storage_dir.join(rel)).await
                && target.starts_with(&storage_root)
            {
                let _ = tokio::fs::remove_file(target).await;
            }
        }
    }

    let id_str = id.to_string();
    log_audit(
        &state.db,
        &user,
        "ROUTE_DELETE",
        "ROUTE",
        Some(&id_str),
        &format!("ลบเส้นทางรหัส {id_str} และสัญญาในเส้นทาง"),
        None,
    )
    .await;

    Ok(StatusCode::NO_CONTENT)
}

#[derive(sqlx::FromRow)]
struct RouteMeta {
    id: Uuid,
    route_code: String,
    name: String,
    active_contract_id: Option<Uuid>,
}

pub async fn get_route_history(
    State(state): State<AppState>,
    Path(route_id): Path<Uuid>,
) -> Result<Json<RouteHistoryResponse>, AppError> {
    let route = sqlx::query_as::<_, RouteMeta>(
        "SELECT id, route_code, name, active_contract_id FROM routes WHERE id = $1",
    )
    .bind(route_id)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "lookup route for history"))?
    .ok_or_else(|| AppError::NotFound("ไม่พบเส้นทางขนส่ง".to_string()))?;

    let contract_ids: Vec<Uuid> = sqlx::query_scalar(
        r#"
        SELECT id
        FROM contracts
        WHERE route_id = $1
        ORDER BY
            CASE status WHEN 'ACTIVE' THEN 0 WHEN 'DRAFT' THEN 1 ELSE 2 END ASC,
            start_date DESC,
            created_at DESC
        "#,
    )
    .bind(route_id)
    .fetch_all(&state.db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "list route contract ids"))?;

    let mut contracts: Vec<ContractDetailResponse> = Vec::with_capacity(contract_ids.len());
    let mut total_months: i64 = 0;
    let mut total_budget = Decimal::ZERO;
    let mut total_distance_km_per_day = Decimal::ZERO;

    for cid in contract_ids {
        let detail = fetch_contract_detail(&state.db, cid).await?;
        total_months += detail.summary.total_months as i64;
        total_budget += detail.summary.total_contract_fee;
        total_distance_km_per_day += detail.summary.daily_distance_km;
        contracts.push(detail);
    }

    Ok(Json(RouteHistoryResponse {
        route_id: route.id,
        route_code: route.route_code,
        route_name: route.name,
        active_contract_id: route.active_contract_id,
        career_summary: CareerSummary {
            total_contracts: contracts.len(),
            total_months,
            total_budget,
            total_distance_km_per_day,
        },
        contracts,
    }))
}

