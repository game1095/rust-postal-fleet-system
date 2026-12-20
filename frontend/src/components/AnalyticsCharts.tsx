import { memo, useMemo, useState } from "react";
import type {
  AnalyticsOverview,
  RouteAnalyticsItem,
  VendorAnalyticsItem,
} from "../types";
import { formatMoney, formatNumber } from "../utils/contractCalc";
import { normalizeVehicleType } from "../utils/vehicleSpecs";
import { FormulaTip } from "./FormulaTip";

interface AnalyticsChartsProps {
  routes: RouteAnalyticsItem[];
  vendors: VendorAnalyticsItem[];
  overview: AnalyticsOverview | undefined;
  dieselPrice: number;
  loading: boolean;
}

type CostRankMode = "highest" | "lowest";
type FuelRankMode = "budget" | "fuel_share";
type VehicleMetricMode = "cost_per_km" | "cost_per_m3" | "fleet_share";
type ParetoMetricMode = "monthly_fee" | "route_count";
type DistanceMetricMode = "monthly_fee" | "count";

const VEHICLE_CLASS_ORDER = [
  "6 ล้อ 6 ตัน",
  "6 ล้อ 4 ตัน",
  "6 ล้อ 2 ตัน",
  "4 ล้อ 2 ตัน",
  "4 ล้อ 1 ตัน",
];

function formatCompactBaht(val: number): string {
  if (val >= 1_000_000) return `฿${(val / 1_000_000).toFixed(2)} ล.`;
  if (val >= 1_000) return `฿${Math.round(val / 1_000)} พัน`;
  return `฿${Math.round(val)}`;
}

function niceMax(val: number): number {
  if (!Number.isFinite(val) || val <= 0) return 10;
  const exp = Math.pow(10, Math.floor(Math.log10(val)));
  const norm = val / exp;
  if (norm <= 1.2) return 1.2 * exp;
  if (norm <= 1.5) return 1.5 * exp;
  if (norm <= 2) return 2 * exp;
  if (norm <= 2.5) return 2.5 * exp;
  if (norm <= 3) return 3 * exp;
  if (norm <= 4) return 4 * exp;
  if (norm <= 5) return 5 * exp;
  if (norm <= 6) return 6 * exp;
  if (norm <= 8) return 8 * exp;
  return 10 * exp;
}

const cardStyle: React.CSSProperties = {
  background: "#FFFFFF",
  border: "1px solid #D6D3CE",
  borderRadius: 2,
  overflow: "hidden",
  display: "flex",
  flexDirection: "column",
};

const cardHeaderStyle: React.CSSProperties = {
  padding: "11px 16px",
  background: "#FAF9F6",
  borderBottom: "1px solid #D6D3CE",
  display: "flex",
  justifyContent: "space-between",
  alignItems: "flex-start",
  gap: 10,
  flexWrap: "wrap",
};

const takeawayStyle: React.CSSProperties = {
  padding: "8px 16px",
  background: "#F7F6F2",
  borderBottom: "1px solid #E7E5E0",
  fontSize: 12,
  color: "#18181B",
  lineHeight: 1.45,
};

function shortVendorLabel(raw: string): string {
  const cleaned = raw
    .replace(/^บริษัท\s*/g, "")
    .replace(/^ห้างหุ้นส่วนจำกัด\s*/g, "")
    .replace(/^หจก\.?\s*/g, "")
    .replace(/\s*จำกัด(\s*\(มหาชน\))?$/g, "")
    .trim();
  const base = cleaned || raw.trim();
  if (base.length <= 10) return base;
  return `${base.slice(0, 9)}…`;
}

