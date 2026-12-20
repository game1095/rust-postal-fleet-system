import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  Download,
  ExternalLink,
  Fuel,
  RefreshCw,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { api } from "../api";
import { AnalyticsCharts } from "../components/AnalyticsCharts";
import { FormulaTip } from "../components/FormulaTip";
import type {
  DieselB20PriceResponse,
  FleetAnalyticsResponse,
  RenewalTier,
} from "../types";
import {
  formatDateThaiShort,
  formatMoney,
  formatNumber,
} from "../utils/contractCalc";
import { swal } from "../utils/swal";

type TierFilter = "ALL" | "ACTION_REQUIRED" | RenewalTier;
type SortKey =
  | "days_remaining"
  | "cost_per_km"
  | "cost_per_m3_month"
  | "est_monthly_fuel_liters"
  | "monthly_fee"
  | "route_code";

const TIER_META: Record<
  RenewalTier,
  { label: string; hint: string; bg: string; color: string; border: string }
> = {
  EXPIRED: {
    label: "เกินกำหนด",
    hint: "ต้องดำเนินการเร่งด่วนทันที",
    bg: "#FEF2F2",
    color: "#991B1B",
    border: "#FCA5A5",
  },
  URGENT_30: {
    label: "≤ 30 วัน (เร่งรัด)",
    hint: "เร่งรัดลงนาม/ส่งมอบรถ",
    bg: "#FEF2F2",
    color: "#B91C1C",
    border: "#F87171",
  },
  TENDER_90: {
    label: "31–90 วัน (ประกวดราคา)",
    hint: "เปิดซอง/จัดซื้อจัดจ้าง",
    bg: "#FFFBEB",
    color: "#92400E",
    border: "#FCD34D",
  },
  PREP_180: {
    label: "91–180 วัน (เตรียม TOR)",
    hint: "เริ่มร่าง TOR & สืบราคากลาง",
    bg: "#EFF6FF",
    color: "#1E40AF",
    border: "#93C5FD",
  },
  HEALTHY: {
    label: "> 180 วัน (ปกติ)",
    hint: "อยู่ระหว่างดำเนินสัญญา",
    bg: "#ECFDF5",
    color: "#065F46",
    border: "#A7F3D0",
  },
  NO_CONTRACT: {
    label: "ยังไม่มีสัญญา",
    hint: "รอเพิ่มข้อมูลสัญญา",
    bg: "#F4F4F5",
    color: "#52525B",
    border: "#D4D4D8",
  },
};

