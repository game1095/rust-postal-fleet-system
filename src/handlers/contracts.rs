use std::path::PathBuf;

use axum::{
    Extension, Json,
    body::Body,
    extract::{Multipart, Path, State},
    http::{StatusCode, header},
    response::Response,
};
use chrono::{Datelike, NaiveTime};
use rust_decimal::Decimal;
use sqlx::{PgPool, Postgres, Transaction};
use uuid::Uuid;

use crate::{
    auth::require_editor,
    error::AppError,
    models::{
        AuthUser, ContractDetailResponse, ContractStatus, ContractStopDetail, ContractSummaryRow,
        ContractUpsertPayload, ContractVehicleRow, StopInput, VehicleInput,
    },
    state::AppState,
};

const MAX_PDF_BYTES: usize = 25 * 1024 * 1024;

fn parse_optional_time(input: &Option<String>) -> Result<Option<NaiveTime>, AppError> {
    let Some(raw) = input else {
        return Ok(None);
    };
    let s = raw.trim();
    if s.is_empty() {
        return Ok(None);
    }
    NaiveTime::parse_from_str(s, "%H:%M:%S")
        .or_else(|_| NaiveTime::parse_from_str(s, "%H:%M"))
        .map(Some)
        .map_err(|_| AppError::BadRequest(format!("รูปแบบเวลาไม่ถูกต้อง: {s} (ต้องเป็น HH:MM)")))
}

fn validate_contract_payload(payload: &ContractUpsertPayload) -> Result<(), AppError> {
    if payload.contract_number.trim().is_empty() {
        return Err(AppError::BadRequest("กรุณากรอกเลขที่สัญญา".to_string()));
    }
    if payload.vendor_name.trim().is_empty() {
        return Err(AppError::BadRequest("กรุณากรอกชื่อคู่ค้า".to_string()));
    }
    if payload.employer_name.trim().is_empty() {
        return Err(AppError::BadRequest("กรุณากรอกชื่อผู้ว่าจ้าง".to_string()));
    }
    if payload.end_date < payload.start_date {
        return Err(AppError::BadRequest(
            "วันสิ้นสุดสัญญาต้องไม่น้อยกว่าวันเริ่มสัญญา".to_string(),
        ));
    }
    if payload.monthly_fee < Decimal::ZERO {
        return Err(AppError::BadRequest("ค่าจ้างต่อเดือนต้องไม่ติดลบ".to_string()));
    }
    if payload.daily_distance_km < Decimal::ZERO {
        return Err(AppError::BadRequest("ระยะทางต่อวันต้องไม่ติดลบ".to_string()));
    }
    if payload.vehicle_count < 1 {
        return Err(AppError::BadRequest("จำนวนรถต้องอย่างน้อย 1 คัน".to_string()));
    }
    for v in &payload.vehicles {
        if v.license_plate.trim().is_empty() {
            return Err(AppError::BadRequest("กรุณากรอกทะเบียนรถให้ครบถ้วน".to_string()));
        }
    }
    for s in &payload.stops {
        if s.stop_order < 1 {
            return Err(AppError::BadRequest("ลำดับจุดจอดต้องเริ่มจาก 1".to_string()));
        }
    }
    Ok(())
}

async fn insert_vehicles_and_stops(
    tx: &mut Transaction<'_, Postgres>,
    contract_id: Uuid,
    vehicles: &[VehicleInput],
    stops: &[StopInput],
) -> Result<(), AppError> {
    for v in vehicles {
        sqlx::query(
            r#"
            INSERT INTO contract_vehicles (contract_id, license_plate, vehicle_type)
            VALUES ($1, $2, $3)
            "#,
        )
        .bind(contract_id)
        .bind(v.license_plate.trim())
        .bind(
            v.vehicle_type
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty()),
        )
        .execute(&mut **tx)
        .await
        .map_err(|e| AppError::from_sqlx(e, "insert contract vehicle"))?;
    }

    for s in stops {
        let arr = parse_optional_time(&s.arrival_time)?;
        let dep = parse_optional_time(&s.departure_time)?;

        sqlx::query(
            r#"
            INSERT INTO contract_stops (contract_id, post_office_id, stop_order, direction, arrival_time, departure_time)
            VALUES ($1, $2, $3, $4, $5, $6)
            "#,
        )
        .bind(contract_id)
        .bind(s.post_office_id)
        .bind(s.stop_order)
        .bind(s.direction)
        .bind(arr)
        .bind(dep)
        .execute(&mut **tx)
        .await
        .map_err(|e| AppError::from_sqlx(e, "insert contract stop"))?;
    }

    Ok(())
}

