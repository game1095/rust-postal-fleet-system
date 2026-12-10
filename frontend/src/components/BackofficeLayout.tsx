import type { ReactNode } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import {
  Building2,
  ClipboardList,
  ExternalLink,
  LogOut,
  Route,
} from "lucide-react";
import { api } from "../api";
import type { AuthUser } from "../types";

interface Props {
  user: AuthUser;
  onLogout: () => void;
  children: ReactNode;
}

export function BackofficeLayout({ user, onLogout, children }: Props) {
  const navigate = useNavigate();

  const handleLogout = async () => {
    try {
      await api.logout();
    } finally {
      onLogout();
      navigate("/backoffice/login", { replace: true });
    }
  };

  const navLinkStyle = ({ isActive }: { isActive: boolean }) => ({
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "10px 14px",
    fontSize: 13.5,
    fontWeight: isActive ? 600 : 500,
    color: isActive ? "#FFFFFF" : "#A1A1AA",
    background: isActive ? "#27272A" : "transparent",
    borderLeft: isActive ? "3px solid #C8102E" : "3px solid transparent",
    textDecoration: "none",
    transition: "background 0.12s ease, color 0.12s ease",
  });

  return (
    <div
      style={{
        display: "flex",
        minHeight: "100vh",
        width: "100%",
        background: "#F7F6F2",
      }}
    >
      {/* Fixed 240px Sidebar (#18181B) */}
      <aside
        style={{
          width: 240,
          flexShrink: 0,
          background: "#18181B",
          color: "#F4F4F5",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          borderRight: "1px solid #27272A",
        }}
      >
        <div>
          <div
            style={{
              padding: "18px 16px",
              borderBottom: "1px solid #27272A",
            }}
          >
            <div
              className="mono-num"
              style={{
                fontSize: 10.5,
                fontWeight: 700,
                color: "#C8102E",
                letterSpacing: "0.08em",
              }}
            >
              THAILAND POST FLEET
            </div>
            <div style={{ fontSize: 15, fontWeight: 700, marginTop: 3 }}>
              ศูนย์ควบคุมสัญญาขนส่ง
            </div>
          </div>

          <nav
            style={{
              padding: "12px 0",
              display: "flex",
              flexDirection: "column",
              gap: 2,
            }}
          >
            <NavLink to="/backoffice/routes" style={navLinkStyle}>
              <Route size={16} />
              <span>เส้นทางและสัญญา</span>
            </NavLink>

            <NavLink to="/backoffice/contracts-summary" style={navLinkStyle}>
              <ClipboardList size={16} />
              <span>สรุปสัญญาแต่ละเส้นทาง</span>
            </NavLink>

            <NavLink to="/backoffice/post-offices" style={navLinkStyle}>
              <Building2 size={16} />
              <span>ที่ทำการไปรษณีย์</span>
            </NavLink>

            <a
              href="/"
              target="_blank"
              rel="noopener noreferrer"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                padding: "10px 14px",
                fontSize: 13.5,
                fontWeight: 500,
                color: "#A1A1AA",
                borderLeft: "3px solid transparent",
                textDecoration: "none",
                marginTop: 6,
                borderTop: "1px solid #27272A",
                paddingTop: 14,
              }}
            >
              <ExternalLink size={16} />
              <span>เปิดแผนที่ 3D (Landing)</span>
            </a>
          </nav>
        </div>

        {/* User Footer */}
        <div
          style={{
            padding: 14,
            borderTop: "1px solid #27272A",
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          <div>
            <div style={{ fontSize: 13, fontWeight: 600, color: "#FFFFFF" }}>
              {user.username}
            </div>
            <div
              className="mono-num"
              style={{
                fontSize: 11,
                color: "#A1A1AA",
                marginTop: 2,
              }}
            >
              ROLE: {user.role}
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogout}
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
              borderRadius: 3,
              fontSize: 12.5,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            <LogOut size={14} />
            <span>ออกจากระบบ</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main style={{ flex: 1, minWidth: 0, overflow: "auto" }}>{children}</main>
    </div>
  );
}
