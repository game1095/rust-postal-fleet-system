import { useEffect, useMemo, useState } from "react";
import {
  Building2,
  Clock,
  Download,
  MapPin,
  Search,
  X,
} from "lucide-react";
import type { ActiveRouteMapItem, PostOffice, StopDirection } from "../types";
import { formatTimeShort } from "../utils/contractCalc";

interface StationVisit {
  key: string;
  route: ActiveRouteMapItem;
  scheduleNo: number;
  scheduleName: string;
  direction: StopDirection;
  stopOrder: number;
  totalStopsInDir: number;
  role: "ORIGIN" | "DEST" | "MID";
  prevOffice: string | null;
  nextOffice: string | null;
  arrivalTime: string | null;
  departureTime: string | null;
  sortMinutes: number;
  hourBucket: number | null;
}

interface Props {
  office: PostOffice | null;
  allOffices: PostOffice[];
  routes: ActiveRouteMapItem[];
  onSelectOffice: (office: PostOffice) => void;
  onFocusRouteOnMap: (route: ActiveRouteMapItem) => void;
  onClose: () => void;
}

function toMins(t: string | null | undefined): number | null {
  if (!t) return null;
  const parts = t.split(":");
  if (parts.length < 2) return null;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

export function StationBoardModal({
  office,
  allOffices,
  routes,
  onSelectOffice,
  onFocusRouteOnMap,
  onClose,
}: Props) {
  const [dirFilter, setDirFilter] = useState<"ALL" | StopDirection>("ALL");
  const [search, setSearch] = useState("");
  const [selectedHour, setSelectedHour] = useState<number | null>(null);

  useEffect(() => {
    setSelectedHour(null);
    setDirFilter("ALL");
    setSearch("");
  }, [office?.id]);

  useEffect(() => {
    if (!office) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [office, onClose]);

  const visits = useMemo<StationVisit[]>(() => {
    if (!office) return [];
    const list: StationVisit[] = [];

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
        const dirs: { dir: StopDirection; stops: typeof sc.outbound_stops }[] = [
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
          stops.forEach((s, idx) => {
            if (s.post_office_id !== office.id) return;
            const arr = s.arrival_time ? formatTimeShort(s.arrival_time) : null;
            const dep = s.departure_time ? formatTimeShort(s.departure_time) : null;
            const mins = toMins(arr ?? dep);
            const role: StationVisit["role"] =
              idx === 0
                ? "ORIGIN"
                : idx === stops.length - 1
                ? "DEST"
                : "MID";
            list.push({
              key: `${r.contract_id}-s${sc.schedule_no}-${dir}-${s.stop_order}-${idx}`,
              route: r,
              scheduleNo: sc.schedule_no,
              scheduleName: sc.schedule_name || `ตารางที่ ${sc.schedule_no}`,
              direction: dir,
              stopOrder: s.stop_order,
              totalStopsInDir: stops.length,
              role,
              prevOffice: idx > 0 ? stops[idx - 1].office_name : null,
              nextOffice: idx < stops.length - 1 ? stops[idx + 1].office_name : null,
              arrivalTime: arr,
              departureTime: dep,
              sortMinutes: mins ?? 9999,
              hourBucket: mins !== null ? Math.floor(mins / 60) % 24 : null,
            });
          });
        }
      }
    }

    return list.sort((a, b) => {
      if (a.sortMinutes !== b.sortMinutes) return a.sortMinutes - b.sortMinutes;
      return a.route.route_code.localeCompare(b.route.route_code, "th");
    });
  }, [office, routes]);

  const hourlyCounts = useMemo(() => {
    const arr = Array.from({ length: 24 }, () => 0);
    for (const v of visits) {
      if (v.hourBucket !== null) arr[v.hourBucket]++;
    }
    return arr;
  }, [visits]);

  const maxHourly = Math.max(1, ...hourlyCounts);
  const peakHour = useMemo(() => {
    let bestH = -1;
    let bestC = 0;
    hourlyCounts.forEach((c, h) => {
      if (c > bestC) {
        bestC = c;
        bestH = h;
      }
    });
    return bestC > 0 ? { hour: bestH, count: bestC } : null;
  }, [hourlyCounts]);

  const filteredVisits = useMemo(() => {
    const q = search.trim().toLowerCase();
    return visits.filter((v) => {
      if (dirFilter !== "ALL" && v.direction !== dirFilter) return false;
      if (selectedHour !== null && v.hourBucket !== selectedHour) return false;
      if (!q) return true;
      return (
        v.route.route_code.toLowerCase().includes(q) ||
        v.route.route_name.toLowerCase().includes(q) ||
        v.scheduleName.toLowerCase().includes(q) ||
        (v.prevOffice ?? "").toLowerCase().includes(q) ||
        (v.nextOffice ?? "").toLowerCase().includes(q)
      );
    });
  }, [visits, dirFilter, selectedHour, search]);

  const uniqueRouteCount = useMemo(
    () => new Set(visits.map((v) => v.route.contract_id)).size,
    [visits]
  );

  const handleExportCsv = () => {
    if (!office) return;
    const esc = (v: string | number | null | undefined) =>
      `"${(v ?? "").toString().replace(/"/g, '""')}"`;
    const headers = [
      "ที่ทำการ",
      "เวลาเข้า",
      "เวลาออก",
      "รหัสเส้นทาง",
      "ชื่อเส้นทาง",
      "ตารางเวลา",
      "ทิศทาง",
      "มาจาก",
      "มุ่งหน้า",
      "จำนวนรถ (คัน)",
    ];
    const rows = filteredVisits.map((v) =>
      [
        `${office.office_code} ${office.name}`,
        v.arrivalTime ?? "",
        v.departureTime ?? "",
        v.route.route_code,
        v.route.route_name,
        v.scheduleName,
        v.direction === "OUTBOUND" ? "เที่ยวไป" : "เที่ยวกลับ",
        v.prevOffice ?? "ต้นทาง",
        v.nextOffice ?? "ปลายทาง",
        v.route.vehicle_count,
      ]
        .map(esc)
        .join(",")
    );
    const csv = "\uFEFF" + [headers.map(esc).join(","), ...rows].join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `station-board-${office.office_code}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (!office) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`บอร์ดเวลาเข้า-ออก ${office.name}`}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 60,
        background: "rgba(29, 43, 68, 0.52)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
      onClick={onClose}
    >
      <div
        className="diorama-panel"
        style={{
          width: "min(1080px, 100%)",
          height: "min(88vh, 800px)",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="airmail-stripe" style={{ flexShrink: 0 }} />

        {/* Header */}
        <div
          style={{
            padding: "12px 18px",
            background: "#1D2B44",
            color: "#FFFFFF",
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
                color: "#F5B700",
                letterSpacing: "0.08em",
              }}
            >
              STATION ARRIVAL &amp; DEPARTURE BOARD · {office.office_code}
            </div>
            <h2
              style={{
                margin: "2px 0 0",
                fontFamily: "var(--font-display)",
                fontSize: 19,
                fontWeight: 700,
                display: "flex",
                alignItems: "center",
                gap: 8,
              }}
            >
              <Building2 size={18} color="#F5B700" />
              <span>บอร์ดรถเข้า–ออก: {office.name}</span>
            </h2>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <select
              aria-label="เปลี่ยนที่ทำการไปรษณีย์"
              value={office.id}
              onChange={(e) => {
                const next = allOffices.find((o) => o.id === e.target.value);
                if (next) onSelectOffice(next);
              }}
              style={{
                height: 32,
                padding: "0 10px",
                borderRadius: 3,
                border: "1.5px solid #F5B700",
                background: "#142034",
                color: "#FFFFFF",
                fontFamily: "var(--font-thai)",
                fontSize: 12.5,
                fontWeight: 600,
                maxWidth: 230,
              }}
            >
              {allOffices.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.office_code} — {o.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              className="diorama-btn"
              onClick={handleExportCsv}
              disabled={filteredVisits.length === 0}
              style={{ padding: "5px 10px", fontSize: 12 }}
            >
              <Download size={13} />
              <span>CSV</span>
            </button>

            <button
              type="button"
              className="diorama-btn"
              onClick={onClose}
              style={{ padding: "5px 10px", fontSize: 12 }}
            >
              <X size={14} />
              <span>ปิด</span>
              <kbd className="bo-kbd">ESC</kbd>
            </button>
          </div>
        </div>

        {/* 24-Hour Dock Activity Bar Strip */}
        <div
          style={{
            padding: "10px 18px 12px",
            background: "#FAF7F2",
            borderBottom: "1.5px solid #1D2B44",
            flexShrink: 0,
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 6,
              gap: 8,
              flexWrap: "wrap",
              fontSize: 12,
              color: "#1D2B44",
            }}
          >
            <span>
              รถผ่านทั้งหมด{" "}
              <strong className="mono-num" style={{ color: "#E30613" }}>
                {visits.length}
              </strong>{" "}
              เที่ยว/วัน จาก{" "}
              <strong className="mono-num">{uniqueRouteCount}</strong> เส้นทาง
              {peakHour && (
                <span style={{ color: "#52525B", marginLeft: 8 }}>
                  · ช่วงหนาแน่นสุด:{" "}
                  <strong className="mono-num" style={{ color: "#1D2B44" }}>
                    {String(peakHour.hour).padStart(2, "0")}:00–
                    {String(peakHour.hour).padStart(2, "0")}:59 ({peakHour.count} เที่ยว)
                  </strong>
                </span>
              )}
            </span>
            {selectedHour !== null && (
              <button
                type="button"
                className="bo-btn bo-btn-sm"
                onClick={() => setSelectedHour(null)}
              >
                แสดงทั้ง 24 ชม.
              </button>
            )}
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(24, minmax(0, 1fr))",
              gap: 3,
              alignItems: "end",
              height: 46,
            }}
          >
            {hourlyCounts.map((count, hour) => {
              const isSelected = selectedHour === hour;
              const barH = count === 0 ? 3 : Math.max(8, Math.round((count / maxHourly) * 32));
              return (
                <button
                  key={hour}
                  type="button"
                  onClick={() =>
                    setSelectedHour((prev) => (prev === hour ? null : hour))
                  }
                  title={`${String(hour).padStart(2, "0")}:00 น. — ${count} เที่ยว (คลิกเพื่อกรองชั่วโมงนี้)`}
                  style={{
                    border: "none",
                    background: "transparent",
                    padding: 0,
                    cursor: "pointer",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "flex-end",
                    height: "100%",
                    gap: 2,
                  }}
                >
                  <span
                    style={{
                      width: "100%",
                      height: barH,
                      borderRadius: "2px 2px 0 0",
                      background: isSelected
                        ? "#E30613"
                        : count > 0
                        ? "#1D2B44"
                        : "#DDD6C8",
                    }}
                  />
                  <span
                    className="mono-num"
                    style={{
                      fontSize: 9,
                      color: isSelected ? "#E30613" : "#71717A",
                      fontWeight: isSelected ? 700 : 500,
                    }}
                  >
                    {String(hour).padStart(2, "0")}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Search & Direction Filter */}
        <div
          style={{
            padding: "8px 14px",
            background: "#FFFDF9",
            borderBottom: "1px solid #D6D3CE",
            display: "flex",
            alignItems: "center",
            gap: 8,
            flexWrap: "wrap",
            flexShrink: 0,
          }}
        >
          <div style={{ position: "relative", flex: "1 1 220px" }}>
            <Search size={14} color="#71717A" style={{ position: "absolute", left: 10, top: 9 }} />
            <input
              className="bo-input"
              style={{ height: 32, paddingLeft: 30 }}
              placeholder="ค้นหารหัสสาย, ชื่อเส้นทาง, จุดก่อนหน้า/ถัดไป..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div style={{ display: "flex", gap: 4 }}>
            {(
              [
                { key: "ALL", label: "ทั้งหมด" },
                { key: "OUTBOUND", label: "เที่ยวไป" },
                { key: "INBOUND", label: "เที่ยวกลับ" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                className={`bo-seg-btn ${dirFilter === tab.key ? "is-active" : ""}`}
                onClick={() => setDirFilter(tab.key)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Chronological Board Table */}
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
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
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
                <th style={{ padding: "8px 10px", width: 72, textAlign: "center" }}>เวลาเข้า</th>
                <th style={{ padding: "8px 10px", width: 72, textAlign: "center" }}>เวลาออก</th>
                <th style={{ padding: "8px 10px", width: 64 }}>สาย</th>
                <th style={{ padding: "8px 10px", minWidth: 210 }}>เส้นทาง &amp; รอบเวลา</th>
                <th style={{ padding: "8px 10px", width: 82, textAlign: "center" }}>ทิศทาง</th>
                <th style={{ padding: "8px 10px", minWidth: 190 }}>มาจาก → มุ่งหน้า</th>
                <th style={{ padding: "8px 10px", width: 88, textAlign: "center" }}>แผนที่</th>
              </tr>
            </thead>
            <tbody>
              {filteredVisits.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ padding: 36, textAlign: "center", color: "#71717A" }}>
                    {visits.length === 0
                      ? "ยังไม่มีเส้นทางใช้งานที่กำหนดจุดจอด ณ ที่ทำการนี้"
                      : "ไม่พบเที่ยวรถในช่วงเวลาหรือเงื่อนไขที่กรอง"}
                  </td>
                </tr>
              ) : (
                filteredVisits.map((v) => (
                  <tr
                    key={v.key}
                    className="bo-ledger-row"
                    onClick={() => onFocusRouteOnMap(v.route)}
                  >
                    <td
                      className="mono-num"
                      style={{
                        padding: "9px 10px",
                        textAlign: "center",
                        fontSize: 13.5,
                        fontWeight: v.arrivalTime ? 700 : 400,
                        color: v.arrivalTime ? "#1D2B44" : "#A1A1AA",
                      }}
                    >
                      {v.arrivalTime ?? "--:--"}
                    </td>
                    <td
                      className="mono-num"
                      style={{
                        padding: "9px 10px",
                        textAlign: "center",
                        fontSize: 13.5,
                        fontWeight: v.departureTime ? 700 : 400,
                        color: v.departureTime ? "#E30613" : "#A1A1AA",
                      }}
                    >
                      {v.departureTime ?? "--:--"}
                    </td>
                    <td className="mono-num" style={{ padding: "9px 10px", fontWeight: 700, color: "#E30613" }}>
                      {v.route.route_code}
                    </td>
                    <td style={{ padding: "9px 10px" }}>
                      <div style={{ fontWeight: 700, color: "#1D2B44" }}>
                        {v.route.route_name}
                      </div>
                      <div style={{ fontSize: 11, color: "#71717A", display: "flex", alignItems: "center", gap: 6, marginTop: 1 }}>
                        <Clock size={10} />
                        <span>{v.scheduleName}</span>
                        <span>· จุดที่ {v.stopOrder}/{v.totalStopsInDir}</span>
                        <span>· {v.route.vehicle_count} คัน</span>
                      </div>
                    </td>
                    <td style={{ padding: "9px 10px", textAlign: "center" }}>
                      <span
                        className="badge"
                        style={
                          v.direction === "OUTBOUND"
                            ? { background: "#FEF2F2", color: "#991B1B", borderColor: "#FCA5A5" }
                            : { background: "#F1F5F9", color: "#1D2B44", borderColor: "#CBD5E1" }
                        }
                      >
                        {v.direction === "OUTBOUND" ? "เที่ยวไป" : "เที่ยวกลับ"}
                      </span>
                    </td>
                    <td style={{ padding: "9px 10px", fontSize: 12, color: "#3F3F46" }}>
                      <span style={{ color: v.prevOffice ? "#3F3F46" : "#E30613", fontWeight: v.prevOffice ? 400 : 700 }}>
                        {v.prevOffice ?? "ต้นทาง"}
                      </span>
                      <span style={{ margin: "0 6px", color: "#A1A1AA" }}>→</span>
                      <span style={{ color: v.nextOffice ? "#1D2B44" : "#1D2B44", fontWeight: v.nextOffice ? 600 : 700 }}>
                        {v.nextOffice ?? "ปลายทาง"}
                      </span>
                    </td>
                    <td
                      style={{ padding: "9px 10px", textAlign: "center" }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        className="diorama-btn"
                        style={{ padding: "3px 8px", fontSize: 11, boxShadow: "1.5px 1.5px 0 #1D2B44" }}
                        onClick={() => onFocusRouteOnMap(v.route)}
                      >
                        <MapPin size={12} color="#E30613" />
                        <span>ดูสายนี้</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

