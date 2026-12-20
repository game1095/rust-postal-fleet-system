import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  BarChart3,
  Building2,
  ClipboardList,
  Clock,
  ExternalLink,
  FileClock,
  KeyRound,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Route,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { api } from "../api";
import type { AuthUser } from "../types";
import { swal } from "../utils/swal";

interface Props {
  user: AuthUser;
  onLogout: () => void;
  children: ReactNode;
}

const IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes
const IDLE_WARNING_SECS = 120; // warn 2 minutes before auto-logout

export function BackofficeLayout({ user, onLogout, children }: Props) {
  const location = useLocation();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(false);
  const [pwModalOpen, setPwModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);
  const [idleRemainingSecs, setIdleRemainingSecs] = useState<number | null>(null);
  const lastActivityRef = useRef<number>(Date.now());
  const idleSigningOutRef = useRef(false);
  const mainRef = useRef<HTMLElement | null>(null);
  const watermarkRef = useRef<HTMLDivElement | null>(null);

  // Enterprise Idle Session Timeout (30 min inactivity -> 2 min countdown -> auto-logout)
  useEffect(() => {
    lastActivityRef.current = Date.now();
    idleSigningOutRef.current = false;

    const bumpActivity = () => {
      // Do not silently dismiss the explicit 2-minute countdown warning on accidental mouse bump
      if (Date.now() - lastActivityRef.current >= IDLE_TIMEOUT_MS - IDLE_WARNING_SECS * 1000) {
        return;
      }
      lastActivityRef.current = Date.now();
    };

    const events: (keyof WindowEventMap)[] = [
      "mousedown",
      "keydown",
      "scroll",
      "touchstart",
      "pointerdown",
    ];
    for (const ev of events) {
      window.addEventListener(ev, bumpActivity, { passive: true, capture: true });
    }

    const timer = window.setInterval(() => {
      if (idleSigningOutRef.current) return;
      const elapsed = Date.now() - lastActivityRef.current;
      const remMs = IDLE_TIMEOUT_MS - elapsed;
      if (remMs <= 0) {
        idleSigningOutRef.current = true;
        setIdleRemainingSecs(null);
        void (async () => {
          try {
            await api.logout();
          } catch {
            // ignore network error on expired session
          } finally {
            onLogout();
            navigate("/backoffice/login?reason=idle", {
              replace: true,
              state: { from: location.pathname + location.search },
            });
            void swal.info(
              "ออกจากระบบอัตโนมัติ",
              "ไม่มีการใช้งานระบบต่อเนื่องเกิน 30 นาที ระบบจึงตัดการเชื่อมต่อเพื่อความปลอดภัย กรุณาเข้าสู่ระบบใหม่อีกครั้ง"
            );
          }
        })();
      } else if (remMs <= IDLE_WARNING_SECS * 1000) {
        setIdleRemainingSecs(Math.ceil(remMs / 1000));
      } else {
        setIdleRemainingSecs(null);
      }
    }, 1000);

    return () => {
      window.clearInterval(timer);
      for (const ev of events) {
        window.removeEventListener(ev, bumpActivity, true);
      }
    };
  }, [navigate, onLogout]);

  const watermarkBg = useMemo(
    () =>
      `url("data:image/svg+xml,${encodeURIComponent(
        `<svg xmlns='http://www.w3.org/2000/svg' width='320' height='180'><text x='18' y='96' transform='rotate(-22 160 90)' fill='#18181B' fill-opacity='0.032' font-family='monospace' font-size='12' font-weight='700'>THP FLEET · ${user.username} (${user.role})</text></svg>`
      )}")`,
    [user.username, user.role]
  );

  // Tamper-resistant forensic watermark observer: restores watermark if deleted or hidden via DevTools
  useEffect(() => {
    const mainEl = mainRef.current;
    if (!mainEl) return;

    const enforceWatermark = () => {
      let wm = watermarkRef.current;
      if (!wm || !mainEl.contains(wm)) {
        const recreated = document.createElement("div");
        recreated.setAttribute("aria-hidden", "true");
        recreated.className = "bo-watermark-layer mono-num";
        mainEl.appendChild(recreated);
        watermarkRef.current = recreated;
        wm = recreated;
      }
      wm.className = "bo-watermark-layer mono-num";
      wm.style.setProperty("display", "block", "important");
      wm.style.setProperty("visibility", "visible", "important");
      wm.style.setProperty("opacity", "1", "important");
      wm.style.setProperty("background-image", watermarkBg, "important");
    };

    enforceWatermark();
    const observer = new MutationObserver(() => {
      const wm = watermarkRef.current;
      if (
        !wm ||
        !mainEl.contains(wm) ||
        wm.style.display === "none" ||
        wm.style.visibility === "hidden" ||
        wm.style.opacity === "0" ||
        wm.style.backgroundImage === "none" ||
        !wm.classList.contains("bo-watermark-layer")
      ) {
        enforceWatermark();
      }
    });

    observer.observe(mainEl, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["style", "class", "hidden"],
    });
    return () => observer.disconnect();
  }, [watermarkBg]);

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPwError(null);
    setPwSuccess(null);
    if (newPassword !== confirmPassword) {
      setPwError("รหัสผ่านใหม่และยืนยันรหัสผ่านไม่ตรงกัน");
      return;
    }
    setPwSaving(true);
    try {
      await api.changeOwnPassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPwModalOpen(false);
      setPwSuccess(null);
      swal.toast({
        icon: "success",
        title: "เปลี่ยนรหัสผ่านเรียบร้อยแล้ว",
        text: `อัปเดตรหัสผ่านของบัญชี ${user.username} สำเร็จ`,
      });
    } catch (err) {
      setPwError(err instanceof Error ? err.message : "เปลี่ยนรหัสผ่านไม่สำเร็จ");
    } finally {
      setPwSaving(false);
    }
  };

  const handleLogout = async () => {
    const res = await swal.confirm({
      icon: "question",
      eyebrow: "SESSION SIGN OUT",
      title: "ยืนยันออกจากระบบ?",
      text: "เซสชันปัจจุบันจะถูกยกเลิกและต้องเข้าสู่ระบบใหม่เพื่อใช้งาน Backoffice",
      detail: `บัญชีผู้ใช้: ${user.username} (${user.role})`,
      confirmButtonText: "ออกจากระบบ",
      cancelButtonText: "อยู่ต่อ",
      danger: true,
    });
    if (!res.isConfirmed) return;
    try {
      await api.logout();
    } finally {
      onLogout();
      swal.toast({
        icon: "info",
        title: "ออกจากระบบเรียบร้อยแล้ว",
      });
      navigate("/backoffice/login", { replace: true });
    }
  };

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `bo-nav-link${isActive ? " is-active" : ""}`;

  const roleBadgeStyle =
    user.role === "ADMIN"
      ? {
          background: "rgba(200, 16, 46, 0.2)",
          color: "#FCA5A5",
          border: "1px solid rgba(200, 16, 46, 0.55)",
        }
      : user.role === "OPERATOR"
      ? {
          background: "rgba(245, 183, 0, 0.14)",
          color: "#FDE68A",
          border: "1px solid rgba(245, 183, 0, 0.45)",
        }
      : {
          background: "#27272A",
          color: "#A1A1AA",
          border: "1px solid #3F3F46",
        };

  return (
    <div
      style={{
        display: "flex",
        height: "100vh",
        width: "100%",
        overflow: "hidden",
        background: "#F7F6F2",
      }}
    >
      {/* Collapsible Swiss Institutional Sidebar (240px <-> 64px) */}
      <aside className={`bo-sidebar ${collapsed ? "is-collapsed" : ""}`}>
        <div
          className="bo-scroll"
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: "auto",
            overflowX: "hidden",
          }}
        >
          {/* Top Brand Bar with 3px Thailand Post Crimson Rule */}
          <div
            style={{
              borderTop: "3px solid #C8102E",
              padding: collapsed ? "14px 0" : "15px 14px 14px 16px",
              borderBottom: "1px solid #27272A",
              display: "flex",
              alignItems: "center",
              justifyContent: collapsed ? "center" : "space-between",
              gap: 8,
            }}
          >
            {!collapsed && (
              <div style={{ minWidth: 0 }}>
                <div
                  className="mono-num"
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    color: "#C8102E",
                    letterSpacing: "0.09em",
                  }}
                >
                  THAILAND POST FLEET
                </div>
                <div
                  style={{
                    fontSize: 14.5,
                    fontWeight: 700,
                    marginTop: 2,
                    color: "#FFFFFF",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  ศูนย์ควบคุมสัญญาขนส่ง
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setCollapsed((v) => !v)}
              title={collapsed ? "ขยายแถบเมนูด้านข้าง" : "ย่อแถบเมนูเพื่อเพิ่มพื้นที่ตาราง"}
              aria-label={collapsed ? "ขยายแถบเมนูด้านข้าง" : "ย่อแถบเมนูด้านข้าง"}
              style={{
                width: 28,
                height: 28,
                flexShrink: 0,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                background: "#27272A",
                color: "#D4D4D8",
                border: "1px solid #3F3F46",
                borderRadius: 2,
                cursor: "pointer",
              }}
            >
              {collapsed ? (
                <PanelLeftOpen size={15} />
              ) : (
                <PanelLeftClose size={15} />
              )}
            </button>
          </div>

          <nav
            aria-label="เมนูหลักระบบ Backoffice"
            style={{
              padding: "8px 0",
              display: "flex",
              flexDirection: "column",
              gap: 2,
            }}
          >
            {!collapsed && <div className="bo-nav-section">OPERATIONS</div>}

            <NavLink
              to="/backoffice/routes"
              className={navLinkClass}
              title="เส้นทางและสัญญา"
            >
              <Route size={16} style={{ flexShrink: 0 }} />
              {!collapsed && <span>เส้นทางและสัญญา</span>}
            </NavLink>

            <NavLink
              to="/backoffice/contracts-summary"
              className={navLinkClass}
              title="สรุปสัญญาแต่ละเส้นทาง"
            >
              <ClipboardList size={16} style={{ flexShrink: 0 }} />
              {!collapsed && <span>สรุปสัญญาแต่ละเส้นทาง</span>}
            </NavLink>

            <NavLink
              to="/backoffice/analytics"
              className={navLinkClass}
              title="วิเคราะห์ต้นทุน & ต่อสัญญา"
            >
              <BarChart3 size={16} style={{ flexShrink: 0 }} />
              {!collapsed && <span>วิเคราะห์ต้นทุน &amp; ต่อสัญญา</span>}
            </NavLink>

            {!collapsed && (
              <div className="bo-nav-section" style={{ marginTop: 8 }}>
                DIRECTORY &amp; GOVERNANCE
              </div>
            )}

            <NavLink
              to="/backoffice/post-offices"
              className={navLinkClass}
              title="ที่ทำการไปรษณีย์"
            >
              <Building2 size={16} style={{ flexShrink: 0 }} />
              {!collapsed && <span>ที่ทำการไปรษณีย์</span>}
            </NavLink>

            <NavLink
              to="/backoffice/data-quality"
              className={navLinkClass}
              title="ตรวจสุขภาพข้อมูล (Data Quality)"
            >
              <ShieldCheck size={16} style={{ flexShrink: 0 }} />
              {!collapsed && <span>ตรวจสุขภาพข้อมูล</span>}
            </NavLink>

            <NavLink
              to="/backoffice/audit-logs"
              className={navLinkClass}
              title="ประวัติการใช้งาน (Audit Log)"
            >
              <FileClock size={16} style={{ flexShrink: 0 }} />
              {!collapsed && <span>ประวัติการใช้งาน</span>}
            </NavLink>

            {user.role === "ADMIN" && (
              <NavLink
                to="/backoffice/users"
                className={navLinkClass}
                title="จัดการผู้ใช้งาน"
              >
                <Users size={16} style={{ flexShrink: 0 }} />
                {!collapsed && <span>จัดการผู้ใช้งาน</span>}
              </NavLink>
            )}

            <div
              style={{
                marginTop: 10,
                borderTop: "1px solid #27272A",
                paddingTop: 6,
              }}
            >
              {!collapsed && <div className="bo-nav-section">PUBLIC MAP</div>}
              <a
                href="/"
                target="_blank"
                rel="noopener noreferrer"
                className="bo-nav-link"
                title="เปิดแผนที่ 3D (Landing) ในแท็บใหม่"
              >
                <ExternalLink size={16} style={{ flexShrink: 0 }} />
                {!collapsed && <span>เปิดแผนที่ 3D (Landing)</span>}
              </a>
            </div>
          </nav>
        </div>

        {/* User Footer */}
        <div
          style={{
            padding: collapsed ? "12px 8px" : "12px 14px",
            borderTop: "1px solid #27272A",
            background: "#141417",
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          {!collapsed && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontSize: 13,
                    fontWeight: 600,
                    color: "#FFFFFF",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {user.username}
                </div>
                {user.role === "VIEWER" && (
                  <div style={{ fontSize: 10.5, color: "#71717A", marginTop: 1 }}>
                    อ่านอย่างเดียว
                  </div>
                )}
              </div>
              <span
                className="mono-num"
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  padding: "2px 6px",
                  borderRadius: 2,
                  letterSpacing: "0.04em",
                  flexShrink: 0,
                  ...roleBadgeStyle,
                }}
              >
                {user.role}
              </span>
            </div>
          )}

          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <button
              type="button"
              onClick={() => {
                setPwError(null);
                setPwSuccess(null);
                setPwModalOpen(true);
              }}
              title="เปลี่ยนรหัสผ่าน"
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
                width: "100%",
                height: 30,
                background: "#1E1E22",
                color: "#D4D4D8",
                border: "1px solid #3F3F46",
                borderRadius: 2,
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              <KeyRound size={13} />
              {!collapsed && <span>เปลี่ยนรหัสผ่าน</span>}
            </button>

            <button
              type="button"
              onClick={handleLogout}
              title="ออกจากระบบ"
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
                width: "100%",
                height: 32,
                background: "#27272A",
                color: "#E4E4E7",
                border: "1px solid #3F3F46",
                borderRadius: 2,
                fontSize: 12.5,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              <LogOut size={14} />
              {!collapsed && <span>ออกจากระบบ</span>}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area with subtle forensic anti-screen-scrape watermark */}
      <main
        ref={mainRef}
        className="bo-scroll bo-protected-surface"
        style={{
          flex: 1,
          minWidth: 0,
          height: "100%",
          overflowY: "auto",
          overflowX: "hidden",
          position: "relative",
        }}
      >
        {children}
        <div
          ref={watermarkRef}
          aria-hidden="true"
          className="bo-watermark-layer mono-num"
          style={{
            backgroundImage: watermarkBg,
          }}
        />
      </main>

      {/* Idle Session Timeout Warning Modal */}
      {idleRemainingSecs !== null && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 10040,
            background: "rgba(24, 24, 27, 0.56)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
        >
          <div
            style={{
              width: 420,
              maxWidth: "100%",
              background: "#FFFFFF",
              border: "1px solid #D6D3CE",
              borderTop: "3px solid #D97706",
              borderRadius: 2,
              overflow: "hidden",
            }}
          >
            <div
              style={{
                padding: "10px 16px",
                background: "#FAF9F6",
                borderBottom: "1px solid #D6D3CE",
                display: "flex",
                alignItems: "center",
                gap: 8,
              }}
            >
              <Clock size={14} color="#92400E" />
              <span
                className="mono-num"
                style={{ fontSize: 10.5, fontWeight: 700, color: "#92400E", letterSpacing: "0.06em" }}
              >
                IDLE SESSION TIMEOUT WARNING
              </span>
            </div>
            <div style={{ padding: "16px 20px" }}>
              <h3 style={{ margin: "0 0 6px", fontSize: 15.5, color: "#18181B" }}>
                ระบบกำลังจะออกจากระบบอัตโนมัติ
              </h3>
              <p style={{ margin: 0, fontSize: 13, color: "#52525B", lineHeight: 1.55 }}>
                ไม่พบการใช้งานต่อเนื่องใกล้ครบ 30 นาที เพื่อความปลอดภัยของข้อมูลสัญญา ระบบจะออกจากระบบอัตโนมัติภายใน{" "}
                <strong className="mono-num" style={{ color: "#C8102E" }}>
                  {Math.floor(idleRemainingSecs / 60)}:
                  {String(idleRemainingSecs % 60).padStart(2, "0")} นาที
                </strong>
              </p>
            </div>
            <div
              style={{
                padding: "10px 16px",
                background: "#FAF9F6",
                borderTop: "1px solid #D6D3CE",
                display: "flex",
                justifyContent: "flex-end",
                gap: 8,
              }}
            >
              <button
                type="button"
                className="bo-btn bo-btn-sm"
                onClick={handleLogout}
              >
                ออกจากระบบเลย
              </button>
              <button
                type="button"
                className="bo-btn bo-btn-sm bo-btn-primary"
                onClick={() => {
                  lastActivityRef.current = Date.now();
                  setIdleRemainingSecs(null);
                }}
              >
                ใช้งานต่อ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Change Own Password Modal */}
      {pwModalOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 70,
            background: "rgba(24, 24, 27, 0.55)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
          onClick={() => !pwSaving && setPwModalOpen(false)}
        >
          <form
            onSubmit={handleChangePassword}
            style={{
              width: "min(420px, 100%)",
              background: "#FFFFFF",
              border: "1px solid #D6D3CE",
              borderTop: "3px solid #C8102E",
              borderRadius: 2,
              padding: 20,
              display: "flex",
              flexDirection: "column",
              gap: 12,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>
                เปลี่ยนรหัสผ่าน ({user.username})
              </h3>
              <button
                type="button"
                className="bo-icon-btn"
                onClick={() => setPwModalOpen(false)}
              >
                <X size={14} />
              </button>
            </div>

            {pwError && (
              <div
                style={{
                  padding: "8px 10px",
                  background: "#FEF2F2",
                  border: "1px solid #FCA5A5",
                  color: "#991B1B",
                  fontSize: 12.5,
                  borderRadius: 2,
                }}
              >
                {pwError}
              </div>
            )}
            {pwSuccess && (
              <div
                style={{
                  padding: "8px 10px",
                  background: "#ECFDF5",
                  border: "1px solid #A7F3D0",
                  color: "#065F46",
                  fontSize: 12.5,
                  borderRadius: 2,
                }}
              >
                {pwSuccess}
              </div>
            )}

            <div>
              <label style={{ display: "block", fontSize: 12, color: "#52525B", marginBottom: 4 }}>
                รหัสผ่านปัจจุบัน *
              </label>
              <input
                type="password"
                className="bo-input"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
            </div>

            <div>
              <label style={{ display: "block", fontSize: 12, color: "#52525B", marginBottom: 4 }}>
                รหัสผ่านใหม่ (อย่างน้อย 8 ตัวอักษร) *
              </label>
              <input
                type="password"
                className="bo-input"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                minLength={8}
                maxLength={128}
                required
              />
            </div>

            <div>
              <label style={{ display: "block", fontSize: 12, color: "#52525B", marginBottom: 4 }}>
                ยืนยันรหัสผ่านใหม่ *
              </label>
              <input
                type="password"
                className="bo-input"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                minLength={8}
                maxLength={128}
                required
              />
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
              <button
                type="button"
                className="bo-btn"
                disabled={pwSaving}
                onClick={() => setPwModalOpen(false)}
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                className="bo-btn bo-btn-primary"
                disabled={pwSaving}
              >
                {pwSaving ? "กำลังบันทึก..." : "บันทึกรหัสผ่านใหม่"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
