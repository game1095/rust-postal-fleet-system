import type {
  ActiveRoutesMapPayload,
  ActiveSessionItem,
  AuditLogListResponse,
  AuthUser,
  ContractDetail,
  ContractUpsertInput,
  DataQualityReport,
  DieselB20PriceResponse,
  FleetAnalyticsResponse,
  PostOffice,
  RouteHistoryResponse,
  RouteListItem,
  SecurityStatusSnapshot,
  UserAccount,
  UserRole,
} from "./types";
import { detectAutomationEnvironment } from "./utils/antiScrape";
import { buildSignedRequestHeaders } from "./utils/requestSign";

const CLIENT_APP_HEADER = "PostalFleetApp";

interface HandshakeBundle {
  token: string;
  signingKey: string;
}

let cachedBundle: HandshakeBundle | null = null;
let cachedBundleExpiresAt = 0;
let inflightHandshake: Promise<HandshakeBundle | null> | null = null;

async function ensureClientBundle(
  forceRefresh = false
): Promise<HandshakeBundle | null> {
  const now = Date.now();
  if (!forceRefresh && cachedBundle && now < cachedBundleExpiresAt - 60_000) {
    return cachedBundle;
  }
  if (inflightHandshake && !forceRefresh) {
    return inflightHandshake;
  }

  inflightHandshake = (async () => {
    try {
      const res = await fetch("/api/security/handshake", {
        method: "GET",
        credentials: "include",
        headers: {
          "X-Requested-With": CLIENT_APP_HEADER,
          "X-Client-Env": detectAutomationEnvironment(),
        },
      });
      if (!res.ok) {
        cachedBundle = null;
        cachedBundleExpiresAt = 0;
        return null;
      }
      const data = (await res.json()) as {
        token?: string;
        signing_key?: string;
        expires_in?: number;
      };
      if (data.token && data.signing_key) {
        cachedBundle = {
          token: data.token,
          signingKey: data.signing_key,
        };
        cachedBundleExpiresAt =
          Date.now() + Math.max(60, data.expires_in ?? 1800) * 1000;
        return cachedBundle;
      }
      return null;
    } catch {
      return null;
    } finally {
      inflightHandshake = null;
    }
  })();

  return inflightHandshake;
}

export class ApiError extends Error {
  status: number;
  retryAfterSecs?: number;

  constructor(message: string, status: number, retryAfterSecs?: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.retryAfterSecs = retryAfterSecs;
  }
}

