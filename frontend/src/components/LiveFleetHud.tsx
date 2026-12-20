import { useState } from "react";
import {
  ArrowRight,
  Clock,
  Navigation,
  Radio,
  Truck,
  Video,
  X,
} from "lucide-react";
import {
  formatMinutesHHMM,
  type LiveFleetSnapshot,
  type LiveTripSnapshot,
} from "../utils/mapIntelligence";

interface Props {
  open: boolean;
  snapshot: LiveFleetSnapshot;
  isSimulatedClock: boolean;
  followedTripKey: string | null;
  onFollowTrip: (trip: LiveTripSnapshot) => void;
  onStopFollow: () => void;
  onJumpToTripDeparture: (trip: LiveTripSnapshot) => void;
  onFocusContract: (contractId: string) => void;
  onClose: () => void;
}

export function LiveFleetHud({
  open,
  snapshot,
  isSimulatedClock,
  followedTripKey,
  onFollowTrip,
  onStopFollow,
  onJumpToTripDeparture,
  onFocusContract,
  onClose,
}: Props) {
  const [tab, setTab] = useState<"RUNNING" | "UPCOMING" | "RECENT">("RUNNING");

  if (!open) return null;

  const list =
    tab === "RUNNING"
      ? snapshot.running
      : tab === "UPCOMING"
      ? snapshot.upcoming
      : snapshot.recent;

  return (
    <div
      className="diorama-panel"
      style={{
        marginTop: 6,
        width: "min(390px, calc(100vw - 32px))",
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        boxShadow: "3px 3px 0 #1D2B44",
      }}
    >
      {/* Header */}
      <div
        style={{
          background: "#1D2B44",
          color: "#FFFFFF",
          padding: "7px 10px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
          <Radio size={14} color="#F5B700" />
          <span style={{ fontSize: 12, fontWeight: 800 }}>
            สถานะเดินรถสด
          </span>
          <span
            className="mono-num"
            style={{
              fontSize: 11.5,
              fontWeight: 700,
              color: "#F5B700",
              background: "rgba(255,255,255,0.1)",
              padding: "1px 6px",
              borderRadius: 2,
            }}
          >
            {formatMinutesHHMM(snapshot.refMinutes)}
            {isSimulatedClock ? " (จำลอง)" : " น."}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="พับแผงสถานะเดินรถสด"
          style={{
            border: "none",
            background: "transparent",
            color: "#CBD5E1",
            cursor: "pointer",
            padding: 2,
            display: "inline-flex",
          }}
        >
          <X size={14} />
        </button>
      </div>

      {/* Tabs */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr 1fr",
          borderBottom: "1px solid #E7E0D3",
          background: "#FAF7F2",
        }}
      >
        {(
          [
            {
              id: "RUNNING" as const,
              label: "กำลังวิ่ง",
              count: snapshot.running.length,
              accent: "#E30613",
            },
            {
              id: "UPCOMING" as const,
              label: "กำลังจะออก",
              count: snapshot.upcoming.length,
              accent: "#D97706",
            },
            {
              id: "RECENT" as const,
              label: "เพิ่งเข้าถึง",
              count: snapshot.recent.length,
              accent: "#059669",
            },
          ] as const
        ).map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              style={{
                border: "none",
                borderBottom: active ? `2.5px solid ${t.accent}` : "2.5px solid transparent",
                background: active ? "#FFFFFF" : "transparent",
                padding: "7px 4px",
                cursor: "pointer",
                fontFamily: "var(--font-thai)",
                fontSize: 11.5,
                fontWeight: active ? 800 : 600,
                color: active ? "#1D2B44" : "#64748B",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 4,
              }}
            >
              <span>{t.label}</span>
              <span
                className="mono-num"
                style={{
                  fontSize: 10.5,
                  fontWeight: 800,
                  padding: "0 5px",
                  borderRadius: 2,
                  background: active ? t.accent : "#E2E8F0",
                  color: active ? "#FFFFFF" : "#475569",
                }}
              >
                {t.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Trip list */}
      <div
        style={{
          maxHeight: 280,
          overflowY: "auto",
          background: "#FFFDF9",
        }}
      >
        {list.length === 0 ? (
          <div
            style={{
              padding: "18px 12px",
              textAlign: "center",
              fontSize: 12,
              color: "#71717A",
            }}
          >
            {tab === "RUNNING"
              ? "ไม่มีเที่ยวรถกำลังวิ่ง ณ เวลานี้ — ลองเปิดแถบจำลองเวลาเพื่อเลื่อนดูช่วงเวลาอื่น"
              : tab === "UPCOMING"
              ? "ไม่มีเที่ยวรถที่จะออกภายใน 90 นาทีข้างหน้า"
              : "ยังไม่มีเที่ยวรถที่เพิ่งเข้าถึงปลายทางในช่วง 45 นาทีที่ผ่านมา"}
          </div>
        ) : (
          list.map((trip) => {
            const isFollowing = followedTripKey === trip.tripKey;
            return (
              <div
                key={trip.tripKey}
                style={{
                  padding: "8px 10px",
                  borderBottom: "1px solid #ECE6DC",
                  background: isFollowing ? "#FEF2F2" : "transparent",
                  display: "flex",
                  flexDirection: "column",
                  gap: 4,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 6,
                  }}
                >
                  <button
                    type="button"
                    onClick={() => onFocusContract(trip.contractId)}
                    style={{
                      border: "none",
                      background: "transparent",
                      padding: 0,
                      cursor: "pointer",
                      textAlign: "left",
                      display: "flex",
                      alignItems: "center",
                      gap: 5,
                      minWidth: 0,
                      flex: 1,
                    }}
                    title="คลิกเพื่อดูรายละเอียดและเส้นทางบนแผนที่"
                  >
                    <span
                      className="mono-num"
                      style={{
                        fontSize: 10.5,
                        fontWeight: 800,
                        background: "#1D2B44",
                        color: "#FFFFFF",
                        padding: "1px 5px",
                        borderRadius: 2,
                        flexShrink: 0,
                      }}
                    >
                      {trip.routeCode}
                    </span>
                    <span
                      style={{
                        fontSize: 12,
                        fontWeight: 700,
                        color: "#1D2B44",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {trip.routeName}
                    </span>
                  </button>

                  {tab === "RUNNING" && (
                    <button
                      type="button"
                      onClick={() =>
                        isFollowing ? onStopFollow() : onFollowTrip(trip)
                      }
                      title={
                        isFollowing
                          ? "หยุดกล้องติดตามรถคันนี้"
                          : "ล็อกกล้อง 3D ติดตามรถคันนี้ไปตามถนนจริง"
                      }
                      style={{
                        border: `1.5px solid ${isFollowing ? "#E30613" : "#1D2B44"}`,
                        background: isFollowing ? "#E30613" : "#FFFDF9",
                        color: isFollowing ? "#FFFFFF" : "#1D2B44",
                        borderRadius: 3,
                        padding: "2px 7px",
                        fontSize: 10.5,
                        fontWeight: 700,
                        cursor: "pointer",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        flexShrink: 0,
                        fontFamily: "var(--font-thai)",
                      }}
                    >
                      <Video size={11} />
                      <span>{isFollowing ? "กำลังตาม" : "ตามรถ 3D"}</span>
                    </button>
                  )}

                  {tab === "UPCOMING" && (
                    <button
                      type="button"
                      onClick={() => onJumpToTripDeparture(trip)}
                      title="ข้ามเวลาจำลองไปยังเวลาออกรถเที่ยวนี้และติดตาม 3D"
                      style={{
                        border: "1px solid #D97706",
                        background: "#FFFBEB",
                        color: "#92400E",
                        borderRadius: 3,
                        padding: "2px 6px",
                        fontSize: 10.5,
                        fontWeight: 700,
                        cursor: "pointer",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 3,
                        flexShrink: 0,
                        fontFamily: "var(--font-thai)",
                      }}
                    >
                      <Clock size={10} />
                      <span className="mono-num">
                        อีก {trip.minutesUntilDeparture} น.
                      </span>
                    </button>
                  )}

                  {tab === "RECENT" && (
                    <span
                      className="mono-num"
                      style={{
                        fontSize: 10.5,
                        fontWeight: 700,
                        color: "#065F46",
                        background: "#ECFDF5",
                        padding: "1px 6px",
                        borderRadius: 2,
                        flexShrink: 0,
                      }}
                    >
                      ถึงเมื่อ {trip.minutesSinceArrival} น.ก่อน
                    </span>
                  )}
                </div>

                {/* Segment & meta */}
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 6,
                    fontSize: 11,
                    color: "#52525B",
                  }}
                >
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                      minWidth: 0,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    <span
                      style={{
                        fontSize: 9.5,
                        fontWeight: 800,
                        padding: "0px 4px",
                        borderRadius: 2,
                        background:
                          trip.direction === "OUTBOUND" ? "#FEE2E2" : "#DBEAFE",
                        color:
                          trip.direction === "OUTBOUND" ? "#991B1B" : "#1E40AF",
                      }}
                    >
                      {trip.direction === "OUTBOUND" ? "ไป" : "กลับ"}
                    </span>
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                      {trip.prevStopName}
                    </span>
                    <ArrowRight size={10} style={{ flexShrink: 0 }} />
                    <strong style={{ color: "#18181B", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {trip.nextStopName}
                    </strong>
                  </span>
                  <span className="mono-num" style={{ fontSize: 10.5, flexShrink: 0, color: "#1D2B44", fontWeight: 700 }}>
                    {tab === "UPCOMING"
                      ? `ออก ${formatMinutesHHMM(trip.startMin)}`
                      : tab === "RUNNING"
                      ? `ETA ${formatMinutesHHMM(trip.nextEtaMin)}`
                      : `ถึง ${formatMinutesHHMM(trip.endMin)}`}
                  </span>
                </div>

                {tab === "RUNNING" && (
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <div
                      style={{
                        flex: 1,
                        height: 4,
                        background: "#E7E0D3",
                        borderRadius: 2,
                        overflow: "hidden",
                      }}
                    >
                      <div
                        style={{
                          width: `${trip.progressPct}%`,
                          height: "100%",
                          background: isFollowing ? "#E30613" : "#1D2B44",
                        }}
                      />
                    </div>
                    <span className="mono-num" style={{ fontSize: 10, color: "#71717A", fontWeight: 700 }}>
                      {trip.progressPct}%
                    </span>
                    {trip.vehicleType && (
                      <span
                        style={{
                          fontSize: 10,
                          color: "#52525B",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 3,
                        }}
                      >
                        <Truck size={10} />
                        {trip.vehicleType}
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

/**
 * Floating Banner displayed while 3D Truck Follow-Cam is actively tracking a truck
 */
export function FollowCamBanner({
  trip,
  topOffset = 16,
  onStopFollow,
  onInspectRoute,
}: {
  trip: LiveTripSnapshot;
  topOffset?: number;
  onStopFollow: () => void;
  onInspectRoute: () => void;
}) {
  return (
    <div
      className="diorama-panel"
      style={{
        position: "fixed",
        top: topOffset,
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 35,
        width: "min(560px, calc(100vw - 32px))",
        background: "#1D2B44",
        color: "#FFFFFF",
        border: "2px solid #F5B700",
        boxShadow: "4px 4px 0 rgba(29,43,68,0.45)",
        padding: "8px 12px",
        display: "flex",
        flexDirection: "column",
        gap: 5,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              background: "#E30613",
              color: "#FFFFFF",
              fontSize: 10,
              fontWeight: 800,
              padding: "2px 6px",
              borderRadius: 2,
              letterSpacing: "0.05em",
              flexShrink: 0,
            }}
          >
            <Video size={11} />
            FOLLOW-CAM 3D
          </span>
          <span
            style={{
              fontSize: 13,
              fontWeight: 800,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            สาย {trip.routeCode} · {trip.routeName}
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
          <button
            type="button"
            onClick={onInspectRoute}
            style={{
              border: "1px solid rgba(255,255,255,0.28)",
              background: "rgba(255,255,255,0.1)",
              color: "#FFFFFF",
              borderRadius: 2,
              padding: "2px 7px",
              fontSize: 11,
              fontWeight: 700,
              cursor: "pointer",
              fontFamily: "var(--font-thai)",
            }}
          >
            ข้อมูลสัญญา
          </button>
          <button
            type="button"
            onClick={onStopFollow}
            style={{
              border: "1px solid #F5B700",
              background: "#F5B700",
              color: "#1D2B44",
              borderRadius: 2,
              padding: "2px 8px",
              fontSize: 11,
              fontWeight: 800,
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              fontFamily: "var(--font-thai)",
            }}
          >
            <X size={12} />
            หยุดติดตาม
          </button>
        </div>
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          fontSize: 11.5,
          color: "#E2E8F0",
        }}
      >
        <span style={{ display: "inline-flex", alignItems: "center", gap: 5, minWidth: 0 }}>
          <Navigation size={12} color="#F5B700" />
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {trip.prevStopName} → <strong style={{ color: "#FFFFFF" }}>{trip.nextStopName}</strong>
          </span>
        </span>
        <span className="mono-num" style={{ flexShrink: 0, color: "#F5B700", fontWeight: 700 }}>
          ETA {formatMinutesHHMM(trip.nextEtaMin)} · {trip.progressPct}%
        </span>
      </div>

      <div
        style={{
          height: 3,
          background: "rgba(255,255,255,0.18)",
          borderRadius: 2,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            width: `${trip.progressPct}%`,
            height: "100%",
            background: "#F5B700",
            transition: "width 0.3s linear",
          }}
        />
      </div>
    </div>
  );
}
