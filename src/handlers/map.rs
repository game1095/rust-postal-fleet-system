use std::collections::{BTreeMap, HashMap};

use axum::{Json, extract::State, http::StatusCode};
use chrono::{NaiveDate, NaiveTime};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use uuid::Uuid;

use crate::{
    error::AppError,
    models::{ContractType, StopDirection},
    state::AppState,
};

#[derive(Debug, sqlx::FromRow)]
struct ActiveRouteRow {
    route_id: Uuid,
    route_code: String,
    route_name: String,
    contract_id: Uuid,
    contract_number: String,
    vendor_name: String,
    employer_name: String,
    start_date: NaiveDate,
    end_date: NaiveDate,
    total_months: i32,
    monthly_fee: Decimal,
    total_contract_fee: Decimal,
    vehicle_count: i32,
    vehicle_plates: Vec<String>,
    daily_distance_km: Decimal,
    monthly_distance_km: Decimal,
    contract_type: ContractType,
}

#[derive(Debug, sqlx::FromRow)]
struct ActiveStopRow {
    contract_id: Uuid,
    post_office_id: Uuid,
    office_code: String,
    office_name: String,
    latitude: f64,
    longitude: f64,
    schedule_no: i32,
    schedule_name: String,
    stop_order: i32,
    direction: StopDirection,
    arrival_time: Option<NaiveTime>,
    departure_time: Option<NaiveTime>,
}

#[derive(Debug, sqlx::FromRow, Serialize)]
pub struct MapPostOffice {
    pub id: Uuid,
    pub office_code: String,
    pub name: String,
    pub latitude: f64,
    pub longitude: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct MapStopPoint {
    pub post_office_id: Uuid,
    pub office_code: String,
    pub office_name: String,
    pub latitude: f64,
    pub longitude: f64,
    pub schedule_no: i32,
    pub schedule_name: String,
    pub stop_order: i32,
    pub direction: StopDirection,
    pub arrival_time: Option<NaiveTime>,
    pub departure_time: Option<NaiveTime>,
}

#[derive(Debug, Serialize)]
pub struct MapRouteSchedule {
    pub schedule_no: i32,
    pub schedule_name: String,
    pub outbound_stops: Vec<MapStopPoint>,
    pub inbound_stops: Vec<MapStopPoint>,
}

#[derive(Debug, Serialize)]
pub struct ActiveRouteSummary {
    pub route_id: Uuid,
    pub route_code: String,
    pub route_name: String,
    pub contract_id: Uuid,
    pub contract_number: String,
    pub vendor_name: String,
    pub employer_name: String,
    pub start_date: NaiveDate,
    pub end_date: NaiveDate,
    pub total_months: i32,
    pub monthly_fee: Decimal,
    pub total_contract_fee: Decimal,
    pub vehicle_count: i32,
    pub vehicle_plates: Vec<String>,
    pub daily_distance_km: Decimal,
    pub monthly_distance_km: Decimal,
    pub contract_type: ContractType,
    pub outbound_stops: Vec<MapStopPoint>,
    pub inbound_stops: Vec<MapStopPoint>,
    pub schedules: Vec<MapRouteSchedule>,
    pub stops_signature: String,
    pub geometry_cached: bool,
    pub road_outbound_coordinates: Option<Vec<[f64; 2]>>,
    pub road_inbound_coordinates: Option<Vec<[f64; 2]>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct CachedRoadGeometry {
    outbound: Vec<[f64; 2]>,
    inbound: Vec<[f64; 2]>,
}

#[derive(Debug, sqlx::FromRow)]
struct CachedGeometryRow {
    contract_id: Uuid,
    stops_signature: String,
    geometry_json: Value,
}

#[derive(Debug, Deserialize)]
pub struct SaveRouteGeometryPayload {
    pub contract_id: Uuid,
    pub stops_signature: String,
    pub outbound: Vec<[f64; 2]>,
    pub inbound: Vec<[f64; 2]>,
}

fn compute_stops_signature(outbound: &[(f64, f64)], inbound: &[(f64, f64)]) -> String {
    let fmt = |pts: &[(f64, f64)]| -> String {
        pts.iter()
            .map(|(lat, lng)| format!("{lat:.6},{lng:.6}"))
            .collect::<Vec<_>>()
            .join(";")
    };
    format!("{}|{}", fmt(outbound), fmt(inbound))
}

fn valid_coords(pts: &[[f64; 2]]) -> bool {
    pts.len() <= 20_000
        && pts.iter().all(|[lng, lat]| {
            lng.is_finite()
                && lat.is_finite()
                && (-180.0..=180.0).contains(lng)
                && (-90.0..=90.0).contains(lat)
        })
}

pub async fn get_active_routes(
    State(state): State<AppState>,
) -> Result<Json<Value>, AppError> {
    let active_routes = sqlx::query_as::<_, ActiveRouteRow>(
        r#"
        SELECT
            r.id AS route_id,
            r.route_code,
            r.name AS route_name,
            vcs.id AS contract_id,
            vcs.contract_number,
            vcs.vendor_name,
            vcs.employer_name,
            vcs.start_date,
            vcs.end_date,
            vcs.total_months,
            vcs.monthly_fee,
            vcs.total_contract_fee,
            vcs.vehicle_count,
            COALESCE(
                (
                    SELECT ARRAY_AGG(cv.license_plate::TEXT ORDER BY cv.created_at ASC, cv.id ASC)
                    FROM contract_vehicles cv
                    WHERE cv.contract_id = vcs.id
                ),
                ARRAY[]::TEXT[]
            ) AS vehicle_plates,
            vcs.daily_distance_km,
            vcs.monthly_distance_km,
            vcs.contract_type
        FROM routes r
        JOIN v_contracts_summary vcs ON vcs.id = r.active_contract_id
        WHERE vcs.status = 'ACTIVE'
        ORDER BY r.route_code ASC
        "#,
    )
    .fetch_all(&state.db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "fetch active routes for map"))?;

