import type {
  ActiveRoutesMapPayload,
  AuthUser,
  ContractDetail,
  ContractUpsertInput,
  PostOffice,
  RouteHistoryResponse,
  RouteListItem,
} from "./types";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: "include",
    headers: {
      ...(init?.body instanceof FormData
        ? {}
        : { "Content-Type": "application/json" }),
      ...(init?.headers ?? {}),
    },
    ...init,
  });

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
    const msg =
      (data as { error?: string } | null)?.error ??
      `Request failed (${res.status})`;
    throw new Error(msg);
  }

  return data as T;
}

export const api = {
  // Auth
  login: (username: string, password: string) =>
    request<AuthUser>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),
  logout: () =>
    request<{ ok: boolean }>("/api/auth/logout", {
      method: "POST",
    }),
  me: () => request<AuthUser>("/api/auth/me"),

  // Public 3D Map & Inspector
  getActiveMapRoutes: () =>
    request<ActiveRoutesMapPayload>("/api/map/active-routes"),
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
};

