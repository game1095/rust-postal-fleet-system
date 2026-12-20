import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Info,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { api } from "../api";
import type { DataQualityReport, IssueSeverity } from "../types";

const SEVERITY_META: Record<
  IssueSeverity,
  { label: string; bg: string; color: string; border: string; accent: string }
> = {
  CRITICAL: {
    label: "วิกฤต",
    bg: "#FEF2F2",
    color: "#991B1B",
    border: "#FCA5A5",
    accent: "#C8102E",
  },
  WARNING: {
    label: "ควรแก้ไข",
    bg: "#FFFBEB",
    color: "#92400E",
    border: "#FDE68A",
    accent: "#D97706",
  },
  INFO: {
    label: "ข้อสังเกต",
    bg: "#F4F4F5",
    color: "#52525B",
    border: "#D4D4D8",
    accent: "#52525B",
  },
};

export function DataQualityPage() {
  const [report, setReport] = useState<DataQualityReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [severityFilter, setSeverityFilter] = useState<"ALL" | IssueSeverity>("ALL");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [search, setSearch] = useState("");

  const loadReport = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getDataQualityReport();
      setReport(res);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "โหลดรายงานตรวจสอบคุณภาพข้อมูลไม่สำเร็จ"
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadReport();
  }, []);

  const filteredIssues = useMemo(() => {
    if (!report) return [];
    const q = search.trim().toLowerCase();
    return report.issues.filter((item) => {
      if (severityFilter !== "ALL" && item.severity !== severityFilter) {
        return false;
      }
      if (categoryFilter !== "ALL" && item.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.entity_code.toLowerCase().includes(q) ||
        item.entity_name.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category_label.toLowerCase().includes(q)
      );
    });
  }, [report, severityFilter, categoryFilter, search]);

  const s = report?.summary;
  const scoreColor =
    !s
      ? "#18181B"
      : s.health_score >= 85
        ? "#065F46"
        : s.health_score >= 60
          ? "#92400E"
          : "#C8102E";

  const formatCheckedAt = (iso?: string) => {
    if (!iso) return "-";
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

  return (
    <div style={{ padding: "14px 18px", background: "#F7F6F2", minHeight: "100%" }}>
      {/* Header */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-end",
          gap: 14,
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
            DATA QUALITY &amp; ANOMALY DIAGNOSTICS · AUTOMATED GOVERNANCE CHECK
          </div>
          <h1
            style={{
              margin: "3px 0 0",
              fontSize: 20,
              fontWeight: 700,
              color: "#18181B",
              display: "flex",
              alignItems: "center",
              gap: 8,
            }}
          >
            <ShieldCheck size={20} color="#C8102E" />
            <span>ระบบตรวจสุขภาพข้อมูลอัตโนมัติ (Data Quality &amp; Anomaly Check)</span>
          </h1>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {s && (
            <span className="mono-num" style={{ fontSize: 11, color: "#71717A" }}>
              ตรวจล่าสุด: {formatCheckedAt(s.checked_at)}
            </span>
          )}
          <button
            type="button"
            className="bo-btn bo-btn-sm bo-btn-primary"
            onClick={loadReport}
            disabled={loading}
          >
            <RefreshCw size={13} />
            <span>{loading ? "กำลังตรวจสอบ..." : "สแกนตรวจสอบใหม่"}</span>
          </button>
        </div>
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

      {/* 1. Data Health Score KPI Strip */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
          gap: 1,
          background: "#D6D3CE",
          border: "1px solid #D6D3CE",
          borderTop: "3px solid #C8102E",
          marginBottom: 16,
        }}
      >
        <div style={{ background: "#FFFFFF", padding: "13px 16px" }}>
          <div style={{ fontSize: 11.5, color: "#52525B", fontWeight: 600 }}>
            คะแนนสุขภาพข้อมูลรวม
          </div>
          <div className="mono-num" style={{ fontSize: 24, fontWeight: 700, color: scoreColor, marginTop: 4 }}>
            {s ? `${s.health_score}%` : "-"}
          </div>
          <div style={{ fontSize: 11, color: "#71717A", marginTop: 2 }}>
            {s && s.health_score >= 85
              ? "ข้อมูลสมบูรณ์พร้อมใช้วิเคราะห์"
              : s && s.health_score >= 60
                ? "พบรายการควรปรับปรุงบางส่วน"
                : "พบข้อผิดพลาดสำคัญควรแก้ไขด่วน"}
          </div>
        </div>

        <button
          type="button"
          className={`bo-kpi-btn ${severityFilter === "CRITICAL" ? "is-active" : ""}`}
          onClick={() =>
            setSeverityFilter((p) => (p === "CRITICAL" ? "ALL" : "CRITICAL"))
          }
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: 11.5, fontWeight: 700, color: "#C8102E" }}>
              ระดับวิกฤต (CRITICAL)
            </span>
            <ShieldAlert size={14} color="#C8102E" />
          </div>
          <div className="mono-num" style={{ fontSize: 24, fontWeight: 700, color: "#18181B", marginTop: 4 }}>
            {s?.critical_count ?? 0}{" "}
            <span style={{ fontSize: 11.5, fontWeight: 500, color: "#71717A" }}>รายการ</span>
          </div>
          <div style={{ fontSize: 11, color: "#71717A", marginTop: 2 }}>
            ทะเบียนรถซ้ำ / เวลาย้อนหลัง / พิกัดผิด
          </div>
        </button>

        <button
          type="button"
          className={`bo-kpi-btn ${severityFilter === "WARNING" ? "is-active" : ""}`}
          onClick={() =>
            setSeverityFilter((p) => (p === "WARNING" ? "ALL" : "WARNING"))
          }
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: 11.5, fontWeight: 700, color: "#92400E" }}>
              ควรแก้ไข (WARNING)
            </span>
            <AlertTriangle size={14} color="#D97706" />
          </div>
          <div className="mono-num" style={{ fontSize: 24, fontWeight: 700, color: "#18181B", marginTop: 4 }}>
            {s?.warning_count ?? 0}{" "}
            <span style={{ fontSize: 11.5, fontWeight: 500, color: "#71717A" }}>รายการ</span>
          </div>
          <div style={{ fontSize: 11, color: "#71717A", marginTop: 2 }}>
            ขาด PDF / ระยะทาง 0 / ตารางเวลาไม่ครบ
          </div>
        </button>

        <button
          type="button"
          className={`bo-kpi-btn ${severityFilter === "INFO" ? "is-active" : ""}`}
          onClick={() =>
            setSeverityFilter((p) => (p === "INFO" ? "ALL" : "INFO"))
          }
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: 11.5, fontWeight: 700, color: "#52525B" }}>
              ข้อสังเกต (INFO)
            </span>
            <Info size={14} color="#52525B" />
          </div>
          <div className="mono-num" style={{ fontSize: 24, fontWeight: 700, color: "#18181B", marginTop: 4 }}>
            {s?.info_count ?? 0}{" "}
            <span style={{ fontSize: 11.5, fontWeight: 500, color: "#71717A" }}>รายการ</span>
          </div>
          <div style={{ fontSize: 11, color: "#71717A", marginTop: 2 }}>
            จำนวนรถไม่ตรงรายการ / ที่ทำการว่าง
          </div>
        </button>

        <div style={{ background: "#FFFFFF", padding: "13px 16px" }}>
          <div style={{ fontSize: 11.5, color: "#52525B", fontWeight: 600 }}>
            เส้นทางข้อมูลสมบูรณ์ครบถ้วน
          </div>
          <div className="mono-num" style={{ fontSize: 24, fontWeight: 700, color: "#065F46", marginTop: 4 }}>
            {s?.healthy_routes ?? 0}
            <span style={{ fontSize: 13, fontWeight: 500, color: "#71717A" }}>
              {" "}
              / {s?.total_routes ?? 0}
            </span>
          </div>
          <div style={{ fontSize: 11, color: "#71717A", marginTop: 2 }}>
            ที่ทำการในระบบทั้งหมด {s?.total_post_offices ?? 0} แห่ง
          </div>
        </div>
      </div>

      {/* 2. Category Breakdown Chips */}
      {report && report.categories.length > 0 && (
        <div
          style={{
            background: "#FFFFFF",
            border: "1px solid #D6D3CE",
            borderRadius: 2,
            padding: "10px 14px",
            marginBottom: 16,
          }}
        >
          <div
            style={{
              fontSize: 12,
              fontWeight: 700,
              color: "#18181B",
              marginBottom: 8,
            }}
          >
            หมวดความผิดปกติที่ตรวจพบ (คลิกเพื่อกรอง)
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            <button
              type="button"
              className={`bo-seg-btn ${categoryFilter === "ALL" ? "is-active" : ""}`}
              onClick={() => setCategoryFilter("ALL")}
            >
              ทุกหมวด ({report.summary.total_issues})
            </button>
            {report.categories.map((cat) => {
              const meta = SEVERITY_META[cat.severity];
              const active = categoryFilter === cat.category;
              return (
                <button
                  key={cat.category}
                  type="button"
                  onClick={() =>
                    setCategoryFilter((prev) =>
                      prev === cat.category ? "ALL" : cat.category
                    )
                  }
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "4px 9px",
                    borderRadius: 2,
                    border: `1px solid ${active ? meta.accent : "#D6D3CE"}`,
                    borderLeft: `3px solid ${meta.accent}`,
                    background: active ? meta.bg : "#FFFFFF",
                    color: "#18181B",
                    fontSize: 12,
                    fontWeight: active ? 700 : 500,
                    cursor: "pointer",
                  }}
                >
                  <span>{cat.label}</span>
                  <span
                    className="mono-num"
                    style={{
                      fontWeight: 700,
                      color: meta.color,
                      fontSize: 11.5,
                    }}
                  >
                    {cat.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 3. Issue Ledger Table */}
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
            gap: 10,
            flexWrap: "wrap",
          }}
        >
          <span style={{ fontSize: 13, fontWeight: 700, color: "#18181B" }}>
            รายการตรวจพบทั้งหมด ({filteredIssues.length} รายการ)
          </span>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <div style={{ position: "relative", minWidth: 230 }}>
              <Search
                size={13}
                color="#71717A"
                style={{ position: "absolute", left: 9, top: 9 }}
              />
              <input
                className="bo-input"
                style={{ height: 31, paddingLeft: 28, fontSize: 12 }}
                placeholder="ค้นหารหัส, ชื่อเส้นทาง, รายละเอียด..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            {(severityFilter !== "ALL" || categoryFilter !== "ALL" || search) && (
              <button
                type="button"
                className="bo-btn bo-btn-sm"
                onClick={() => {
                  setSeverityFilter("ALL");
                  setCategoryFilter("ALL");
                  setSearch("");
                }}
              >
                <RotateCcw size={12} />
                <span>ล้างตัวกรอง</span>
              </button>
            )}
          </div>
        </div>

        <div className="bo-scroll" style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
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
                <th style={{ padding: "8px 12px", width: 92 }}>ระดับ</th>
                <th style={{ padding: "8px 12px", width: 170 }}>หมวดหมู่</th>
                <th style={{ padding: "8px 12px", minWidth: 190 }}>รหัส / เป้าหมาย</th>
                <th style={{ padding: "8px 12px", minWidth: 280 }}>รายละเอียดความผิดปกติ</th>
                <th style={{ padding: "8px 12px", textAlign: "center", width: 100 }}>ดำเนินการ</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <tr key={idx} style={{ borderBottom: "1px solid #E7E5E0" }}>
                    <td colSpan={5} style={{ padding: 12 }}>
                      <div className="bo-skeleton" style={{ height: 18 }} />
                    </td>
                  </tr>
                ))
              ) : filteredIssues.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ padding: 36, textAlign: "center", color: "#065F46" }}>
                    <div
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 8,
                        fontWeight: 700,
                        fontSize: 14,
                      }}
                    >
                      <CheckCircle2 size={18} color="#065F46" />
                      <span>
                        {report && report.issues.length === 0
                          ? "ยอดเยี่ยม! ไม่พบความผิดปกติของข้อมูลในระบบเลย"
                          : "ไม่พบรายการที่ตรงกับตัวกรองที่เลือก"}
                      </span>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredIssues.map((item) => {
                  const meta = SEVERITY_META[item.severity];
                  return (
                    <tr key={item.id} className="bo-ledger-row" style={{ cursor: "default" }}>
                      <td style={{ padding: "9px 12px", whiteSpace: "nowrap" }}>
                        <span
                          className="badge"
                          style={{
                            background: meta.bg,
                            color: meta.color,
                            borderColor: meta.border,
                          }}
                        >
                          {meta.label}
                        </span>
                      </td>
                      <td style={{ padding: "9px 12px", fontWeight: 600, color: "#18181B", whiteSpace: "nowrap" }}>
                        {item.category_label}
                      </td>
                      <td style={{ padding: "9px 12px" }}>
                        <div className="mono-num" style={{ fontWeight: 700, color: "#C8102E" }}>
                          {item.entity_code}
                        </div>
                        <div style={{ fontSize: 11.5, color: "#52525B" }}>
                          {item.entity_name}
                        </div>
                      </td>
                      <td style={{ padding: "9px 12px" }}>
                        <div style={{ fontWeight: 700, color: "#18181B" }}>
                          {item.title}
                        </div>
                        <div style={{ fontSize: 11.5, color: "#71717A", marginTop: 2 }}>
                          {item.description}
                        </div>
                      </td>
                      <td style={{ padding: "9px 12px", textAlign: "center", whiteSpace: "nowrap" }}>
                        <Link
                          to={item.fix_path}
                          className="bo-btn bo-btn-sm"
                          style={{ fontSize: 11.5 }}
                        >
                          <span>ไปแก้ไข</span>
                          <ExternalLink size={12} />
                        </Link>
                      </td>
                    </tr>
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

