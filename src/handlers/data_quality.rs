use std::collections::{HashMap, HashSet};

use axum::{Json, extract::State};
use chrono::{NaiveTime, Timelike, Utc};
use rust_decimal::Decimal;
use serde::Serialize;
use uuid::Uuid;

use crate::{
    error::AppError,
    models::ContractType,
    state::AppState,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum IssueSeverity {
    Critical,
    Warning,
    Info,
}

#[derive(Debug, Serialize)]
pub struct DataQualityIssue {
    pub id: String,
    pub category: String,
    pub category_label: String,
    pub severity: IssueSeverity,
    pub entity_type: String,
    pub entity_code: String,
    pub entity_name: String,
    pub route_id: Option<Uuid>,
    pub title: String,
    pub description: String,
    pub fix_path: String,
}

#[derive(Debug, Serialize)]
pub struct DataQualityCategoryCount {
    pub category: String,
    pub label: String,
    pub severity: IssueSeverity,
    pub count: usize,
}

#[derive(Debug, Serialize)]
pub struct DataQualitySummary {
    pub health_score: u32,
    pub total_routes: usize,
    pub healthy_routes: usize,
    pub total_post_offices: usize,
    pub total_issues: usize,
    pub critical_count: usize,
    pub warning_count: usize,
    pub info_count: usize,
    pub checked_at: String,
}

#[derive(Debug, Serialize)]
pub struct DataQualityReport {
    pub summary: DataQualitySummary,
    pub categories: Vec<DataQualityCategoryCount>,
    pub issues: Vec<DataQualityIssue>,
}

#[derive(Debug, sqlx::FromRow)]
struct RouteHealthRow {
    route_id: Uuid,
    route_code: String,
    route_name: String,
    active_contract_id: Option<Uuid>,
    contract_number: Option<String>,
    contract_type: Option<ContractType>,
    daily_distance_km: Option<Decimal>,
    vehicle_count: Option<i32>,
    has_pdf: bool,
    recorded_vehicles: i64,
    missing_spec_vehicles: i64,
    stop_count: i64,
    timed_stop_count: i64,
}

#[derive(Debug, sqlx::FromRow)]
struct ActivePlateRow {
    route_id: Uuid,
    route_code: String,
    route_name: String,
    contract_number: String,
    license_plate: String,
}

#[derive(Debug, sqlx::FromRow)]
struct StopTimeRow {
    route_id: Uuid,
    route_code: String,
    route_name: String,
    schedule_name: String,
    office_name: String,
    arrival_time: Option<NaiveTime>,
    departure_time: Option<NaiveTime>,
}

#[derive(Debug, sqlx::FromRow)]
struct OfficeHealthRow {
    office_code: String,
    name: String,
    latitude: f64,
    longitude: f64,
    active_stop_refs: i64,
}

fn is_invalid_same_stop_time_order(arr: NaiveTime, dep: NaiveTime) -> bool {
    let arr_min = arr.hour() as i32 * 60 + arr.minute() as i32;
    let dep_min = dep.hour() as i32 * 60 + dep.minute() as i32;
    // Allow overnight crossover (e.g. arrive 23:50, depart 00:10 -> diff > 12h),
    // flag clear backward timestamps (e.g. arrive 14:00, depart 13:30).
    dep_min < arr_min && (arr_min - dep_min) < 12 * 60
}

fn compute_health_score(
    total_routes: usize,
    critical: usize,
    warning: usize,
    info: usize,
) -> u32 {
    if total_routes == 0 {
        return 100;
    }
    let scale = (total_routes as f64).max(10.0);
    let penalty = (critical as f64 * 8.0 + warning as f64 * 2.5 + info as f64 * 0.6)
        * (20.0 / scale).min(1.5);
    (100.0 - penalty).clamp(0.0, 100.0).round() as u32
}

pub async fn get_data_quality_report(
    State(state): State<AppState>,
) -> Result<Json<DataQualityReport>, AppError> {
    let routes = sqlx::query_as::<_, RouteHealthRow>(
        r#"
        SELECT
            r.id AS route_id,
            r.route_code,
            r.name AS route_name,
            r.active_contract_id,
            c.contract_number,
            c.contract_type,
            c.daily_distance_km,
            c.vehicle_count,
            (c.pdf_file_path IS NOT NULL) AS has_pdf,
            (
                SELECT COUNT(*)::BIGINT
                FROM contract_vehicles cv
                WHERE cv.contract_id = r.active_contract_id
            ) AS recorded_vehicles,
            (
                SELECT COUNT(*)::BIGINT
                FROM contract_vehicles cv
                WHERE cv.contract_id = r.active_contract_id
                  AND (
                      cv.vehicle_type IS NULL
                      OR BTRIM(cv.vehicle_type) = ''
                      OR cv.cargo_volume_m3 IS NULL
                      OR cv.fuel_consumption_km_per_l IS NULL
                  )
            ) AS missing_spec_vehicles,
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
            ) AS timed_stop_count
        FROM routes r
        LEFT JOIN contracts c ON c.id = r.active_contract_id
        ORDER BY r.route_code ASC
        "#,
    )
    .fetch_all(&state.db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "data quality routes"))?;

    let active_plates = sqlx::query_as::<_, ActivePlateRow>(
        r#"
        SELECT
            r.id AS route_id,
            r.route_code,
            r.name AS route_name,
            c.contract_number,
            cv.license_plate
        FROM routes r
        JOIN contracts c ON c.id = r.active_contract_id
        JOIN contract_vehicles cv ON cv.contract_id = c.id
        ORDER BY r.route_code ASC
        "#,
    )
    .fetch_all(&state.db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "data quality plates"))?;

    let stop_times = sqlx::query_as::<_, StopTimeRow>(
        r#"
        SELECT
            r.id AS route_id,
            r.route_code,
            r.name AS route_name,
            cs.schedule_name,
            po.name AS office_name,
            cs.arrival_time,
            cs.departure_time
        FROM routes r
        JOIN contract_stops cs ON cs.contract_id = r.active_contract_id
        JOIN post_offices po ON po.id = cs.post_office_id
        WHERE cs.arrival_time IS NOT NULL AND cs.departure_time IS NOT NULL
        ORDER BY r.route_code ASC, cs.schedule_no ASC, cs.stop_order ASC
        "#,
    )
    .fetch_all(&state.db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "data quality stop times"))?;

    let offices = sqlx::query_as::<_, OfficeHealthRow>(
        r#"
        SELECT
            po.office_code,
            po.name,
            po.latitude,
            po.longitude,
            (
                SELECT COUNT(*)::BIGINT
                FROM contract_stops cs
                JOIN routes r ON r.active_contract_id = cs.contract_id
                WHERE cs.post_office_id = po.id
            ) AS active_stop_refs
        FROM post_offices po
        ORDER BY po.office_code ASC
        "#,
    )
    .fetch_all(&state.db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "data quality offices"))?;

    let mut issues: Vec<DataQualityIssue> = Vec::new();
    let mut routes_with_issues: HashSet<Uuid> = HashSet::new();

    // 1. Duplicate license plates across multiple active contracts (CRITICAL)
    let mut plate_map: HashMap<String, Vec<&ActivePlateRow>> = HashMap::new();
    for p in &active_plates {
        let norm: String = p
            .license_plate
            .chars()
            .filter(|c| !c.is_whitespace())
            .collect::<String>()
            .to_lowercase();
        if !norm.is_empty() {
            plate_map.entry(norm).or_default().push(p);
        }
    }
    for (_, entries) in plate_map {
        let unique_routes: HashSet<Uuid> = entries.iter().map(|e| e.route_id).collect();
        if unique_routes.len() > 1 {
            let first = entries[0];
            let route_list = entries
                .iter()
                .map(|e| format!("[{}] {}", e.route_code, e.route_name))
                .collect::<Vec<_>>()
                .join(", ");
            for e in &entries {
                routes_with_issues.insert(e.route_id);
            }
            issues.push(DataQualityIssue {
                id: format!("dup-plate-{}", first.license_plate),
                category: "DUPLICATE_ACTIVE_PLATE".to_string(),
                category_label: "ทะเบียนรถซ้ำข้ามสัญญา".to_string(),
                severity: IssueSeverity::Critical,
                entity_type: "VEHICLE".to_string(),
                entity_code: first.license_plate.clone(),
                entity_name: format!("สัญญา {}", first.contract_number),
                route_id: Some(first.route_id),
                title: format!("พบทะเบียนรถ {} ใช้งานซ้ำพร้อมกัน {} เส้นทาง", first.license_plate, unique_routes.len()),
                description: format!("ถูกผูกอยู่ในสัญญาที่ใช้งานพร้อมกัน: {route_list}"),
                fix_path: format!("/backoffice/routes?routeId={}", first.route_id),
            });
        }
    }

    // 2. Invalid stop departure < arrival (CRITICAL)
    for st in &stop_times {
        if let (Some(arr), Some(dep)) = (st.arrival_time, st.departure_time)
            && is_invalid_same_stop_time_order(arr, dep)
        {
            routes_with_issues.insert(st.route_id);
            issues.push(DataQualityIssue {
                id: format!("bad-time-{}-{}-{}", st.route_id, st.schedule_name, st.office_name),
                category: "INVALID_STOP_TIME".to_string(),
                category_label: "เวลาเข้า-ออกย้อนหลัง".to_string(),
                severity: IssueSeverity::Critical,
                entity_type: "ROUTE".to_string(),
                entity_code: st.route_code.clone(),
                entity_name: st.route_name.clone(),
                route_id: Some(st.route_id),
                title: format!("เวลาออกเร็วกว่าเวลาถึงที่ {}", st.office_name),
                description: format!(
                    "{}: ถึง {} แต่ออก {} — ควรตรวจสอบลำดับเวลา",
                    st.schedule_name,
                    arr.format("%H:%M"),
                    dep.format("%H:%M")
                ),
                fix_path: format!("/backoffice/routes?routeId={}", st.route_id),
            });
        }
    }

    // 3. Per-route & active contract checks
    for r in &routes {
        let fix_path = format!("/backoffice/routes?routeId={}", r.route_id);
        if r.active_contract_id.is_none() {
            routes_with_issues.insert(r.route_id);
            issues.push(DataQualityIssue {
                id: format!("no-contract-{}", r.route_id),
                category: "NO_ACTIVE_CONTRACT".to_string(),
                category_label: "ยังไม่มีสัญญาใช้งาน".to_string(),
                severity: IssueSeverity::Warning,
                entity_type: "ROUTE".to_string(),
                entity_code: r.route_code.clone(),
                entity_name: r.route_name.clone(),
                route_id: Some(r.route_id),
                title: "เส้นทางนี้ยังไม่มีสัญญาใช้งาน".to_string(),
                description: "ไม่สามารถแสดงบนแผนที่ 3D หรือคำนวณต้นทุนในหน้า Analytics ได้".to_string(),
                fix_path,
            });
            continue;
        }

        if let Some(dkm) = r.daily_distance_km
            && dkm <= Decimal::ZERO
        {
            routes_with_issues.insert(r.route_id);
            issues.push(DataQualityIssue {
                id: format!("zero-km-{}", r.route_id),
                category: "ZERO_DISTANCE".to_string(),
                category_label: "ยังไม่ระบุระยะทาง".to_string(),
                severity: IssueSeverity::Warning,
                entity_type: "ROUTE".to_string(),
                entity_code: r.route_code.clone(),
                entity_name: r.route_name.clone(),
                route_id: Some(r.route_id),
                title: "ระยะทางไป-กลับ/วัน เป็น 0 กม.".to_string(),
                description: format!(
                    "สัญญา {} ไม่สามารถคำนวณต้นทุน/กม. และปริมาณน้ำมันดีเซล B20 ได้",
                    r.contract_number.as_deref().unwrap_or("-")
                ),
                fix_path: fix_path.clone(),
            });
        }

        if r.missing_spec_vehicles > 0 || r.recorded_vehicles == 0 {
            routes_with_issues.insert(r.route_id);
            issues.push(DataQualityIssue {
                id: format!("missing-spec-{}", r.route_id),
                category: "MISSING_VEHICLE_SPEC".to_string(),
                category_label: "ข้อมูลรถ/ปริมาตรไม่ครบ".to_string(),
                severity: IssueSeverity::Warning,
                entity_type: "ROUTE".to_string(),
                entity_code: r.route_code.clone(),
                entity_name: r.route_name.clone(),
                route_id: Some(r.route_id),
                title: if r.recorded_vehicles == 0 {
                    "ยังไม่มีรายการทะเบียนรถในสัญญา".to_string()
                } else {
                    format!("มีรถ {} คันที่ยังไม่ระบุขนาดรถ/ปริมาตร/อัตราสิ้นเปลือง", r.missing_spec_vehicles)
                },
                description: "ข้อมูลขนาดรถ ปริมาตรบรรทุก และอัตราสิ้นเปลืองจำเป็นต่อการวิเคราะห์ต้นทุน".to_string(),
                fix_path: fix_path.clone(),
            });
        }

        if matches!(r.contract_type, Some(ContractType::WithContract)) && !r.has_pdf {
            routes_with_issues.insert(r.route_id);
            issues.push(DataQualityIssue {
                id: format!("missing-pdf-{}", r.route_id),
                category: "MISSING_PDF".to_string(),
                category_label: "ยังไม่แนบไฟล์ PDF สัญญา".to_string(),
                severity: IssueSeverity::Warning,
                entity_type: "ROUTE".to_string(),
                entity_code: r.route_code.clone(),
                entity_name: r.route_name.clone(),
                route_id: Some(r.route_id),
                title: format!(
                    "สัญญา {} ยังไม่มีไฟล์ PDF แนบ",
                    r.contract_number.as_deref().unwrap_or("-")
                ),
                description: "สัญญาประเภทมีสัญญาควรแนบสำเนาเอกสาร PDF เพื่อใช้ตรวจสอบอ้างอิง".to_string(),
                fix_path: fix_path.clone(),
            });
        }

        if r.stop_count == 0 || r.timed_stop_count < r.stop_count {
            routes_with_issues.insert(r.route_id);
            issues.push(DataQualityIssue {
                id: format!("timetable-{}", r.route_id),
                category: "INCOMPLETE_TIMETABLE".to_string(),
                category_label: "ตารางเวลาไม่ครบ".to_string(),
                severity: IssueSeverity::Warning,
                entity_type: "ROUTE".to_string(),
                entity_code: r.route_code.clone(),
                entity_name: r.route_name.clone(),
                route_id: Some(r.route_id),
                title: if r.stop_count == 0 {
                    "ยังไม่ได้เพิ่มจุดจอดและตารางเวลา".to_string()
                } else {
                    format!(
                        "ลงเวลาเข้า-ออกไม่ครบ ({}/{} จุด)",
                        r.timed_stop_count, r.stop_count
                    )
                },
                description: "ส่งผลต่อการจำลองตำแหน่งรถ 3D และบอร์ดเวลารถเข้า-ออกของที่ทำการ".to_string(),
                fix_path: fix_path.clone(),
            });
        }

        if let Some(vc) = r.vehicle_count
            && r.recorded_vehicles > 0
            && i64::from(vc) != r.recorded_vehicles
        {
            issues.push(DataQualityIssue {
                id: format!("veh-mismatch-{}", r.route_id),
                category: "VEHICLE_COUNT_MISMATCH".to_string(),
                category_label: "จำนวนรถไม่ตรงรายการทะเบียน".to_string(),
                severity: IssueSeverity::Info,
                entity_type: "ROUTE".to_string(),
                entity_code: r.route_code.clone(),
                entity_name: r.route_name.clone(),
                route_id: Some(r.route_id),
                title: format!(
                    "ระบุจำนวนรถ {} คัน แต่บันทึกทะเบียนไว้ {} รายการ",
                    vc, r.recorded_vehicles
                ),
                description: "ควรตรวจสอบให้จำนวนรถในสัญญาสอดคล้องกับรายการทะเบียนรถ".to_string(),
                fix_path,
            });
        }
    }

    // 4. Post office coordinate & usage checks
    for po in &offices {
        if po.latitude < 5.0 || po.latitude > 21.0 || po.longitude < 97.0 || po.longitude > 106.0 {
            issues.push(DataQualityIssue {
                id: format!("oob-office-{}", po.office_code),
                category: "OUT_OF_BOUNDS_OFFICE".to_string(),
                category_label: "พิกัดที่ทำการผิดปกติ".to_string(),
                severity: IssueSeverity::Critical,
                entity_type: "POST_OFFICE".to_string(),
                entity_code: po.office_code.clone(),
                entity_name: po.name.clone(),
                route_id: None,
                title: format!(
                    "พิกัด ({:.4}, {:.4}) อยู่นอกขอบเขตประเทศไทย",
                    po.latitude, po.longitude
                ),
                description: "กรุณาตรวจสอบค่า Latitude/Longitude ที่อาจสลับตำแหน่งหรือกรอกผิด".to_string(),
                fix_path: "/backoffice/post-offices".to_string(),
            });
        } else if po.active_stop_refs == 0 {
            issues.push(DataQualityIssue {
                id: format!("unused-office-{}", po.office_code),
                category: "UNUSED_POST_OFFICE".to_string(),
                category_label: "ที่ทำการยังไม่ผูกเส้นทาง".to_string(),
                severity: IssueSeverity::Info,
                entity_type: "POST_OFFICE".to_string(),
                entity_code: po.office_code.clone(),
                entity_name: po.name.clone(),
                route_id: None,
                title: "ที่ทำการนี้ยังไม่ได้ผูกกับสัญญาที่ใช้งานอยู่".to_string(),
                description: "เป็นข้อมูลสำรองในระบบหรือยังไม่ได้เพิ่มเข้าตารางจุดจอดของเส้นทาง".to_string(),
                fix_path: "/backoffice/post-offices".to_string(),
            });
        }
    }

    // Sort issues: CRITICAL -> WARNING -> INFO, then by entity_code
    let sev_rank = |s: IssueSeverity| match s {
        IssueSeverity::Critical => 0,
        IssueSeverity::Warning => 1,
        IssueSeverity::Info => 2,
    };
    issues.sort_by(|a, b| {
        sev_rank(a.severity)
            .cmp(&sev_rank(b.severity))
            .then_with(|| a.category.cmp(&b.category))
            .then_with(|| a.entity_code.cmp(&b.entity_code))
    });

    let mut critical_count = 0usize;
    let mut warning_count = 0usize;
    let mut info_count = 0usize;
    let mut cat_map: HashMap<String, (String, IssueSeverity, usize)> = HashMap::new();

    for item in &issues {
        match item.severity {
            IssueSeverity::Critical => critical_count += 1,
            IssueSeverity::Warning => warning_count += 1,
            IssueSeverity::Info => info_count += 1,
        }
        let entry = cat_map
            .entry(item.category.clone())
            .or_insert_with(|| (item.category_label.clone(), item.severity, 0));
        entry.2 += 1;
    }

    let mut categories: Vec<DataQualityCategoryCount> = cat_map
        .into_iter()
        .map(|(category, (label, severity, count))| DataQualityCategoryCount {
            category,
            label,
            severity,
            count,
        })
        .collect();
    categories.sort_by(|a, b| {
        sev_rank(a.severity)
            .cmp(&sev_rank(b.severity))
            .then_with(|| b.count.cmp(&a.count))
    });

    let total_routes = routes.len();
    let healthy_routes = total_routes.saturating_sub(routes_with_issues.len());
    let health_score = compute_health_score(total_routes, critical_count, warning_count, info_count);

    Ok(Json(DataQualityReport {
        summary: DataQualitySummary {
            health_score,
            total_routes,
            healthy_routes,
            total_post_offices: offices.len(),
            total_issues: issues.len(),
            critical_count,
            warning_count,
            info_count,
            checked_at: Utc::now().to_rfc3339(),
        },
        categories,
        issues,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stop_time_order_detects_backward_but_allows_midnight_crossover() {
        let t14 = NaiveTime::from_hms_opt(14, 0, 0).unwrap();
        let t13 = NaiveTime::from_hms_opt(13, 30, 0).unwrap();
        let t1430 = NaiveTime::from_hms_opt(14, 30, 0).unwrap();
        let t2350 = NaiveTime::from_hms_opt(23, 50, 0).unwrap();
        let t0010 = NaiveTime::from_hms_opt(0, 10, 0).unwrap();

        assert!(is_invalid_same_stop_time_order(t14, t13));
        assert!(!is_invalid_same_stop_time_order(t14, t1430));
        assert!(!is_invalid_same_stop_time_order(t2350, t0010));
    }

    #[test]
    fn health_score_stays_bounded() {
        assert_eq!(compute_health_score(50, 0, 0, 0), 100);
        assert!(compute_health_score(50, 2, 5, 3) < 100);
        assert_eq!(compute_health_score(10, 50, 50, 50), 0);
    }
}

