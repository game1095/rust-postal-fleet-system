import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, AlertCircle, Clock, Eye, EyeOff, Lock } from "lucide-react";
import { api, ApiError } from "../api";
import type { AuthUser } from "../types";

interface Props {
  onLoginSuccess: (user: AuthUser) => void;
}

interface SchematicNode {
  id: string;
  x: number;
  y: number;
  label: string;
  sublabel?: string;
  kind: "hub" | "province" | "external";
  labelX: number;
  labelY: number;
  anchor: "start" | "middle" | "end";
}

const SCHEMATIC_NODES: SchematicNode[] = [
  // External inter-regional sorting centers
  {
    id: "lpn",
    x: 275,
    y: 74,
    label: "ศป.ลำพูน",
    sublabel: "51000",
    kind: "external",
    labelX: 289,
    labelY: 71,
    anchor: "start",
  },
  {
    id: "dnc",
    x: 495,
    y: 74,
    label: "ศป.เด่นชัย",
    sublabel: "54110",
    kind: "external",
    labelX: 509,
    labelY: 71,
    anchor: "start",
  },
  {
    id: "udh",
    x: 762,
    y: 122,
    label: "ศป.อุดรธานี",
    sublabel: "41000",
    kind: "external",
    labelX: 748,
    labelY: 119,
    anchor: "end",
  },
  {
    id: "kkc",
    x: 762,
    y: 236,
    label: "ศป.ขอนแก่น",
    sublabel: "40000",
    kind: "external",
    labelX: 748,
    labelY: 254,
    anchor: "end",
  },

  // Primary regional sorting hubs
  {
    id: "plk",
    x: 495,
    y: 236,
    label: "ศป.พิษณุโลก",
    sublabel: "65000 · PRIMARY HUB",
    kind: "hub",
    labelX: 509,
    labelY: 206,
    anchor: "start",
  },
  {
    id: "nsw",
    x: 440,
    y: 432,
    label: "ศป.นครสวรรค์",
    sublabel: "60000 · PRIMARY HUB",
    kind: "hub",
    labelX: 458,
    labelY: 429,
    anchor: "start",
  },

  // 8-Province Network Stations
  {
    id: "msd",
    x: 118,
    y: 236,
    label: "แม่สอด",
    sublabel: "63110",
    kind: "province",
    labelX: 118,
    labelY: 262,
    anchor: "middle",
  },
  {
    id: "tak",
    x: 275,
    y: 236,
    label: "ตาก",
    sublabel: "63000",
    kind: "province",
    labelX: 262,
    labelY: 262,
    anchor: "end",
  },
  {
    id: "sti",
    x: 382,
    y: 192,
    label: "สุโขทัย",
    sublabel: "64000",
    kind: "province",
    labelX: 382,
    labelY: 160,
    anchor: "middle",
  },
  {
    id: "kpt",
    x: 305,
    y: 348,
    label: "กำแพงเพชร",
    sublabel: "62000",
    kind: "province",
    labelX: 291,
    labelY: 345,
    anchor: "end",
  },
  {
    id: "pct",
    x: 495,
    y: 340,
    label: "พิจิตร",
    sublabel: "66000",
    kind: "province",
    labelX: 509,
    labelY: 337,
    anchor: "start",
  },
  {
    id: "lms",
    x: 628,
    y: 236,
    label: "หล่มสัก",
    sublabel: "67110",
    kind: "province",
    labelX: 628,
    labelY: 202,
    anchor: "middle",
  },
  {
    id: "pnb",
    x: 628,
    y: 336,
    label: "เพชรบูรณ์",
    sublabel: "67000",
    kind: "province",
    labelX: 642,
    labelY: 333,
    anchor: "start",
  },
  {
    id: "uti",
    x: 325,
    y: 472,
    label: "อุทัยธานี",
    sublabel: "61000",
    kind: "province",
    labelX: 310,
    labelY: 469,
    anchor: "end",
  },
];

const LOCKOUT_STORAGE_KEY = "thp_login_lock_until";

function getSafeRedirectTarget(
  stateFrom: unknown,
  searchNext: string | null
): string {
  const candidates = [stateFrom, searchNext];
  for (const c of candidates) {
    if (
      typeof c === "string" &&
      c.startsWith("/backoffice/") &&
      !c.startsWith("//") &&
      !c.startsWith("/backoffice/login")
    ) {
      return c;
    }
  }
  return "/backoffice/routes";
}

