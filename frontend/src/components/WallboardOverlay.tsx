import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Clock,
  Compass,
  Layers,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Radio,
  Truck,
  Video,
  X,
} from "lucide-react";
import { formatMoney } from "../utils/contractCalc";
import {
  formatMinutesHHMM,
  MAP_LENS_OPTIONS,
  type LiveFleetSnapshot,
  type LiveTripSnapshot,
  type MapLensMode,
} from "../utils/mapIntelligence";

interface Props {
  active: boolean;
  totalRoutes: number;
  totalVehicles: number;
  totalMonthlyBudget: number;
  snapshot: LiveFleetSnapshot;
  scheduleSimOpen: boolean;
  simPlaying: boolean;
  autoOrbit: boolean;
  mapLens: MapLensMode;
  onToggleSim: () => void;
  onToggleSimPlay: () => void;
  onToggleAutoOrbit: () => void;
  onCycleLens: () => void;
  onFollowTrip: (trip: LiveTripSnapshot) => void;
  onExit: () => void;
}

export function WallboardOverlay({
  active,
  totalRoutes,
  totalVehicles,
  totalMonthlyBudget,
  snapshot,
  scheduleSimOpen,
  simPlaying,
  autoOrbit,
  mapLens,
  onToggleSim,
  onToggleSimPlay,
  onToggleAutoOrbit,
  onCycleLens,
  onFollowTrip,
  onExit,
}: Props) {
  const [clockText, setClockText] = useState("");
  const [dateText, setDateText] = useState("");
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    if (!active) return;
    const updateClock = () => {
      const now = new Date();
      setClockText(
        now.toLocaleTimeString("th-TH", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false,
        })
      );
      setDateText(
        now.toLocaleDateString("th-TH", {
          day: "numeric",
          month: "short",
          year: "numeric",
        })
      );
    };
    updateClock();
    const t = window.setInterval(updateClock, 1000);
    return () => window.clearInterval(t);
  }, [active]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  if (!active) return null;

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const lensLabel =
    MAP_LENS_OPTIONS.find((l) => l.id === mapLens)?.shortLabel ?? "มาตรฐาน";

  const tickerItems = [
    ...snapshot.running.slice(0, 6),
    ...snapshot.upcoming.slice(0, 6),
  ];

  return (
    <>
      {/* Top Executive Command Strip */}
      <div
        style={{
          position: "fixed",
          top: 0,
          left: 0,
          right: 0,
          zIndex: 45,
          background: "#1D2B44",
          borderBottom: "3px solid #E30613",
          color: "#FFFFFF",
          padding: "8px 16px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        {/* Left Brand & Live Clock */}
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <div>
            <div
              style={{
                fontSize: 9.5,
                fontWeight: 800,
                letterSpacing: "0.1em",
                color: "#F5B700",
                display: "flex",
                alignItems: "center",
                gap: 5,
              }}
            >
              <Radio size={11} />
              THAILAND POST FLEET · COMMAND WALLBOARD
            </div>
            <div style={{ fontSize: 15, fontWeight: 800, lineHeight: 1.2 }}>
              ศูนย์ควบคุมและติดตามเครือข่ายขนส่งไปรษณีย์
            </div>
          </div>

          <div
            style={{
              borderLeft: "1px solid rgba(255,255,255,0.2)",
              paddingLeft: 14,
            }}
          >
            <div
              className="mono-num"
              style={{ fontSize: 18, fontWeight: 800, color: "#F5B700", lineHeight: 1.1 }}
            >
              {scheduleSimOpen
                ? `${formatMinutesHHMM(snapshot.refMinutes)} (SIM)`
                : clockText}
            </div>
            <div style={{ fontSize: 10.5, color: "#CBD5E1" }}>{dateText}</div>
          </div>
        </div>

        {/* Center KPI Chips */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <KpiChip
            label="สายรถใช้งาน"
            value={`${totalRoutes} สาย`}
            sub={`${totalVehicles} คัน`}
          />
          <KpiChip
            label="กำลังวิ่งตอนนี้"
            value={`${snapshot.running.length} เที่ยว`}
            sub={`จะออก ${snapshot.upcoming.length} เที่ยว`}
            accent="#10B981"
          />
          <KpiChip
            label="งบประมาณ/เดือน"
            value={formatMoney(totalMonthlyBudget)}
            sub="สัญญาที่ใช้งาน"
          />
        </div>

        {/* Right Controls */}
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <button
            type="button"
            onClick={onCycleLens}
            style={wbBtnStyle(mapLens !== "DEFAULT")}
            title="สลับโหมดสีวิเคราะห์บนแผนที่"
          >
            <Layers size={13} />
            <span>เลนส์: {lensLabel}</span>
          </button>

          <button
            type="button"
            onClick={onToggleAutoOrbit}
            style={wbBtnStyle(autoOrbit)}
            title="หมุนมุมกล้อง 3D ช้าๆ อัตโนมัติ"
          >
            <Compass size={13} />
            <span>หมุนกล้อง</span>
          </button>

          <button
            type="button"
            onClick={scheduleSimOpen ? onToggleSimPlay : onToggleSim}
            style={wbBtnStyle(scheduleSimOpen)}
            title="เปิด/หยุดการจำลองเวลารถวิ่ง 24 ชม."
          >
            {scheduleSimOpen ? (
              simPlaying ? <Pause size={13} /> : <Play size={13} />
            ) : (
              <Clock size={13} />
            )}
            <span>{scheduleSimOpen ? (simPlaying ? "พักจำลอง" : "เล่นต่อ") : "จำลอง 24 ชม."}</span>
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            style={wbBtnStyle(false)}
            title={isFullscreen ? "ออกจากเต็มจอ" : "ขยายเต็มจอทีวี (Fullscreen)"}
          >
            {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          </button>

          <button
            type="button"
            onClick={onExit}
            style={{
              border: "1.5px solid #E30613",
              background: "#E30613",
              color: "#FFFFFF",
              borderRadius: 2,
              padding: "5px 10px",
              fontSize: 11.5,
              fontWeight: 800,
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              fontFamily: "var(--font-thai)",
            }}
            title="ออกจากโหมดจอใหญ่ (Esc)"
          >
            <X size={13} />
            <span>ออก</span>
          </button>
        </div>
      </div>

      {/* Bottom Live Departure & Active Fleet Ticker */}
      <div
        style={{
          position: "fixed",
          bottom: 0,
          left: 0,
          right: 0,
          zIndex: 44,
          background: "rgba(29, 43, 68, 0.94)",
          borderTop: "2px solid #F5B700",
          color: "#FFFFFF",
          padding: "7px 14px",
          display: "flex",
          alignItems: "center",
          gap: 10,
          overflowX: "auto",
        }}
      >
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 5,
            fontSize: 11,
            fontWeight: 800,
            color: "#F5B700",
            flexShrink: 0,
            paddingRight: 8,
            borderRight: "1px solid rgba(255,255,255,0.2)",
          }}
        >
          <Truck size={13} />
          <span>LIVE TICKER</span>
        </div>

        {tickerItems.length === 0 ? (
          <span style={{ fontSize: 11.5, color: "#CBD5E1" }}>
            ไม่มีเที่ยวรถวิ่งหรือออกในช่วงเวลานี้ — กดปุ่ม &quot;จำลอง 24 ชม.&quot; ด้านบนเพื่อแสดงการเดินรถทั้งวัน
          </span>
        ) : (
          tickerItems.map((trip) => (
            <button
              key={trip.tripKey}
              type="button"
              onClick={() => onFollowTrip(trip)}
              title="คลิกเพื่อล็อกกล้องติดตามรถเที่ยวนี้"
              style={{
                border: "1px solid rgba(255,255,255,0.18)",
                background:
                  trip.status === "RUNNING"
                    ? "rgba(227, 6, 19, 0.25)"
                    : "rgba(255, 255, 255, 0.08)",
                color: "#FFFFFF",
                borderRadius: 2,
                padding: "4px 9px",
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                cursor: "pointer",
                flexShrink: 0,
                fontSize: 11.5,
                fontFamily: "var(--font-thai)",
              }}
            >
              <span
                className="mono-num"
                style={{
                  fontWeight: 800,
                  color: trip.status === "RUNNING" ? "#F5B700" : "#93C5FD",
                }}
              >
                {trip.routeCode}
              </span>
              <span style={{ fontWeight: 600 }}>{trip.routeName}</span>
              <span
                className="mono-num"
                style={{ fontSize: 10.5, color: "#CBD5E1" }}
              >
                {trip.status === "RUNNING"
                  ? `กำลังวิ่ง ${trip.progressPct}% → ${trip.nextStopName}`
                  : `ออกอีก ${trip.minutesUntilDeparture} น. (${formatMinutesHHMM(trip.startMin)})`}
              </span>
              {trip.status === "RUNNING" && <Video size={11} color="#F5B700" />}
              {trip.status === "UPCOMING" && trip.minutesUntilDeparture !== undefined && trip.minutesUntilDeparture <= 15 && (
                <AlertTriangle size={11} color="#F5B700" />
              )}
            </button>
          ))
        )}
      </div>
    </>
  );
}

function KpiChip({
  label,
  value,
  sub,
  accent,
}: {
  label: string;
  value: string;
  sub: string;
  accent?: string;
}) {
  return (
    <div
      style={{
        background: "rgba(255,255,255,0.08)",
        border: "1px solid rgba(255,255,255,0.14)",
        borderRadius: 2,
        padding: "4px 10px",
        minWidth: 112,
      }}
    >
      <div style={{ fontSize: 9.5, color: "#CBD5E1", fontWeight: 600 }}>
        {label}
      </div>
      <div
        className="mono-num"
        style={{
          fontSize: 13.5,
          fontWeight: 800,
          color: accent ?? "#FFFFFF",
          lineHeight: 1.2,
        }}
      >
        {value}
      </div>
      <div style={{ fontSize: 9.5, color: "#94A3B8" }}>{sub}</div>
    </div>
  );
}

function wbBtnStyle(active: boolean): React.CSSProperties {
  return {
    border: `1px solid ${active ? "#F5B700" : "rgba(255,255,255,0.25)"}`,
    background: active ? "rgba(245, 183, 0, 0.18)" : "rgba(255,255,255,0.08)",
    color: active ? "#F5B700" : "#FFFFFF",
    borderRadius: 2,
    padding: "5px 9px",
    fontSize: 11.5,
    fontWeight: 700,
    cursor: "pointer",
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
    fontFamily: "var(--font-thai)",
  };
}

