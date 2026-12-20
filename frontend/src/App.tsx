import { useEffect, useState } from "react";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import { api } from "./api";
import { BackofficeLayout } from "./components/BackofficeLayout";
import { SwalHost } from "./components/SwalHost";
import { AnalyticsPage } from "./pages/AnalyticsPage";
import { AuditLogsPage } from "./pages/AuditLogsPage";
import { ContractsSummaryPage } from "./pages/ContractsSummaryPage";
import { DataQualityPage } from "./pages/DataQualityPage";
import { LandingPage } from "./pages/LandingPage";
import { LoginPage } from "./pages/LoginPage";
import { PostOfficesPage } from "./pages/PostOfficesPage";
import { RoutesPage } from "./pages/RoutesPage";
import { UsersPage } from "./pages/UsersPage";
import type { AuthUser } from "./types";

function getSafeBackofficeRedirect(from: unknown): string {
  if (
    typeof from === "string" &&
    from.startsWith("/backoffice/") &&
    !from.startsWith("//") &&
    !from.startsWith("/backoffice/login")
  ) {
    return from;
  }
  return "/backoffice/routes";
}

function BackofficeShell() {
  const location = useLocation();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let cancelled = false;
    api
      .me()
      .then((u) => {
        if (!cancelled) setUser(u);
      })
      .catch(() => {
        if (!cancelled) setUser(null);
      })
      .finally(() => {
        if (!cancelled) setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (checking) {
    return (
      <div
        style={{
          height: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#F7F6F2",
          fontSize: 14,
          color: "#52525B",
        }}
      >
        กำลังตรวจสอบสถานะการเข้าสู่ระบบ...
      </div>
    );
  }

  const loginRedirect = (
    <Navigate
      to="/backoffice/login"
      replace
      state={{ from: location.pathname + location.search }}
    />
  );

  const authedRedirectTarget = getSafeBackofficeRedirect(
    (location.state as { from?: unknown } | null)?.from
  );

  return (
    <Routes>
      <Route
        path="login"
        element={
          user ? (
            <Navigate to={authedRedirectTarget} replace />
          ) : (
            <LoginPage onLoginSuccess={(u) => setUser(u)} />
          )
        }
      />
      <Route
        path="routes"
        element={
          user ? (
            <BackofficeLayout user={user} onLogout={() => setUser(null)}>
              <RoutesPage user={user} />
            </BackofficeLayout>
          ) : (
            loginRedirect
          )
        }
      />
      <Route
        path="contracts-summary"
        element={
          user ? (
            <BackofficeLayout user={user} onLogout={() => setUser(null)}>
              <ContractsSummaryPage />
            </BackofficeLayout>
          ) : (
            loginRedirect
          )
        }
      />
      <Route
        path="post-offices"
        element={
          user ? (
            <BackofficeLayout user={user} onLogout={() => setUser(null)}>
              <PostOfficesPage user={user} />
            </BackofficeLayout>
          ) : (
            loginRedirect
          )
        }
      />
      <Route
        path="analytics"
        element={
          user ? (
            <BackofficeLayout user={user} onLogout={() => setUser(null)}>
              <AnalyticsPage />
            </BackofficeLayout>
          ) : (
            loginRedirect
          )
        }
      />
      <Route
        path="users"
        element={
          user ? (
            <BackofficeLayout user={user} onLogout={() => setUser(null)}>
              <UsersPage user={user} />
            </BackofficeLayout>
          ) : (
            loginRedirect
          )
        }
      />
      <Route
        path="audit-logs"
        element={
          user ? (
            <BackofficeLayout user={user} onLogout={() => setUser(null)}>
              <AuditLogsPage />
            </BackofficeLayout>
          ) : (
            loginRedirect
          )
        }
      />
      <Route
        path="data-quality"
        element={
          user ? (
            <BackofficeLayout user={user} onLogout={() => setUser(null)}>
              <DataQualityPage />
            </BackofficeLayout>
          ) : (
            loginRedirect
          )
        }
      />
      <Route
        path="*"
        element={
          <Navigate
            to={user ? "/backoffice/routes" : "/backoffice/login"}
            replace
          />
        }
      />
    </Routes>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <SwalHost />
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/backoffice/*" element={<BackofficeShell />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

