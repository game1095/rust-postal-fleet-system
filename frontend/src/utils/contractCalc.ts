export interface DurationBreakdown {
  years: number;
  months: number;
  totalMonths: number;
}

/**
 * Mirrors PostgreSQL AGE(end_date + INTERVAL '1 day', start_date)
 */
export function calculateContractDuration(
  startDateStr: string,
  endDateStr: string
): DurationBreakdown {
  if (!startDateStr || !endDateStr) {
    return { years: 0, months: 0, totalMonths: 0 };
  }
  const start = new Date(`${startDateStr}T00:00:00Z`);
  const end = new Date(`${endDateStr}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    return { years: 0, months: 0, totalMonths: 0 };
  }

  // Add 1 day to end_date inclusive range
  const endPlus = new Date(end.getTime() + 86_400_000);

  let years = endPlus.getUTCFullYear() - start.getUTCFullYear();
  let months = endPlus.getUTCMonth() - start.getUTCMonth();
  let days = endPlus.getUTCDate() - start.getUTCDate();

  if (days < 0) {
    months -= 1;
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  if (years < 0) {
    return { years: 0, months: 0, totalMonths: 0 };
  }

  return {
    years,
    months,
    totalMonths: years * 12 + months,
  };
}

export function formatMoney(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "-";
  return new Intl.NumberFormat("th-TH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "-";
  return new Intl.NumberFormat("th-TH", {
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatTimeShort(value: string | null | undefined): string {
  if (!value) return "--:--";
  return value.slice(0, 5);
}

export function formatDateThaiShort(value: string | null | undefined): string {
  if (!value) return "-";
  const parts = value.split("-");
  if (parts.length !== 3) return value;
  const year = Number(parts[0]) + 543;
  return `${parts[2]}/${parts[1]}/${year}`;
}

export function parseGoogleMapsCoords(
  raw: string
): { latitude: number; longitude: number } | null {
  const s = raw.trim();
  if (!s) return null;

  // Match @lat,lng in Google Maps URL or plain "lat, lng"
  const atMatch = s.match(/@(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
  if (atMatch) {
    const lat = Number(atMatch[1]);
    const lng = Number(atMatch[2]);
    if (isValidLatLng(lat, lng)) return { latitude: lat, longitude: lng };
  }

  const pairMatch = s.match(/(-?\d{1,2}\.\d+)\s*[,;\s]\s*(-?\d{1,3}\.\d+)/);
  if (pairMatch) {
    const lat = Number(pairMatch[1]);
    const lng = Number(pairMatch[2]);
    if (isValidLatLng(lat, lng)) return { latitude: lat, longitude: lng };
  }

  return null;
}

function isValidLatLng(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export const EMPLOYER_PRESETS = [
  "ศป.นครสวรรค์",
  "ศป.พิษณุโลก",
  "ปณ.แม่สอด",
  "ปณ.หล่มสัก",
  "ปณ.แคมป์สน",
  "ปณ.บึงสามพัน",
] as const;

/**
 * Group and sort employer filter options by preset priority, then Thai locale.
 */
export function buildEmployerFilterOptions(
  items: { employer_name?: string | null }[]
): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    const emp = (item.employer_name ?? "").trim();
    if (!emp) continue;
    counts.set(emp, (counts.get(emp) ?? 0) + 1);
  }
  const presets: readonly string[] = EMPLOYER_PRESETS;
  return Array.from(counts.entries())
    .sort(([a], [b]) => {
      const ia = presets.indexOf(a);
      const ib = presets.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b, "th");
    })
    .map(([name, count]) => ({ name, count }));
}

