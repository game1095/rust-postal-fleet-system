use std::{
    collections::HashMap,
    sync::{Mutex, OnceLock},
    time::{Duration, Instant},
};

use axum::{
    Json,
    extract::{Query, State},
};
use chrono::{NaiveDate, Utc};
use rust_decimal::Decimal;
use rust_decimal::prelude::ToPrimitive;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::process::Command;
use uuid::Uuid;

use crate::{error::AppError, state::AppState};

const FALLBACK_DIESEL_B20_PRICE_THB: f64 = 32.20;
const FUEL_CACHE_TTL: Duration = Duration::from_secs(30 * 60);

#[derive(Debug, Clone, Serialize)]
pub struct DieselB20PriceResponse {
    pub fuel_type: String,
    pub price_thb: f64,
    pub unit: String,
    pub source: String,
    pub price_date: Option<String>,
    pub fetched_at: String,
    pub is_live: bool,
}

#[derive(Debug, Deserialize)]
pub struct FuelPriceQuery {
    pub refresh: Option<bool>,
}

struct CachedFuelPrice {
    fetched_at_inst: Instant,
    data: DieselB20PriceResponse,
}

static FUEL_PRICE_CACHE: OnceLock<Mutex<Option<CachedFuelPrice>>> = OnceLock::new();

fn fuel_cache() -> &'static Mutex<Option<CachedFuelPrice>> {
    FUEL_PRICE_CACHE.get_or_init(|| Mutex::new(None))
}

fn parse_positive_price(val: &Value) -> Option<f64> {
    match val {
        Value::Number(n) => n.as_f64().filter(|p| p.is_finite() && *p > 0.0 && *p < 500.0),
        Value::String(s) => s
            .trim()
            .replace(',', "")
            .parse::<f64>()
            .ok()
            .filter(|p| p.is_finite() && *p > 0.0 && *p < 500.0),
        _ => None,
    }
}

fn parse_chnwt_diesel_b20(body: &str) -> Option<(f64, String, Option<String>)> {
    let root: Value = serde_json::from_str(body).ok()?;
    let resp = root.get("response")?;
    let date = resp
        .get("date")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);
    let stations = resp.get("stations")?.as_object()?;

    let preferred = [
        ("ptt", "ปตท. (PTT)"),
        ("bcp", "บางจาก (BCP)"),
        ("pt", "พีที (PT)"),
        ("susco", "ซัสโก้ (Susco)"),
    ];
    for (key, label) in preferred {
        if let Some(price) = stations
            .get(key)
            .and_then(|st| st.get("diesel_b20"))
            .and_then(|item| item.get("price"))
            .and_then(parse_positive_price)
        {
            return Some(((price * 100.0).round() / 100.0, label.to_string(), date));
        }
    }

    for (key, st) in stations {
        if let Some(price) = st
            .get("diesel_b20")
            .and_then(|item| item.get("price"))
            .and_then(parse_positive_price)
        {
            return Some((
                (price * 100.0).round() / 100.0,
                key.to_uppercase(),
                date,
            ));
        }
    }
    None
}

