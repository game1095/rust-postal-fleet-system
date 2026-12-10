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
  stop_count?: number;
  timed_stop_count?: number;
  daily_distance_km: number | null;
  monthly_distance_km: number | null;
  contract_type: ContractType | null;
  contract_status: ContractStatus | null;
  pdf_file_path: string | null;
  days_remaining: number | null;
  history_count: number;
}

export interface ContractVehicle {
  id?: string;
  contract_id?: string;
  license_plate: string;
  vehicle_type: string | null;
}

export interface ContractStopDetail {
  id?: string;
  contract_id?: string;
  post_office_id: string;
  office_code: string;
  office_name: string;
  latitude: number;
  longitude: number;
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
  pdf_file_path: string | null;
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
  stop_order: number;
  direction: StopDirection;
  arrival_time: string | null;
  departure_time: string | null;
}

export interface ActiveRouteMapItem {
  route_id: string;
  route_code: string;
  route_name: string;
  contract_id: string;
  contract_number: string;
  vendor_name: string;
  employer_name: string;
  monthly_fee: number;
  total_contract_fee: number;
  vehicle_count: number;
  daily_distance_km: number;
  contract_type: ContractType;
  outbound_stops: MapStopPoint[];
  inbound_stops: MapStopPoint[];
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
  vehicles: { license_plate: string; vehicle_type: string | null }[];
  stops: {
    post_office_id: string;
    stop_order: number;
    direction: StopDirection;
    arrival_time: string | null;
    departure_time: string | null;
  }[];
}