pub async fn fetch_contract_detail(
    pool: &PgPool,
    contract_id: Uuid,
) -> Result<ContractDetailResponse, AppError> {
    let summary = sqlx::query_as::<_, ContractSummaryRow>(
        r#"
        SELECT
            id, route_id, route_code, route_name, contract_number, monthly_fee,
            vendor_name, start_date, end_date, vehicle_count, daily_distance_km,
            employer_name, contract_type, pdf_file_path, status, replaced_by_contract_id,
            created_at, updated_at, duration_years, duration_months, total_months,
            total_contract_fee, monthly_distance_km
        FROM v_contracts_summary
        WHERE id = $1
        "#,
    )
    .bind(contract_id)
    .fetch_optional(pool)
    .await
    .map_err(|e| AppError::from_sqlx(e, "fetch contract summary"))?
    .ok_or_else(|| AppError::NotFound("ไม่พบข้อมูลสัญญา".to_string()))?;

    let vehicles = sqlx::query_as::<_, ContractVehicleRow>(
        r#"
        SELECT id, contract_id, license_plate, vehicle_type
        FROM contract_vehicles
        WHERE contract_id = $1
        ORDER BY created_at ASC, id ASC
        "#,
    )
    .bind(contract_id)
    .fetch_all(pool)
    .await
    .map_err(|e| AppError::from_sqlx(e, "fetch contract vehicles"))?;

    let stops = sqlx::query_as::<_, ContractStopDetail>(
        r#"
        SELECT
            cs.id,
            cs.contract_id,
            cs.post_office_id,
            po.office_code,
            po.name AS office_name,
            po.latitude,
            po.longitude,
            cs.stop_order,
            cs.direction,
            cs.arrival_time,
            cs.departure_time
        FROM contract_stops cs
        JOIN post_offices po ON po.id = cs.post_office_id
        WHERE cs.contract_id = $1
        ORDER BY cs.direction ASC, cs.stop_order ASC
        "#,
    )
    .bind(contract_id)
    .fetch_all(pool)
    .await
    .map_err(|e| AppError::from_sqlx(e, "fetch contract stops"))?;

    let pdf_url = summary
        .pdf_file_path
        .as_ref()
        .map(|_| format!("/api/contracts/{contract_id}/pdf"));

    Ok(ContractDetailResponse {
        summary,
        pdf_url,
        vehicles,
        stops,
    })
}

