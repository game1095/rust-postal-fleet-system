use chrono::{DateTime, NaiveDate, NaiveTime, Utc};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, sqlx::Type)]
#[sqlx(type_name = "user_role", rename_all = "SCREAMING_SNAKE_CASE")]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum UserRole {
    Admin,
    Operator,
    Viewer,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, sqlx::Type)]
#[sqlx(type_name = "contract_type", rename_all = "SCREAMING_SNAKE_CASE")]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ContractType {
    WithContract,
    WithoutContract,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, sqlx::Type)]
#[sqlx(type_name = "contract_status", rename_all = "SCREAMING_SNAKE_CASE")]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ContractStatus {
    Active,
    Expired,
    Replaced,
    Draft,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, sqlx::Type)]
#[sqlx(type_name = "stop_direction", rename_all = "SCREAMING_SNAKE_CASE")]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum StopDirection {
    Outbound,
    Inbound,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct AuthUser {
    pub id: Uuid,
    pub username: String,
    pub role: UserRole,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct PostOfficeRow {
    pub id: Uuid,
    pub office_code: String,
    pub name: String,
    pub latitude: f64,
    pub longitude: f64,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub stop_ref_count: i64,
}

#[derive(Debug, Deserialize)]
pub struct PostOfficePayload {
    pub office_code: String,
    pub name: String,
    pub latitude: f64,
    pub longitude: f64,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct RouteListItem {
    pub id: Uuid,
    pub route_code: String,
    pub name: String,
    pub active_contract_id: Option<Uuid>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub contract_number: Option<String>,
    pub vendor_name: Option<String>,
    pub employer_name: Option<String>,
    pub start_date: Option<NaiveDate>,
    pub end_date: Option<NaiveDate>,
    pub monthly_fee: Option<Decimal>,
    pub total_contract_fee: Option<Decimal>,
    pub duration_years: Option<i32>,
    pub duration_months: Option<i32>,
    pub total_months: Option<i32>,
    pub vehicle_count: Option<i32>,
    pub vehicle_plates: Vec<String>,
    pub vehicle_types: Vec<String>,
    pub stop_count: i64,
    pub timed_stop_count: i64,
    pub schedule_count: i64,
    pub daily_distance_km: Option<Decimal>,
    pub monthly_distance_km: Option<Decimal>,
    pub contract_type: Option<ContractType>,
    pub contract_status: Option<ContractStatus>,
    pub has_pdf: bool,
    pub days_remaining: Option<i32>,
    pub history_count: i64,
}

#[derive(Debug, Deserialize)]
pub struct CreateRoutePayload {
    pub route_code: String,
    pub name: String,
}

#[derive(Debug, Deserialize)]
pub struct UpdateRoutePayload {
    pub route_code: Option<String>,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct ContractSummaryRow {
    pub id: Uuid,
    pub route_id: Uuid,
    pub route_code: String,
    pub route_name: String,
    pub contract_number: String,
    pub monthly_fee: Decimal,
    pub vendor_name: String,
    pub start_date: NaiveDate,
    pub end_date: NaiveDate,
    pub vehicle_count: i32,
    pub daily_distance_km: Decimal,
    pub employer_name: String,
    pub contract_type: ContractType,
    #[serde(skip_serializing)]
    pub pdf_file_path: Option<String>,
    pub status: ContractStatus,
    pub replaced_by_contract_id: Option<Uuid>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub duration_years: i32,
    pub duration_months: i32,
    pub total_months: i32,
    pub total_contract_fee: Decimal,
    pub monthly_distance_km: Decimal,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct ContractVehicleRow {
    pub id: Uuid,
    pub contract_id: Uuid,
    pub license_plate: String,
    pub vehicle_type: Option<String>,
    pub cargo_volume_m3: Option<Decimal>,
    pub fuel_consumption_km_per_l: Option<Decimal>,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct ContractStopDetail {
    pub id: Uuid,
    pub contract_id: Uuid,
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
pub struct ContractDetailResponse {
    #[serde(flatten)]
    pub summary: ContractSummaryRow,
    pub pdf_url: Option<String>,
    pub vehicles: Vec<ContractVehicleRow>,
    pub stops: Vec<ContractStopDetail>,
}

#[derive(Debug, Serialize)]
pub struct CareerSummary {
    pub total_contracts: usize,
    pub total_months: i64,
    pub total_budget: Decimal,
    pub total_distance_km_per_day: Decimal,
}

#[derive(Debug, Serialize)]
pub struct RouteHistoryResponse {
    pub route_id: Uuid,
    pub route_code: String,
    pub route_name: String,
    pub active_contract_id: Option<Uuid>,
    pub career_summary: CareerSummary,
    pub contracts: Vec<ContractDetailResponse>,
}

#[derive(Debug, Deserialize)]
pub struct VehicleInput {
    pub license_plate: String,
    pub vehicle_type: Option<String>,
    #[serde(default)]
    pub cargo_volume_m3: Option<Decimal>,
    #[serde(default)]
    pub fuel_consumption_km_per_l: Option<Decimal>,
}

/// Returns regulatory default (minimum cargo volume in m3, normal-route fuel economy in km/L)
/// for standard Thailand Post fleet vehicle classes.
pub fn default_vehicle_specs(vehicle_type: Option<&str>) -> (Option<Decimal>, Option<Decimal>) {
    let Some(raw) = vehicle_type else {
        return (None, None);
    };
    let compact: String = raw.chars().filter(|c| !c.is_whitespace()).collect();
    match compact.as_str() {
        "6ล้อ6ตัน" => (Some(Decimal::new(3974, 2)), Some(Decimal::new(500, 2))),
        "6ล้อ4ตัน" => (Some(Decimal::new(2257, 2)), Some(Decimal::new(700, 2))),
        "6ล้อ2ตัน" => (Some(Decimal::new(1152, 2)), Some(Decimal::new(800, 2))),
        "4ล้อ2ตัน" => (Some(Decimal::new(786, 2)), Some(Decimal::new(800, 2))),
        "4ล้อ1ตัน" => (Some(Decimal::new(612, 2)), Some(Decimal::new(1200, 2))),
        _ => (None, None),
    }
}

fn default_schedule_no() -> i32 {
    1
}

#[derive(Debug, Deserialize)]
pub struct StopInput {
    pub post_office_id: Uuid,
    #[serde(default = "default_schedule_no")]
    pub schedule_no: i32,
    #[serde(default)]
    pub schedule_name: Option<String>,
    pub stop_order: i32,
    pub direction: StopDirection,
    pub arrival_time: Option<String>,
    pub departure_time: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct ContractUpsertPayload {
    pub contract_number: String,
    pub monthly_fee: Decimal,
    pub vendor_name: String,
    pub start_date: NaiveDate,
    pub end_date: NaiveDate,
    pub vehicle_count: i32,
    pub daily_distance_km: Decimal,
    pub employer_name: String,
    pub contract_type: ContractType,
    pub vehicles: Vec<VehicleInput>,
    pub stops: Vec<StopInput>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_vehicle_specs_match_regulatory_table() {
        assert_eq!(
            default_vehicle_specs(Some("6 ล้อ 6 ตัน")),
            (Some(Decimal::new(3974, 2)), Some(Decimal::new(500, 2)))
        );
        assert_eq!(
            default_vehicle_specs(Some("6 ล้อ 4 ตัน")),
            (Some(Decimal::new(2257, 2)), Some(Decimal::new(700, 2)))
        );
        assert_eq!(
            default_vehicle_specs(Some("6 ล้อ 2 ตัน")),
            (Some(Decimal::new(1152, 2)), Some(Decimal::new(800, 2)))
        );
        assert_eq!(
            default_vehicle_specs(Some("4 ล้อ 2 ตัน")),
            (Some(Decimal::new(786, 2)), Some(Decimal::new(800, 2)))
        );
        assert_eq!(
            default_vehicle_specs(Some("4 ล้อ 1 ตัน")),
            (Some(Decimal::new(612, 2)), Some(Decimal::new(1200, 2)))
        );
        assert_eq!(
            default_vehicle_specs(Some("4 ล้อ1 ตัน")),
            (Some(Decimal::new(612, 2)), Some(Decimal::new(1200, 2)))
        );
        assert_eq!(default_vehicle_specs(Some("รถอื่น ๆ")), (None, None));
        assert_eq!(default_vehicle_specs(None), (None, None));
    }
}

