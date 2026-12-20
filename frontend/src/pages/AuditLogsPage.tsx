import { Fragment, useEffect, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  FileClock,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Unlock,
  X,
} from "lucide-react";
import { api } from "../api";
import type { AuditLogItem, SecurityStatusSnapshot } from "../types";
import { swal } from "../utils/swal";

const ACTION_OPTIONS = [
  { value: "", label: "การกระทำ: ทั้งหมด" },
  { value: "LOGIN_SUCCESS", label: "เข้าสู่ระบบสำเร็จ (Login)" },
  { value: "LOGIN_FAILED", label: "เข้าสู่ระบบไม่สำเร็จ (Failed)" },
  { value: "LOGOUT", label: "ออกจากระบบ (Logout)" },
  { value: "SESSION_REVOKE", label: "บังคับออกจากระบบ (Revoke)" },
  { value: "SECURITY_BLOCK", label: "บล็อกคำขอต้องสงสัย (WAF/Bot)" },
  { value: "HONEYPOT_TRAP", label: "กับดักสแกน/ดึงข้อมูล (Honeypot)" },
  { value: "RATE_LIMIT_BAN", label: "ระงับ IP ยิง API ถี่เกินกำหนด" },
  { value: "SECURITY_UNBAN", label: "ปลดบล็อก IP" },
  { value: "CONTRACT_REPLACE", label: "ต่อ/แทนที่สัญญา" },
  { value: "CONTRACT_UPDATE", label: "แก้ไขสัญญา/ตารางเวลา" },
  { value: "CONTRACT_DELETE", label: "ลบสัญญา" },
  { value: "CONTRACT_PDF_UPLOAD", label: "อัปโหลด PDF" },
  { value: "ROUTE_CREATE", label: "สร้างเส้นทาง" },
  { value: "ROUTE_UPDATE", label: "แก้ไขเส้นทาง" },
  { value: "ROUTE_DELETE", label: "ลบเส้นทาง" },
  { value: "POST_OFFICE_CREATE", label: "เพิ่มที่ทำการ" },
  { value: "POST_OFFICE_UPDATE", label: "แก้ไขที่ทำการ" },
  { value: "POST_OFFICE_DELETE", label: "ลบที่ทำการ" },
  { value: "USER_CREATE", label: "สร้างผู้ใช้" },
  { value: "USER_UPDATE", label: "แก้ไขผู้ใช้" },
  { value: "USER_DELETE", label: "ลบผู้ใช้" },
  { value: "PASSWORD_CHANGE", label: "เปลี่ยนรหัสผ่าน" },
];

const ENTITY_OPTIONS = [
  { value: "", label: "หมวดข้อมูล: ทั้งหมด" },
  { value: "AUTH", label: "การเข้าสู่ระบบ (AUTH)" },
  { value: "SECURITY", label: "ความปลอดภัย (SECURITY)" },
  { value: "CONTRACT", label: "สัญญา (CONTRACT)" },
  { value: "ROUTE", label: "เส้นทาง (ROUTE)" },
  { value: "POST_OFFICE", label: "ที่ทำการ (POST_OFFICE)" },
  { value: "USER", label: "ผู้ใช้งาน (USER)" },
];

