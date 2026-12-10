import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Clock,
  ExternalLink,
  FileText,
  History,
  Search,
  Truck,
  X,
} from "lucide-react";
import { api } from "../api";
import {
  ScheduleStopsTable,
  type ScheduleViewMode,
} from "../components/ScheduleStopsTable";
import type { RouteHistoryResponse, RouteListItem } from "../types";
import {
  buildEmployerFilterOptions,
  formatDateThaiShort,
  formatMoney,
  formatNumber,
} from "../utils/contractCalc";

type StatusFilter = "ALL" | "ACTIVE" | "EXPIRING" | "NONE";
type ScheduleFilter = "ALL" | "COMPLETE" | "MISSING";
type SortField = "route_code" | "employer_name" | "end_date" | "monthly_fee";
type SortDir = "asc" | "desc";

type RouteScheduleState =
  | "NO_CONTRACT"
  | "UNKNOWN"
  | "NONE"
  | "NO_TIME"
  | "PARTIAL"
  | "COMPLETE";

function getRouteScheduleState(r: RouteListItem): RouteScheduleState {
  if (!r.active_contract_id) return "NO_CONTRACT";
  if (r.stop_count === undefined || r.timed_stop_count === undefined) {
    return "UNKNOWN";
  }
  if (r.stop_count === 0) return "NONE";
  if (r.timed_stop_count === 0) return "NO_TIME";
  if (r.timed_stop_count < r.stop_count) return "PARTIAL";
  return "COMPLETE";
}

