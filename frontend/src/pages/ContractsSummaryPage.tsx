import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Clock,
  Download,
  ExternalLink,
  FileText,
  History,
  Printer,
  RotateCcw,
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
import { printContractTimetable } from "../utils/printTimetable";
import { swal } from "../utils/swal";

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

interface VehicleTypeVisual {
  label: string;
  accentBar: string;
}

function getVehicleTypeVisual(raw: string): VehicleTypeVisual {
  const trimmed = raw.trim();
  const normalized = trimmed.replace(/^(\d+\s*ล้อ)\s*(\d+)/, "$1 · $2");
  const compact = trimmed.replace(/\s+/g, "");

  // Monochrome zinc hierarchy per backoffice_design.md (Swiss Grid & Official Ledger)
  if (compact.includes("10ล้อ") || compact.includes("12ล้อ") || /6ล้อ.*(6|7|8|9|10)ตัน/.test(compact)) {
    return { label: normalized, accentBar: "#18181B" };
  }
  if (/6ล้อ.*4ตัน/.test(compact)) {
    return { label: normalized, accentBar: "#52525B" };
  }
  if (compact.includes("6ล้อ")) {
    return { label: normalized, accentBar: "#71717A" };
  }
  if (compact.includes("4ล้อ")) {
    return { label: normalized, accentBar: "#A1A1AA" };
  }
  return { label: normalized, accentBar: "#D6D3CE" };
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

        // Fallback when backend hasn't been rebuilt yet to return `vehicle_plates`, `vehicle_types`, or stop counts
        const missing = list.filter(
          (r) =>
            r.active_contract_id &&
            (r.vehicle_plates === undefined ||
              r.vehicle_types === undefined ||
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
            {
              plates: string[];
              types: string[];
              stopCount: number;
              timedStopCount: number;
              scheduleCount: number;
            }
          >();
          for (const res of results) {
            if (res.status === "fulfilled") {
              const schedSet = new Set(
                res.value.stops.map((s) => s.schedule_no ?? 1)
              );
              detailMap.set(res.value.id, {
                plates: res.value.vehicles.map((v) => v.license_plate),
                types: res.value.vehicles.map((v) => v.vehicle_type?.trim() ?? ""),
                stopCount: res.value.stops.length,
                timedStopCount: res.value.stops.filter((s) =>
                  Boolean(s.arrival_time || s.departure_time)
                ).length,
                scheduleCount: schedSet.size,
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
                vehicle_types: r.vehicle_types ?? info.types,
                stop_count: r.stop_count ?? info.stopCount,
                timed_stop_count: r.timed_stop_count ?? info.timedStopCount,
                schedule_count: r.schedule_count ?? info.scheduleCount,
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
        (r.vehicle_plates ?? []).some((p) => p.toLowerCase().includes(q)) ||
        (r.vehicle_types ?? []).some((t) => t.toLowerCase().includes(q))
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

  const hasActiveFilters =
    search.trim().length > 0 ||
    employerFilter !== "ALL" ||
    statusFilter !== "ALL" ||
    scheduleFilter !== "ALL";

  const clearAllFilters = () => {
    setSearch("");
    setEmployerFilter("ALL");
    setStatusFilter("ALL");
    setScheduleFilter("ALL");
  };

  const handleExportCsv = () => {
    const csvEscape = (value: string | number | null | undefined) => {
      const str = value === null || value === undefined ? "" : String(value);
      return `"${str.replace(/"/g, '""')}"`;
    };

    const headers = [
      "รหัสเส้นทาง",
      "ชื่อเส้นทาง",
      "เลขที่สัญญา",
      "ผู้ว่าจ้าง",
      "ผู้รับจ้าง",
      "ทะเบียนรถ",
      "ประเภทรถ",
      "วันเริ่มต้น",
      "วันสิ้นสุด",
      "ระยะเวลา (เดือน)",
      "ค่าจ้าง/เดือน (บาท)",
      "มูลค่าตลอดสัญญา (บาท)",
      "สถานะตารางเวลา",
      "สถานะสัญญา",
    ];

    const rows = filteredAndSorted.map((r) => {
      const sched = getRouteScheduleState(r);
      const schedPrefix =
        (r.schedule_count ?? 1) > 1 ? `${r.schedule_count} ตาราง · ` : "";
      const schedText =
        sched === "NO_CONTRACT"
          ? "-"
          : sched === "COMPLETE"
          ? `เพิ่มแล้ว (${schedPrefix}${r.stop_count} จุด)`
          : sched === "PARTIAL"
          ? `ไม่ครบ (${schedPrefix}${r.timed_stop_count}/${r.stop_count})`
          : sched === "NO_TIME"
          ? `ยังไม่ลงเวลา (${schedPrefix}${r.stop_count} จุด)`
          : sched === "NONE"
          ? "ยังไม่เพิ่มเวลา"
          : "-";

      const statusText = !r.active_contract_id
        ? "NO CONTRACT"
        : r.days_remaining !== null && r.days_remaining < 0
        ? "EXPIRED"
        : r.days_remaining !== null && r.days_remaining <= 90
        ? `ใกล้หมด (เหลือ ${r.days_remaining} วัน)`
        : "ACTIVE";

      return [
        r.route_code,
        r.name,
        r.contract_number ?? "",
        r.employer_name ?? "",
        r.vendor_name ?? "",
        (r.vehicle_plates ?? []).join(" / "),
        (r.vehicle_types ?? []).filter(Boolean).join(" / "),
        r.start_date ?? "",
        r.end_date ?? "",
        r.total_months ?? "",
        r.monthly_fee ?? "",
        r.total_contract_fee ?? "",
        schedText,
        statusText,
      ]
        .map(csvEscape)
        .join(",");
    });

    const csv = "\uFEFF" + [headers.map(csvEscape).join(","), ...rows].join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const today = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `contracts-summary-${today}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    swal.toast({
      icon: "success",
      title: "ส่งออกไฟล์ CSV เรียบร้อย",
      text: `ส่งออกตารางสรุปสัญญาจำนวน ${filteredAndSorted.length} เส้นทาง`,
    });
  };

  const schedulePct =
    summaryStats.withContract > 0
      ? Math.round((summaryStats.scheduleComplete / summaryStats.withContract) * 100)
      : 0;

  return (
    <div
      style={{
        padding: "14px 18px",
        background: "#F7F6F2",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
      }}
    >
      {/* Page Header */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-end",
          gap: 12,
          flexWrap: "wrap",
          marginBottom: 10,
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
            CONTRACT SUMMARY LEDGER
          </div>
          <h1
            style={{
              margin: "2px 0 0",
              fontSize: 18.5,
              fontWeight: 700,
              color: "#18181B",
              lineHeight: 1.25,
            }}
          >
            สรุปสัญญาแต่ละเส้นทาง
          </h1>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className="bo-btn bo-btn-sm"
            onClick={handleExportCsv}
            disabled={loading || filteredAndSorted.length === 0}
            title="ส่งออกรายการที่กรองเป็นไฟล์ CSV (รองรับภาษาไทยใน Excel)"
          >
            <Download size={13} />
            <span>ส่งออก CSV ({filteredAndSorted.length})</span>
          </button>
          <Link to="/backoffice/routes" className="bo-btn bo-btn-sm bo-btn-primary">
            <span>ไปหน้าจัดการเส้นทางและสัญญา</span>
            <ExternalLink size={13} />
          </Link>
        </div>
      </div>

      {error && (
        <div
          style={{
            marginBottom: 10,
            padding: "8px 12px",
            background: "#FEF2F2",
            border: "1px solid #FCA5A5",
            color: "#991B1B",
            fontSize: 12.5,
            borderRadius: 2,
            flexShrink: 0,
          }}
        >
          {error}
        </div>
      )}

      {/* 4-Column Swiss Grid KPI Strip (Interactive Quick-Filters) */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
          gap: 1,
          background: "#D6D3CE",
          border: "1px solid #D6D3CE",
          borderTop: "3px solid #C8102E",
          marginBottom: 10,
          flexShrink: 0,
        }}
      >
        <button
          type="button"
          className={`bo-kpi-btn ${statusFilter === "ACTIVE" ? "is-active" : ""}`}
          onClick={() =>
            setStatusFilter((prev) => (prev === "ACTIVE" ? "ALL" : "ACTIVE"))
          }
          title="คลิกเพื่อกรองเฉพาะเส้นทางที่มีสัญญาใช้งาน"
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 6,
            }}
          >
            <span style={{ fontSize: 11, color: "#52525B", fontWeight: 600 }}>
              มีสัญญาใช้งาน / ทั้งหมด
            </span>
            <span
              className="mono-num"
              style={{
                fontSize: 9.5,
                color: statusFilter === "ACTIVE" ? "#C8102E" : "#A1A1AA",
                fontWeight: 700,
              }}
            >
              {statusFilter === "ACTIVE" ? "FILTERED" : "FILTER"}
            </span>
          </div>
          <div
            className="mono-num"
            style={{
              fontSize: 18,
              fontWeight: 700,
              color: "#18181B",
              marginTop: 2,
            }}
          >
            {summaryStats.withContract} / {summaryStats.total}{" "}
            <span style={{ fontSize: 12, fontWeight: 500, color: "#52525B" }}>
              เส้นทาง
            </span>
          </div>
          <div style={{ fontSize: 11, color: "#71717A", marginTop: 1 }}>
            ยังไม่มีสัญญา {summaryStats.none} เส้นทาง
          </div>
        </button>

        <button
          type="button"
          className={`bo-kpi-btn ${
            scheduleFilter === "MISSING" ? "is-active" : ""
          }`}
          onClick={() =>
            setScheduleFilter((prev) =>
              prev === "MISSING" ? "ALL" : "MISSING"
            )
          }
          title="คลิกเพื่อกรองเฉพาะเส้นทางที่ยังไม่ได้เพิ่มตารางเวลาเข้า-ออก หรือยังกรอกไม่ครบ"
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 6,
            }}
          >
            <span style={{ fontSize: 11, color: "#52525B", fontWeight: 600 }}>
              ความครบถ้วนตารางเวลา
            </span>
            <span
              className="mono-num"
              style={{
                fontSize: 9.5,
                color: scheduleFilter === "MISSING" ? "#C8102E" : "#A1A1AA",
                fontWeight: 700,
              }}
            >
              {scheduleFilter === "MISSING" ? "FILTERED" : "FILTER"}
            </span>
          </div>
          <div
            className="mono-num"
            style={{
              fontSize: 18,
              fontWeight: 700,
              color:
                summaryStats.scheduleMissing > 0 ? "#92400E" : "#065F46",
              marginTop: 2,
            }}
          >
            {summaryStats.scheduleComplete}/{summaryStats.withContract}{" "}
            <span style={{ fontSize: 12, fontWeight: 500, color: "#52525B" }}>
              ({schedulePct}%)
            </span>
          </div>
          <div className="bo-progress-track" style={{ marginTop: 4 }}>
            <div
              className="bo-progress-fill"
              style={{
                width: `${schedulePct}%`,
                background:
                  summaryStats.scheduleMissing > 0 ? "#D97706" : "#059669",
              }}
            />
          </div>
          <div style={{ fontSize: 11, color: "#71717A", marginTop: 3 }}>
            ยังไม่เพิ่ม/ไม่ครบ {summaryStats.scheduleMissing} เส้นทาง
          </div>
        </button>

        <div style={{ background: "#FFFFFF", padding: "10px 14px" }}>
          <div style={{ fontSize: 11, color: "#52525B", fontWeight: 600 }}>
            ค่าจ้างรวมต่อเดือน (ที่แสดง)
          </div>
          <div
            className="mono-num"
            style={{
              fontSize: 18,
              fontWeight: 700,
              color: "#18181B",
              marginTop: 2,
            }}
          >
            ฿{formatMoney(filteredTotals.monthly)}
          </div>
          <div
            className="mono-num"
            style={{ fontSize: 11, color: "#C8102E", fontWeight: 600, marginTop: 1 }}
          >
            ตลอดสัญญา ฿{formatMoney(filteredTotals.total)}
          </div>
          <div className="mono-num" style={{ fontSize: 10.5, color: "#71717A", marginTop: 1 }}>
            {filteredAndSorted.length} เส้นทาง · {filteredTotals.vehicles} คัน
          </div>
        </div>

        <button
          type="button"
          className={`bo-kpi-btn ${
            statusFilter === "EXPIRING" ? "is-active" : ""
          }`}
          onClick={() =>
            setStatusFilter((prev) =>
              prev === "EXPIRING" ? "ALL" : "EXPIRING"
            )
          }
          title="คลิกเพื่อกรองเฉพาะสัญญาที่ใกล้หมดอายุ (≤ 90 วัน) หรือเกินกำหนด"
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 6,
            }}
          >
            <span style={{ fontSize: 11, color: "#52525B", fontWeight: 600 }}>
              ติดตามอายุสัญญา (≤ 90 วัน)
            </span>
            <span
              className="mono-num"
              style={{
                fontSize: 9.5,
                color: statusFilter === "EXPIRING" ? "#C8102E" : "#A1A1AA",
                fontWeight: 700,
              }}
            >
              {statusFilter === "EXPIRING" ? "FILTERED" : "FILTER"}
            </span>
          </div>
          <div
            className="mono-num"
            style={{
              fontSize: 18,
              fontWeight: 700,
              color:
                summaryStats.expired > 0
                  ? "#991B1B"
                  : summaryStats.expiring > 0
                  ? "#92400E"
                  : "#065F46",
              marginTop: 2,
            }}
          >
            {summaryStats.expiring + summaryStats.expired}{" "}
            <span style={{ fontSize: 12, fontWeight: 500, color: "#52525B" }}>
              เส้นทาง
            </span>
          </div>
          <div style={{ fontSize: 11, color: "#71717A", marginTop: 1 }}>
            ใกล้หมด {summaryStats.expiring} · เกินกำหนด {summaryStats.expired}
          </div>
        </button>
      </div>

      {/* Filter & Search Toolbar */}
      <div
        style={{
          background: "#FFFFFF",
          border: "1px solid #D6D3CE",
          padding: "8px 12px",
          marginBottom: 10,
          display: "flex",
          alignItems: "center",
          gap: 8,
          flexWrap: "wrap",
          flexShrink: 0,
        }}
      >
        <div style={{ position: "relative", flex: "1 1 220px" }}>
          <Search
            size={14}
            color="#71717A"
            style={{ position: "absolute", left: 10, top: 10 }}
          />
          <input
            className="bo-input"
            style={{ height: 34, paddingLeft: 30, paddingRight: search ? 28 : 10, fontSize: 12.5 }}
            placeholder="ค้นหารหัส, ชื่อเส้นทาง, เลขสัญญา, ผู้ว่าจ้าง, ผู้รับจ้าง, ทะเบียนรถ, ประเภทรถ..."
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
                top: 6,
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

        <div style={{ width: 185 }}>
          <select
            className="bo-select"
            style={{ height: 34, fontSize: 12.5 }}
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

        <div style={{ width: 175 }}>
          <select
            className="bo-select"
            style={{ height: 34, fontSize: 12.5 }}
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

        <div style={{ display: "flex", gap: 4, flexWrap: "wrap", alignItems: "center" }}>
          {(
            [
              { key: "ALL", label: "ทั้งหมด" },
              { key: "ACTIVE", label: "มีสัญญาใช้งาน" },
              { key: "EXPIRING", label: "ใกล้หมด/เกินกำหนด" },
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
          {hasActiveFilters && (
            <button
              type="button"
              className="bo-btn bo-btn-sm"
              onClick={clearAllFilters}
              title="ล้างตัวกรองทั้งหมด"
              style={{ marginLeft: 2 }}
            >
              <RotateCcw size={12} />
              <span>ล้างตัวกรอง</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Summary Ledger Table */}
      <div
        style={{
          background: "#FFFFFF",
          border: "1px solid #D6D3CE",
          borderRadius: 2,
          overflow: "hidden",
          flex: 1,
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
        }}
      >
        <div
          style={{
            padding: "7px 12px",
            background: "#FAF9F6",
            borderBottom: "1px solid #D6D3CE",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 8,
            flexWrap: "wrap",
            fontSize: 12,
            color: "#52525B",
            flexShrink: 0,
          }}
        >
          <span>
            แสดง{" "}
            <strong className="mono-num" style={{ color: "#18181B" }}>
              {filteredAndSorted.length}
            </strong>{" "}
            จาก{" "}
            <span className="mono-num">{routes.length}</span> เส้นทาง
          </span>
          <span>คลิกที่แถวเพื่อดูรายละเอียดสัญญา หรือคลิกไอคอนด้านขวาเพื่อเปิดหน้าจัดการทันที</span>
        </div>

        <div
          className="bo-scroll"
          style={{
            flex: 1,
            minHeight: 0,
            overflow: "auto",
          }}
        >
          <table
            style={{
              width: "100%",
              borderCollapse: "collapse",
              fontSize: 12.5,
            }}
          >
            <thead style={{ position: "sticky", top: 0, zIndex: 2 }}>
              <tr
                style={{
                  background: "#F7F6F2",
                  borderBottom: "1px solid #D6D3CE",
                  textAlign: "left",
                  fontSize: 11.5,
                  color: "#52525B",
                }}
              >
                <th style={{ padding: "8px 8px", width: 52, whiteSpace: "nowrap" }}>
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
                      gap: 3,
                    }}
                  >
                    <span>รหัส</span>
                    {renderSortIcon("route_code")}
                  </button>
                </th>
                <th style={{ padding: "8px 8px" }}>
                  ชื่อเส้นทาง
                </th>
                <th style={{ padding: "8px 8px", whiteSpace: "nowrap" }}>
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
                      gap: 3,
                    }}
                  >
                    <span>ผู้ว่าจ้าง</span>
                    {renderSortIcon("employer_name")}
                  </button>
                </th>
                <th style={{ padding: "8px 8px" }}>
                  ผู้รับจ้าง
                </th>
                <th style={{ padding: "8px 8px", whiteSpace: "nowrap" }}>
                  ทะเบียน / ประเภทรถ
                </th>
                <th style={{ padding: "8px 8px", whiteSpace: "nowrap" }}>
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
                      gap: 3,
                    }}
                  >
                    <span>ช่วงสัญญา</span>
                    {renderSortIcon("end_date")}
                  </button>
                </th>
                <th
                  style={{
                    padding: "8px 8px",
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
                      gap: 3,
                    }}
                  >
                    <span>ค่าจ้าง/เดือน</span>
                    {renderSortIcon("monthly_fee")}
                  </button>
                </th>
                <th style={{ padding: "8px 8px", textAlign: "center", whiteSpace: "nowrap" }}>
                  ตารางเวลา
                </th>
                <th style={{ padding: "8px 8px", textAlign: "center", whiteSpace: "nowrap" }}>
                  สถานะ
                </th>
                <th style={{ padding: "8px 8px", textAlign: "center", width: 46, whiteSpace: "nowrap" }}>
                  จัดการ
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                Array.from({ length: 8 }).map((_, idx) => (
                  <tr key={`skel-${idx}`} style={{ borderBottom: "1px solid #E7E5E0" }}>
                    <td style={{ padding: "9px 8px" }}>
                      <div className="bo-skeleton" style={{ height: 14, width: 32 }} />
                    </td>
                    <td style={{ padding: "9px 8px" }}>
                      <div className="bo-skeleton" style={{ height: 14, width: "78%", marginBottom: 4 }} />
                      <div className="bo-skeleton" style={{ height: 10, width: "45%" }} />
                    </td>
                    <td style={{ padding: "9px 8px" }}>
                      <div className="bo-skeleton" style={{ height: 14, width: 76 }} />
                    </td>
                    <td style={{ padding: "9px 8px" }}>
                      <div className="bo-skeleton" style={{ height: 14, width: 110 }} />
                    </td>
                    <td style={{ padding: "9px 8px" }}>
                      <div className="bo-skeleton" style={{ height: 18, width: 80 }} />
                    </td>
                    <td style={{ padding: "9px 8px" }}>
                      <div className="bo-skeleton" style={{ height: 14, width: 118, marginBottom: 4 }} />
                      <div className="bo-skeleton" style={{ height: 10, width: 86 }} />
                    </td>
                    <td style={{ padding: "9px 8px" }}>
                      <div className="bo-skeleton" style={{ height: 14, width: 74, marginLeft: "auto" }} />
                    </td>
                    <td style={{ padding: "9px 8px" }}>
                      <div className="bo-skeleton" style={{ height: 18, width: 84, margin: "0 auto" }} />
                    </td>
                    <td style={{ padding: "9px 8px" }}>
                      <div className="bo-skeleton" style={{ height: 18, width: 56, margin: "0 auto" }} />
                    </td>
                    <td style={{ padding: "9px 8px" }}>
                      <div className="bo-skeleton" style={{ height: 24, width: 24, margin: "0 auto" }} />
                    </td>
                  </tr>
                ))
              ) : filteredAndSorted.length === 0 ? (
                <tr>
                  <td
                    colSpan={10}
                    style={{ padding: 36, textAlign: "center", color: "#71717A" }}
                  >
                    <div style={{ marginBottom: hasActiveFilters ? 10 : 0 }}>
                      ไม่พบข้อมูลเส้นทางตามเงื่อนไขที่กรอง
                    </div>
                    {hasActiveFilters && (
                      <button
                        type="button"
                        className="bo-btn bo-btn-sm"
                        onClick={clearAllFilters}
                      >
                        <RotateCcw size={12} />
                        <span>ล้างตัวกรองทั้งหมด</span>
                      </button>
                    )}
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
                            padding: "8px 8px",
                            fontWeight: 700,
                            color: "#C8102E",
                            whiteSpace: "nowrap",
                            borderLeft: r.active_contract_id
                              ? "3px solid #C8102E"
                              : "3px solid transparent",
                          }}
                        >
                          {r.route_code}
                        </td>
                        <td style={{ padding: "8px 8px" }}>
                          <div style={{ fontWeight: 700, color: "#18181B", lineHeight: 1.3 }}>
                            {r.name}
                          </div>
                          {r.contract_number && (
                            <div
                              className="mono-num"
                              style={{ fontSize: 10.5, color: "#71717A", marginTop: 1 }}
                            >
                              สัญญา {r.contract_number}
                            </div>
                          )}
                        </td>
                        <td style={{ padding: "8px 8px", color: "#18181B", whiteSpace: "nowrap" }}>
                          {r.employer_name || (
                            <span style={{ color: "#A1A1AA" }}>-</span>
                          )}
                        </td>
                        <td style={{ padding: "8px 8px", color: "#18181B", lineHeight: 1.3 }}>
                          {r.vendor_name || (
                            <span style={{ color: "#A1A1AA" }}>-</span>
                          )}
                        </td>
                        <td style={{ padding: "8px 8px" }}>
                          {r.vehicle_plates && r.vehicle_plates.length > 0 ? (
                            <div
                              style={{
                                display: "flex",
                                flexDirection: "column",
                                alignItems: "flex-start",
                                gap: 4,
                              }}
                            >
                              {r.vehicle_plates.map((plate, idx) => {
                                const rawType = (r.vehicle_types?.[idx] ?? "").trim();
                                const vStyle = rawType ? getVehicleTypeVisual(rawType) : null;
                                return (
                                  <div
                                    key={`${r.id}-plate-${idx}`}
                                    style={{
                                      display: "inline-flex",
                                      flexDirection: "column",
                                      borderRadius: 2,
                                      border: "1px solid #D6D3CE",
                                      borderLeft: `3px solid ${vStyle ? vStyle.accentBar : "#D6D3CE"}`,
                                      background: "#FFFFFF",
                                      overflow: "hidden",
                                    }}
                                  >
                                    <span
                                      className="mono-num"
                                      style={{
                                        padding: "2px 8px",
                                        fontSize: 11,
                                        fontWeight: 700,
                                        color: "#18181B",
                                        letterSpacing: "0.01em",
                                        whiteSpace: "nowrap",
                                        lineHeight: 1.3,
                                      }}
                                    >
                                      {plate}
                                    </span>
                                    {vStyle && (
                                      <span
                                        className="mono-num"
                                        style={{
                                          display: "inline-flex",
                                          alignItems: "center",
                                          gap: 4,
                                          padding: "2px 8px",
                                          background: "#F7F6F2",
                                          borderTop: "1px solid #E4E4E7",
                                          color: "#52525B",
                                          fontSize: 10,
                                          fontWeight: 600,
                                          whiteSpace: "nowrap",
                                          lineHeight: 1.25,
                                        }}
                                      >
                                        <Truck
                                          size={10}
                                          color="#52525B"
                                          strokeWidth={2}
                                          style={{ flexShrink: 0 }}
                                        />
                                        <span>{vStyle.label}</span>
                                      </span>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <span style={{ color: "#A1A1AA" }}>-</span>
                          )}
                        </td>
                        <td
                          className="mono-num"
                          style={{ padding: "8px 8px", whiteSpace: "nowrap" }}
                        >
                          {r.start_date || r.end_date ? (
                            <div>
                              <div style={{ fontSize: 11.5, color: "#18181B" }}>
                                {r.start_date ? formatDateThaiShort(r.start_date) : "-"}
                                {" – "}
                                {r.end_date ? formatDateThaiShort(r.end_date) : "-"}
                              </div>
                              <div
                                style={{
                                  fontSize: 10.5,
                                  color: "#71717A",
                                  marginTop: 1,
                                  display: "flex",
                                  alignItems: "center",
                                  gap: 5,
                                }}
                              >
                                {r.total_months !== null && (
                                  <span>
                                    {r.duration_years ?? 0} ปี {r.duration_months ?? 0} ด. ({r.total_months} ด.)
                                  </span>
                                )}
                                {(expiring || expired) && (
                                  <span
                                    style={{
                                      fontWeight: 700,
                                      color: expired ? "#991B1B" : "#92400E",
                                    }}
                                  >
                                    {expired
                                      ? `· เกิน ${Math.abs(days!)} วัน`
                                      : `· เหลือ ${days} วัน`}
                                  </span>
                                )}
                              </div>
                            </div>
                          ) : (
                            <span style={{ color: "#A1A1AA" }}>-</span>
                          )}
                        </td>
                        <td
                          className="mono-num"
                          style={{
                            padding: "8px 8px",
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
                        <td style={{ padding: "8px 8px", textAlign: "center", whiteSpace: "nowrap" }}>
                          {(() => {
                            const st = getRouteScheduleState(r);
                            const multiPrefix =
                              (r.schedule_count ?? 1) > 1
                                ? `${r.schedule_count} ตาราง · `
                                : "";
                            if (st === "NO_CONTRACT") {
                              return <span style={{ color: "#A1A1AA" }}>-</span>;
                            }
                            if (st === "UNKNOWN") {
                              return (
                                <span style={{ color: "#71717A", fontSize: 11 }}>
                                  ตรวจสอบ...
                                </span>
                              );
                            }
                            if (st === "COMPLETE") {
                              return (
                                <span className="badge badge-active">
                                  <Clock size={10} />
                                  เพิ่มแล้ว ({multiPrefix}{r.stop_count} จุด)
                                </span>
                              );
                            }
                            if (st === "PARTIAL") {
                              return (
                                <span className="badge badge-warn">
                                  <Clock size={10} />
                                  ไม่ครบ ({multiPrefix}{r.timed_stop_count}/{r.stop_count})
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
                                  ยังไม่ลงเวลา ({multiPrefix}{r.stop_count} จุด)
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
                        <td style={{ padding: "8px 8px", textAlign: "center", whiteSpace: "nowrap" }}>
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
                        <td
                          style={{ padding: "8px 8px", textAlign: "center" }}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Link
                            to={`/backoffice/routes?routeId=${r.id}`}
                            className="bo-icon-btn"
                            title={`เปิดจัดการเส้นทาง ${r.route_code}`}
                          >
                            <ExternalLink size={13} />
                          </Link>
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
                      position: "sticky",
                      bottom: 0,
                      zIndex: 2,
                    }}
                  >
                    <td colSpan={6} style={{ padding: "9px 10px" }}>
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
                        padding: "9px 8px",
                        textAlign: "right",
                        color: "#FCD34D",
                        whiteSpace: "nowrap",
                      }}
                    >
                      ฿{formatMoney(filteredTotals.monthly)}
                    </td>
                    <td colSpan={3} style={{ padding: "9px 8px" }} />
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
            padding: 12,
          }}
          onClick={() => setModalRoute(null)}
        >
          <div
            style={{
              width: "min(1260px, calc(100vw - 24px))",
              maxHeight: "calc(100vh - 24px)",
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
            <div className="bo-scroll" style={{ flex: 1, overflowY: "auto", padding: 20 }}>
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
                          <th style={{ padding: "7px 10px", textAlign: "right" }}>
                            ปริมาตรบรรทุก
                          </th>
                          <th style={{ padding: "7px 10px", textAlign: "right" }}>
                            อัตราสิ้นเปลือง
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeModalContract.vehicles.length === 0 ? (
                          <tr>
                            <td
                              colSpan={5}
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
                              <td style={{ padding: "7px 10px" }}>
                                {v.vehicle_type ? (() => {
                                  const vStyle = getVehicleTypeVisual(v.vehicle_type);
                                  return (
                                    <span
                                      className="mono-num"
                                      style={{
                                        display: "inline-flex",
                                        alignItems: "center",
                                        gap: 5,
                                        padding: "2px 8px",
                                        borderRadius: 2,
                                        background: "#F7F6F2",
                                        border: "1px solid #D6D3CE",
                                        borderLeft: `3px solid ${vStyle.accentBar}`,
                                        color: "#18181B",
                                        fontSize: 11,
                                        fontWeight: 600,
                                        whiteSpace: "nowrap",
                                      }}
                                    >
                                      <Truck
                                        size={11}
                                        color="#52525B"
                                        strokeWidth={2}
                                        style={{ flexShrink: 0 }}
                                      />
                                      <span>{vStyle.label}</span>
                                    </span>
                                  );
                                })() : (
                                  <span style={{ color: "#A1A1AA" }}>-</span>
                                )}
                              </td>
                              <td
                                className="mono-num"
                                style={{
                                  padding: "7px 10px",
                                  textAlign: "right",
                                  color: "#18181B",
                                }}
                              >
                                {v.cargo_volume_m3 != null
                                  ? `${Number(v.cargo_volume_m3).toFixed(2)} ลบ.ม.`
                                  : "-"}
                              </td>
                              <td
                                className="mono-num"
                                style={{
                                  padding: "7px 10px",
                                  textAlign: "right",
                                  color: "#52525B",
                                }}
                              >
                                {v.fuel_consumption_km_per_l != null
                                  ? `${Number(v.fuel_consumption_km_per_l)} กม./ลิตร`
                                  : "-"}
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
                {activeModalContract && (
                  <button
                    type="button"
                    className="bo-btn"
                    onClick={() => printContractTimetable(activeModalContract)}
                  >
                    <Printer size={14} />
                    <span>พิมพ์ใบตาราง A4</span>
                  </button>
                )}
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