pub async fn replace_route_contract(
    State(state): State<AppState>,
    Extension(user): Extension<AuthUser>,
    Path(route_id): Path<Uuid>,
    Json(payload): Json<ContractUpsertPayload>,
) -> Result<(StatusCode, Json<ContractDetailResponse>), AppError> {
    require_editor(&user)?;
    validate_contract_payload(&payload)?;

    let mut tx = state
        .db
        .begin()
        .await
        .map_err(|e| AppError::from_sqlx(e, "begin replace contract tx"))?;

    let current_active_id: Option<Uuid> =
        sqlx::query_scalar("SELECT active_contract_id FROM routes WHERE id = $1 FOR UPDATE")
            .bind(route_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|e| AppError::from_sqlx(e, "lock route"))?
            .ok_or_else(|| AppError::NotFound("ไม่พบเส้นทางขนส่ง".to_string()))?;

    let new_contract_id: Uuid = sqlx::query_scalar(
        r#"
        INSERT INTO contracts (
            route_id, contract_number, monthly_fee, vendor_name,
            start_date, end_date, vehicle_count, daily_distance_km,
            employer_name, contract_type, status
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'ACTIVE')
        RETURNING id
        "#,
    )
    .bind(route_id)
    .bind(payload.contract_number.trim())
    .bind(payload.monthly_fee)
    .bind(payload.vendor_name.trim())
    .bind(payload.start_date)
    .bind(payload.end_date)
    .bind(payload.vehicle_count)
    .bind(payload.daily_distance_km)
    .bind(payload.employer_name.trim())
    .bind(payload.contract_type)
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| AppError::from_sqlx(e, "insert replacement contract"))?;

    insert_vehicles_and_stops(&mut tx, new_contract_id, &payload.vehicles, &payload.stops).await?;

    if let Some(old_id) = current_active_id {
        sqlx::query(
            r#"
            UPDATE contracts
            SET status = 'REPLACED', replaced_by_contract_id = $1
            WHERE id = $2
            "#,
        )
        .bind(new_contract_id)
        .bind(old_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| AppError::from_sqlx(e, "mark previous contract replaced"))?;
    }

    sqlx::query("UPDATE routes SET active_contract_id = $1 WHERE id = $2")
        .bind(new_contract_id)
        .bind(route_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| AppError::from_sqlx(e, "update route active contract"))?;

    tx.commit()
        .await
        .map_err(|e| AppError::from_sqlx(e, "commit replace contract tx"))?;

    let detail = fetch_contract_detail(&state.db, new_contract_id).await?;
    Ok((StatusCode::CREATED, Json(detail)))
}

pub async fn update_contract(
    State(state): State<AppState>,
    Extension(user): Extension<AuthUser>,
    Path(contract_id): Path<Uuid>,
    Json(payload): Json<ContractUpsertPayload>,
) -> Result<Json<ContractDetailResponse>, AppError> {
    require_editor(&user)?;
    validate_contract_payload(&payload)?;

    let mut tx = state
        .db
        .begin()
        .await
        .map_err(|e| AppError::from_sqlx(e, "begin update contract tx"))?;

    let status: ContractStatus =
        sqlx::query_scalar("SELECT status FROM contracts WHERE id = $1 FOR UPDATE")
            .bind(contract_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|e| AppError::from_sqlx(e, "lock contract"))?
            .ok_or_else(|| AppError::NotFound("ไม่พบสัญญา".to_string()))?;

    if matches!(status, ContractStatus::Replaced | ContractStatus::Expired) {
        return Err(AppError::Conflict(
            "สัญญาที่ถูกแทนที่หรือหมดอายุแล้ว ถูกล็อกเป็นแบบอ่านอย่างเดียว (Read-only)".to_string(),
        ));
    }

    sqlx::query(
        r#"
        UPDATE contracts
        SET contract_number = $2,
            monthly_fee = $3,
            vendor_name = $4,
            start_date = $5,
            end_date = $6,
            vehicle_count = $7,
            daily_distance_km = $8,
            employer_name = $9,
            contract_type = $10
        WHERE id = $1
        "#,
    )
    .bind(contract_id)
    .bind(payload.contract_number.trim())
    .bind(payload.monthly_fee)
    .bind(payload.vendor_name.trim())
    .bind(payload.start_date)
    .bind(payload.end_date)
    .bind(payload.vehicle_count)
    .bind(payload.daily_distance_km)
    .bind(payload.employer_name.trim())
    .bind(payload.contract_type)
    .execute(&mut *tx)
    .await
    .map_err(|e| AppError::from_sqlx(e, "update contract fields"))?;

    sqlx::query("DELETE FROM contract_vehicles WHERE contract_id = $1")
        .bind(contract_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| AppError::from_sqlx(e, "clear contract vehicles"))?;

    sqlx::query("DELETE FROM contract_stops WHERE contract_id = $1")
        .bind(contract_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| AppError::from_sqlx(e, "clear contract stops"))?;

    insert_vehicles_and_stops(&mut tx, contract_id, &payload.vehicles, &payload.stops).await?;

    tx.commit()
        .await
        .map_err(|e| AppError::from_sqlx(e, "commit update contract tx"))?;

    let detail = fetch_contract_detail(&state.db, contract_id).await?;
    Ok(Json(detail))
}

