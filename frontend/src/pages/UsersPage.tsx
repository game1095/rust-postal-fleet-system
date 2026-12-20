import { useEffect, useState, type FormEvent } from "react";
import { KeyRound, LogOut, Monitor, Plus, RefreshCw, Shield, Trash2, Users, X } from "lucide-react";
import { api } from "../api";
import { swal } from "../utils/swal";
import type { ActiveSessionItem, AuthUser, UserAccount, UserRole } from "../types";

function summarizeUserAgent(ua: string | null): string {
  if (!ua) return "-";
  const browser = ua.includes("Edg/")
    ? "Edge"
    : ua.includes("Chrome/")
      ? "Chrome"
      : ua.includes("Firefox/")
        ? "Firefox"
        : ua.includes("Safari/")
          ? "Safari"
          : "Browser";
  const os = ua.includes("Windows")
    ? "Windows"
    : ua.includes("Mac OS")
      ? "macOS"
      : ua.includes("Android")
        ? "Android"
        : ua.includes("iPhone") || ua.includes("iPad")
          ? "iOS"
          : ua.includes("Linux")
            ? "Linux"
            : "";
  return os ? `${browser} · ${os}` : browser;
}

interface Props {
  user: AuthUser;
}

export function UsersPage({ user }: Props) {
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create form
  const [newUsername, setNewUsername] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState<UserRole>("OPERATOR");
  const [creating, setCreating] = useState(false);

  // Edit / Reset password modal
  const [editingUser, setEditingUser] = useState<UserAccount | null>(null);
  const [editRole, setEditRole] = useState<UserRole>("OPERATOR");
  const [editPassword, setEditPassword] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  // Delete confirm modal
  const [deletingUser, setDeletingUser] = useState<UserAccount | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Active sessions governance
  const [sessions, setSessions] = useState<ActiveSessionItem[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [revokingKey, setRevokingKey] = useState<string | null>(null);

  const loadSessions = async () => {
    setLoadingSessions(true);
    try {
      const list = await api.listActiveSessions();
      setSessions(list);
    } catch {
      // Keep error non-blocking
    } finally {
      setLoadingSessions(false);
    }
  };

  const loadUsers = async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.listUsers();
      setUsers(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "โหลดรายชื่อผู้ใช้ไม่สำเร็จ");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user.role === "ADMIN") {
      loadUsers();
      loadSessions();
    } else {
      setLoading(false);
      setLoadingSessions(false);
    }
  }, [user.role]);

  if (user.role !== "ADMIN") {
    return (
      <div style={{ padding: 28, background: "#F7F6F2", minHeight: "100%" }}>
        <div
          style={{
            background: "#FFFFFF",
            border: "1px solid #D6D3CE",
            borderTop: "3px solid #C8102E",
            padding: 24,
            maxWidth: 520,
          }}
        >
          <h2 style={{ margin: "0 0 8px", fontSize: 17 }}>จำกัดสิทธิ์เฉพาะผู้ดูแลระบบ (ADMIN)</h2>
          <p style={{ margin: 0, fontSize: 13.5, color: "#52525B" }}>
            บัญชีของคุณมีสิทธิ์ <strong className="mono-num">{user.role}</strong> ไม่สามารถจัดการบัญชีผู้ใช้รายอื่นได้
            (สามารถเปลี่ยนรหัสผ่านของตนเองได้จากปุ่มด้านซ้ายล่างของเมนู)
          </p>
        </div>
      </div>
    );
  }

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setCreating(true);
    try {
      const created = await api.createUser({
        username: newUsername.trim(),
        password: newPassword,
        role: newRole,
      });
      setNewUsername("");
      setNewPassword("");
      setNewRole("OPERATOR");
      setNotice(`สร้างบัญชีผู้ใช้ ${created.username} (${created.role}) เรียบร้อยแล้ว`);
      swal.toast({
        icon: "success",
        title: "สร้างบัญชีผู้ใช้เรียบร้อย",
        text: `${created.username} (${created.role})`,
      });
      await loadUsers();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "สร้างบัญชีผู้ใช้ไม่สำเร็จ";
      setError(msg);
      void swal.error("สร้างบัญชีผู้ใช้ไม่สำเร็จ", msg);
    } finally {
      setCreating(false);
    }
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setError(null);
    setNotice(null);
    setSavingEdit(true);
    const targetUsername = editingUser.username;
    const resetPw = Boolean(editPassword.trim());
    try {
      await api.updateUser(editingUser.id, {
        role: editRole,
        password: editPassword.trim() || undefined,
      });
      const msg = `อัปเดตบัญชี ${targetUsername} เรียบร้อย${
        resetPw ? " (รีเซ็ตรหัสผ่านและบังคับเข้าสู่ระบบใหม่แล้ว)" : ""
      }`;
      setNotice(msg);
      swal.toast({
        icon: "success",
        title: "อัปเดตบัญชีผู้ใช้เรียบร้อย",
        text: resetPw
          ? `${targetUsername} — รีเซ็ตรหัสผ่านใหม่แล้ว`
          : `${targetUsername} (${editRole})`,
      });
      setEditingUser(null);
      setEditPassword("");
      await loadUsers();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "อัปเดตบัญชีไม่สำเร็จ";
      setError(msg);
      void swal.error("อัปเดตบัญชีไม่สำเร็จ", msg);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async () => {
    if (!deletingUser) return;
    const targetUsername = deletingUser.username;
    setDeleting(true);
    setError(null);
    setNotice(null);
    try {
      await api.deleteUser(deletingUser.id);
      setNotice(`ลบบัญชีผู้ใช้ ${targetUsername} ออกจากระบบแล้ว`);
      swal.toast({
        icon: "success",
        title: "ลบบัญชีผู้ใช้เรียบร้อย",
        text: targetUsername,
      });
      setDeletingUser(null);
      await loadUsers();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "ลบบัญชีไม่สำเร็จ";
      setError(msg);
      setDeletingUser(null);
      void swal.error("ลบบัญชีไม่สำเร็จ", msg);
    } finally {
      setDeleting(false);
    }
  };

  const handleRevokeSession = async (s: ActiveSessionItem) => {
    const res = await swal.confirm({
      icon: "warning",
      eyebrow: "SESSION GOVERNANCE",
      title: `บังคับออกจากระบบบัญชี ${s.username}?`,
      text: s.is_current
        ? "นี่คือเซสชันปัจจุบันของคุณ หากยกเลิกคุณจะต้องเข้าสู่ระบบใหม่อีกครั้ง"
        : "อุปกรณ์/เบราว์เซอร์ที่ถือเซสชันนี้จะถูกตัดสิทธิ์เข้าถึง Backoffice ทันที",
      detail: `IP: ${s.client_ip ?? "-"} · ${summarizeUserAgent(s.user_agent)}`,
      confirmButtonText: "บังคับออกจากระบบ",
      cancelButtonText: "ยกเลิก",
      danger: true,
    });
    if (!res.isConfirmed) return;

    setRevokingKey(s.session_key);
    try {
      await api.revokeSession(s.session_key);
      swal.toast({
        icon: "success",
        title: "ยกเลิกเซสชันเรียบร้อยแล้ว",
        text: `${s.username} (${s.client_ip ?? "-"})`,
      });
      await loadSessions();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "ยกเลิกเซสชันไม่สำเร็จ";
      setError(msg);
      void swal.error("ยกเลิกเซสชันไม่สำเร็จ", msg);
    } finally {
      setRevokingKey(null);
    }
  };

  const formatDateTime = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString("th-TH", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  return (
    <div style={{ padding: "20px 24px", background: "#F7F6F2", minHeight: "100%" }}>
      <div style={{ marginBottom: 16 }}>
        <div
          className="mono-num"
          style={{
            fontSize: 11,
            fontWeight: 700,
            color: "#C8102E",
            letterSpacing: "0.06em",
          }}
        >
          ACCESS CONTROL &amp; USER DIRECTORY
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
          <Users size={20} color="#C8102E" />
          <span>จัดการผู้ใช้งานและสิทธิ์ระบบ (User Management)</span>
        </h1>
      </div>

      {error && (
        <div
          style={{
            marginBottom: 12,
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
      {notice && (
        <div
          style={{
            marginBottom: 12,
            padding: "10px 14px",
            background: "#ECFDF5",
            border: "1px solid #A7F3D0",
            color: "#065F46",
            fontSize: 13,
            borderRadius: 2,
          }}
        >
          {notice}
        </div>
      )}

      {/* Create New User Form */}
      <form
        onSubmit={handleCreate}
        style={{
          background: "#FFFFFF",
          border: "1px solid #D6D3CE",
          borderTop: "3px solid #C8102E",
          padding: 16,
          marginBottom: 16,
        }}
      >
        <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 10 }}>
          เพิ่มบัญชีผู้ใช้งานใหม่
        </div>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
            gap: 10,
            alignItems: "end",
          }}
        >
          <div>
            <label style={{ display: "block", fontSize: 11.5, color: "#52525B", marginBottom: 4 }}>
              ชื่อผู้ใช้ (Username) *
            </label>
            <input
              className="bo-input mono-num"
              placeholder="เช่น operator_plk"
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              minLength={3}
              maxLength={100}
              required
            />
          </div>
          <div>
            <label style={{ display: "block", fontSize: 11.5, color: "#52525B", marginBottom: 4 }}>
              รหัสผ่านเริ่มต้น (อย่างน้อย 8 ตัวอักษร) *
            </label>
            <input
              type="password"
              className="bo-input"
              placeholder="อย่างน้อย 8 ตัวอักษร"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              minLength={8}
              maxLength={128}
              required
            />
          </div>
          <div>
            <label style={{ display: "block", fontSize: 11.5, color: "#52525B", marginBottom: 4 }}>
              สิทธิ์การใช้งาน (Role) *
            </label>
            <select
              className="bo-select"
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as UserRole)}
            >
              <option value="ADMIN">ADMIN (ดูแลระบบทั้งหมด + จัดการผู้ใช้)</option>
              <option value="OPERATOR">OPERATOR (เพิ่ม/แก้ไขเส้นทาง สัญญา และที่ทำการ)</option>
              <option value="VIEWER">VIEWER (ดูข้อมูลและส่งออกรายงานอย่างเดียว)</option>
            </select>
          </div>
          <button
            type="submit"
            className="bo-btn bo-btn-primary"
            disabled={creating}
          >
            <Plus size={15} />
            <span>{creating ? "กำลังสร้าง..." : "สร้างบัญชีผู้ใช้"}</span>
          </button>
        </div>
      </form>

      {/* Users Ledger Table */}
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
            fontSize: 12.5,
            color: "#52525B",
            display: "flex",
            justifyContent: "space-between",
          }}
        >
          <span>
            บัญชีผู้ใช้ทั้งหมด{" "}
            <strong className="mono-num" style={{ color: "#18181B" }}>
              {users.length}
            </strong>{" "}
            บัญชี
          </span>
          <span>รหัสผ่านเข้ารหัสด้วย Argon2id</span>
        </div>

        <div className="bo-scroll" style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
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
                <th style={{ padding: "9px 12px" }}>ชื่อผู้ใช้</th>
                <th style={{ padding: "9px 12px" }}>สิทธิ์ (Role)</th>
                <th style={{ padding: "9px 12px" }}>วันที่สร้าง</th>
                <th style={{ padding: "9px 12px" }}>อัปเดตล่าสุด</th>
                <th style={{ padding: "9px 12px", textAlign: "right" }}>จัดการ</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={5} style={{ padding: 24, textAlign: "center", color: "#71717A" }}>
                    กำลังโหลดรายชื่อผู้ใช้...
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const isSelf = u.id === user.id;
                  return (
                    <tr key={u.id} className="bo-ledger-row" style={{ cursor: "default" }}>
                      <td className="mono-num" style={{ padding: "10px 12px", fontWeight: 700 }}>
                        {u.username}{" "}
                        {isSelf && (
                          <span
                            style={{
                              fontSize: 10,
                              padding: "1px 5px",
                              background: "#F4F4F5",
                              border: "1px solid #D4D4D8",
                              borderRadius: 2,
                              color: "#52525B",
                              marginLeft: 4,
                            }}
                          >
                            YOU
                          </span>
                        )}
                      </td>
                      <td style={{ padding: "10px 12px" }}>
                        <span
                          className={`badge ${
                            u.role === "ADMIN"
                              ? "badge-expired"
                              : u.role === "OPERATOR"
                              ? "badge-warn"
                              : "badge-replaced"
                          }`}
                        >
                          <Shield size={10} />
                          {u.role}
                        </span>
                      </td>
                      <td className="mono-num" style={{ padding: "10px 12px", fontSize: 12, color: "#52525B" }}>
                        {formatDateTime(u.created_at)}
                      </td>
                      <td className="mono-num" style={{ padding: "10px 12px", fontSize: 12, color: "#52525B" }}>
                        {formatDateTime(u.updated_at)}
                      </td>
                      <td style={{ padding: "10px 12px", textAlign: "right", whiteSpace: "nowrap" }}>
                        <div style={{ display: "inline-flex", gap: 6 }}>
                          <button
                            type="button"
                            className="bo-btn bo-btn-sm"
                            onClick={() => {
                              setEditingUser(u);
                              setEditRole(u.role);
                              setEditPassword("");
                            }}
                          >
                            <KeyRound size={12} />
                            <span>แก้สิทธิ์ / รีเซ็ตรหัส</span>
                          </button>
                          <button
                            type="button"
                            className="bo-icon-btn is-danger"
                            disabled={isSelf}
                            title={isSelf ? "ไม่สามารถลบบัญชีของตนเองได้" : "ลบบัญชีผู้ใช้"}
                            onClick={() => setDeletingUser(u)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Active Sessions Governance Table */}
      <div
        style={{
          marginTop: 18,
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
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Monitor size={15} color="#18181B" />
            <span style={{ fontSize: 13, fontWeight: 700, color: "#18181B" }}>
              เซสชันที่กำลังออนไลน์อยู่ในระบบ ({sessions.length} เซสชัน)
            </span>
          </div>
          <button
            type="button"
            className="bo-btn bo-btn-sm"
            onClick={loadSessions}
            disabled={loadingSessions}
          >
            <RefreshCw size={12} />
            <span>รีเฟรชเซสชัน</span>
          </button>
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
                <th style={{ padding: "8px 12px" }}>บัญชีผู้ใช้</th>
                <th style={{ padding: "8px 12px" }}>สิทธิ์</th>
                <th style={{ padding: "8px 12px" }}>IP Address</th>
                <th style={{ padding: "8px 12px" }}>อุปกรณ์ / เบราว์เซอร์</th>
                <th style={{ padding: "8px 12px" }}>เริ่มเข้าสู่ระบบ</th>
                <th style={{ padding: "8px 12px" }}>หมดอายุ</th>
                <th style={{ padding: "8px 12px", textAlign: "right" }}>จัดการ</th>
              </tr>
            </thead>
            <tbody>
              {loadingSessions ? (
                <tr>
                  <td colSpan={7} style={{ padding: 14 }}>
                    <div className="bo-skeleton" style={{ height: 18 }} />
                  </td>
                </tr>
              ) : sessions.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ padding: 18, textAlign: "center", color: "#71717A" }}>
                    ไม่พบเซสชันที่ใช้งานอยู่
                  </td>
                </tr>
              ) : (
                sessions.map((s) => (
                  <tr key={s.session_key} className="bo-ledger-row" style={{ cursor: "default" }}>
                    <td className="mono-num" style={{ padding: "9px 12px", fontWeight: 700, color: "#18181B" }}>
                      {s.username}
                      {s.is_current && (
                        <span
                          className="badge badge-active"
                          style={{ marginLeft: 7, fontSize: 10 }}
                        >
                          เซสชันนี้
                        </span>
                      )}
                    </td>
                    <td style={{ padding: "9px 12px" }}>
                      <span className="badge mono-num" style={{ background: "#F4F4F5", color: "#52525B", borderColor: "#D4D4D8" }}>
                        {s.role}
                      </span>
                    </td>
                    <td className="mono-num" style={{ padding: "9px 12px", color: "#18181B" }}>
                      {s.client_ip ?? "-"}
                    </td>
                    <td
                      style={{ padding: "9px 12px", color: "#52525B", maxWidth: 240, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                      title={s.user_agent ?? undefined}
                    >
                      {summarizeUserAgent(s.user_agent)}
                    </td>
                    <td className="mono-num" style={{ padding: "9px 12px", color: "#52525B", whiteSpace: "nowrap" }}>
                      {formatDateTime(s.created_at)}
                    </td>
                    <td className="mono-num" style={{ padding: "9px 12px", color: "#71717A", whiteSpace: "nowrap" }}>
                      {formatDateTime(s.expires_at)}
                    </td>
                    <td style={{ padding: "9px 12px", textAlign: "right", whiteSpace: "nowrap" }}>
                      <button
                        type="button"
                        className="bo-btn bo-btn-sm"
                        style={{
                          color: "#C8102E",
                          borderColor: "#FCA5A5",
                          background: "#FEF2F2",
                        }}
                        disabled={revokingKey === s.session_key}
                        onClick={() => handleRevokeSession(s)}
                      >
                        <LogOut size={12} />
                        <span>
                          {revokingKey === s.session_key ? "กำลังยกเลิก..." : "บังคับออก"}
                        </span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Role / Reset Password Modal */}
      {editingUser && (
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
          onClick={() => !savingEdit && setEditingUser(null)}
        >
          <form
            onSubmit={handleSaveEdit}
            style={{
              width: "min(440px, 100%)",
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
              <h3 style={{ margin: 0, fontSize: 16 }}>
                แก้ไขบัญชี <span className="mono-num">{editingUser.username}</span>
              </h3>
              <button
                type="button"
                className="bo-icon-btn"
                onClick={() => setEditingUser(null)}
              >
                <X size={14} />
              </button>
            </div>

            <div>
              <label style={{ display: "block", fontSize: 12, color: "#52525B", marginBottom: 4 }}>
                สิทธิ์การใช้งาน
              </label>
              <select
                className="bo-select"
                value={editRole}
                onChange={(e) => setEditRole(e.target.value as UserRole)}
                disabled={editingUser.id === user.id}
              >
                <option value="ADMIN">ADMIN</option>
                <option value="OPERATOR">OPERATOR</option>
                <option value="VIEWER">VIEWER</option>
              </select>
            </div>

            <div>
              <label style={{ display: "block", fontSize: 12, color: "#52525B", marginBottom: 4 }}>
                ตั้งรหัสผ่านใหม่ (เว้นว่างหากไม่ต้องการเปลี่ยน)
              </label>
              <input
                type="password"
                className="bo-input"
                placeholder="อย่างน้อย 8 ตัวอักษร"
                value={editPassword}
                onChange={(e) => setEditPassword(e.target.value)}
                minLength={editPassword ? 8 : undefined}
              />
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
              <button
                type="button"
                className="bo-btn"
                disabled={savingEdit}
                onClick={() => setEditingUser(null)}
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                className="bo-btn bo-btn-primary"
                disabled={savingEdit}
              >
                {savingEdit ? "กำลังบันทึก..." : "บันทึกการเปลี่ยนแปลง"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirm Delete Modal */}
      {deletingUser && (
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
          onClick={() => !deleting && setDeletingUser(null)}
        >
          <div
            style={{
              width: "min(400px, 100%)",
              background: "#FFFFFF",
              border: "1px solid #D6D3CE",
              borderTop: "3px solid #C8102E",
              borderRadius: 2,
              padding: 20,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ margin: "0 0 8px", fontSize: 16 }}>ยืนยันการลบบัญชีผู้ใช้</h3>
            <p style={{ margin: "0 0 16px", fontSize: 13.5, color: "#52525B" }}>
              ต้องการลบบัญชี <strong className="mono-num">{deletingUser.username}</strong> ออกจากระบบใช่หรือไม่?
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" className="bo-btn" disabled={deleting} onClick={() => setDeletingUser(null)}>
                ยกเลิก
              </button>
              <button type="button" className="bo-btn bo-btn-primary" disabled={deleting} onClick={handleDelete}>
                {deleting ? "กำลังลบ..." : "ยืนยันลบ"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