    let contract_ids: Vec<Uuid> = active_routes.iter().map(|r| r.contract_id).collect();

    let stops = if contract_ids.is_empty() {
        Vec::new()
    } else {
        sqlx::query_as::<_, ActiveStopRow>(
            r#"
            SELECT
                cs.contract_id,
                cs.post_office_id,
                po.office_code,
                po.name AS office_name,
                po.latitude,
                po.longitude,
                cs.schedule_no,
                cs.schedule_name,
                cs.stop_order,
                cs.direction,
                cs.arrival_time,
                cs.departure_time
            FROM contract_stops cs
            JOIN post_offices po ON po.id = cs.post_office_id
            WHERE cs.contract_id = ANY($1)
            ORDER BY cs.contract_id, cs.schedule_no ASC, cs.direction ASC, cs.stop_order ASC
            "#,
        )
        .bind(&contract_ids)
        .fetch_all(&state.db)
        .await
        .map_err(|e| AppError::from_sqlx(e, "fetch active route stops"))?
    };

    let post_offices = sqlx::query_as::<_, MapPostOffice>(
        r#"
        SELECT id, office_code, name, latitude, longitude
        FROM post_offices
        ORDER BY office_code ASC
        "#,
    )
    .fetch_all(&state.db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "fetch map post offices"))?;

    let cached_rows = if contract_ids.is_empty() {
        Vec::new()
    } else {
        sqlx::query_as::<_, CachedGeometryRow>(
            r#"
            SELECT contract_id, stops_signature, geometry_json
            FROM route_geometry_cache
            WHERE contract_id = ANY($1)
            "#,
        )
        .bind(&contract_ids)
        .fetch_all(&state.db)
        .await
        .map_err(|e| AppError::from_sqlx(e, "fetch cached route geometries"))?
    };

    let mut cached_by_contract: HashMap<Uuid, (String, CachedRoadGeometry)> = HashMap::new();
    for row in cached_rows {
        if let Ok(geom) = serde_json::from_value::<CachedRoadGeometry>(row.geometry_json) {
            cached_by_contract.insert(row.contract_id, (row.stops_signature, geom));
        }
    }

    let mut schedules_by_contract: HashMap<
        Uuid,
        BTreeMap<i32, (String, Vec<MapStopPoint>, Vec<MapStopPoint>)>,
    > = HashMap::new();
    for s in stops {
        let per_contract = schedules_by_contract.entry(s.contract_id).or_default();
        let sched_entry = per_contract
            .entry(s.schedule_no)
            .or_insert_with(|| (s.schedule_name.clone(), Vec::new(), Vec::new()));
        let point = MapStopPoint {
            post_office_id: s.post_office_id,
            office_code: s.office_code,
            office_name: s.office_name,
            latitude: s.latitude,
            longitude: s.longitude,
            schedule_no: s.schedule_no,
            schedule_name: s.schedule_name,
            stop_order: s.stop_order,
            direction: s.direction,
            arrival_time: s.arrival_time,
            departure_time: s.departure_time,
        };
        match s.direction {
            StopDirection::Outbound => sched_entry.1.push(point),
            StopDirection::Inbound => sched_entry.2.push(point),
        }
    }

