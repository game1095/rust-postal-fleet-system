import type {
  ActiveRouteMapItem,
  MapStopPoint,
  PostOffice,
  RouteAnalyticsItem,
  StopDirection,
} from "../types";
import { formatTimeShort } from "./contractCalc";

export type MapLensMode =
  | "DEFAULT"
  | "COST_HEATMAP"
  | "FLEET_CAPACITY";

export interface RouteLensStyle {
  color: string;
  casingColor: string;
  widthBoost: number;
  bucketKey: string;
  bucketLabel: string;
  metricSummary: string;
}

export interface LensLegendItem {
  key: string;
  color: string;
  label: string;
  count: number;
}

export interface OfficeCoverageStats {
  visitCountByOfficeId: Map<string, number>;
  routeCountByOfficeId: Map<string, number>;
  servedCount: number;
  unservedCount: number;
  maxVisits: number;
}

export interface LiveTripSnapshot {
  tripKey: string;
  contractId: string;
  routeId: string;
  routeCode: string;
  routeName: string;
  employerName: string;
  vendorName: string;
  scheduleNo: number;
  scheduleName: string;
  direction: StopDirection;
  originName: string;
  destName: string;
  prevStopName: string;
  nextStopName: string;
  startMin: number;
  endMin: number;
  nextEtaMin: number;
  progressPct: number;
  status: "RUNNING" | "UPCOMING" | "RECENT";
  minutesUntilDeparture?: number;
  minutesSinceArrival?: number;
  lngLat: [number, number];
  vehicleType: string | null;
}

export interface LiveFleetSnapshot {
  refMinutes: number;
  running: LiveTripSnapshot[];
  upcoming: LiveTripSnapshot[];
  recent: LiveTripSnapshot[];
}

export const MAP_LENS_OPTIONS: {
  id: MapLensMode;
  label: string;
  shortLabel: string;
  description: string;
}[] = [
  {
    id: "DEFAULT",
    label: "สีมาตรฐานแผนที่",
    shortLabel: "มาตรฐาน",
    description: "แสดงเส้นทางสีกลางและไฮไลต์สีเฉพาะสายที่เลือก",
  },
  {
    id: "COST_HEATMAP",
    label: "ต้นทุน/กม. (Cost Heatmap)",
    shortLabel: "ต้นทุน/กม.",
    description: "เทียบต้นทุนค่าจ้างต่อ กม. กับค่าเฉลี่ยภูมิภาค (เขียว=คุ้มค่า, แดง=แพงกว่า >25%)",
  },
  {
    id: "FLEET_CAPACITY",
    label: "ขนาดรถ & กำลังบรรทุก",
    shortLabel: "ขนาดรถ",
    description: "แยกสีเส้นทางตามขนาดรถบรรทุก (6 ล้อ 6 ตัน → 4 ล้อ 1 ตัน)",
  },
];

const FLEET_BUCKETS: {
  key: string;
  match: string;
  label: string;
  color: string;
  widthBoost: number;
}[] = [
  {
    key: "6W6T",
    match: "6 ล้อ 6 ตัน",
    label: "6 ล้อ 6 ตัน (39.74 ลบ.ม.)",
    color: "#991B1B",
    widthBoost: 1.5,
  },
  {
    key: "6W4T",
    match: "6 ล้อ 4 ตัน",
    label: "6 ล้อ 4 ตัน (22.57 ลบ.ม.)",
    color: "#D97706",
    widthBoost: 1.0,
  },
  {
    key: "6W2T",
    match: "6 ล้อ 2 ตัน",
    label: "6 ล้อ 2 ตัน (11.52 ลบ.ม.)",
    color: "#2563EB",
    widthBoost: 0.6,
  },
  {
    key: "4W2T",
    match: "4 ล้อ 2 ตัน",
    label: "4 ล้อ 2 ตัน (7.86 ลบ.ม.)",
    color: "#0D9488",
    widthBoost: 0.3,
  },
  {
    key: "4W1T",
    match: "4 ล้อ 1 ตัน",
    label: "4 ล้อ 1 ตัน (6.12 ลบ.ม.)",
    color: "#059669",
    widthBoost: 0,
  },
];