function getReasonNotice(reason: string | null): string | null {
  switch (reason) {
    case "idle":
      return "ออกจากระบบอัตโนมัติเนื่องจากไม่มีการใช้งานเกิน 30 นาที กรุณาเข้าสู่ระบบใหม่";
    case "expired":
      return "เซสชันการใช้งานหมดอายุแล้ว กรุณาเข้าสู่ระบบอีกครั้ง";
    case "revoked":
      return "เซสชันนี้ถูกยกเลิกโดยผู้ดูแลระบบ กรุณาเข้าสู่ระบบใหม่";
    default:
      return null;
  }
}

function readStoredLockRemaining(): number {
  try {
    const raw = sessionStorage.getItem(LOCKOUT_STORAGE_KEY);
    if (!raw) return 0;
    const until = Number(raw);
    if (!Number.isFinite(until)) return 0;
    const rem = Math.ceil((until - Date.now()) / 1000);
    if (rem <= 0) {
      sessionStorage.removeItem(LOCKOUT_STORAGE_KEY);
      return 0;
    }
    return rem;
  } catch {
    return 0;
  }
}

function formatCountdown(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function LoginPage({ onLoginSuccess }: Props) {
  const navigate = useNavigate();
  const location = useLocation();
  const passwordInputRef = useRef<HTMLInputElement | null>(null);

  const searchParams = new URLSearchParams(location.search);
  const reasonNotice = getReasonNotice(searchParams.get("reason"));
  const redirectTarget = getSafeRedirectTarget(
    (location.state as { from?: unknown } | null)?.from,
    searchParams.get("next")
  );

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [lockoutSecs, setLockoutSecs] = useState<number>(() =>
    readStoredLockRemaining()
  );
  const [serverHealth, setServerHealth] = useState<"checking" | "ok" | "down">(
    "checking"
  );

  useEffect(() => {
    let cancelled = false;
    api
      .healthCheck()
      .then(() => {
        if (!cancelled) setServerHealth("ok");
      })
      .catch(() => {
        if (!cancelled) setServerHealth("down");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (lockoutSecs <= 0) return;
    const timer = window.setInterval(() => {
      const rem = readStoredLockRemaining();
      setLockoutSecs(rem);
      if (rem <= 0) {
        window.clearInterval(timer);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockoutSecs > 0]);

  const handlePasswordKeyEvent = (e: KeyboardEvent<HTMLInputElement>) => {
    setCapsLockOn(e.getModifierState("CapsLock"));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (lockoutSecs > 0) return;
    setError(null);
    setSubmitting(true);
    try {
      const user = await api.login(username.trim(), password, rememberMe);
      try {
        sessionStorage.removeItem(LOCKOUT_STORAGE_KEY);
      } catch {
        // ignore storage restrictions
      }
      onLoginSuccess(user);
      navigate(redirectTarget, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        const secs = Math.max(1, err.retryAfterSecs ?? 300);
        try {
          sessionStorage.setItem(
            LOCKOUT_STORAGE_KEY,
            String(Date.now() + secs * 1000)
          );
        } catch {
          // ignore storage restrictions
        }
        setLockoutSecs(secs);
        setError(err.message);
      } else {
        setError(
          err instanceof Error ? err.message : "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง"
        );
        window.requestAnimationFrame(() => {
          passwordInputRef.current?.focus();
          passwordInputRef.current?.select();
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const isLocked = lockoutSecs > 0;
  const errorId = error ? "login-error-alert" : undefined;

  return (
    <div className="bo-login-split">
      {/* Left 40%: Clean Swiss-Grid Login Form */}
      <div className="bo-login-form-col">
        {/* Top Wordmark Row */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            paddingBottom: 18,
            borderBottom: "1px solid #E4E4E7",
            gap: 12,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span
              aria-hidden="true"
              style={{
                width: 8,
                height: 22,
                background: "#C8102E",
                display: "inline-block",
                flexShrink: 0,
              }}
            />
            <div style={{ lineHeight: 1.15 }}>
              <div
                className="mono-num"
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  letterSpacing: "0.08em",
                  color: "#18181B",
                }}
              >
                THAILAND POST
              </div>
              <div style={{ fontSize: 11.5, color: "#71717A", fontWeight: 500 }}>
                Fleet &amp; Contract Ledger
              </div>
            </div>
          </div>

          <Link
            to="/"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              fontSize: 12.5,
              fontWeight: 500,
              color: "#52525B",
              textDecoration: "none",
            }}
          >
            <ArrowLeft size={14} />
            <span>แผนที่เส้นทาง</span>
          </Link>
        </div>

        {/* Centered Form Block */}
        <div style={{ width: "100%", maxWidth: 360, margin: "0 auto", padding: "16px 0" }}>
          <div style={{ marginBottom: 28 }}>
            <h1
              style={{
                margin: 0,
                fontSize: 24,
                fontWeight: 700,
                color: "#18181B",
                letterSpacing: "-0.01em",
              }}
            >
              เข้าสู่ระบบเจ้าหน้าที่
            </h1>
            <p
              style={{
                margin: "6px 0 0",
                fontSize: 13.5,
                color: "#52525B",
                lineHeight: 1.55,
              }}
            >
              ลงชื่อเข้าใช้เพื่อจัดการเส้นทางขนส่ง สัญญาว่าจ้าง และตารางเวลาเดินรถ
            </p>
          </div>

          <form
            onSubmit={handleSubmit}
            style={{ display: "flex", flexDirection: "column", gap: 16 }}
          >
            {reasonNotice && !error && (
              <div
                role="status"
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 8,
                  padding: "9px 12px",
                  border: "1px solid #FDE68A",
                  borderLeft: "3px solid #D97706",
                  background: "#FFFBEB",
                  color: "#92400E",
                  fontSize: 12.5,
                  lineHeight: 1.45,
                  borderRadius: 2,
                }}
              >
                <Clock size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>{reasonNotice}</span>
              </div>
            )}

            <div>
              <label
                htmlFor="login-username"
                style={{
                  display: "block",
                  fontSize: 12.5,
                  fontWeight: 600,
                  color: "#18181B",
                  marginBottom: 6,
                }}
              >
                ชื่อผู้ใช้งาน
              </label>
              <input
                id="login-username"
                className="bo-input"
                type="text"
                placeholder="กรอกชื่อผู้ใช้งาน"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                autoFocus
                required
                disabled={isLocked}
                aria-invalid={Boolean(error)}
                aria-describedby={errorId}
                style={{ height: 40, borderRadius: 2 }}
              />
            </div>

            <div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: 6,
                }}
              >
                <label
                  htmlFor="login-password"
                  style={{
                    fontSize: 12.5,
                    fontWeight: 600,
                    color: "#18181B",
                  }}
                >
                  รหัสผ่าน
                </label>
                {capsLockOn && (
                  <span
                    className="mono-num"
                    style={{ fontSize: 11, fontWeight: 600, color: "#B45309" }}
                  >
                    CAPS LOCK เปิดอยู่
                  </span>
                )}
              </div>
              <div style={{ position: "relative" }}>
                <input
                  ref={passwordInputRef}
                  id="login-password"
                  className="bo-input"
                  type={showPassword ? "text" : "password"}
                  placeholder="กรอกรหัสผ่าน"
                  style={{ height: 40, borderRadius: 2, paddingRight: 40 }}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={handlePasswordKeyEvent}
                  onKeyUp={handlePasswordKeyEvent}
                  onBlur={() => setCapsLockOn(false)}
                  autoComplete="current-password"
                  required
                  disabled={isLocked}
                  aria-invalid={Boolean(error)}
                  aria-describedby={errorId}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน"}
                  title={showPassword ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน"}
                  style={{
                    position: "absolute",
                    right: 6,
                    top: 6,
                    width: 28,
                    height: 28,
                    border: "none",
                    background: "transparent",
                    color: "#71717A",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer",
                    borderRadius: 2,
                  }}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                fontSize: 12.5,
              }}
            >
              <label
                htmlFor="login-remember"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 7,
                  color: "#52525B",
                  cursor: "pointer",
                  userSelect: "none",
                }}
              >
                <input
                  id="login-remember"
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  disabled={isLocked}
                  style={{
                    width: 14,
                    height: 14,
                    accentColor: "#C8102E",
                    cursor: "pointer",
                  }}
                />
                <span>จดจำการเข้าสู่ระบบ (7 วัน)</span>
              </label>
            </div>

            {error && (
              <div
                id="login-error-alert"
                role="alert"
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 8,
                  padding: "10px 12px",
                  border: "1px solid #FCA5A5",
                  borderLeft: "3px solid #C8102E",
                  background: "#FEF2F2",
                  color: "#991B1B",
                  fontSize: 13,
                  lineHeight: 1.45,
                  borderRadius: 2,
                }}
              >
                <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <div>{error}</div>
                  {isLocked && (
                    <div
                      className="mono-num"
                      style={{ marginTop: 4, fontSize: 12, fontWeight: 700 }}
                    >
                      กรุณารอ {formatCountdown(lockoutSecs)} นาที
                    </div>
                  )}
                </div>
              </div>
            )}

            <button
              type="submit"
              className="bo-btn bo-btn-primary"
              disabled={submitting || isLocked}
              style={{
                height: 42,
                marginTop: 2,
                borderRadius: 2,
                fontSize: 14,
                fontWeight: 600,
                letterSpacing: "0.01em",
              }}
            >
              <span>
                {isLocked
                  ? `ลองใหม่ได้ใน ${formatCountdown(lockoutSecs)}`
                  : submitting
                  ? "กำลังตรวจสอบสิทธิ์..."
                  : "เข้าสู่ระบบ"}
              </span>
            </button>
          </form>

          <div
            style={{
              marginTop: 20,
              display: "flex",
              flexDirection: "column",
              gap: 6,
              fontSize: 12,
              color: "#71717A",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
              <Lock size={13} color="#71717A" />
              <span>สำหรับผู้ได้รับอนุญาตเท่านั้น · ระบบบันทึกประวัติการเข้าใช้งาน</span>
            </div>
            <div style={{ paddingLeft: 20 }}>
              ลืมรหัสผ่าน? กรุณาติดต่อผู้ดูแลระบบ (ADMIN) เพื่อรีเซ็ตสิทธิ์
            </div>
          </div>
        </div>

        {/* Bottom Ledger Footer */}
        <div
          style={{
            paddingTop: 14,
            borderTop: "1px solid #E4E4E7",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            fontSize: 11.5,
            color: "#71717A",
            gap: 12,
          }}
        >
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
            }}
          >
            <span
              aria-hidden="true"
              style={{
                width: 7,
                height: 7,
                borderRadius: "50%",
                background:
                  serverHealth === "ok"
                    ? "#059669"
                    : serverHealth === "down"
                    ? "#C8102E"
                    : "#A1A1AA",
                display: "inline-block",
              }}
            />
            <span>
              {serverHealth === "ok"
                ? "ระบบพร้อมใช้งาน"
                : serverHealth === "down"
                ? "ไม่สามารถติดต่อเซิร์ฟเวอร์"
                : "กำลังตรวจสอบการเชื่อมต่อ..."}
            </span>
          </span>
          <span className="mono-num" style={{ fontSize: 11 }}>
            เขต 6 · 8 จังหวัด
          </span>
        </div>
      </div>

      {/* Right 60%: Framed Architectural Schematic Drawing Sheet */}
      <div className="bo-login-blueprint-col">
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            border: "1px solid #3F3F46",
            background: "#18181B",
            height: "100%",
            minHeight: 0,
            overflow: "hidden",
          }}
        >
          {/* Drawing Sheet Top Margin Strip */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "10px 18px",
              borderBottom: "1px solid #2E2E32",
              fontSize: 11,
              color: "#A1A1AA",
            }}
          >
            <span className="mono-num" style={{ letterSpacing: "0.06em" }}>
              NET-06 · โครงข่ายสายรถขนส่งภาคเหนือตอนล่าง
            </span>
            <span className="mono-num" style={{ color: "#71717A" }}>
              15°00′N — 18°00′N · 98°30′E — 103°00′E
            </span>
          </div>

          {/* Schematic Transit Diagram */}
          <div
            style={{
              flex: 1,
              position: "relative",
              minHeight: 0,
              overflow: "hidden",
            }}
          >
            <svg
              viewBox="0 0 880 540"
              preserveAspectRatio="xMidYMid meet"
              style={{
                position: "absolute",
                inset: 0,
                width: "100%",
                height: "100%",
                display: "block",
              }}
              aria-label="แผนผังโครงข่ายเส้นทางขนส่ง ศป.นครสวรรค์ และ ศป.พิษณุโลก"
            >
              <defs>
                <pattern
                  id="draft-grid-sm"
                  width="20"
                  height="20"
                  patternUnits="userSpaceOnUse"
                >
                  <path
                    d="M 20 0 L 0 0 0 20"
                    fill="none"
                    stroke="#222226"
                    strokeWidth="0.7"
                  />
                </pattern>
                <pattern
                  id="draft-grid-lg"
                  width="100"
                  height="100"
                  patternUnits="userSpaceOnUse"
                >
                  <rect width="100" height="100" fill="url(#draft-grid-sm)" />
                  <path
                    d="M 100 0 L 0 0 0 100"
                    fill="none"
                    stroke="#2B2B30"
                    strokeWidth="1"
                  />
                </pattern>
              </defs>

              <rect x="0" y="0" width="880" height="540" fill="url(#draft-grid-lg)" />

              {/* Subtle drafting margin crop marks */}
              <g stroke="#3F3F46" strokeWidth="1">
                <line x1="20" y1="20" x2="36" y2="20" />
                <line x1="20" y1="20" x2="20" y2="36" />
                <line x1="860" y1="20" x2="844" y2="20" />
                <line x1="860" y1="20" x2="860" y2="36" />
                <line x1="20" y1="520" x2="36" y2="520" />
                <line x1="20" y1="520" x2="20" y2="504" />
                <line x1="860" y1="520" x2="844" y2="520" />
                <line x1="860" y1="520" x2="860" y2="504" />
              </g>

              {/* External inter-regional links (dashed gray) */}
              <g fill="none" stroke="#71717A" strokeWidth="1.5" strokeDasharray="5 4">
                {/* Tak -> Lamphun (HWY 1) */}
                <line x1="275" y1="236" x2="275" y2="74" />
                {/* Phitsanulok -> Den Chai (HWY 11) */}
                <line x1="495" y1="236" x2="495" y2="74" />
                {/* Lom Sak -> Udon Thani */}
                <polyline points="628,236 720,122 762,122" />
                {/* Lom Sak -> Khon Kaen (HWY 12) */}
                <line x1="628" y1="236" x2="762" y2="236" />
              </g>

              {/* Secondary provincial links */}
              <g fill="none" stroke="#71717A" strokeWidth="1.8">
                {/* Nakhon Sawan -> Uthai Thani (HWY 333) */}
                <polyline points="440,432 400,472 325,472" />
                {/* Lom Sak -> Phetchabun (HWY 21) */}
                <line x1="628" y1="236" x2="628" y2="336" />
              </g>

              {/* Primary regional trunk corridors (Thailand Post Crimson) */}
              <g fill="none" stroke="#C8102E" strokeWidth="2.4" strokeLinejoin="round">
                {/* HWY 1: Nakhon Sawan -> Kamphaeng Phet -> Tak */}
                <polyline points="440,432 389,432 305,348 305,266 275,236" />
                {/* HWY 12: Mae Sot -> Tak -> Sukhothai -> Phitsanulok -> Lom Sak */}
                <polyline points="118,236 275,236 338,236 382,192 451,192 495,236 628,236" />
                {/* HWY 117: Nakhon Sawan -> Phichit -> Phitsanulok */}
                <polyline points="440,432 440,395 495,340 495,236" />
              </g>

              {/* Highway route shields */}
              <g fontFamily="JetBrains Mono, monospace" fontSize="9.5" fontWeight="600">
                <g transform="translate(178, 228)">
                  <rect width="38" height="16" rx="1" fill="#18181B" stroke="#52525B" />
                  <text x="19" y="11" fill="#D4D4D8" textAnchor="middle">ทล.12</text>
                </g>
                <g transform="translate(332, 378)">
                  <rect width="36" height="16" rx="1" fill="#18181B" stroke="#52525B" />
                  <text x="18" y="11" fill="#D4D4D8" textAnchor="middle">ทล.1</text>
                </g>
                <g transform="translate(499, 286)">
                  <rect width="42" height="16" rx="1" fill="#18181B" stroke="#52525B" />
                  <text x="21" y="11" fill="#D4D4D8" textAnchor="middle">ทล.117</text>
                </g>
                <g transform="translate(636, 276)">
                  <rect width="38" height="16" rx="1" fill="#18181B" stroke="#52525B" />
                  <text x="19" y="11" fill="#D4D4D8" textAnchor="middle">ทล.21</text>
                </g>
                <g transform="translate(346, 480)">
                  <rect width="42" height="16" rx="1" fill="#18181B" stroke="#52525B" />
                  <text x="21" y="11" fill="#D4D4D8" textAnchor="middle">ทล.333</text>
                </g>
              </g>

              {/* Nodes & Labels */}
              {SCHEMATIC_NODES.map((node) => (
                <g key={node.id}>
                  {node.kind === "hub" ? (
                    <g transform={`translate(${node.x},${node.y})`}>
                      <rect
                        x="-9"
                        y="-9"
                        width="18"
                        height="18"
                        fill="#18181B"
                        stroke="#C8102E"
                        strokeWidth="2"
                      />
                      <rect x="-4" y="-4" width="8" height="8" fill="#C8102E" />
                    </g>
                  ) : node.kind === "province" ? (
                    <circle
                      cx={node.x}
                      cy={node.y}
                      r="5"
                      fill="#18181B"
                      stroke="#E4E4E7"
                      strokeWidth="2"
                    />
                  ) : (
                    <circle
                      cx={node.x}
                      cy={node.y}
                      r="4"
                      fill="#18181B"
                      stroke="#71717A"
                      strokeWidth="1.5"
                    />
                  )}

                  <text
                    x={node.labelX}
                    y={node.labelY}
                    textAnchor={node.anchor}
                    fill={
                      node.kind === "hub"
                        ? "#FFFFFF"
                        : node.kind === "province"
                        ? "#E4E4E7"
                        : "#A1A1AA"
                    }
                    fontFamily="IBM Plex Sans Thai, sans-serif"
                    fontSize={node.kind === "hub" ? "13.5" : "12"}
                    fontWeight={node.kind === "hub" ? "700" : "500"}
                  >
                    {node.label}
                  </text>
                  {node.sublabel && (
                    <text
                      x={node.labelX}
                      y={node.labelY + 14}
                      textAnchor={node.anchor}
                      fill={node.kind === "hub" ? "#C8102E" : "#71717A"}
                      fontFamily="JetBrains Mono, monospace"
                      fontSize="10"
                      fontWeight={node.kind === "hub" ? "700" : "500"}
                    >
                      {node.sublabel}
                    </text>
                  )}
                </g>
              ))}

              {/* Quiet legend inside lower-left corner */}
              <g transform="translate(46, 444)" fontFamily="IBM Plex Sans Thai, sans-serif" fontSize="11">
                <g>
                  <rect x="0" y="-8" width="10" height="10" fill="#18181B" stroke="#C8102E" strokeWidth="1.5" />
                  <rect x="3" y="-5" width="4" height="4" fill="#C8102E" />
                  <text x="18" y="1" fill="#D4D4D8">ศูนย์ไปรษณีย์ (ศป.)</text>
                </g>
                <g transform="translate(0, 22)">
                  <line x1="0" y1="-2" x2="14" y2="-2" stroke="#C8102E" strokeWidth="2.4" />
                  <text x="18" y="1" fill="#A1A1AA">เส้นทางหลักในเขต</text>
                </g>
                <g transform="translate(0, 44)">
                  <line x1="0" y1="-2" x2="14" y2="-2" stroke="#71717A" strokeWidth="1.5" strokeDasharray="4 3" />
                  <text x="18" y="1" fill="#71717A">เชื่อมต่อไปรษณีย์ต่างเขต</text>
                </g>
              </g>

              {/* Minimalist CAD North Indicator (top-right) */}
              <g transform="translate(822, 62)" aria-hidden="true">
                <line x1="0" y1="22" x2="0" y2="-16" stroke="#A1A1AA" strokeWidth="1.2" />
                <polygon points="0,-22 -4.5,-12 0,-14.5 4.5,-12" fill="#E4E4E7" />
                <circle cx="0" cy="4" r="14" fill="none" stroke="#3F3F46" strokeWidth="1" />
                <text
                  x="0"
                  y="36"
                  textAnchor="middle"
                  fill="#A1A1AA"
                  fontFamily="JetBrains Mono, monospace"
                  fontSize="10"
                  fontWeight="700"
                >
                  N
                </text>
              </g>

              {/* Graphic Distance Scale Bar (bottom-right) */}
              <g
                transform="translate(694, 480)"
                fontFamily="JetBrains Mono, monospace"
                fontSize="9.5"
                fill="#71717A"
                aria-hidden="true"
              >
                <text x="0" y="-8">0</text>
                <text x="70" y="-8" textAnchor="middle">50</text>
                <text x="140" y="-8" textAnchor="end">100 km</text>
                <rect x="0" y="0" width="70" height="4" fill="#A1A1AA" />
                <rect x="70" y="0" width="70" height="4" fill="none" stroke="#52525B" strokeWidth="1" />
                <line x1="0" y1="-3" x2="0" y2="7" stroke="#71717A" strokeWidth="1" />
                <line x1="70" y1="-3" x2="70" y2="7" stroke="#71717A" strokeWidth="1" />
                <line x1="140" y1="-3" x2="140" y2="7" stroke="#71717A" strokeWidth="1" />
              </g>
            </svg>
          </div>
        </div>
      </div>
    </div>
  );
}
