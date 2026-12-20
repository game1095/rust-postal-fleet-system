export interface VehicleClassSpec {
  readonly type: string;
  /** ปริมาตรบรรทุกขั้นต่ำตามระเบียบ (ลบ.ม.) */
  readonly cargoVolumeM3: number;
  /** อัตราสิ้นเปลืองน้ำมันเส้นทางปกติ (กม./ลิตร) */
  readonly fuelKmPerL: number;
}

export const VEHICLE_CLASS_SPECS: readonly VehicleClassSpec[] = [
  { type: "6 ล้อ 6 ตัน", cargoVolumeM3: 39.74, fuelKmPerL: 5 },
  { type: "6 ล้อ 4 ตัน", cargoVolumeM3: 22.57, fuelKmPerL: 7 },
  { type: "6 ล้อ 2 ตัน", cargoVolumeM3: 11.52, fuelKmPerL: 8 },
  { type: "4 ล้อ 2 ตัน", cargoVolumeM3: 7.86, fuelKmPerL: 8 },
  { type: "4 ล้อ 1 ตัน", cargoVolumeM3: 6.12, fuelKmPerL: 12 },
] as const;

export const VEHICLE_TYPE_OPTIONS = VEHICLE_CLASS_SPECS.map((s) => s.type);

export function normalizeVehicleType(raw: string | null | undefined): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return "";
  return trimmed.replace(/^(\d+)\s*ล้อ\s*(\d+)\s*ตัน$/, "$1 ล้อ $2 ตัน");
}

export function getDefaultVehicleSpec(
  raw: string | null | undefined
): VehicleClassSpec | null {
  const normalized = normalizeVehicleType(raw);
  if (!normalized) return null;
  return VEHICLE_CLASS_SPECS.find((s) => s.type === normalized) ?? null;
}

