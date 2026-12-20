import { useEffect, useMemo } from "react";
import {
  AlertTriangle,
  Download,
  GitCompareArrows,
  Layers,
  MapPin,
  Truck,
  X,
} from "lucide-react";
import type { ActiveRouteMapItem, RouteAnalyticsItem } from "../types";
import {
  formatDateThaiShort,
  formatMoney,
  formatNumber,
  formatTimeShort,
} from "../utils/contractCalc";
import {
  getRouteCostPerKm,
  getRouteDaysRemaining,
} from "../utils/mapIntelligence";

interface Props {
  open: boolean;
  routes: ActiveRouteMapItem[];
  analyticsByContractId: Map<string, RouteAnalyticsItem>;
  avgCostPerKm: number | null;
  dieselPrice: number;
  routeColorById: Map<string, string>;
  onClose: () => void;
  onRemoveRoute: (contractId: string) => void;
  onFocusRouteOnMap: (route: ActiveRouteMapItem) => void;
}

interface SharedStopRow {
  officeId: string;
  officeCode: string;
  officeName: string;
  matchedContractIds: string[];
  timesByContractId: Map<string, string[]>;
  minTimeSpreadMins: number | null;
}

function parseHHMMToMins(t: string | null | undefined): number | null {
  if (!t) return null;
  const parts = t.split(":");
  if (parts.length < 2) return null;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

function summarizeRouteWindow(route: ActiveRouteMapItem): {
  scheduleCount: number;
  uniqueStations: number;
  firstTime: string;
  lastTime: string;
} {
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

  const officeIds = new Set<string>();
  let minM = Infinity;
  let maxM = -1;
  let minStr = "—";
  let maxStr = "—";

  for (const sc of schedules) {
    for (const s of [...sc.outbound_stops, ...sc.inbound_stops]) {
      officeIds.add(s.post_office_id);
      for (const raw of [s.arrival_time, s.departure_time]) {
        const m = parseHHMMToMins(raw);
        if (m !== null) {
          if (m < minM) {
            minM = m;
            minStr = formatTimeShort(raw!);
          }
          if (m > maxM) {
            maxM = m;
            maxStr = formatTimeShort(raw!);
          }
        }
      }
    }
  }

  return {
    scheduleCount: schedules.length,
    uniqueStations: officeIds.size,
    firstTime: minStr,
    lastTime: maxStr,
  };
}

export function RouteComparisonModal({
  open,
  routes,
  analyticsByContractId,
  avgCostPerKm,
  dieselPrice,
  routeColorById,
  onClose,
  onRemoveRoute,
  onFocusRouteOnMap,
}: Props) {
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

  const enriched = useMemo(() => {
    return routes.map((r) => {
      const m = analyticsByContractId.get(r.contract_id);
      const cpk = getRouteCostPerKm(r, m);
      const daysRem = getRouteDaysRemaining(r, m);
      const monthlyKm =
        r.monthly_distance_km && r.monthly_distance_km > 0
          ? r.monthly_distance_km
          : r.daily_distance_km * 30;
      const totalCargoM3 = m?.total_cargo_volume_m3 ?? null;
      const costPerM3 =
        m?.cost_per_m3_month ??
        (totalCargoM3 && totalCargoM3 > 0 ? r.monthly_fee / totalCargoM3 : null);
      const avgFuelKmL = m?.avg_fuel_km_per_l ?? null;
      const estFuelLiters =
        m?.est_monthly_fuel_liters ??
        (avgFuelKmL && avgFuelKmL > 0 && monthlyKm > 0
          ? monthlyKm / avgFuelKmL
          : null);
      const estFuelCost =
        estFuelLiters !== null ? estFuelLiters * dieselPrice : null;
      const fuelSharePct =
        estFuelCost !== null && r.monthly_fee > 0
          ? (estFuelCost / r.monthly_fee) * 100
          : null;
      const windowInfo = summarizeRouteWindow(r);

      return {
        route: r,
        metric: m,
        color: routeColorById.get(r.contract_id) ?? "#E30613",
        cpk,
        daysRem,
        monthlyKm,
        totalCargoM3,
        costPerM3,
        avgFuelKmL,
        estFuelLiters,
        estFuelCost,
        fuelSharePct,
        vehicleTypesLabel:
          m?.vehicle_types && m.vehicle_types.length > 0
            ? m.vehicle_types.join(", ")
            : "ไม่ระบุขนาดรถ",
        ...windowInfo,
      };
    });
  }, [routes, analyticsByContractId, dieselPrice, routeColorById]);

  const bestWorst = useMemo(() => {
    const validCpk = enriched.filter((e) => e.cpk !== null).map((e) => e.cpk!);
    const validM3 = enriched
      .filter((e) => e.costPerM3 !== null)
      .map((e) => e.costPerM3!);
    return {
      minCpk: validCpk.length >= 2 ? Math.min(...validCpk) : null,
      maxCpk: validCpk.length >= 2 ? Math.max(...validCpk) : null,
      minM3: validM3.length >= 2 ? Math.min(...validM3) : null,
      maxM3: validM3.length >= 2 ? Math.max(...validM3) : null,
    };
  }, [enriched]);

  const sharedStops = useMemo<SharedStopRow[]>(() => {
    const officeMap = new Map<
      string,
      {
        officeId: string;
        officeCode: string;
        officeName: string;
        timesByContractId: Map<string, string[]>;
        minsByContractId: Map<string, number[]>;
      }
    >();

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
        const tagged: { dir: "ไป" | "กลับ"; stop: typeof sc.outbound_stops[number] }[] = [
          ...sc.outbound_stops.map((s) => ({ dir: "ไป" as const, stop: s })),
          ...sc.inbound_stops.map((s) => ({ dir: "กลับ" as const, stop: s })),
        ];
        for (const { dir, stop } of tagged) {
          let entry = officeMap.get(stop.post_office_id);
          if (!entry) {
            entry = {
              officeId: stop.post_office_id,
              officeCode: stop.office_code,
              officeName: stop.office_name,
              timesByContractId: new Map(),
              minsByContractId: new Map(),
            };
            officeMap.set(stop.post_office_id, entry);
          }
          const tStr =
            stop.arrival_time || stop.departure_time
              ? `${dir} ${formatTimeShort(stop.arrival_time ?? stop.departure_time ?? "")}`
              : `${dir} (ไม่ระบุเวลา)`;
          const list = entry.timesByContractId.get(r.contract_id) ?? [];
          if (!list.includes(tStr)) list.push(tStr);
          entry.timesByContractId.set(r.contract_id, list);

          const mVal = parseHHMMToMins(stop.arrival_time ?? stop.departure_time);
          if (mVal !== null) {
            const mList = entry.minsByContractId.get(r.contract_id) ?? [];
            mList.push(mVal);
            entry.minsByContractId.set(r.contract_id, mList);
          }
        }
      }
    }

    const rows: SharedStopRow[] = [];
    for (const entry of officeMap.values()) {
      const matched = Array.from(entry.timesByContractId.keys());
      if (matched.length < 2) continue;

      // Find minimum time gap between any two different routes at this station
      let minGap = Infinity;
      for (let i = 0; i < matched.length; i++) {
        for (let j = i + 1; j < matched.length; j++) {
          const listA = entry.minsByContractId.get(matched[i]) ?? [];
          const listB = entry.minsByContractId.get(matched[j]) ?? [];
          for (const a of listA) {
            for (const b of listB) {
              const rawDiff = Math.abs(a - b);
              const wrapDiff = Math.min(rawDiff, 1440 - rawDiff);
              if (wrapDiff < minGap) minGap = wrapDiff;
            }
          }
        }
      }

      rows.push({
        officeId: entry.officeId,
        officeCode: entry.officeCode,
        officeName: entry.officeName,
        matchedContractIds: matched,
        timesByContractId: entry.timesByContractId,
        minTimeSpreadMins: Number.isFinite(minGap) ? minGap : null,
      });
    }

    rows.sort(
      (a, b) =>
        b.matchedContractIds.length - a.matchedContractIds.length ||
        (a.minTimeSpreadMins ?? 9999) - (b.minTimeSpreadMins ?? 9999)
    );
    return rows;
  }, [routes]);

  const totals = useMemo(() => {
    let monthlyFee = 0;
    let dailyKm = 0;
    let vehicles = 0;
    let cargoM3 = 0;
    for (const e of enriched) {
      monthlyFee += e.route.monthly_fee;
      dailyKm += e.route.daily_distance_km;
      vehicles += e.route.vehicle_count;
      cargoM3 += e.totalCargoM3 ?? 0;
    }
    return { monthlyFee, dailyKm, vehicles, cargoM3 };
  }, [enriched]);

  const handleExportCsv = () => {
    const headers = [
      "รหัสสาย",
      "ชื่อเส้นทาง",
      "ผู้ว่าจ้าง",
      "ผู้รับจ้าง",
      "เลขที่สัญญา",
      "วันสิ้นสุดสัญญา",
      "ประเภทรถ",
      "จำนวนรถ(คัน)",
      "ปริมาตรรวม(ลบ.ม.)",
      "อัตราสิ้นเปลือง(กม./ลิตร)",
      "ระยะทาง/วัน(กม.)",
      "ค่าจ้าง/เดือน(บาท)",
      "ต้นทุน/กม.(บาท)",
      "ต้นทุน/ลบ.ม./เดือน(บาท)",
      "ค่าน้ำมันB20/เดือน(บาท)",
      "สัดส่วนน้ำมัน(%)",
    ];
    const esc = (v: unknown) => {
      const s = String(v ?? "");
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [
      headers.map(esc).join(","),
      ...enriched.map((e) =>
        [
          e.route.route_code,
          e.route.route_name,
          e.route.employer_name,
          e.route.vendor_name,
          e.route.contract_number,
          e.route.end_date ?? "",
          e.vehicleTypesLabel,
          e.route.vehicle_count,
          e.totalCargoM3 !== null ? e.totalCargoM3.toFixed(2) : "",
          e.avgFuelKmL !== null ? e.avgFuelKmL.toFixed(1) : "",
          e.route.daily_distance_km,
          e.route.monthly_fee.toFixed(2),
          e.cpk !== null ? e.cpk.toFixed(2) : "",
          e.costPerM3 !== null ? e.costPerM3.toFixed(2) : "",
          e.estFuelCost !== null ? e.estFuelCost.toFixed(2) : "",
          e.fuelSharePct !== null ? e.fuelSharePct.toFixed(1) : "",
        ]
          .map(esc)
          .join(",")
      ),
    ];
    const blob = new Blob(["\uFEFF" + lines.join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `route-comparison-${enriched.length}-routes.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!open) return null;

  const closeOverlapCount = sharedStops.filter(
    (s) => s.minTimeSpreadMins !== null && s.minTimeSpreadMins <= 60
  ).length;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 62,
        background: "rgba(24, 24, 27, 0.56)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(1340px, 100%)",
          maxHeight: "92vh",
          background: "#F7F6F2",
          border: "2px solid #1D2B44",
          borderRadius: 3,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        {/* Header */}
        <div
          style={{
            background: "#FFFFFF",
            borderBottom: "2px solid #1D2B44",
            padding: "12px 18px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div
              style={{
                width: 34,
                height: 34,
                background: "#1D2B44",
                color: "#F5B700",
                borderRadius: 2,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <GitCompareArrows size={18} />
            </div>
            <div>
              <div
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  letterSpacing: "0.08em",
                  color: "#C8102E",
                  textTransform: "uppercase",
                }}
              >
                MULTI-ROUTE SIDE-BY-SIDE COMPARISON
              </div>
              <h2
                style={{
                  margin: 0,
                  fontSize: 17,
                  fontWeight: 800,
                  color: "#18181B",
                }}
              >
                เปรียบเทียบเส้นทางขนส่งที่เลือก ({enriched.length} เส้นทาง)
              </h2>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button
              type="button"
              onClick={handleExportCsv}
              className="bo-btn bo-btn-secondary"
              style={{ fontSize: 12.5, padding: "6px 12px" }}
            >
              <Download size={14} />
              <span>ส่งออก CSV</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="bo-btn bo-btn-secondary"
              style={{ fontSize: 12.5, padding: "6px 10px" }}
              title="ปิดหน้าต่าง (Esc)"
            >
              <X size={15} />
              <span>ปิด</span>
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div
          style={{
            flex: 1,
            overflowY: "auto",
            padding: "16px 18px 22px",
            display: "flex",
            flexDirection: "column",
            gap: 16,
          }}
        >
          {enriched.length < 2 ? (
            <div
              style={{
                background: "#FFFFFF",
                border: "1px solid #D6D3CE",
                borderRadius: 2,
                padding: 32,
                textAlign: "center",
                color: "#52525B",
              }}
            >
              กรุณาเลือกอย่างน้อย 2 เส้นทางบนแผนที่เพื่อเปรียบเทียบข้อมูลเคียงข้างกัน
            </div>
          ) : (
            <>
              {/* KPI Strip */}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(195px, 1fr))",
                  gap: 10,
                }}
              >
                <div
                  style={{
                    background: "#FFFFFF",
                    border: "1px solid #D6D3CE",
                    borderTop: "3px solid #1D2B44",
                    padding: "10px 12px",
                  }}
                >
                  <div style={{ fontSize: 11, color: "#71717A", fontWeight: 600 }}>
                    งบค่าจ้างรวมที่เทียบ
                  </div>
                  <div
                    className="mono-num"
                    style={{ fontSize: 18, fontWeight: 800, color: "#18181B", marginTop: 2 }}
                  >
                    {formatMoney(totals.monthlyFee)}/ด.
                  </div>
                  <div style={{ fontSize: 11, color: "#52525B" }}>
                    {enriched.length} เส้นทาง · {totals.vehicles} คัน
                  </div>
                </div>

                <div
                  style={{
                    background: "#FFFFFF",
                    border: "1px solid #D6D3CE",
                    borderTop: "3px solid #2563EB",
                    padding: "10px 12px",
                  }}
                >
                  <div style={{ fontSize: 11, color: "#71717A", fontWeight: 600 }}>
                    ระยะทาง & ปริมาตรบรรทุกรวม
                  </div>
                  <div
                    className="mono-num"
                    style={{ fontSize: 18, fontWeight: 800, color: "#18181B", marginTop: 2 }}
                  >
                    {formatNumber(totals.dailyKm)} กม./วัน
                  </div>
                  <div className="mono-num" style={{ fontSize: 11, color: "#52525B" }}>
                    จุรวม {totals.cargoM3 > 0 ? `${totals.cargoM3.toFixed(2)} ลบ.ม.` : "—"}
                  </div>
                </div>

                <div
                  style={{
                    background: "#FFFFFF",
                    border: "1px solid #D6D3CE",
                    borderTop: "3px solid #059669",
                    padding: "10px 12px",
                  }}
                >
                  <div style={{ fontSize: 11, color: "#71717A", fontWeight: 600 }}>
                    ค่าเฉลี่ยต้นทุนภูมิภาค / น้ำมัน B20
                  </div>
                  <div
                    className="mono-num"
                    style={{ fontSize: 18, fontWeight: 800, color: "#18181B", marginTop: 2 }}
                  >
                    {avgCostPerKm !== null ? `฿${avgCostPerKm.toFixed(2)}/กม.` : "—"}
                  </div>
                  <div className="mono-num" style={{ fontSize: 11, color: "#52525B" }}>
                    อิงดีเซล B20 ฿{dieselPrice.toFixed(2)}/ลิตร
                  </div>
                </div>

                <div
                  style={{
                    background: "#FFFFFF",
                    border: "1px solid #D6D3CE",
                    borderTop: `3px solid ${sharedStops.length > 0 ? "#C8102E" : "#94A3B8"}`,
                    padding: "10px 12px",
                  }}
                >
                  <div style={{ fontSize: 11, color: "#71717A", fontWeight: 600 }}>
                    จุดจอดที่ซ้อนทับกัน (Shared Stops)
                  </div>
                  <div
                    className="mono-num"
                    style={{
                      fontSize: 18,
                      fontWeight: 800,
                      color: sharedStops.length > 0 ? "#C8102E" : "#18181B",
                      marginTop: 2,
                    }}
                  >
                    {sharedStops.length} ที่ทำการ
                  </div>
                  <div style={{ fontSize: 11, color: "#52525B" }}>
                    {closeOverlapCount > 0
                      ? `เวลาใกล้กัน ≤60 น. จำนวน ${closeOverlapCount} แห่ง`
                      : "ตรวจสอบตารางซ้อนทับด้านล่าง"}
                  </div>
                </div>
              </div>

              {/* Side-by-Side Comparison Matrix */}
              <div
                style={{
                  background: "#FFFFFF",
                  border: "1px solid #D6D3CE",
                  borderRadius: 2,
                  overflowX: "auto",
                }}
              >
                <table
                  style={{
                    width: "100%",
                    borderCollapse: "collapse",
                    fontSize: 12.5,
                    minWidth: 220 + enriched.length * 230,
                  }}
                >
                  <thead>
                    <tr style={{ background: "#FAF9F6", borderBottom: "2px solid #1D2B44" }}>
                      <th
                        style={{
                          width: 210,
                          textAlign: "left",
                          padding: "10px 12px",
                          fontSize: 11,
                          fontWeight: 800,
                          color: "#52525B",
                          textTransform: "uppercase",
                          letterSpacing: "0.05em",
                          position: "sticky",
                          left: 0,
                          background: "#FAF9F6",
                          borderRight: "1px solid #D6D3CE",
                          zIndex: 2,
                        }}
                      >
                        รายการเปรียบเทียบ
                      </th>
                      {enriched.map((e) => (
                        <th
                          key={e.route.contract_id}
                          style={{
                            textAlign: "left",
                            padding: "10px 12px",
                            borderLeft: "1px solid #E4E4E7",
                            verticalAlign: "top",
                            minWidth: 220,
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              alignItems: "flex-start",
                              justifyContent: "space-between",
                              gap: 6,
                            }}
                          >
                            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                              <span
                                style={{
                                  width: 10,
                                  height: 10,
                                  borderRadius: "50%",
                                  background: e.color,
                                  border: "1.5px solid #1D2B44",
                                  flexShrink: 0,
                                }}
                              />
                              <span
                                className="mono-num"
                                style={{
                                  fontWeight: 800,
                                  color: "#C8102E",
                                  fontSize: 12,
                                }}
                              >
                                สาย {e.route.route_code}
                              </span>
                            </div>
                            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                              <button
                                type="button"
                                onClick={() => onFocusRouteOnMap(e.route)}
                                title="ซูมดูเส้นทางนี้บนแผนที่"
                                style={{
                                  border: "1px solid #D6D3CE",
                                  background: "#FFFFFF",
                                  borderRadius: 2,
                                  padding: "2px 6px",
                                  fontSize: 10.5,
                                  fontWeight: 700,
                                  color: "#1D2B44",
                                  cursor: "pointer",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 3,
                                }}
                              >
                                <MapPin size={10} />
                                แผนที่
                              </button>
                              <button
                                type="button"
                                onClick={() => onRemoveRoute(e.route.contract_id)}
                                title="นำออกจากการเปรียบเทียบ"
                                style={{
                                  border: "1px solid #E4E4E7",
                                  background: "#FFFFFF",
                                  borderRadius: 2,
                                  padding: "2px 4px",
                                  color: "#71717A",
                                  cursor: "pointer",
                                  display: "inline-flex",
                                }}
                              >
                                <X size={11} />
                              </button>
                            </div>
                          </div>
                          <div
                            style={{
                              fontWeight: 800,
                              color: "#18181B",
                              fontSize: 13,
                              marginTop: 4,
                              lineHeight: 1.35,
                            }}
                          >
                            {e.route.route_name}
                          </div>
                          <div
                            style={{
                              fontSize: 11,
                              color: "#71717A",
                              fontWeight: 500,
                              marginTop: 2,
                            }}
                          >
                            สัญญา {e.route.contract_number}
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {/* Row: Employer & Vendor */}
                    <CompareRow label="ผู้ว่าจ้าง / ผู้รับจ้าง">
                      {enriched.map((e) => (
                        <td key={e.route.contract_id} style={cellStyle}>
                          <div style={{ fontWeight: 700, color: "#18181B" }}>
                            {e.route.employer_name}
                          </div>
                          <div style={{ fontSize: 11.5, color: "#52525B", marginTop: 2 }}>
                            {e.route.vendor_name}
                          </div>
                        </td>
                      ))}
                    </CompareRow>

                    {/* Row: Contract Expiry */}
                    <CompareRow label="อายุสัญญา & วันสิ้นสุด">
                      {enriched.map((e) => {
                        const d = e.daysRem;
                        const badgeColor =
                          d === null
                            ? { bg: "#F4F4F5", fg: "#52525B", text: "ไม่ระบุ" }
                            : d < 0
                            ? { bg: "#FEE2E2", fg: "#991B1B", text: `เกินกำหนด ${Math.abs(d)} วัน` }
                            : d <= 30
                            ? { bg: "#FFEDD5", fg: "#9A3412", text: `เร่งด่วน เหลือ ${d} วัน` }
                            : d <= 90
                            ? { bg: "#FEF3C7", fg: "#92400E", text: `เหลือ ${d} วัน` }
                            : { bg: "#ECFDF5", fg: "#065F46", text: `เหลือ ${d} วัน` };
                        return (
                          <td key={e.route.contract_id} style={cellStyle}>
                            <div className="mono-num" style={{ fontSize: 12, color: "#18181B" }}>
                              {e.route.end_date ? formatDateThaiShort(e.route.end_date) : "—"}
                            </div>
                            <span
                              className="mono-num"
                              style={{
                                display: "inline-block",
                                marginTop: 4,
                                padding: "1px 6px",
                                borderRadius: 2,
                                fontSize: 10.5,
                                fontWeight: 700,
                                background: badgeColor.bg,
                                color: badgeColor.fg,
                              }}
                            >
                              {badgeColor.text}
                            </span>
                          </td>
                        );
                      })}
                    </CompareRow>

                    {/* Row: Vehicle Spec */}
                    <CompareRow label="ขนาดรถ / ปริมาตร / สิ้นเปลือง">
                      {enriched.map((e) => (
                        <td key={e.route.contract_id} style={cellStyle}>
                          <div
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 5,
                              fontWeight: 700,
                              color: "#18181B",
                            }}
                          >
                            <Truck size={13} color="#C8102E" />
                            <span>{e.vehicleTypesLabel}</span>
                          </div>
                          <div className="mono-num" style={{ fontSize: 11.5, color: "#52525B", marginTop: 3 }}>
                            {e.route.vehicle_count} คัน · จุ{" "}
                            {e.totalCargoM3 !== null ? `${e.totalCargoM3.toFixed(2)} ลบ.ม.` : "—"}
                          </div>
                          <div className="mono-num" style={{ fontSize: 11, color: "#71717A" }}>
                            อัตราสิ้นเปลือง:{" "}
                            {e.avgFuelKmL !== null ? `${e.avgFuelKmL.toFixed(1)} กม./ลิตร` : "—"}
                          </div>
                        </td>
                      ))}
                    </CompareRow>

                    {/* Row: Distance */}
                    <CompareRow label="ระยะทางเดินรถ">
                      {enriched.map((e) => (
                        <td key={e.route.contract_id} style={cellStyle}>
                          <div className="mono-num" style={{ fontWeight: 700, color: "#18181B" }}>
                            {formatNumber(e.route.daily_distance_km)} กม./วัน
                          </div>
                          <div className="mono-num" style={{ fontSize: 11.5, color: "#71717A" }}>
                            {formatNumber(e.monthlyKm)} กม./เดือน
                          </div>
                        </td>
                      ))}
                    </CompareRow>

                    {/* Row: Monthly Fee */}
                    <CompareRow label="ค่าจ้างรายเดือน">
                      {enriched.map((e) => (
                        <td key={e.route.contract_id} style={cellStyle}>
                          <div
                            className="mono-num"
                            style={{ fontWeight: 800, fontSize: 14, color: "#18181B" }}
                          >
                            {formatMoney(e.route.monthly_fee)}
                          </div>
                          <div className="mono-num" style={{ fontSize: 11, color: "#71717A" }}>
                            ตลอดสัญญา {formatMoney(e.route.total_contract_fee)}
                          </div>
                        </td>
                      ))}
                    </CompareRow>

                    {/* Row: Cost / km */}
                    <CompareRow label="ต้นทุนต่อกิโลเมตร (บาท/กม.)" highlightRow>
                      {enriched.map((e) => {
                        const isBest =
                          bestWorst.minCpk !== null &&
                          e.cpk !== null &&
                          Math.abs(e.cpk - bestWorst.minCpk) < 1e-6;
                        const isWorst =
                          bestWorst.maxCpk !== null &&
                          e.cpk !== null &&
                          Math.abs(e.cpk - bestWorst.maxCpk) < 1e-6 &&
                          !isBest;
                        const diffPct =
                          e.cpk !== null && avgCostPerKm && avgCostPerKm > 0
                            ? Math.round(((e.cpk - avgCostPerKm) / avgCostPerKm) * 100)
                            : null;
                        return (
                          <td
                            key={e.route.contract_id}
                            style={{
                              ...cellStyle,
                              background: isBest
                                ? "#ECFDF5"
                                : isWorst
                                ? "#FEF2F2"
                                : undefined,
                            }}
                          >
                            <div
                              className="mono-num"
                              style={{
                                fontWeight: 800,
                                fontSize: 14,
                                color: isBest
                                  ? "#065F46"
                                  : isWorst
                                  ? "#B91C1C"
                                  : "#18181B",
                              }}
                            >
                              {e.cpk !== null ? `฿${e.cpk.toFixed(2)}/กม.` : "—"}
                            </div>
                            <div style={{ display: "flex", gap: 5, flexWrap: "wrap", marginTop: 3 }}>
                              {isBest && (
                                <span
                                  style={{
                                    fontSize: 10,
                                    fontWeight: 700,
                                    background: "#059669",
                                    color: "#FFFFFF",
                                    padding: "1px 5px",
                                    borderRadius: 2,
                                  }}
                                >
                                  คุ้มค่าสุดในกลุ่ม
                                </span>
                              )}
                              {isWorst && (
                                <span
                                  style={{
                                    fontSize: 10,
                                    fontWeight: 700,
                                    background: "#C8102E",
                                    color: "#FFFFFF",
                                    padding: "1px 5px",
                                    borderRadius: 2,
                                  }}
                                >
                                  แพงสุดในกลุ่ม
                                </span>
                              )}
                              {diffPct !== null && (
                                <span className="mono-num" style={{ fontSize: 11, color: "#52525B" }}>
                                  ({diffPct >= 0 ? "+" : ""}
                                  {diffPct}% เทียบเฉลี่ย)
                                </span>
                              )}
                            </div>
                          </td>
                        );
                      })}
                    </CompareRow>

                    {/* Row: Cost / m3 */}
                    <CompareRow label="ต้นทุนต่อปริมาตรบรรทุก (บาท/ลบ.ม.)">
                      {enriched.map((e) => {
                        const isBest =
                          bestWorst.minM3 !== null &&
                          e.costPerM3 !== null &&
                          Math.abs(e.costPerM3 - bestWorst.minM3) < 1e-6;
                        return (
                          <td
                            key={e.route.contract_id}
                            style={{
                              ...cellStyle,
                              background: isBest ? "#ECFDF5" : undefined,
                            }}
                          >
                            <div
                              className="mono-num"
                              style={{
                                fontWeight: 700,
                                color: isBest ? "#065F46" : "#18181B",
                              }}
                            >
                              {e.costPerM3 !== null
                                ? `${formatMoney(e.costPerM3)}/ลบ.ม.`
                                : "—"}
                            </div>
                          </td>
                        );
                      })}
                    </CompareRow>

                    {/* Row: Diesel B20 Fuel Estimate */}
                    <CompareRow label={`ประมาณการน้ำมัน B20 (฿${dieselPrice.toFixed(2)}/ล.)`}>
                      {enriched.map((e) => (
                        <td key={e.route.contract_id} style={cellStyle}>
                          <div className="mono-num" style={{ fontWeight: 700, color: "#18181B" }}>
                            {e.estFuelCost !== null ? `${formatMoney(e.estFuelCost)}/ด.` : "—"}
                          </div>
                          {e.fuelSharePct !== null && (
                            <div
                              className="mono-num"
                              style={{
                                fontSize: 11,
                                color: e.fuelSharePct > 45 ? "#C8102E" : "#52525B",
                                fontWeight: e.fuelSharePct > 45 ? 700 : 500,
                              }}
                            >
                              คิดเป็น {e.fuelSharePct.toFixed(1)}% ของค่าจ้าง (
                              {Math.round(e.estFuelLiters ?? 0).toLocaleString()} ล./ด.)
                            </div>
                          )}
                        </td>
                      ))}
                    </CompareRow>

                    {/* Row: Timetables */}
                    <CompareRow label="ตารางเดินรถ & ช่วงเวลา">
                      {enriched.map((e) => (
                        <td key={e.route.contract_id} style={cellStyle}>
                          <div className="mono-num" style={{ fontWeight: 700, color: "#18181B" }}>
                            {e.scheduleCount} ตาราง · {e.uniqueStations} สถานี
                          </div>
                          <div className="mono-num" style={{ fontSize: 11.5, color: "#52525B" }}>
                            ช่วงเวลา {e.firstTime} – {e.lastTime} น.
                          </div>
                        </td>
                      ))}
                    </CompareRow>
                  </tbody>
                </table>
              </div>

              {/* Shared Stops & Consolidation Analysis */}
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
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    flexWrap: "wrap",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <Layers size={15} color="#C8102E" />
                    <span style={{ fontWeight: 800, fontSize: 13.5, color: "#18181B" }}>
                      วิเคราะห์จุดจอดที่ซ้อนทับกัน (Shared Stops & โอกาสควบรวมเที่ยววิ่ง)
                    </span>
                  </div>
                  <span className="mono-num" style={{ fontSize: 11.5, color: "#52525B", fontWeight: 700 }}>
                    พบจุดจอดร่วม {sharedStops.length} แห่ง
                  </span>
                </div>

                {sharedStops.length === 0 ? (
                  <div style={{ padding: "18px 14px", fontSize: 12.5, color: "#71717A" }}>
                    เส้นทางที่เลือกทั้ง {enriched.length} สาย ไม่มีที่ทำการไปรษณีย์จุดจอดร่วมกัน
                  </div>
                ) : (
                  <div style={{ overflowX: "auto" }}>
                    <table
                      style={{
                        width: "100%",
                        borderCollapse: "collapse",
                        fontSize: 12,
                      }}
                    >
                      <thead>
                        <tr style={{ borderBottom: "1px solid #D6D3CE", background: "#FFFFFF" }}>
                          <th style={subThStyle}>ที่ทำการไปรษณีย์ที่ซ้อนทับ</th>
                          <th style={{ ...subThStyle, width: 130 }}>จำนวนสายที่ผ่าน</th>
                          {enriched.map((e) => (
                            <th key={e.route.contract_id} style={subThStyle}>
                              <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                                <span
                                  style={{
                                    width: 8,
                                    height: 8,
                                    borderRadius: "50%",
                                    background: e.color,
                                    border: "1px solid #1D2B44",
                                  }}
                                />
                                สาย {e.route.route_code}
                              </span>
                            </th>
                          ))}
                          <th style={{ ...subThStyle, width: 195 }}>ข้อสังเกตเชิงบริหาร</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sharedStops.map((row) => {
                          const isNear =
                            row.minTimeSpreadMins !== null &&
                            row.minTimeSpreadMins <= 60;
                          return (
                            <tr
                              key={row.officeId}
                              style={{
                                borderBottom: "1px solid #ECEAE4",
                                background: isNear ? "#FFFBEB" : "#FFFFFF",
                              }}
                            >
                              <td style={{ padding: "8px 12px", fontWeight: 700, color: "#18181B" }}>
                                <span className="mono-num" style={{ color: "#71717A", marginRight: 6 }}>
                                  {row.officeCode}
                                </span>
                                {row.officeName}
                              </td>
                              <td style={{ padding: "8px 12px" }}>
                                <span
                                  className="mono-num"
                                  style={{
                                    padding: "2px 6px",
                                    borderRadius: 2,
                                    background: "#1D2B44",
                                    color: "#FFFFFF",
                                    fontWeight: 700,
                                    fontSize: 11,
                                  }}
                                >
                                  {row.matchedContractIds.length} / {enriched.length} สาย
                                </span>
                              </td>
                              {enriched.map((e) => {
                                const times = row.timesByContractId.get(e.route.contract_id);
                                return (
                                  <td
                                    key={e.route.contract_id}
                                    className="mono-num"
                                    style={{
                                      padding: "8px 12px",
                                      color: times ? "#18181B" : "#A1A1AA",
                                      fontSize: 11.5,
                                    }}
                                  >
                                    {times ? times.join(" · ") : "—"}
                                  </td>
                                );
                              })}
                              <td style={{ padding: "8px 12px" }}>
                                {isNear ? (
                                  <span
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: 4,
                                      fontSize: 11,
                                      fontWeight: 700,
                                      color: "#92400E",
                                      background: "#FEF3C7",
                                      border: "1px solid #F59E0B",
                                      borderRadius: 2,
                                      padding: "2px 6px",
                                    }}
                                  >
                                    <AlertTriangle size={11} />
                                    ห่างกัน ~{row.minTimeSpreadMins} น. · น่าพิจารณาควบรวม
                                  </span>
                                ) : row.minTimeSpreadMins !== null ? (
                                  <span className="mono-num" style={{ fontSize: 11, color: "#52525B" }}>
                                    ห่างกัน {row.minTimeSpreadMins} นาที
                                  </span>
                                ) : (
                                  <span style={{ fontSize: 11, color: "#71717A" }}>
                                    จุดเชื่อมต่อร่วม
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const cellStyle: React.CSSProperties = {
  padding: "9px 12px",
  borderLeft: "1px solid #ECEAE4",
  verticalAlign: "top",
};

const subThStyle: React.CSSProperties = {
  textAlign: "left",
  padding: "8px 12px",
  fontSize: 11,
  fontWeight: 700,
  color: "#52525B",
};

function CompareRow({
  label,
  highlightRow,
  children,
}: {
  label: string;
  highlightRow?: boolean;
  children: React.ReactNode;
}) {
  return (
    <tr
      style={{
        borderBottom: "1px solid #E4E4E7",
        background: highlightRow ? "#FAF9F6" : "#FFFFFF",
      }}
    >
      <td
        style={{
          padding: "9px 12px",
          fontWeight: 700,
          color: "#3F3F46",
          fontSize: 12,
          position: "sticky",
          left: 0,
          background: highlightRow ? "#FAF9F6" : "#FFFFFF",
          borderRight: "1px solid #D6D3CE",
          zIndex: 1,
        }}
      >
        {label}
      </td>
      {children}
    </tr>
  );
}