    let mut features: Vec<Value> = Vec::new();
    let mut routes_out: Vec<ActiveRouteSummary> = Vec::new();

    for r in active_routes {
        let schedules: Vec<MapRouteSchedule> = schedules_by_contract
            .remove(&r.contract_id)
            .unwrap_or_default()
            .into_iter()
            .map(|(schedule_no, (schedule_name, outbound_stops, inbound_stops))| {
                MapRouteSchedule {
                    schedule_no,
                    schedule_name,
                    outbound_stops,
                    inbound_stops,
                }
            })
            .collect();

        // Primary schedule (lowest schedule_no) drives route line geometry & 3D truck path
        let (outbound_stops, inbound_stops) = schedules
            .first()
            .map(|s| (s.outbound_stops.clone(), s.inbound_stops.clone()))
            .unwrap_or_default();

        let out_pts: Vec<(f64, f64)> = outbound_stops
            .iter()
            .map(|s| (s.latitude, s.longitude))
            .collect();
        let in_pts: Vec<(f64, f64)> = inbound_stops
            .iter()
            .map(|s| (s.latitude, s.longitude))
            .collect();
        let stops_signature = compute_stops_signature(&out_pts, &in_pts);

        let cached_geom = cached_by_contract
            .get(&r.contract_id)
            .filter(|(sig, _)| *sig == stops_signature)
            .map(|(_, g)| g.clone());

        let (geometry_cached, road_outbound_coordinates, road_inbound_coordinates) =
            match cached_geom {
                Some(g) => (true, Some(g.outbound), Some(g.inbound)),
                None => (false, None, None),
            };

        let line_source = if outbound_stops.len() >= 2 {
            &outbound_stops
        } else if inbound_stops.len() >= 2 {
            &inbound_stops
        } else {
            &outbound_stops
        };

        let fallback_coordinates: Vec<[f64; 2]> = line_source
            .iter()
            .map(|s| [s.longitude, s.latitude])
            .collect();

        let coordinates: Vec<[f64; 2]> = road_outbound_coordinates
            .as_ref()
            .filter(|c| c.len() >= 2)
            .or_else(|| road_inbound_coordinates.as_ref().filter(|c| c.len() >= 2))
            .cloned()
            .unwrap_or(fallback_coordinates);

        if coordinates.len() >= 2 {
            features.push(json!({
                "type": "Feature",
                "id": r.contract_id,
                "geometry": {
                    "type": "LineString",
                    "coordinates": coordinates
                },
                "properties": {
                    "route_id": r.route_id,
                    "route_code": r.route_code,
                    "route_name": r.route_name,
                    "contract_id": r.contract_id,
                    "contract_number": r.contract_number,
                    "vendor_name": r.vendor_name,
                    "vehicle_count": r.vehicle_count,
                    "contract_type": r.contract_type
                }
            }));
        }

        routes_out.push(ActiveRouteSummary {
            route_id: r.route_id,
            route_code: r.route_code,
            route_name: r.route_name,
            contract_id: r.contract_id,
            contract_number: r.contract_number,
            vendor_name: r.vendor_name,
            employer_name: r.employer_name,
            start_date: r.start_date,
            end_date: r.end_date,
            total_months: r.total_months,
            monthly_fee: r.monthly_fee,
            total_contract_fee: r.total_contract_fee,
            vehicle_count: r.vehicle_count,
            vehicle_plates: r.vehicle_plates,
            daily_distance_km: r.daily_distance_km,
            monthly_distance_km: r.monthly_distance_km,
            contract_type: r.contract_type,
            outbound_stops,
            inbound_stops,
            schedules,
            stops_signature,
            geometry_cached,
            road_outbound_coordinates,
            road_inbound_coordinates,
        });
    }

    for po in &post_offices {
        features.push(json!({
            "type": "Feature",
            "geometry": {
                "type": "Point",
                "coordinates": [po.longitude, po.latitude]
            },
            "properties": {
                "feature_kind": "post_office",
                "id": po.id,
                "office_code": po.office_code,
                "name": po.name
            }
        }));
    }

    Ok(Json(json!({
        "type": "FeatureCollection",
        "features": features,
        "routes": routes_out,
        "post_offices": post_offices
    })))
}

#[derive(Debug, sqlx::FromRow)]
struct StopCoordRow {
    latitude: f64,
    longitude: f64,
    direction: StopDirection,
}

