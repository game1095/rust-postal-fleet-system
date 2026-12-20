import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Eye, EyeOff, KeyRound, ShieldCheck } from "lucide-react";
import { api } from "../api";
import type { AuthUser } from "../types";

interface Props {
  onLoginSuccess: (user: AuthUser) => void;
}

export function LoginPage({ onLoginSuccess }: Props) {
  const navigate = useNavigate();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const user = await api.login(username, password);
      onLoginSuccess(user);
      navigate("/backoffice/routes", { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "เข้าสู่ระบบไม่สำเร็จ");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bo-login-split">
      {/* Left 40%: Clean White Login Form */}
      <div className="bo-login-form-col">
        <div>
          <Link
            to="/"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              fontSize: 12.5,
              color: "#52525B",
              textDecoration: "none",
              marginBottom: 32,
            }}
          >
            <ArrowLeft size={14} />
            <span>กลับหน้าแผนที่ 3 มิติ</span>
          </Link>

          <div
            style={{
              borderLeft: "4px solid #C8102E",
              paddingLeft: 14,
              marginBottom: 28,
            }}
          >
            <div
              className="mono-num"
              style={{
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: "0.08em",
                color: "#C8102E",
                textTransform: "uppercase",
              }}
            >
              THAILAND POST · LOGISTICS LEDGER
            </div>
            <h1
              style={{
                margin: "4px 0 6px",
                fontSize: 22,
                fontWeight: 700,
                color: "#18181B",
              }}
            >
              เข้าสู่ระบบ Backoffice
            </h1>
            <p style={{ margin: 0, fontSize: 13.5, color: "#52525B" }}>
              ระบบบริหารจัดการเส้นทาง สัญญาขนส่ง และพิกัดที่ทำการไปรษณีย์
            </p>
          </div>

          <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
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
                ชื่อผู้ใช้งาน (Username)
              </label>
              <input
                id="login-username"
                className="bo-input"
                type="text"
                placeholder="กรอกชื่อผู้ใช้งาน"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                autoFocus
                required
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                style={{
                  display: "block",
                  fontSize: 12.5,
                  fontWeight: 600,
                  color: "#18181B",
                  marginBottom: 6,
                }}
              >
                รหัสผ่าน (Password)
              </label>
              <div style={{ position: "relative" }}>
                <input
                  id="login-password"
                  className="bo-input"
                  type={showPassword ? "text" : "password"}
                  placeholder="กรอกรหัสผ่าน"
                  style={{ paddingRight: 38 }}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน"}
                  title={showPassword ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน"}
                  style={{
                    position: "absolute",
                    right: 6,
                    top: 5,
                    width: 26,
                    height: 26,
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
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            {error && (
              <div
                style={{
                  padding: "9px 12px",
                  border: "1px solid #FCA5A5",
                  background: "#FEF2F2",
                  color: "#991B1B",
                  fontSize: 13,
                  borderRadius: 3,
                }}
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              className="bo-btn bo-btn-primary"
              disabled={submitting}
              style={{ height: 40, marginTop: 4 }}
            >
              <KeyRound size={16} />
              <span>{submitting ? "กำลังตรวจสอบสิทธิ์..." : "เข้าสู่ระบบ"}</span>
            </button>
          </form>

          {/* Institutional Security Notice */}
          <div
            style={{
              marginTop: 28,
              padding: 14,
              background: "#F7F6F2",
              border: "1px solid #D6D3CE",
              borderRadius: 3,
              fontSize: 12,
              color: "#52525B",
              lineHeight: 1.55,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                fontWeight: 700,
                color: "#18181B",
                marginBottom: 6,
              }}
            >
              <ShieldCheck size={14} color="#C8102E" />
              <span>ระบบความปลอดภัยการเข้าถึงข้อมูล</span>
            </div>
            <div>
              เข้ารหัสรหัสผ่านด้วย Argon2 และควบคุมสิทธิ์ตามบทบาทผู้ใช้
              (ADMIN / OPERATOR / VIEWER) ผ่าน HTTP-only Session Cookie
            </div>
          </div>
        </div>

        <div className="mono-num" style={{ fontSize: 11, color: "#71717A" }}>
          POSTAL LOGISTICS & CONTRACT MANAGEMENT · SWISS GRID EDITION
        </div>
      </div>

      {/* Right 60%: Technical Blueprint of Postal Route Network */}
      <div className="bo-login-blueprint-col">
        <svg
          viewBox="0 0 900 680"
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            opacity: 0.92,
          }}
          preserveAspectRatio="xMidYMid slice"
        >
          <defs>
            <pattern id="bp-grid-sm" width="24" height="24" patternUnits="userSpaceOnUse">
              <path
                d="M 24 0 L 0 0 0 24"
                fill="none"
                stroke="#27272A"
                strokeWidth="0.8"
              />
            </pattern>
            <pattern id="bp-grid-lg" width="120" height="120" patternUnits="userSpaceOnUse">
              <rect width="120" height="120" fill="url(#bp-grid-sm)" />
              <path
                d="M 120 0 L 0 0 0 120"
                fill="none"
                stroke="#3F3F46"
                strokeWidth="1.1"
              />
            </pattern>
          </defs>
          <rect width="900" height="680" fill="url(#bp-grid-lg)" />

          {/* Technical Coordinate Crosshairs */}
          <g stroke="#3F3F46" strokeDasharray="4 4" strokeWidth="1">
            <line x1="420" y1="0" x2="420" y2="680" />
            <line x1="0" y1="360" x2="900" y2="360" />
            <circle cx="420" cy="360" r="140" fill="none" />
            <circle cx="420" cy="360" r="245" fill="none" />
          </g>

          {/* Route Corridors */}
          <g fill="none" strokeWidth="2.2">
            {/* North */}
            <polyline
              points="420,360 415,280 390,220 385,155 320,95"
              stroke="#C8102E"
            />
            {/* Northeast */}
            <polyline
              points="420,360 510,305 585,235 610,165"
              stroke="#E4E4E7"
              strokeDasharray="6 4"
            />
            {/* East */}
            <polyline points="420,360 495,395 560,420" stroke="#71717A" />
            {/* South */}
            <polyline
              points="420,360 350,385 320,485 375,590"
              stroke="#C8102E"
            />
          </g>

          {/* Hub Nodes */}
          {[
            { x: 420, y: 360, code: "10110 BKK-HUB", main: true },
            { x: 390, y: 220, code: "60000 NSW" },
            { x: 385, y: 155, code: "65000 PLK" },
            { x: 320, y: 95, code: "50000 CNX" },
            { x: 510, y: 305, code: "30000 NMA" },
            { x: 585, y: 235, code: "40000 KKC" },
            { x: 610, y: 165, code: "41000 UTH" },
            { x: 560, y: 420, code: "21000 RYG" },
            { x: 320, y: 485, code: "84000 URT" },
            { x: 375, y: 590, code: "90110 HDY" },
          ].map((node) => (
            <g key={node.code} transform={`translate(${node.x},${node.y})`}>
              <circle
                r={node.main ? 8 : 5}
                fill={node.main ? "#C8102E" : "#18181B"}
                stroke={node.main ? "#FFFFFF" : "#E4E4E7"}
                strokeWidth="2"
              />
              <text
                x="12"
                y="4"
                fill="#A1A1AA"
                fontFamily="JetBrains Mono, monospace"
                fontSize="11"
              >
                {node.code}
              </text>
            </g>
          ))}
        </svg>

        <div style={{ position: "relative", zIndex: 2 }}>
          <div
            className="mono-num"
            style={{
              display: "inline-block",
              padding: "4px 10px",
              border: "1px solid #3F3F46",
              background: "#18181B",
              fontSize: 11,
              color: "#A1A1AA",
            }}
          >
            BLUEPRINT // SCHEMATIC NET-01 · POSTAL TRUNK CORRIDORS
          </div>
        </div>

        <div
          style={{
            position: "relative",
            zIndex: 2,
            borderTop: "1px solid #3F3F46",
            paddingTop: 16,
            display: "grid",
            gridTemplateColumns: "repeat(3, 1fr)",
            gap: 16,
            fontSize: 12,
          }}
        >
          <div>
            <div className="mono-num" style={{ color: "#71717A", fontSize: 10.5 }}>
              ARCHITECTURE
            </div>
            <div style={{ fontWeight: 600, marginTop: 2 }}>
              Career History Ledger
            </div>
          </div>
          <div>
            <div className="mono-num" style={{ color: "#71717A", fontSize: 10.5 }}>
              STORAGE
            </div>
            <div style={{ fontWeight: 600, marginTop: 2 }}>
              PostgreSQL + Local PDF Vault
            </div>
          </div>
          <div>
            <div className="mono-num" style={{ color: "#71717A", fontSize: 10.5 }}>
              SECURITY
            </div>
            <div style={{ fontWeight: 600, marginTop: 2 }}>
              Argon2 + Role-Based Guard
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

