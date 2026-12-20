import { Fragment, useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  MapPin,
  RotateCcw,
  Search,
  Table2,
  X,
} from "lucide-react";
import { SELECTED_ROUTE_PALETTE } from "../map/routeOverlap";
import type { ActiveRouteMapItem, MapStopPoint } from "../types";
import {
  buildEmployerFilterOptions,
  formatNumber,
  formatTimeShort,
} from "../utils/contractCalc";

type SortField =
  | "outbound_dep"
  | "inbound_dep"
  | "route_code"
  | "route_name"
  | "employer_name";
type SortDir = "asc" | "desc";
type TimeSlotFilter = "ALL" | "MORNING" | "AFTERNOON" | "EVENING" | "UNTIMED";

interface ScheduleRowItem {
  rowKey: string;
  route: ActiveRouteMapItem;
  scheduleNo: number;
  scheduleName: string;
  totalSchedulesInRoute: number;
  outbound: MapStopPoint[];
  inbound: MapStopPoint[];
  outOrigin: string | null;
  outDest: string | null;
  outDep: string | null;
  outArr: string | null;
  inOrigin: string | null;
  inDest: string | null;
  inDep: string | null;
  inArr: string | null;
  outDepMins: number | null;
  inDepMins: number | null;
  stopCount: number;
  timedStopCount: number;
}

interface Props {
  open: boolean;
  routes: ActiveRouteMapItem[];
  selectedContractIds: string[];
  routeColorById: Map<string, string>;
  initialEmployer: string;
  onClose: () => void;
  onToggleRoute: (route: ActiveRouteMapItem) => void;
  onFocusRouteOnMap: (route: ActiveRouteMapItem) => void;
  onShowSelectedOnMap: () => void;
}

function parseTimeMinutes(t: string | null | undefined): number | null {
  if (!t) return null;
  const parts = t.split(":");
  if (parts.length < 2) return null;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

function pickFirstTime(stops: MapStopPoint[], prefer: "dep" | "arr"): string | null {
  for (const s of stops) {
    const raw =
      prefer === "dep"
        ? s.departure_time ?? s.arrival_time
        : s.arrival_time ?? s.departure_time;
    if (raw) return formatTimeShort(raw);
  }
  return null;
}

function pickLastTime(stops: MapStopPoint[], prefer: "arr" | "dep"): string | null {
  for (let i = stops.length - 1; i >= 0; i--) {
    const s = stops[i];
    const raw =
      prefer === "arr"
        ? s.arrival_time ?? s.departure_time
        : s.departure_time ?? s.arrival_time;
    if (raw) return formatTimeShort(raw);
  }
  return null;
}

function formatStopTimeCell(s: MapStopPoint): string {
  const arr = s.arrival_time ? formatTimeShort(s.arrival_time) : null;
  const dep = s.departure_time ? formatTimeShort(s.departure_time) : null;
  if (arr && dep && arr !== dep) return `${arr}–${dep}`;
  return dep ?? arr ?? "--:--";
}

function buildScheduleRows(routes: ActiveRouteMapItem[]): ScheduleRowItem[] {
  const rows: ScheduleRowItem[] = [];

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
      const outbound = [...sc.outbound_stops].sort((a, b) => a.stop_order - b.stop_order);
      const inbound = [...sc.inbound_stops].sort((a, b) => a.stop_order - b.stop_order);

      const outOrigin = outbound[0]?.office_name ?? null;
      const outDest =
        outbound.length > 1 ? outbound[outbound.length - 1]?.office_name ?? null : null;
      const inOrigin = inbound[0]?.office_name ?? null;
      const inDest =
        inbound.length > 1 ? inbound[inbound.length - 1]?.office_name ?? null : null;

      const outDep = pickFirstTime(outbound, "dep");
      const outArr = outbound.length > 1 ? pickLastTime(outbound, "arr") : null;
      const inDep = pickFirstTime(inbound, "dep");
      const inArr = inbound.length > 1 ? pickLastTime(inbound, "arr") : null;

      const allStops = [...outbound, ...inbound];
      const timedStopCount = allStops.filter(
        (s) => Boolean(s.arrival_time || s.departure_time)
      ).length;

      rows.push({
        rowKey: `${r.contract_id}-s${sc.schedule_no}`,
        route: r,
        scheduleNo: sc.schedule_no,
        scheduleName: sc.schedule_name || `ตารางที่ ${sc.schedule_no}`,
        totalSchedulesInRoute: schedules.length,
        outbound,
        inbound,
        outOrigin,
        outDest,
        outDep,
        outArr,
        inOrigin,
        inDest,
        inDep,
        inArr,
        outDepMins: parseTimeMinutes(outDep),
        inDepMins: parseTimeMinutes(inDep),
        stopCount: allStops.length,
        timedStopCount,
      });
    }
  }

  return rows;
}

