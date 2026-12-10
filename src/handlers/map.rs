use std::collections::HashMap;

use axum::{Json, extract::State, http::StatusCode};
use chrono::NaiveTime;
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
    monthly_fee: Decimal,
    total_contract_fee: Decimal,
    vehicle_count: i32,
    daily_distance_km: Decimal,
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

#[derive(Debug, Serialize)]
pub struct MapStopPoint {
    pub post_office_id: Uuid,
    pub office_code: String,
    pub office_name: String,
    pub latitude: f64,
    pub longitude: f64,
    pub stop_order: i32,
    pub direction: StopDirection,
    pub arrival_time: Option<NaiveTime>,
    pub departure_time: Option<NaiveTime>,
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
    pub monthly_fee: Decimal,
    pub total_contract_fee: Decimal,
    pub vehicle_count: i32,
    pub daily_distance_km: Decimal,
    pub contract_type: ContractType,
    pub outbound_stops: Vec<MapStopPoint>,
    pub inbound_stops: Vec<MapStopPoint>,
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
            vcs.monthly_fee,
            vcs.total_contract_fee,
            vcs.vehicle_count,
            vcs.daily_distance_km,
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
                cs.stop_order,
                cs.direction,
                cs.arrival_time,
                cs.departure_time
            FROM contract_stops cs
            JOIN post_offices po ON po.id = cs.post_office_id
            WHERE cs.contract_id = ANY($1)
            ORDER BY cs.contract_id, cs.direction ASC, cs.stop_order ASC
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

    let mut stops_by_contract: HashMap<Uuid, (Vec<MapStopPoint>, Vec<MapStopPoint>)> =
        HashMap::new();
    for s in stops {
        let entry = stops_by_contract.entry(s.contract_id).or_default();
        let point = MapStopPoint {
            post_office_id: s.post_office_id,
            office_code: s.office_code,
            office_name: s.office_name,
            latitude: s.latitude,
            longitude: s.longitude,
            stop_order: s.stop_order,
            direction: s.direction,
            arrival_time: s.arrival_time,
            departure_time: s.departure_time,
        };
        match s.direction {
            StopDirection::Outbound => entry.0.push(point),
            StopDirection::Inbound => entry.1.push(point),
        }
    }

    let mut features: Vec<Value> = Vec::new();
    let mut routes_out: Vec<ActiveRouteSummary> = Vec::new();

    for r in active_routes {
        let (outbound_stops, inbound_stops) = stops_by_contract
            .remove(&r.contract_id)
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
            monthly_fee: r.monthly_fee,
            total_contract_fee: r.total_contract_fee,
            vehicle_count: r.vehicle_count,
            daily_distance_km: r.daily_distance_km,
            contract_type: r.contract_type,
            outbound_stops,
            inbound_stops,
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

pub async fn save_route_geometry(
    State(state): State<AppState>,
    Json(payload): Json<SaveRouteGeometryPayload>,
) -> Result<StatusCode, AppError> {
    if !valid_coords(&payload.outbound) || !valid_coords(&payload.inbound) {
        return Err(AppError::BadRequest("พิกัดเส้นทางไม่ถูกต้อง".to_string()));
    }

    let stops = sqlx::query_as::<_, StopCoordRow>(
        r#"
        SELECT po.latitude, po.longitude, cs.direction
        FROM contract_stops cs
        JOIN post_offices po ON po.id = cs.post_office_id
        WHERE cs.contract_id = $1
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

