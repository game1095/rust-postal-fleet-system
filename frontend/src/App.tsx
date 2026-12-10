import { useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { api } from "./api";
import { BackofficeLayout } from "./components/BackofficeLayout";
import { ContractsSummaryPage } from "./pages/ContractsSummaryPage";
import { LandingPage } from "./pages/LandingPage";
import { LoginPage } from "./pages/LoginPage";
import { PostOfficesPage } from "./pages/PostOfficesPage";
import { RoutesPage } from "./pages/RoutesPage";
import type { AuthUser } from "./types";

function BackofficeShell() {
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

  return (
    <Routes>
      <Route
        path="login"
        element={
          user ? (
            <Navigate to="/backoffice/routes" replace />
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
            <Navigate to="/backoffice/login" replace />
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
            <Navigate to="/backoffice/login" replace />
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
            <Navigate to="/backoffice/login" replace />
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
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/backoffice/*" element={<BackofficeShell />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

