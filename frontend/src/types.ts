export type UserRole = "ADMIN" | "OPERATOR" | "VIEWER";
export type ContractType = "WITH_CONTRACT" | "WITHOUT_CONTRACT";
export type ContractStatus = "ACTIVE" | "EXPIRED" | "REPLACED" | "DRAFT";
export type StopDirection = "OUTBOUND" | "INBOUND";

export interface AuthUser {
  id: string;
  username: string;
  role: UserRole;
}

export interface PostOffice {
  id: string;
  office_code: string;
  name: string;
  latitude: number;
  longitude: number;
  created_at?: string;
  updated_at?: string;
  stop_ref_count?: number;
}

export interface RouteListItem {
  id: string;
  route_code: string;
  name: string;
  active_contract_id: string | null;
  contract_number: string | null;
  vendor_name: string | null;
  employer_name: string | null;
  start_date: string | null;
  end_date: string | null;
  monthly_fee: number | null;
  total_contract_fee: number | null;
  duration_years: number | null;
  duration_months: number | null;
  total_months: number | null;
  vehicle_count: number | null;
  vehicle_plates?: string[];
  vehicle_types?: string[];
  stop_count?: number;
  timed_stop_count?: number;
  schedule_count?: number;
  daily_distance_km: number | null;
  monthly_distance_km: number | null;
  contract_type: ContractType | null;
  contract_status: ContractStatus | null;
  has_pdf: boolean;
  days_remaining: number | null;
  history_count: number;
}

export interface ContractVehicle {
  id?: string;
  contract_id?: string;
  license_plate: string;
  vehicle_type: string | null;
  cargo_volume_m3?: number | null;
  fuel_consumption_km_per_l?: number | null;
}

export interface ContractStopDetail {
  id?: string;
  contract_id?: string;
  post_office_id: string;
  office_code: string;
  office_name: string;
  latitude: number;
  longitude: number;
  schedule_no?: number;
  schedule_name?: string;
  stop_order: number;
  direction: StopDirection;
  arrival_time: string | null;
  departure_time: string | null;
}

export interface ContractDetail {
  id: string;
  route_id: string;
  route_code: string;
  route_name: string;
  contract_number: string;
  monthly_fee: number;
  vendor_name: string;
  start_date: string;
  end_date: string;
  vehicle_count: number;
  daily_distance_km: number;
  employer_name: string;
  contract_type: ContractType;
  pdf_url: string | null;
  status: ContractStatus;
  replaced_by_contract_id: string | null;
  duration_years: number;
  duration_months: number;
  total_months: number;
  total_contract_fee: number;
  monthly_distance_km: number;
  vehicles: ContractVehicle[];
  stops: ContractStopDetail[];
}

export interface CareerSummary {
  total_contracts: number;
  total_months: number;
  total_budget: number;
  total_distance_km_per_day: number;
}

export interface RouteHistoryResponse {
  route_id: string;
  route_code: string;
  route_name: string;
  active_contract_id: string | null;
  career_summary: CareerSummary;
  contracts: ContractDetail[];
}

export interface MapStopPoint {
  post_office_id: string;
  office_code: string;
  office_name: string;
  latitude: number;
  longitude: number;
  schedule_no?: number;
  schedule_name?: string;
  stop_order: number;
  direction: StopDirection;
  arrival_time: string | null;
  departure_time: string | null;
}

export interface MapRouteSchedule {
  schedule_no: number;
  schedule_name: string;
  outbound_stops: MapStopPoint[];
  inbound_stops: MapStopPoint[];
}

export interface ActiveRouteMapItem {
  route_id: string;
  route_code: string;
  route_name: string;
  contract_id: string;
  contract_number: string;
  vendor_name: string;
  employer_name: string;
  start_date?: string;
  end_date?: string;
  total_months?: number;
  monthly_fee: number;
  total_contract_fee: number;
  vehicle_count: number;
  vehicle_plates?: string[];
  daily_distance_km: number;
  monthly_distance_km?: number;
  contract_type: ContractType;
  outbound_stops: MapStopPoint[];
  inbound_stops: MapStopPoint[];
  schedules?: MapRouteSchedule[];
  stops_signature?: string;
  geometry_cached?: boolean;
  road_outbound_coordinates?: [number, number][] | null;
  road_inbound_coordinates?: [number, number][] | null;
}

export interface ActiveRoutesMapPayload {
  type: "FeatureCollection";
  features: GeoJSON.Feature[];
  routes: ActiveRouteMapItem[];
  post_offices: PostOffice[];
}

export interface ContractUpsertInput {
  contract_number: string;
  monthly_fee: number;
  vendor_name: string;
  start_date: string;
  end_date: string;
  vehicle_count: number;
  daily_distance_km: number;
  employer_name: string;
  contract_type: ContractType;
  vehicles: {
    license_plate: string;
    vehicle_type: string | null;
    cargo_volume_m3?: number | null;
    fuel_consumption_km_per_l?: number | null;
  }[];
  stops: {
    post_office_id: string;
    schedule_no: number;
    schedule_name: string;
    stop_order: number;
    direction: StopDirection;
    arrival_time: string | null;
    departure_time: string | null;
  }[];
}