function computeDaysRemainingFallback(endDate?: string): number | null {
  if (!endDate) return null;
  const parsed = Date.parse(endDate);
  if (Number.isNaN(parsed)) return null;
  const now = new Date();
  const todayMidnight = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((parsed - todayMidnight) / 86_400_000);
}

export function getRouteCostPerKm(
  route: ActiveRouteMapItem,
  metric?: RouteAnalyticsItem
): number | null {
  if (metric && typeof metric.cost_per_km === "number" && Number.isFinite(metric.cost_per_km)) {
    return metric.cost_per_km;
  }
  const monthlyKm =
    route.monthly_distance_km && route.monthly_distance_km > 0
      ? route.monthly_distance_km
      : route.daily_distance_km > 0
      ? route.daily_distance_km * 30
      : 0;
  if (monthlyKm <= 0 || route.monthly_fee <= 0) return null;
  return route.monthly_fee / monthlyKm;
}

export function getRouteDaysRemaining(
  route: ActiveRouteMapItem,
  metric?: RouteAnalyticsItem
): number | null {
  if (metric && typeof metric.days_remaining === "number") {
    return metric.days_remaining;
  }
  return computeDaysRemainingFallback(route.end_date);
}

export function computeRouteLensStyle(
  route: ActiveRouteMapItem,
  metric: RouteAnalyticsItem | undefined,
  avgCostPerKm: number | null,
  lens: MapLensMode
): RouteLensStyle {
  if (lens === "COST_HEATMAP") {
    const cpk = getRouteCostPerKm(route, metric);
    if (cpk === null || !avgCostPerKm || avgCostPerKm <= 0) {
      return {
        color: "#94A3B8",
        casingColor: "#475569",
        widthBoost: 0,
        bucketKey: "COST_NA",
        bucketLabel: "ไม่มีข้อมูลระยะทาง",
        metricSummary: "ไม่มีข้อมูลระยะทาง",
      };
    }
    const ratio = cpk / avgCostPerKm;
    const pctDiff = Math.round((ratio - 1) * 100);
    const diffLabel = `${pctDiff >= 0 ? "+" : ""}${pctDiff}% จากเฉลี่ย`;
    if (ratio > 1.25) {
      return {
        color: "#C8102E",
        casingColor: "#450A0A",
        widthBoost: 1.6,
        bucketKey: "COST_HIGH",
        bucketLabel: "สูงกว่าเฉลี่ย >25%",
        metricSummary: `฿${cpk.toFixed(2)}/กม. (${diffLabel})`,
      };
    }
    if (ratio > 1.05) {
      return {
        color: "#EA580C",
        casingColor: "#431407",
        widthBoost: 0.9,
        bucketKey: "COST_ABOVE",
        bucketLabel: "สูงกว่าเฉลี่ย 5–25%",
        metricSummary: `฿${cpk.toFixed(2)}/กม. (${diffLabel})`,
      };
    }
    if (ratio >= 0.85) {
      return {
        color: "#2563EB",
        casingColor: "#1E3A8A",
        widthBoost: 0.3,
        bucketKey: "COST_NORMAL",
        bucketLabel: "ใกล้เคียงค่าเฉลี่ย",
        metricSummary: `฿${cpk.toFixed(2)}/กม. (${diffLabel})`,
      };
    }
    return {
      color: "#059669",
      casingColor: "#064E3B",
      widthBoost: 0.3,
      bucketKey: "COST_EFFICIENT",
      bucketLabel: "คุ้มค่ากว่าเฉลี่ย >15%",
      metricSummary: `฿${cpk.toFixed(2)}/กม. (${diffLabel})`,
    };
  }

  if (lens === "FLEET_CAPACITY") {
    const primaryType = (metric?.vehicle_types?.[0] ?? "").trim();
    const matched = FLEET_BUCKETS.find((b) => primaryType.includes(b.match));
    if (matched) {
      return {
        color: matched.color,
        casingColor: "#1D2B44",
        widthBoost: matched.widthBoost,
        bucketKey: matched.key,
        bucketLabel: matched.label,
        metricSummary: `${primaryType} · ${route.vehicle_count} คัน`,
      };
    }
    return {
      color: "#64748B",
      casingColor: "#334155",
      widthBoost: 0,
      bucketKey: "FLEET_OTHER",
      bucketLabel: "ไม่ระบุขนาดรถ",
      metricSummary: primaryType || "ไม่ระบุขนาดรถ",
    };
  }

  return {
    color: "#A8B1BC",
    casingColor: "#707E8F",
    widthBoost: 0,
    bucketKey: "DEFAULT",
    bucketLabel: "มาตรฐาน",
    metricSummary: "",
  };
}