#[derive(sqlx::FromRow)]
struct ContractPdfMeta {
    status: ContractStatus,
    start_date: chrono::NaiveDate,
}

pub async fn upload_contract_pdf(
    State(state): State<AppState>,
    Extension(user): Extension<AuthUser>,
    Path(contract_id): Path<Uuid>,
    mut multipart: Multipart,
) -> Result<Json<ContractDetailResponse>, AppError> {
    require_editor(&user)?;

    let meta = sqlx::query_as::<_, ContractPdfMeta>(
        "SELECT status, start_date FROM contracts WHERE id = $1",
    )
    .bind(contract_id)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "lookup contract for pdf"))?
    .ok_or_else(|| AppError::NotFound("ไม่พบสัญญา".to_string()))?;

    if matches!(
        meta.status,
        ContractStatus::Replaced | ContractStatus::Expired
    ) {
        return Err(AppError::Conflict(
            "สัญญาที่ถูกแทนที่หรือหมดอายุแล้วไม่สามารถแก้ไขเอกสารแนบได้".to_string(),
        ));
    }

    let mut pdf_bytes: Option<Vec<u8>> = None;
    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| AppError::BadRequest(format!("ไม่สามารถอ่านข้อมูลไฟล์อัปโหลดได้: {e}")))?
    {
        let data = field
            .bytes()
            .await
            .map_err(|e| AppError::BadRequest(format!("อ่านข้อมูลไฟล์ล้มเหลว: {e}")))?;
        if !data.is_empty() {
            if data.len() > MAX_PDF_BYTES {
                return Err(AppError::BadRequest("ไฟล์ PDF ต้องมีขนาดไม่เกิน 25 MB".to_string()));
            }
            pdf_bytes = Some(data.to_vec());
            break;
        }
    }

    let bytes =
        pdf_bytes.ok_or_else(|| AppError::BadRequest("กรุณาเลือกไฟล์ PDF เพื่ออัปโหลด".to_string()))?;

    if bytes.len() < 5 || &bytes[..5] != b"%PDF-" {
        return Err(AppError::BadRequest(
            "ไฟล์ที่อัปโหลดไม่ใช่ไฟล์ PDF ที่ถูกต้อง (ไม่พบ %PDF- signature)".to_string(),
        ));
    }

    let year = meta.start_date.year();
    let relative_path = PathBuf::from("contracts")
        .join(year.to_string())
        .join(format!("{contract_id}.pdf"));
    let full_path = state.storage_dir.join(&relative_path);

    if let Some(parent) = full_path.parent() {
        tokio::fs::create_dir_all(parent)
            .await
            .map_err(|e| AppError::Internal(format!("Failed to create storage directory: {e}")))?;
    }

    tokio::fs::write(&full_path, &bytes)
        .await
        .map_err(|e| AppError::Internal(format!("Failed to write PDF file: {e}")))?;

    let rel_str = relative_path.to_string_lossy().replace('\\', "/");
    sqlx::query("UPDATE contracts SET pdf_file_path = $2 WHERE id = $1")
        .bind(contract_id)
        .bind(&rel_str)
        .execute(&state.db)
        .await
        .map_err(|e| AppError::from_sqlx(e, "update contract pdf_file_path"))?;

    let detail = fetch_contract_detail(&state.db, contract_id).await?;
    Ok(Json(detail))
}