async function request<T>(
  url: string,
  init?: RequestInit,
  retriedAfterTokenRefresh = false
): Promise<T> {
  const needsClientToken =
    url.startsWith("/api/map/") || url.startsWith("/api/contracts/");
  const bundle = needsClientToken
    ? await ensureClientBundle(false)
    : cachedBundle;
  const method = (init?.method ?? "GET").toUpperCase();
  const signedHeaders =
    needsClientToken && bundle?.signingKey
      ? buildSignedRequestHeaders(bundle.signingKey, method, url)
      : {};

  const res = await fetch(url, {
    credentials: "include",
    headers: {
      ...(init?.body instanceof FormData
        ? {}
        : { "Content-Type": "application/json" }),
      "X-Requested-With": CLIENT_APP_HEADER,
      "X-Client-Env": detectAutomationEnvironment(),
      ...(bundle?.token ? { "X-Client-Token": bundle.token } : {}),
      ...signedHeaders,
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  // Transparently refresh ephemeral client token & signing key once if server restarted or expired
  if (res.status === 403 && needsClientToken && !retriedAfterTokenRefresh) {
    const refreshed = await ensureClientBundle(true);
    if (refreshed) {
      return request<T>(url, init, true);
    }
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }

  if (!res.ok) {
    const parsed = data as { error?: string; retry_after_secs?: number } | null;
    const msg = parsed?.error ?? `Request failed (${res.status})`;
    const headerRetry = Number(res.headers.get("retry-after") ?? "");
    const retryAfterSecs =
      typeof parsed?.retry_after_secs === "number" && parsed.retry_after_secs > 0
        ? parsed.retry_after_secs
        : Number.isFinite(headerRetry) && headerRetry > 0
        ? headerRetry
        : undefined;
    throw new ApiError(msg, res.status, retryAfterSecs);
  }

  return data as T;
}

export const api = {
  // Health
  healthCheck: () => request<{ status: string }>("/api/health"),

  // Auth
  login: (username: string, password: string, rememberMe = false) =>
    request<AuthUser>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password, remember_me: rememberMe }),
    }),
  logout: () =>
    request<{ ok: boolean }>("/api/auth/logout", {
      method: "POST",
    }),
  me: () => request<AuthUser>("/api/auth/me"),

  // Public 3D Map & Inspector
  getActiveMapRoutes: () =>
    request<ActiveRoutesMapPayload>("/api/map/active-routes"),
  getPublicFleetAnalytics: () =>
    request<FleetAnalyticsResponse>("/api/map/analytics"),
  getPublicDieselB20Price: (refresh = false) =>
    request<DieselB20PriceResponse>(
      `/api/map/fuel-price${refresh ? "?refresh=true" : ""}`
    ),
  saveRouteGeometry: (payload: {
    contract_id: string;
    stops_signature: string;
    outbound: [number, number][];
    inbound: [number, number][];
  }) =>
    request<void>("/api/map/route-geometry", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getContractDetail: (id: string) =>
    request<ContractDetail>(`/api/contracts/${id}`),

  // Backoffice Post Offices
  listPostOffices: (q = "") =>
    request<PostOffice[]>(
      `/api/backoffice/post-offices${q ? `?q=${encodeURIComponent(q)}` : ""}`
    ),
  createPostOffice: (payload: {
    office_code: string;
    name: string;
    latitude: number;
    longitude: number;
  }) =>
    request<PostOffice>("/api/backoffice/post-offices", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updatePostOffice: (
    id: string,
    payload: {
      office_code: string;
      name: string;
      latitude: number;
      longitude: number;
    }
  ) =>
    request<PostOffice>(`/api/backoffice/post-offices/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  deletePostOffice: (id: string) =>
    request<void>(`/api/backoffice/post-offices/${id}`, {
      method: "DELETE",
    }),

  // Backoffice Routes & Contracts
  listRoutes: () => request<RouteListItem[]>("/api/backoffice/routes"),
  createRoute: (payload: { route_code: string; name: string }) =>
    request<RouteListItem>("/api/backoffice/routes", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateRoute: (id: string, payload: { route_code?: string; name: string }) =>
    request<{ ok: boolean }>(`/api/backoffice/routes/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  deleteRoute: (id: string) =>
    request<void>(`/api/backoffice/routes/${id}`, {
      method: "DELETE",
    }),
  getRouteHistory: (routeId: string) =>
    request<RouteHistoryResponse>(`/api/backoffice/routes/${routeId}/history`),
  replaceRouteContract: (routeId: string, payload: ContractUpsertInput) =>
    request<ContractDetail>(`/api/backoffice/routes/${routeId}/contracts/replace`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateContract: (contractId: string, payload: ContractUpsertInput) =>
    request<ContractDetail>(`/api/backoffice/contracts/${contractId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  deleteContract: (contractId: string) =>
    request<void>(`/api/backoffice/contracts/${contractId}`, {
      method: "DELETE",
    }),
  uploadContractPdf: (contractId: string, file: File) => {
    const formData = new FormData();
    formData.append("file", file);
    return request<ContractDetail>(
      `/api/backoffice/contracts/${contractId}/pdf`,
      {
        method: "POST",
        body: formData,
      }
    );
  },

  // Analytics & Renewal Pipeline (#4, #5)
  getFleetAnalytics: () =>
    request<FleetAnalyticsResponse>("/api/backoffice/analytics"),
  getDieselB20Price: (refresh = false) =>
    request<DieselB20PriceResponse>(
      `/api/backoffice/analytics/fuel-price${refresh ? "?refresh=true" : ""}`
    ),
  getDataQualityReport: () =>
    request<DataQualityReport>("/api/backoffice/data-quality"),
  listActiveSessions: () =>
    request<ActiveSessionItem[]>("/api/backoffice/sessions"),
  revokeSession: (sessionKey: string) =>
    request<void>(`/api/backoffice/sessions/${sessionKey}`, {
      method: "DELETE",
    }),

  // Audit Logs & Live Security Monitor (#8)
  listAuditLogs: (params?: {
    q?: string;
    action?: string;
    entity_type?: string;
    limit?: number;
    offset?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.q) qs.set("q", params.q);
    if (params?.action) qs.set("action", params.action);
    if (params?.entity_type) qs.set("entity_type", params.entity_type);
    if (params?.limit) qs.set("limit", String(params.limit));
    if (params?.offset) qs.set("offset", String(params.offset));
    const qstr = qs.toString();
    return request<AuditLogListResponse>(
      `/api/backoffice/audit-logs${qstr ? `?${qstr}` : ""}`
    );
  },
  getSecurityStatus: () =>
    request<SecurityStatusSnapshot>("/api/backoffice/security/status"),
  unbanIp: (ip: string) =>
    request<{ ok: boolean; removed: boolean }>("/api/backoffice/security/unban", {
      method: "POST",
      body: JSON.stringify({ ip }),
    }),

  // Users & Password Management (#7)
  listUsers: () => request<UserAccount[]>("/api/backoffice/users"),
  createUser: (payload: {
    username: string;
    password: string;
    role: UserRole;
  }) =>
    request<UserAccount>("/api/backoffice/users", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateUser: (
    id: string,
    payload: { role?: UserRole; password?: string }
  ) =>
    request<UserAccount>(`/api/backoffice/users/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  deleteUser: (id: string) =>
    request<void>(`/api/backoffice/users/${id}`, {
      method: "DELETE",
    }),
  changeOwnPassword: (payload: {
    current_password: string;
    new_password: string;
  }) =>
    request<{ ok: boolean }>("/api/backoffice/change-password", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};
