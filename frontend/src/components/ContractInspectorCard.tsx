import { useEffect, useMemo, useState } from "react";
import {
  Banknote,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  MapPin,
  PanelRightClose,
  PanelRightOpen,
  Printer,
  Route,
  Truck,
  X,
} from "lucide-react";
import type { ContractDetail, StopDirection } from "../types";
import {
  formatMoney,
  formatNumber,
  formatTimeShort,
  groupStopsBySchedule,
} from "../utils/contractCalc";
import { printContractTimetable } from "../utils/printTimetable";

export interface SelectedRouteTabItem {
  contract_id: string;
  route_code: string;
  route_name: string;
  color?: string;
}

export interface HoveredStopTarget {
  post_office_id: string;
  office_name: string;
  latitude: number;
  longitude: number;
}

interface Props {
  contract: ContractDetail | null;
  loading: boolean;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  activeContractId?: string | null;
  activeScheduleNo?: number | null;
  onSelectScheduleNo?: (scheduleNo: number) => void;
  selectedRoutes?: SelectedRouteTabItem[];
  onSelectRoute?: (contractId: string) => void;
  onClose: () => void;
  onFlyToStop: (lat: number, lng: number) => void;
  onHoverStop?: (stop: HoveredStopTarget | null) => void;
}

export function ContractInspectorCard({
  contract,
  loading,
  collapsed = false,
  onToggleCollapse,
  activeContractId,
  activeScheduleNo,
  onSelectScheduleNo,
  selectedRoutes,
  onSelectRoute,
  onClose,
  onFlyToStop,
  onHoverStop,
}: Props) {
  const [direction, setDirection] = useState<StopDirection>("OUTBOUND");
  const [internalScheduleNo, setInternalScheduleNo] = useState<number>(1);

  const scheduleGroups = useMemo(
    () => (contract ? groupStopsBySchedule(contract.stops) : []),
    [contract]
  );

  useEffect(() => {
    if (!contract) return;
    const first = scheduleGroups[0];
    const nextSchedNo = first?.schedule_no ?? 1;
    setInternalScheduleNo(nextSchedNo);
    onSelectScheduleNo?.(nextSchedNo);
    const hasOut = (first?.outbound.length ?? 0) > 0;
    const hasIn = (first?.inbound.length ?? 0) > 0;
    setDirection(hasOut || !hasIn ? "OUTBOUND" : "INBOUND");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contract]);

  if (!contract && !loading) return null;

  const currentScheduleNo = activeScheduleNo ?? internalScheduleNo;
  const activeScheduleGroup =
    scheduleGroups.find((g) => g.schedule_no === currentScheduleNo) ??
    scheduleGroups[0];

  const handleChooseSchedule = (num: number) => {
    setInternalScheduleNo(num);
    onSelectScheduleNo?.(num);
    const target = scheduleGroups.find((g) => g.schedule_no === num);
    if (target) {
      if (direction === "OUTBOUND" && target.outbound.length === 0 && target.inbound.length > 0) {
        setDirection("INBOUND");
      } else if (direction === "INBOUND" && target.inbound.length === 0 && target.outbound.length > 0) {
        setDirection("OUTBOUND");
      }
    }
  };

  const currentRouteId = activeContractId ?? contract?.id ?? null;
  const routeList = selectedRoutes ?? [];
  const currentIdx = Math.max(
    0,
    routeList.findIndex((sr) => sr.contract_id === currentRouteId)
  );
  const currentRouteColor =
    routeList.find((sr) => sr.contract_id === currentRouteId)?.color ??
    "#E30613";
  const stepRoute = (delta: number) => {
    if (routeList.length < 2) return;
    const nextIdx = (currentIdx + delta + routeList.length) % routeList.length;
    onSelectRoute?.(routeList[nextIdx].contract_id);
  };

  const stops = activeScheduleGroup
    ? direction === "OUTBOUND"
      ? activeScheduleGroup.outbound
      : activeScheduleGroup.inbound
    : [];

  // Docked slim right-edge pill when collapsed so user can pan the full map freely
  if (collapsed) {
    const activeTab = routeList.find((sr) => sr.contract_id === currentRouteId);
    const labelCode = activeTab?.route_code ?? contract?.route_code ?? "";
    const labelName = activeTab?.route_name ?? contract?.route_name ?? "รายละเอียดสัญญา";
    return (
      <div
        className="diorama-panel"
        style={{
          position: "fixed",
          top: 74,
          right: 16,
          zIndex: 30,
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          padding: "6px 8px 6px 10px",
          maxWidth: "min(320px, calc(100vw - 32px))",
        }}
      >
        <span
          style={{
            width: 10,
            height: 10,
            borderRadius: "50%",
            background: currentRouteColor,
            border: "1.5px solid #1D2B44",
            flexShrink: 0,
          }}
        />
        <button
          type="button"
          onClick={onToggleCollapse}
          style={{
            border: "none",
            background: "transparent",
            padding: 0,
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            color: "#1D2B44",
            fontFamily: "var(--font-thai)",
            fontSize: 12.5,
            fontWeight: 700,
            minWidth: 0,
          }}
          title="กางแผงรายละเอียดสัญญา"
        >
          {labelCode && (
            <span className="mono-num" style={{ color: "#E30613", flexShrink: 0 }}>
              [{labelCode}]
            </span>
          )}
          <span
            style={{
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {labelName}
          </span>
          <PanelRightOpen size={15} style={{ flexShrink: 0 }} />
        </button>
        <button
          type="button"
          onClick={() => {
            onHoverStop?.(null);
            onClose();
          }}
          style={{
            border: "none",
            borderLeft: "1px solid #E7E0D3",
            background: "transparent",
            padding: "2px 2px 2px 6px",
            cursor: "pointer",
            color: "#71717A",
            display: "inline-flex",
            alignItems: "center",
          }}
          title="ปิดแผงข้อมูล"
        >
          <X size={14} />
        </button>
      </div>
    );
  }

  return (
    <aside
      className="diorama-panel"
      style={{
        position: "fixed",
        top: 74,
        right: 16,
        bottom: 16,
        width: "min(440px, calc(100vw - 32px))",
        zIndex: 30,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
      }}
      aria-label="รายละเอียดสัญญาขนส่ง"
    >
      {/* Airmail 4px+ striped header */}
      <div className="airmail-stripe" />

      {/* Compact Single-Row Multi-Route Navigator */}
      {routeList.length > 1 && (
        <div
          style={{
            padding: "8px 12px",
            background: "#F4EFE6",
            borderBottom: "2px solid #1D2B44",
            display: "flex",
            alignItems: "center",
            gap: 6,
            flexShrink: 0,
          }}
        >
          <button
            type="button"
            onClick={() => stepRoute(-1)}
            title="เส้นทางก่อนหน้า"
            style={{
              width: 28,
              height: 30,
              borderRadius: 4,
              border: "1.5px solid #1D2B44",
              background: "#FFFDF9",
              color: "#1D2B44",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              flexShrink: 0,
            }}
          >
            <ChevronLeft size={16} />
          </button>

          <span
            title="สีเส้นทางบนแผนที่"
            style={{
              width: 10,
              height: 10,
              borderRadius: "50%",
              background: currentRouteColor,
              border: "1.5px solid #1D2B44",
              flexShrink: 0,
            }}
          />

          <select
            aria-label="เลือกดูรายละเอียดเส้นทางที่เลือก"
            value={currentRouteId ?? routeList[0].contract_id}
            onChange={(e) => onSelectRoute?.(e.target.value)}
            style={{
              flex: 1,
              minWidth: 0,
              height: 30,
              padding: "0 8px",
              borderRadius: 4,
              border: "1.5px solid #1D2B44",
              background: "#FFFFFF",
              color: "#1D2B44",
              fontFamily: "var(--font-thai)",
              fontSize: 12.5,
              fontWeight: 700,
              cursor: "pointer",
              outline: "none",
            }}
          >
            {routeList.map((sr, idx) => (
              <option key={sr.contract_id} value={sr.contract_id}>
                {idx + 1}. [{sr.route_code}] {sr.route_name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => stepRoute(1)}
            title="เส้นทางถัดไป"
            style={{
              width: 28,
              height: 30,
              borderRadius: 4,
              border: "1.5px solid #1D2B44",
              background: "#FFFDF9",
              color: "#1D2B44",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              flexShrink: 0,
            }}
          >
            <ChevronRight size={16} />
          </button>

          <span
            className="mono-num"
            style={{
              fontSize: 11,
              fontWeight: 700,
              color: "#FFFFFF",
              background: currentRouteColor,
              padding: "3px 7px",
              borderRadius: 4,
              whiteSpace: "nowrap",
              flexShrink: 0,
            }}
          >
            {currentIdx + 1}/{routeList.length}
          </span>

          {!contract && (
            <button
              type="button"
              onClick={onClose}
              className="diorama-btn"
              style={{ padding: "2px 6px", boxShadow: "1.5px 1.5px 0 #1D2B44" }}
              title="ปิดแผงข้อมูล"
            >
              <X size={14} />
            </button>
          )}
        </div>
      )}

      {loading || !contract ? (
        <div style={{ padding: 28, textAlign: "center", color: "#52525B" }}>
          กำลังโหลดข้อมูลสัญญา...
        </div>
      ) : (
        <>
          {/* Compact Header */}
          <div
            style={{
              padding: "10px 14px",
              borderBottom: "2px solid #1D2B44",
              background: "#FFFDF9",
              flexShrink: 0,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                marginBottom: 4,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <span className="postmark-stamp" style={{ fontSize: 10.5, padding: "1px 7px" }}>
                  {contract.status} ·{" "}
                  {contract.contract_type === "WITH_CONTRACT"
                    ? "มีสัญญา"
                    : "ไม่มีสัญญา"}
                </span>
                <span
                  className="mono-num"
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    color: "#1D2B44",
                    background: "#F4EFE6",
                    border: "1px solid #1D2B44",
                    padding: "1px 6px",
                    borderRadius: 3,
                  }}
                >
                  {contract.route_code}
                </span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                {onToggleCollapse && (
                  <button
                    type="button"
                    onClick={() => {
                      onHoverStop?.(null);
                      onToggleCollapse();
                    }}
                    className="diorama-btn"
                    style={{ padding: "3px 7px", boxShadow: "2px 2px 0 #1D2B44", fontSize: 11.5 }}
                    title="ซ่อนแผงชั่วคราวเพื่อดูแผนที่เต็มจอ"
                  >
                    <PanelRightClose size={14} />
                    <span>ซ่อนแผง</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onHoverStop?.(null);
                    onClose();
                  }}
                  className="diorama-btn"
                  style={{ padding: "3px 6px", boxShadow: "2px 2px 0 #1D2B44" }}
                  title="ปิดแผงข้อมูล"
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            <h2
              style={{
                margin: "0 0 4px",
                fontFamily: "var(--font-display)",
                fontSize: 16.5,
                lineHeight: 1.25,
                color: "#1D2B44",
              }}
            >
              {contract.route_name}
            </h2>

            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "2px 12px",
                fontSize: 11.5,
                color: "#3F3F46",
              }}
            >
              <span>
                <span style={{ color: "#71717A" }}>สัญญา: </span>
                <strong className="mono-num" style={{ color: "#E30613" }}>
                  {contract.contract_number}
                </strong>
              </span>
              <span>
                <span style={{ color: "#71717A" }}>ผู้ว่าจ้าง: </span>
                <strong>{contract.employer_name}</strong>
              </span>
              <span style={{ width: "100%" }}>
                <span style={{ color: "#71717A" }}>คู่ค้า: </span>
                <strong>{contract.vendor_name}</strong>
              </span>
            </div>
          </div>

          {/* Scrollable Body (Timetable First!) */}
          <div style={{ flex: 1, overflowY: "auto", padding: "12px 14px" }}>
            {/* #1 PRIORITY: Schedule Timetable */}
            <div style={{ marginBottom: 14 }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: 8,
                  gap: 6,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    fontSize: 13,
                    fontWeight: 700,
                    color: "#1D2B44",
                  }}
                >
                  <Clock size={15} color="#E30613" />
                  <span>
                    ตารางเวลาเข้า–ออก ({stops.length} จุด)
                    {scheduleGroups.length > 1
                      ? ` · ${scheduleGroups.length} ตาราง`
                      : ""}
                  </span>
                </div>
                <div style={{ display: "flex", gap: 4 }}>
                  <button
                    type="button"
                    onClick={() => setDirection("OUTBOUND")}
                    style={{
                      padding: "4px 9px",
                      fontSize: 11.5,
                      fontWeight: 700,
                      border: "1.5px solid #1D2B44",
                      borderRadius: 3,
                      cursor: "pointer",
                      background: direction === "OUTBOUND" ? "#E30613" : "#FFFFFF",
                      color: direction === "OUTBOUND" ? "#FFFFFF" : "#1D2B44",
                    }}
                  >
                    เที่ยวไป
                  </button>
                  <button
                    type="button"
                    onClick={() => setDirection("INBOUND")}
                    style={{
                      padding: "4px 9px",
                      fontSize: 11.5,
                      fontWeight: 700,
                      border: "1.5px solid #1D2B44",
                      borderRadius: 3,
                      cursor: "pointer",
                      background: direction === "INBOUND" ? "#E30613" : "#FFFFFF",
                      color: direction === "INBOUND" ? "#FFFFFF" : "#1D2B44",
                    }}
                  >
                    เที่ยวกลับ
                  </button>
                </div>
              </div>

              {/* Multi-Schedule Selector Strip when contract has > 1 schedule */}
              {scheduleGroups.length > 1 && (
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: 5,
                    marginBottom: 8,
                    padding: "6px 8px",
                    background: "#F4EFE6",
                    border: "1.5px solid #1D2B44",
                    borderRadius: 4,
                  }}
                >
                  {scheduleGroups.map((g) => {
                    const isActive =
                      activeScheduleGroup?.schedule_no === g.schedule_no;
                    return (
                      <button
                        key={g.schedule_no}
                        type="button"
                        onClick={() => handleChooseSchedule(g.schedule_no)}
                        style={{
                          padding: "3px 9px",
                          borderRadius: 3,
                          fontSize: 11.5,
                          fontWeight: 700,
                          fontFamily: "var(--font-thai)",
                          cursor: "pointer",
                          border: `1.5px solid ${isActive ? "#1D2B44" : "#C8B9A0"}`,
                          background: isActive ? "#1D2B44" : "#FFFDF9",
                          color: isActive ? "#FFFFFF" : "#1D2B44",
                        }}
                      >
                        {g.schedule_name}
                      </button>
                    );
                  })}
                </div>
              )}

              <div
                style={{
                  border: "2px solid #1D2B44",
                  borderRadius: 4,
                  overflow: "hidden",
                  background: "#FFFFFF",
                  boxShadow: "2px 2px 0 #1D2B44",
                }}
              >
                {/* Table Header */}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "32px 1fr 56px 56px",
                    alignItems: "center",
                    background: "#1D2B44",
                    color: "#FFFDF9",
                    padding: "6px 8px",
                    fontSize: 11,
                    fontWeight: 700,
                  }}
                >
                  <span style={{ textAlign: "center" }}>#</span>
                  <span>ที่ทำการไปรษณีย์</span>
                  <span style={{ textAlign: "center" }}>เข้า</span>
                  <span style={{ textAlign: "center" }}>ออก</span>
                </div>

                {stops.length === 0 ? (
                  <div
                    style={{
                      padding: "16px 12px",
                      textAlign: "center",
                      fontSize: 12,
                      color: "#71717A",
                    }}
                  >
                    ไม่มีข้อมูลจุดจอดในทิศทางนี้
                  </div>
                ) : (
                  stops.map((stop, idx) => {
                    const isFirst = idx === 0;
                    const isLast = idx === stops.length - 1;
                    const badgeBg = isFirst
                      ? "#E30613"
                      : isLast
                      ? "#1D2B44"
                      : "#F5B700";
                    const badgeFg = isFirst || isLast ? "#FFFFFF" : "#1D2B44";
                    const roleText = isFirst
                      ? "ต้นทาง"
                      : isLast
                      ? "ปลายทาง"
                      : null;
                    const arrText = formatTimeShort(stop.arrival_time);
                    const depText = formatTimeShort(stop.departure_time);

                    return (
                      <button
                        key={stop.id ?? `${stop.post_office_id}-${idx}`}
                        type="button"
                        onClick={() => onFlyToStop(stop.latitude, stop.longitude)}
                        onMouseEnter={() =>
                          onHoverStop?.({
                            post_office_id: stop.post_office_id,
                            office_name: stop.office_name,
                            latitude: stop.latitude,
                            longitude: stop.longitude,
                          })
                        }
                        onMouseLeave={() => onHoverStop?.(null)}
                        style={{
                          width: "100%",
                          display: "grid",
                          gridTemplateColumns: "32px 1fr 56px 56px",
                          alignItems: "center",
                          padding: "7px 8px",
                          border: "none",
                          borderTop: idx === 0 ? "none" : "1px solid #E7E0D3",
                          background: idx % 2 === 0 ? "#FFFFFF" : "#FAF7F2",
                          cursor: "pointer",
                          textAlign: "left",
                        }}
                        title="ชี้เพื่อเน้นตำแหน่ง · คลิกเพื่อซูมไปยังที่ทำการนี้"
                      >
                        <span
                          className="mono-num"
                          style={{
                            justifySelf: "center",
                            width: 22,
                            height: 22,
                            borderRadius: 4,
                            background: badgeBg,
                            color: badgeFg,
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: 11,
                            fontWeight: 700,
                          }}
                        >
                          {stop.stop_order}
                        </span>

                        <div style={{ minWidth: 0, paddingRight: 6 }}>
                          <div
                            style={{
                              fontSize: 12.5,
                              fontWeight: 700,
                              color: "#1D2B44",
                              display: "flex",
                              alignItems: "center",
                              gap: 4,
                              flexWrap: "wrap",
                            }}
                          >
                            <MapPin size={12} color="#E30613" style={{ flexShrink: 0 }} />
                            <span>{stop.office_name}</span>
                            {roleText && (
                              <span
                                style={{
                                  fontSize: 9.5,
                                  fontWeight: 700,
                                  padding: "0px 4px",
                                  borderRadius: 2,
                                  background: badgeBg,
                                  color: badgeFg,
                                }}
                              >
                                {roleText}
                              </span>
                            )}
                          </div>
                          <div
                            className="mono-num"
                            style={{ fontSize: 10.5, color: "#71717A", marginLeft: 16 }}
                          >
                            {stop.office_code}
                          </div>
                        </div>

                        <span
                          className="mono-num"
                          style={{
                            textAlign: "center",
                            fontSize: 13,
                            fontWeight: arrText === "--:--" ? 500 : 700,
                            color: arrText === "--:--" ? "#A1A1AA" : "#1D2B44",
                          }}
                        >
                          {arrText}
                        </span>

                        <span
                          className="mono-num"
                          style={{
                            textAlign: "center",
                            fontSize: 13,
                            fontWeight: depText === "--:--" ? 500 : 700,
                            color: depText === "--:--" ? "#A1A1AA" : "#E30613",
                          }}
                        >
                          {depText}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* #2 Vehicles */}
            <div style={{ marginBottom: 16 }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: 12.5,
                  fontWeight: 700,
                  color: "#1D2B44",
                  marginBottom: 8,
                }}
              >
                <Truck size={14} color="#E30613" />
                <span>ยานพาหนะประจำเส้นทาง ({contract.vehicle_count} คัน)</span>
              </div>
              {contract.vehicles.length === 0 ? (
                <div
                  style={{
                    border: "1.5px dashed #1D2B44",
                    borderRadius: 4,
                    background: "#F4EFE6",
                    padding: "8px 10px",
                    fontSize: 12,
                    color: "#71717A",
                  }}
                >
                  ยังไม่ระบุทะเบียนรถ
                </div>
              ) : (
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns:
                      contract.vehicles.length === 1
                        ? "1fr"
                        : "repeat(2, minmax(0, 1fr))",
                    gap: 8,
                  }}
                >
                  {contract.vehicles.map((v, idx) => (
                    <div
                      key={v.id ?? idx}
                      style={{
                        border: "1.5px solid #1D2B44",
                        borderTop: "3.5px solid #E30613",
                        borderRadius: 4,
                        background: "#FFFDF9",
                        padding: "6px 10px",
                        display: "flex",
                        flexDirection: "column",
                        boxShadow: "2px 2px 0 #1D2B44",
                        minWidth: 0,
                      }}
                    >
                      <span
                        className="mono-num"
                        style={{
                          fontSize: 13,
                          fontWeight: 700,
                          color: "#1D2B44",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {v.license_plate}
                      </span>
                      {v.vehicle_type && (
                        <span
                          style={{
                            fontSize: 11,
                            color: "#52525B",
                            borderTop: "1px dashed #D6D3CE",
                            marginTop: 4,
                            paddingTop: 3,
                          }}
                        >
                          {v.vehicle_type}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* #3 Budget & Distance Postal Ticket (no contract duration) */}
            <div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: 12.5,
                  fontWeight: 700,
                  color: "#1D2B44",
                  marginBottom: 8,
                }}
              >
                <Banknote size={14} color="#E30613" />
                <span>ข้อมูลสัญญาและงบประมาณ</span>
              </div>

              <div
                style={{
                  border: "2px solid #1D2B44",
                  borderRadius: 4,
                  background: "#FFFDF9",
                  boxShadow: "3px 3px 0 #1D2B44",
                  overflow: "hidden",
                }}
              >
                {/* Top 2-column perforated fee strip */}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                  }}
                >
                  <div
                    style={{
                      padding: "11px 12px",
                      background: "#FFFDF9",
                      borderRight: "1.5px dashed #1D2B44",
                      display: "flex",
                      flexDirection: "column",
                      gap: 3,
                      minWidth: 0,
                    }}
                  >
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 600,
                        color: "#52525B",
                      }}
                    >
                      ค่าจ้าง / เดือน
                    </span>
                    <span
                      className="mono-num"
                      style={{
                        fontSize: 16.5,
                        fontWeight: 800,
                        color: "#1D2B44",
                        lineHeight: 1.25,
                      }}
                    >
                      ฿{formatMoney(contract.monthly_fee)}
                    </span>
                  </div>

                  <div
                    style={{
                      padding: "11px 12px",
                      background: "#FFF3D1",
                      display: "flex",
                      flexDirection: "column",
                      gap: 3,
                      minWidth: 0,
                    }}
                  >
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 600,
                        color: "#52525B",
                      }}
                    >
                      รวมตลอดสัญญา
                    </span>
                    <span
                      className="mono-num"
                      style={{
                        fontSize: 16.5,
                        fontWeight: 800,
                        color: "#E30613",
                        lineHeight: 1.25,
                      }}
                    >
                      ฿{formatMoney(contract.total_contract_fee)}
                    </span>
                  </div>
                </div>

                {/* Bottom full-width round-trip distance strip */}
                <div
                  style={{
                    borderTop: "1.5px dashed #1D2B44",
                    background: "#F4EFE6",
                    padding: "10px 12px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    flexWrap: "wrap",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <span
                      aria-hidden="true"
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: 4,
                        border: "1.5px solid #1D2B44",
                        background: "#FFFDF9",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                      }}
                    >
                      <Route size={14} color="#1D2B44" />
                    </span>
                    <div style={{ lineHeight: 1.2 }}>
                      <div
                        style={{
                          fontSize: 10.5,
                          fontWeight: 600,
                          color: "#52525B",
                        }}
                      >
                        ระยะทางไป-กลับ
                      </div>
                      <div
                        className="mono-num"
                        style={{
                          fontSize: 14,
                          fontWeight: 800,
                          color: "#1D2B44",
                        }}
                      >
                        {formatNumber(contract.daily_distance_km)} กม./วัน
                      </div>
                    </div>
                  </div>

                  <span
                    className="mono-num"
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      color: "#1D2B44",
                      background: "#FFFDF9",
                      border: "1.5px solid #1D2B44",
                      borderRadius: 3,
                      padding: "3px 8px",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {formatNumber(contract.monthly_distance_km)} กม./เดือน (×30)
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Footer Print Timetable + PDF Button */}
          <div
            style={{
              padding: "12px 16px",
              borderTop: "2px solid #1D2B44",
              background: "#F4EFE6",
              display: "flex",
              gap: 8,
            }}
          >
            <button
              type="button"
              onClick={() => printContractTimetable(contract)}
              className="diorama-btn"
              style={{ flex: "0 0 auto", padding: "8px 12px" }}
              title="พิมพ์ใบตารางเวลาเดินรถขนาด A4"
            >
              <Printer size={15} />
              <span>พิมพ์ A4</span>
            </button>
            {contract.pdf_url ? (
              <a
                href={contract.pdf_url}
                target="_blank"
                rel="noopener noreferrer"
                className="diorama-btn diorama-btn-red"
                style={{ flex: 1 }}
              >
                <FileText size={16} />
                <span>เปิดดูไฟล์สัญญา PDF</span>
              </a>
            ) : (
              <button
                type="button"
                disabled
                className="diorama-btn"
                style={{ flex: 1, opacity: 0.55, cursor: "not-allowed" }}
              >
                <FileText size={16} />
                <span>ยังไม่มีไฟล์ PDF แนบ</span>
              </button>
            )}
          </div>
        </>
      )}
    </aside>
  );
}