export function AnalyticsPage() {
  const [data, setData] = useState<FleetAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [tierFilter, setTierFilter] = useState<TierFilter>("ALL");
  const [sortKey, setSortKey] = useState<SortKey>("days_remaining");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [dieselPriceInput, setDieselPriceInput] = useState("32.20");
  const [fuelMeta, setFuelMeta] = useState<DieselB20PriceResponse | null>(null);
  const [loadingFuel, setLoadingFuel] = useState(false);
  const [fuelPriceEdited, setFuelPriceEdited] = useState(false);

  const dieselPrice = useMemo(() => {
    const n = Number(dieselPriceInput);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  }, [dieselPriceInput]);

  const loadDieselB20Price = async (refresh = false) => {
    setLoadingFuel(true);
    try {
      const info = await api.getDieselB20Price(refresh);
      setFuelMeta(info);
      setDieselPriceInput(info.price_thb.toFixed(2));
      setFuelPriceEdited(false);
    } catch {
      // Keep current fallback price silently if fuel endpoint fails
    } finally {
      setLoadingFuel(false);
    }
  };

  const loadAnalytics = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getFleetAnalytics();
      setData(res);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "โหลดข้อมูลวิเคราะห์ไม่สำเร็จ"
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAnalytics();
    loadDieselB20Price(false);
  }, []);

  const filteredRoutes = useMemo(() => {
    if (!data) return [];
    const list = data.route_metrics.filter((r) => {
      if (tierFilter === "ALL") return true;
      if (tierFilter === "ACTION_REQUIRED") {
        return (
          r.renewal_tier === "EXPIRED" ||
          r.renewal_tier === "URGENT_30" ||
          r.renewal_tier === "TENDER_90" ||
          r.renewal_tier === "PREP_180"
        );
      }
      return r.renewal_tier === tierFilter;
    });

    const mul = sortDir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortKey === "days_remaining") {
        const da = a.days_remaining ?? 999999;
        const db = b.days_remaining ?? 999999;
        return (da - db) * mul;
      }
      if (sortKey === "cost_per_km") {
        const ca = a.cost_per_km ?? -1;
        const cb = b.cost_per_km ?? -1;
        return (ca - cb) * mul;
      }
      if (sortKey === "cost_per_m3_month") {
        const va = a.cost_per_m3_month ?? -1;
        const vb = b.cost_per_m3_month ?? -1;
        return (va - vb) * mul;
      }
      if (sortKey === "est_monthly_fuel_liters") {
        const fa = a.est_monthly_fuel_liters ?? -1;
        const fb = b.est_monthly_fuel_liters ?? -1;
        return (fa - fb) * mul;
      }
      if (sortKey === "monthly_fee") {
        const ma = a.monthly_fee ?? -1;
        const mb = b.monthly_fee ?? -1;
        return (ma - mb) * mul;
      }
      const na = Number(a.route_code);
      const nb = Number(b.route_code);
      if (!Number.isNaN(na) && !Number.isNaN(nb)) return (na - nb) * mul;
      return a.route_code.localeCompare(b.route_code, "th") * mul;
    });
  }, [data, tierFilter, sortKey, sortDir]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(
        key === "cost_per_km" ||
          key === "cost_per_m3_month" ||
          key === "est_monthly_fuel_liters" ||
          key === "monthly_fee"
          ? "desc"
          : "asc"
      );
    }
  };

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) return <ArrowUpDown size={11} style={{ opacity: 0.45 }} />;
    return sortDir === "asc" ? (
      <ArrowUp size={11} color="#C8102E" />
    ) : (
      <ArrowDown size={11} color="#C8102E" />
    );
  };

  const handleExportRenewalCsv = () => {
    const esc = (v: string | number | null | undefined) =>
      `"${(v ?? "").toString().replace(/"/g, '""')}"`;
    const headers = [
      "รหัสเส้นทาง",
      "ชื่อเส้นทาง",
      "เลขที่สัญญา",
      "ผู้ว่าจ้าง",
      "ผู้รับจ้าง",
      "วันสิ้นสุด",
      "คงเหลือ (วัน)",
      "ระยะติดตาม",
      "ค่าจ้าง/เดือน (บาท)",
      "ระยะทาง/เดือน (กม.)",
      "ต้นทุน (บาท/กม.)",
      "ประเภทรถ",
      "ปริมาตรบรรทุกรวม (ลบ.ม.)",
      "อัตราสิ้นเปลืองเฉลี่ย (กม./ลิตร)",
      "ต้นทุน/ปริมาตร (บาท/ลบ.ม./เดือน)",
      "ต้นทุน/กม.·ลบ.ม. (บาท)",
      "ประมาณการน้ำมัน/เดือน (ลิตร)",
      `ประมาณการค่าน้ำมันดีเซล B20/เดือน (@${dieselPrice.toFixed(2)} บ./ลิตร)`,
      "สัดส่วนค่าน้ำมันดีเซล B20 ต่อค่าจ้าง (%)",
      "ค่าจ้างสัญญาเดิม (บาท)",
      "เปลี่ยนแปลง (%)",
    ];
    const rows = filteredRoutes.map((r) => {
      const estFuelCost =
        r.est_monthly_fuel_liters != null && dieselPrice > 0
          ? Math.round(r.est_monthly_fuel_liters * dieselPrice * 100) / 100
          : "";
      const fuelSharePct =
        typeof estFuelCost === "number" && r.monthly_fee && r.monthly_fee > 0
          ? Math.round((estFuelCost / r.monthly_fee) * 1000) / 10
          : "";
      return [
        r.route_code,
        r.route_name,
        r.contract_number ?? "",
        r.employer_name ?? "",
        r.vendor_name ?? "",
        r.end_date ?? "",
        r.days_remaining ?? "",
        TIER_META[r.renewal_tier].label,
        r.monthly_fee ?? "",
        r.monthly_distance_km ?? "",
        r.cost_per_km ?? "",
        (r.vehicle_types ?? []).join(" / "),
        r.total_cargo_volume_m3 ?? "",
        r.avg_fuel_km_per_l ?? "",
        r.cost_per_m3_month ?? "",
        r.cost_per_km_m3 ?? "",
        r.est_monthly_fuel_liters ?? "",
        estFuelCost,
        fuelSharePct,
        r.prev_monthly_fee ?? "",
        r.fee_change_pct ?? "",
      ]
        .map(esc)
        .join(",");
    });
    const csv = "\uFEFF" + [headers.map(esc).join(","), ...rows].join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `fleet-analytics-renewal-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    swal.toast({
      icon: "success",
      title: "ส่งออกรายงาน CSV เรียบร้อย",
      text: `ส่งออกข้อมูลวิเคราะห์จำนวน ${filteredRoutes.length} เส้นทาง`,
    });
  };

  const maxEmpMonthly = Math.max(
    1,
    ...(data?.by_employer.map((e) => e.monthly_fee) ?? [1])
  );
  const maxVendorMonthly = Math.max(
    1,
    ...(data?.by_vendor.map((v) => v.monthly_fee) ?? [1])
  );
  const ov = data?.overview;
  const totalEstFuelCost =
    ov && dieselPrice > 0
      ? Math.round(ov.total_est_monthly_fuel_liters * dieselPrice * 100) / 100
      : 0;
  const overallFuelSharePct =
    ov && ov.total_monthly_fee > 0 && totalEstFuelCost > 0
      ? Math.round((totalEstFuelCost / ov.total_monthly_fee) * 1000) / 10
      : null;

  return (
    <div style={{ padding: "14px 18px", background: "#F7F6F2", minHeight: "100%" }}>
      {/* Header */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-end",
          gap: 16,
          flexWrap: "wrap",
          marginBottom: 16,
        }}
      >
        <div>
          <div
            className="mono-num"
            style={{
              fontSize: 11,
              fontWeight: 700,
              color: "#C8102E",
              letterSpacing: "0.06em",
            }}
          >
            FLEET ANALYTICS &amp; PROCUREMENT RENEWAL PIPELINE
          </div>
          <h1
            style={{
              margin: "3px 0 0",
              fontSize: 20,
              fontWeight: 700,
              color: "#18181B",
              display: "flex",
              alignItems: "center",
              gap: 8,
            }}
          >
            <BarChart3 size={20} color="#C8102E" />
            <span>วิเคราะห์ต้นทุนต่อกิโลเมตร &amp; ติดตามต่อสัญญาล่วงหน้า</span>
          </h1>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              padding: "3px 8px",
              background: "#FFFFFF",
              border: "1px solid #D6D3CE",
              borderRadius: 2,
              fontSize: 12,
              color: "#52525B",
            }}
            title={
              fuelMeta
                ? `${fuelMeta.fuel_type} · แหล่งข้อมูล: ${fuelMeta.source}${fuelMeta.price_date ? ` (${fuelMeta.price_date})` : ""}`
                : "ราคาน้ำมันดีเซล B20 ปัจจุบัน (สามารถแก้ไขเพื่อจำลองต้นทุนได้)"
            }
          >
            <Fuel size={13} color="#52525B" />
            <span style={{ fontWeight: 700, color: "#18181B" }}>
              น้ำมันดีเซล B20
            </span>
            <input
              type="number"
              step="0.01"
              min="0"
              aria-label="ราคาน้ำมันดีเซล B20 (บาท/ลิตร)"
              className="bo-input mono-num"
              style={{
                width: 72,
                height: 26,
                padding: "2px 6px",
                fontSize: 12,
                textAlign: "right",
                fontWeight: 700,
              }}
              value={dieselPriceInput}
              onChange={(e) => {
                setDieselPriceInput(e.target.value);
                setFuelPriceEdited(true);
              }}
            />
            <span style={{ fontSize: 11.5 }}>บาท/ลิตร</span>
            <span
              style={{
                borderLeft: "1px solid #E4E4E7",
                paddingLeft: 6,
                fontSize: 10.5,
                color: fuelPriceEdited
                  ? "#52525B"
                  : fuelMeta?.is_live
                    ? "#065F46"
                    : "#71717A",
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                whiteSpace: "nowrap",
              }}
            >
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: "50%",
                  background: fuelPriceEdited
                    ? "#71717A"
                    : fuelMeta?.is_live
                      ? "#065F46"
                      : "#A1A1AA",
                  display: "inline-block",
                }}
              />
              {loadingFuel
                ? "กำลังดึงราคา..."
                : fuelPriceEdited
                  ? "กำหนดเอง"
                  : fuelMeta?.is_live
                    ? `${fuelMeta.source}${fuelMeta.price_date ? ` · ${fuelMeta.price_date}` : ""}`
                    : "ราคาอ้างอิง"}
            </span>
            <button
              type="button"
              className="bo-icon-btn"
              style={{ width: 24, height: 24 }}
              onClick={() => loadDieselB20Price(true)}
              disabled={loadingFuel}
              title="ดึงราคาน้ำมันดีเซล B20 ปัจจุบันใหม่"
            >
              <RefreshCw size={11} />
            </button>
          </div>
          <button
            type="button"
            className="bo-btn bo-btn-sm"
            onClick={() => {
              loadAnalytics();
              loadDieselB20Price(true);
            }}
            disabled={loading || loadingFuel}
          >
            <RefreshCw size={13} />
            <span>รีเฟรช</span>
          </button>
          <button
            type="button"
            className="bo-btn bo-btn-sm bo-btn-primary"
            onClick={handleExportRenewalCsv}
            disabled={loading || filteredRoutes.length === 0}
          >
            <Download size={13} />
            <span>ส่งออกรายงาน CSV ({filteredRoutes.length})</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          style={{
            marginBottom: 14,
            padding: "10px 14px",
            background: "#FEF2F2",
            border: "1px solid #FCA5A5",
            color: "#991B1B",
            fontSize: 13,
            borderRadius: 2,
          }}
        >
          {error}
        </div>
      )}

      {/* 1. Executive Cost & Fleet KPI Strip */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
          gap: 1,
          background: "#D6D3CE",
          border: "1px solid #D6D3CE",
          borderTop: "3px solid #C8102E",
          marginBottom: 16,
        }}
      >
        <div style={{ background: "#FFFFFF", padding: "13px 16px" }}>
          <div style={{ fontSize: 11.5, color: "#52525B", fontWeight: 600 }}>
            ต้นทุนเฉลี่ยทั้งภูมิภาค (บาท / กม.)
          </div>
          <div className="mono-num" style={{ fontSize: 22, fontWeight: 700, color: "#C8102E", marginTop: 4 }}>
            <FormulaTip
              title="ต้นทุนเฉลี่ยทั้งภูมิภาค (บาท/กม.)"
              formula="ค่าจ้างรวม/เดือน ÷ ระยะทางเดินรถรวม/เดือน"
              calculation={
                ov
                  ? `฿${formatMoney(ov.total_monthly_fee)} ÷ ${formatNumber(ov.total_monthly_km)} กม. = ฿${formatMoney(ov.avg_cost_per_km)}/กม.`
                  : undefined
              }
              note="ต่ำสุด/สูงสุด พิจารณาจากค่าต้นทุน/กม. ของแต่ละเส้นทางที่มีระยะทาง > 0"
            >
              <span>
                {ov?.avg_cost_per_km != null ? `฿${formatMoney(ov.avg_cost_per_km)}` : "-"}
                <span style={{ fontSize: 12, fontWeight: 500, color: "#52525B" }}> /กม.</span>
              </span>
            </FormulaTip>
          </div>
          <div className="mono-num" style={{ fontSize: 11, color: "#71717A", marginTop: 2 }}>
            ต่ำสุด ฿{formatMoney(ov?.min_cost_per_km)} · สูงสุด ฿{formatMoney(ov?.max_cost_per_km)}
          </div>
        </div>

        <div style={{ background: "#FFFFFF", padding: "13px 16px" }}>
          <div style={{ fontSize: 11.5, color: "#52525B", fontWeight: 600 }}>
            ต้นทุนต่อปริมาตรบรรทุก (ตามระเบียบ)
          </div>
          <div className="mono-num" style={{ fontSize: 22, fontWeight: 700, color: "#18181B", marginTop: 4 }}>
            <FormulaTip
              title="ต้นทุนต่อปริมาตรบรรทุก"
              formula={[
                "บาท/ลบ.ม./เดือน = Σ(ค่าจ้าง/เดือน) ÷ Σ(ปริมาตรบรรทุก ลบ.ม.)",
                "บาท/กม.·ลบ.ม. = Σ(ค่าจ้าง/เดือน) ÷ Σ(ระยะทาง/เดือน × ปริมาตรบรรทุก)",
              ]}
              calculation={
                ov && ov.total_cargo_volume_m3 > 0
                  ? [
                      `ปริมาตรรวมทั้งภูมิภาค = ${formatNumber(ov.total_cargo_volume_m3)} ลบ.ม.`,
                      `เฉลี่ย = ฿${formatMoney(ov.avg_cost_per_m3_month)}/ลบ.ม./เดือน`,
                      ...(ov.avg_cost_per_km_m3 != null
                        ? [`ประสิทธิภาพสุทธิ = ฿${formatMoney(ov.avg_cost_per_km_m3)}/กม.·ลบ.ม.`]
                        : []),
                    ]
                  : undefined
              }
              note="คำนวณเฉพาะเส้นทางที่มีข้อมูลปริมาตรบรรทุก (อ้างอิงปริมาตรขั้นต่ำตามระเบียบ)"
            >
              <span>
                {ov?.avg_cost_per_m3_month != null
                  ? `฿${formatMoney(ov.avg_cost_per_m3_month)}`
                  : "-"}
                <span style={{ fontSize: 11.5, fontWeight: 500, color: "#52525B" }}> /ลบ.ม./ด.</span>
              </span>
            </FormulaTip>
          </div>
          <div className="mono-num" style={{ fontSize: 11, color: "#71717A", marginTop: 2 }}>
            รวม {formatNumber(ov?.total_cargo_volume_m3)} ลบ.ม.
            {ov?.avg_cost_per_km_m3 != null
              ? ` · ฿${formatMoney(ov.avg_cost_per_km_m3)}/กม.·ลบ.ม.`
              : ""}
          </div>
        </div>

        <div style={{ background: "#FFFFFF", padding: "13px 16px" }}>
          <div style={{ fontSize: 11.5, color: "#52525B", fontWeight: 600 }}>
            ประมาณการค่าน้ำมันดีเซล B20 / เดือน
          </div>
          <div className="mono-num" style={{ fontSize: 22, fontWeight: 700, color: "#18181B", marginTop: 4 }}>
            <FormulaTip
              title="ประมาณการค่าน้ำมันดีเซล B20 / เดือน"
              formula={[
                "น้ำมัน/เดือน (ลิตร) = Σ(ระยะทาง/เดือน ÷ อัตราสิ้นเปลือง กม./ลิตร)",
                "ค่าน้ำมัน/เดือน = ปริมาณน้ำมันรวม × ราคาน้ำมันดีเซล B20",
                "สัดส่วน (%) = (ค่าน้ำมัน/เดือน ÷ ค่าจ้างรวม/เดือน) × 100",
              ]}
              calculation={
                ov && ov.total_est_monthly_fuel_liters > 0
                  ? [
                      `${formatNumber(ov.total_est_monthly_fuel_liters)} ลิตร × ฿${dieselPrice.toFixed(2)} = ฿${formatMoney(totalEstFuelCost)}`,
                      ...(overallFuelSharePct != null
                        ? [
                            `฿${formatMoney(totalEstFuelCost)} ÷ ฿${formatMoney(ov.total_monthly_fee)} × 100 = ${overallFuelSharePct.toFixed(1)}%`,
                          ]
                        : []),
                      ...(ov.avg_fuel_km_per_l != null
                        ? [`อัตราสิ้นเปลืองเฉลี่ย = ${ov.avg_fuel_km_per_l.toFixed(2)} กม./ลิตร`]
                        : []),
                    ]
                  : undefined
              }
              note="อ้างอิงอัตราสิ้นเปลืองเส้นทางปกติของแต่ละขนาดรถ และราคาน้ำมันดีเซล B20 ด้านบน"
            >
              <span>
                {totalEstFuelCost > 0 ? `฿${formatMoney(totalEstFuelCost)}` : "-"}
                {overallFuelSharePct != null && (
                  <span style={{ fontSize: 11.5, fontWeight: 600, color: "#C8102E", marginLeft: 5 }}>
                    ({overallFuelSharePct.toFixed(1)}%)
                  </span>
                )}
              </span>
            </FormulaTip>
          </div>
          <div className="mono-num" style={{ fontSize: 11, color: "#71717A", marginTop: 2 }}>
            {formatNumber(ov?.total_est_monthly_fuel_liters)} ลิตร/ด. @ ฿{dieselPrice.toFixed(2)}
            {ov?.avg_fuel_km_per_l != null
              ? ` · เฉลี่ย ${ov.avg_fuel_km_per_l.toFixed(2)} กม./ลิตร`
              : ""}
          </div>
        </div>

        <div style={{ background: "#FFFFFF", padding: "13px 16px" }}>
          <div style={{ fontSize: 11.5, color: "#52525B", fontWeight: 600 }}>
            งบประมาณค่าจ้างรวม / เดือน
          </div>
          <div className="mono-num" style={{ fontSize: 22, fontWeight: 700, color: "#18181B", marginTop: 4 }}>
            <FormulaTip
              title="งบประมาณค่าจ้างรวมและมูลค่าตลอดสัญญา"
              formula={[
                "ค่าจ้างรวม/เดือน = Σ(ค่าจ้าง/เดือน ของสัญญาที่ใช้งานอยู่ทั้งหมด)",
                "มูลค่าตลอดสัญญารวม = Σ(ค่าจ้าง/เดือน × จำนวนเดือนของแต่ละสัญญา)",
              ]}
              calculation={
                ov
                  ? [
                      `รวม ${ov.active_contracts} เส้นทาง = ฿${formatMoney(ov.total_monthly_fee)}/เดือน`,
                      `ตลอดสัญญารวม = ฿${formatMoney(ov.total_contract_fee)}`,
                    ]
                  : undefined
              }
            >
              <span>฿{formatMoney(ov?.total_monthly_fee)}</span>
            </FormulaTip>
          </div>
          <div className="mono-num" style={{ fontSize: 11, color: "#71717A", marginTop: 2 }}>
            ตลอดสัญญารวม ฿{formatMoney(ov?.total_contract_fee)}
          </div>
        </div>

        <div style={{ background: "#FFFFFF", padding: "13px 16px" }}>
          <div style={{ fontSize: 11.5, color: "#52525B", fontWeight: 600 }}>
            ระยะทางเดินรถรวม &amp; จำนวนรถ
          </div>
          <div className="mono-num" style={{ fontSize: 22, fontWeight: 700, color: "#18181B", marginTop: 4 }}>
            <FormulaTip
              title="ระยะทางเดินรถรวมต่อวันและต่อเดือน"
              formula={[
                "ระยะทาง/วัน = Σ(ระยะทางไป-กลับ/วัน ของสัญญาที่ใช้งานอยู่)",
                "ระยะทาง/เดือน = ระยะทางไป-กลับ/วัน × 30 วัน",
              ]}
              calculation={
                ov
                  ? `${formatNumber(ov.total_daily_km)} กม./วัน × 30 วัน = ${formatNumber(ov.total_monthly_km)} กม./เดือน (${ov.total_vehicles} คัน)`
                  : undefined
              }
            >
              <span>
                {formatNumber(ov?.total_daily_km)}{" "}
                <span style={{ fontSize: 12, fontWeight: 500, color: "#52525B" }}>กม./วัน</span>
              </span>
            </FormulaTip>
          </div>
          <div className="mono-num" style={{ fontSize: 11, color: "#71717A", marginTop: 2 }}>
            {formatNumber(ov?.total_monthly_km)} กม./เดือน · {ov?.total_vehicles ?? 0} คัน
          </div>
        </div>

        <div style={{ background: "#FFFFFF", padding: "13px 16px" }}>
          <div style={{ fontSize: 11.5, color: "#52525B", fontWeight: 600 }}>
            สัญญาต้องวางแผนต่อภายใน 180 วัน
          </div>
          <div
            className="mono-num"
            style={{
              fontSize: 22,
              fontWeight: 700,
              color:
                (ov?.expired_count ?? 0) + (ov?.within_30_days ?? 0) > 0
                  ? "#991B1B"
                  : "#92400E",
              marginTop: 4,
            }}
          >
            <FormulaTip
              title="จำนวนสัญญาที่ต้องวางแผนต่อภายใน 180 วัน"
              formula={[
                "วันคงเหลือ = วันสิ้นสุดสัญญา − วันที่ปัจจุบัน",
                "รวม = เกินกำหนด (<0 วัน) + ≤30 วัน + 31–90 วัน + 91–180 วัน",
              ]}
              calculation={
                ov
                  ? `${ov.expired_count} + ${ov.within_30_days} + ${ov.days_31_to_90} + ${ov.days_91_to_180} = ${
                      ov.expired_count +
                      ov.within_30_days +
                      ov.days_31_to_90 +
                      ov.days_91_to_180
                    } เส้นทาง (จาก ${ov.active_contracts} เส้นทาง)`
                  : undefined
              }
            >
              <span>
                {(ov?.expired_count ?? 0) +
                  (ov?.within_30_days ?? 0) +
                  (ov?.days_31_to_90 ?? 0) +
                  (ov?.days_91_to_180 ?? 0)}{" "}
                <span style={{ fontSize: 12, fontWeight: 500, color: "#52525B" }}>เส้นทาง</span>
              </span>
            </FormulaTip>
          </div>
          <div style={{ fontSize: 11, color: "#71717A", marginTop: 2 }}>
            จากสัญญาใช้งานทั้งหมด {ov?.active_contracts ?? 0} เส้นทาง
          </div>
        </div>
      </div>

      {/* 2. Renewal Pipeline 180 / 90 / 30 Days Interactive Cards (#5) */}
      <div style={{ marginBottom: 18 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 8,
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <div style={{ fontSize: 13.5, fontWeight: 700, color: "#18181B", display: "flex", alignItems: "center", gap: 6 }}>
            <AlertTriangle size={15} color="#C8102E" />
            <span>แผนติดตามต่อสัญญาล่วงหน้า (คลิกการ์ดเพื่อกรองรายการด้านล่าง)</span>
          </div>
          {tierFilter !== "ALL" && (
            <button
              type="button"
              className="bo-btn bo-btn-sm"
              onClick={() => setTierFilter("ALL")}
            >
              แสดงทั้งหมด ({ov?.total_routes ?? 0})
            </button>
          )}
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))",
            gap: 1,
            background: "#D6D3CE",
            border: "1px solid #D6D3CE",
          }}
        >
          {(
            [
              {
                key: "EXPIRED" as const,
                count: ov?.expired_count ?? 0,
                title: "เกินกำหนดแล้ว",
                sub: "ดำเนินการเร่งด่วนทันที",
                accent: "#991B1B",
              },
              {
                key: "URGENT_30" as const,
                count: ov?.within_30_days ?? 0,
                title: "≤ 30 วัน (เร่งรัด)",
                sub: "เร่งรัดลงนาม/ส่งมอบรถ",
                accent: "#C8102E",
              },
              {
                key: "TENDER_90" as const,
                count: ov?.days_31_to_90 ?? 0,
                title: "31–90 วัน (ประกวดราคา)",
                sub: "เปิดซอง/พิจารณาคู่ค้า",
                accent: "#D97706",
              },
              {
                key: "PREP_180" as const,
                count: ov?.days_91_to_180 ?? 0,
                title: "91–180 วัน (เตรียม TOR)",
                sub: "เริ่มร่าง TOR & ราคากลาง",
                accent: "#1D4ED8",
              },
              {
                key: "HEALTHY" as const,
                count: ov?.over_180_days ?? 0,
                title: "> 180 วัน (ปกติ)",
                sub: "อายุสัญญาคงเหลือเพียงพอ",
                accent: "#065F46",
              },
            ] as const
          ).map((card) => {
            const active = tierFilter === card.key;
            return (
              <button
                key={card.key}
                type="button"
                className={`bo-kpi-btn ${active ? "is-active" : ""}`}
                onClick={() =>
                  setTierFilter((prev) => (prev === card.key ? "ALL" : card.key))
                }
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: card.accent }}>
                    {card.title}
                  </span>
                  <span className="mono-num" style={{ fontSize: 10, color: active ? "#C8102E" : "#A1A1AA" }}>
                    {active ? "FILTERED" : "FILTER"}
                  </span>
                </div>
                <div className="mono-num" style={{ fontSize: 22, fontWeight: 700, color: "#18181B", marginTop: 4 }}>
                  {card.count}{" "}
                  <span style={{ fontSize: 11.5, fontWeight: 500, color: "#71717A" }}>สาย</span>
                </div>
                <div style={{ fontSize: 11, color: "#71717A", marginTop: 2 }}>{card.sub}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Visual Cost, Fuel B20, Vehicle Efficiency & Vendor Pareto Charts */}
      <AnalyticsCharts
        routes={data?.route_metrics ?? []}
        vendors={data?.by_vendor ?? []}
        overview={ov}
        dieselPrice={dieselPrice}
        loading={loading}
      />

      {/* 4. Budget Breakdown by Employer & Top Vendors (#4) */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))",
          gap: 16,
          marginBottom: 18,
        }}
      >
        <section
          style={{
            background: "#FFFFFF",
            border: "1px solid #D6D3CE",
            borderRadius: 2,
            overflow: "hidden",
          }}
        >
          <div
            style={{
              padding: "10px 14px",
              background: "#FAF9F6",
              borderBottom: "1px solid #D6D3CE",
              fontSize: 13,
              fontWeight: 700,
              color: "#18181B",
            }}
          >
            งบประมาณรายเดือน &amp; ต้นทุนเฉลี่ย (บาท/กม.) แยกตามผู้ว่าจ้าง
          </div>
          <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 11 }}>
            {loading ? (
              <div className="bo-skeleton" style={{ height: 120 }} />
            ) : (data?.by_employer.length ?? 0) === 0 ? (
              <div style={{ fontSize: 12.5, color: "#71717A" }}>ยังไม่มีข้อมูล</div>
            ) : (
              data!.by_employer.map((emp) => {
                const pct = Math.max(4, Math.round((emp.monthly_fee / maxEmpMonthly) * 100));
                return (
                  <div key={emp.employer_name}>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "baseline",
                        gap: 8,
                        fontSize: 12.5,
                      }}
                    >
                      <span style={{ fontWeight: 700, color: "#18181B" }}>
                        {emp.employer_name}{" "}
                        <span className="mono-num" style={{ fontWeight: 500, fontSize: 11, color: "#71717A" }}>
                          ({emp.route_count} สาย · {emp.vehicle_count} คัน)
                        </span>
                      </span>
                      <span className="mono-num" style={{ fontWeight: 700, color: "#18181B" }}>
                        ฿{formatMoney(emp.monthly_fee)}
                        {emp.avg_cost_per_km != null && (
                          <FormulaTip
                            title={`ต้นทุนเฉลี่ย ${emp.employer_name} (บาท/กม.)`}
                            formula="ค่าจ้างรวม/เดือน ÷ (ระยะทางรวม/วัน × 30 วัน)"
                            calculation={`฿${formatMoney(emp.monthly_fee)} ÷ (${formatNumber(emp.daily_distance_km)} × 30 กม.) = ฿${formatMoney(emp.avg_cost_per_km)}/กม.`}
                            style={{ marginLeft: 6 }}
                          >
                            <span style={{ color: "#C8102E", fontSize: 11 }}>
                              (฿{formatMoney(emp.avg_cost_per_km)}/กม.)
                            </span>
                          </FormulaTip>
                        )}
                      </span>
                    </div>
                    <div className="bo-progress-track" style={{ height: 6 }}>
                      <div
                        className="bo-progress-fill"
                        style={{ width: `${pct}%`, background: "#C8102E" }}
                      />
                    </div>
                    {(emp.total_cargo_volume_m3 > 0 || emp.est_monthly_fuel_liters > 0) && (
                      <div
                        className="mono-num"
                        style={{
                          marginTop: 3,
                          fontSize: 10.5,
                          color: "#71717A",
                          display: "flex",
                          justifyContent: "space-between",
                          gap: 8,
                          flexWrap: "wrap",
                        }}
                      >
                        <FormulaTip
                          title={`ต้นทุนต่อปริมาตรบรรทุก (${emp.employer_name})`}
                          formula="ค่าจ้างรวม/เดือน (สายที่มีปริมาตร) ÷ ปริมาตรบรรทุกรวม (ลบ.ม.)"
                          calculation={
                            emp.avg_cost_per_m3_month != null
                              ? `ปริมาตรรวม ${formatNumber(emp.total_cargo_volume_m3)} ลบ.ม. → เฉลี่ย ฿${formatMoney(emp.avg_cost_per_m3_month)}/ลบ.ม./เดือน`
                              : `ปริมาตรรวม ${formatNumber(emp.total_cargo_volume_m3)} ลบ.ม.`
                          }
                        >
                          <span>
                            ปริมาตรรวม {formatNumber(emp.total_cargo_volume_m3)} ลบ.ม.
                            {emp.avg_cost_per_m3_month != null
                              ? ` · ฿${formatMoney(emp.avg_cost_per_m3_month)}/ลบ.ม.`
                              : ""}
                          </span>
                        </FormulaTip>
                        <FormulaTip
                          title={`ประมาณการน้ำมันดีเซล B20 (${emp.employer_name})`}
                          formula={[
                            "ปริมาณน้ำมัน/เดือน = Σ(ระยะทาง/เดือน ÷ อัตราสิ้นเปลือง)",
                            "ค่าน้ำมัน/เดือน = ปริมาณน้ำมัน × ราคาน้ำมันดีเซล B20",
                          ]}
                          calculation={
                            dieselPrice > 0 && emp.est_monthly_fuel_liters > 0
                              ? `${formatNumber(emp.est_monthly_fuel_liters)} ลิตร × ฿${dieselPrice.toFixed(2)} = ฿${formatMoney(emp.est_monthly_fuel_liters * dieselPrice)}/เดือน`
                              : `${formatNumber(emp.est_monthly_fuel_liters)} ลิตร/เดือน`
                          }
                        >
                          <span>
                            ดีเซล B20 ~{formatNumber(emp.est_monthly_fuel_liters)} ลิตร/ด.
                            {dieselPrice > 0 && emp.est_monthly_fuel_liters > 0
                              ? ` (฿${formatMoney(emp.est_monthly_fuel_liters * dieselPrice)})`
                              : ""}
                          </span>
                        </FormulaTip>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>

        <section
          style={{
            background: "#FFFFFF",
            border: "1px solid #D6D3CE",
            borderRadius: 2,
            overflow: "hidden",
          }}
        >
          <div
            style={{
              padding: "10px 14px",
              background: "#FAF9F6",
              borderBottom: "1px solid #D6D3CE",
              fontSize: 13,
              fontWeight: 700,
              color: "#18181B",
            }}
          >
            สัดส่วนงบประมาณแยกตามคู่ค้า (Top 8)
          </div>
          <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 11 }}>
            {loading ? (
              <div className="bo-skeleton" style={{ height: 120 }} />
            ) : (data?.by_vendor.length ?? 0) === 0 ? (
              <div style={{ fontSize: 12.5, color: "#71717A" }}>ยังไม่มีข้อมูล</div>
            ) : (
              data!.by_vendor.slice(0, 8).map((v) => {
                const pct = Math.max(4, Math.round((v.monthly_fee / maxVendorMonthly) * 100));
                return (
                  <div key={v.vendor_name}>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "baseline",
                        gap: 8,
                        fontSize: 12.5,
                      }}
                    >
                      <span
                        style={{
                          fontWeight: 600,
                          color: "#18181B",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                        title={v.vendor_name}
                      >
                        {v.vendor_name}{" "}
                        <span className="mono-num" style={{ fontSize: 11, color: "#71717A" }}>
                          ({v.route_count} สาย)
                        </span>
                      </span>
                      <span className="mono-num" style={{ fontWeight: 700, color: "#18181B", flexShrink: 0 }}>
                        ฿{formatMoney(v.monthly_fee)}
                      </span>
                    </div>
                    <div className="bo-progress-track" style={{ height: 6 }}>
                      <div
                        className="bo-progress-fill"
                        style={{ width: `${pct}%`, background: "#18181B" }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>

      {/* 4. Detailed Cost/km & Renewal Action Ledger Table */}
      <div
        style={{
          background: "#FFFFFF",
          border: "1px solid #D6D3CE",
          borderRadius: 2,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            padding: "10px 14px",
            background: "#FAF9F6",
            borderBottom: "1px solid #D6D3CE",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <span style={{ fontSize: 13, fontWeight: 700, color: "#18181B" }}>
            ตารางวิเคราะห์ต้นทุนต่อกิโลเมตรและแผนต่อสัญญารายเส้นทาง ({filteredRoutes.length} รายการ)
          </span>
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            <button
              type="button"
              className={`bo-seg-btn ${tierFilter === "ALL" ? "is-active" : ""}`}
              onClick={() => setTierFilter("ALL")}
            >
              ทั้งหมด
            </button>
            <button
              type="button"
              className={`bo-seg-btn ${tierFilter === "ACTION_REQUIRED" ? "is-active-red" : ""}`}
              onClick={() => setTierFilter("ACTION_REQUIRED")}
            >
              ต้องวางแผนต่อ (≤ 180 วัน)
            </button>
          </div>
        </div>

        <div className="bo-scroll" style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
            <thead>
              <tr
                style={{
                  background: "#F7F6F2",
                  borderBottom: "1px solid #D6D3CE",
                  textAlign: "left",
                  color: "#52525B",
                  fontSize: 11.5,
                }}
              >
                <th style={{ padding: "9px 10px", width: 68 }}>
                  <button
                    type="button"
                    onClick={() => toggleSort("route_code")}
                    style={{
                      border: "none",
                      background: "transparent",
                      padding: 0,
                      font: "inherit",
                      fontWeight: 700,
                      color: "inherit",
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                    }}
                  >
                    <span>รหัส</span>
                    {renderSortIcon("route_code")}
                  </button>
                </th>
                <th style={{ padding: "9px 10px", minWidth: 200 }}>เส้นทาง / คู่ค้า</th>
                <th style={{ padding: "9px 10px", minWidth: 115 }}>ผู้ว่าจ้าง</th>
                <th style={{ padding: "9px 10px", whiteSpace: "nowrap" }}>
                  <button
                    type="button"
                    onClick={() => toggleSort("days_remaining")}
                    style={{
                      border: "none",
                      background: "transparent",
                      padding: 0,
                      font: "inherit",
                      fontWeight: 700,
                      color: "inherit",
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                    }}
                  >
                    <span>วันสิ้นสุด / คงเหลือ</span>
                    {renderSortIcon("days_remaining")}
                  </button>
                </th>
                <th style={{ padding: "9px 10px", textAlign: "center" }}>ระยะติดตาม</th>
                <th style={{ padding: "9px 10px", textAlign: "right", whiteSpace: "nowrap" }}>
                  <button
                    type="button"
                    onClick={() => toggleSort("monthly_fee")}
                    style={{
                      border: "none",
                      background: "transparent",
                      padding: 0,
                      font: "inherit",
                      fontWeight: 700,
                      color: "inherit",
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                    }}
                  >
                    <span>ค่าจ้าง/เดือน</span>
                    {renderSortIcon("monthly_fee")}
                  </button>
                </th>
                <th style={{ padding: "9px 10px", textAlign: "right", whiteSpace: "nowrap" }}>
                  <FormulaTip
                    title="เปรียบเทียบค่าจ้างกับสัญญาเดิม (%)"
                    formula="((ค่าจ้างปัจจุบัน − ค่าจ้างสัญญาเดิม) ÷ ค่าจ้างสัญญาเดิม) × 100"
                    note="เทียบกับสัญญาก่อนหน้าล่าสุดของเส้นทางเดียวกัน"
                  >
                    <span>เทียบสัญญาเดิม</span>
                  </FormulaTip>
                </th>
                <th style={{ padding: "9px 10px", textAlign: "right", whiteSpace: "nowrap" }}>
                  <FormulaTip
                    title="ระยะทางเดินรถต่อเดือน"
                    formula="ระยะทางไป-กลับ/วัน × 30 วัน"
                  >
                    <span>ระยะทาง/เดือน</span>
                  </FormulaTip>
                </th>
                <th style={{ padding: "9px 10px", whiteSpace: "nowrap" }}>
                  <FormulaTip
                    title="ขนาดรถ / ปริมาตรบรรทุก / อัตราสิ้นเปลือง"
                    formula={[
                      "ปริมาตรรวม = Σ(ปริมาตรบรรทุกขั้นต่ำตามระเบียบ ของรถทุกคันในสัญญา)",
                      "อัตราสิ้นเปลือง = ค่าเฉลี่ยอัตราสิ้นเปลืองเส้นทางปกติ (กม./ลิตร)",
                    ]}
                  >
                    <span>ขนาดรถ / ปริมาตร</span>
                  </FormulaTip>
                </th>
                <th style={{ padding: "9px 10px", textAlign: "right", whiteSpace: "nowrap" }}>
                  <FormulaTip
                    title="ต้นทุนต่อกิโลเมตร (บาท/กม.)"
                    formula="ค่าจ้าง/เดือน ÷ ระยะทาง/เดือน"
                    note="ตัวเลขสีแดงหมายถึงสูงกว่าค่าเฉลี่ยทั้งภูมิภาคเกิน 25%"
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort("cost_per_km")}
                      style={{
                        border: "none",
                        background: "transparent",
                        padding: 0,
                        font: "inherit",
                        fontWeight: 700,
                        color: "#C8102E",
                        cursor: "pointer",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                      }}
                    >
                      <span>ต้นทุน/กม.</span>
                      {renderSortIcon("cost_per_km")}
                    </button>
                  </FormulaTip>
                </th>
                <th style={{ padding: "9px 10px", textAlign: "right", whiteSpace: "nowrap" }}>
                  <FormulaTip
                    title="ต้นทุนต่อปริมาตรบรรทุก"
                    formula={[
                      "บรรทัดบน: ค่าจ้าง/เดือน ÷ ปริมาตรบรรทุกรวม (฿/ลบ.ม./เดือน)",
                      "บรรทัดล่าง: ค่าจ้าง/เดือน ÷ (ระยะทาง/เดือน × ปริมาตรบรรทุก) (฿/กม.·ลบ.ม.)",
                    ]}
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort("cost_per_m3_month")}
                      style={{
                        border: "none",
                        background: "transparent",
                        padding: 0,
                        font: "inherit",
                        fontWeight: 700,
                        color: "inherit",
                        cursor: "pointer",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                      }}
                    >
                      <span>ต้นทุน/ลบ.ม.</span>
                      {renderSortIcon("cost_per_m3_month")}
                    </button>
                  </FormulaTip>
                </th>
                <th style={{ padding: "9px 10px", textAlign: "right", whiteSpace: "nowrap" }}>
                  <FormulaTip
                    title="ประมาณการใช้น้ำมันดีเซล B20 / เดือน"
                    formula={[
                      "ปริมาณน้ำมัน (ลิตร/ด.) = ระยะทาง/เดือน ÷ อัตราสิ้นเปลืองเฉลี่ย",
                      "ค่าน้ำมัน (฿/ด.) = ปริมาณน้ำมัน × ราคาน้ำมันดีเซล B20",
                      "สัดส่วน (%) = (ค่าน้ำมัน ÷ ค่าจ้าง/เดือน) × 100",
                    ]}
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort("est_monthly_fuel_liters")}
                      style={{
                        border: "none",
                        background: "transparent",
                        padding: 0,
                        font: "inherit",
                        fontWeight: 700,
                        color: "inherit",
                        cursor: "pointer",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                      }}
                    >
                      <span>ดีเซล B20 / เดือน</span>
                      {renderSortIcon("est_monthly_fuel_liters")}
                    </button>
                  </FormulaTip>
                </th>
                <th style={{ padding: "9px 10px", textAlign: "center", width: 52 }}>จัดการ</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i} style={{ borderBottom: "1px solid #E7E5E0" }}>
                    <td colSpan={13} style={{ padding: 10 }}>
                      <div className="bo-skeleton" style={{ height: 18 }} />
                    </td>
                  </tr>
                ))
              ) : filteredRoutes.length === 0 ? (
                <tr>
                  <td colSpan={13} style={{ padding: 28, textAlign: "center", color: "#71717A" }}>
                    ไม่พบรายการในกลุ่มที่เลือก
                  </td>
                </tr>
              ) : (
                filteredRoutes.map((r) => {
                  const meta = TIER_META[r.renewal_tier];
                  const aboveAvg =
                    r.cost_per_km != null &&
                    ov?.avg_cost_per_km != null &&
                    r.cost_per_km > ov.avg_cost_per_km * 1.25;
                  const estFuelCost =
                    r.est_monthly_fuel_liters != null && dieselPrice > 0
                      ? r.est_monthly_fuel_liters * dieselPrice
                      : null;
                  const fuelSharePct =
                    estFuelCost != null && r.monthly_fee && r.monthly_fee > 0
                      ? (estFuelCost / r.monthly_fee) * 100
                      : null;
                  return (
                    <tr key={r.route_id} className="bo-ledger-row" style={{ cursor: "default" }}>
                      <td className="mono-num" style={{ padding: "9px 10px", fontWeight: 700, color: "#C8102E" }}>
                        {r.route_code}
                      </td>
                      <td style={{ padding: "9px 10px" }}>
                        <div style={{ fontWeight: 700, color: "#18181B" }}>{r.route_name}</div>
                        <div style={{ fontSize: 11, color: "#71717A" }}>
                          {r.vendor_name ?? "ยังไม่มีคู่ค้า"}
                          {r.contract_number ? ` · ${r.contract_number}` : ""}
                        </div>
                      </td>
                      <td style={{ padding: "9px 10px", color: "#18181B" }}>
                        {r.employer_name ?? "-"}
                      </td>
                      <td className="mono-num" style={{ padding: "9px 10px", whiteSpace: "nowrap" }}>
                        {r.end_date ? (
                          <div>
                            <div>{formatDateThaiShort(r.end_date)}</div>
                            <div
                              style={{
                                fontSize: 10.5,
                                fontWeight: 700,
                                color:
                                  (r.days_remaining ?? 0) < 0
                                    ? "#991B1B"
                                    : (r.days_remaining ?? 999) <= 90
                                    ? "#92400E"
                                    : "#52525B",
                              }}
                            >
                              {r.days_remaining !== null
                                ? r.days_remaining < 0
                                  ? `เกินกำหนด ${Math.abs(r.days_remaining)} วัน`
                                  : `เหลือ ${r.days_remaining} วัน`
                                : "-"}
                            </div>
                          </div>
                        ) : (
                          <span style={{ color: "#A1A1AA" }}>-</span>
                        )}
                      </td>
                      <td style={{ padding: "9px 10px", textAlign: "center", whiteSpace: "nowrap" }}>
                        <span
                          className="badge"
                          style={{
                            background: meta.bg,
                            color: meta.color,
                            borderColor: meta.border,
                          }}
                          title={meta.hint}
                        >
                          {meta.label}
                        </span>
                      </td>
                      <td className="mono-num" style={{ padding: "9px 10px", textAlign: "right", fontWeight: 700 }}>
                        {r.monthly_fee != null ? `฿${formatMoney(r.monthly_fee)}` : "-"}
                      </td>
                      <td className="mono-num" style={{ padding: "9px 10px", textAlign: "right", whiteSpace: "nowrap" }}>
                        {r.fee_change_pct != null ? (
                          <FormulaTip
                            title={`การเปลี่ยนแปลงค่าจ้างเทียบสัญญาเดิม [${r.route_code}]`}
                            formula="((ค่าจ้างปัจจุบัน − ค่าจ้างสัญญาเดิม) ÷ ค่าจ้างสัญญาเดิม) × 100"
                            calculation={`((฿${formatMoney(r.monthly_fee)} − ฿${formatMoney(r.prev_monthly_fee)}) ÷ ฿${formatMoney(r.prev_monthly_fee)}) × 100 = ${r.fee_change_pct > 0 ? "+" : ""}${r.fee_change_pct.toFixed(1)}%`}
                          >
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 3,
                                fontWeight: 700,
                                color:
                                  r.fee_change_pct > 0
                                    ? "#991B1B"
                                    : r.fee_change_pct < 0
                                    ? "#065F46"
                                    : "#52525B",
                              }}
                            >
                              {r.fee_change_pct > 0 ? (
                                <TrendingUp size={12} />
                              ) : r.fee_change_pct < 0 ? (
                                <TrendingDown size={12} />
                              ) : null}
                              {r.fee_change_pct > 0 ? "+" : ""}
                              {r.fee_change_pct.toFixed(1)}%
                            </span>
                          </FormulaTip>
                        ) : (
                          <span style={{ color: "#A1A1AA" }}>-</span>
                        )}
                      </td>
                      <td className="mono-num" style={{ padding: "9px 10px", textAlign: "right", color: "#52525B" }}>
                        {r.monthly_distance_km != null ? (
                          <FormulaTip
                            title={`ระยะทางเดินรถต่อเดือน [${r.route_code}]`}
                            formula="ระยะทางไป-กลับ/วัน × 30 วัน"
                            calculation={`${formatNumber(r.daily_distance_km)} กม./วัน × 30 วัน = ${formatNumber(r.monthly_distance_km)} กม./เดือน`}
                          >
                            <span>{formatNumber(r.monthly_distance_km)} กม.</span>
                          </FormulaTip>
                        ) : (
                          "-"
                        )}
                      </td>
                      <td style={{ padding: "9px 10px", whiteSpace: "nowrap" }}>
                        {r.total_cargo_volume_m3 != null || (r.vehicle_types && r.vehicle_types.length > 0) ? (
                          <div>
                            <div style={{ fontSize: 11.5, fontWeight: 600, color: "#18181B" }}>
                              {r.vehicle_types && r.vehicle_types.length > 0
                                ? Array.from(new Set(r.vehicle_types)).join(", ")
                                : "-"}
                            </div>
                            <div className="mono-num" style={{ fontSize: 10.5, color: "#52525B" }}>
                              {r.total_cargo_volume_m3 != null
                                ? `${r.total_cargo_volume_m3.toFixed(2)} ลบ.ม.`
                                : "-"}
                              {r.avg_fuel_km_per_l != null
                                ? ` · ${r.avg_fuel_km_per_l} กม./ลิตร`
                                : ""}
                            </div>
                          </div>
                        ) : (
                          <span style={{ color: "#A1A1AA" }}>-</span>
                        )}
                      </td>
                      <td
                        className="mono-num"
                        style={{
                          padding: "9px 10px",
                          textAlign: "right",
                          fontWeight: 700,
                          color: aboveAvg ? "#C8102E" : "#18181B",
                        }}
                      >
                        {r.cost_per_km != null ? (
                          <FormulaTip
                            title={`ต้นทุนต่อกิโลเมตร [${r.route_code}]`}
                            formula="ค่าจ้าง/เดือน ÷ ระยะทาง/เดือน"
                            calculation={`฿${formatMoney(r.monthly_fee)} ÷ ${formatNumber(r.monthly_distance_km)} กม. = ฿${formatMoney(r.cost_per_km)}/กม.`}
                            note={
                              aboveAvg && ov?.avg_cost_per_km != null
                                ? `สูงกว่าค่าเฉลี่ยภูมิภาค (฿${formatMoney(ov.avg_cost_per_km)}/กม.) เกิน 25%`
                                : undefined
                            }
                          >
                            <span>฿{formatMoney(r.cost_per_km)}</span>
                          </FormulaTip>
                        ) : (
                          "-"
                        )}
                      </td>
                      <td className="mono-num" style={{ padding: "9px 10px", textAlign: "right", whiteSpace: "nowrap" }}>
                        {r.cost_per_m3_month != null ? (
                          <FormulaTip
                            title={`ต้นทุนต่อปริมาตรบรรทุก [${r.route_code}]`}
                            formula={[
                              "บาท/ลบ.ม./เดือน = ค่าจ้าง/เดือน ÷ ปริมาตรบรรทุกรวม",
                              "บาท/กม.·ลบ.ม. = ค่าจ้าง/เดือน ÷ (ระยะทาง/เดือน × ปริมาตรบรรทุก)",
                            ]}
                            calculation={[
                              `฿${formatMoney(r.monthly_fee)} ÷ ${r.total_cargo_volume_m3?.toFixed(2)} ลบ.ม. = ฿${formatMoney(r.cost_per_m3_month)}/ลบ.ม./ด.`,
                              ...(r.cost_per_km_m3 != null && r.monthly_distance_km != null
                                ? [
                                    `฿${formatMoney(r.monthly_fee)} ÷ (${formatNumber(r.monthly_distance_km)} กม. × ${r.total_cargo_volume_m3?.toFixed(2)} ลบ.ม.) = ฿${formatMoney(r.cost_per_km_m3)}/กม.·ลบ.ม.`,
                                  ]
                                : []),
                            ]}
                            note="อ้างอิงปริมาตรบรรทุกขั้นต่ำตามระเบียบ"
                          >
                            <div style={{ textAlign: "right" }}>
                              <div style={{ fontWeight: 700, color: "#18181B" }}>
                                ฿{formatMoney(r.cost_per_m3_month)}
                              </div>
                              {r.cost_per_km_m3 != null && (
                                <div style={{ fontSize: 10.5, color: "#71717A" }}>
                                  ฿{formatMoney(r.cost_per_km_m3)}/กม.·ลบ.ม.
                                </div>
                              )}
                            </div>
                          </FormulaTip>
                        ) : (
                          <span style={{ color: "#A1A1AA" }}>-</span>
                        )}
                      </td>
                      <td className="mono-num" style={{ padding: "9px 10px", textAlign: "right", whiteSpace: "nowrap" }}>
                        {r.est_monthly_fuel_liters != null ? (
                          <FormulaTip
                            title={`ประมาณการน้ำมันดีเซล B20 [${r.route_code}]`}
                            formula={[
                              "ปริมาณน้ำมัน = ระยะทาง/เดือน ÷ อัตราสิ้นเปลืองเฉลี่ย",
                              "ค่าน้ำมัน = ปริมาณน้ำมัน × ราคาน้ำมันดีเซล B20",
                              "สัดส่วน (%) = (ค่าน้ำมัน ÷ ค่าจ้าง/เดือน) × 100",
                            ]}
                            calculation={[
                              `${formatNumber(r.monthly_distance_km)} กม. ÷ ${r.avg_fuel_km_per_l} กม./ลิตร = ${formatNumber(r.est_monthly_fuel_liters)} ลิตร/ด.`,
                              ...(estFuelCost != null
                                ? [
                                    `${formatNumber(r.est_monthly_fuel_liters)} ลิตร × ฿${dieselPrice.toFixed(2)} = ฿${formatMoney(estFuelCost)}/ด.`,
                                  ]
                                : []),
                              ...(fuelSharePct != null && estFuelCost != null
                                ? [
                                    `฿${formatMoney(estFuelCost)} ÷ ฿${formatMoney(r.monthly_fee)} × 100 = ${fuelSharePct.toFixed(1)}%`,
                                  ]
                                : []),
                            ]}
                            note="อ้างอิงอัตราสิ้นเปลืองเส้นทางปกติ"
                          >
                            <div style={{ textAlign: "right" }}>
                              <div style={{ fontWeight: 700, color: "#18181B" }}>
                                {formatNumber(r.est_monthly_fuel_liters)} ลิตร
                              </div>
                              {estFuelCost != null && (
                                <div
                                  style={{
                                    fontSize: 10.5,
                                    color:
                                      fuelSharePct != null && fuelSharePct > 45
                                        ? "#991B1B"
                                        : "#71717A",
                                  }}
                                >
                                  ฿{formatMoney(estFuelCost)}
                                  {fuelSharePct != null
                                    ? ` (${fuelSharePct.toFixed(1)}%)`
                                    : ""}
                                </div>
                              )}
                            </div>
                          </FormulaTip>
                        ) : (
                          <span style={{ color: "#A1A1AA" }}>-</span>
                        )}
                      </td>
                      <td style={{ padding: "9px 10px", textAlign: "center" }}>
                        <Link
                          to={`/backoffice/routes?routeId=${r.route_id}`}
                          className="bo-icon-btn"
                          title={`จัดการเส้นทาง ${r.route_code}`}
                        >
                          <ExternalLink size={13} />
                        </Link>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