export function buildLensLegend(
  lens: MapLensMode,
  routes: ActiveRouteMapItem[],
  metricsByContractId: Map<string, RouteAnalyticsItem>,
  avgCostPerKm: number | null
): LensLegendItem[] {
  if (lens === "DEFAULT") return [];

  const counts = new Map<string, number>();
  for (const r of routes) {
    const st = computeRouteLensStyle(
      r,
      metricsByContractId.get(r.contract_id),
      avgCostPerKm,
      lens
    );
    counts.set(st.bucketKey, (counts.get(st.bucketKey) ?? 0) + 1);
  }

  if (lens === "COST_HEATMAP") {
    const defs = [
      { key: "COST_HIGH", color: "#C8102E", label: "แพงกว่าเฉลี่ย >25%" },
      { key: "COST_ABOVE", color: "#EA580C", label: "สูงกว่าเฉลี่ย 5–25%" },
      { key: "COST_NORMAL", color: "#2563EB", label: "ใกล้เคียงค่าเฉลี่ย" },
      { key: "COST_EFFICIENT", color: "#059669", label: "คุ้มค่ากว่าเฉลี่ย" },
      { key: "COST_NA", color: "#94A3B8", label: "ไม่มีระยะทาง" },
    ];
    return defs
      .map((d) => ({ ...d, count: counts.get(d.key) ?? 0 }))
      .filter((d) => d.count > 0 || d.key !== "COST_NA");
  }

  if (lens === "FLEET_CAPACITY") {
    const items: LensLegendItem[] = FLEET_BUCKETS.map((b) => ({
      key: b.key,
      color: b.color,
      label: b.match,
      count: counts.get(b.key) ?? 0,
    }));
    const otherCount = counts.get("FLEET_OTHER") ?? 0;
    if (otherCount > 0) {
      items.push({
        key: "FLEET_OTHER",
        color: "#64748B",
        label: "ไม่ระบุ",
        count: otherCount,
      });
    }
    return items;
  }

  return [];
}

export function computeOfficeCoverageStats(
  postOffices: PostOffice[],
  routes: ActiveRouteMapItem[]
): OfficeCoverageStats {
  const visitCountByOfficeId = new Map<string, number>();
  const routeIdsByOfficeId = new Map<string, Set<string>>();

  for (const r of routes) {
    const schedules =
      r.schedules && r.schedules.length > 0
        ? r.schedules
        : [
            {
              schedule_no: 1,
              schedule_name: "ตารางที่ 1",
              outbound_stops: r.outbound_stops,
              inbound_stops: r.inbound_stops,
            },
          ];
    for (const sc of schedules) {
      for (const s of [...sc.outbound_stops, ...sc.inbound_stops]) {
        visitCountByOfficeId.set(
          s.post_office_id,
          (visitCountByOfficeId.get(s.post_office_id) ?? 0) + 1
        );
        let rset = routeIdsByOfficeId.get(s.post_office_id);
        if (!rset) {
          rset = new Set<string>();
          routeIdsByOfficeId.set(s.post_office_id, rset);
        }
        rset.add(r.contract_id);
      }
    }
  }

  const routeCountByOfficeId = new Map<string, number>();
  let servedCount = 0;
  let unservedCount = 0;
  let maxVisits = 0;

  for (const po of postOffices) {
    const rc = routeIdsByOfficeId.get(po.id)?.size ?? 0;
    const vc = visitCountByOfficeId.get(po.id) ?? 0;
    routeCountByOfficeId.set(po.id, rc);
    if (rc > 0) servedCount++;
    else unservedCount++;
    if (vc > maxVisits) maxVisits = vc;
  }

  return {
    visitCountByOfficeId,
    routeCountByOfficeId,
    servedCount,
    unservedCount,
    maxVisits,
  };
}