export const AnalyticsCharts = memo(function AnalyticsCharts({
  routes,
  vendors,
  overview,
  dieselPrice,
  loading,
}: AnalyticsChartsProps) {
  const [costRankMode, setCostRankMode] = useState<CostRankMode>("lowest");
  const [fuelRankMode, setFuelRankMode] = useState<FuelRankMode>("budget");
  const [vehicleMetric, setVehicleMetric] = useState<VehicleMetricMode>("cost_per_km");
  const [paretoMetric, setParetoMetric] = useState<ParetoMetricMode>("monthly_fee");
  const [hoveredParetoIdx, setHoveredParetoIdx] = useState<number | null>(null);
  const [hoveredSensitivityIdx, setHoveredSensitivityIdx] = useState<number | null>(null);
  const [distanceMetric, setDistanceMetric] = useState<DistanceMetricMode>("monthly_fee");
  const [hoveredDistanceKey, setHoveredDistanceKey] = useState<string | null>(null);

  const avgCostKm = overview?.avg_cost_per_km ?? null;
  const outlierThreshold = avgCostKm != null ? avgCostKm * 1.25 : null;

  // ===========================================================================
  // 01. Ranked Cost per km (Top 8 Highest vs Top 8 Most Economical)
  // ===========================================================================
  const costRanked = useMemo(() => {
    const valid = routes.filter(
      (r) =>
        r.contract_id &&
        r.cost_per_km != null &&
        r.monthly_distance_km != null &&
        r.monthly_distance_km > 0
    );
    const highCount =
      outlierThreshold != null
        ? valid.filter((r) => (r.cost_per_km ?? 0) > outlierThreshold).length
        : 0;
    const sorted = [...valid].sort((a, b) =>
      costRankMode === "highest"
        ? (b.cost_per_km ?? 0) - (a.cost_per_km ?? 0)
        : (a.cost_per_km ?? 0) - (b.cost_per_km ?? 0)
    );
    const top = sorted.slice(0, 8);
    const maxVal = Math.max(
      avgCostKm ?? 1,
      ...top.map((r) => r.cost_per_km ?? 0)
    );
    return { validCount: valid.length, highCount, top, maxVal };
  }, [routes, costRankMode, avgCostKm, outlierThreshold]);

  // ===========================================================================
  // 02. Fuel (Diesel B20) vs Non-Fuel Operating Cost Structure
  // ===========================================================================
  const fuelStructure = useMemo(() => {
    const activeWithFee = routes
      .filter((r) => r.contract_id && r.monthly_fee != null && r.monthly_fee > 0)
      .map((r) => {
        const fee = r.monthly_fee!;
        const liters = r.est_monthly_fuel_liters ?? 0;
        const fuelCost = dieselPrice > 0 ? liters * dieselPrice : 0;
        const cappedFuel = Math.min(fee, fuelCost);
        const nonFuel = Math.max(0, fee - cappedFuel);
        const fuelPct = fee > 0 ? (fuelCost / fee) * 100 : 0;
        return { route: r, fee, liters, fuelCost, cappedFuel, nonFuel, fuelPct };
      });

    const totalFee = activeWithFee.reduce((sum, x) => sum + x.fee, 0);
    const totalFuelCost = activeWithFee.reduce((sum, x) => sum + x.fuelCost, 0);
    const totalLiters = activeWithFee.reduce((sum, x) => sum + x.liters, 0);
    const totalNonFuel = Math.max(0, totalFee - totalFuelCost);
    const overallFuelPct = totalFee > 0 ? (totalFuelCost / totalFee) * 100 : 0;

    const sorted = [...activeWithFee].sort((a, b) =>
      fuelRankMode === "budget" ? b.fee - a.fee : b.fuelPct - a.fuelPct
    );
    const top = sorted.slice(0, 7);
    const maxFee = Math.max(1, ...top.map((x) => x.fee));

    return {
      totalFee,
      totalFuelCost,
      totalLiters,
      totalNonFuel,
      overallFuelPct,
      top,
      maxFee,
    };
  }, [routes, dieselPrice, fuelRankMode]);

  // ===========================================================================
  // 03. Vehicle Class Comparison (Plain-Thai Executive Benchmark)
  // ===========================================================================
  const vehicleClassStats = useMemo(() => {
    interface Acc {
      label: string;
      routeCount: number;
      vehicleCount: number;
      totalFee: number;
      totalMonthlyKm: number;
      totalVolumeM3: number;
      feeWithVol: number;
      totalFuelLiters: number;
      kmWithFuel: number;
    }
    const map = new Map<string, Acc>();

    for (const r of routes) {
      if (!r.contract_id) continue;
      const types = (r.vehicle_types ?? [])
        .map((t) => normalizeVehicleType(t))
        .filter(Boolean);
      const uniqueTypes = Array.from(new Set(types));
      const key =
        uniqueTypes.length === 1
          ? uniqueTypes[0]
          : uniqueTypes.length > 1
            ? "หลายขนาดในสัญญาเดียว"
            : "ยังไม่ระบุขนาดรถ";

      const acc = map.get(key) ?? {
        label: key,
        routeCount: 0,
        vehicleCount: 0,
        totalFee: 0,
        totalMonthlyKm: 0,
        totalVolumeM3: 0,
        feeWithVol: 0,
        totalFuelLiters: 0,
        kmWithFuel: 0,
      };

      const fee = r.monthly_fee ?? 0;
      const mKm = r.monthly_distance_km ?? 0;
      const vol = r.total_cargo_volume_m3 ?? 0;
      const liters = r.est_monthly_fuel_liters ?? 0;

      acc.routeCount += 1;
      acc.vehicleCount += r.vehicle_count ?? 0;
      acc.totalFee += fee;
      acc.totalMonthlyKm += mKm;
      if (vol > 0) {
        acc.totalVolumeM3 += vol;
        acc.feeWithVol += fee;
      }
      if (liters > 0 && mKm > 0) {
        acc.totalFuelLiters += liters;
        acc.kmWithFuel += mKm;
      }
      map.set(key, acc);
    }

    const items = Array.from(map.values()).map((acc) => ({
      ...acc,
      avgCostPerKm:
        acc.totalMonthlyKm > 0 ? acc.totalFee / acc.totalMonthlyKm : 0,
      avgCostPerM3:
        acc.totalVolumeM3 > 0 ? acc.feeWithVol / acc.totalVolumeM3 : 0,
      avgFuelKmPerL:
        acc.totalFuelLiters > 0 ? acc.kmWithFuel / acc.totalFuelLiters : 0,
    }));

    items.sort((a, b) => {
      const ia = VEHICLE_CLASS_ORDER.indexOf(a.label);
      const ib = VEHICLE_CLASS_ORDER.indexOf(b.label);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return b.routeCount - a.routeCount;
    });

    const bestM3 = [...items]
      .filter((x) => x.avgCostPerM3 > 0)
      .sort((a, b) => a.avgCostPerM3 - b.avgCostPerM3)[0];
    const mostUsed = [...items].sort((a, b) => b.routeCount - a.routeCount)[0];
    const totalRoutes = Math.max(
      1,
      items.reduce((s, x) => s + x.routeCount, 0)
    );

    return { items, bestM3, mostUsed, totalRoutes };
  }, [routes]);

  const maxVehicleMetric = useMemo(() => {
    const vals = vehicleClassStats.items.map((item) => {
      if (vehicleMetric === "cost_per_km") return item.avgCostPerKm;
      if (vehicleMetric === "cost_per_m3") return item.avgCostPerM3;
      return item.routeCount;
    });
    return Math.max(0.01, ...vals);
  }, [vehicleClassStats.items, vehicleMetric]);

  // ===========================================================================
  // 04. Vendor Concentration & Dependency (Pareto 80/20)
  // ===========================================================================
  const vendorPareto = useMemo(() => {
    const sorted = [...vendors].sort((a, b) =>
      paretoMetric === "monthly_fee"
        ? b.monthly_fee - a.monthly_fee
        : b.route_count - a.route_count
    );
    const totalFee = sorted.reduce((s, v) => s + v.monthly_fee, 0);
    const totalRoutes = sorted.reduce((s, v) => s + v.route_count, 0);
    const totalVal = paretoMetric === "monthly_fee" ? totalFee : totalRoutes;

    const topN = sorted.slice(0, 6);
    const rest = sorted.slice(6);

    const rawBars = topN.map((v, idx) => ({
      key: v.vendor_name,
      fullName: v.vendor_name,
      shortName: shortVendorLabel(v.vendor_name),
      monthlyFee: v.monthly_fee,
      totalContractFee: v.total_contract_fee,
      routeCount: v.route_count,
      vehicleCount: v.vehicle_count,
      isOther: false,
      rank: idx + 1,
    }));

    if (rest.length > 0) {
      rawBars.push({
        key: "__OTHER__",
        fullName: `ผู้รับจ้างรายอื่น ๆ (${rest.length} ราย)`,
        shortName: `อื่น ๆ (${rest.length})`,
        monthlyFee: rest.reduce((s, v) => s + v.monthly_fee, 0),
        totalContractFee: rest.reduce((s, v) => s + v.total_contract_fee, 0),
        routeCount: rest.reduce((s, v) => s + v.route_count, 0),
        vehicleCount: rest.reduce((s, v) => s + v.vehicle_count, 0),
        isOther: true,
        rank: 7,
      });
    }

    let running = 0;
    const bars = rawBars.map((b) => {
      const val = paretoMetric === "monthly_fee" ? b.monthlyFee : b.routeCount;
      const sharePct = totalVal > 0 ? (val / totalVal) * 100 : 0;
      running += val;
      const cumPct = totalVal > 0 ? Math.min(100, (running / totalVal) * 100) : 0;
      return {
        ...b,
        val,
        sharePct,
        cumPct,
      };
    });

    const top3Slice = sorted.slice(0, Math.min(3, sorted.length));
    const top3Fee = top3Slice.reduce((s, v) => s + v.monthly_fee, 0);
    const top3Routes = top3Slice.reduce((s, v) => s + v.route_count, 0);
    const top3FeePct = totalFee > 0 ? (top3Fee / totalFee) * 100 : 0;
    const top3RoutePct = totalRoutes > 0 ? (top3Routes / totalRoutes) * 100 : 0;

    const maxBarVal = niceMax(Math.max(1, ...bars.map((b) => b.val)));
    return {
      bars,
      vendorCount: sorted.length,
      totalFee,
      totalRoutes,
      top3Count: top3Slice.length,
      top3Fee,
      top3Routes,
      top3FeePct,
      top3RoutePct,
      maxBarVal,
    };
  }, [vendors, paretoMetric]);

  const hoveredPareto =
    hoveredParetoIdx != null ? vendorPareto.bars[hoveredParetoIdx] ?? null : null;

  // ===========================================================================
  // 05. Diesel B20 Price Sensitivity Forecast (±1, ±2, +3, +5 THB/L)
  // ===========================================================================
  const fuelSensitivity = useMemo(() => {
    const totalLiters = fuelStructure.totalLiters;
    const totalFee = fuelStructure.totalFee;
    const deltas = [-2, -1, 0, 1, 2, 3, 5];
    const scenarios = deltas.map((delta) => {
      const price = Math.max(0, dieselPrice + delta);
      const monthlyFuel = totalLiters * price;
      const diffMonthly = totalLiters * delta;
      const diffYearly = diffMonthly * 12;
      const sharePct = totalFee > 0 ? (monthlyFuel / totalFee) * 100 : 0;
      const color =
        delta < 0
          ? "#065F46"
          : delta === 0
            ? "#18181B"
            : delta <= 2
              ? "#D97706"
              : "#C8102E";
      return {
        delta,
        label: delta === 0 ? "ปัจจุบัน" : delta > 0 ? `+${delta} บ.` : `${delta} บ.`,
        price,
        monthlyFuel,
        diffMonthly,
        diffYearly,
        sharePct,
        color,
      };
    });
    const maxFuel = niceMax(Math.max(1, ...scenarios.map((s) => s.monthlyFuel)));
    const impactPer1BahtMonth = totalLiters;
    const impactPer1BahtYear = totalLiters * 12;
    return {
      totalLiters,
      totalFee,
      scenarios,
      maxFuel,
      impactPer1BahtMonth,
      impactPer1BahtYear,
    };
  }, [fuelStructure.totalLiters, fuelStructure.totalFee, dieselPrice]);

  const hoveredSensitivity =
    hoveredSensitivityIdx != null
      ? fuelSensitivity.scenarios[hoveredSensitivityIdx] ?? null
      : null;

  // ===========================================================================
  // 06. Route Distance Band Profile & Swiss Donut Breakdown
  // ===========================================================================
  const distanceProfile = useMemo(() => {
    const bands = [
      {
        key: "SHORT",
        label: "ระยะสั้น (≤ 150 กม./วัน)",
        shortLabel: "≤ 150 กม./วัน",
        color: "#A1A1AA",
        count: 0,
        monthlyFee: 0,
        monthlyKm: 0,
      },
      {
        key: "MEDIUM",
        label: "ระยะกลาง (151–350 กม./วัน)",
        shortLabel: "151–350 กม.",
        color: "#52525B",
        count: 0,
        monthlyFee: 0,
        monthlyKm: 0,
      },
      {
        key: "LONG",
        label: "ระยะไกล (351–600 กม./วัน)",
        shortLabel: "351–600 กม.",
        color: "#18181B",
        count: 0,
        monthlyFee: 0,
        monthlyKm: 0,
      },
      {
        key: "ULTRA",
        label: "สาย HUB ไกลมาก (> 600 กม./วัน)",
        shortLabel: "> 600 กม./วัน",
        color: "#C8102E",
        count: 0,
        monthlyFee: 0,
        monthlyKm: 0,
      },
    ];

    for (const r of routes) {
      if (!r.contract_id) continue;
      const dKm = r.daily_distance_km ?? 0;
      const idx = dKm <= 150 ? 0 : dKm <= 350 ? 1 : dKm <= 600 ? 2 : 3;
      bands[idx].count += 1;
      bands[idx].monthlyFee += r.monthly_fee ?? 0;
      bands[idx].monthlyKm += r.monthly_distance_km ?? 0;
    }

    const totalCount = bands.reduce((s, b) => s + b.count, 0);
    const totalFee = bands.reduce((s, b) => s + b.monthlyFee, 0);
    const enriched = bands.map((b) => ({
      ...b,
      avgCostPerKm: b.monthlyKm > 0 ? b.monthlyFee / b.monthlyKm : 0,
      feePct: totalFee > 0 ? (b.monthlyFee / totalFee) * 100 : 0,
      countPct: totalCount > 0 ? (b.count / totalCount) * 100 : 0,
    }));

    const topFeeBand = [...enriched].sort((a, b) => b.monthlyFee - a.monthlyFee)[0];
    return { bands: enriched, totalCount, totalFee, topFeeBand };
  }, [routes]);

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(480px, 1fr))",
        gap: 16,
        marginBottom: 18,
      }}
    >
      {/* =====================================================================
          01. เส้นทางที่ค่าจ้างต่อกิโลเมตรสูงที่สุด / คุ้มค่าที่สุด (เทียบค่าเฉลี่ย)
      ===================================================================== */}
      <section style={cardStyle}>
        <div style={cardHeaderStyle}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
              <span
                className="mono-num"
                style={{
                  fontSize: 10.5,
                  fontWeight: 700,
                  color: "#C8102E",
                  padding: "1px 5px",
                  border: "1px solid #C8102E",
                  borderRadius: 2,
                }}
              >
                01
              </span>
              <span style={{ fontSize: 13.5, fontWeight: 700, color: "#18181B" }}>
                จัดอันดับต้นทุนค่าจ้างต่อกิโลเมตร (เทียบค่าเฉลี่ยภูมิภาค)
              </span>
            </div>
            <div style={{ fontSize: 11.5, color: "#71717A", marginTop: 2 }}>
              ดูเส้นทางที่ต้นทุนสูงผิดปกติเพื่อพิจารณาทบทวนราคากลางก่อนต่อสัญญา
            </div>
          </div>
          <div style={{ display: "flex", gap: 3 }}>
            <button
              type="button"
              className={`bo-seg-btn ${costRankMode === "lowest" ? "is-active" : ""}`}
              style={{ padding: "3px 8px", fontSize: 11 }}
              onClick={() => setCostRankMode("lowest")}
            >
              คุ้มค่าสุด 8 อันดับ
            </button>
            <button
              type="button"
              className={`bo-seg-btn ${costRankMode === "highest" ? "is-active-red" : ""}`}
              style={{ padding: "3px 8px", fontSize: 11 }}
              onClick={() => setCostRankMode("highest")}
            >
              แพงสุด 8 อันดับ
            </button>
          </div>
        </div>

        {/* Executive Takeaway */}
        <div
          style={{
            ...takeawayStyle,
            borderLeft: `3px solid ${costRanked.highCount > 0 ? "#C8102E" : "#065F46"}`,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <span>
            {costRanked.highCount > 0 ? (
              <>
                สรุปสำหรับผู้บริหาร: พบ{" "}
                <strong className="mono-num" style={{ color: "#C8102E" }}>
                  {costRanked.highCount} เส้นทาง
                </strong>{" "}
                ที่มีต้นทุนสูงกว่าค่าเฉลี่ยภูมิภาคเกิน 25%
              </>
            ) : (
              <>
                สรุปสำหรับผู้บริหาร: ทุกเส้นทางอยู่ในเกณฑ์ใกล้เคียงค่าเฉลี่ยภูมิภาค
              </>
            )}
          </span>
          {avgCostKm != null && (
            <FormulaTip
              title="ค่าเฉลี่ยต้นทุนทั้งภูมิภาค (เส้นประอ้างอิง)"
              formula={[
                "ค่าเฉลี่ยภูมิภาค = ค่าจ้างรวม/เดือน ÷ ระยะทางเดินรถรวม/เดือน",
                "เกณฑ์ต้องเฝ้าระวัง (+25%) = ค่าเฉลี่ย × 1.25",
              ]}
              calculation={
                overview
                  ? [
                      `฿${formatMoney(overview.total_monthly_fee)} ÷ ${formatNumber(overview.total_monthly_km)} กม. = ฿${formatMoney(avgCostKm)}/กม.`,
                      `เกณฑ์สูงผิดปกติ = ฿${formatMoney(avgCostKm * 1.25)}/กม.`,
                    ]
                  : undefined
              }
            >
              <span className="mono-num" style={{ fontSize: 11, fontWeight: 700, color: "#52525B" }}>
                ค่าเฉลี่ย ฿{formatMoney(avgCostKm)}/กม.
              </span>
            </FormulaTip>
          )}
        </div>

        <div style={{ padding: "14px 16px", flex: 1, display: "flex", flexDirection: "column", gap: 10 }}>
          {loading ? (
            <div className="bo-skeleton" style={{ height: 240 }} />
          ) : costRanked.top.length === 0 ? (
            <div style={{ padding: 28, textAlign: "center", color: "#71717A", fontSize: 12.5 }}>
              ยังไม่มีข้อมูลระยะทางและค่าจ้างสำหรับเปรียบเทียบ
            </div>
          ) : (
            <>
              {costRanked.top.map((r, idx) => {
                const cpk = r.cost_per_km ?? 0;
                const widthPct = Math.max(4, Math.min(100, (cpk / costRanked.maxVal) * 100));
                const avgLinePct =
                  avgCostKm != null
                    ? Math.max(2, Math.min(98, (avgCostKm / costRanked.maxVal) * 100))
                    : null;
                const isHigh = outlierThreshold != null && cpk > outlierThreshold;
                const diffPct =
                  avgCostKm != null && avgCostKm > 0
                    ? ((cpk - avgCostKm) / avgCostKm) * 100
                    : null;
                const barColor =
                  costRankMode === "lowest"
                    ? "#065F46"
                    : isHigh
                      ? "#C8102E"
                      : "#27272A";

                return (
                  <div key={r.route_id}>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "baseline",
                        gap: 8,
                        fontSize: 12,
                        marginBottom: 3,
                      }}
                    >
                      <span
                        style={{
                          color: "#18181B",
                          fontWeight: 600,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                        title={`[${r.route_code}] ${r.route_name}`}
                      >
                        <span
                          className="mono-num"
                          style={{
                            color: "#71717A",
                            fontSize: 10.5,
                            marginRight: 6,
                          }}
                        >
                          #{idx + 1}
                        </span>
                        <span
                          className="mono-num"
                          style={{ color: "#C8102E", fontWeight: 700, marginRight: 5 }}
                        >
                          {r.route_code}
                        </span>
                        {r.route_name}
                      </span>

                      <FormulaTip
                        title={`ต้นทุนต่อกิโลเมตร [${r.route_code}]`}
                        formula={[
                          "ต้นทุน/กม. = ค่าจ้าง/เดือน ÷ ระยะทาง/เดือน",
                          "เทียบค่าเฉลี่ย = ((ต้นทุนสายนี้ − ค่าเฉลี่ย) ÷ ค่าเฉลี่ย) × 100",
                        ]}
                        calculation={[
                          `฿${formatMoney(r.monthly_fee)} ÷ ${formatNumber(r.monthly_distance_km)} กม. = ฿${formatMoney(cpk)}/กม.`,
                          ...(diffPct != null && avgCostKm != null
                            ? [
                                `เทียบค่าเฉลี่ย (฿${formatMoney(avgCostKm)}/กม.) = ${diffPct >= 0 ? "+" : ""}${diffPct.toFixed(1)}%`,
                              ]
                            : []),
                        ]}
                      >
                        <span
                          className="mono-num"
                          style={{
                            fontWeight: 700,
                            fontSize: 11.5,
                            color: isHigh ? "#C8102E" : "#18181B",
                            flexShrink: 0,
                          }}
                        >
                          ฿{formatMoney(cpk)}/กม.
                          {diffPct != null && (
                            <span
                              style={{
                                fontSize: 10.5,
                                fontWeight: 600,
                                color: diffPct > 25 ? "#C8102E" : diffPct < 0 ? "#065F46" : "#71717A",
                                marginLeft: 5,
                              }}
                            >
                              ({diffPct >= 0 ? "+" : ""}
                              {diffPct.toFixed(0)}%)
                            </span>
                          )}
                        </span>
                      </FormulaTip>
                    </div>

                    <div
                      style={{
                        position: "relative",
                        width: "100%",
                        height: 11,
                        background: "#F4F4F5",
                        border: "1px solid #E4E4E7",
                      }}
                    >
                      <div
                        style={{
                          width: `${widthPct}%`,
                          height: "100%",
                          background: barColor,
                        }}
                      />
                      {avgLinePct != null && (
                        <div
                          style={{
                            position: "absolute",
                            left: `${avgLinePct}%`,
                            top: -2,
                            bottom: -2,
                            width: 0,
                            borderLeft: "1.5px dashed #18181B",
                            pointerEvents: "none",
                          }}
                        />
                      )}
                    </div>
                  </div>
                );
              })}

              <div
                style={{
                  marginTop: 2,
                  paddingTop: 8,
                  borderTop: "1px solid #E7E5E0",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 10,
                  flexWrap: "wrap",
                  fontSize: 11,
                  color: "#71717A",
                }}
              >
                <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                  {costRankMode === "lowest" ? (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                      <span style={{ width: 9, height: 9, background: "#065F46", display: "inline-block" }} />
                      เส้นทางต้นทุนคุ้มค่าที่สุด
                    </span>
                  ) : (
                    <>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                        <span style={{ width: 9, height: 9, background: "#C8102E", display: "inline-block" }} />
                        สูงกว่าค่าเฉลี่ยเกิน 25%
                      </span>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                        <span style={{ width: 9, height: 9, background: "#27272A", display: "inline-block" }} />
                        ปกติ
                      </span>
                    </>
                  )}
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <span style={{ width: 0, height: 10, borderLeft: "1.5px dashed #18181B", display: "inline-block" }} />
                    เส้นค่าเฉลี่ยภูมิภาค
                  </span>
                </div>
                <span className="mono-num">จาก {costRanked.validCount} เส้นทางที่มีระยะทาง</span>
              </div>
            </>
          )}
        </div>
      </section>

      {/* =====================================================================
          02. โครงสร้างค่าจ้าง: ค่าน้ำมันดีเซล B20 vs ส่วนบริหารและค่าแรงคู่ค้า
      ===================================================================== */}
      <section style={cardStyle}>
        <div style={cardHeaderStyle}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
              <span
                className="mono-num"
                style={{
                  fontSize: 10.5,
                  fontWeight: 700,
                  color: "#C8102E",
                  padding: "1px 5px",
                  border: "1px solid #C8102E",
                  borderRadius: 2,
                }}
              >
                02
              </span>
              <span style={{ fontSize: 13.5, fontWeight: 700, color: "#18181B" }}>
                โครงสร้างต้นทุน: ค่าน้ำมันดีเซล B20 เทียบค่าจ้างสัญญา
              </span>
            </div>
            <div style={{ fontSize: 11.5, color: "#71717A", marginTop: 2 }}>
              ประเมินว่าค่าจ้างแต่ละเดือนเป็นค่าน้ำมันกี่เปอร์เซ็นต์ (อิงดีเซล B20 ฿{dieselPrice.toFixed(2)}/ลิตร)
            </div>
          </div>
          <div style={{ display: "flex", gap: 3 }}>
            <button
              type="button"
              className={`bo-seg-btn ${fuelRankMode === "budget" ? "is-active" : ""}`}
              style={{ padding: "3px 8px", fontSize: 11 }}
              onClick={() => setFuelRankMode("budget")}
            >
              งบสูงสุด
            </button>
            <button
              type="button"
              className={`bo-seg-btn ${fuelRankMode === "fuel_share" ? "is-active-red" : ""}`}
              style={{ padding: "3px 8px", fontSize: 11 }}
              onClick={() => setFuelRankMode("fuel_share")}
            >
              สัดส่วนน้ำมันสูงสุด
            </button>
          </div>
        </div>

        {/* Executive Takeaway + Whole-Fleet 100% Ratio Bar */}
        <div
          style={{
            ...takeawayStyle,
            borderLeft: "3px solid #18181B",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "baseline",
              gap: 8,
              flexWrap: "wrap",
              marginBottom: 6,
            }}
          >
            <span>
              ภาพรวมทั้งภูมิภาค: ค่าน้ำมันดีเซล B20 คิดเป็น{" "}
              <FormulaTip
                title="สัดส่วนค่าน้ำมันดีเซล B20 ต่อค่าจ้างรวมทั้งภูมิภาค"
                formula={[
                  "ค่าน้ำมันรวม = ปริมาณน้ำมันรวม/เดือน × ราคาน้ำมันดีเซล B20",
                  "สัดส่วน (%) = (ค่าน้ำมันรวม ÷ ค่าจ้างรวม/เดือน) × 100",
                ]}
                calculation={[
                  `${formatNumber(Math.round(fuelStructure.totalLiters))} ลิตร × ฿${dieselPrice.toFixed(2)} = ฿${formatMoney(fuelStructure.totalFuelCost)}`,
                  `฿${formatMoney(fuelStructure.totalFuelCost)} ÷ ฿${formatMoney(fuelStructure.totalFee)} × 100 = ${fuelStructure.overallFuelPct.toFixed(1)}%`,
                ]}
              >
                <strong className="mono-num" style={{ color: "#C8102E" }}>
                  {fuelStructure.overallFuelPct.toFixed(1)}%
                </strong>
              </FormulaTip>{" "}
              ของงบค่าจ้างทั้งหมด
            </span>
            <span className="mono-num" style={{ fontSize: 11, color: "#52525B" }}>
              น้ำมัน ฿{formatMoney(fuelStructure.totalFuelCost)} · บริหาร/ค่าแรง ฿{formatMoney(fuelStructure.totalNonFuel)}
            </span>
          </div>
          <div
            style={{
              width: "100%",
              height: 12,
              background: "#27272A",
              border: "1px solid #18181B",
              display: "flex",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                width: `${Math.min(100, fuelStructure.overallFuelPct)}%`,
                height: "100%",
                background: "#C8102E",
              }}
            />
          </div>
        </div>

        <div style={{ padding: "14px 16px", flex: 1, display: "flex", flexDirection: "column", gap: 9 }}>
          {loading ? (
            <div className="bo-skeleton" style={{ height: 210 }} />
          ) : fuelStructure.top.length === 0 ? (
            <div style={{ padding: 28, textAlign: "center", color: "#71717A", fontSize: 12.5 }}>
              ยังไม่มีข้อมูลสัญญาสำหรับคำนวณโครงสร้างต้นทุน
            </div>
          ) : (
            <>
              {fuelStructure.top.map((item) => {
                const outerWidth =
                  fuelRankMode === "budget"
                    ? Math.max(8, (item.fee / fuelStructure.maxFee) * 100)
                    : 100;
                const fuelWidth = item.fee > 0 ? Math.min(100, (item.cappedFuel / item.fee) * 100) : 0;

                return (
                  <div key={item.route.route_id}>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "baseline",
                        gap: 8,
                        fontSize: 12,
                        marginBottom: 3,
                      }}
                    >
                      <span
                        style={{
                          color: "#18181B",
                          fontWeight: 600,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                        title={`[${item.route.route_code}] ${item.route.route_name}`}
                      >
                        <span
                          className="mono-num"
                          style={{ color: "#C8102E", fontWeight: 700, marginRight: 5 }}
                        >
                          {item.route.route_code}
                        </span>
                        {item.route.route_name}
                      </span>

                      <FormulaTip
                        title={`โครงสร้างต้นทุน [${item.route.route_code}]`}
                        formula={[
                          "ค่าน้ำมัน B20 = (ระยะทาง/เดือน ÷ อัตราสิ้นเปลือง) × ราคา B20",
                          "สัดส่วนน้ำมัน = (ค่าน้ำมัน B20 ÷ ค่าจ้าง/เดือน) × 100",
                          "ส่วนบริหาร/ค่าแรง = ค่าจ้าง/เดือน − ค่าน้ำมัน B20",
                        ]}
                        calculation={[
                          `น้ำมัน = ${formatNumber(item.liters)} ลิตร × ฿${dieselPrice.toFixed(2)} = ฿${formatMoney(item.fuelCost)} (${item.fuelPct.toFixed(1)}%)`,
                          `ส่วนบริหาร/ค่าแรง = ฿${formatMoney(item.fee)} − ฿${formatMoney(item.fuelCost)} = ฿${formatMoney(item.nonFuel)}`,
                        ]}
                      >
                        <span className="mono-num" style={{ fontSize: 11.5, color: "#18181B", flexShrink: 0 }}>
                          <strong>฿{formatMoney(item.fee)}</strong>
                          <span
                            style={{
                              marginLeft: 6,
                              fontSize: 10.5,
                              fontWeight: 700,
                              color: item.fuelPct > 45 ? "#C8102E" : "#52525B",
                            }}
                          >
                            น้ำมัน {item.fuelPct.toFixed(1)}%
                          </span>
                        </span>
                      </FormulaTip>
                    </div>

                    <div
                      style={{
                        width: "100%",
                        height: 11,
                        background: "#F4F4F5",
                        border: "1px solid #E4E4E7",
                      }}
                    >
                      <div
                        style={{
                          width: `${outerWidth}%`,
                          height: "100%",
                          display: "flex",
                        }}
                      >
                        <div
                          style={{
                            width: `${fuelWidth}%`,
                            height: "100%",
                            background: "#C8102E",
                          }}
                        />
                        <div
                          style={{
                            flex: 1,
                            height: "100%",
                            background: "#27272A",
                          }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}

              <div
                style={{
                  marginTop: 2,
                  paddingTop: 8,
                  borderTop: "1px solid #E7E5E0",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 10,
                  flexWrap: "wrap",
                  fontSize: 11,
                  color: "#71717A",
                }}
              >
                <div style={{ display: "flex", gap: 12 }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <span style={{ width: 9, height: 9, background: "#C8102E", display: "inline-block" }} />
                    ค่าน้ำมันดีเซล B20
                  </span>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <span style={{ width: 9, height: 9, background: "#27272A", display: "inline-block" }} />
                    ค่าบริหาร / ค่าแรง / ค่าเสื่อมรถ
                  </span>
                </div>
                <span>* ค่าสัดส่วนน้ำมัน &gt; 45% จะเน้นสีแดง</span>
              </div>
            </>
          )}
        </div>
      </section>

      {/* =====================================================================
          03. เปรียบเทียบความคุ้มค่าแยกตามขนาดรถยนต์
      ===================================================================== */}
      <section style={cardStyle}>
        <div style={cardHeaderStyle}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
              <span
                className="mono-num"
                style={{
                  fontSize: 10.5,
                  fontWeight: 700,
                  color: "#C8102E",
                  padding: "1px 5px",
                  border: "1px solid #C8102E",
                  borderRadius: 2,
                }}
              >
                03
              </span>
              <span style={{ fontSize: 13.5, fontWeight: 700, color: "#18181B" }}>
                เปรียบเทียบต้นทุนและขนาดกองรถตามประเภทรถยนต์
              </span>
            </div>
            <div style={{ fontSize: 11.5, color: "#71717A", marginTop: 2 }}>
              เทียบความคุ้มค่าระหว่างรถแต่ละขนาดทั้งต่อระยะทางและต่อปริมาตรบรรทุก
            </div>
          </div>
          <div style={{ display: "flex", gap: 3, flexWrap: "wrap" }}>
            {(
              [
                { id: "cost_per_km", label: "บาท / กม." },
                { id: "cost_per_m3", label: "บาท / ลบ.ม." },
                { id: "fleet_share", label: "จำนวนเส้นทาง" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={`bo-seg-btn ${vehicleMetric === tab.id ? "is-active" : ""}`}
                style={{ padding: "3px 8px", fontSize: 11 }}
                onClick={() => setVehicleMetric(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Executive Takeaway */}
        <div style={{ ...takeawayStyle, borderLeft: "3px solid #065F46" }}>
          {vehicleClassStats.bestM3 ? (
            <>
              สรุปสำหรับผู้บริหาร: รถขนาด{" "}
              <strong>{vehicleClassStats.bestM3.label}</strong>{" "}
              คุ้มค่าต่อปริมาตรบรรทุกที่สุด (เฉลี่ย{" "}
              <strong className="mono-num" style={{ color: "#065F46" }}>
                ฿{formatMoney(vehicleClassStats.bestM3.avgCostPerM3)}/ลบ.ม./เดือน
              </strong>
              )
              {vehicleClassStats.mostUsed ? (
                <>
                  {" "}
                  · ขนาดที่ใช้มากที่สุดคือ{" "}
                  <strong>{vehicleClassStats.mostUsed.label}</strong> (
                  <span className="mono-num">{vehicleClassStats.mostUsed.routeCount}</span> สาย)
                </>
              ) : null}
            </>
          ) : (
            "แสดงข้อมูลเปรียบเทียบต้นทุนเฉลี่ยของรถยนต์แต่ละขนาดในสัญญาที่ใช้งานอยู่"
          )}
        </div>

        <div style={{ padding: "14px 16px", flex: 1, display: "flex", flexDirection: "column", gap: 12 }}>
          {loading ? (
            <div className="bo-skeleton" style={{ height: 210 }} />
          ) : vehicleClassStats.items.length === 0 ? (
            <div style={{ padding: 28, textAlign: "center", color: "#71717A", fontSize: 12.5 }}>
              ยังไม่มีข้อมูลขนาดรถในสัญญาที่ใช้งานอยู่
            </div>
          ) : (
            vehicleClassStats.items.map((item) => {
              const rawVal =
                vehicleMetric === "cost_per_km"
                  ? item.avgCostPerKm
                  : vehicleMetric === "cost_per_m3"
                    ? item.avgCostPerM3
                    : item.routeCount;
              const widthPct = Math.max(4, Math.round((rawVal / maxVehicleMetric) * 100));
              const sharePct = Math.round(
                (item.routeCount / vehicleClassStats.totalRoutes) * 100
              );

              const formattedVal =
                vehicleMetric === "cost_per_km"
                  ? `฿${formatMoney(rawVal)}/กม.`
                  : vehicleMetric === "cost_per_m3"
                    ? `฿${formatMoney(rawVal)}/ลบ.ม./ด.`
                    : `${item.routeCount} สาย (${sharePct}%)`;

              const tipFormula =
                vehicleMetric === "cost_per_km"
                  ? "ค่าจ้างรวม/เดือน ของรถขนาดนี้ ÷ ระยะทางรวม/เดือน"
                  : vehicleMetric === "cost_per_m3"
                    ? "ค่าจ้างรวม/เดือน ของรถขนาดนี้ ÷ ปริมาตรบรรทุกรวม (ลบ.ม.)"
                    : "(จำนวนเส้นทางของรถขนาดนี้ ÷ จำนวนเส้นทางทั้งหมด) × 100";

              const tipCalc =
                vehicleMetric === "cost_per_km"
                  ? `฿${formatMoney(item.totalFee)} ÷ ${formatNumber(Math.round(item.totalMonthlyKm))} กม. = ฿${formatMoney(rawVal)}/กม.`
                  : vehicleMetric === "cost_per_m3"
                    ? `฿${formatMoney(item.feeWithVol)} ÷ ${formatNumber(Math.round(item.totalVolumeM3 * 100) / 100)} ลบ.ม. = ฿${formatMoney(rawVal)}/ลบ.ม./ด.`
                    : `${item.routeCount} ÷ ${vehicleClassStats.totalRoutes} × 100 = ${sharePct}% (${item.vehicleCount} คัน)`;

              const isBestM3 =
                vehicleMetric === "cost_per_m3" &&
                vehicleClassStats.bestM3?.label === item.label;

              return (
                <div key={item.label}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "baseline",
                      gap: 8,
                      fontSize: 12.5,
                      marginBottom: 4,
                    }}
                  >
                    <div>
                      <span style={{ fontWeight: 700, color: "#18181B" }}>
                        {item.label}
                      </span>
                      <span
                        className="mono-num"
                        style={{ fontSize: 11, color: "#71717A", marginLeft: 8 }}
                      >
                        {item.routeCount} สาย · {item.vehicleCount} คัน · จุรวม{" "}
                        {formatNumber(Math.round(item.totalVolumeM3 * 100) / 100)} ลบ.ม.
                        {item.avgFuelKmPerL > 0
                          ? ` · ${item.avgFuelKmPerL.toFixed(1)} กม./ลิตร`
                          : ""}
                      </span>
                    </div>

                    <FormulaTip
                      title={`สรุปความคุ้มค่า: ${item.label}`}
                      formula={tipFormula}
                      calculation={tipCalc}
                      note="ปริมาตรบรรทุกอ้างอิงเกณฑ์ขั้นต่ำตามระเบียบ และอัตราสิ้นเปลืองเส้นทางปกติ"
                    >
                      <span
                        className="mono-num"
                        style={{
                          fontWeight: 700,
                          fontSize: 12,
                          color: isBestM3 ? "#065F46" : "#18181B",
                          flexShrink: 0,
                        }}
                      >
                        {formattedVal}
                      </span>
                    </FormulaTip>
                  </div>

                  <div
                    style={{
                      width: "100%",
                      height: 12,
                      background: "#F4F4F5",
                      border: "1px solid #E4E4E7",
                    }}
                  >
                    <div
                      style={{
                        width: `${widthPct}%`,
                        height: "100%",
                        background:
                          isBestM3
                            ? "#065F46"
                            : vehicleMetric === "cost_per_km"
                              ? "#C8102E"
                              : "#18181B",
                      }}
                    />
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* =====================================================================
          04. วิเคราะห์ความเสี่ยงการพึ่งพาคู่ค้ารายใหญ่ (Pareto 80/20)
      ===================================================================== */}
      <section style={cardStyle}>
        <div style={cardHeaderStyle}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
              <span
                className="mono-num"
                style={{
                  fontSize: 10.5,
                  fontWeight: 700,
                  color: "#C8102E",
                  padding: "1px 5px",
                  border: "1px solid #C8102E",
                  borderRadius: 2,
                }}
              >
                04
              </span>
              <span style={{ fontSize: 13.5, fontWeight: 700, color: "#18181B" }}>
                วิเคราะห์ความเสี่ยงการพึ่งพาคู่ค้ารายใหญ่ (Pareto 80/20)
              </span>
            </div>
            <div style={{ fontSize: 11.5, color: "#71717A", marginTop: 2 }}>
              แท่งแสดงส่วนแบ่งรายบริษัท · เส้นสีแดงแสดงสัดส่วนสะสม (%) เพื่อเช็กการกระจุกตัว
            </div>
          </div>
          <div style={{ display: "flex", gap: 3 }}>
            <button
              type="button"
              className={`bo-seg-btn ${paretoMetric === "monthly_fee" ? "is-active" : ""}`}
              style={{ padding: "3px 8px", fontSize: 11 }}
              onClick={() => setParetoMetric("monthly_fee")}
            >
              งบ/เดือน (บาท)
            </button>
            <button
              type="button"
              className={`bo-seg-btn ${paretoMetric === "route_count" ? "is-active" : ""}`}
              style={{ padding: "3px 8px", fontSize: 11 }}
              onClick={() => setParetoMetric("route_count")}
            >
              จำนวนสาย
            </button>
          </div>
        </div>

        {/* Executive Takeaway */}
        <div
          style={{
            ...takeawayStyle,
            borderLeft: `3px solid ${
              vendorPareto.top3FeePct >= 70
                ? "#C8102E"
                : vendorPareto.top3FeePct >= 50
                  ? "#D97706"
                  : "#065F46"
            }`,
          }}
        >
          {vendorPareto.vendorCount > 0 ? (
            <>
              สรุปสำหรับผู้บริหาร: คู่ค้ารายใหญ่{" "}
              <strong className="mono-num">{vendorPareto.top3Count} อันดับแรก</strong>{" "}
              (จากทั้งหมด {vendorPareto.vendorCount} ราย) ครองงบประมาณ{" "}
              <FormulaTip
                title="สัดส่วนการพึ่งพาผู้รับจ้าง 3 อันดับแรก (Concentration Ratio)"
                formula={[
                  "สัดส่วนงบ Top 3 (%) = (Σงบ/เดือนของคู่ค้า Top 3 ÷ งบรวมทั้งหมด) × 100",
                  "สัดส่วนเส้นทาง Top 3 (%) = (Σเส้นทางของคู่ค้า Top 3 ÷ เส้นทางทั้งหมด) × 100",
                ]}
                calculation={[
                  `งบ Top 3 = ฿${formatMoney(vendorPareto.top3Fee)} ÷ ฿${formatMoney(vendorPareto.totalFee)} × 100 = ${vendorPareto.top3FeePct.toFixed(1)}%`,
                  `เส้นทาง Top 3 = ${vendorPareto.top3Routes} ÷ ${vendorPareto.totalRoutes} สาย (${vendorPareto.top3RoutePct.toFixed(1)}%)`,
                ]}
                note="หาก Top 3 สูงเกิน 70% แสดงว่ามีการกระจุกตัวสูง ควรบริหารแผนสำรองคู่ค้า"
              >
                <strong
                  className="mono-num"
                  style={{
                    color:
                      vendorPareto.top3FeePct >= 70
                        ? "#C8102E"
                        : vendorPareto.top3FeePct >= 50
                          ? "#92400E"
                          : "#065F46",
                  }}
                >
                  {vendorPareto.top3FeePct.toFixed(1)}%
                </strong>
              </FormulaTip>{" "}
              <span className="mono-num" style={{ fontSize: 11, color: "#52525B" }}>
                ({vendorPareto.top3Routes}/{vendorPareto.totalRoutes} สาย · ฿
                {formatMoney(vendorPareto.top3Fee)}/ด.)
              </span>
            </>
          ) : (
            "ยังไม่มีข้อมูลคู่ค้าในสัญญาที่ใช้งานอยู่"
          )}
        </div>

        <div style={{ padding: "14px 16px 12px", flex: 1 }}>
          {loading ? (
            <div className="bo-skeleton" style={{ height: 225 }} />
          ) : vendorPareto.bars.length === 0 ? (
            <div style={{ padding: 28, textAlign: "center", color: "#71717A", fontSize: 12.5 }}>
              ยังไม่มีข้อมูลคู่ค้าสำหรับวิเคราะห์ Pareto
            </div>
          ) : (
            <>
              <svg
                viewBox="0 0 540 220"
                style={{ width: "100%", height: "auto", display: "block" }}
                role="img"
                aria-label="กราฟ Pareto 80/20 วิเคราะห์ความเสี่ยงการพึ่งพาคู่ค้ารายใหญ่"
              >
                {/* Gridlines Left (Value) & Right (Cumulative %) */}
                {[0, 0.25, 0.5, 0.75, 1].map((t, i) => {
                  const val = t * vendorPareto.maxBarVal;
                  const y = 176 - t * 144;
                  return (
                    <g key={`py-${i}`}>
                      <line
                        x1={62}
                        x2={492}
                        y1={y}
                        y2={y}
                        stroke={i === 0 ? "#71717A" : "#E7E5E0"}
                        strokeWidth={1}
                      />
                      <text
                        x={56}
                        y={y + 3.5}
                        textAnchor="end"
                        fill="#71717A"
                        fontSize={9.5}
                        fontFamily="'JetBrains Mono', monospace"
                      >
                        {paretoMetric === "monthly_fee"
                          ? formatCompactBaht(val)
                          : `${Math.round(val)} สาย`}
                      </text>
                      <text
                        x={498}
                        y={y + 3.5}
                        textAnchor="start"
                        fill={i === 4 ? "#C8102E" : "#71717A"}
                        fontSize={9.5}
                        fontFamily="'JetBrains Mono', monospace"
                      >
                        {Math.round(t * 100)}%
                      </text>
                    </g>
                  );
                })}

                {/* 80% Pareto Threshold Line */}
                {(() => {
                  const y80 = 176 - 0.8 * 144;
                  return (
                    <g>
                      <line
                        x1={62}
                        x2={492}
                        y1={y80}
                        y2={y80}
                        stroke="#C8102E"
                        strokeWidth={1}
                        strokeDasharray="4 3"
                        opacity={0.7}
                      />
                      <text
                        x={490}
                        y={y80 - 4}
                        textAnchor="end"
                        fill="#C8102E"
                        fontSize={9}
                        fontWeight={700}
                        fontFamily="'JetBrains Mono', monospace"
                      >
                        เกณฑ์ 80%
                      </text>
                    </g>
                  );
                })()}

                {/* Bars */}
                {vendorPareto.bars.map((b, idx) => {
                  const slotW = (492 - 62) / vendorPareto.bars.length;
                  const barW = Math.min(44, slotW - 18);
                  const cx = 62 + idx * slotW + slotW / 2;
                  const x = cx - barW / 2;
                  const barH = Math.max(
                    b.val > 0 ? 4 : 0,
                    (b.val / vendorPareto.maxBarVal) * 144
                  );
                  const y = 176 - barH;
                  const isHovered = hoveredParetoIdx === idx;
                  const fill = b.isOther
                    ? "#D6D3CE"
                    : b.rank <= 3
                      ? "#18181B"
                      : "#71717A";

                  return (
                    <g
                      key={b.key}
                      style={{ cursor: "pointer" }}
                      onMouseEnter={() => setHoveredParetoIdx(idx)}
                      onMouseLeave={() => setHoveredParetoIdx(null)}
                    >
                      <rect
                        x={x}
                        y={y}
                        width={barW}
                        height={barH}
                        fill={fill}
                        fillOpacity={isHovered ? 1 : 0.88}
                        stroke={isHovered ? "#C8102E" : b.isOther ? "#A1A1AA" : "none"}
                        strokeWidth={isHovered ? 1.5 : 1}
                      />
                      <text
                        x={cx}
                        y={193}
                        textAnchor="middle"
                        fill={isHovered ? "#C8102E" : "#18181B"}
                        fontSize={9.5}
                        fontWeight={isHovered || b.rank <= 3 ? 700 : 500}
                      >
                        {b.shortName}
                      </text>
                      <text
                        x={cx}
                        y={208}
                        textAnchor="middle"
                        fill="#71717A"
                        fontSize={9}
                        fontFamily="'JetBrains Mono', monospace"
                      >
                        {b.sharePct.toFixed(0)}%
                      </text>
                    </g>
                  );
                })}

                {/* Cumulative Pareto Polyline + Nodes */}
                {(() => {
                  const slotW = (492 - 62) / vendorPareto.bars.length;
                  const pts = vendorPareto.bars.map((b, idx) => ({
                    cx: 62 + idx * slotW + slotW / 2,
                    cy: 176 - (b.cumPct / 100) * 144,
                    cumPct: b.cumPct,
                    idx,
                  }));
                  const polyPoints = pts.map((p) => `${p.cx},${p.cy}`).join(" ");
                  return (
                    <g>
                      <polyline
                        fill="none"
                        stroke="#C8102E"
                        strokeWidth={2}
                        points={polyPoints}
                      />
                      {pts.map((p) => {
                        const isHovered = hoveredParetoIdx === p.idx;
                        return (
                          <g
                            key={`pnode-${p.idx}`}
                            style={{ cursor: "pointer" }}
                            onMouseEnter={() => setHoveredParetoIdx(p.idx)}
                            onMouseLeave={() => setHoveredParetoIdx(null)}
                          >
                            <circle
                              cx={p.cx}
                              cy={p.cy}
                              r={isHovered ? 5.2 : 3.8}
                              fill="#C8102E"
                              stroke="#FFFFFF"
                              strokeWidth={1.5}
                            />
                            <text
                              x={p.cx}
                              y={Math.max(16, p.cy - 8)}
                              textAnchor="middle"
                              fill="#C8102E"
                              fontSize={9}
                              fontWeight={700}
                              fontFamily="'JetBrains Mono', monospace"
                            >
                              {Math.round(p.cumPct)}%
                            </text>
                          </g>
                        );
                      })}
                    </g>
                  );
                })()}
              </svg>

              {/* Inspector Strip */}
              <div
                style={{
                  marginTop: 8,
                  padding: "7px 10px",
                  background: "#F7F6F2",
                  border: "1px solid #E4E4E7",
                  borderRadius: 2,
                  fontSize: 11.5,
                  color: "#52525B",
                  minHeight: 34,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                {hoveredPareto ? (
                  <>
                    <span style={{ fontWeight: 700, color: "#18181B" }}>
                      {hoveredPareto.fullName} ({hoveredPareto.routeCount} สาย ·{" "}
                      {hoveredPareto.vehicleCount} คัน)
                    </span>
                    <span className="mono-num" style={{ fontSize: 11, color: "#18181B" }}>
                      <strong>฿{formatMoney(hoveredPareto.monthlyFee)}/ด.</strong> (
                      {hoveredPareto.sharePct.toFixed(1)}%) ·{" "}
                      <strong style={{ color: "#C8102E" }}>
                        สะสม {hoveredPareto.cumPct.toFixed(1)}%
                      </strong>
                    </span>
                  </>
                ) : (
                  <span>
                    ชี้เมาส์ที่แท่งหรือจุดเส้นสีแดงเพื่อดูสัดส่วนงบและสัดส่วนสะสมของคู่ค้าแต่ละราย (Top 3 สีเข้ม)
                  </span>
                )}
              </div>
            </>
          )}
        </div>
      </section>

      {/* =====================================================================
          05. วิเคราะห์ความอ่อนไหวต่อราคาน้ำมันดีเซล B20
      ===================================================================== */}
      <section style={cardStyle}>
        <div style={cardHeaderStyle}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
              <span
                className="mono-num"
                style={{
                  fontSize: 10.5,
                  fontWeight: 700,
                  color: "#C8102E",
                  padding: "1px 5px",
                  border: "1px solid #C8102E",
                  borderRadius: 2,
                }}
              >
                05
              </span>
              <span style={{ fontSize: 13.5, fontWeight: 700, color: "#18181B" }}>
                จำลองผลกระทบเมื่อราคาน้ำมันดีเซล B20 เปลี่ยนแปลง
              </span>
            </div>
            <div style={{ fontSize: 11.5, color: "#71717A", marginTop: 2 }}>
              ประเมินความเสี่ยงต้นทุนเชื้อเพลิงทั้งภูมิภาคหากราคา B20 ปรับขึ้นหรือลง (-2 ถึง +5 บ./ลิตร)
            </div>
          </div>
          <span
            className="mono-num"
            style={{
              fontSize: 11,
              fontWeight: 700,
              color: "#18181B",
              padding: "2px 7px",
              background: "#F7F6F2",
              border: "1px solid #D6D3CE",
              borderRadius: 2,
            }}
          >
            ฐาน ฿{dieselPrice.toFixed(2)}/ลิตร
          </span>
        </div>

        {/* Executive Takeaway */}
        <div style={{ ...takeawayStyle, borderLeft: "3px solid #C8102E" }}>
          สรุปสำหรับผู้บริหาร: ทุกๆ ราคาน้ำมันดีเซล B20 ที่ขึ้น{" "}
          <strong className="mono-num">+1 บาท/ลิตร</strong> ต้นทุนน้ำมันรวมจะเพิ่ม{" "}
          <FormulaTip
            title="ผลกระทบต่อราคาน้ำมันที่เปลี่ยนทุก 1 บาท/ลิตร"
            formula={[
              "ผลกระทบ/เดือน = ปริมาณใช้น้ำมันรวม/เดือน × ฿1",
              "ผลกระทบ/ปี = ผลกระทบ/เดือน × 12 เดือน",
            ]}
            calculation={[
              `+${formatNumber(Math.round(fuelSensitivity.impactPer1BahtMonth))} บาท/เดือน (จาก ${formatNumber(Math.round(fuelSensitivity.totalLiters))} ลิตร/ด.)`,
              `+${formatNumber(Math.round(fuelSensitivity.impactPer1BahtYear))} บาท/ปี`,
            ]}
          >
            <strong className="mono-num" style={{ color: "#C8102E" }}>
              +฿{formatNumber(Math.round(fuelSensitivity.impactPer1BahtMonth))}/เดือน
            </strong>
          </FormulaTip>{" "}
          <span className="mono-num" style={{ color: "#52525B", fontSize: 11 }}>
            (หรือ +฿{formatNumber(Math.round(fuelSensitivity.impactPer1BahtYear))}/ปี)
          </span>
        </div>

        <div style={{ padding: "14px 16px 12px", flex: 1 }}>
          {loading ? (
            <div className="bo-skeleton" style={{ height: 225 }} />
          ) : fuelSensitivity.totalLiters <= 0 ? (
            <div style={{ padding: 28, textAlign: "center", color: "#71717A", fontSize: 12.5 }}>
              ยังไม่มีข้อมูลอัตราสิ้นเปลืองและระยะทางสำหรับจำลองต้นทุนน้ำมัน
            </div>
          ) : (
            <>
              <svg
                viewBox="0 0 540 220"
                style={{ width: "100%", height: "auto", display: "block" }}
                role="img"
                aria-label="กราฟจำลองผลกระทบเมื่อราคาน้ำมันดีเซล B20 เปลี่ยนแปลง"
              >
                {[0, 0.25, 0.5, 0.75, 1].map((t, i) => {
                  const val = t * fuelSensitivity.maxFuel;
                  const y = 178 - t * 146;
                  return (
                    <g key={`sy-${i}`}>
                      <line
                        x1={66}
                        x2={526}
                        y1={y}
                        y2={y}
                        stroke={i === 0 ? "#71717A" : "#E7E5E0"}
                        strokeWidth={1}
                      />
                      <text
                        x={60}
                        y={y + 3.5}
                        textAnchor="end"
                        fill="#71717A"
                        fontSize={10}
                        fontFamily="'JetBrains Mono', monospace"
                      >
                        {formatCompactBaht(val)}
                      </text>
                    </g>
                  );
                })}

                {fuelSensitivity.scenarios.map((sc, idx) => {
                  const barH = Math.max(
                    sc.monthlyFuel > 0 ? 4 : 0,
                    (sc.monthlyFuel / fuelSensitivity.maxFuel) * 146
                  );
                  const slotW = (526 - 66) / fuelSensitivity.scenarios.length;
                  const barW = Math.min(42, slotW - 18);
                  const x = 66 + idx * slotW + (slotW - barW) / 2;
                  const y = 178 - barH;
                  const isBase = sc.delta === 0;
                  const isHovered = hoveredSensitivityIdx === idx;

                  return (
                    <g
                      key={sc.label}
                      style={{ cursor: "pointer" }}
                      onMouseEnter={() => setHoveredSensitivityIdx(idx)}
                      onMouseLeave={() => setHoveredSensitivityIdx(null)}
                    >
                      {isBase && (
                        <rect
                          x={x - 4}
                          y={24}
                          width={barW + 8}
                          height={156}
                          fill="#F7F6F2"
                          stroke="#18181B"
                          strokeWidth={1}
                          strokeDasharray="3 2"
                        />
                      )}
                      <rect
                        x={x}
                        y={y}
                        width={barW}
                        height={barH}
                        fill={sc.color}
                        fillOpacity={isHovered ? 1 : 0.9}
                      />
                      <text
                        x={x + barW / 2}
                        y={y - 6}
                        textAnchor="middle"
                        fill="#18181B"
                        fontSize={9.5}
                        fontWeight={700}
                        fontFamily="'JetBrains Mono', monospace"
                      >
                        {formatCompactBaht(sc.monthlyFuel)}
                      </text>
                      <text
                        x={x + barW / 2}
                        y={195}
                        textAnchor="middle"
                        fill={isBase ? "#C8102E" : "#18181B"}
                        fontSize={10.5}
                        fontWeight={isBase ? 700 : 600}
                      >
                        {sc.label}
                      </text>
                      <text
                        x={x + barW / 2}
                        y={210}
                        textAnchor="middle"
                        fill="#71717A"
                        fontSize={9.5}
                        fontFamily="'JetBrains Mono', monospace"
                      >
                        ฿{sc.price.toFixed(2)}
                      </text>
                    </g>
                  );
                })}
              </svg>

              {/* Inspector Strip */}
              <div
                style={{
                  marginTop: 8,
                  padding: "7px 10px",
                  background: "#F7F6F2",
                  border: "1px solid #E4E4E7",
                  borderRadius: 2,
                  fontSize: 11.5,
                  color: "#52525B",
                  minHeight: 34,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                {hoveredSensitivity ? (
                  <>
                    <span style={{ fontWeight: 700, color: "#18181B" }}>
                      ดีเซล B20 ฿{hoveredSensitivity.price.toFixed(2)}/ลิตร ({hoveredSensitivity.label})
                    </span>
                    <span className="mono-num" style={{ fontSize: 11, color: "#18181B" }}>
                      <strong>฿{formatMoney(hoveredSensitivity.monthlyFuel)}/ด.</strong>{" "}
                      ({hoveredSensitivity.sharePct.toFixed(1)}% ของค่าจ้าง)
                      {hoveredSensitivity.delta !== 0 && (
                        <span
                          style={{
                            marginLeft: 6,
                            fontWeight: 700,
                            color: hoveredSensitivity.delta > 0 ? "#C8102E" : "#065F46",
                          }}
                        >
                          {hoveredSensitivity.diffMonthly > 0 ? "+" : ""}
                          ฿{formatNumber(Math.round(hoveredSensitivity.diffMonthly))}/ด.
                        </span>
                      )}
                    </span>
                  </>
                ) : (
                  <span>
                    ชี้ที่แต่ละแท่งเพื่อดูงบค่าน้ำมันต่อเดือนและส่วนต่าง (คำนวณจาก{" "}
                    <span className="mono-num">
                      {formatNumber(Math.round(fuelSensitivity.totalLiters))}
                    </span>{" "}
                    ลิตร/ด. × ราคาน้ำมัน)
                  </span>
                )}
              </div>
            </>
          )}
        </div>
      </section>

      {/* =====================================================================
          06. สัดส่วนงบประมาณและเส้นทางแยกตามกลุ่มระยะทางวิ่งต่อวัน
      ===================================================================== */}
      <section style={cardStyle}>
        <div style={cardHeaderStyle}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
              <span
                className="mono-num"
                style={{
                  fontSize: 10.5,
                  fontWeight: 700,
                  color: "#C8102E",
                  padding: "1px 5px",
                  border: "1px solid #C8102E",
                  borderRadius: 2,
                }}
              >
                06
              </span>
              <span style={{ fontSize: 13.5, fontWeight: 700, color: "#18181B" }}>
                สัดส่วนงบประมาณและโครงข่ายตามระยะทางวิ่งต่อวัน
              </span>
            </div>
            <div style={{ fontSize: 11.5, color: "#71717A", marginTop: 2 }}>
              แยกสัดส่วนเส้นทางระยะสั้น กลาง ไกล และสาย HUB เพื่อเปรียบเทียบต้นทุน/กม.
            </div>
          </div>
          <div style={{ display: "flex", gap: 3 }}>
            <button
              type="button"
              className={`bo-seg-btn ${distanceMetric === "monthly_fee" ? "is-active" : ""}`}
              style={{ padding: "3px 8px", fontSize: 11 }}
              onClick={() => setDistanceMetric("monthly_fee")}
            >
              ตามงบ/เดือน
            </button>
            <button
              type="button"
              className={`bo-seg-btn ${distanceMetric === "count" ? "is-active" : ""}`}
              style={{ padding: "3px 8px", fontSize: 11 }}
              onClick={() => setDistanceMetric("count")}
            >
              ตามจำนวนสาย
            </button>
          </div>
        </div>

        {/* Executive Takeaway */}
        <div style={{ ...takeawayStyle, borderLeft: "3px solid #18181B" }}>
          {distanceProfile.topFeeBand && distanceProfile.totalFee > 0 ? (
            <>
              สรุปสำหรับผู้บริหาร: กลุ่ม{" "}
              <strong>{distanceProfile.topFeeBand.label}</strong> ใช้งบประมาณสูงที่สุด{" "}
              <strong className="mono-num" style={{ color: "#C8102E" }}>
                {distanceProfile.topFeeBand.feePct.toFixed(1)}%
              </strong>{" "}
              <span className="mono-num" style={{ color: "#52525B", fontSize: 11 }}>
                (฿{formatMoney(distanceProfile.topFeeBand.monthlyFee)}/ด. · เฉลี่ย ฿
                {formatMoney(distanceProfile.topFeeBand.avgCostPerKm)}/กม.)
              </span>
            </>
          ) : (
            "แสดงการกระจายงบประมาณและจำนวนเส้นทางตามช่วงระยะทางไป-กลับต่อวัน"
          )}
        </div>

        <div
          style={{
            padding: "14px 16px 12px",
            flex: 1,
            display: "flex",
            alignItems: "center",
            gap: 18,
            flexWrap: "wrap",
          }}
        >
          {loading ? (
            <div className="bo-skeleton" style={{ height: 210, width: "100%" }} />
          ) : distanceProfile.totalCount === 0 ? (
            <div style={{ padding: 28, width: "100%", textAlign: "center", color: "#71717A", fontSize: 12.5 }}>
              ยังไม่มีข้อมูลระยะทางของสัญญาที่ใช้งานอยู่
            </div>
          ) : (
            <>
              {/* Swiss Donut SVG */}
              <div style={{ width: 174, flexShrink: 0, margin: "0 auto" }}>
                <svg
                  viewBox="0 0 180 180"
                  style={{ width: "100%", height: "auto", display: "block" }}
                  role="img"
                  aria-label="แผนภูมิวงแหวนสัดส่วนงบประมาณตามระยะทางวิ่งต่อวัน"
                >
                  {(() => {
                    const r = 64;
                    const c = 2 * Math.PI * r;
                    let cumulativePct = 0;
                    return distanceProfile.bands.map((b) => {
                      const pct =
                        distanceMetric === "monthly_fee" ? b.feePct : b.countPct;
                      const dashLen = (pct / 100) * c;
                      const gap = pct > 0 && pct < 100 ? 2 : 0;
                      const strokeDasharray = `${Math.max(0, dashLen - gap)} ${c}`;
                      const strokeDashoffset = -((cumulativePct / 100) * c);
                      cumulativePct += pct;
                      const isHovered = hoveredDistanceKey === b.key;

                      if (pct <= 0) return null;
                      return (
                        <circle
                          key={b.key}
                          cx={90}
                          cy={90}
                          r={r}
                          fill="none"
                          stroke={b.color}
                          strokeWidth={isHovered ? 24 : 20}
                          strokeDasharray={strokeDasharray}
                          strokeDashoffset={strokeDashoffset}
                          transform="rotate(-90 90 90)"
                          style={{ cursor: "pointer", transition: "stroke-width 120ms ease" }}
                          onMouseEnter={() => setHoveredDistanceKey(b.key)}
                          onMouseLeave={() => setHoveredDistanceKey(null)}
                        />
                      );
                    });
                  })()}
                  <circle cx={90} cy={90} r={46} fill="#FFFFFF" />
                  <text
                    x={90}
                    y={84}
                    textAnchor="middle"
                    fill="#71717A"
                    fontSize={10}
                    fontWeight={600}
                  >
                    {distanceMetric === "monthly_fee" ? "งบรวม/เดือน" : "เส้นทางใช้งาน"}
                  </text>
                  <text
                    x={90}
                    y={104}
                    textAnchor="middle"
                    fill="#18181B"
                    fontSize={14}
                    fontWeight={700}
                    fontFamily="'JetBrains Mono', monospace"
                  >
                    {distanceMetric === "monthly_fee"
                      ? formatCompactBaht(distanceProfile.totalFee)
                      : `${distanceProfile.totalCount} สาย`}
                  </text>
                </svg>
              </div>

              {/* Clean Ledger Legend */}
              <div style={{ flex: "1 1 230px", display: "flex", flexDirection: "column", gap: 8 }}>
                {distanceProfile.bands.map((b) => {
                  const pct =
                    distanceMetric === "monthly_fee" ? b.feePct : b.countPct;
                  const isHovered = hoveredDistanceKey === b.key;
                  return (
                    <div
                      key={b.key}
                      onMouseEnter={() => setHoveredDistanceKey(b.key)}
                      onMouseLeave={() => setHoveredDistanceKey(null)}
                      style={{
                        padding: "6px 9px",
                        background: isHovered ? "#F7F6F2" : "#FFFFFF",
                        border: "1px solid #E4E4E7",
                        borderLeft: `3px solid ${b.color}`,
                        borderRadius: 2,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "baseline",
                          gap: 6,
                          fontSize: 12,
                        }}
                      >
                        <span style={{ fontWeight: 700, color: "#18181B" }}>
                          {b.label}
                        </span>
                        <FormulaTip
                          title={`สรุปกลุ่ม ${b.label}`}
                          formula={[
                            "สัดส่วนงบ (%) = (งบกลุ่มนี้ ÷ งบรวมทั้งหมด) × 100",
                            "ต้นทุนเฉลี่ย/กม. = งบกลุ่มนี้ ÷ ระยะทางรวม/เดือนของกลุ่มนี้",
                          ]}
                          calculation={[
                            `งบ/เดือน = ฿${formatMoney(b.monthlyFee)} (${b.feePct.toFixed(1)}%) · ${b.count} สาย (${b.countPct.toFixed(1)}%)`,
                            b.monthlyKm > 0
                              ? `฿${formatMoney(b.monthlyFee)} ÷ ${formatNumber(Math.round(b.monthlyKm))} กม. = ฿${formatMoney(b.avgCostPerKm)}/กม.`
                              : "ไม่มีข้อมูลระยะทาง",
                          ]}
                        >
                          <span className="mono-num" style={{ fontWeight: 700, color: "#18181B", flexShrink: 0 }}>
                            {pct.toFixed(1)}%
                          </span>
                        </FormulaTip>
                      </div>
                      <div
                        className="mono-num"
                        style={{
                          fontSize: 10.5,
                          color: "#71717A",
                          marginTop: 2,
                          display: "flex",
                          justifyContent: "space-between",
                          gap: 6,
                          flexWrap: "wrap",
                        }}
                      >
                        <span>
                          {b.count} สาย · ฿{formatMoney(b.monthlyFee)}/ด.
                        </span>
                        <span>
                          {b.avgCostPerKm > 0
                            ? `เฉลี่ย ฿${formatMoney(b.avgCostPerKm)}/กม.`
                            : "-"}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
});