fn parse_bangchak_diesel_b20(body: &str) -> Option<(f64, String, Option<String>)> {
    let root: Value = serde_json::from_str(body).ok()?;
    let entry = match &root {
        Value::Array(arr) => arr.first()?,
        Value::Object(_) => &root,
        _ => return None,
    };

    let date = entry
        .get("OilPriceDate")
        .or_else(|| entry.get("OilPriceTime"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);

    let oil_list_val = entry.get("OilList")?;
    let parsed_list: Value = match oil_list_val {
        Value::String(s) => serde_json::from_str(s).ok()?,
        Value::Array(_) => oil_list_val.clone(),
        _ => return None,
    };

    let items = parsed_list.as_array()?;
    for item in items {
        let name = item
            .get("OilName")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_ascii_uppercase();
        if name.contains("B20")
            && let Some(price) = item
                .get("PriceToday")
                .and_then(parse_positive_price)
        {
            return Some((
                (price * 100.0).round() / 100.0,
                "บางจาก (BCP)".to_string(),
                date,
            ));
        }
    }
    None
}

async fn curl_get_json(url: &str) -> Option<String> {
    let output = Command::new("curl")
        .args([
            "-fsSL",
            "--connect-timeout",
            "4",
            "--max-time",
            "7",
            "-H",
            "Accept: application/json",
            "-A",
            "PostalFleetAnalytics/1.0",
            url,
        ])
        .output()
        .await
        .ok()?;
    if !output.status.success() {
        return None;
    }
    String::from_utf8(output.stdout).ok()
}

pub async fn get_diesel_b20_price(
    Query(query): Query<FuelPriceQuery>,
) -> Result<Json<DieselB20PriceResponse>, AppError> {
    let force_refresh = query.refresh.unwrap_or(false);

    if !force_refresh
        && let Ok(guard) = fuel_cache().lock()
        && let Some(cached) = guard.as_ref()
        && cached.fetched_at_inst.elapsed() < FUEL_CACHE_TTL
    {
        return Ok(Json(cached.data.clone()));
    }

    let mut live_result: Option<(f64, String, Option<String>)> = None;

    if let Some(body) = curl_get_json("https://api.chnwt.dev/thai-oil-api/latest").await {
        live_result = parse_chnwt_diesel_b20(&body);
    }

    if live_result.is_none()
        && let Some(body) =
            curl_get_json("https://oil-price.bangchak.co.th/ApiOilPrice2/th").await
    {
        live_result = parse_bangchak_diesel_b20(&body);
    }

    let now_iso = Utc::now().to_rfc3339();

    if let Some((price_thb, source, price_date)) = live_result {
        let data = DieselB20PriceResponse {
            fuel_type: "น้ำมันดีเซล B20".to_string(),
            price_thb,
            unit: "บาท/ลิตร".to_string(),
            source,
            price_date,
            fetched_at: now_iso,
            is_live: true,
        };
        if let Ok(mut guard) = fuel_cache().lock() {
            *guard = Some(CachedFuelPrice {
                fetched_at_inst: Instant::now(),
                data: data.clone(),
            });
        }
        return Ok(Json(data));
    }

    if let Ok(guard) = fuel_cache().lock()
        && let Some(stale) = guard.as_ref()
    {
        let mut fallback = stale.data.clone();
        fallback.is_live = false;
        return Ok(Json(fallback));
    }

    Ok(Json(DieselB20PriceResponse {
        fuel_type: "น้ำมันดีเซล B20".to_string(),
        price_thb: FALLBACK_DIESEL_B20_PRICE_THB,
        unit: "บาท/ลิตร".to_string(),
        source: "ราคาอ้างอิงล่าสุดในระบบ (ไม่สามารถเชื่อมต่อ API ภายนอกได้)".to_string(),
        price_date: None,
        fetched_at: now_iso,
        is_live: false,
    }))
}

#[derive(Debug, sqlx::FromRow)]
struct RouteAnalyticsRow {
    route_id: Uuid,
    route_code: String,
    route_name: String,
    contract_id: Option<Uuid>,
    contract_number: Option<String>,
    employer_name: Option<String>,
    vendor_name: Option<String>,
    start_date: Option<NaiveDate>,
    end_date: Option<NaiveDate>,
    days_remaining: Option<i32>,
    monthly_fee: Option<Decimal>,
    total_contract_fee: Option<Decimal>,
    vehicle_count: Option<i32>,
    daily_distance_km: Option<Decimal>,
    monthly_distance_km: Option<Decimal>,
    prev_monthly_fee: Option<Decimal>,
    vehicle_types: Vec<String>,
    total_cargo_volume_m3: Option<Decimal>,
    avg_fuel_km_per_l: Option<Decimal>,
}

#[derive(Debug, Serialize)]
pub struct AnalyticsOverview {
    pub total_routes: usize,
    pub active_contracts: usize,
    pub no_contract_count: usize,
    pub expired_count: usize,
    pub within_30_days: usize,
    pub days_31_to_90: usize,
    pub days_91_to_180: usize,
    pub over_180_days: usize,
    pub total_vehicles: i64,
    pub total_daily_km: f64,
    pub total_monthly_km: f64,
    pub total_monthly_fee: f64,
    pub total_contract_fee: f64,
    pub avg_cost_per_km: Option<f64>,
    pub min_cost_per_km: Option<f64>,
    pub max_cost_per_km: Option<f64>,
    pub total_cargo_volume_m3: f64,
    pub avg_cost_per_m3_month: Option<f64>,
    pub avg_cost_per_km_m3: Option<f64>,
    pub total_est_monthly_fuel_liters: f64,
    pub avg_fuel_km_per_l: Option<f64>,
}

#[derive(Debug, Serialize)]
pub struct EmployerAnalyticsItem {
    pub employer_name: String,
    pub route_count: usize,
    pub vehicle_count: i64,
    pub daily_distance_km: f64,
    pub monthly_fee: f64,
    pub total_contract_fee: f64,
    pub avg_cost_per_km: Option<f64>,
    pub total_cargo_volume_m3: f64,
    pub est_monthly_fuel_liters: f64,
    pub avg_cost_per_m3_month: Option<f64>,
}

#[derive(Debug, Serialize)]
pub struct VendorAnalyticsItem {
    pub vendor_name: String,
    pub route_count: usize,
    pub vehicle_count: i64,
    pub monthly_fee: f64,
    pub total_contract_fee: f64,
}

#[derive(Debug, Serialize)]
pub struct RouteAnalyticsItem {
    pub route_id: Uuid,
    pub route_code: String,
    pub route_name: String,
    pub contract_id: Option<Uuid>,
    pub contract_number: Option<String>,
    pub employer_name: Option<String>,
    pub vendor_name: Option<String>,
    pub start_date: Option<NaiveDate>,
    pub end_date: Option<NaiveDate>,
    pub days_remaining: Option<i32>,
    pub renewal_tier: String,
    pub monthly_fee: Option<f64>,
    pub total_contract_fee: Option<f64>,
    pub vehicle_count: Option<i32>,
    pub daily_distance_km: Option<f64>,
    pub monthly_distance_km: Option<f64>,
    pub cost_per_km: Option<f64>,
    pub prev_monthly_fee: Option<f64>,
    pub fee_change_pct: Option<f64>,
    pub vehicle_types: Vec<String>,
    pub total_cargo_volume_m3: Option<f64>,
    pub avg_fuel_km_per_l: Option<f64>,
    pub cost_per_m3_month: Option<f64>,
    pub cost_per_km_m3: Option<f64>,
    pub est_monthly_fuel_liters: Option<f64>,
}

#[derive(Debug, Serialize)]
pub struct FleetAnalyticsResponse {
    pub overview: AnalyticsOverview,
    pub by_employer: Vec<EmployerAnalyticsItem>,
    pub by_vendor: Vec<VendorAnalyticsItem>,
    pub route_metrics: Vec<RouteAnalyticsItem>,
}

fn dec_f64(val: Option<Decimal>) -> Option<f64> {
    val.and_then(|d| d.to_f64())
}

pub async fn get_fleet_analytics(
    State(state): State<AppState>,
) -> Result<Json<FleetAnalyticsResponse>, AppError> {
    let rows = sqlx::query_as::<_, RouteAnalyticsRow>(
        r#"
        SELECT
            r.id AS route_id,
            r.route_code,
            r.name AS route_name,
            vcs.id AS contract_id,
            vcs.contract_number,
            vcs.employer_name,
            vcs.vendor_name,
            vcs.start_date,
            vcs.end_date,
            CASE
                WHEN vcs.end_date IS NOT NULL THEN (vcs.end_date - CURRENT_DATE)::INT
                ELSE NULL
            END AS days_remaining,
            vcs.monthly_fee,
            vcs.total_contract_fee,
            vcs.vehicle_count,
            vcs.daily_distance_km,
            vcs.monthly_distance_km,
            (
                SELECT prev.monthly_fee
                FROM contracts prev
                WHERE prev.route_id = r.id
                  AND prev.id IS DISTINCT FROM r.active_contract_id
                ORDER BY prev.end_date DESC, prev.created_at DESC
                LIMIT 1
            ) AS prev_monthly_fee,
            COALESCE(
                (
                    SELECT ARRAY_AGG(COALESCE(BTRIM(cv.vehicle_type), '')::TEXT ORDER BY cv.created_at ASC, cv.id ASC)
                    FROM contract_vehicles cv
                    WHERE cv.contract_id = r.active_contract_id
                ),
                ARRAY[]::TEXT[]
            ) AS vehicle_types,
            (
                SELECT SUM(
                    COALESCE(
                        cv.cargo_volume_m3,
                        CASE regexp_replace(COALESCE(cv.vehicle_type, ''), '\s+', '', 'g')
                            WHEN '6ล้อ6ตัน' THEN 39.74
                            WHEN '6ล้อ4ตัน' THEN 22.57
                            WHEN '6ล้อ2ตัน' THEN 11.52
                            WHEN '4ล้อ2ตัน' THEN 7.86
                            WHEN '4ล้อ1ตัน' THEN 6.12
                            ELSE NULL
                        END
                    )
                )
                FROM contract_vehicles cv
                WHERE cv.contract_id = r.active_contract_id
            ) AS total_cargo_volume_m3,
            (
                SELECT AVG(
                    COALESCE(
                        cv.fuel_consumption_km_per_l,
                        CASE regexp_replace(COALESCE(cv.vehicle_type, ''), '\s+', '', 'g')
                            WHEN '6ล้อ6ตัน' THEN 5.00
                            WHEN '6ล้อ4ตัน' THEN 7.00
                            WHEN '6ล้อ2ตัน' THEN 8.00
                            WHEN '4ล้อ2ตัน' THEN 8.00
                            WHEN '4ล้อ1ตัน' THEN 12.00
                            ELSE NULL
                        END
                    )
                )
                FROM contract_vehicles cv
                WHERE cv.contract_id = r.active_contract_id
            ) AS avg_fuel_km_per_l
        FROM routes r
        LEFT JOIN v_contracts_summary vcs ON vcs.id = r.active_contract_id
        ORDER BY r.route_code ASC
        "#,
    )
    .fetch_all(&state.db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "fetch fleet analytics"))?;

    let mut active_contracts = 0usize;
    let mut no_contract_count = 0usize;
    let mut expired_count = 0usize;
    let mut within_30_days = 0usize;
    let mut days_31_to_90 = 0usize;
    let mut days_91_to_180 = 0usize;
    let mut over_180_days = 0usize;

    let mut total_vehicles = 0i64;
    let mut total_daily_km = 0.0f64;
    let mut total_monthly_km = 0.0f64;
    let mut total_monthly_fee = 0.0f64;
    let mut total_contract_fee = 0.0f64;
    let mut total_cargo_volume_m3 = 0.0f64;
    let mut total_fee_with_vol = 0.0f64;
    let mut total_km_m3_with_fee = 0.0f64;
    let mut total_fee_with_km_m3 = 0.0f64;
    let mut total_est_monthly_fuel_liters = 0.0f64;
    let mut total_monthly_km_with_fuel = 0.0f64;
    let mut cost_samples: Vec<f64> = Vec::new();

    struct EmpAcc {
        route_count: usize,
        vehicle_count: i64,
        daily_km: f64,
        monthly_km: f64,
        monthly_fee: f64,
        total_fee: f64,
        cargo_volume_m3: f64,
        fee_with_vol: f64,
        est_fuel_liters: f64,
    }
    struct VendorAcc {
        route_count: usize,
        vehicle_count: i64,
        monthly_fee: f64,
        total_fee: f64,
    }

    let mut emp_map: HashMap<String, EmpAcc> = HashMap::new();
    let mut vendor_map: HashMap<String, VendorAcc> = HashMap::new();
    let mut route_metrics: Vec<RouteAnalyticsItem> = Vec::with_capacity(rows.len());

    for row in rows {
        let monthly_fee = dec_f64(row.monthly_fee);
        let total_fee = dec_f64(row.total_contract_fee);
        let daily_km = dec_f64(row.daily_distance_km);
        let monthly_km = dec_f64(row.monthly_distance_km);
        let prev_fee = dec_f64(row.prev_monthly_fee);
        let route_vol_m3 = dec_f64(row.total_cargo_volume_m3)
            .filter(|v| *v > 0.0)
            .map(|v| (v * 100.0).round() / 100.0);
        let route_fuel_rate = dec_f64(row.avg_fuel_km_per_l)
            .filter(|v| *v > 0.0)
            .map(|v| (v * 100.0).round() / 100.0);
        let route_vehicle_types: Vec<String> = row
            .vehicle_types
            .into_iter()
            .filter(|s| !s.is_empty())
            .collect();

        let renewal_tier = if row.contract_id.is_none() {
            no_contract_count += 1;
            "NO_CONTRACT".to_string()
        } else {
            active_contracts += 1;
            match row.days_remaining {
                Some(d) if d < 0 => {
                    expired_count += 1;
                    "EXPIRED".to_string()
                }
                Some(d) if d <= 30 => {
                    within_30_days += 1;
                    "URGENT_30".to_string()
                }
                Some(d) if d <= 90 => {
                    days_31_to_90 += 1;
                    "TENDER_90".to_string()
                }
                Some(d) if d <= 180 => {
                    days_91_to_180 += 1;
                    "PREP_180".to_string()
                }
                _ => {
                    over_180_days += 1;
                    "HEALTHY".to_string()
                }
            }
        };

        let cost_per_km = match (monthly_fee, monthly_km) {
            (Some(mf), Some(mk)) if mk > 0.0 => {
                let cpk = (mf / mk * 100.0).round() / 100.0;
                cost_samples.push(cpk);
                Some(cpk)
            }
            _ => None,
        };

        let cost_per_m3_month = match (monthly_fee, route_vol_m3) {
            (Some(mf), Some(vol)) if vol > 0.0 => Some((mf / vol * 100.0).round() / 100.0),
            _ => None,
        };

        let cost_per_km_m3 = match (monthly_fee, monthly_km, route_vol_m3) {
            (Some(mf), Some(mk), Some(vol)) if mk > 0.0 && vol > 0.0 => {
                Some((mf / (mk * vol) * 100.0).round() / 100.0)
            }
            _ => None,
        };

        let est_monthly_fuel_liters = match (monthly_km, route_fuel_rate) {
            (Some(mk), Some(fr)) if mk > 0.0 && fr > 0.0 => {
                Some((mk / fr * 10.0).round() / 10.0)
            }
            _ => None,
        };

        let fee_change_pct = match (monthly_fee, prev_fee) {
            (Some(curr), Some(prev)) if prev > 0.0 => {
                Some((((curr - prev) / prev) * 1000.0).round() / 10.0)
            }
            _ => None,
        };

        if row.contract_id.is_some() {
            let v_cnt = i64::from(row.vehicle_count.unwrap_or(0));
            let d_km = daily_km.unwrap_or(0.0);
            let m_km = monthly_km.unwrap_or(0.0);
            let m_fee = monthly_fee.unwrap_or(0.0);
            let t_fee = total_fee.unwrap_or(0.0);

            total_vehicles += v_cnt;
            total_daily_km += d_km;
            total_monthly_km += m_km;
            total_monthly_fee += m_fee;
            total_contract_fee += t_fee;

            if let Some(vol) = route_vol_m3 {
                total_cargo_volume_m3 += vol;
                total_fee_with_vol += m_fee;
                if m_km > 0.0 {
                    total_km_m3_with_fee += m_km * vol;
                    total_fee_with_km_m3 += m_fee;
                }
            }
            if let Some(liters) = est_monthly_fuel_liters {
                total_est_monthly_fuel_liters += liters;
                total_monthly_km_with_fuel += m_km;
            }

            let emp_key = row
                .employer_name
                .clone()
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| "ไม่ระบุผู้ว่าจ้าง".to_string());
            let emp = emp_map.entry(emp_key).or_insert(EmpAcc {
                route_count: 0,
                vehicle_count: 0,
                daily_km: 0.0,
                monthly_km: 0.0,
                monthly_fee: 0.0,
                total_fee: 0.0,
                cargo_volume_m3: 0.0,
                fee_with_vol: 0.0,
                est_fuel_liters: 0.0,
            });
            emp.route_count += 1;
            emp.vehicle_count += v_cnt;
            emp.daily_km += d_km;
            emp.monthly_km += m_km;
            emp.monthly_fee += m_fee;
            emp.total_fee += t_fee;
            if let Some(vol) = route_vol_m3 {
                emp.cargo_volume_m3 += vol;
                emp.fee_with_vol += m_fee;
            }
            if let Some(liters) = est_monthly_fuel_liters {
                emp.est_fuel_liters += liters;
            }

            let vendor_key = row
                .vendor_name
                .clone()
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| "ไม่ระบุคู่ค้า".to_string());
            let ven = vendor_map.entry(vendor_key).or_insert(VendorAcc {
                route_count: 0,
                vehicle_count: 0,
                monthly_fee: 0.0,
                total_fee: 0.0,
            });
            ven.route_count += 1;
            ven.vehicle_count += v_cnt;
            ven.monthly_fee += m_fee;
            ven.total_fee += t_fee;
        }

        route_metrics.push(RouteAnalyticsItem {
            route_id: row.route_id,
            route_code: row.route_code,
            route_name: row.route_name,
            contract_id: row.contract_id,
            contract_number: row.contract_number,
            employer_name: row.employer_name,
            vendor_name: row.vendor_name,
            start_date: row.start_date,
            end_date: row.end_date,
            days_remaining: row.days_remaining,
            renewal_tier,
            monthly_fee,
            total_contract_fee: total_fee,
            vehicle_count: row.vehicle_count,
            daily_distance_km: daily_km,
            monthly_distance_km: monthly_km,
            cost_per_km,
            prev_monthly_fee: prev_fee,
            fee_change_pct,
            vehicle_types: route_vehicle_types,
            total_cargo_volume_m3: route_vol_m3,
            avg_fuel_km_per_l: route_fuel_rate,
            cost_per_m3_month,
            cost_per_km_m3,
            est_monthly_fuel_liters,
        });
    }

    let avg_cost_per_km = if total_monthly_km > 0.0 {
        Some(((total_monthly_fee / total_monthly_km) * 100.0).round() / 100.0)
    } else {
        None
    };
    let avg_cost_per_m3_month = if total_cargo_volume_m3 > 0.0 {
        Some(((total_fee_with_vol / total_cargo_volume_m3) * 100.0).round() / 100.0)
    } else {
        None
    };
    let avg_cost_per_km_m3 = if total_km_m3_with_fee > 0.0 {
        Some(((total_fee_with_km_m3 / total_km_m3_with_fee) * 100.0).round() / 100.0)
    } else {
        None
    };
    let avg_fuel_km_per_l = if total_est_monthly_fuel_liters > 0.0 {
        Some(((total_monthly_km_with_fuel / total_est_monthly_fuel_liters) * 100.0).round() / 100.0)
    } else {
        None
    };
    let min_cost_per_km = cost_samples
        .iter()
        .copied()
        .reduce(f64::min);
    let max_cost_per_km = cost_samples
        .iter()
        .copied()
        .reduce(f64::max);

    let mut by_employer: Vec<EmployerAnalyticsItem> = emp_map
        .into_iter()
        .map(|(employer_name, acc)| EmployerAnalyticsItem {
            employer_name,
            route_count: acc.route_count,
            vehicle_count: acc.vehicle_count,
            daily_distance_km: (acc.daily_km * 100.0).round() / 100.0,
            monthly_fee: (acc.monthly_fee * 100.0).round() / 100.0,
            total_contract_fee: (acc.total_fee * 100.0).round() / 100.0,
            avg_cost_per_km: if acc.monthly_km > 0.0 {
                Some(((acc.monthly_fee / acc.monthly_km) * 100.0).round() / 100.0)
            } else {
                None
            },
            total_cargo_volume_m3: (acc.cargo_volume_m3 * 100.0).round() / 100.0,
            est_monthly_fuel_liters: (acc.est_fuel_liters * 10.0).round() / 10.0,
            avg_cost_per_m3_month: if acc.cargo_volume_m3 > 0.0 {
                Some(((acc.fee_with_vol / acc.cargo_volume_m3) * 100.0).round() / 100.0)
            } else {
                None
            },
        })
        .collect();
    by_employer.sort_by(|a, b| {
        b.monthly_fee
            .partial_cmp(&a.monthly_fee)
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    let mut by_vendor: Vec<VendorAnalyticsItem> = vendor_map
        .into_iter()
        .map(|(vendor_name, acc)| VendorAnalyticsItem {
            vendor_name,
            route_count: acc.route_count,
            vehicle_count: acc.vehicle_count,
            monthly_fee: (acc.monthly_fee * 100.0).round() / 100.0,
            total_contract_fee: (acc.total_fee * 100.0).round() / 100.0,
        })
        .collect();
    by_vendor.sort_by(|a, b| {
        b.monthly_fee
            .partial_cmp(&a.monthly_fee)
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    Ok(Json(FleetAnalyticsResponse {
        overview: AnalyticsOverview {
            total_routes: route_metrics.len(),
            active_contracts,
            no_contract_count,
            expired_count,
            within_30_days,
            days_31_to_90,
            days_91_to_180,
            over_180_days,
            total_vehicles,
            total_daily_km: (total_daily_km * 100.0).round() / 100.0,
            total_monthly_km: (total_monthly_km * 100.0).round() / 100.0,
            total_monthly_fee: (total_monthly_fee * 100.0).round() / 100.0,
            total_contract_fee: (total_contract_fee * 100.0).round() / 100.0,
            avg_cost_per_km,
            min_cost_per_km,
            max_cost_per_km,
            total_cargo_volume_m3: (total_cargo_volume_m3 * 100.0).round() / 100.0,
            avg_cost_per_m3_month,
            avg_cost_per_km_m3,
            total_est_monthly_fuel_liters: (total_est_monthly_fuel_liters * 10.0).round() / 10.0,
            avg_fuel_km_per_l,
        },
        by_employer,
        by_vendor,
        route_metrics,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_chnwt_thai_oil_api_diesel_b20() {
        let sample = r#"{
            "status": "success",
            "response": {
                "date": "20 ธันวาคม 2569",
                "stations": {
                    "ptt": {
                        "diesel_b7": { "name": "ดีเซล B7", "price": "38.64" },
                        "diesel_b20": { "name": "ดีเซลหมุนเร็ว B20", "price": "32.20" }
                    },
                    "bcp": {
                        "diesel_b20": { "name": "ดีเซลหมุนเร็ว B20", "price": "32.20" }
                    }
                }
            }
        }"#;
        let parsed = parse_chnwt_diesel_b20(sample).expect("parsed ptt b20");
        assert_eq!(parsed.0, 32.20);
        assert_eq!(parsed.1, "ปตท. (PTT)");
        assert_eq!(parsed.2.as_deref(), Some("20 ธันวาคม 2569"));
    }

    #[test]
    fn parses_bangchak_api_diesel_b20() {
        let sample = r#"[{
            "OilPriceDate": "20/12/2026",
            "OilList": "[{\"OilName\":\"ไฮดีเซล S\",\"PriceToday\":32.94},{\"OilName\":\"ไฮดีเซล B20 S\",\"PriceToday\":32.20}]"
        }]"#;
        let parsed = parse_bangchak_diesel_b20(sample).expect("parsed bcp b20");
        assert_eq!(parsed.0, 32.20);
        assert_eq!(parsed.1, "บางจาก (BCP)");
        assert_eq!(parsed.2.as_deref(), Some("20/12/2026"));
    }
}