export function ContractsSummaryPage() {
  const [routes, setRoutes] = useState<RouteListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [employerFilter, setEmployerFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [scheduleFilter, setScheduleFilter] = useState<ScheduleFilter>("ALL");
  const [sortField, setSortField] = useState<SortField>("route_code");
  const [sortDir, setSortDir] = useState<SortDir>("asc");

  // Full Contract Detail Modal state
  const [modalRoute, setModalRoute] = useState<RouteListItem | null>(null);
  const [modalHistory, setModalHistory] = useState<RouteHistoryResponse | null>(
    null
  );
  const [modalContractId, setModalContractId] = useState<string | null>(null);
  const [loadingModal, setLoadingModal] = useState(false);
  const [modalScheduleView, setModalScheduleView] =
    useState<ScheduleViewMode>("BOTH");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .listRoutes()
      .then(async (list) => {
        if (cancelled) return;
        setRoutes(list);
        setLoading(false);

        // Fallback when backend hasn't been rebuilt yet to return `vehicle_plates` or stop counts
        const missing = list.filter(
          (r) =>
            r.active_contract_id &&
            (r.vehicle_plates === undefined ||
              r.stop_count === undefined ||
              r.timed_stop_count === undefined)
        );
        if (missing.length > 0) {
          const results = await Promise.allSettled(
            missing.map((r) => api.getContractDetail(r.active_contract_id!))
          );
          if (cancelled) return;
          const detailMap = new Map<
            string,
            { plates: string[]; stopCount: number; timedStopCount: number }
          >();
          for (const res of results) {
            if (res.status === "fulfilled") {
              detailMap.set(res.value.id, {
                plates: res.value.vehicles.map((v) => v.license_plate),
                stopCount: res.value.stops.length,
                timedStopCount: res.value.stops.filter((s) =>
                  Boolean(s.arrival_time || s.departure_time)
                ).length,
              });
            }
          }
          setRoutes((prev) =>
            prev.map((r) => {
              if (!r.active_contract_id) return r;
              const info = detailMap.get(r.active_contract_id);
              if (!info) return r;
              return {
                ...r,
                vehicle_plates: r.vehicle_plates ?? info.plates,
                stop_count: r.stop_count ?? info.stopCount,
                timed_stop_count: r.timed_stop_count ?? info.timedStopCount,
              };
            })
          );
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "โหลดข้อมูลสัญญาไม่สำเร็จ"
          );
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!modalRoute) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setModalRoute(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [modalRoute]);

  const openRouteModal = async (route: RouteListItem) => {
    setModalRoute(route);
    setModalHistory(null);
    setModalContractId(route.active_contract_id);
    setModalScheduleView("BOTH");
    setLoadingModal(true);
    try {
      const h = await api.getRouteHistory(route.id);
      setModalHistory(h);
      setModalContractId(
        h.active_contract_id ?? h.contracts[0]?.id ?? null
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "โหลดรายละเอียดสัญญาไม่สำเร็จ"
      );
    } finally {
      setLoadingModal(false);
    }
  };

  const employerOptions = useMemo(
    () => buildEmployerFilterOptions(routes),
    [routes]
  );

  const summaryStats = useMemo(() => {
    let withContract = 0;
    let expiring = 0;
    let expired = 0;
    let none = 0;
    let scheduleComplete = 0;
    let scheduleMissing = 0;
    for (const r of routes) {
      if (!r.active_contract_id) {
        none++;
      } else {
        withContract++;
        if (r.days_remaining !== null && r.days_remaining < 0) {
          expired++;
        } else if (r.days_remaining !== null && r.days_remaining <= 90) {
          expiring++;
        }
        const st = getRouteScheduleState(r);
        if (st === "COMPLETE") {
          scheduleComplete++;
        } else if (st === "NONE" || st === "NO_TIME" || st === "PARTIAL") {
          scheduleMissing++;
        }
      }
    }
    return {
      total: routes.length,
      withContract,
      expiring,
      expired,
      none,
      scheduleComplete,
      scheduleMissing,
    };
  }, [routes]);

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = routes.filter((r) => {
      if (
        employerFilter !== "ALL" &&
        (r.employer_name ?? "").trim() !== employerFilter
      ) {
        return false;
      }
      if (statusFilter === "ACTIVE" && !r.active_contract_id) return false;
      if (
        statusFilter === "EXPIRING" &&
        (!r.active_contract_id ||
          r.days_remaining === null ||
          r.days_remaining > 90)
      ) {
        return false;
      }
      if (statusFilter === "NONE" && r.active_contract_id) return false;
      if (scheduleFilter !== "ALL") {
        const st = getRouteScheduleState(r);
        if (scheduleFilter === "COMPLETE" && st !== "COMPLETE") return false;
        if (
          scheduleFilter === "MISSING" &&
          st !== "NONE" &&
          st !== "NO_TIME" &&
          st !== "PARTIAL"
        ) {
          return false;
        }
      }
      if (!q) return true;
      return (
        r.route_code.toLowerCase().includes(q) ||
        r.name.toLowerCase().includes(q) ||
        (r.contract_number ?? "").toLowerCase().includes(q) ||
        (r.employer_name ?? "").toLowerCase().includes(q) ||
        (r.vendor_name ?? "").toLowerCase().includes(q) ||
        (r.vehicle_plates ?? []).some((p) => p.toLowerCase().includes(q))
      );
    });

    const dirMul = sortDir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortField === "route_code") {
        const na = Number(a.route_code);
        const nb = Number(b.route_code);
        if (!Number.isNaN(na) && !Number.isNaN(nb)) {
          return (na - nb) * dirMul;
        }
        return a.route_code.localeCompare(b.route_code, "th") * dirMul;
      }
      if (sortField === "employer_name") {
        return (
          (a.employer_name ?? "zzz").localeCompare(
            b.employer_name ?? "zzz",
            "th"
          ) * dirMul
        );
      }
      if (sortField === "end_date") {
        const da = a.end_date ?? "9999-12-31";
        const db = b.end_date ?? "9999-12-31";
        return da.localeCompare(db) * dirMul;
      }
      const fa = a.monthly_fee ?? -1;
      const fb = b.monthly_fee ?? -1;
      return (fa - fb) * dirMul;
    });
  }, [routes, search, employerFilter, statusFilter, scheduleFilter, sortField, sortDir]);

  const filteredTotals = useMemo(() => {
    let monthly = 0;
    let total = 0;
    let vehicles = 0;
    for (const r of filteredAndSorted) {
      monthly += r.monthly_fee ?? 0;
      total += r.total_contract_fee ?? 0;
      vehicles += r.vehicle_count ?? 0;
    }
    return { monthly, total, vehicles };
  }, [filteredAndSorted]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir("asc");
    }
  };

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) {
      return <ArrowUpDown size={12} style={{ opacity: 0.45 }} />;
    }
    return sortDir === "asc" ? (
      <ArrowUp size={12} color="#C8102E" />
    ) : (
      <ArrowDown size={12} color="#C8102E" />
    );
  };

  const activeModalContract = useMemo(() => {
    if (!modalHistory || modalHistory.contracts.length === 0) return null;
    return (
      modalHistory.contracts.find((c) => c.id === modalContractId) ??
      modalHistory.contracts[0]
    );
  }, [modalHistory, modalContractId]);

  return (
    <div
      style={{
        padding: "20px 24px",
        background: "#F7F6F2",
        minHeight: "100vh",
      }}
    >
      {/* Page Header */}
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
            CONTRACT SUMMARY LEDGER
          </div>
          <h1
            style={{
              margin: "3px 0 0",
              fontSize: 20,
              fontWeight: 700,
              color: "#18181B",
            }}
          >
            สรุปสัญญาแต่ละเส้นทาง
          </h1>
        </div>

        <Link to="/backoffice/routes" className="bo-btn bo-btn-sm">
          <span>ไปหน้าจัดการเส้นทางและสัญญา</span>
          <ExternalLink size={13} />
        </Link>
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

      {/* 4-Column Swiss Grid KPI Strip */}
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
        <div style={{ background: "#FFFFFF", padding: "12px 16px" }}>
          <div style={{ fontSize: 11.5, color: "#52525B", fontWeight: 600 }}>
            เส้นทางทั้งหมด / มีสัญญาใช้งาน
          </div>
          <div
            className="mono-num"
            style={{
              fontSize: 20,
              fontWeight: 700,
              color: "#18181B",
              marginTop: 4,
            }}
          >
            {summaryStats.withContract} / {summaryStats.total}{" "}
            <span style={{ fontSize: 12.5, fontWeight: 500, color: "#52525B" }}>
              เส้นทาง
            </span>
          </div>
          <div style={{ fontSize: 11.5, color: "#71717A", marginTop: 2 }}>
            ลงเวลาเข้า-ออกครบ {summaryStats.scheduleComplete}/{summaryStats.withContract} · ยังไม่ครบ/ไม่มี {summaryStats.scheduleMissing}
          </div>
        </div>

        <div style={{ background: "#FFFFFF", padding: "12px 16px" }}>
          <div style={{ fontSize: 11.5, color: "#52525B", fontWeight: 600 }}>
            ค่าจ้างรวมต่อเดือน (ที่แสดง)
          </div>
          <div
            className="mono-num"
            style={{
              fontSize: 20,
              fontWeight: 700,
              color: "#18181B",
              marginTop: 4,
            }}
          >
            ฿{formatMoney(filteredTotals.monthly)}
          </div>
          <div className="mono-num" style={{ fontSize: 11.5, color: "#71717A", marginTop: 2 }}>
            จาก {filteredAndSorted.length} เส้นทาง · {filteredTotals.vehicles} คัน
          </div>
        </div>

        <div style={{ background: "#FFFFFF", padding: "12px 16px" }}>
          <div style={{ fontSize: 11.5, color: "#52525B", fontWeight: 600 }}>
            มูลค่าสัญญาตลอดอายุรวม (ที่แสดง)
          </div>
          <div
            className="mono-num"
            style={{
              fontSize: 20,
              fontWeight: 700,
              color: "#C8102E",
              marginTop: 4,
            }}
          >
            ฿{formatMoney(filteredTotals.total)}
          </div>
          <div style={{ fontSize: 11.5, color: "#71717A", marginTop: 2 }}>
            เฉพาะสัญญาใช้งานปัจจุบัน
          </div>
        </div>

        <div style={{ background: "#FFFFFF", padding: "12px 16px" }}>
          <div style={{ fontSize: 11.5, color: "#52525B", fontWeight: 600 }}>
            ติดตามอายุสัญญา (≤ 90 วัน)
          </div>
          <div
            className="mono-num"
            style={{
              fontSize: 20,
              fontWeight: 700,
              color:
                summaryStats.expired > 0 || summaryStats.expiring > 0
                  ? "#92400E"
                  : "#065F46",
              marginTop: 4,
            }}
          >
            {summaryStats.expiring + summaryStats.expired}{" "}
            <span style={{ fontSize: 12.5, fontWeight: 500, color: "#52525B" }}>
              เส้นทาง
            </span>
          </div>
          <div style={{ fontSize: 11.5, color: "#71717A", marginTop: 2 }}>
            ใกล้หมด {summaryStats.expiring} · เกินกำหนด {summaryStats.expired}
          </div>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div
        style={{
          background: "#FFFFFF",
          border: "1px solid #D6D3CE",
          padding: "12px 14px",
          marginBottom: 14,
          display: "flex",
          alignItems: "center",
          gap: 10,
          flexWrap: "wrap",
        }}
      >
        <div style={{ position: "relative", flex: "1 1 260px" }}>
          <Search
            size={14}
            color="#71717A"
            style={{ position: "absolute", left: 10, top: 11 }}
          />
          <input
            className="bo-input"
            style={{ paddingLeft: 30, paddingRight: search ? 28 : 10 }}
            placeholder="ค้นหารหัส, ชื่อเส้นทาง, เลขสัญญา, ผู้ว่าจ้าง, ผู้รับจ้าง, ทะเบียนรถ..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              style={{
                position: "absolute",
                right: 6,
                top: 7,
                border: "none",
                background: "transparent",
                cursor: "pointer",
                color: "#71717A",
                padding: 3,
                display: "inline-flex",
              }}
              title="ล้างคำค้นหา"
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div style={{ width: 220 }}>
          <select
            className="bo-select"
            aria-label="กรองตามผู้ว่าจ้าง"
            value={employerFilter}
            onChange={(e) => setEmployerFilter(e.target.value)}
          >
            <option value="ALL">ผู้ว่าจ้าง: ทั้งหมด ({routes.length})</option>
            {employerOptions.map((emp) => (
              <option key={emp.name} value={emp.name}>
                {emp.name} ({emp.count})
              </option>
            ))}
          </select>
        </div>

        <div style={{ width: 210 }}>
          <select
            className="bo-select"
            aria-label="กรองตามสถานะตารางเวลา"
            value={scheduleFilter}
            onChange={(e) => setScheduleFilter(e.target.value as ScheduleFilter)}
          >
            <option value="ALL">ตารางเวลา: ทั้งหมด</option>
            <option value="COMPLETE">
              เพิ่มเวลาครบแล้ว ({summaryStats.scheduleComplete})
            </option>
            <option value="MISSING">
              ยังไม่เพิ่ม/ไม่ครบ ({summaryStats.scheduleMissing})
            </option>
          </select>
        </div>

        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
          {(
            [
              { key: "ALL", label: "ทั้งหมด" },
              { key: "ACTIVE", label: "มีสัญญาใช้งาน" },
              { key: "EXPIRING", label: "ใกล้หมดอายุ/เกินกำหนด" },
              { key: "NONE", label: "ยังไม่มีสัญญา" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              className={`bo-seg-btn ${
                statusFilter === tab.key ? "is-active" : ""
              }`}
              onClick={() => setStatusFilter(tab.key)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Summary Ledger Table */}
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
            fontSize: 12.5,
            color: "#52525B",
          }}
        >
          <span>
            แสดง{" "}
            <strong className="mono-num" style={{ color: "#18181B" }}>
              {filteredAndSorted.length}
            </strong>{" "}
            เส้นทาง
          </span>
          <span>คลิกที่แถวเพื่อเปิด Modal ดูรายละเอียดทั้งหมดของเส้นทาง</span>
        </div>

        <div style={{ overflowX: "auto" }}>
          <table
            style={{
              width: "100%",
              borderCollapse: "collapse",
              fontSize: 13,
            }}
          >
            <thead>
              <tr
                style={{
                  background: "#F7F6F2",
                  borderBottom: "1px solid #D6D3CE",
                  textAlign: "left",
                  fontSize: 11.5,
                  color: "#52525B",
                }}
              >
                <th style={{ padding: "10px 12px", width: 72 }}>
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
                <th style={{ padding: "10px 12px", minWidth: 210 }}>
                  ชื่อเส้นทาง
                </th>
                <th style={{ padding: "10px 12px", minWidth: 130 }}>
                  <button
                    type="button"
                    onClick={() => toggleSort("employer_name")}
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
                    <span>ผู้ว่าจ้าง</span>
                    {renderSortIcon("employer_name")}
                  </button>
                </th>
                <th style={{ padding: "10px 12px", minWidth: 190 }}>
                  ผู้รับจ้าง
                </th>
                <th style={{ padding: "10px 12px", minWidth: 150 }}>
                  ทะเบียนรถ
                </th>
                <th style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>
                  วันเริ่มต้น
                </th>
                <th style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>
                  <button
                    type="button"
                    onClick={() => toggleSort("end_date")}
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
                    <span>วันสิ้นสุด</span>
                    {renderSortIcon("end_date")}
                  </button>
                </th>
                <th style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>
                  ระยะเวลาสัญญา
                </th>
                <th
                  style={{
                    padding: "10px 12px",
                    textAlign: "right",
                    whiteSpace: "nowrap",
                  }}
                >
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
                <th style={{ padding: "10px 12px", textAlign: "center", whiteSpace: "nowrap" }}>
                  ตารางเวลาเข้า-ออก
                </th>
                <th style={{ padding: "10px 12px", textAlign: "center" }}>
                  สถานะ
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td
                    colSpan={11}
                    style={{ padding: 32, textAlign: "center", color: "#71717A" }}
                  >
                    กำลังโหลดข้อมูลสรุปสัญญา...
                  </td>
                </tr>
              ) : filteredAndSorted.length === 0 ? (
                <tr>
                  <td
                    colSpan={11}
                    style={{ padding: 32, textAlign: "center", color: "#71717A" }}
                  >
                    ไม่พบข้อมูลเส้นทางตามเงื่อนไขที่กรอง
                  </td>
                </tr>
              ) : (
                <>
                  {filteredAndSorted.map((r) => {
                    const days = r.days_remaining;
                    const expired = days !== null && days < 0;
                    const expiring = days !== null && days >= 0 && days <= 90;

                    return (
                      <tr
                        key={r.id}
                        onClick={() => openRouteModal(r)}
                        className={`bo-ledger-row ${
                          r.active_contract_id ? "is-active-contract" : ""
                        }`}
                      >
                        <td
                          className="mono-num"
                          style={{
                            padding: "11px 12px",
                            fontWeight: 700,
                            color: "#C8102E",
                            borderLeft: r.active_contract_id
                              ? "3px solid #C8102E"
                              : "3px solid transparent",
                          }}
                        >
                          {r.route_code}
                        </td>
                        <td style={{ padding: "11px 12px" }}>
                          <div style={{ fontWeight: 700, color: "#18181B" }}>
                            {r.name}
                          </div>
                          {r.contract_number && (
                            <div
                              className="mono-num"
                              style={{ fontSize: 11, color: "#71717A" }}
                            >
                              สัญญา {r.contract_number}
                            </div>
                          )}
                        </td>
                        <td style={{ padding: "11px 12px", color: "#18181B" }}>
                          {r.employer_name || (
                            <span style={{ color: "#A1A1AA" }}>-</span>
                          )}
                        </td>
                        <td style={{ padding: "11px 12px", color: "#18181B" }}>
                          {r.vendor_name || (
                            <span style={{ color: "#A1A1AA" }}>-</span>
                          )}
                        </td>
                        <td style={{ padding: "11px 12px" }}>
                          {r.vehicle_plates && r.vehicle_plates.length > 0 ? (
                            <div
                              style={{
                                display: "flex",
                                flexWrap: "wrap",
                                gap: 4,
                              }}
                            >
                              {r.vehicle_plates.map((plate, idx) => (
                                <span
                                  key={`${r.id}-plate-${idx}`}
                                  className="mono-num"
                                  style={{
                                    display: "inline-block",
                                    padding: "2px 6px",
                                    background: "#F7F6F2",
                                    border: "1px solid #D6D3CE",
                                    borderRadius: 2,
                                    fontSize: 11.5,
                                    fontWeight: 600,
                                    color: "#18181B",
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  {plate}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span style={{ color: "#A1A1AA" }}>-</span>
                          )}
                        </td>
                        <td
                          className="mono-num"
                          style={{ padding: "11px 12px", whiteSpace: "nowrap" }}
                        >
                          {r.start_date ? (
                            formatDateThaiShort(r.start_date)
                          ) : (
                            <span style={{ color: "#A1A1AA" }}>-</span>
                          )}
                        </td>
                        <td
                          className="mono-num"
                          style={{ padding: "11px 12px", whiteSpace: "nowrap" }}
                        >
                          {r.end_date ? (
                            <div>
                              <div>{formatDateThaiShort(r.end_date)}</div>
                              {(expiring || expired) && (
                                <div
                                  style={{
                                    fontSize: 10.5,
                                    fontWeight: 700,
                                    color: expired ? "#991B1B" : "#92400E",
                                  }}
                                >
                                  {expired
                                    ? `เกินกำหนด ${Math.abs(days!)} วัน`
                                    : `เหลือ ${days} วัน`}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span style={{ color: "#A1A1AA" }}>-</span>
                          )}
                        </td>
                        <td
                          className="mono-num"
                          style={{ padding: "11px 12px", whiteSpace: "nowrap" }}
                        >
                          {r.total_months !== null ? (
                            <>
                              {r.duration_years ?? 0} ปี{" "}
                              {r.duration_months ?? 0} ด.{" "}
                              <span style={{ color: "#71717A", fontSize: 11.5 }}>
                                ({r.total_months} ด.)
                              </span>
                            </>
                          ) : (
                            <span style={{ color: "#A1A1AA" }}>-</span>
                          )}
                        </td>
                        <td
                          className="mono-num"
                          style={{
                            padding: "11px 12px",
                            textAlign: "right",
                            fontWeight: 700,
                            color: "#18181B",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {r.monthly_fee !== null ? (
                            `฿${formatMoney(r.monthly_fee)}`
                          ) : (
                            <span style={{ color: "#A1A1AA" }}>-</span>
                          )}
                        </td>
                        <td style={{ padding: "11px 12px", textAlign: "center", whiteSpace: "nowrap" }}>
                          {(() => {
                            const st = getRouteScheduleState(r);
                            if (st === "NO_CONTRACT") {
                              return <span style={{ color: "#A1A1AA" }}>-</span>;
                            }
                            if (st === "UNKNOWN") {
                              return (
                                <span style={{ color: "#71717A", fontSize: 11.5 }}>
                                  กำลังตรวจสอบ...
                                </span>
                              );
                            }
                            if (st === "COMPLETE") {
                              return (
                                <span className="badge badge-active">
                                  <Clock size={10} />
                                  เพิ่มแล้ว ({r.stop_count} จุด)
                                </span>
                              );
                            }
                            if (st === "PARTIAL") {
                              return (
                                <span className="badge badge-warn">
                                  <Clock size={10} />
                                  ไม่ครบ ({r.timed_stop_count}/{r.stop_count})
                                </span>
                              );
                            }
                            if (st === "NO_TIME") {
                              return (
                                <span
                                  className="badge"
                                  style={{
                                    background: "#FEF2F2",
                                    color: "#991B1B",
                                    borderColor: "#FCA5A5",
                                  }}
                                >
                                  ยังไม่ลงเวลา ({r.stop_count} จุด)
                                </span>
                              );
                            }
                            return (
                              <span
                                className="badge"
                                style={{
                                  background: "#FEF2F2",
                                  color: "#991B1B",
                                  borderColor: "#FCA5A5",
                                }}
                              >
                                ยังไม่เพิ่มเวลา
                              </span>
                            );
                          })()}
                        </td>
                        <td style={{ padding: "11px 12px", textAlign: "center" }}>
                          {r.active_contract_id ? (
                            expired ? (
                              <span className="badge badge-expired">
                                EXPIRED
                              </span>
                            ) : expiring ? (
                              <span className="badge badge-warn">
                                <AlertTriangle size={10} />
                                ใกล้หมด
                              </span>
                            ) : (
                              <span className="badge badge-active">ACTIVE</span>
                            )
                          ) : (
                            <span className="badge badge-replaced">
                              NO CONTRACT
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}

                  {/* Ledger Total Footer Row */}
                  <tr
                    style={{
                      background: "#18181B",
                      color: "#FFFFFF",
                      fontWeight: 700,
                    }}
                  >
                    <td colSpan={8} style={{ padding: "11px 12px" }}>
                      SUMMARY TOTAL ({filteredAndSorted.length} เส้นทาง ·{" "}
                      {filteredTotals.vehicles} คัน · มูลค่าตลอดอายุสัญญารวม{" "}
                      <span className="mono-num" style={{ color: "#FCD34D" }}>
                        ฿{formatMoney(filteredTotals.total)}
                      </span>
                      )
                    </td>
                    <td
                      className="mono-num"
                      style={{
                        padding: "11px 12px",
                        textAlign: "right",
                        color: "#FCD34D",
                        whiteSpace: "nowrap",
                      }}
                    >
                      ฿{formatMoney(filteredTotals.monthly)}
                    </td>
                    <td colSpan={2} style={{ padding: "11px 12px" }} />
                  </tr>
                </>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Full Route & Contract Detail Modal */}
      {modalRoute && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 60,
            background: "rgba(24, 24, 27, 0.55)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
          onClick={() => setModalRoute(null)}
        >
          <div
            style={{
              width: "min(880px, 100%)",
              maxHeight: "calc(100vh - 32px)",
              background: "#FFFFFF",
              border: "1px solid #D6D3CE",
              borderTop: "3px solid #C8102E",
              borderRadius: 2,
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div
              style={{
                padding: "14px 20px",
                background: "#F7F6F2",
                borderBottom: "1px solid #D6D3CE",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                gap: 12,
                flexShrink: 0,
              }}
            >
              <div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <span
                    className="mono-num"
                    style={{
                      fontSize: 11.5,
                      fontWeight: 700,
                      color: "#C8102E",
                      letterSpacing: "0.04em",
                    }}
                  >
                    ROUTE {modalRoute.route_code}
                  </span>
                  {activeModalContract ? (
                    <span
                      className={`badge ${
                        activeModalContract.status === "ACTIVE"
                          ? "badge-active"
                          : activeModalContract.status === "DRAFT"
                          ? "badge-draft"
                          : "badge-replaced"
                      }`}
                    >
                      {activeModalContract.status}
                    </span>
                  ) : (
                    <span className="badge badge-replaced">NO CONTRACT</span>
                  )}
                  {modalRoute.days_remaining !== null &&
                    modalRoute.days_remaining <= 90 && (
                      <span className="badge badge-warn">
                        <AlertTriangle size={11} />
                        {modalRoute.days_remaining >= 0
                          ? `เหลือ ${modalRoute.days_remaining} วัน`
                          : `เกินกำหนด ${Math.abs(modalRoute.days_remaining)} วัน`}
                      </span>
                    )}
                </div>
                <h2
                  style={{
                    margin: "4px 0 0",
                    fontSize: 18,
                    fontWeight: 700,
                    color: "#18181B",
                  }}
                >
                  {modalRoute.name}
                </h2>
              </div>

              <button
                type="button"
                className="bo-btn bo-btn-sm"
                onClick={() => setModalRoute(null)}
                title="ปิดหน้าต่าง (ESC)"
              >
                <X size={15} />
              </button>
            </div>

            {/* Optional Contract Switcher if route has historical contracts */}
            {modalHistory && modalHistory.contracts.length > 1 && (
              <div
                style={{
                  padding: "8px 20px",
                  background: "#FAF9F6",
                  borderBottom: "1px solid #D6D3CE",
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  flexWrap: "wrap",
                  flexShrink: 0,
                }}
              >
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    fontSize: 11.5,
                    fontWeight: 700,
                    color: "#52525B",
                  }}
                >
                  <History size={13} />
                  <span>เลือกสัญญา ({modalHistory.contracts.length}):</span>
                </span>
                {modalHistory.contracts.map((c) => {
                  const isSelected = activeModalContract?.id === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      className={`bo-seg-btn ${
                        isSelected ? "is-active-red" : ""
                      }`}
                      onClick={() => setModalContractId(c.id)}
                    >
                      <span className="mono-num">{c.contract_number}</span> (
                      {c.status})
                    </button>
                  );
                })}
              </div>
            )}

            {/* Modal Body */}
            <div style={{ flex: 1, overflowY: "auto", padding: 20 }}>
              {loadingModal ? (
                <div
                  style={{
                    padding: 32,
                    textAlign: "center",
                    fontSize: 13,
                    color: "#71717A",
                  }}
                >
                  กำลังโหลดรายละเอียดสัญญาทั้งหมด...
                </div>
              ) : !activeModalContract ? (
                <div
                  style={{
                    padding: 28,
                    background: "#FAF9F6",
                    border: "1px solid #D6D3CE",
                    textAlign: "center",
                    color: "#52525B",
                    fontSize: 13.5,
                  }}
                >
                  เส้นทางนี้ยังไม่มีข้อมูลสัญญาในระบบ
                </div>
              ) : (
                <div
                  style={{ display: "flex", flexDirection: "column", gap: 18 }}
                >
                  {/* 6-Cell Hairline Ledger Overview */}
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns:
                        "repeat(auto-fit, minmax(220px, 1fr))",
                      gap: 1,
                      background: "#D6D3CE",
                      border: "1px solid #D6D3CE",
                    }}
                  >
                    <div style={{ background: "#FFFFFF", padding: "10px 14px" }}>
                      <div
                        style={{
                          fontSize: 11,
                          color: "#52525B",
                          fontWeight: 600,
                        }}
                      >
                        เลขที่สัญญา / ประเภท
                      </div>
                      <div
                        className="mono-num"
                        style={{
                          fontSize: 14,
                          fontWeight: 700,
                          color: "#18181B",
                          marginTop: 2,
                        }}
                      >
                        {activeModalContract.contract_number}
                      </div>
                      <div
                        style={{
                          fontSize: 11.5,
                          color: "#52525B",
                          marginTop: 2,
                        }}
                      >
                        {activeModalContract.contract_type === "WITH_CONTRACT"
                          ? "มีสัญญา (WITH_CONTRACT)"
                          : "ไม่มีสัญญา (WITHOUT_CONTRACT)"}
                      </div>
                    </div>

                    <div style={{ background: "#FFFFFF", padding: "10px 14px" }}>
                      <div
                        style={{
                          fontSize: 11,
                          color: "#52525B",
                          fontWeight: 600,
                        }}
                      >
                        ผู้ว่าจ้าง
                      </div>
                      <div
                        style={{
                          fontSize: 14,
                          fontWeight: 700,
                          color: "#18181B",
                          marginTop: 2,
                        }}
                      >
                        {activeModalContract.employer_name}
                      </div>
                    </div>

                    <div style={{ background: "#FFFFFF", padding: "10px 14px" }}>
                      <div
                        style={{
                          fontSize: 11,
                          color: "#52525B",
                          fontWeight: 600,
                        }}
                      >
                        ผู้รับจ้าง (คู่ค้า)
                      </div>
                      <div
                        style={{
                          fontSize: 14,
                          fontWeight: 700,
                          color: "#18181B",
                          marginTop: 2,
                        }}
                      >
                        {activeModalContract.vendor_name}
                      </div>
                    </div>

                    <div style={{ background: "#FFFFFF", padding: "10px 14px" }}>
                      <div
                        style={{
                          fontSize: 11,
                          color: "#52525B",
                          fontWeight: 600,
                        }}
                      >
                        วันเริ่มต้น – วันสิ้นสุด & ระยะเวลา
                      </div>
                      <div
                        className="mono-num"
                        style={{
                          fontSize: 13.5,
                          fontWeight: 700,
                          color: "#18181B",
                          marginTop: 2,
                        }}
                      >
                        {formatDateThaiShort(activeModalContract.start_date)} –{" "}
                        {formatDateThaiShort(activeModalContract.end_date)}
                      </div>
                      <div
                        className="mono-num"
                        style={{
                          fontSize: 11.5,
                          color: "#52525B",
                          marginTop: 2,
                        }}
                      >
                        {activeModalContract.duration_years} ปี{" "}
                        {activeModalContract.duration_months} เดือน (
                        {activeModalContract.total_months} เดือน)
                      </div>
                    </div>

                    <div style={{ background: "#FFFFFF", padding: "10px 14px" }}>
                      <div
                        style={{
                          fontSize: 11,
                          color: "#52525B",
                          fontWeight: 600,
                        }}
                      >
                        ค่าจ้าง / เดือน & ตลอดสัญญา
                      </div>
                      <div
                        className="mono-num"
                        style={{
                          fontSize: 14.5,
                          fontWeight: 700,
                          color: "#18181B",
                          marginTop: 2,
                        }}
                      >
                        ฿{formatMoney(activeModalContract.monthly_fee)}
                      </div>
                      <div
                        className="mono-num"
                        style={{
                          fontSize: 12,
                          fontWeight: 700,
                          color: "#C8102E",
                          marginTop: 2,
                        }}
                      >
                        รวม ฿{formatMoney(activeModalContract.total_contract_fee)}
                      </div>
                    </div>

                    <div style={{ background: "#FFFFFF", padding: "10px 14px" }}>
                      <div
                        style={{
                          fontSize: 11,
                          color: "#52525B",
                          fontWeight: 600,
                        }}
                      >
                        ยานพาหนะ & ระยะทางไป–กลับ
                      </div>
                      <div
                        className="mono-num"
                        style={{
                          fontSize: 13.5,
                          fontWeight: 700,
                          color: "#18181B",
                          marginTop: 2,
                        }}
                      >
                        {activeModalContract.vehicle_count} คัน ·{" "}
                        {formatNumber(activeModalContract.daily_distance_km)}{" "}
                        กม./วัน
                      </div>
                      <div
                        className="mono-num"
                        style={{
                          fontSize: 11.5,
                          color: "#52525B",
                          marginTop: 2,
                        }}
                      >
                        {formatNumber(activeModalContract.monthly_distance_km)}{" "}
                        กม./เดือน (×30)
                      </div>
                    </div>
                  </div>

                  {/* Schedule Timetable */}
                  <div>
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
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                          fontSize: 13,
                          fontWeight: 700,
                          color: "#18181B",
                        }}
                      >
                        <Clock size={14} color="#C8102E" />
                        <span>ตารางจุดจอดและเวลาเข้า–ออก</span>
                      </span>
                      <div style={{ display: "flex", gap: 4 }}>
                        {(
                          [
                            { key: "BOTH", label: "เทียบ ไป–กลับ" },
                            { key: "OUTBOUND", label: "เที่ยวไป" },
                            { key: "INBOUND", label: "เที่ยวกลับ" },
                          ] as const
                        ).map((tab) => (
                          <button
                            key={tab.key}
                            type="button"
                            className={`bo-seg-btn ${
                              modalScheduleView === tab.key
                                ? "is-active-red"
                                : ""
                            }`}
                            onClick={() => setModalScheduleView(tab.key)}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <ScheduleStopsTable
                      stops={activeModalContract.stops}
                      view={modalScheduleView}
                    />
                  </div>

                  {/* Vehicles Table */}
                  <div>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        fontSize: 13,
                        fontWeight: 700,
                        color: "#18181B",
                        marginBottom: 8,
                      }}
                    >
                      <Truck size={14} color="#C8102E" />
                      <span>
                        ทะเบียนรถประจำสัญญา ({activeModalContract.vehicle_count}{" "}
                        คัน)
                      </span>
                    </div>
                    <table
                      style={{
                        width: "100%",
                        borderCollapse: "collapse",
                        fontSize: 12.5,
                        border: "1px solid #D6D3CE",
                      }}
                    >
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
                          <th style={{ padding: "7px 10px", width: 50 }}>#</th>
                          <th style={{ padding: "7px 10px" }}>ทะเบียนรถ</th>
                          <th style={{ padding: "7px 10px" }}>ประเภทรถ</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeModalContract.vehicles.length === 0 ? (
                          <tr>
                            <td
                              colSpan={3}
                              style={{
                                padding: 14,
                                textAlign: "center",
                                color: "#71717A",
                              }}
                            >
                              ยังไม่มีข้อมูลทะเบียนรถ
                            </td>
                          </tr>
                        ) : (
                          activeModalContract.vehicles.map((v, idx) => (
                            <tr
                              key={v.id ?? idx}
                              style={{ borderBottom: "1px solid #E4E4E7" }}
                            >
                              <td
                                className="mono-num"
                                style={{ padding: "7px 10px", color: "#71717A" }}
                              >
                                {idx + 1}
                              </td>
                              <td
                                className="mono-num"
                                style={{
                                  padding: "7px 10px",
                                  fontWeight: 700,
                                  color: "#18181B",
                                }}
                              >
                                {v.license_plate}
                              </td>
                              <td
                                style={{
                                  padding: "7px 10px",
                                  color: "#52525B",
                                }}
                              >
                                {v.vehicle_type || "-"}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Route Career Summary Strip */}
                  {modalHistory && (
                    <div
                      style={{
                        padding: "10px 14px",
                        background: "#18181B",
                        color: "#FFFFFF",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        flexWrap: "wrap",
                        gap: 8,
                        fontSize: 12.5,
                      }}
                    >
                      <span>
                        ประวัติสะสมเส้นทางนี้:{" "}
                        <strong className="mono-num">
                          {modalHistory.career_summary.total_contracts}
                        </strong>{" "}
                        สัญญา · รวมระยะเวลา{" "}
                        <strong className="mono-num">
                          {modalHistory.career_summary.total_months}
                        </strong>{" "}
                        เดือน
                      </span>
                      <span>
                        งบประมาณสะสม:{" "}
                        <strong
                          className="mono-num"
                          style={{ color: "#FCD34D" }}
                        >
                          ฿{formatMoney(modalHistory.career_summary.total_budget)}
                        </strong>
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div
              style={{
                padding: "12px 20px",
                background: "#F7F6F2",
                borderTop: "1px solid #D6D3CE",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 8,
                flexWrap: "wrap",
                flexShrink: 0,
              }}
            >
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {activeModalContract?.pdf_url ? (
                  <a
                    href={activeModalContract.pdf_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="bo-btn bo-btn-primary"
                  >
                    <FileText size={14} />
                    <span>เปิดดูไฟล์สัญญา PDF</span>
                  </a>
                ) : (
                  <button type="button" disabled className="bo-btn">
                    <FileText size={14} />
                    <span>ไม่มีไฟล์ PDF</span>
                  </button>
                )}

                <Link
                  to={`/backoffice/routes?routeId=${modalRoute.id}`}
                  className="bo-btn"
                >
                  <span>จัดการเส้นทางนี้</span>
                  <ExternalLink size={13} />
                </Link>
              </div>

              <button
                type="button"
                className="bo-btn"
                onClick={() => setModalRoute(null)}
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