pub async fn delete_contract(
    State(state): State<AppState>,
    Extension(user): Extension<AuthUser>,
    Path(contract_id): Path<Uuid>,
) -> Result<StatusCode, AppError> {
    require_editor(&user)?;

    let mut tx = state
        .db
        .begin()
        .await
        .map_err(|e| AppError::from_sqlx(e, "begin delete contract tx"))?;

    let pdf_path: Option<Option<String>> =
        sqlx::query_scalar("SELECT pdf_file_path FROM contracts WHERE id = $1 FOR UPDATE")
            .bind(contract_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|e| AppError::from_sqlx(e, "lock contract for delete"))?;

    let Some(pdf_rel) = pdf_path else {
        return Err(AppError::NotFound("ไม่พบสัญญา".to_string()));
    };

    sqlx::query("UPDATE routes SET active_contract_id = NULL WHERE active_contract_id = $1")
        .bind(contract_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| AppError::from_sqlx(e, "clear route active_contract_id"))?;

    sqlx::query("UPDATE contracts SET replaced_by_contract_id = NULL WHERE replaced_by_contract_id = $1")
        .bind(contract_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| AppError::from_sqlx(e, "clear replaced_by_contract_id"))?;

    sqlx::query("DELETE FROM contracts WHERE id = $1")
        .bind(contract_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| AppError::from_sqlx(e, "delete contract"))?;

    tx.commit()
        .await
        .map_err(|e| AppError::from_sqlx(e, "commit delete contract tx"))?;

    if let Some(rel) = pdf_rel
        && let Ok(storage_root) = tokio::fs::canonicalize(&state.storage_dir).await
        && let Ok(target) = tokio::fs::canonicalize(state.storage_dir.join(rel)).await
        && target.starts_with(&storage_root)
    {
        let _ = tokio::fs::remove_file(target).await;
    }

    Ok(StatusCode::NO_CONTENT)
}

pub async fn get_contract_detail(
    State(state): State<AppState>,
    Path(contract_id): Path<Uuid>,
) -> Result<Json<ContractDetailResponse>, AppError> {
    let detail = fetch_contract_detail(&state.db, contract_id).await?;
    Ok(Json(detail))
}

#[derive(sqlx::FromRow)]
struct ContractDownloadInfo {
    contract_number: String,
    pdf_file_path: Option<String>,
}

pub async fn download_contract_pdf(
    State(state): State<AppState>,
    Path(contract_id): Path<Uuid>,
) -> Result<Response, AppError> {
    let row = sqlx::query_as::<_, ContractDownloadInfo>(
        "SELECT contract_number, pdf_file_path FROM contracts WHERE id = $1",
    )
    .bind(contract_id)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "lookup contract pdf"))?
    .ok_or_else(|| AppError::NotFound("ไม่พบสัญญา".to_string()))?;

    let rel_path = row
        .pdf_file_path
        .ok_or_else(|| AppError::NotFound("สัญญานี้ยังไม่มีไฟล์ PDF แนบ".to_string()))?;

    let storage_root = tokio::fs::canonicalize(&state.storage_dir)
        .await
        .map_err(|e| AppError::Internal(format!("Storage root unavailable: {e}")))?;
    let target = tokio::fs::canonicalize(state.storage_dir.join(rel_path))
        .await
        .map_err(|_| AppError::NotFound("ไม่พบไฟล์ PDF ในระบบจัดเก็บ".to_string()))?;

    if !target.starts_with(&storage_root) {
        return Err(AppError::Forbidden("Invalid file path".to_string()));
    }

    let bytes = tokio::fs::read(&target)
        .await
        .map_err(|e| AppError::Internal(format!("Failed to read PDF file: {e}")))?;

    let safe_name: String = row
        .contract_number
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let disposition = format!("inline; filename=\"{safe_name}.pdf\"");

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "application/pdf")
        .header(header::CONTENT_DISPOSITION, disposition)
        .body(Body::from(bytes))
        .map_err(|e| AppError::Internal(format!("Failed to build response: {e}")))
}