function parseTimeMins(t: string | null | undefined): number | null {
  if (!t) return null;
  const parts = t.split(":");
  if (parts.length < 2) return null;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

export function formatMinutesHHMM(mins: number): string {
  const norm = ((Math.floor(mins) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(norm / 60)).padStart(2, "0");
  const mm = String(norm % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function makeTripKey(
  contractId: string,
  scheduleNo: number,
  direction: StopDirection
): string {
  return `${contractId}:${scheduleNo}:${direction}`;
}

export function computeLiveFleetSnapshot(
  routes: ActiveRouteMapItem[],
  refMinutesRaw: number,
  metricsByContractId: Map<string, RouteAnalyticsItem>
): LiveFleetSnapshot {
  const refMin = ((refMinutesRaw % 1440) + 1440) % 1440;
  const running: LiveTripSnapshot[] = [];
  const upcoming: LiveTripSnapshot[] = [];
  const recent: LiveTripSnapshot[] = [];

  for (const route of routes) {
    const metric = metricsByContractId.get(route.contract_id);
    const vehicleType = metric?.vehicle_types?.[0] ?? null;
    const schedules =
      route.schedules && route.schedules.length > 0
        ? route.schedules
        : [
            {
              schedule_no: 1,
              schedule_name: "ตารางที่ 1",
              outbound_stops: route.outbound_stops,
              inbound_stops: route.inbound_stops,
            },
          ];

    for (const sc of schedules) {
      const dirs: { dir: StopDirection; stops: MapStopPoint[] }[] = [
        {
          dir: "OUTBOUND",
          stops: [...sc.outbound_stops].sort((a, b) => a.stop_order - b.stop_order),
        },
        {
          dir: "INBOUND",
          stops: [...sc.inbound_stops].sort((a, b) => a.stop_order - b.stop_order),
        },
      ];

      for (const { dir, stops } of dirs) {
        if (stops.length < 2) continue;

        const timed: {
          stop: MapStopPoint;
          arrMin: number;
          depMin: number;
        }[] = [];
        let dayOffset = 0;
        let lastTime: number | null = null;
        for (const s of stops) {
          const aRaw = parseTimeMins(s.arrival_time);
          const dRaw = parseTimeMins(s.departure_time);
          if (aRaw === null && dRaw === null) continue;
          let arr = (aRaw ?? dRaw!) + dayOffset;
          if (lastTime !== null && arr < lastTime - 30) {
            dayOffset += 1440;
            arr += 1440;
          }
          let dep = (dRaw ?? aRaw!) + dayOffset;
          if (dep < arr) {
            dayOffset += 1440;
            dep += 1440;
          }
          lastTime = dep;
          timed.push({ stop: s, arrMin: arr, depMin: dep });
        }

        if (timed.length < 2) continue;
        const startMin = timed[0].arrMin;
        const endMin = timed[timed.length - 1].depMin;
        if (endMin <= startMin) continue;

        const originName = timed[0].stop.office_name;
        const destName = timed[timed.length - 1].stop.office_name;
        const tripKey = makeTripKey(route.contract_id, sc.schedule_no, dir);

        // Check active (including midnight crossover wrap)
        let effT: number | null = null;
        if (refMin >= startMin && refMin <= endMin) {
          effT = refMin;
        } else if (refMin + 1440 >= startMin && refMin + 1440 <= endMin) {
          effT = refMin + 1440;
        }

        if (effT !== null) {
          let prevStop = timed[0].stop;
          let nextStop = timed[timed.length - 1].stop;
          let nextEtaMin = timed[timed.length - 1].arrMin;
          let lngLat: [number, number] = [prevStop.longitude, prevStop.latitude];

          for (let i = 0; i < timed.length; i++) {
            const cur = timed[i];
            if (effT <= cur.depMin) {
              prevStop = cur.stop;
              nextStop = timed[Math.min(i + 1, timed.length - 1)].stop;
              nextEtaMin = timed[Math.min(i + 1, timed.length - 1)].arrMin;
              lngLat = [cur.stop.longitude, cur.stop.latitude];
              break;
            }
            const nxt = timed[i + 1];
            if (!nxt) {
              prevStop = cur.stop;
              nextStop = cur.stop;
              nextEtaMin = cur.arrMin;
              lngLat = [cur.stop.longitude, cur.stop.latitude];
              break;
            }
            if (effT < nxt.arrMin) {
              const frac =
                (effT - cur.depMin) / Math.max(1e-6, nxt.arrMin - cur.depMin);
              prevStop = cur.stop;
              nextStop = nxt.stop;
              nextEtaMin = nxt.arrMin;
              lngLat = [
                cur.stop.longitude + (nxt.stop.longitude - cur.stop.longitude) * frac,
                cur.stop.latitude + (nxt.stop.latitude - cur.stop.latitude) * frac,
              ];
              break;
            }
          }

          const progressPct = Math.max(
            0,
            Math.min(100, Math.round(((effT - startMin) / (endMin - startMin)) * 100))
          );

          running.push({
            tripKey,
            contractId: route.contract_id,
            routeId: route.route_id,
            routeCode: route.route_code,
            routeName: route.route_name,
            employerName: route.employer_name,
            vendorName: route.vendor_name,
            scheduleNo: sc.schedule_no,
            scheduleName: sc.schedule_name,
            direction: dir,
            originName,
            destName,
            prevStopName: prevStop.office_name,
            nextStopName: nextStop.office_name,
            startMin,
            endMin,
            nextEtaMin,
            progressPct,
            status: "RUNNING",
            lngLat,
            vehicleType,
          });
          continue;
        }

        // Check upcoming within next 90 mins (with wrap)
        const startMod = startMin % 1440;
        let diffToStart = startMod - refMin;
        if (diffToStart < 0) diffToStart += 1440;
        if (diffToStart > 0 && diffToStart <= 90) {
          upcoming.push({
            tripKey,
            contractId: route.contract_id,
            routeId: route.route_id,
            routeCode: route.route_code,
            routeName: route.route_name,
            employerName: route.employer_name,
            vendorName: route.vendor_name,
            scheduleNo: sc.schedule_no,
            scheduleName: sc.schedule_name,
            direction: dir,
            originName,
            destName,
            prevStopName: originName,
            nextStopName: timed[1].stop.office_name,
            startMin,
            endMin,
            nextEtaMin: startMin,
            progressPct: 0,
            status: "UPCOMING",
            minutesUntilDeparture: Math.ceil(diffToStart),
            lngLat: [timed[0].stop.longitude, timed[0].stop.latitude],
            vehicleType,
          });
        }

        // Check recently arrived within last 45 mins
        const endMod = endMin % 1440;
        let diffSinceEnd = refMin - endMod;
        if (diffSinceEnd < 0) diffSinceEnd += 1440;
        if (diffSinceEnd > 0 && diffSinceEnd <= 45) {
          recent.push({
            tripKey,
            contractId: route.contract_id,
            routeId: route.route_id,
            routeCode: route.route_code,
            routeName: route.route_name,
            employerName: route.employer_name,
            vendorName: route.vendor_name,
            scheduleNo: sc.schedule_no,
            scheduleName: sc.schedule_name,
            direction: dir,
            originName,
            destName,
            prevStopName: timed[timed.length - 2].stop.office_name,
            nextStopName: destName,
            startMin,
            endMin,
            nextEtaMin: endMin,
            progressPct: 100,
            status: "RECENT",
            minutesSinceArrival: Math.floor(diffSinceEnd),
            lngLat: [
              timed[timed.length - 1].stop.longitude,
              timed[timed.length - 1].stop.latitude,
            ],
            vehicleType,
          });
        }
      }
    }
  }

  running.sort((a, b) => b.progressPct - a.progressPct || a.routeCode.localeCompare(b.routeCode, undefined, { numeric: true }));
  upcoming.sort((a, b) => (a.minutesUntilDeparture ?? 999) - (b.minutesUntilDeparture ?? 999));
  recent.sort((a, b) => (a.minutesSinceArrival ?? 999) - (b.minutesSinceArrival ?? 999));

  return {
    refMinutes: refMin,
    running,
    upcoming: upcoming.slice(0, 14),
    recent: recent.slice(0, 10),
  };
}

export function formatStopTimePair(
  arr: string | null | undefined,
  dep: string | null | undefined
): string {
  const a = arr ? formatTimeShort(arr) : null;
  const d = dep ? formatTimeShort(dep) : null;
  if (a && d && a !== d) return `${a}–${d}`;
  return d ?? a ?? "—";
}