export function LandingRouteSummaryModal({
  open,
  routes,
  selectedContractIds,
  routeColorById,
  initialEmployer,
  onClose,
  onToggleRoute,
  onFocusRouteOnMap,
  onShowSelectedOnMap,
}: Props) {
  const [search, setSearch] = useState("");
  const [employerFilter, setEmployerFilter] = useState("ALL");
  const [timeSlot, setTimeSlot] = useState<TimeSlotFilter>("ALL");
  const [sortField, setSortField] = useState<SortField>("outbound_dep");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (open) {
      setEmployerFilter(initialEmployer || "ALL");
    }
  }, [open, initialEmployer]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [open, onClose]);

  const allScheduleRows = useMemo(() => buildScheduleRows(routes), [routes]);

  const employerOptions = useMemo(
    () => buildEmployerFilterOptions(routes),
    [routes]
  );

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = allScheduleRows.filter((row) => {
      if (
        employerFilter !== "ALL" &&
        row.route.employer_name.trim() !== employerFilter
      ) {
        return false;
      }

      if (timeSlot !== "ALL") {
        const mins = row.outDepMins ?? row.inDepMins;
        if (timeSlot === "UNTIMED") {
          if (mins !== null) return false;
        } else {
          if (mins === null) return false;
          if (timeSlot === "MORNING" && mins >= 12 * 60) return false;
          if (timeSlot === "AFTERNOON" && (mins < 12 * 60 || mins >= 18 * 60)) return false;
          if (timeSlot === "EVENING" && mins < 18 * 60) return false;
        }
      }

      if (!q) return true;
      return (
        row.route.route_code.toLowerCase().includes(q) ||
        row.route.route_name.toLowerCase().includes(q) ||
        row.scheduleName.toLowerCase().includes(q) ||
        row.route.employer_name.toLowerCase().includes(q) ||
        row.route.vendor_name.toLowerCase().includes(q) ||
        (row.route.vehicle_plates ?? []).some((p) => p.toLowerCase().includes(q)) ||
        row.outbound.some(
          (s) =>
            s.office_name.toLowerCase().includes(q) ||
            s.office_code.toLowerCase().includes(q)
        ) ||
        row.inbound.some(
          (s) =>
            s.office_name.toLowerCase().includes(q) ||
            s.office_code.toLowerCase().includes(q)
        )
      );
    });

    const dirMul = sortDir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortField === "outbound_dep") {
        const ma = a.outDepMins ?? 9999;
        const mb = b.outDepMins ?? 9999;
        if (ma !== mb) return (ma - mb) * dirMul;
        return a.route.route_code.localeCompare(b.route.route_code, "th");
      }
      if (sortField === "inbound_dep") {
        const ma = a.inDepMins ?? 9999;
        const mb = b.inDepMins ?? 9999;
        if (ma !== mb) return (ma - mb) * dirMul;
        return a.route.route_code.localeCompare(b.route.route_code, "th");
      }
      if (sortField === "route_code") {
        const na = Number(a.route.route_code);
        const nb = Number(b.route.route_code);
        if (!Number.isNaN(na) && !Number.isNaN(nb) && na !== nb) {
          return (na - nb) * dirMul;
        }
        const cmp = a.route.route_code.localeCompare(b.route.route_code, "th") * dirMul;
        return cmp !== 0 ? cmp : a.scheduleNo - b.scheduleNo;
      }
      if (sortField === "route_name") {
        return a.route.route_name.localeCompare(b.route.route_name, "th") * dirMul;
      }
      return (
        a.route.employer_name.localeCompare(b.route.employer_name, "th") * dirMul
      );
    });
  }, [allScheduleRows, search, employerFilter, timeSlot, sortField, sortDir]);

  const scheduleStats = useMemo(() => {
    const uniqueRouteIds = new Set<string>();
    let timedSchedules = 0;
    let minMins: number | null = null;
    let maxMins: number | null = null;
    let minLabel: string | null = null;
    let maxLabel: string | null = null;
    let totalVehicles = 0;
    let totalDailyKm = 0;

    for (const row of filteredAndSorted) {
      if (!uniqueRouteIds.has(row.route.contract_id)) {
        uniqueRouteIds.add(row.route.contract_id);
        totalVehicles += row.route.vehicle_count;
        totalDailyKm += row.route.daily_distance_km;
      }
      if (row.timedStopCount > 0) timedSchedules++;
      if (row.outDepMins !== null && row.outDep) {
        if (minMins === null || row.outDepMins < minMins) {
          minMins = row.outDepMins;
          minLabel = row.outDep;
        }
        if (maxMins === null || row.outDepMins > maxMins) {
          maxMins = row.outDepMins;
          maxLabel = row.outDep;
        }
      }
    }

    return {
      routeCount: uniqueRouteIds.size,
      scheduleCount: filteredAndSorted.length,
      timedSchedules,
      earliestOut: minLabel,
      latestOut: maxLabel,
      totalVehicles,
      totalDailyKm,
    };
  }, [filteredAndSorted]);

  const hasFilters =
    search.trim().length > 0 || employerFilter !== "ALL" || timeSlot !== "ALL";

  const allExpanded =
    filteredAndSorted.length > 0 &&
    filteredAndSorted.every((r) => expandedKeys.has(r.rowKey));

  const toggleExpand = (key: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleExpandAll = () => {
    if (allExpanded) {
      setExpandedKeys(new Set());
    } else {
      setExpandedKeys(new Set(filteredAndSorted.map((r) => r.rowKey)));
    }
  };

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
      return <ArrowUpDown size={11} style={{ opacity: 0.45 }} />;
    }
    return sortDir === "asc" ? (
      <ArrowUp size={11} color="#E30613" />
    ) : (
      <ArrowDown size={11} color="#E30613" />
    );
  };

  const handleExportCsv = () => {
    const csvEscape = (val: string | number | null | undefined) => {
      const s = val === null || val === undefined ? "" : String(val);
      return `"${s.replace(/"/g, '""')}"`;
    };
    const headers = [
      "รหัสเส้นทาง",
      "ชื่อเส้นทาง",
      "ตารางเวลา",
      "ผู้ว่าจ้าง",
      "ต้นทาง (เที่ยวไป)",
      "เวลาออก (เที่ยวไป)",
      "ปลายทาง (เที่ยวไป)",
      "เวลาถึง (เที่ยวไป)",
      "เวลาออก (เที่ยวกลับ)",
      "เวลาถึง (เที่ยวกลับ)",
      "รายละเอียดจุดจอดเที่ยวไป",
      "รายละเอียดจุดจอดเที่ยวกลับ",
      "จำนวนรถ (คัน)",
      "ระยะทาง/วัน (กม.)",
    ];
    const rows = filteredAndSorted.map((row) => {
      const outDetail = row.outbound
        .map((s) => `${s.stop_order}.${s.office_name}(${formatStopTimeCell(s)})`)
        .join(" -> ");
      const inDetail = row.inbound
        .map((s) => `${s.stop_order}.${s.office_name}(${formatStopTimeCell(s)})`)
        .join(" -> ");
      return [
        row.route.route_code,
        row.route.route_name,
        row.scheduleName,
        row.route.employer_name,
        row.outOrigin ?? "",
        row.outDep ?? "",
        row.outDest ?? "",
        row.outArr ?? "",
        row.inDep ?? "",
        row.inArr ?? "",
        outDetail,
        inDetail,
        row.route.vehicle_count,
        row.route.daily_distance_km,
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
    a.download = `postal-timetables-${today}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (!open) return null;

  const qLower = search.trim().toLowerCase();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ตารางสรุปเวลาเข้า–ออกเดินรถทุกเส้นทาง"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 60,
        width: "100vw",
        height: "100vh",
        background: "#FFFDF9",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
      }}
    >
        <div className="airmail-stripe" style={{ flexShrink: 0 }} />

        {/* Header */}
        <div
          style={{
            padding: "12px 18px",
            background: "#FFFDF9",
            borderBottom: "2px solid #1D2B44",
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
                color: "#E30613",
                letterSpacing: "0.06em",
              }}
            >
              POSTAL TIMETABLE DIRECTORY · ARRIVAL &amp; DEPARTURE SCHEDULE
            </div>
            <h2
              style={{
                margin: "2px 0 0",
                fontFamily: "var(--font-display)",
                fontSize: 19,
                fontWeight: 700,
                color: "#1D2B44",
                display: "flex",
                alignItems: "center",
                gap: 8,
              }}
            >
              <Clock size={18} color="#E30613" />
              <span>ตารางสรุปเวลาเข้า–ออกเดินรถทุกเส้นทาง</span>
            </h2>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              className="diorama-btn"
              onClick={toggleExpandAll}
              disabled={filteredAndSorted.length === 0}
              style={{ padding: "6px 11px", fontSize: 12 }}
              title="กางหรือพับตารางเวลาจุดจอดทั้งหมด"
            >
              <Table2 size={14} />
              <span>{allExpanded ? "พับจุดจอดทั้งหมด" : "กางจุดจอดทุกแถว"}</span>
            </button>
            <button
              type="button"
              className="diorama-btn"
              onClick={handleExportCsv}
              disabled={filteredAndSorted.length === 0}
              style={{ padding: "6px 11px", fontSize: 12 }}
              title="ส่งออกตารางเวลาเข้า–ออกเป็นไฟล์ CSV (เปิดใน Excel ได้)"
            >
              <Download size={14} />
              <span>ส่งออก CSV ({filteredAndSorted.length})</span>
            </button>
            <button
              type="button"
              className="diorama-btn"
              onClick={onClose}
              style={{ padding: "5px 10px", fontSize: 12 }}
              title="ปิดหน้าต่าง (ESC)"
            >
              <X size={15} />
              <span>ปิด</span>
              <kbd className="bo-kbd" style={{ marginLeft: 2 }}>
                ESC
              </kbd>
            </button>
          </div>
        </div>

        {/* 4-Cell Schedule-Focused KPI Strip */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
            gap: 1,
            background: "#D6D3CE",
            borderBottom: "1.5px solid #1D2B44",
            flexShrink: 0,
          }}
        >
          <div style={{ background: "#FAF7F2", padding: "9px 14px" }}>
            <div style={{ fontSize: 11, fontWeight: 600, color: "#52525B" }}>
              ตารางเดินรถ / เส้นทางที่แสดง
            </div>
            <div className="mono-num" style={{ fontSize: 17, fontWeight: 700, color: "#1D2B44", marginTop: 2 }}>
              {scheduleStats.scheduleCount}{" "}
              <span style={{ fontSize: 11.5, fontWeight: 500, color: "#52525B" }}>
                ตาราง · {scheduleStats.routeCount} เส้นทาง
              </span>
            </div>
          </div>

          <div style={{ background: "#FAF7F2", padding: "9px 14px" }}>
            <div style={{ fontSize: 11, fontWeight: 600, color: "#52525B" }}>
              ลงเวลาเข้า–ออกแล้ว
            </div>
            <div className="mono-num" style={{ fontSize: 17, fontWeight: 700, color: "#065F46", marginTop: 2 }}>
              {scheduleStats.timedSchedules} / {scheduleStats.scheduleCount}{" "}
              <span style={{ fontSize: 11.5, fontWeight: 500, color: "#52525B" }}>ตาราง</span>
            </div>
          </div>

          <div style={{ background: "#FAF7F2", padding: "9px 14px" }}>
            <div style={{ fontSize: 11, fontWeight: 600, color: "#52525B" }}>
              ช่วงเวลาออกเที่ยวไป (เช้าสุด – ดึกสุด)
            </div>
            <div className="mono-num" style={{ fontSize: 17, fontWeight: 700, color: "#E30613", marginTop: 2 }}>
              {scheduleStats.earliestOut && scheduleStats.latestOut
                ? `${scheduleStats.earliestOut} – ${scheduleStats.latestOut}`
                : "--:--"}
            </div>
          </div>

          <div style={{ background: "#FAF7F2", padding: "9px 14px" }}>
            <div style={{ fontSize: 11, fontWeight: 600, color: "#52525B" }}>
              รถปฏิบัติการ &amp; ระยะทางรวม
            </div>
            <div className="mono-num" style={{ fontSize: 17, fontWeight: 700, color: "#1D2B44", marginTop: 2 }}>
              {formatNumber(scheduleStats.totalVehicles)}{" "}
              <span style={{ fontSize: 11.5, fontWeight: 500, color: "#52525B" }}>
                คัน · {formatNumber(scheduleStats.totalDailyKm)} กม./วัน
              </span>
            </div>
          </div>
        </div>

        {/* Search, Employer & Time-of-Day Filter Toolbar */}
        <div
          style={{
            padding: "10px 14px",
            background: "#FFFDF9",
            borderBottom: "1px solid #D6D3CE",
            display: "flex",
            alignItems: "center",
            gap: 10,
            flexWrap: "wrap",
            flexShrink: 0,
          }}
        >
          <div style={{ position: "relative", flex: "1 1 260px" }}>
            <Search
              size={14}
              color="#71717A"
              style={{ position: "absolute", left: 10, top: 10 }}
            />
            <input
              className="bo-input"
              style={{ paddingLeft: 30, paddingRight: search ? 28 : 10, height: 34 }}
              placeholder="ค้นหาชื่อที่ทำการ/จุดจอด (เช่น วังโป่ง, สุโขทัย), รหัส, ชื่อเส้นทาง..."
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

          <div style={{ width: 205 }}>
            <select
              className="bo-select"
              style={{ height: 34 }}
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

          {/* Time-of-Day Filter Pills */}
          <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
            {(
              [
                { key: "ALL", label: "ทุกช่วงเวลา" },
                { key: "MORNING", label: "เช้า (00–12)" },
                { key: "AFTERNOON", label: "บ่าย (12–18)" },
                { key: "EVENING", label: "ค่ำ–ดึก (18–24)" },
                { key: "UNTIMED", label: "ยังไม่ลงเวลา" },
              ] as const
            ).map((slot) => (
              <button
                key={slot.key}
                type="button"
                className={`bo-seg-btn ${timeSlot === slot.key ? "is-active" : ""}`}
                onClick={() => setTimeSlot(slot.key)}
                style={{ height: 30, padding: "0 9px" }}
              >
                {slot.label}
              </button>
            ))}

            {hasFilters && (
              <button
                type="button"
                className="bo-btn bo-btn-sm"
                style={{ height: 30 }}
                onClick={() => {
                  setSearch("");
                  setEmployerFilter("ALL");
                  setTimeSlot("ALL");
                }}
              >
                <RotateCcw size={12} />
                <span>ล้าง</span>
              </button>
            )}
          </div>
        </div>

        {/* Scrollable Timetable Table */}
        <div
          className="bo-scroll"
          style={{
            flex: 1,
            minHeight: 0,
            overflow: "auto",
            overscrollBehavior: "contain",
            background: "#FFFFFF",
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
                  background: "#F4EFE6",
                  borderBottom: "1.5px solid #1D2B44",
                  textAlign: "left",
                  color: "#1D2B44",
                  fontSize: 11.5,
                }}
              >
                <th style={{ padding: "9px 6px", width: 34, textAlign: "center" }}>
                  เลือก
                </th>
                <th style={{ padding: "9px 8px", width: 62 }}>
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
                <th style={{ padding: "9px 10px", minWidth: 205 }}>
                  <button
                    type="button"
                    onClick={() => toggleSort("route_name")}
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
                    <span>เส้นทาง / ตารางเดินรถ</span>
                    {renderSortIcon("route_name")}
                  </button>
                </th>
                <th style={{ padding: "9px 10px", minWidth: 115 }}>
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
                <th style={{ padding: "9px 10px", minWidth: 175 }}>
                  <button
                    type="button"
                    onClick={() => toggleSort("outbound_dep")}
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
                    <span>เที่ยวไป (ออก → ถึง)</span>
                    {renderSortIcon("outbound_dep")}
                  </button>
                </th>
                <th style={{ padding: "9px 10px", minWidth: 175 }}>
                  <button
                    type="button"
                    onClick={() => toggleSort("inbound_dep")}
                    style={{
                      border: "none",
                      background: "transparent",
                      padding: 0,
                      font: "inherit",
                      fontWeight: 700,
                      color: "#1D2B44",
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                    }}
                  >
                    <span>เที่ยวกลับ (ออก → ถึง)</span>
                    {renderSortIcon("inbound_dep")}
                  </button>
                </th>
                <th style={{ padding: "9px 10px", minWidth: 220 }}>
                  จุดจอดที่ผ่าน (คลิกแถวเพื่อดูเวลาทุกจุด)
                </th>
                <th style={{ padding: "9px 10px", textAlign: "center", width: 136 }}>
                  จัดการ
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredAndSorted.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    style={{ padding: 36, textAlign: "center", color: "#71717A" }}
                  >
                    ไม่พบตารางเวลาเดินรถที่ตรงกับเงื่อนไขการค้นหา
                  </td>
                </tr>
              ) : (
                filteredAndSorted.map((row) => {
                  const r = row.route;
                  const checked = selectedContractIds.includes(r.contract_id);
                  const routeColor = checked
                    ? routeColorById.get(r.contract_id) ?? SELECTED_ROUTE_PALETTE[0]
                    : "#1D2B44";
                  const isExpanded = expandedKeys.has(row.rowKey);

                  // Highlight matching stops when searching by office name/code
                  const matchedStopBadges =
                    qLower.length >= 2
                      ? (() => {
                          const outMap = new Map<string, MapStopPoint>();
                          const inMap = new Map<string, MapStopPoint>();
                          for (const s of row.outbound) {
                            if (
                              s.office_name.toLowerCase().includes(qLower) ||
                              s.office_code.toLowerCase().includes(qLower)
                            ) {
                              outMap.set(s.post_office_id, s);
                            }
                          }
                          for (const s of row.inbound) {
                            if (
                              s.office_name.toLowerCase().includes(qLower) ||
                              s.office_code.toLowerCase().includes(qLower)
                            ) {
                              inMap.set(s.post_office_id, s);
                            }
                          }
                          const ids = new Set([...outMap.keys(), ...inMap.keys()]);
                          return Array.from(ids).map((id) => {
                            const so = outMap.get(id);
                            const si = inMap.get(id);
                            return {
                              id,
                              name: so?.office_name ?? si?.office_name ?? "",
                              outTime: so ? formatStopTimeCell(so) : null,
                              inTime: si ? formatStopTimeCell(si) : null,
                            };
                          });
                        })()
                      : [];

                  const previewSeq =
                    row.outbound.length > 0 ? row.outbound : row.inbound;

                  return (
                    <Fragment key={row.rowKey}>
                      <tr
                        className="bo-ledger-row"
                        style={{
                          background: isExpanded
                            ? "#FAF7F2"
                            : checked
                            ? "#FFF5F5"
                            : undefined,
                        }}
                        onClick={() => toggleExpand(row.rowKey)}
                      >
                        <td
                          style={{ padding: "10px 6px", textAlign: "center" }}
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleRoute(r);
                          }}
                        >
                          <button
                            type="button"
                            aria-label={`เลือกเส้นทาง ${r.route_code}`}
                            style={{
                              width: 17,
                              height: 17,
                              borderRadius: 3,
                              border: `1.5px solid ${checked ? routeColor : "#1D2B44"}`,
                              background: checked ? routeColor : "#FFFDF9",
                              color: "#FFFFFF",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              cursor: "pointer",
                              padding: 0,
                            }}
                          >
                            {checked && <Check size={11} strokeWidth={3} />}
                          </button>
                        </td>

                        <td
                          className="mono-num"
                          style={{
                            padding: "10px 8px",
                            fontWeight: 700,
                            color: checked ? routeColor : "#E30613",
                          }}
                        >
                          {r.route_code}
                        </td>

                        <td style={{ padding: "10px 10px" }}>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 6,
                              flexWrap: "wrap",
                            }}
                          >
                            <span style={{ fontWeight: 700, color: "#1D2B44" }}>
                              {r.route_name}
                            </span>
                            {(row.totalSchedulesInRoute > 1 ||
                              row.scheduleName !== "ตารางที่ 1") && (
                              <span
                                style={{
                                  fontSize: 10.5,
                                  fontWeight: 700,
                                  padding: "1px 6px",
                                  borderRadius: 3,
                                  background: "#1D2B44",
                                  color: "#FFFFFF",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {row.scheduleName}
                              </span>
                            )}
                          </div>
                          <div
                            className="mono-num"
                            style={{ fontSize: 10.5, color: "#71717A", marginTop: 2 }}
                          >
                            {r.vehicle_count} คัน · {formatNumber(r.daily_distance_km)} กม./วัน
                            {r.vehicle_plates && r.vehicle_plates.length > 0
                              ? ` · ${r.vehicle_plates.slice(0, 2).join(", ")}${
                                  r.vehicle_plates.length > 2
                                    ? ` +${r.vehicle_plates.length - 2}`
                                    : ""
                                }`
                              : ""}
                          </div>
                        </td>

                        <td style={{ padding: "10px 10px", color: "#1D2B44", fontWeight: 500 }}>
                          {r.employer_name}
                        </td>

                        {/* Outbound Departure -> Arrival */}
                        <td style={{ padding: "10px 10px", whiteSpace: "nowrap" }}>
                          {row.outbound.length > 0 ? (
                            <div>
                              <div
                                className="mono-num"
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 5,
                                  fontSize: 13.5,
                                  fontWeight: 700,
                                  color: row.outDep ? "#C8102E" : "#A1A1AA",
                                }}
                              >
                                <span>{row.outDep ?? "--:--"}</span>
                                <ArrowRight size={12} color="#71717A" />
                                <span style={{ color: row.outArr ? "#1D2B44" : "#A1A1AA" }}>
                                  {row.outArr ?? "--:--"}
                                </span>
                              </div>
                              {row.outOrigin && (
                                <div style={{ fontSize: 10.5, color: "#52525B", marginTop: 2 }}>
                                  {row.outOrigin}
                                  {row.outDest ? ` → ${row.outDest}` : ""}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span style={{ color: "#A1A1AA", fontSize: 11.5 }}>ไม่มีเที่ยวไป</span>
                          )}
                        </td>

                        {/* Inbound Departure -> Arrival */}
                        <td style={{ padding: "10px 10px", whiteSpace: "nowrap" }}>
                          {row.inbound.length > 0 ? (
                            <div>
                              <div
                                className="mono-num"
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 5,
                                  fontSize: 13.5,
                                  fontWeight: 700,
                                  color: row.inDep ? "#1D2B44" : "#A1A1AA",
                                }}
                              >
                                <span>{row.inDep ?? "--:--"}</span>
                                <ArrowRight size={12} color="#71717A" />
                                <span style={{ color: row.inArr ? "#1D2B44" : "#A1A1AA" }}>
                                  {row.inArr ?? "--:--"}
                                </span>
                              </div>
                              {row.inOrigin && (
                                <div style={{ fontSize: 10.5, color: "#52525B", marginTop: 2 }}>
                                  {row.inOrigin}
                                  {row.inDest ? ` → ${row.inDest}` : ""}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span style={{ color: "#A1A1AA", fontSize: 11.5 }}>ไม่มีเที่ยวกลับ</span>
                          )}
                        </td>

                        {/* Stops Preview + Highlighted Search Match */}
                        <td style={{ padding: "10px 10px" }}>
                          {matchedStopBadges.length > 0 && (
                            <div
                              style={{
                                display: "flex",
                                flexDirection: "column",
                                gap: 3,
                                marginBottom: 4,
                              }}
                            >
                              {matchedStopBadges.slice(0, 2).map((m) => (
                                <div
                                  key={m.id}
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 6,
                                    padding: "2px 7px",
                                    background: "#FEF3C7",
                                    border: "1px solid #F59E0B",
                                    borderRadius: 3,
                                    fontSize: 11,
                                    color: "#1D2B44",
                                    width: "fit-content",
                                  }}
                                >
                                  <strong>{m.name}</strong>
                                  {m.outTime && (
                                    <span className="mono-num" style={{ color: "#C8102E", fontWeight: 700 }}>
                                      ไป {m.outTime}
                                    </span>
                                  )}
                                  {m.inTime && (
                                    <span className="mono-num" style={{ color: "#1D2B44", fontWeight: 700 }}>
                                      กลับ {m.inTime}
                                    </span>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}

                          {previewSeq.length > 0 ? (
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 4,
                                flexWrap: "wrap",
                                fontSize: 11.5,
                                color: "#3F3F46",
                              }}
                            >
                              {previewSeq.slice(0, 4).map((s, idx) => (
                                <span
                                  key={`${row.rowKey}-prev-${idx}`}
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 3,
                                  }}
                                >
                                  {idx > 0 && (
                                    <span style={{ color: "#A1A1AA" }}>›</span>
                                  )}
                                  <span>{s.office_name}</span>
                                </span>
                              ))}
                              {previewSeq.length > 4 && (
                                <span
                                  className="mono-num"
                                  style={{
                                    fontSize: 10.5,
                                    fontWeight: 700,
                                    color: "#E30613",
                                    background: "#FEF2F2",
                                    border: "1px solid #FECACA",
                                    padding: "0 5px",
                                    borderRadius: 2,
                                  }}
                                >
                                  +{previewSeq.length - 4} จุด
                                </span>
                              )}
                            </div>
                          ) : (
                            <span style={{ color: "#A1A1AA", fontSize: 11.5 }}>
                              ยังไม่มีข้อมูลจุดจอด
                            </span>
                          )}
                        </td>

                        <td
                          style={{ padding: "10px 10px", textAlign: "center", whiteSpace: "nowrap" }}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                            <button
                              type="button"
                              onClick={() => toggleExpand(row.rowKey)}
                              className="bo-btn bo-btn-sm"
                              style={{ padding: "0 7px", height: 27, fontSize: 11 }}
                              title={isExpanded ? "ซ่อนเวลาทุกจุดจอด" : "ดูเวลาเข้า–ออกทุกจุดจอด"}
                            >
                              {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                              <span>เวลา</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onFocusRouteOnMap(r)}
                              className="diorama-btn"
                              style={{
                                padding: "3px 8px",
                                fontSize: 11,
                                boxShadow: "1.5px 1.5px 0 #1D2B44",
                              }}
                              title="ดูเส้นทางนี้บนแผนที่ 3D"
                            >
                              <MapPin size={12} color="#E30613" />
                              <span>แผนที่</span>
                            </button>
                          </div>
                        </td>
                      </tr>

                      {/* Expanded Full Stop-by-Stop Timetable Drawer Row */}
                      {isExpanded && (
                        <tr style={{ background: "#FAF7F2", borderBottom: "1.5px solid #D6D3CE" }}>
                          <td colSpan={8} style={{ padding: "12px 18px 14px 44px" }}>
                            <div
                              style={{
                                display: "grid",
                                gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))",
                                gap: 12,
                              }}
                            >
                              {(
                                [
                                  {
                                    key: "OUT",
                                    title: `เที่ยวไป (OUTBOUND) — ${row.scheduleName}`,
                                    accent: "#E30613",
                                    list: row.outbound,
                                  },
                                  {
                                    key: "IN",
                                    title: `เที่ยวกลับ (INBOUND) — ${row.scheduleName}`,
                                    accent: "#1D2B44",
                                    list: row.inbound,
                                  },
                                ] as const
                              ).map((panel) => (
                                <div
                                  key={panel.key}
                                  style={{
                                    background: "#FFFFFF",
                                    border: "1.5px solid #1D2B44",
                                    borderRadius: 3,
                                    overflow: "hidden",
                                  }}
                                >
                                  <div
                                    style={{
                                      padding: "6px 10px",
                                      background: "#F4EFE6",
                                      borderBottom: "1px solid #D6D3CE",
                                      display: "flex",
                                      justifyContent: "space-between",
                                      alignItems: "center",
                                      fontSize: 12,
                                      fontWeight: 700,
                                      color: "#1D2B44",
                                    }}
                                  >
                                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                                      <span
                                        style={{
                                          width: 8,
                                          height: 8,
                                          borderRadius: 2,
                                          background: panel.accent,
                                          display: "inline-block",
                                        }}
                                      />
                                      <span>{panel.title}</span>
                                    </span>
                                    <span className="mono-num" style={{ fontSize: 11, color: "#52525B" }}>
                                      {panel.list.length} จุดจอด
                                    </span>
                                  </div>

                                  {panel.list.length === 0 ? (
                                    <div
                                      style={{
                                        padding: 14,
                                        textAlign: "center",
                                        fontSize: 12,
                                        color: "#71717A",
                                      }}
                                    >
                                      ไม่มีข้อมูลจุดจอดในทิศทางนี้
                                    </div>
                                  ) : (
                                    <table
                                      style={{
                                        width: "100%",
                                        borderCollapse: "collapse",
                                        fontSize: 12,
                                      }}
                                    >
                                      <thead>
                                        <tr
                                          style={{
                                            background: "#FAF9F6",
                                            borderBottom: "1px solid #E4E4E7",
                                            color: "#52525B",
                                            fontSize: 11,
                                            textAlign: "left",
                                          }}
                                        >
                                          <th style={{ padding: "5px 8px", width: 32, textAlign: "center" }}>
                                            #
                                          </th>
                                          <th style={{ padding: "5px 8px" }}>ที่ทำการไปรษณีย์</th>
                                          <th style={{ padding: "5px 8px", width: 64, textAlign: "center" }}>
                                            เวลาเข้า
                                          </th>
                                          <th style={{ padding: "5px 8px", width: 64, textAlign: "center" }}>
                                            เวลาออก
                                          </th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {panel.list.map((s, sIdx) => {
                                          const arr = formatTimeShort(s.arrival_time);
                                          const dep = formatTimeShort(s.departure_time);
                                          const isMatch =
                                            qLower.length >= 2 &&
                                            (s.office_name.toLowerCase().includes(qLower) ||
                                              s.office_code.toLowerCase().includes(qLower));
                                          return (
                                            <tr
                                              key={`${panel.key}-${s.post_office_id}-${sIdx}`}
                                              style={{
                                                borderBottom:
                                                  sIdx === panel.list.length - 1
                                                    ? "none"
                                                    : "1px solid #F4F4F5",
                                                background: isMatch
                                                  ? "#FEF3C7"
                                                  : sIdx % 2 === 0
                                                  ? "#FFFFFF"
                                                  : "#FAF9F6",
                                              }}
                                            >
                                              <td
                                                className="mono-num"
                                                style={{
                                                  padding: "5px 8px",
                                                  textAlign: "center",
                                                  fontWeight: 700,
                                                  color:
                                                    sIdx === 0
                                                      ? "#E30613"
                                                      : sIdx === panel.list.length - 1
                                                      ? "#1D2B44"
                                                      : "#52525B",
                                                }}
                                              >
                                                {s.stop_order}
                                              </td>
                                              <td style={{ padding: "5px 8px" }}>
                                                <span style={{ fontWeight: 600, color: "#1D2B44" }}>
                                                  {s.office_name}
                                                </span>{" "}
                                                <span
                                                  className="mono-num"
                                                  style={{ fontSize: 10.5, color: "#71717A" }}
                                                >
                                                  {s.office_code}
                                                </span>
                                              </td>
                                              <td
                                                className="mono-num"
                                                style={{
                                                  padding: "5px 8px",
                                                  textAlign: "center",
                                                  fontWeight: arr === "--:--" ? 400 : 700,
                                                  color: arr === "--:--" ? "#A1A1AA" : "#1D2B44",
                                                }}
                                              >
                                                {arr}
                                              </td>
                                              <td
                                                className="mono-num"
                                                style={{
                                                  padding: "5px 8px",
                                                  textAlign: "center",
                                                  fontWeight: dep === "--:--" ? 400 : 700,
                                                  color: dep === "--:--" ? "#A1A1AA" : "#C8102E",
                                                }}
                                              >
                                                {dep}
                                              </td>
                                            </tr>
                                          );
                                        })}
                                      </tbody>
                                    </table>
                                  )}
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Modal Footer */}
        <div
          style={{
            padding: "10px 16px",
            background: "#F4EFE6",
            borderTop: "2px solid #1D2B44",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 10,
            flexWrap: "wrap",
            flexShrink: 0,
          }}
        >
          <span style={{ fontSize: 12, color: "#52525B" }}>
            คลิกที่แถวหรือปุ่ม <strong>เวลา</strong> เพื่อดูเวลาเข้า–ออกครบทุกจุดจอด · กด <strong>แผนที่</strong> เพื่อซูมดูเส้นทาง
          </span>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {selectedContractIds.length > 0 && (
              <button
                type="button"
                className="diorama-btn diorama-btn-red"
                style={{ padding: "6px 14px", fontSize: 12.5 }}
                onClick={onShowSelectedOnMap}
              >
                <MapPin size={14} />
                <span>ดู {selectedContractIds.length} เส้นทางที่เลือกบนแผนที่</span>
              </button>
            )}
            <button
              type="button"
              className="diorama-btn"
              style={{ padding: "6px 14px", fontSize: 12.5 }}
              onClick={onClose}
            >
              <span>กลับไปที่แผนที่</span>
              <kbd className="bo-kbd" style={{ marginLeft: 2 }}>
                ESC
              </kbd>
            </button>
          </div>
        </div>
    </div>
  );
}
