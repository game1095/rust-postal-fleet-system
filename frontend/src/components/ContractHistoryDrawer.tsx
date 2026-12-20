import { useEffect, useMemo, useState } from "react";
import { FileText, Lock, X } from "lucide-react";
import type { ContractDetail, StopDirection } from "../types";
import {
  formatDateThaiShort,
  formatMoney,
  formatNumber,
  formatTimeShort,
  groupStopsBySchedule,
} from "../utils/contractCalc";

interface Props {
  contract: ContractDetail | null;
  onClose: () => void;
}

export function ContractHistoryDrawer({ contract, onClose }: Props) {
  const [direction, setDirection] = useState<StopDirection>("OUTBOUND");
  const [scheduleNo, setScheduleNo] = useState<number>(1);

  const scheduleGroups = useMemo(
    () => (contract ? groupStopsBySchedule(contract.stops) : []),
    [contract]
  );

  useEffect(() => {
    if (!contract) return;
    const firstGroup = scheduleGroups[0];
    setScheduleNo(firstGroup?.schedule_no ?? 1);
    const hasOut = (firstGroup?.outbound.length ?? 0) > 0;
    const hasIn = (firstGroup?.inbound.length ?? 0) > 0;
    setDirection(hasOut || !hasIn ? "OUTBOUND" : "INBOUND");
  }, [contract, scheduleGroups]);

  useEffect(() => {
    if (!contract) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [contract, onClose]);

  if (!contract) return null;

  const isLocked =
    contract.status === "REPLACED" || contract.status === "EXPIRED";
  const activeGroup =
    scheduleGroups.find((g) => g.schedule_no === scheduleNo) ??
    scheduleGroups[0];
  const stops = activeGroup
    ? direction === "OUTBOUND"
      ? activeGroup.outbound
      : activeGroup.inbound
    : [];

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 55,
        background: "rgba(24, 24, 27, 0.35)",
        display: "flex",
        justifyContent: "flex-end",
      }}
      onClick={onClose}
    >
      <aside
        style={{
          width: "min(520px, 100vw)",
          height: "100%",
          background: "#FFFFFF",
          borderLeft: "1px solid #D6D3CE",
          display: "flex",
          flexDirection: "column",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            padding: "16px 20px",
            borderBottom: "1px solid #D6D3CE",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: 12,
            background: "#F7F6F2",
          }}
        >
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span
                className={`badge ${
                  contract.status === "ACTIVE"
                    ? "badge-active"
                    : contract.status === "DRAFT"
                    ? "badge-draft"
                    : "badge-replaced"
                }`}
              >
                {contract.status}
              </span>
              {isLocked && (
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    fontSize: 11.5,
                    color: "#52525B",
                  }}
                >
                  <Lock size={12} />
                  Read-only History Record
                </span>
              )}
            </div>
            <h3 style={{ margin: "6px 0 2px", fontSize: 17, fontWeight: 700 }}>
              สัญญาเลขที่{" "}
              <span className="mono-num">{contract.contract_number}</span>
            </h3>
            <div style={{ fontSize: 12.5, color: "#52525B" }}>
              {contract.route_code} — {contract.route_name}
            </div>
          </div>
          <button type="button" onClick={onClose} className="bo-btn bo-btn-sm">
            <X size={15} />
          </button>
        </div>

        <div style={{ flex: 1, overflowY: "auto", padding: 20 }}>
          {/* Summary Grid */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: 10,
              marginBottom: 18,
            }}
          >
            <div style={{ border: "1px solid #D6D3CE", padding: 10, borderRadius: 3 }}>
              <div style={{ fontSize: 11.5, color: "#52525B" }}>คู่ค้า</div>
              <div style={{ fontSize: 13.5, fontWeight: 600 }}>
                {contract.vendor_name}
              </div>
            </div>
            <div style={{ border: "1px solid #D6D3CE", padding: 10, borderRadius: 3 }}>
              <div style={{ fontSize: 11.5, color: "#52525B" }}>ผู้ว่าจ้าง</div>
              <div style={{ fontSize: 13.5, fontWeight: 600 }}>
                {contract.employer_name}
              </div>
            </div>
            <div style={{ border: "1px solid #D6D3CE", padding: 10, borderRadius: 3 }}>
              <div style={{ fontSize: 11.5, color: "#52525B" }}>ช่วงเวลาสัญญา</div>
              <div className="mono-num" style={{ fontSize: 13, fontWeight: 600 }}>
                {formatDateThaiShort(contract.start_date)} –{" "}
                {formatDateThaiShort(contract.end_date)}
              </div>
              <div style={{ fontSize: 11.5, color: "#52525B" }}>
                {contract.duration_years} ปี {contract.duration_months} เดือน (
                {contract.total_months} เดือน)
              </div>
            </div>
            <div style={{ border: "1px solid #D6D3CE", padding: 10, borderRadius: 3 }}>
              <div style={{ fontSize: 11.5, color: "#52525B" }}>งบประมาณ</div>
              <div className="mono-num" style={{ fontSize: 13, fontWeight: 700 }}>
                ฿{formatMoney(contract.monthly_fee)} / เดือน
              </div>
              <div className="mono-num" style={{ fontSize: 12, color: "#C8102E", fontWeight: 600 }}>
                รวม ฿{formatMoney(contract.total_contract_fee)}
              </div>
            </div>
            <div style={{ border: "1px solid #D6D3CE", padding: 10, borderRadius: 3 }}>
              <div style={{ fontSize: 11.5, color: "#52525B" }}>ระยะทางไป-กลับ</div>
              <div className="mono-num" style={{ fontSize: 13, fontWeight: 600 }}>
                {formatNumber(contract.daily_distance_km)} กม./วัน
              </div>
              <div className="mono-num" style={{ fontSize: 11.5, color: "#52525B" }}>
                {formatNumber(contract.monthly_distance_km)} กม./เดือน
              </div>
            </div>
            <div style={{ border: "1px solid #D6D3CE", padding: 10, borderRadius: 3 }}>
              <div style={{ fontSize: 11.5, color: "#52525B" }}>ประเภทสัญญา</div>
              <div style={{ fontSize: 13, fontWeight: 600 }}>
                {contract.contract_type === "WITH_CONTRACT"
                  ? "มีสัญญา (WITH_CONTRACT)"
                  : "ไม่มีสัญญา (WITHOUT_CONTRACT)"}
              </div>
            </div>
          </div>

          {/* Vehicles */}
          <div style={{ marginBottom: 18 }}>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>
              ทะเบียนรถในสัญญา ({contract.vehicle_count} คัน)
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
                <tr style={{ background: "#F7F6F2", borderBottom: "1px solid #D6D3CE" }}>
                  <th style={{ padding: "6px 10px", textAlign: "left" }}>ทะเบียน</th>
                  <th style={{ padding: "6px 10px", textAlign: "left" }}>ประเภทรถ</th>
                </tr>
              </thead>
              <tbody>
                {contract.vehicles.length === 0 ? (
                  <tr>
                    <td colSpan={2} style={{ padding: "12px 10px", textAlign: "center", color: "#71717A" }}>
                      ไม่มีข้อมูลทะเบียนรถในสัญญา
                    </td>
                  </tr>
                ) : (
                  contract.vehicles.map((v, idx) => (
                    <tr key={v.id ?? idx} style={{ borderBottom: "1px solid #E4E4E7" }}>
                      <td className="mono-num" style={{ padding: "6px 10px", fontWeight: 600 }}>
                        {v.license_plate}
                      </td>
                      <td style={{ padding: "6px 10px", color: "#52525B" }}>
                        {v.vehicle_type || "-"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Stops */}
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
              <span style={{ fontSize: 13, fontWeight: 700 }}>
                จุดจอดและเวลาเข้า-ออก
                {scheduleGroups.length > 1
                  ? ` (${scheduleGroups.length} ตาราง)`
                  : ""}
              </span>
              <div style={{ display: "flex", gap: 4 }}>
                <button
                  type="button"
                  className={`bo-btn bo-btn-sm ${
                    direction === "OUTBOUND" ? "bo-btn-primary" : ""
                  }`}
                  onClick={() => setDirection("OUTBOUND")}
                >
                  เที่ยวไป
                </button>
                <button
                  type="button"
                  className={`bo-btn bo-btn-sm ${
                    direction === "INBOUND" ? "bo-btn-primary" : ""
                  }`}
                  onClick={() => setDirection("INBOUND")}
                >
                  เที่ยวกลับ
                </button>
              </div>
            </div>

            {scheduleGroups.length > 1 && (
              <div
                style={{
                  display: "flex",
                  gap: 5,
                  flexWrap: "wrap",
                  marginBottom: 8,
                }}
              >
                {scheduleGroups.map((g) => (
                  <button
                    key={g.schedule_no}
                    type="button"
                    className={`bo-seg-btn ${
                      activeGroup?.schedule_no === g.schedule_no
                        ? "is-active"
                        : ""
                    }`}
                    onClick={() => setScheduleNo(g.schedule_no)}
                  >
                    {g.schedule_name}
                  </button>
                ))}
              </div>
            )}

            <table
              style={{
                width: "100%",
                borderCollapse: "collapse",
                fontSize: 12.5,
                border: "1px solid #D6D3CE",
              }}
            >
              <thead>
                <tr style={{ background: "#F7F6F2", borderBottom: "1px solid #D6D3CE" }}>
                  <th style={{ padding: "6px 8px", textAlign: "left" }}>#</th>
                  <th style={{ padding: "6px 8px", textAlign: "left" }}>ที่ทำการ</th>
                  <th style={{ padding: "6px 8px", textAlign: "left" }}>เข้า</th>
                  <th style={{ padding: "6px 8px", textAlign: "left" }}>ออก</th>
                </tr>
              </thead>
              <tbody>
                {stops.length === 0 ? (
                  <tr>
                    <td colSpan={4} style={{ padding: "14px 8px", textAlign: "center", color: "#71717A" }}>
                      ไม่มีข้อมูลจุดจอดในเที่ยวนี้
                    </td>
                  </tr>
                ) : (
                  stops.map((s, idx) => (
                    <tr key={s.id ?? idx} style={{ borderBottom: "1px solid #E4E4E7" }}>
                      <td className="mono-num" style={{ padding: "6px 8px" }}>
                        {s.stop_order}
                      </td>
                      <td style={{ padding: "6px 8px" }}>
                        <span className="mono-num" style={{ color: "#52525B" }}>
                          {s.office_code}
                        </span>{" "}
                        {s.office_name}
                      </td>
                      <td className="mono-num" style={{ padding: "6px 8px" }}>
                        {formatTimeShort(s.arrival_time)}
                      </td>
                      <td className="mono-num" style={{ padding: "6px 8px" }}>
                        {formatTimeShort(s.departure_time)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div
          style={{
            padding: "12px 20px",
            borderTop: "1px solid #D6D3CE",
            background: "#F7F6F2",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          {contract.pdf_url ? (
            <a
              href={contract.pdf_url}
              target="_blank"
              rel="noopener noreferrer"
              className="bo-btn bo-btn-primary"
            >
              <FileText size={15} />
              <span>เปิดดูไฟล์สัญญา PDF</span>
            </a>
          ) : (
            <span style={{ fontSize: 12.5, color: "#71717A" }}>
              ไม่มีไฟล์ PDF แนบ
            </span>
          )}
          <button type="button" onClick={onClose} className="bo-btn">
            ปิดหน้าต่าง
          </button>
        </div>
      </aside>
    </div>
  );
}