export interface UserAccount {
  id: string;
  username: string;
  role: UserRole;
  created_at: string;
  updated_at: string;
}

export interface AuditLogItem {
  id: string;
  user_id: string | null;
  username: string;
  user_role: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  summary: string;
  details: Record<string, unknown> | null;
  created_at: string;
}

export interface AuditLogListResponse {
  total: number;
  items: AuditLogItem[];
}

export type RenewalTier =
  | "EXPIRED"
  | "URGENT_30"
  | "TENDER_90"
  | "PREP_180"
  | "HEALTHY"
  | "NO_CONTRACT";

export interface AnalyticsOverview {
  total_routes: number;
  active_contracts: number;
  no_contract_count: number;
  expired_count: number;
  within_30_days: number;
  days_31_to_90: number;
  days_91_to_180: number;
  over_180_days: number;
  total_vehicles: number;
  total_daily_km: number;
  total_monthly_km: number;
  total_monthly_fee: number;
  total_contract_fee: number;
  avg_cost_per_km: number | null;
  min_cost_per_km: number | null;
  max_cost_per_km: number | null;
  total_cargo_volume_m3: number;
  avg_cost_per_m3_month: number | null;
  avg_cost_per_km_m3: number | null;
  total_est_monthly_fuel_liters: number;
  avg_fuel_km_per_l: number | null;
}

export interface EmployerAnalyticsItem {
  employer_name: string;
  route_count: number;
  vehicle_count: number;
  daily_distance_km: number;
  monthly_fee: number;
  total_contract_fee: number;
  avg_cost_per_km: number | null;
  total_cargo_volume_m3: number;
  est_monthly_fuel_liters: number;
  avg_cost_per_m3_month: number | null;
}

export interface VendorAnalyticsItem {
  vendor_name: string;
  route_count: number;
  vehicle_count: number;
  monthly_fee: number;
  total_contract_fee: number;
}

export interface RouteAnalyticsItem {
  route_id: string;
  route_code: string;
  route_name: string;
  contract_id: string | null;
  contract_number: string | null;
  employer_name: string | null;
  vendor_name: string | null;
  start_date: string | null;
  end_date: string | null;
  days_remaining: number | null;
  renewal_tier: RenewalTier;
  monthly_fee: number | null;
  total_contract_fee: number | null;
  vehicle_count: number | null;
  daily_distance_km: number | null;
  monthly_distance_km: number | null;
  cost_per_km: number | null;
  prev_monthly_fee: number | null;
  fee_change_pct: number | null;
  vehicle_types: string[];
  total_cargo_volume_m3: number | null;
  avg_fuel_km_per_l: number | null;
  cost_per_m3_month: number | null;
  cost_per_km_m3: number | null;
  est_monthly_fuel_liters: number | null;
}

export interface FleetAnalyticsResponse {
  overview: AnalyticsOverview;
  by_employer: EmployerAnalyticsItem[];
  by_vendor: VendorAnalyticsItem[];
  route_metrics: RouteAnalyticsItem[];
}

export interface DieselB20PriceResponse {
  fuel_type: string;
  price_thb: number;
  unit: string;
  source: string;
  price_date: string | null;
  fetched_at: string;
  is_live: boolean;
}

export interface ActiveBanInfo {
  ip: string;
  reason: string;
  remaining_secs: number;
  offense_count: number;
}

export interface SecurityStatusSnapshot {
  trust_proxy: boolean;
  blocked_rate_limit: number;
  blocked_bot: number;
  blocked_waf: number;
  blocked_honeypot: number;
  blocked_token: number;
  blocked_replay?: number;
  blocked_concurrency?: number;
  active_bans: ActiveBanInfo[];
}

export interface ActiveSessionItem {
  session_key: string;
  user_id: string;
  username: string;
  role: UserRole;
  client_ip: string | null;
  user_agent: string | null;
  created_at: string;
  expires_at: string;
  is_current: boolean;
}

export type IssueSeverity = "CRITICAL" | "WARNING" | "INFO";

export interface DataQualityIssue {
  id: string;
  category: string;
  category_label: string;
  severity: IssueSeverity;
  entity_type: string;
  entity_code: string;
  entity_name: string;
  route_id: string | null;
  title: string;
  description: string;
  fix_path: string;
}

export interface DataQualityCategoryCount {
  category: string;
  label: string;
  severity: IssueSeverity;
  count: number;
}

export interface DataQualitySummary {
  health_score: number;
  total_routes: number;
  healthy_routes: number;
  total_post_offices: number;
  total_issues: number;
  critical_count: number;
  warning_count: number;
  info_count: number;
  checked_at: string;
}

export interface DataQualityReport {
  summary: DataQualitySummary;
  categories: DataQualityCategoryCount[];
  issues: DataQualityIssue[];
}

