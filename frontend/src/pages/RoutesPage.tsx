import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  Edit3,
  FileText,
  History,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import { api } from "../api";
import { swal } from "../utils/swal";
import { ContractFormModal } from "../components/ContractFormModal";
import { ContractHistoryDrawer } from "../components/ContractHistoryDrawer";
import {
  ScheduleStopsTable,
  type ScheduleViewMode,
} from "../components/ScheduleStopsTable";
import type {
  AuthUser,
  ContractDetail,
  PostOffice,
  RouteHistoryResponse,
  RouteListItem,
} from "../types";
import {
  buildEmployerFilterOptions,
  formatDateThaiShort,
  formatMoney,
  formatNumber,
} from "../utils/contractCalc";
import { printContractTimetable } from "../utils/printTimetable";

interface Props {
  user: AuthUser;
}

type StatusFilter = "ALL" | "ACTIVE" | "EXPIRING" | "NONE";

export function RoutesPage({ user }: Props) {
  const canEdit = user.role === "ADMIN" || user.role === "OPERATOR";
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [searchParams] = useSearchParams();
  const initialRouteParam = searchParams.get("routeId") ?? undefined;

  const [routes, setRoutes] = useState<RouteListItem[]>([]);
  const [postOffices, setPostOffices] = useState<PostOffice[]>([]);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [history, setHistory] = useState<RouteHistoryResponse | null>(null);
  const [loadingRoutes, setLoadingRoutes] = useState(true);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const [routeSearch, setRouteSearch] = useState("");
  const [employerFilter, setEmployerFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [scheduleView, setScheduleView] = useState<ScheduleViewMode>("BOTH");

  // New / Edit Route inline controls
  const [showNewRoute, setShowNewRoute] = useState(false);
  const [newRouteCode, setNewRouteCode] = useState("");
  const [newRouteName, setNewRouteName] = useState("");
  const [editingRouteName, setEditingRouteName] = useState<string | null>(null);
  const [confirmDeleteRoute, setConfirmDeleteRoute] = useState(false);
  const [deletingRoute, setDeletingRoute] = useState(false);
  const [confirmDeleteContract, setConfirmDeleteContract] =
    useState<ContractDetail | null>(null);
  const [deletingContract, setDeletingContract] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);

  // Contract Form Modal & Read-only Drawer
  const [contractModalMode, setContractModalMode] = useState<
    "replace" | "edit" | null
  >(null);
  const [drawerContract, setDrawerContract] = useState<ContractDetail | null>(
    null,
  );
  const [copiedContractNo, setCopiedContractNo] = useState(false);

  const handleCopyContractNumber = (contractNo: string) => {
    if (!navigator.clipboard) return;
    navigator.clipboard
      .writeText(contractNo)
      .then(() => {
        setCopiedContractNo(true);
        setTimeout(() => setCopiedContractNo(false), 1600);
      })
      .catch(() => {});
  };

  const loadRoutes = async (preferRouteId?: string) => {
    setLoadingRoutes(true);
    try {
      const [rList, poList] = await Promise.all([
        api.listRoutes(),
        api.listPostOffices(),
      ]);
      setRoutes(rList);
      setPostOffices(poList);
      const nextId =
        preferRouteId && rList.some((r) => r.id === preferRouteId)
          ? preferRouteId
          : selectedRouteId && rList.some((r) => r.id === selectedRouteId)
            ? selectedRouteId
            : (rList[0]?.id ?? null);
      setSelectedRouteId(nextId);
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingRoutes(false);
    }
  };

  useEffect(() => {
    loadRoutes(initialRouteParam);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!selectedRouteId) {
      setHistory(null);
      return;
    }
    let cancelled = false;
    setLoadingHistory(true);
    setEditingRouteName(null);
    api
      .getRouteHistory(selectedRouteId)
      .then((res) => {
        if (!cancelled) setHistory(res);
      })
      .catch((err) => console.error(err))
      .finally(() => {
        if (!cancelled) setLoadingHistory(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedRouteId]);

  const employerOptions = useMemo(
    () => buildEmployerFilterOptions(routes),
    [routes],
  );

  const statusCounts = useMemo(() => {
    let active = 0;
    let expiring = 0;
    let none = 0;
    for (const r of routes) {
      if (!r.active_contract_id) {
        none++;
      } else {
        active++;
        if (r.days_remaining !== null && r.days_remaining <= 90) {
          expiring++;
        }
      }
    }
    return { all: routes.length, active, expiring, none };
  }, [routes]);

  const filteredRoutes = useMemo(() => {
    const q = routeSearch.trim().toLowerCase();
    return routes.filter((r) => {
      if (
        employerFilter !== "ALL" &&
        (r.employer_name ?? "").trim() !== employerFilter
      ) {
        return false;
      }
      if (statusFilter === "ACTIVE" && !r.active_contract_id) return false;
      if (
        statusFilter === "EXPIRING" &&
        (!r.active_contract_id ||
          r.days_remaining === null ||
          r.days_remaining > 90)
      ) {
        return false;
      }
      if (statusFilter === "NONE" && r.active_contract_id) return false;

      if (!q) return true;
      return (
        r.route_code.toLowerCase().includes(q) ||
        r.name.toLowerCase().includes(q) ||
        (r.contract_number ?? "").toLowerCase().includes(q) ||
        (r.employer_name ?? "").toLowerCase().includes(q) ||
        (r.vendor_name ?? "").toLowerCase().includes(q)
      );
    });
  }, [routes, routeSearch, employerFilter, statusFilter]);

  // Keyboard shortcuts: '/' focuses search, Up/Down navigates filtered routes, Esc closes inline editors
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (contractModalMode || drawerContract) return;
      const target = ev.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT");

      if (ev.key === "Escape") {
        if (confirmDeleteContract && !deletingContract) {
          setConfirmDeleteContract(null);
        } else if (confirmDeleteRoute && !deletingRoute) {
          setConfirmDeleteRoute(false);
        } else if (editingRouteName !== null) {
          setEditingRouteName(null);
        } else if (showNewRoute) {
          setShowNewRoute(false);
        }
        return;
      }

      if (isTyping) return;

      if (ev.key === "/") {
        ev.preventDefault();
        searchInputRef.current?.focus();
        return;
      }

      if (
        (ev.key === "ArrowDown" || ev.key === "ArrowUp") &&
        filteredRoutes.length > 0
      ) {
        ev.preventDefault();
        const currentIdx = filteredRoutes.findIndex(
          (r) => r.id === selectedRouteId,
        );
        const delta = ev.key === "ArrowDown" ? 1 : -1;
        const nextIdx =
          currentIdx === -1
            ? 0
            : (currentIdx + delta + filteredRoutes.length) %
              filteredRoutes.length;
        setSelectedRouteId(filteredRoutes[nextIdx].id);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    filteredRoutes,
    selectedRouteId,
    contractModalMode,
    drawerContract,
    confirmDeleteContract,
    deletingContract,
    confirmDeleteRoute,
    deletingRoute,
    editingRouteName,
    showNewRoute,
  ]);

  const selectedRouteSummary = useMemo(
    () => routes.find((r) => r.id === selectedRouteId) ?? null,
    [routes, selectedRouteId],
  );

  const activeContractDetail = useMemo(
    () =>
      history?.contracts.find(
        (c) => c.id === history.active_contract_id || c.status === "ACTIVE",
      ) ?? null,
    [history],
  );

  const handleCreateRoute = async (e: FormEvent) => {
    e.preventDefault();
    setRouteError(null);
    try {
      const created = await api.createRoute({
        route_code: newRouteCode,
        name: newRouteName,
      });
      setNewRouteCode("");
      setNewRouteName("");
      setShowNewRoute(false);
      await loadRoutes(created.id);
      swal.toast({
        icon: "success",
        title: "สร้างเส้นทางขนส่งใหม่เรียบร้อย",
        text: `[${created.route_code}] ${created.name}`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "เพิ่มเส้นทางไม่สำเร็จ";
      setRouteError(msg);
      void swal.error("เพิ่มเส้นทางไม่สำเร็จ", msg);
    }
  };

  const handleSaveRouteName = async () => {
    if (!selectedRouteId || editingRouteName === null) return;
    setRouteError(null);
    const updatedName = editingRouteName;
    try {
      await api.updateRoute(selectedRouteId, { name: updatedName });
      setEditingRouteName(null);
      await loadRoutes(selectedRouteId);
      const h = await api.getRouteHistory(selectedRouteId);
      setHistory(h);
      swal.toast({
        icon: "success",
        title: "บันทึกชื่อเส้นทางเรียบร้อย",
        text: updatedName,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "แก้ไขชื่อเส้นทางไม่สำเร็จ";
      setRouteError(msg);
      void swal.error("แก้ไขชื่อเส้นทางไม่สำเร็จ", msg);
    }
  };

  const refreshSelectedRoute = async () => {
    if (!selectedRouteId) return;
    await loadRoutes(selectedRouteId);
    const h = await api.getRouteHistory(selectedRouteId);
    setHistory(h);
  };

  const handleDeleteRoute = async () => {
    if (!selectedRouteSummary) return;
    const deletedLabel = `[${selectedRouteSummary.route_code}] ${selectedRouteSummary.name}`;
    setDeletingRoute(true);
    setRouteError(null);
    try {
      await api.deleteRoute(selectedRouteSummary.id);
      setConfirmDeleteRoute(false);
      setHistory(null);
      setSelectedRouteId(null);
      await loadRoutes();
      swal.toast({
        icon: "success",
        title: "ลบเส้นทางขนส่งเรียบร้อย",
        text: deletedLabel,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "ลบเส้นทางไม่สำเร็จ";
      setRouteError(msg);
      setConfirmDeleteRoute(false);
      void swal.error("ลบเส้นทางไม่สำเร็จ", msg);
    } finally {
      setDeletingRoute(false);
    }
  };

  const handleDeleteContract = async () => {
    if (!confirmDeleteContract) return;
    const deletedContractNo = confirmDeleteContract.contract_number;
    setDeletingContract(true);
    setRouteError(null);
    try {
      await api.deleteContract(confirmDeleteContract.id);
      if (drawerContract?.id === confirmDeleteContract.id) {
        setDrawerContract(null);
      }
      setConfirmDeleteContract(null);
      await refreshSelectedRoute();
      swal.toast({
        icon: "success",
        title: "ลบสัญญาเรียบร้อย",
        text: `เลขที่สัญญา ${deletedContractNo}`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "ลบสัญญาไม่สำเร็จ";
      setRouteError(msg);
      setConfirmDeleteContract(null);
      void swal.error("ลบสัญญาไม่สำเร็จ", msg);
    } finally {
      setDeletingContract(false);
    }
  };

  const hasActiveFilter =
    routeSearch.trim() !== "" ||
    employerFilter !== "ALL" ||
    statusFilter !== "ALL";

  const resetFilters = () => {
    setRouteSearch("");
    setEmployerFilter("ALL");
    setStatusFilter("ALL");
  };

  return (
    <div style={{ display: "flex", height: "100%", overflow: "hidden" }}>
      {/* Left Master Panel: Swiss Ledger Route List */}
      <div
        style={{
          width: 348,
          flexShrink: 0,
          background: "#FFFFFF",
          borderRight: "1px solid #D6D3CE",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <div
          style={{
            padding: "14px 14px 10px",
            borderBottom: "1px solid #D6D3CE",
            background: "#FFFFFF",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 10,
            }}
          >
            <div>
              <h1 style={{ margin: 0, fontSize: 15.5, fontWeight: 700 }}>
                เส้นทางขนส่ง{" "}
                <span className="mono-num" style={{ color: "#52525B" }}>
                  ({filteredRoutes.length}/{routes.length})
                </span>
              </h1>
            </div>
            {canEdit && (
              <button
                type="button"
                className="bo-btn bo-btn-primary bo-btn-sm"
                onClick={() => setShowNewRoute((v) => !v)}
              >
                <Plus size={14} />
                <span>เพิ่มเส้นทาง</span>
              </button>
            )}
          </div>

          {/* Search Input */}
          <div style={{ position: "relative" }}>
            <Search
              size={14}
              color="#71717A"
              style={{ position: "absolute", left: 10, top: 11 }}
            />
            <input
              ref={searchInputRef}
              className="bo-input"
              style={{ paddingLeft: 30, paddingRight: routeSearch ? 28 : 10 }}
              placeholder="ค้นหารหัส / ชื่อเส้นทาง / สัญญา / คู่ค้า..."
              value={routeSearch}
              onChange={(e) => setRouteSearch(e.target.value)}
            />
            {routeSearch && (
              <button
                type="button"
                onClick={() => setRouteSearch("")}
                title="ล้างคำค้นหา"
                style={{
                  position: "absolute",
                  right: 6,
                  top: 7,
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

          {/* Employer Filter */}
          <div style={{ marginTop: 8 }}>
            <select
              className="bo-select"
              aria-label="กรองเส้นทางตามผู้ว่าจ้าง"
              value={employerFilter}
              onChange={(e) => setEmployerFilter(e.target.value)}
            >
              <option value="ALL">ผู้ว่าจ้าง: ทั้งหมด ({routes.length})</option>
              {employerOptions.map((emp) => (
                <option key={emp.name} value={emp.name}>
                  ผู้ว่าจ้าง: {emp.name} ({emp.count})
                </option>
              ))}
            </select>
          </div>

          {/* Status Quick Filter Tabs */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(4, 1fr)",
              gap: 4,
              marginTop: 8,
            }}
          >
            {(
              [
                { key: "ALL", label: "ทั้งหมด", count: statusCounts.all },
                { key: "ACTIVE", label: "ใช้งาน", count: statusCounts.active },
                {
                  key: "EXPIRING",
                  label: "ใกล้หมด",
                  count: statusCounts.expiring,
                },
                { key: "NONE", label: "ว่าง", count: statusCounts.none },
              ] as const
            ).map((tab) => {
              const active = statusFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  className={`bo-seg-btn ${active ? "is-active" : ""}`}
                  style={{
                    padding: "4px 4px",
                    fontSize: 11,
                    textAlign: "center",
                  }}
                  onClick={() => setStatusFilter(tab.key)}
                >
                  {tab.label}{" "}
                  <span className="mono-num" style={{ opacity: 0.85 }}>
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Inline Create Route Form */}
          {showNewRoute && (
            <form
              onSubmit={handleCreateRoute}
              style={{
                marginTop: 10,
                padding: 10,
                background: "#F7F6F2",
                border: "1px solid #D6D3CE",
                borderTop: "2px solid #C8102E",
                borderRadius: 2,
                display: "flex",
                flexDirection: "column",
                gap: 8,
              }}
            >
              <div style={{ fontSize: 12, fontWeight: 700, color: "#18181B" }}>
                เพิ่มเส้นทางขนส่งใหม่
              </div>
              <input
                className="bo-input mono-num"
                placeholder="รหัสเส้นทาง เช่น 11 หรือ R-N6-01"
                value={newRouteCode}
                onChange={(e) => setNewRouteCode(e.target.value)}
                autoFocus
                required
              />
              <input
                className="bo-input"
                placeholder="ชื่อเส้นทาง เช่น ศป.พิษณุโลก - ปณ.วังทอง"
                value={newRouteName}
                onChange={(e) => setNewRouteName(e.target.value)}
                required
              />
              <div
                style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}
              >
                <button
                  type="button"
                  className="bo-btn bo-btn-sm"
                  onClick={() => setShowNewRoute(false)}
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  className="bo-btn bo-btn-primary bo-btn-sm"
                >
                  บันทึกเส้นทาง
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Scrollable Route List */}
        <div className="bo-scroll" style={{ flex: 1, overflowY: "auto" }}>
          {loadingRoutes ? (
            <div
              style={{
                padding: 14,
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
            >
              {[1, 2, 3, 4, 5].map((i) => (
                <div
                  key={i}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 6,
                    paddingBottom: 10,
                    borderBottom: "1px solid #E7E5E0",
                  }}
                >
                  <div
                    style={{ display: "flex", justifyContent: "space-between" }}
                  >
                    <div
                      className="bo-skeleton"
                      style={{ width: 52, height: 14 }}
                    />
                    <div
                      className="bo-skeleton"
                      style={{ width: 64, height: 14 }}
                    />
                  </div>
                  <div
                    className="bo-skeleton"
                    style={{ width: "85%", height: 16 }}
                  />
                  <div
                    className="bo-skeleton"
                    style={{ width: "60%", height: 12 }}
                  />
                </div>
              ))}
            </div>
          ) : filteredRoutes.length === 0 ? (
            <div
              style={{
                padding: 24,
                textAlign: "center",
                fontSize: 13,
                color: "#71717A",
              }}
            >
              <div>ไม่พบเส้นทางที่ตรงกับเงื่อนไข</div>
              {hasActiveFilter && (
                <button
                  type="button"
                  className="bo-btn bo-btn-sm"
                  style={{ marginTop: 10 }}
                  onClick={resetFilters}
                >
                  ล้างตัวกรองทั้งหมด
                </button>
              )}
            </div>
          ) : (
            filteredRoutes.map((r) => {
              const active = r.id === selectedRouteId;
              const days = r.days_remaining;
              const expiring = days !== null && days <= 90 && days >= 0;
              const expired = days !== null && days < 0;

              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedRouteId(r.id)}
                  className={`bo-route-item ${active ? "is-active" : ""}`}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 8,
                      marginBottom: 3,
                    }}
                  >
                    <span
                      className="mono-num"
                      style={{
                        fontSize: 12,
                        fontWeight: 700,
                        color: active ? "#C8102E" : "#18181B",
                      }}
                    >
                      {r.route_code}
                    </span>
                    {r.active_contract_id ? (
                      expired ? (
                        <span className="badge badge-expired">EXPIRED</span>
                      ) : expiring ? (
                        <span className="badge badge-warn">
                          เหลือ {days} วัน
                        </span>
                      ) : (
                        <span className="badge badge-active">ACTIVE</span>
                      )
                    ) : (
                      <span className="badge badge-replaced">NO CONTRACT</span>
                    )}
                  </div>
                  <div
                    style={{
                      fontSize: 13.5,
                      fontWeight: 600,
                      color: "#18181B",
                      marginBottom: 3,
                      lineHeight: 1.3,
                    }}
                  >
                    {r.name}
                  </div>
                  <div
                    className="mono-num"
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 6,
                      fontSize: 11.5,
                      color: "#52525B",
                    }}
                  >
                    <span
                      style={{
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {r.contract_number
                        ? r.contract_number
                        : "ยังไม่มีสัญญาใช้งาน"}
                    </span>
                    {r.monthly_fee !== null && (
                      <strong style={{ color: "#18181B", flexShrink: 0 }}>
                        ฿{formatMoney(r.monthly_fee)}
                      </strong>
                    )}
                  </div>
                  {r.employer_name && (
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 6,
                        fontSize: 11,
                        color: "#71717A",
                        marginTop: 3,
                      }}
                    >
                      <span
                        style={{
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {r.employer_name}
                        {r.history_count > 1 && (
                          <span className="mono-num">
                            {" "}
                            · {r.history_count} สัญญา
                          </span>
                        )}
                      </span>
                      {r.active_contract_id &&
                        r.stop_count !== undefined &&
                        r.timed_stop_count !== undefined && (
                          <span
                            className="mono-num"
                            title={
                              r.stop_count > 0 &&
                              r.timed_stop_count >= r.stop_count
                                ? `ลงเวลาเข้า-ออกครบ ${r.stop_count} จุด`
                                : "ยังลงตารางเวลาเข้า-ออกไม่ครบ"
                            }
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 3,
                              fontSize: 10,
                              fontWeight: 600,
                              flexShrink: 0,
                              color:
                                r.stop_count > 0 &&
                                r.timed_stop_count >= r.stop_count
                                  ? "#065F46"
                                  : "#991B1B",
                            }}
                          >
                            <Clock size={10} />
                            <span>
                              {r.stop_count > 0 &&
                              r.timed_stop_count >= r.stop_count
                                ? (r.schedule_count ?? 1) > 1
                                  ? `${r.schedule_count} ตาราง · ${r.stop_count} จุด`
                                  : `${r.stop_count} จุด`
                                : (r.schedule_count ?? 1) > 1
                                  ? `${r.schedule_count} ตาราง · รอเวลา`
                                  : "รอเวลา"}
                            </span>
                          </span>
                        )}
                    </div>
                  )}
                </button>
              );
            })
          )}
        </div>

        {/* Keyboard Shortcut Hint Footer */}
        <div
          style={{
            padding: "7px 12px",
            borderTop: "1px solid #D6D3CE",
            background: "#F4F2EC",
            fontSize: 10.5,
            color: "#52525B",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 6,
          }}
        >
          <span
            style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
          >
            <kbd className="bo-kbd">↑</kbd>
            <kbd className="bo-kbd">↓</kbd>
            <span>เลือกเส้นทาง</span>
          </span>
          <span
            style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
          >
            <kbd className="bo-kbd">/</kbd>
            <span>ค้นหา</span>
            <kbd className="bo-kbd">ESC</kbd>
            <span>ยกเลิก</span>
          </span>
        </div>
      </div>

      {/* Right Workspace: Official Ledger Canvas */}
      <div
        className="bo-scroll"
        style={{
          flex: 1,
          overflowY: "auto",
          padding: "20px 24px",
          background: "#F7F6F2",
        }}
      >
        {routeError && (
          <div
            style={{
              marginBottom: 14,
              padding: "10px 14px",
              background: "#FEF2F2",
              border: "1px solid #FCA5A5",
              color: "#991B1B",
              fontSize: 13,
              borderRadius: 2,
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <span>{routeError}</span>
            <button
              type="button"
              onClick={() => setRouteError(null)}
              style={{
                border: "none",
                background: "transparent",
                cursor: "pointer",
                color: "#991B1B",
              }}
            >
              <X size={14} />
            </button>
          </div>
        )}

        {!selectedRouteSummary ? (
          <div
            style={{
              background: "#FFFFFF",
              border: "1px solid #D6D3CE",
              padding: 48,
              textAlign: "center",
              color: "#52525B",
              fontSize: 13.5,
            }}
          >
            เลือกเส้นทางขนส่งจากรายการด้านซ้าย
            เพื่อดูสัญญาปัจจุบันและประวัติสัญญา
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            {/* 1. Unified Route Header + Active Contract Banner (Swiss Grid Ledger) */}
            <section
              style={{
                background: "#FFFFFF",
                border: "1px solid #D6D3CE",
                borderTop: "3px solid #C8102E",
                borderRadius: 2,
                overflow: "hidden",
              }}
            >
              {/* Banner Top Bar */}
              <div
                style={{
                  padding: "14px 18px",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  gap: 16,
                  flexWrap: "wrap",
                  borderBottom: "1px solid #D6D3CE",
                }}
              >
                <div style={{ flex: 1, minWidth: 260 }}>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      flexWrap: "wrap",
                      marginBottom: 4,
                    }}
                  >
                    <span
                      className="mono-num"
                      style={{
                        fontSize: 11.5,
                        fontWeight: 700,
                        color: "#C8102E",
                        letterSpacing: "0.04em",
                      }}
                    >
                      ROUTE {selectedRouteSummary.route_code}
                    </span>
                    {activeContractDetail ? (
                      <span className="badge badge-active">
                        {activeContractDetail.status}
                      </span>
                    ) : (
                      <span className="badge badge-replaced">NO CONTRACT</span>
                    )}
                    {selectedRouteSummary.days_remaining !== null &&
                      selectedRouteSummary.days_remaining <= 90 && (
                        <span className="badge badge-warn">
                          <AlertTriangle size={11} />
                          {selectedRouteSummary.days_remaining >= 0
                            ? `ใกล้หมดสัญญา (${selectedRouteSummary.days_remaining} วัน)`
                            : "เกินกำหนดสัญญา"}
                        </span>
                      )}
                  </div>

                  {editingRouteName !== null ? (
                    <div
                      style={{
                        display: "flex",
                        gap: 6,
                        marginTop: 6,
                        alignItems: "center",
                        maxWidth: 520,
                      }}
                    >
                      <input
                        className="bo-input"
                        value={editingRouteName}
                        onChange={(e) => setEditingRouteName(e.target.value)}
                        autoFocus
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleSaveRouteName();
                        }}
                      />
                      <button
                        type="button"
                        className="bo-btn bo-btn-primary bo-btn-sm"
                        onClick={handleSaveRouteName}
                      >
                        บันทึก
                      </button>
                      <button
                        type="button"
                        className="bo-btn bo-btn-sm"
                        onClick={() => setEditingRouteName(null)}
                      >
                        ยกเลิก
                      </button>
                    </div>
                  ) : (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        flexWrap: "wrap",
                      }}
                    >
                      <h2
                        style={{
                          margin: 0,
                          fontSize: 19,
                          fontWeight: 700,
                          color: "#18181B",
                        }}
                      >
                        {selectedRouteSummary.name}
                      </h2>
                      {canEdit && (
                        <div style={{ display: "inline-flex", gap: 4 }}>
                          <button
                            type="button"
                            className="bo-btn bo-btn-sm"
                            style={{
                              height: 26,
                              padding: "0 8px",
                              fontSize: 11.5,
                            }}
                            onClick={() =>
                              setEditingRouteName(selectedRouteSummary.name)
                            }
                            title="แก้ไขชื่อเส้นทาง"
                          >
                            <Edit3 size={12} />
                            <span>แก้ชื่อ</span>
                          </button>
                          <button
                            type="button"
                            className="bo-btn bo-btn-sm bo-btn-danger"
                            style={{
                              height: 26,
                              padding: "0 8px",
                              fontSize: 11.5,
                            }}
                            onClick={() => setConfirmDeleteRoute(true)}
                            title="ลบเส้นทางนี้"
                          >
                            <Trash2 size={12} />
                            <span>ลบเส้นทาง</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Primary & Contract Actions */}
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  {activeContractDetail?.pdf_url && (
                    <a
                      href={activeContractDetail.pdf_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="bo-btn"
                    >
                      <FileText size={14} />
                      <span>ดูไฟล์ PDF</span>
                    </a>
                  )}
                  {canEdit && activeContractDetail && (
                    <>
                      <button
                        type="button"
                        className="bo-btn"
                        onClick={() => setContractModalMode("edit")}
                      >
                        <Edit3 size={14} />
                        <span>แก้ไขสัญญา</span>
                      </button>
                      <button
                        type="button"
                        className="bo-btn bo-btn-danger"
                        style={{ padding: "0 10px" }}
                        onClick={() =>
                          setConfirmDeleteContract(activeContractDetail)
                        }
                        title="ลบสัญญาปัจจุบัน"
                      >
                        <Trash2 size={14} />
                      </button>
                    </>
                  )}
                  {canEdit && (
                    <button
                      type="button"
                      className="bo-btn bo-btn-primary"
                      onClick={() => setContractModalMode("replace")}
                    >
                      <RefreshCw size={14} />
                      <span>+ ต่อสัญญา / แทนที่สัญญาใหม่</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Active Contract Hairline Ledger Body */}
              {loadingHistory ? (
                <div style={{ padding: 20, fontSize: 13, color: "#71717A" }}>
                  กำลังโหลดรายละเอียดสัญญา...
                </div>
              ) : !activeContractDetail ? (
                <div
                  style={{
                    padding: "22px 18px",
                    fontSize: 13.5,
                    color: "#52525B",
                    background: "#FAF9F6",
                  }}
                >
                  เส้นทางนี้ยังไม่มีสัญญาที่ใช้งานอยู่ — กดปุ่ม{" "}
                  <strong style={{ color: "#18181B" }}>
                    “+ ต่อสัญญา / แทนที่สัญญาใหม่”
                  </strong>{" "}
                  ด้านบนเพื่อบันทึกสัญญาแรก
                </div>
              ) : (
                <>
                  {/* 5-Cell Swiss Grid KPI Ledger */}
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns:
                        "repeat(auto-fit, minmax(175px, 1fr))",
                      gap: 1,
                      background: "#D6D3CE",
                      borderBottom: "1px solid #D6D3CE",
                    }}
                  >
                    <div
                      style={{ background: "#FFFFFF", padding: "12px 14px" }}
                    >
                      <div
                        style={{
                          fontSize: 11,
                          color: "#71717A",
                          fontWeight: 600,
                        }}
                      >
                        เลขที่สัญญา / ประเภท
                      </div>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 6,
                          marginTop: 3,
                        }}
                      >
                        <span
                          className="mono-num"
                          style={{
                            fontSize: 15,
                            fontWeight: 700,
                            color: "#18181B",
                          }}
                        >
                          {activeContractDetail.contract_number}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            handleCopyContractNumber(
                              activeContractDetail.contract_number,
                            )
                          }
                          title="คัดลอกเลขที่สัญญา"
                          style={{
                            border: "1px solid #D6D3CE",
                            background: copiedContractNo
                              ? "#ECFDF5"
                              : "#FAF9F6",
                            color: copiedContractNo ? "#065F46" : "#52525B",
                            borderRadius: 2,
                            padding: "2px 5px",
                            cursor: "pointer",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 3,
                            fontSize: 10.5,
                            fontWeight: 600,
                          }}
                        >
                          {copiedContractNo ? (
                            <>
                              <Check size={11} />
                              <span>คัดลอกแล้ว</span>
                            </>
                          ) : (
                            <Copy size={11} />
                          )}
                        </button>
                      </div>
                      <div
                        style={{
                          fontSize: 11.5,
                          color: "#52525B",
                          marginTop: 2,
                        }}
                      >
                        {activeContractDetail.contract_type === "WITH_CONTRACT"
                          ? "มีสัญญา (WITH_CONTRACT)"
                          : "ไม่มีสัญญา (WITHOUT_CONTRACT)"}
                      </div>
                    </div>

                    <div
                      style={{ background: "#FFFFFF", padding: "12px 14px" }}
                    >
                      <div
                        style={{
                          fontSize: 11,
                          color: "#52525B",
                          fontWeight: 600,
                        }}
                      >
                        คู่ค้า (ผู้รับจ้าง) / ผู้ว่าจ้าง
                      </div>
                      <div
                        style={{
                          fontSize: 13.5,
                          fontWeight: 700,
                          color: "#18181B",
                          marginTop: 3,
                        }}
                      >
                        {activeContractDetail.vendor_name}
                      </div>
                      <div
                        style={{
                          fontSize: 11.5,
                          color: "#52525B",
                          marginTop: 2,
                        }}
                      >
                        ผู้ว่าจ้าง: {activeContractDetail.employer_name}
                      </div>
                    </div>

                    <div
                      style={{ background: "#FFFFFF", padding: "12px 14px" }}
                    >
                      <div
                        style={{
                          fontSize: 11,
                          color: "#71717A",
                          fontWeight: 600,
                        }}
                      >
                        ระยะเวลาสัญญา
                      </div>
                      <div
                        className="mono-num"
                        style={{
                          fontSize: 14.5,
                          fontWeight: 700,
                          color: "#18181B",
                          marginTop: 3,
                        }}
                      >
                        {activeContractDetail.duration_years} ปี{" "}
                        {activeContractDetail.duration_months} เดือน (
                        {activeContractDetail.total_months} ด.)
                      </div>
                      <div
                        className="mono-num"
                        style={{
                          fontSize: 11.5,
                          color: "#52525B",
                          marginTop: 2,
                        }}
                      >
                        {formatDateThaiShort(activeContractDetail.start_date)} –{" "}
                        {formatDateThaiShort(activeContractDetail.end_date)}
                      </div>
                      {(() => {
                        const startMs = Date.parse(
                          `${activeContractDetail.start_date}T00:00:00Z`,
                        );
                        const endMs = Date.parse(
                          `${activeContractDetail.end_date}T00:00:00Z`,
                        );
                        const nowMs = Date.now();
                        if (
                          !Number.isFinite(startMs) ||
                          !Number.isFinite(endMs) ||
                          endMs <= startMs
                        ) {
                          return null;
                        }
                        const pct = Math.max(
                          0,
                          Math.min(
                            100,
                            ((nowMs - startMs) / (endMs - startMs)) * 100,
                          ),
                        );
                        const days = selectedRouteSummary.days_remaining;
                        const fill =
                          days !== null && days < 0
                            ? "#C8102E"
                            : days !== null && days <= 90
                              ? "#D97706"
                              : "#065F46";
                        return (
                          <div
                            className="bo-progress-track"
                            title={`ใช้ระยะเวลาไปแล้ว ${Math.round(pct)}%`}
                          >
                            <div
                              className="bo-progress-fill"
                              style={{ width: `${pct}%`, background: fill }}
                            />
                          </div>
                        );
                      })()}
                    </div>

                    <div
                      style={{ background: "#FFFFFF", padding: "12px 14px" }}
                    >
                      <div
                        style={{
                          fontSize: 11,
                          color: "#52525B",
                          fontWeight: 600,
                        }}
                      >
                        ค่าจ้าง/เดือน & รวมตลอดสัญญา
                      </div>
                      <div
                        className="mono-num"
                        style={{
                          fontSize: 14.5,
                          fontWeight: 700,
                          color: "#18181B",
                          marginTop: 3,
                        }}
                      >
                        ฿{formatMoney(activeContractDetail.monthly_fee)}
                      </div>
                      <div
                        className="mono-num"
                        style={{
                          fontSize: 12,
                          fontWeight: 700,
                          color: "#C8102E",
                          marginTop: 2,
                        }}
                      >
                        รวม ฿
                        {formatMoney(activeContractDetail.total_contract_fee)}
                      </div>
                    </div>

                    <div
                      style={{ background: "#FFFFFF", padding: "12px 14px" }}
                    >
                      <div
                        style={{
                          fontSize: 11,
                          color: "#52525B",
                          fontWeight: 600,
                        }}
                      >
                        ยานพาหนะ & ระยะทาง
                      </div>
                      <div
                        className="mono-num"
                        style={{
                          fontSize: 14,
                          fontWeight: 700,
                          color: "#18181B",
                          marginTop: 3,
                        }}
                      >
                        {activeContractDetail.vehicle_count} คัน ·{" "}
                        {formatNumber(activeContractDetail.daily_distance_km)}{" "}
                        กม./วัน
                      </div>
                      <div
                        className="mono-num"
                        style={{
                          fontSize: 11.5,
                          color: "#52525B",
                          marginTop: 2,
                        }}
                      >
                        {formatNumber(activeContractDetail.monthly_distance_km)}{" "}
                        กม./เดือน (×30)
                      </div>
                    </div>
                  </div>

                  {/* Vehicles Strip */}
                  {activeContractDetail.vehicles.length > 0 && (
                    <div
                      style={{
                        padding: "10px 18px",
                        borderBottom: "1px solid #E4E4E7",
                        background: "#FAF9F6",
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        flexWrap: "wrap",
                      }}
                    >
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 5,
                          fontSize: 12,
                          fontWeight: 700,
                          color: "#18181B",
                        }}
                      >
                        <Truck size={14} color="#C8102E" />
                        <span>ทะเบียนรถประจำสัญญา:</span>
                      </span>
                      {activeContractDetail.vehicles.map((v, idx) => (
                        <span
                          key={v.id ?? idx}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                            padding: "3px 8px",
                            background: "#FFFFFF",
                            border: "1px solid #D6D3CE",
                            borderRadius: 2,
                            fontSize: 12,
                          }}
                        >
                          <strong
                            className="mono-num"
                            style={{ color: "#18181B" }}
                          >
                            {v.license_plate}
                          </strong>
                          {v.vehicle_type && (
                            <span style={{ color: "#52525B", fontSize: 11.5 }}>
                              ({v.vehicle_type})
                            </span>
                          )}
                          {(v.cargo_volume_m3 != null ||
                            v.fuel_consumption_km_per_l != null) && (
                            <span
                              className="mono-num"
                              style={{
                                color: "#71717A",
                                fontSize: 11,
                                borderLeft: "1px solid #D6D3CE",
                                paddingLeft: 6,
                              }}
                            >
                              {v.cargo_volume_m3 != null
                                ? `${Number(v.cargo_volume_m3).toFixed(2)} ลบ.ม.`
                                : ""}
                              {v.cargo_volume_m3 != null &&
                              v.fuel_consumption_km_per_l != null
                                ? " · "
                                : ""}
                              {v.fuel_consumption_km_per_l != null
                                ? `${Number(v.fuel_consumption_km_per_l)} กม./ลิตร`
                                : ""}
                            </span>
                          )}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Active Schedule Ledger (Side-by-side Outbound / Inbound) */}
                  {activeContractDetail.stops.length > 0 ? (
                    <div style={{ padding: "12px 18px 16px" }}>
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          marginBottom: 10,
                          gap: 8,
                          flexWrap: "wrap",
                        }}
                      >
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                            fontSize: 13,
                            fontWeight: 700,
                            color: "#18181B",
                          }}
                        >
                          <Clock size={14} color="#C8102E" />
                          <span>
                            ตารางจุดจอดและเวลาเข้า–ออก
                            {(() => {
                              const count = new Set(
                                activeContractDetail.stops.map(
                                  (s) => s.schedule_no ?? 1,
                                ),
                              ).size;
                              return count > 1 ? ` (${count} ตาราง)` : "";
                            })()}
                          </span>
                        </span>
                        <div
                          style={{
                            display: "flex",
                            gap: 4,
                            flexWrap: "wrap",
                            alignItems: "center",
                          }}
                        >
                          <button
                            type="button"
                            className="bo-btn bo-btn-sm"
                            onClick={() =>
                              printContractTimetable(activeContractDetail)
                            }
                            title="พิมพ์ใบตารางเวลาเดินรถขนาด A4"
                            style={{ marginRight: 4 }}
                          >
                            <Printer size={13} />
                            <span>พิมพ์ใบตาราง A4</span>
                          </button>
                          {(
                            [
                              { key: "BOTH", label: "เทียบ ไป–กลับ" },
                              { key: "OUTBOUND", label: "เที่ยวไป" },
                              { key: "INBOUND", label: "เที่ยวกลับ" },
                            ] as const
                          ).map((tab) => (
                            <button
                              key={tab.key}
                              type="button"
                              className={`bo-seg-btn ${
                                scheduleView === tab.key ? "is-active-red" : ""
                              }`}
                              onClick={() => setScheduleView(tab.key)}
                            >
                              {tab.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <ScheduleStopsTable
                        stops={activeContractDetail.stops}
                        view={scheduleView}
                      />
                    </div>
                  ) : (
                    <div
                      style={{
                        padding: "12px 18px",
                        background: "#FAF9F6",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 10,
                        flexWrap: "wrap",
                      }}
                    >
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                          fontSize: 12.5,
                          color: "#71717A",
                        }}
                      >
                        <Clock size={14} color="#A1A1AA" />
                        <span>
                          ยังไม่ได้เพิ่มตารางจุดจอดและเวลาเข้า–ออกสำหรับสัญญานี้
                        </span>
                      </span>
                      {canEdit && (
                        <button
                          type="button"
                          className="bo-btn bo-btn-sm"
                          onClick={() => setContractModalMode("edit")}
                        >
                          <Plus size={13} />
                          <span>เพิ่มตารางเวลาเข้า–ออก</span>
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}
            </section>

            {/* 2. Contract Career History Table (Football Manager Style) */}
            <section
              style={{
                background: "#FFFFFF",
                border: "1px solid #D6D3CE",
                borderRadius: 2,
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  padding: "12px 18px",
                  borderBottom: "1px solid #D6D3CE",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  background: "#FAF9F6",
                  gap: 12,
                  flexWrap: "wrap",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <History size={15} color="#C8102E" />
                  <span
                    style={{ fontSize: 14, fontWeight: 700, color: "#18181B" }}
                  >
                    ประวัติสัญญาประจำเส้นทาง
                  </span>
                </div>
                <span style={{ fontSize: 12, color: "#52525B" }}>
                  คลิกที่แถวสัญญาเพื่อเปิดดูรายละเอียดทะเบียนรถและจุดจอด
                  (Read-only)
                </span>
              </div>

              <div style={{ overflowX: "auto" }}>
                <table
                  style={{
                    width: "100%",
                    borderCollapse: "collapse",
                    fontSize: 13,
                  }}
                >
                  <thead>
                    <tr
                      style={{
                        background: "#F7F6F2",
                        borderBottom: "1px solid #D6D3CE",
                        textAlign: "left",
                        fontSize: 11.5,
                        color: "#52525B",
                      }}
                    >
                      <th style={{ padding: "9px 12px" }}>
                        ช่วงเวลา (start–end)
                      </th>
                      <th style={{ padding: "9px 12px" }}>เลขที่สัญญา</th>
                      <th style={{ padding: "9px 12px" }}>คู่ค้า</th>
                      <th style={{ padding: "9px 12px" }}>ระยะเวลา</th>
                      <th style={{ padding: "9px 12px", textAlign: "right" }}>
                        ค่าจ้าง/เดือน
                      </th>
                      <th style={{ padding: "9px 12px", textAlign: "right" }}>
                        รวมตลอดสัญญา
                      </th>
                      <th style={{ padding: "9px 12px", textAlign: "center" }}>
                        รถ (คัน)
                      </th>
                      <th style={{ padding: "9px 12px" }}>สถานะ</th>
                      <th style={{ padding: "9px 12px" }}>ไฟล์</th>
                      {canEdit && (
                        <th style={{ padding: "9px 12px", textAlign: "right" }}>
                          จัดการ
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {!history || history.contracts.length === 0 ? (
                      <tr>
                        <td
                          colSpan={canEdit ? 10 : 9}
                          style={{
                            padding: 28,
                            textAlign: "center",
                            color: "#71717A",
                          }}
                        >
                          ยังไม่มีประวัติสัญญาในเส้นทางนี้
                        </td>
                      </tr>
                    ) : (
                      <>
                        {history.contracts.map((c) => {
                          const isCurrent = c.status === "ACTIVE";
                          return (
                            <tr
                              key={c.id}
                              onClick={() => setDrawerContract(c)}
                              className={`bo-ledger-row ${
                                isCurrent ? "is-active-contract" : ""
                              }`}
                            >
                              <td
                                className="mono-num"
                                style={{
                                  padding: "10px 12px",
                                  whiteSpace: "nowrap",
                                  borderLeft: isCurrent
                                    ? "3px solid #C8102E"
                                    : "3px solid transparent",
                                }}
                              >
                                {formatDateThaiShort(c.start_date)} –{" "}
                                {formatDateThaiShort(c.end_date)}
                              </td>
                              <td
                                className="mono-num"
                                style={{
                                  padding: "10px 12px",
                                  fontWeight: 700,
                                  color: "#18181B",
                                }}
                              >
                                {c.contract_number}
                              </td>
                              <td style={{ padding: "10px 12px" }}>
                                {c.vendor_name}
                              </td>
                              <td
                                className="mono-num"
                                style={{
                                  padding: "10px 12px",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {c.duration_years}ป. {c.duration_months}ด. (
                                {c.total_months} ด.)
                              </td>
                              <td
                                className="mono-num"
                                style={{
                                  padding: "10px 12px",
                                  textAlign: "right",
                                }}
                              >
                                ฿{formatMoney(c.monthly_fee)}
                              </td>
                              <td
                                className="mono-num"
                                style={{
                                  padding: "10px 12px",
                                  textAlign: "right",
                                  fontWeight: 700,
                                  color: isCurrent ? "#C8102E" : "#18181B",
                                }}
                              >
                                ฿{formatMoney(c.total_contract_fee)}
                              </td>
                              <td
                                className="mono-num"
                                style={{
                                  padding: "10px 12px",
                                  textAlign: "center",
                                }}
                              >
                                {c.vehicle_count}
                              </td>
                              <td style={{ padding: "10px 12px" }}>
                                <span
                                  className={`badge ${
                                    c.status === "ACTIVE"
                                      ? "badge-active"
                                      : c.status === "DRAFT"
                                        ? "badge-draft"
                                        : "badge-replaced"
                                  }`}
                                >
                                  {c.status}
                                </span>
                              </td>
                              <td
                                style={{ padding: "10px 12px" }}
                                onClick={(e) => e.stopPropagation()}
                              >
                                {c.pdf_url ? (
                                  <a
                                    href={c.pdf_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="bo-btn bo-btn-sm"
                                  >
                                    <FileText size={13} />
                                    <span>PDF</span>
                                  </a>
                                ) : (
                                  <span style={{ color: "#A1A1AA" }}>-</span>
                                )}
                              </td>
                              {canEdit && (
                                <td
                                  style={{
                                    padding: "10px 12px",
                                    textAlign: "right",
                                  }}
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  {c.status === "REPLACED" ||
                                  c.status === "EXPIRED" ? (
                                    <span
                                      title="สัญญาประวัติถูกล็อกเป็นแบบอ่านอย่างเดียว (Read-only)"
                                      style={{
                                        display: "inline-flex",
                                        alignItems: "center",
                                        gap: 4,
                                        fontSize: 11,
                                        color: "#71717A",
                                      }}
                                    >
                                      <Lock size={12} />
                                      <span>ล็อก</span>
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      className="bo-btn bo-btn-sm bo-btn-danger"
                                      style={{ padding: "0 8px" }}
                                      title="ลบสัญญานี้"
                                      onClick={() =>
                                        setConfirmDeleteContract(c)
                                      }
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  )}
                                </td>
                              )}
                            </tr>
                          );
                        })}

                        {/* Career Total Summary Row */}
                        <tr
                          style={{
                            background: "#18181B",
                            color: "#FFFFFF",
                            fontWeight: 700,
                          }}
                        >
                          <td colSpan={3} style={{ padding: "11px 12px" }}>
                            CAREER TOTAL SUMMARY (รวม{" "}
                            {history.career_summary.total_contracts}{" "}
                            สัญญาตลอดประวัติเส้นทาง)
                          </td>
                          <td
                            className="mono-num"
                            style={{ padding: "11px 12px" }}
                          >
                            {history.career_summary.total_months} เดือน
                          </td>
                          <td
                            style={{ padding: "11px 12px", textAlign: "right" }}
                          >
                            -
                          </td>
                          <td
                            className="mono-num"
                            style={{
                              padding: "11px 12px",
                              textAlign: "right",
                              color: "#FCD34D",
                            }}
                          >
                            ฿{formatMoney(history.career_summary.total_budget)}
                          </td>
                          <td
                            colSpan={canEdit ? 4 : 3}
                            style={{ padding: "11px 12px" }}
                          />
                        </tr>
                      </>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}
      </div>

      {/* Add / Replace / Edit Contract Form Modal */}
      {contractModalMode && selectedRouteSummary && (
        <ContractFormModal
          mode={contractModalMode}
          routeId={selectedRouteSummary.id}
          routeCode={selectedRouteSummary.route_code}
          routeName={selectedRouteSummary.name}
          postOffices={postOffices}
          initialContract={activeContractDetail}
          onClose={() => setContractModalMode(null)}
          onSaved={async (saved) => {
            const wasReplace = contractModalMode === "replace";
            setContractModalMode(null);
            await refreshSelectedRoute();
            swal.toast({
              icon: "success",
              title: wasReplace
                ? "บันทึกและใช้งานสัญญาใหม่เรียบร้อย"
                : "อัปเดตข้อมูลสัญญาเรียบร้อย",
              text: `เลขที่สัญญา ${saved.contract_number}`,
            });
          }}
        />
      )}

      {/* Read-only Historical Contract Drawer */}
      <ContractHistoryDrawer
        contract={drawerContract}
        onClose={() => setDrawerContract(null)}
      />

      {/* Confirm Delete Route Modal */}
      {confirmDeleteRoute && selectedRouteSummary && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 65,
            background: "rgba(24, 24, 27, 0.5)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
          onClick={() => !deletingRoute && setConfirmDeleteRoute(false)}
        >
          <div
            style={{
              width: "min(440px, 100%)",
              background: "#FFFFFF",
              border: "1px solid #D6D3CE",
              borderTop: "3px solid #C8102E",
              borderRadius: 2,
              padding: 20,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ margin: "0 0 8px", fontSize: 16, fontWeight: 700 }}>
              ยืนยันการลบเส้นทางขนส่ง
            </h3>
            <p
              style={{
                margin: "0 0 12px",
                fontSize: 13.5,
                color: "#52525B",
                lineHeight: 1.5,
              }}
            >
              ต้องการลบเส้นทาง{" "}
              <strong className="mono-num" style={{ color: "#18181B" }}>
                {selectedRouteSummary.route_code}
              </strong>{" "}
              ({selectedRouteSummary.name}) ใช่หรือไม่?
            </p>
            {selectedRouteSummary.history_count > 0 && (
              <div
                style={{
                  marginBottom: 14,
                  padding: "9px 12px",
                  background: "#FEF2F2",
                  border: "1px solid #FCA5A5",
                  color: "#991B1B",
                  fontSize: 12.5,
                  borderRadius: 2,
                }}
              >
                คำเตือน: การลบเส้นทางนี้จะลบข้อมูลสัญญา ประวัติสัญญา ทะเบียนรถ
                จุดจอด และไฟล์ PDF ของเส้นทางนี้ทั้งหมด (จำนวน{" "}
                <strong className="mono-num">
                  {selectedRouteSummary.history_count}
                </strong>{" "}
                สัญญา) อย่างถาวร
              </div>
            )}
            <div
              style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}
            >
              <button
                type="button"
                className="bo-btn"
                disabled={deletingRoute}
                onClick={() => setConfirmDeleteRoute(false)}
              >
                ยกเลิก
              </button>
              <button
                type="button"
                className="bo-btn bo-btn-primary"
                disabled={deletingRoute}
                onClick={handleDeleteRoute}
              >
                <Trash2 size={14} />
                <span>{deletingRoute ? "กำลังลบ..." : "ยืนยันลบเส้นทาง"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete Contract Modal */}
      {confirmDeleteContract && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 66,
            background: "rgba(24, 24, 27, 0.5)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
          onClick={() => !deletingContract && setConfirmDeleteContract(null)}
        >
          <div
            style={{
              width: "min(440px, 100%)",
              background: "#FFFFFF",
              border: "1px solid #D6D3CE",
              borderTop: "3px solid #C8102E",
              borderRadius: 2,
              padding: 20,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ margin: "0 0 8px", fontSize: 16, fontWeight: 700 }}>
              ยืนยันการลบสัญญาขนส่ง
            </h3>
            <p
              style={{
                margin: "0 0 12px",
                fontSize: 13.5,
                color: "#52525B",
                lineHeight: 1.5,
              }}
            >
              ต้องการลบสัญญาเลขที่{" "}
              <strong className="mono-num" style={{ color: "#18181B" }}>
                {confirmDeleteContract.contract_number}
              </strong>{" "}
              ({confirmDeleteContract.vendor_name}) ใช่หรือไม่?
            </p>
            <div
              style={{
                marginBottom: 14,
                padding: "9px 12px",
                background: "#FEF2F2",
                border: "1px solid #FCA5A5",
                color: "#991B1B",
                fontSize: 12.5,
                borderRadius: 2,
              }}
            >
              ข้อมูลทะเบียนรถ ตารางจุดจอด และไฟล์ PDF
              ของสัญญานี้จะถูกลบอย่างถาวร
              {confirmDeleteContract.status === "ACTIVE" &&
                " (เส้นทางนี้จะไม่มีสัญญาที่ใช้งานอยู่จนกว่าจะเพิ่มหรือต่อสัญญาใหม่)"}
            </div>
            <div
              style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}
            >
              <button
                type="button"
                className="bo-btn"
                disabled={deletingContract}
                onClick={() => setConfirmDeleteContract(null)}
              >
                ยกเลิก
              </button>
              <button
                type="button"
                className="bo-btn bo-btn-primary"
                disabled={deletingContract}
                onClick={handleDeleteContract}
              >
                <Trash2 size={14} />
                <span>{deletingContract ? "กำลังลบ..." : "ยืนยันลบสัญญา"}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
