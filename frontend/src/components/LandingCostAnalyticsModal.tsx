import { useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  ChevronDown,
  ChevronUp,
  Fuel,
  MapPin,
  RefreshCw,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import { api } from "../api";
import type {
  ActiveRouteMapItem,
  DieselB20PriceResponse,
  FleetAnalyticsResponse,
  RouteAnalyticsItem,
} from "../types";
import {
  buildEmployerFilterOptions,
  formatMoney,
  formatNumber,
} from "../utils/contractCalc";
import { AnalyticsCharts } from "./AnalyticsCharts";
import { FormulaTip } from "./FormulaTip";

interface Props {
  open: boolean;
  mapRoutes: ActiveRouteMapItem[];
  initialEmployer: string;
  onClose: () => void;
  onFocusRouteOnMap: (route: ActiveRouteMapItem) => void;
}

type SortKey =
  | "route_code"
  | "monthly_fee"
  | "cost_per_km"
  | "cost_per_m3_month"
  | "est_monthly_fuel_liters";

export function LandingCostAnalyticsModal({
  open,
  mapRoutes,
  initialEmployer,
  onClose,
  onFocusRouteOnMap,
}: Props) {
  const [data, setData] = useState<FleetAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [dieselPriceInput, setDieselPriceInput] = useState("32.20");
  const [fuelMeta, setFuelMeta] = useState<DieselB20PriceResponse | null>(null);
  const [loadingFuel, setLoadingFuel] = useState(false);
  const [fuelPriceEdited, setFuelPriceEdited] = useState(false);

  const [search, setSearch] = useState("");
  const [employerFilter, setEmployerFilter] = useState("ALL");
  const [sortKey, setSortKey] = useState<SortKey>("cost_per_km");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [showCharts, setShowCharts] = useState(true);

  const dieselPrice = useMemo(() => {
    const n = Number(dieselPriceInput);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  }, [dieselPriceInput]);

  const loadAnalytics = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getPublicFleetAnalytics();
      setData(res);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "โหลดข้อมูลวิเคราะห์ต้นทุนไม่สำเร็จ"
      );
    } finally {
      setLoading(false);
    }
  };

  const loadDieselB20Price = async (refresh = false) => {
    setLoadingFuel(true);
    try {
      const info = await api.getPublicDieselB20Price(refresh);
      setFuelMeta(info);
      setDieselPriceInput(info.price_thb.toFixed(2));
      setFuelPriceEdited(false);
    } catch {
      // Keep fallback price silently
    } finally {
      setLoadingFuel(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setEmployerFilter(initialEmployer || "ALL");
    if (!data) {
      void loadAnalytics();
    }
    if (!fuelMeta) {
      void loadDieselB20Price(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialEmployer]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const mapRouteByContractId = useMemo(() => {
    const m = new Map<string, ActiveRouteMapItem>();
    for (const r of mapRoutes) {
      m.set(r.contract_id, r);
    }
    return m;
  }, [mapRoutes]);

  const activeRoutesOnly = useMemo<RouteAnalyticsItem[]>(() => {
    if (!data) return [];
    return data.route_metrics.filter((r) => Boolean(r.contract_id));
  }, [data]);

  const employerOptions = useMemo(
    () => buildEmployerFilterOptions(activeRoutesOnly),
    [activeRoutesOnly]
  );

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = activeRoutesOnly.filter((r) => {
      if (
        employerFilter !== "ALL" &&
        (r.employer_name ?? "").trim() !== employerFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        r.route_code.toLowerCase().includes(q) ||
        r.route_name.toLowerCase().includes(q) ||
        (r.employer_name ?? "").toLowerCase().includes(q) ||
        (r.vendor_name ?? "").toLowerCase().includes(q) ||
        (r.contract_number ?? "").toLowerCase().includes(q) ||
        (r.vehicle_types ?? []).some((vt) => vt.toLowerCase().includes(q))
      );
    });

    const mul = sortDir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortKey === "cost_per_km") {
        return ((a.cost_per_km ?? -1) - (b.cost_per_km ?? -1)) * mul;
      }
      if (sortKey === "cost_per_m3_month") {
        return ((a.cost_per_m3_month ?? -1) - (b.cost_per_m3_month ?? -1)) * mul;
      }
      if (sortKey === "est_monthly_fuel_liters") {
        return (
          ((a.est_monthly_fuel_liters ?? -1) -
            (b.est_monthly_fuel_liters ?? -1)) *
          mul
        );
      }
      if (sortKey === "monthly_fee") {
        return ((a.monthly_fee ?? -1) - (b.monthly_fee ?? -1)) * mul;
      }
      const na = Number(a.route_code);
      const nb = Number(b.route_code);
      if (!Number.isNaN(na) && !Number.isNaN(nb)) return (na - nb) * mul;
      return a.route_code.localeCompare(b.route_code, "th") * mul;
    });
  }, [activeRoutesOnly, employerFilter, search, sortKey, sortDir]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(key === "route_code" ? "asc" : "desc");
    }
  };

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) {
      return <ArrowUpDown size={11} style={{ opacity: 0.45 }} />;
    }
    return sortDir === "asc" ? (
      <ArrowUp size={11} color="#C8102E" />
    ) : (
      <ArrowDown size={11} color="#C8102E" />
    );
  };

  if (!open) return null;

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
    <div
      role="dialog"
      aria-modal="true"
      aria-label="วิเคราะห์ต้นทุนแต่ละเส้นทาง"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 62,
        width: "100vw",
        height: "100vh",
        background: "#F7F6F2",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
      }}
    >
      <div className="airmail-stripe" style={{ flexShrink: 0 }} />

      {/* Top Header */}
      <div
        style={{
          padding: "11px 18px",
          background: "#FFFFFF",
          borderBottom: "1px solid #D6D3CE",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 12,
          flexWrap: "wrap",
          flexShrink: 0,
        }}
      >
        <div>
          <div
            className="mono-num"
            style={{
              fontSize: 10.5,
              fontWeight: 700,
              color: "#C8102E",
              letterSpacing: "0.06em",
            }}
          >
            ROUTE COST ANALYTICS · FLEET EFFICIENCY &amp; DIESEL B20 LEDGER
          </div>
          <h2
            style={{
              margin: "2px 0 0",
              fontSize: 19,
              fontWeight: 700,
              color: "#18181B",
              display: "flex",
              alignItems: "center",
              gap: 8,
            }}
          >
            <BarChart3 size={18} color="#C8102E" />
            <span>วิเคราะห์ต้นทุนแต่ละเส้นทาง</span>
          </h2>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {/* Live Diesel B20 Control */}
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
                : "ราคาน้ำมันดีเซล B20 ปัจจุบัน"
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
                width: 68,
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
            onClick={() => setShowCharts((v) => !v)}
          >
            {showCharts ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            <span>{showCharts ? "ซ่อนกราฟ (6 ชุด)" : "แสดงกราฟ (6 ชุด)"}</span>
          </button>

          <button
            type="button"
            className="bo-btn bo-btn-sm"
            onClick={() => {
              void loadAnalytics();
              void loadDieselB20Price(true);
            }}
            disabled={loading || loadingFuel}
          >
            <RefreshCw size={13} />
            <span>รีเฟรช</span>
          </button>

          <button
            type="button"
            className="bo-btn bo-btn-sm"
            style={{
              background: "#18181B",
              borderColor: "#18181B",
              color: "#FFFFFF",
            }}
            onClick={onClose}
          >
            <X size={14} />
            <span>ปิดหน้าต่าง</span>
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div
        className="bo-scroll bo-protected-surface"
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          overscrollBehavior: "contain",
          padding: "14px 18px 22px",
        }}
      >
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

        {/* Executive KPI Strip */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
            gap: 1,
            background: "#D6D3CE",
            border: "1px solid #D6D3CE",
            borderTop: "3px solid #C8102E",
            marginBottom: 16,
          }}
        >
          <div style={{ background: "#FFFFFF", padding: "12px 15px" }}>
            <div style={{ fontSize: 11.5, color: "#52525B", fontWeight: 600 }}>
              ต้นทุนเฉลี่ยทั้งภูมิภาค (บาท / กม.)
            </div>
            <div className="mono-num" style={{ fontSize: 21, fontWeight: 700, color: "#C8102E", marginTop: 3 }}>
              <FormulaTip
                title="ต้นทุนเฉลี่ยทั้งภูมิภาค (บาท/กม.)"
                formula="ค่าจ้างรวม/เดือน ÷ ระยะทางเดินรถรวม/เดือน"
                calculation={
                  ov
                    ? `฿${formatMoney(ov.total_monthly_fee)} ÷ ${formatNumber(ov.total_monthly_km)} กม. = ฿${formatMoney(ov.avg_cost_per_km)}/กม.`
                    : undefined
                }
              >
                <span>
                  {ov?.avg_cost_per_km != null ? `฿${formatMoney(ov.avg_cost_per_km)}` : "-"}
                  <span style={{ fontSize: 11.5, fontWeight: 500, color: "#52525B" }}> /กม.</span>
                </span>
              </FormulaTip>
            </div>
            <div className="mono-num" style={{ fontSize: 11, color: "#71717A", marginTop: 2 }}>
              ต่ำสุด ฿{formatMoney(ov?.min_cost_per_km)} · สูงสุด ฿{formatMoney(ov?.max_cost_per_km)}
            </div>
          </div>

          <div style={{ background: "#FFFFFF", padding: "12px 15px" }}>
            <div style={{ fontSize: 11.5, color: "#52525B", fontWeight: 600 }}>
              ต้นทุนต่อปริมาตรบรรทุก (ตามระเบียบ)
            </div>
            <div className="mono-num" style={{ fontSize: 21, fontWeight: 700, color: "#18181B", marginTop: 3 }}>
              <FormulaTip
                title="ต้นทุนต่อปริมาตรบรรทุก"
                formula="ค่าจ้างรวม/เดือน ÷ ปริมาตรบรรทุกรวม (ลบ.ม.)"
                calculation={
                  ov && ov.total_cargo_volume_m3 > 0
                    ? `ปริมาตรรวม ${formatNumber(ov.total_cargo_volume_m3)} ลบ.ม. · เฉลี่ย ฿${formatMoney(ov.avg_cost_per_m3_month)}/ลบ.ม./ด.`
                    : undefined
                }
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

          <div style={{ background: "#FFFFFF", padding: "12px 15px" }}>
            <div style={{ fontSize: 11.5, color: "#52525B", fontWeight: 600 }}>
              ประมาณการค่าน้ำมันดีเซล B20 / เดือน
            </div>
            <div className="mono-num" style={{ fontSize: 21, fontWeight: 700, color: "#18181B", marginTop: 3 }}>
              <FormulaTip
                title="ประมาณการค่าน้ำมันดีเซล B20 / เดือน"
                formula={[
                  "น้ำมัน/เดือน = Σ(ระยะทาง/เดือน ÷ อัตราสิ้นเปลือง)",
                  "ค่าน้ำมัน/เดือน = ปริมาณน้ำมัน × ราคาน้ำมันดีเซล B20",
                ]}
                calculation={
                  ov && ov.total_est_monthly_fuel_liters > 0
                    ? `${formatNumber(ov.total_est_monthly_fuel_liters)} ลิตร × ฿${dieselPrice.toFixed(2)} = ฿${formatMoney(totalEstFuelCost)}`
                    : undefined
                }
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
              {formatNumber(ov?.total_est_monthly_fuel_liters)} ลิตร/ด.
              {ov?.avg_fuel_km_per_l != null
                ? ` · เฉลี่ย ${ov.avg_fuel_km_per_l.toFixed(2)} กม./ลิตร`
                : ""}
            </div>
          </div>

          <div style={{ background: "#FFFFFF", padding: "12px 15px" }}>
            <div style={{ fontSize: 11.5, color: "#52525B", fontWeight: 600 }}>
              งบประมาณค่าจ้างรวม / เดือน
            </div>
            <div className="mono-num" style={{ fontSize: 21, fontWeight: 700, color: "#18181B", marginTop: 3 }}>
              ฿{formatMoney(ov?.total_monthly_fee)}
            </div>
            <div className="mono-num" style={{ fontSize: 11, color: "#71717A", marginTop: 2 }}>
              ตลอดสัญญารวม ฿{formatMoney(ov?.total_contract_fee)}
            </div>
          </div>

          <div style={{ background: "#FFFFFF", padding: "12px 15px" }}>
            <div style={{ fontSize: 11.5, color: "#52525B", fontWeight: 600 }}>
              ระยะทางเดินรถรวม &amp; จำนวนรถ
            </div>
            <div className="mono-num" style={{ fontSize: 21, fontWeight: 700, color: "#18181B", marginTop: 3 }}>
              {formatNumber(ov?.total_daily_km)}{" "}
              <span style={{ fontSize: 11.5, fontWeight: 500, color: "#52525B" }}>กม./วัน</span>
            </div>
            <div className="mono-num" style={{ fontSize: 11, color: "#71717A", marginTop: 2 }}>
              {formatNumber(ov?.total_monthly_km)} กม./เดือน · {ov?.total_vehicles ?? 0} คัน ({ov?.active_contracts ?? 0} สาย)
            </div>
          </div>
        </div>

        {/* Executive Visual Charts (01-06) */}
        {showCharts && (
          <AnalyticsCharts
            routes={data?.route_metrics ?? []}
            vendors={data?.by_vendor ?? []}
            overview={ov}
            dieselPrice={dieselPrice}
            loading={loading}
          />
        )}

        {/* Per-Route Cost Analysis Table */}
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
              gap: 10,
              flexWrap: "wrap",
            }}
          >
            <span style={{ fontSize: 13.5, fontWeight: 700, color: "#18181B" }}>
              ตารางวิเคราะห์ต้นทุนรายเส้นทาง ({filteredAndSorted.length} จาก {activeRoutesOnly.length} เส้นทาง)
            </span>

            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <div style={{ position: "relative", minWidth: 230 }}>
                <Search
                  size={13}
                  color="#71717A"
                  style={{ position: "absolute", left: 9, top: 9 }}
                />
                <input
                  className="bo-input"
                  style={{ height: 31, paddingLeft: 28, fontSize: 12 }}
                  placeholder="ค้นหารหัส, เส้นทาง, ผู้ว่าจ้าง, คู่ค้า, ขนาดรถ..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>

              <select
                className="bo-select"
                style={{ height: 31, width: "auto", minWidth: 165, fontSize: 12 }}
                value={employerFilter}
                onChange={(e) => setEmployerFilter(e.target.value)}
              >
                <option value="ALL">ผู้ว่าจ้าง: ทั้งหมด ({activeRoutesOnly.length})</option>
                {employerOptions.map((opt) => (
                  <option key={opt.name} value={opt.name}>
                    {opt.name} ({opt.count})
                  </option>
                ))}
              </select>

              {(search || employerFilter !== "ALL") && (
                <button
                  type="button"
                  className="bo-btn bo-btn-sm"
                  onClick={() => {
                    setSearch("");
                    setEmployerFilter("ALL");
                  }}
                >
                  <RotateCcw size={12} />
                  <span>ล้างตัวกรอง</span>
                </button>
              )}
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
                  <th style={{ padding: "9px 10px", width: 64 }}>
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
                  <th style={{ padding: "9px 10px", minWidth: 210 }}>เส้นทาง / คู่ค้า</th>
                  <th style={{ padding: "9px 10px", minWidth: 110 }}>ผู้ว่าจ้าง</th>
                  <th style={{ padding: "9px 10px", whiteSpace: "nowrap" }}>ขนาดรถ / ปริมาตร</th>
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
                    ระยะทาง/เดือน
                  </th>
                  <th style={{ padding: "9px 10px", textAlign: "right", whiteSpace: "nowrap" }}>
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
                  </th>
                  <th style={{ padding: "9px 10px", textAlign: "right", whiteSpace: "nowrap" }}>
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
                  </th>
                  <th style={{ padding: "9px 10px", textAlign: "right", whiteSpace: "nowrap" }}>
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
                  </th>
                  <th style={{ padding: "9px 10px", textAlign: "center", width: 84 }}>แผนที่</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  Array.from({ length: 6 }).map((_, i) => (
                    <tr key={i} style={{ borderBottom: "1px solid #E7E5E0" }}>
                      <td colSpan={10} style={{ padding: 10 }}>
                        <div className="bo-skeleton" style={{ height: 18 }} />
                      </td>
                    </tr>
                  ))
                ) : filteredAndSorted.length === 0 ? (
                  <tr>
                    <td colSpan={10} style={{ padding: 28, textAlign: "center", color: "#71717A" }}>
                      ไม่พบเส้นทางที่ตรงกับเงื่อนไขการค้นหา
                    </td>
                  </tr>
                ) : (
                  filteredAndSorted.map((r) => {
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
                    const mapItem = r.contract_id
                      ? mapRouteByContractId.get(r.contract_id)
                      : undefined;

                    return (
                      <tr key={r.route_id} className="bo-ledger-row" style={{ cursor: "default" }}>
                        <td className="mono-num" style={{ padding: "9px 10px", fontWeight: 700, color: "#C8102E" }}>
                          {r.route_code}
                        </td>
                        <td style={{ padding: "9px 10px" }}>
                          <div style={{ fontWeight: 700, color: "#18181B" }}>{r.route_name}</div>
                          <div style={{ fontSize: 11, color: "#71717A" }}>
                            {r.vendor_name ?? "-"}
                            {r.contract_number ? ` · ${r.contract_number}` : ""}
                          </div>
                        </td>
                        <td style={{ padding: "9px 10px", color: "#18181B", whiteSpace: "nowrap" }}>
                          {r.employer_name ?? "-"}
                        </td>
                        <td style={{ padding: "9px 10px", whiteSpace: "nowrap" }}>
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
                        </td>
                        <td className="mono-num" style={{ padding: "9px 10px", textAlign: "right", fontWeight: 700 }}>
                          {r.monthly_fee != null ? `฿${formatMoney(r.monthly_fee)}` : "-"}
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
                              formula="ค่าจ้าง/เดือน ÷ ปริมาตรบรรทุกรวม"
                              calculation={`฿${formatMoney(r.monthly_fee)} ÷ ${r.total_cargo_volume_m3?.toFixed(2)} ลบ.ม. = ฿${formatMoney(r.cost_per_m3_month)}/ลบ.ม./ด.`}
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
                                "ปริมาณน้ำมัน = ระยะทาง/เดือน ÷ อัตราสิ้นเปลือง",
                                "ค่าน้ำมัน = ปริมาณน้ำมัน × ราคาน้ำมันดีเซล B20",
                              ]}
                              calculation={[
                                `${formatNumber(r.monthly_distance_km)} กม. ÷ ${r.avg_fuel_km_per_l} กม./ลิตร = ${formatNumber(r.est_monthly_fuel_liters)} ลิตร/ด.`,
                                ...(estFuelCost != null
                                  ? [
                                      `${formatNumber(r.est_monthly_fuel_liters)} ลิตร × ฿${dieselPrice.toFixed(2)} = ฿${formatMoney(estFuelCost)}/ด.`,
                                    ]
                                  : []),
                              ]}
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
                                    {fuelSharePct != null ? ` (${fuelSharePct.toFixed(1)}%)` : ""}
                                  </div>
                                )}
                              </div>
                            </FormulaTip>
                          ) : (
                            <span style={{ color: "#A1A1AA" }}>-</span>
                          )}
                        </td>
                        <td style={{ padding: "9px 10px", textAlign: "center" }}>
                          {mapItem ? (
                            <button
                              type="button"
                              className="bo-btn bo-btn-sm"
                              style={{ padding: "3px 7px", fontSize: 11 }}
                              onClick={() => onFocusRouteOnMap(mapItem)}
                              title={`แสดงเส้นทาง [${r.route_code}] บนแผนที่ 3D`}
                            >
                              <MapPin size={12} color="#C8102E" />
                              <span>แผนที่</span>
                            </button>
                          ) : (
                            <span style={{ color: "#A1A1AA", fontSize: 11 }}>-</span>
                          )}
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
    </div>
  );
}