fn endpoints_near_stops(road: &[[f64; 2]], stops: &[(f64, f64)]) -> bool {
    if road.is_empty() {
        return true;
    }
    if road.len() < 2 || stops.len() < 2 {
        return false;
    }
    let first = road[0];
    let last = road[road.len() - 1];
    let s0 = stops[0]; // (lat, lng)
    let s1 = stops[stops.len() - 1];
    let d0 = (first[0] - s0.1).hypot(first[1] - s0.0);
    let d1 = (last[0] - s1.1).hypot(last[1] - s1.0);
    d0 <= 0.25 && d1 <= 0.25
}

pub async fn save_route_geometry(
    State(state): State<AppState>,
    Json(payload): Json<SaveRouteGeometryPayload>,
) -> Result<StatusCode, AppError> {
    if !valid_coords(&payload.outbound) || !valid_coords(&payload.inbound) {
        return Err(AppError::BadRequest("พิกัดเส้นทางไม่ถูกต้อง".to_string()));
    }

    let is_active: Option<bool> =
        sqlx::query_scalar("SELECT status = 'ACTIVE' FROM contracts WHERE id = $1")
            .bind(payload.contract_id)
            .fetch_optional(&state.db)
            .await
            .map_err(|e| AppError::from_sqlx(e, "check active contract for geometry cache"))?;

    if !matches!(is_active, Some(true)) {
        return Err(AppError::Forbidden(
            "อนุญาตให้บันทึกแคชเส้นทางเฉพาะสัญญาที่ใช้งานอยู่เท่านั้น".to_string(),
        ));
    }

    let stops = sqlx::query_as::<_, StopCoordRow>(
        r#"
        SELECT po.latitude, po.longitude, cs.direction
        FROM contract_stops cs
        JOIN post_offices po ON po.id = cs.post_office_id
        WHERE cs.contract_id = $1
          AND cs.schedule_no = (
              SELECT MIN(schedule_no)
              FROM contract_stops
              WHERE contract_id = $1
          )
        ORDER BY cs.direction ASC, cs.stop_order ASC
        "#,
    )
    .bind(payload.contract_id)
    .fetch_all(&state.db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "verify stops for geometry cache"))?;

    if stops.is_empty() {
        return Err(AppError::NotFound("ไม่พบจุดจอดของสัญญานี้".to_string()));
    }

    let mut out_pts = Vec::new();
    let mut in_pts = Vec::new();
    for s in stops {
        match s.direction {
            StopDirection::Outbound => out_pts.push((s.latitude, s.longitude)),
            StopDirection::Inbound => in_pts.push((s.latitude, s.longitude)),
        }
    }
    let expected_sig = compute_stops_signature(&out_pts, &in_pts);
    if expected_sig != payload.stops_signature {
        return Err(AppError::BadRequest(
            "ข้อมูลจุดจอดเปลี่ยนแปลงแล้ว กรุณาโหลดเส้นทางใหม่".to_string(),
        ));
    }

    // Prevent cache poisoning: if an identical stops_signature is already cached, do not overwrite
    let existing_sig: Option<String> = sqlx::query_scalar(
        "SELECT stops_signature FROM route_geometry_cache WHERE contract_id = $1",
    )
    .bind(payload.contract_id)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "check existing geometry cache"))?;

    if existing_sig.as_deref() == Some(expected_sig.as_str()) {
        return Ok(StatusCode::NO_CONTENT);
    }

    if !endpoints_near_stops(&payload.outbound, &out_pts)
        || !endpoints_near_stops(&payload.inbound, &in_pts)
    {
        return Err(AppError::BadRequest(
            "พิกัดต้นทางหรือปลายทางไม่สอดคล้องกับจุดจอดของสัญญา".to_string(),
        ));
    }

    let geom_json = serde_json::to_value(CachedRoadGeometry {
        outbound: payload.outbound,
        inbound: payload.inbound,
    })
    .map_err(|e| AppError::Internal(format!("serialize geometry cache: {e}")))?;

    sqlx::query(
        r#"
        INSERT INTO route_geometry_cache (contract_id, stops_signature, geometry_json, updated_at)
        VALUES ($1, $2, $3, NOW())
        ON CONFLICT (contract_id) DO UPDATE
        SET stops_signature = EXCLUDED.stops_signature,
            geometry_json = EXCLUDED.geometry_json,
            updated_at = NOW()
        "#,
    )
    .bind(payload.contract_id)
    .bind(expected_sig)
    .bind(geom_json)
    .execute(&state.db)
    .await
    .map_err(|e| AppError::from_sqlx(e, "upsert route geometry cache"))?;

    Ok(StatusCode::NO_CONTENT)
}

