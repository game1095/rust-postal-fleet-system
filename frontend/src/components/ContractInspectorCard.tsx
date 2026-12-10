import { useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  MapPin,
  Truck,
  X,
} from "lucide-react";
import type { ContractDetail, StopDirection } from "../types";
import {
  formatDateThaiShort,
  formatMoney,
  formatNumber,
  formatTimeShort,
} from "../utils/contractCalc";

export interface SelectedRouteTabItem {
  contract_id: string;
  route_code: string;
  route_name: string;
  color?: string;
}

interface Props {
  contract: ContractDetail | null;
  loading: boolean;
  activeContractId?: string | null;
  selectedRoutes?: SelectedRouteTabItem[];
  onSelectRoute?: (contractId: string) => void;
  onClose: () => void;
  onFlyToStop: (lat: number, lng: number) => void;
}

export function ContractInspectorCard({
  contract,
  loading,
  activeContractId,
  selectedRoutes,
  onSelectRoute,
  onClose,
  onFlyToStop,
}: Props) {
  const [direction, setDirection] = useState<StopDirection>("OUTBOUND");

  useEffect(() => {
    if (!contract) return;
    const hasOut = contract.stops.some((s) => s.direction === "OUTBOUND");
    const hasIn = contract.stops.some((s) => s.direction === "INBOUND");
    setDirection(hasOut || !hasIn ? "OUTBOUND" : "INBOUND");
  }, [contract]);

  if (!contract && !loading) return null;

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

  const stops = contract
    ? contract.stops
        .filter((s) => s.direction === direction)
        .sort((a, b) => a.stop_order - b.stop_order)
    : [];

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
              <button
                type="button"
                onClick={onClose}
                className="diorama-btn"
                style={{ padding: "3px 6px", boxShadow: "2px 2px 0 #1D2B44" }}
                title="ปิดแผงข้อมูล"
              >
                <X size={15} />
              </button>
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
                  <span>ตารางเวลาเข้า–ออก ({stops.length} จุด)</span>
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
                        title="คลิกเพื่อซูมแผนที่ไปยังที่ทำการนี้"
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
            <div style={{ marginBottom: 14 }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: 12,
                  fontWeight: 700,
                  color: "#1D2B44",
                  marginBottom: 6,
                }}
              >
                <Truck size={14} color="#E30613" />
                <span>ยานพาหนะประจำเส้นทาง ({contract.vehicle_count} คัน)</span>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {contract.vehicles.length === 0 ? (
                  <span style={{ fontSize: 12, color: "#71717A" }}>
                    ยังไม่ระบุทะเบียนรถ
                  </span>
                ) : (
                  contract.vehicles.map((v, idx) => (
                    <div
                      key={v.id ?? idx}
                      style={{
                        border: "1.5px solid #1D2B44",
                        borderTop: "3px solid #E30613",
                        borderRadius: 3,
                        background: "#FFFDF9",
                        padding: "4px 9px",
                        display: "flex",
                        flexDirection: "column",
                        boxShadow: "1.5px 1.5px 0 #1D2B44",
                        minWidth: 112,
                      }}
                    >
                      <span
                        className="mono-num"
                        style={{
                          fontSize: 12.5,
                          fontWeight: 700,
                          color: "#1D2B44",
                        }}
                      >
                        {v.license_plate}
                      </span>
                      {v.vehicle_type && (
                        <span
                          style={{
                            fontSize: 10.5,
                            color: "#52525B",
                            borderTop: "1px dashed #D6D3CE",
                            marginTop: 2,
                            paddingTop: 2,
                          }}
                        >
                          {v.vehicle_type}
                        </span>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* #3 Contract & Budget Summary (Compact Secondary Info) */}
            <div>
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 700,
                  color: "#1D2B44",
                  marginBottom: 6,
                }}
              >
                ข้อมูลสัญญาและงบประมาณ
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: 6,
                }}
              >
                <div
                  style={{
                    border: "1.5px solid #1D2B44",
                    background: "#F4EFE6",
                    padding: "6px 9px",
                    borderRadius: 3,
                  }}
                >
                  <div style={{ fontSize: 10.5, color: "#52525B", fontWeight: 600 }}>
                    ค่าจ้าง / เดือน
                  </div>
                  <div
                    className="mono-num"
                    style={{ fontSize: 14.5, fontWeight: 700, color: "#1D2B44" }}
                  >
                    ฿{formatMoney(contract.monthly_fee)}
                  </div>
                </div>

                <div
                  style={{
                    border: "1.5px solid #1D2B44",
                    background: "#FFF3D1",
                    padding: "6px 9px",
                    borderRadius: 3,
                  }}
                >
                  <div style={{ fontSize: 10.5, color: "#52525B", fontWeight: 600 }}>
                    ตลอดอายุสัญญา ({contract.total_months} ด.)
                  </div>
                  <div
                    className="mono-num"
                    style={{ fontSize: 14.5, fontWeight: 700, color: "#E30613" }}
                  >
                    ฿{formatMoney(contract.total_contract_fee)}
                  </div>
                </div>

                <div
                  style={{
                    border: "1.5px solid #1D2B44",
                    background: "#FFFFFF",
                    padding: "6px 9px",
                    borderRadius: 3,
                  }}
                >
                  <div style={{ fontSize: 10.5, color: "#52525B", fontWeight: 600 }}>
                    ระยะเวลาสัญญา
                  </div>
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: "#1D2B44" }}>
                    {contract.duration_years} ปี {contract.duration_months} เดือน
                  </div>
                  <div className="mono-num" style={{ fontSize: 10.5, color: "#52525B" }}>
                    {formatDateThaiShort(contract.start_date)} –{" "}
                    {formatDateThaiShort(contract.end_date)}
                  </div>
                </div>

                <div
                  style={{
                    border: "1.5px solid #1D2B44",
                    background: "#FFFFFF",
                    padding: "6px 9px",
                    borderRadius: 3,
                  }}
                >
                  <div style={{ fontSize: 10.5, color: "#52525B", fontWeight: 600 }}>
                    ระยะทางไป-กลับ
                  </div>
                  <div
                    className="mono-num"
                    style={{ fontSize: 12.5, fontWeight: 700, color: "#1D2B44" }}
                  >
                    {formatNumber(contract.daily_distance_km)} กม./วัน
                  </div>
                  <div className="mono-num" style={{ fontSize: 10.5, color: "#52525B" }}>
                    {formatNumber(contract.monthly_distance_km)} กม./เดือน (×30)
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Footer PDF Button */}
          <div
            style={{
              padding: "12px 16px",
              borderTop: "2px solid #1D2B44",
              background: "#F4EFE6",
            }}
          >
            {contract.pdf_url ? (
              <a
                href={contract.pdf_url}
                target="_blank"
                rel="noopener noreferrer"
                className="diorama-btn diorama-btn-red"
                style={{ width: "100%" }}
              >
                <FileText size={16} />
                <span>เปิดดูไฟล์สัญญา PDF</span>
              </a>
            ) : (
              <button
                type="button"
                disabled
                className="diorama-btn"
                style={{ width: "100%", opacity: 0.55, cursor: "not-allowed" }}
              >
                <FileText size={16} />
                <span>ยังไม่มีไฟล์ PDF แนบในสัญญานี้</span>
              </button>
            )}
          </div>
        </>
      )}
    </aside>
  );
}