export function AuditLogsPage() {
  const [items, setItems] = useState<AuditLogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [q, setQ] = useState("");
  const [action, setAction] = useState("");
  const [entityType, setEntityType] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [secStatus, setSecStatus] = useState<SecurityStatusSnapshot | null>(null);
  const [unbanningIp, setUnbanningIp] = useState<string | null>(null);

  const fetchSecurityStatus = async () => {
    try {
      const snap = await api.getSecurityStatus();
      setSecStatus(snap);
    } catch {
      // Non-admin users do not have access to live IP ban controls; hide panel silently.
      setSecStatus(null);
    }
  };

  const fetchLogs = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listAuditLogs({
        q: q.trim() || undefined,
        action: action || undefined,
        entity_type: entityType || undefined,
        limit: 150,
      });
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : "โหลดประวัติการใช้งานไม่สำเร็จ");
    } finally {
      setLoading(false);
    }
  };

  const handleUnban = async (ip: string) => {
    const res = await swal.confirm({
      icon: "warning",
      eyebrow: "SECURITY OVERRIDE",
      title: "ยืนยันปลดบล็อก IP นี้?",
      text: "IP ดังกล่าวจะสามารถเข้าถึงระบบและ API ได้ตามปกติทันทีหลังปลดบล็อก",
      detail: `IP Address: ${ip}`,
      confirmButtonText: "ปลดบล็อก IP",
      cancelButtonText: "ยกเลิก",
      danger: true,
    });
    if (!res.isConfirmed) return;

    setUnbanningIp(ip);
    try {
      await api.unbanIp(ip);
      await Promise.all([fetchSecurityStatus(), fetchLogs()]);
      swal.toast({
        icon: "success",
        title: "ปลดบล็อก IP เรียบร้อยแล้ว",
        text: ip,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "ปลดบล็อก IP ไม่สำเร็จ";
      setError(msg);
      void swal.error("ปลดบล็อก IP ไม่สำเร็จ", msg);
    } finally {
      setUnbanningIp(null);
    }
  };

  useEffect(() => {
    fetchSecurityStatus();
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      fetchLogs();
    }, 180);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, action, entityType]);

  const formatDateTime = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString("th-TH", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  };

  const badgeTone = (act: string) => {
    if (
      act.endsWith("_DELETE") ||
      act === "SECURITY_BLOCK" ||
      act === "HONEYPOT_TRAP" ||
      act === "RATE_LIMIT_BAN"
    ) {
      return "badge-expired";
    }
    if (act.endsWith("_CREATE") || act === "CONTRACT_REPLACE" || act === "SECURITY_UNBAN") {
      return "badge-active";
    }
    if (act.endsWith("_UPDATE") || act === "PASSWORD_CHANGE") return "badge-warn";
    return "badge-draft";
  };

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
            SYSTEM AUDIT TRAIL · ACCOUNTABILITY LEDGER
          </div>
          <h1
            style={{
              margin: "2px 0 0",
              fontSize: 18.5,
              fontWeight: 700,
              color: "#18181B",
              display: "flex",
              alignItems: "center",
              gap: 8,
            }}
          >
            <FileClock size={19} color="#C8102E" />
            <span>บันทึกประวัติการใช้งาน (Audit Log)</span>
          </h1>
        </div>

        <button
          type="button"
          className="bo-btn bo-btn-sm"
          onClick={() => {
            fetchLogs();
            fetchSecurityStatus();
          }}
          disabled={loading}
        >
          <RefreshCw size={13} />
          <span>รีเฟรช</span>
        </button>
      </div>

      {/* Admin Live Security Shield Summary */}
      {secStatus && (
        <div
          style={{
            background: "#FFFFFF",
            border: "1px solid #D6D3CE",
            borderLeft: "3px solid #18181B",
            padding: "8px 12px",
            marginBottom: 10,
            flexShrink: 0,
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {secStatus.active_bans.length > 0 ? (
                <ShieldAlert size={15} color="#C8102E" />
              ) : (
                <ShieldCheck size={15} color="#059669" />
              )}
              <span style={{ fontSize: 12.5, fontWeight: 700, color: "#18181B" }}>
                ระบบป้องกันการยิง API / Scraping / การเจาะระบบ
              </span>
              <span className="badge badge-active">ACTIVE</span>
            </div>

            <div
              className="mono-num"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                flexWrap: "wrap",
                fontSize: 11.5,
                color: "#52525B",
              }}
            >
              <span>
                Rate Limit: <strong style={{ color: "#18181B" }}>{secStatus.blocked_rate_limit}</strong>
              </span>
              <span>
                Bot/Scraper: <strong style={{ color: "#18181B" }}>{secStatus.blocked_bot}</strong>
              </span>
              <span>
                WAF Probe: <strong style={{ color: "#18181B" }}>{secStatus.blocked_waf}</strong>
              </span>
              <span>
                Honeypot: <strong style={{ color: "#C8102E" }}>{secStatus.blocked_honeypot}</strong>
              </span>
              <span>
                Token/Origin: <strong style={{ color: "#18181B" }}>{secStatus.blocked_token}</strong>
              </span>
              <span>
                Replay/Sig: <strong style={{ color: "#18181B" }}>{secStatus.blocked_replay ?? 0}</strong>
              </span>
              <span>
                Flood/Conc: <strong style={{ color: "#18181B" }}>{secStatus.blocked_concurrency ?? 0}</strong>
              </span>
            </div>
          </div>

          {secStatus.active_bans.length > 0 && (
            <div
              style={{
                borderTop: "1px dashed #D6D3CE",
                paddingTop: 6,
                display: "flex",
                alignItems: "center",
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              <span style={{ fontSize: 11.5, fontWeight: 700, color: "#991B1B" }}>
                IP ที่ถูกระงับชั่วคราว ({secStatus.active_bans.length}):
              </span>
              {secStatus.active_bans.map((ban) => (
                <span
                  key={ban.ip}
                  className="mono-num"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "2px 7px",
                    background: "#FEF2F2",
                    border: "1px solid #FCA5A5",
                    borderRadius: 2,
                    fontSize: 11,
                    color: "#991B1B",
                  }}
                >
                  <strong>{ban.ip}</strong>
                  <span>({ban.reason} · เหลือ {ban.remaining_secs}s)</span>
                  <button
                    type="button"
                    onClick={() => handleUnban(ban.ip)}
                    disabled={unbanningIp === ban.ip}
                    title={`ปลดบล็อก IP ${ban.ip}`}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 3,
                      border: "1px solid #991B1B",
                      background: "#FFFFFF",
                      color: "#991B1B",
                      borderRadius: 2,
                      padding: "1px 5px",
                      fontSize: 10.5,
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    <Unlock size={10} />
                    <span>ปลดบล็อก</span>
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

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

      {/* Filter Bar */}
      <div
        style={{
          background: "#FFFFFF",
          border: "1px solid #D6D3CE",
          borderTop: "3px solid #C8102E",
          padding: "8px 12px",
          marginBottom: 10,
          display: "flex",
          gap: 8,
          flexWrap: "wrap",
          alignItems: "center",
          flexShrink: 0,
        }}
      >
        <div style={{ position: "relative", flex: "1 1 220px" }}>
          <Search size={14} color="#71717A" style={{ position: "absolute", left: 10, top: 10 }} />
          <input
            className="bo-input"
            style={{ height: 34, paddingLeft: 30, paddingRight: q ? 28 : 10, fontSize: 12.5 }}
            placeholder="ค้นหาชื่อผู้ใช้, รายละเอียดการแก้ไข, รหัสอ้างอิง..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {q && (
            <button
              type="button"
              onClick={() => setQ("")}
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
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div style={{ width: 200 }}>
          <select
            className="bo-select"
            style={{ height: 34, fontSize: 12.5 }}
            value={entityType}
            onChange={(e) => setEntityType(e.target.value)}
          >
            {ENTITY_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>

        <div style={{ width: 210 }}>
          <select
            className="bo-select"
            style={{ height: 34, fontSize: 12.5 }}
            value={action}
            onChange={(e) => setAction(e.target.value)}
          >
            {ACTION_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Audit Table */}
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
            fontSize: 12,
            color: "#52525B",
            display: "flex",
            justifyContent: "space-between",
            flexShrink: 0,
          }}
        >
          <span>
            แสดง <strong className="mono-num">{items.length}</strong> จากทั้งหมด{" "}
            <strong className="mono-num">{total}</strong> รายการ
          </span>
          <span>บันทึกล่าสุดอยู่ด้านบนสุด</span>
        </div>

        <div className="bo-scroll" style={{ flex: 1, minHeight: 0, overflow: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
            <thead style={{ position: "sticky", top: 0, zIndex: 2 }}>
              <tr
                style={{
                  background: "#F7F6F2",
                  borderBottom: "1px solid #D6D3CE",
                  textAlign: "left",
                  color: "#52525B",
                  fontSize: 11.5,
                }}
              >
                <th style={{ padding: "9px 12px", whiteSpace: "nowrap" }}>วัน-เวลา</th>
                <th style={{ padding: "9px 12px" }}>ผู้ดำเนินการ</th>
                <th style={{ padding: "9px 12px" }}>การกระทำ</th>
                <th style={{ padding: "9px 12px" }}>หมวด</th>
                <th style={{ padding: "9px 12px", minWidth: 280 }}>สรุปรายการ</th>
                <th style={{ padding: "9px 10px", width: 52, textAlign: "center" }}>ข้อมูล</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i} style={{ borderBottom: "1px solid #E7E5E0" }}>
                    <td colSpan={6} style={{ padding: 10 }}>
                      <div className="bo-skeleton" style={{ height: 18 }} />
                    </td>
                  </tr>
                ))
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ padding: 32, textAlign: "center", color: "#71717A" }}>
                    ยังไม่มีบันทึกประวัติการใช้งานตามเงื่อนไขที่กรอง
                  </td>
                </tr>
              ) : (
                items.map((item) => {
                  const isOpen = expandedId === item.id;
                  return (
                    <Fragment key={item.id}>
                      <tr
                        className="bo-ledger-row"
                        style={{ cursor: item.details ? "pointer" : "default" }}
                        onClick={() =>
                          item.details &&
                          setExpandedId((prev) => (prev === item.id ? null : item.id))
                        }
                      >
                        <td className="mono-num" style={{ padding: "9px 12px", whiteSpace: "nowrap", color: "#52525B", fontSize: 11.5 }}>
                          {formatDateTime(item.created_at)}
                        </td>
                        <td style={{ padding: "9px 12px", whiteSpace: "nowrap" }}>
                          <span className="mono-num" style={{ fontWeight: 700, color: "#18181B" }}>
                            {item.username}
                          </span>{" "}
                          <span className="mono-num" style={{ fontSize: 10, color: "#71717A" }}>
                            ({item.user_role})
                          </span>
                        </td>
                        <td style={{ padding: "9px 12px", whiteSpace: "nowrap" }}>
                          <span className={`badge ${badgeTone(item.action)}`}>
                            {item.action}
                          </span>
                        </td>
                        <td className="mono-num" style={{ padding: "9px 12px", fontSize: 11.5, color: "#52525B" }}>
                          {item.entity_type}
                        </td>
                        <td style={{ padding: "9px 12px", color: "#18181B", fontWeight: 500 }}>
                          {item.summary}
                        </td>
                        <td style={{ padding: "9px 10px", textAlign: "center" }}>
                          {item.details ? (
                            <button
                              type="button"
                              className="bo-icon-btn"
                              title="ดูรายละเอียดข้อมูล JSON"
                            >
                              {isOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                            </button>
                          ) : (
                            <span style={{ color: "#A1A1AA" }}>-</span>
                          )}
                        </td>
                      </tr>
                      {isOpen && item.details && (
                        <tr style={{ background: "#FAF9F6", borderBottom: "1px solid #D6D3CE" }}>
                          <td colSpan={6} style={{ padding: "10px 16px" }}>
                            <pre
                              className="mono-num"
                              style={{
                                margin: 0,
                                padding: "10px 12px",
                                background: "#18181B",
                                color: "#E4E4E7",
                                fontSize: 11.5,
                                borderRadius: 2,
                                overflowX: "auto",
                              }}
                            >
                              {JSON.stringify(item.details, null, 2)}
                            </pre>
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
      </div>
    </div>
  );
}

