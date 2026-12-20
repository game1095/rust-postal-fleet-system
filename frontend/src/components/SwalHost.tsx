import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  CheckCircle2,
  HelpCircle,
  Info,
  X,
  XCircle,
} from "lucide-react";
import {
  dismissSwalToast,
  resolveActiveSwal,
  subscribeSwalDialog,
  subscribeSwalToasts,
  type ActiveSwalDialog,
  type ActiveSwalToast,
  type SwalIcon,
} from "../utils/swal";

const ICON_TOKENS: Record<
  SwalIcon,
  {
    accent: string;
    badgeBg: string;
    badgeBorder: string;
    iconColor: string;
    defaultEyebrow: string;
  }
> = {
  success: {
    accent: "#065F46",
    badgeBg: "#ECFDF5",
    badgeBorder: "#A7F3D0",
    iconColor: "#065F46",
    defaultEyebrow: "OPERATION COMPLETED",
  },
  error: {
    accent: "#C8102E",
    badgeBg: "#FEF2F2",
    badgeBorder: "#FCA5A5",
    iconColor: "#C8102E",
    defaultEyebrow: "SYSTEM ALERT",
  },
  warning: {
    accent: "#D97706",
    badgeBg: "#FFFBEB",
    badgeBorder: "#FDE68A",
    iconColor: "#92400E",
    defaultEyebrow: "CONFIRMATION REQUIRED",
  },
  info: {
    accent: "#1E40AF",
    badgeBg: "#EFF6FF",
    badgeBorder: "#BFDBFE",
    iconColor: "#1E40AF",
    defaultEyebrow: "SYSTEM NOTICE",
  },
  question: {
    accent: "#18181B",
    badgeBg: "#F7F6F2",
    badgeBorder: "#D6D3CE",
    iconColor: "#18181B",
    defaultEyebrow: "CONFIRMATION REQUIRED",
  },
};

function renderIcon(icon: SwalIcon, size: number, color: string) {
  switch (icon) {
    case "success":
      return <CheckCircle2 size={size} color={color} strokeWidth={2.2} />;
    case "error":
      return <XCircle size={size} color={color} strokeWidth={2.2} />;
    case "warning":
      return <AlertTriangle size={size} color={color} strokeWidth={2.2} />;
    case "question":
      return <HelpCircle size={size} color={color} strokeWidth={2.2} />;
    case "info":
    default:
      return <Info size={size} color={color} strokeWidth={2.2} />;
  }
}

/**
 * Institutional SweetAlert modal & toast host styled strictly per backoffice_design.md
 * (Swiss Grid & Official Ledger: sharp 2px corners, 1px #D6D3CE borders, zero glassmorphism/drop shadows).
 */
export function SwalHost() {
  const [dialog, setDialog] = useState<ActiveSwalDialog | null>(null);
  const [toasts, setToasts] = useState<ActiveSwalToast[]>([]);

  useEffect(() => {
    const unsubDialog = subscribeSwalDialog(setDialog);
    const unsubToasts = subscribeSwalToasts(setToasts);
    return () => {
      unsubDialog();
      unsubToasts();
    };
  }, []);

  useEffect(() => {
    if (!dialog) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        resolveActiveSwal({ isConfirmed: false, isDismissed: true });
      } else if (e.key === "Enter" && !dialog.options.showCancelButton) {
        e.preventDefault();
        resolveActiveSwal({ isConfirmed: true, isDismissed: false });
      }
    };
    window.addEventListener("keydown", onKeyDown, true);

    let timerId: number | undefined;
    if (dialog.options.timer && dialog.options.timer > 0) {
      timerId = window.setTimeout(() => {
        resolveActiveSwal({ isConfirmed: true, isDismissed: false });
      }, dialog.options.timer);
    }

    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [dialog]);

  if (typeof document === "undefined") return null;

  const opts = dialog?.options;
  const iconKind: SwalIcon = opts?.icon ?? "info";
  const token = ICON_TOKENS[iconKind];
  const topBarColor = opts?.danger ? "#C8102E" : token.accent;

  return createPortal(
    <>
      {/* Top-Right Swiss Grid Toast Stack */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          style={{
            position: "fixed",
            top: 14,
            right: 16,
            zIndex: 10050,
            display: "flex",
            flexDirection: "column",
            gap: 8,
            width: 340,
            maxWidth: "calc(100vw - 32px)",
            pointerEvents: "none",
          }}
        >
          {toasts.map((t) => {
            const tk = ICON_TOKENS[t.icon];
            return (
              <div
                key={t.id}
                role="status"
                className="bo-swal-in"
                style={{
                  pointerEvents: "auto",
                  background: "#FFFFFF",
                  border: "1px solid #D6D3CE",
                  borderLeft: `3px solid ${tk.accent}`,
                  borderRadius: 2,
                  overflow: "hidden",
                  fontFamily: "'IBM Plex Sans Thai', sans-serif",
                }}
              >
                <div
                  style={{
                    padding: "10px 12px",
                    display: "flex",
                    alignItems: "flex-start",
                    gap: 10,
                  }}
                >
                  <div
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: 2,
                      background: tk.badgeBg,
                      border: `1px solid ${tk.badgeBorder}`,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                      marginTop: 1,
                    }}
                  >
                    {renderIcon(t.icon, 14, tk.iconColor)}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 13,
                        fontWeight: 700,
                        color: "#18181B",
                        lineHeight: 1.3,
                      }}
                    >
                      {t.title}
                    </div>
                    {t.text && (
                      <div
                        style={{
                          fontSize: 12,
                          color: "#52525B",
                          marginTop: 2,
                          lineHeight: 1.4,
                        }}
                      >
                        {t.text}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => dismissSwalToast(t.id)}
                    aria-label="ปิดการแจ้งเตือน"
                    style={{
                      border: "none",
                      background: "transparent",
                      color: "#71717A",
                      cursor: "pointer",
                      padding: 2,
                      display: "inline-flex",
                    }}
                  >
                    <X size={14} />
                  </button>
                </div>
                <div
                  style={{
                    height: 2,
                    background: "#F4F4F5",
                    width: "100%",
                  }}
                >
                  <div
                    className="bo-swal-progress"
                    style={{
                      height: "100%",
                      background: tk.accent,
                      animationDuration: `${t.durationMs}ms`,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal SweetAlert Dialog */}
      {dialog && opts && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="bo-swal-title"
          onClick={() =>
            resolveActiveSwal({ isConfirmed: false, isDismissed: true })
          }
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 10100,
            background: "rgba(24, 24, 27, 0.56)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
            fontFamily: "'IBM Plex Sans Thai', sans-serif",
          }}
        >
          <div
            className="bo-swal-in"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: 440,
              maxWidth: "100%",
              background: "#FFFFFF",
              border: "1px solid #D6D3CE",
              borderTop: `3px solid ${topBarColor}`,
              borderRadius: 2,
              overflow: "hidden",
            }}
          >
            {/* Header Strip */}
            <div
              style={{
                padding: "10px 16px",
                background: "#FAF9F6",
                borderBottom: "1px solid #D6D3CE",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
              <span
                className="mono-num"
                style={{
                  fontSize: 10.5,
                  fontWeight: 700,
                  color: topBarColor,
                  letterSpacing: "0.06em",
                }}
              >
                {opts.eyebrow ?? token.defaultEyebrow}
              </span>
              <button
                type="button"
                aria-label="ปิดหน้าต่าง"
                onClick={() =>
                  resolveActiveSwal({ isConfirmed: false, isDismissed: true })
                }
                style={{
                  border: "none",
                  background: "transparent",
                  color: "#71717A",
                  cursor: "pointer",
                  padding: 2,
                  display: "inline-flex",
                }}
              >
                <X size={15} />
              </button>
            </div>

            {/* Body */}
            <div
              style={{
                padding: "18px 20px",
                display: "flex",
                alignItems: "flex-start",
                gap: 14,
              }}
            >
              <div
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 2,
                  background: token.badgeBg,
                  border: `1px solid ${token.badgeBorder}`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                {renderIcon(iconKind, 20, token.iconColor)}
              </div>

              <div style={{ flex: 1, minWidth: 0 }}>
                <h3
                  id="bo-swal-title"
                  style={{
                    margin: 0,
                    fontSize: 16,
                    fontWeight: 700,
                    color: "#18181B",
                    lineHeight: 1.35,
                  }}
                >
                  {opts.title}
                </h3>
                {opts.text && (
                  <p
                    style={{
                      margin: "6px 0 0",
                      fontSize: 13,
                      color: "#52525B",
                      lineHeight: 1.55,
                      whiteSpace: "pre-line",
                    }}
                  >
                    {opts.text}
                  </p>
                )}
                {opts.detail && (
                  <div
                    className="mono-num"
                    style={{
                      marginTop: 10,
                      padding: "7px 10px",
                      background: "#F7F6F2",
                      border: "1px solid #D6D3CE",
                      borderRadius: 2,
                      fontSize: 12,
                      fontWeight: 600,
                      color: "#18181B",
                      wordBreak: "break-word",
                    }}
                  >
                    {opts.detail}
                  </div>
                )}
              </div>
            </div>

            {/* Footer Action Strip */}
            <div
              style={{
                padding: "11px 16px",
                background: "#FAF9F6",
                borderTop: "1px solid #D6D3CE",
                display: "flex",
                justifyContent: "flex-end",
                gap: 8,
              }}
            >
              {opts.showCancelButton && (
                <button
                  type="button"
                  className="bo-btn bo-btn-sm"
                  onClick={() =>
                    resolveActiveSwal({ isConfirmed: false, isDismissed: true })
                  }
                >
                  {opts.cancelButtonText ?? "ยกเลิก"}
                </button>
              )}
              <button
                type="button"
                autoFocus
                className={
                  opts.danger || iconKind === "error"
                    ? "bo-btn bo-btn-sm bo-btn-primary"
                    : "bo-btn bo-btn-sm"
                }
                style={
                  opts.danger || iconKind === "error"
                    ? undefined
                    : {
                        background: "#18181B",
                        borderColor: "#18181B",
                        color: "#FFFFFF",
                      }
                }
                onClick={() =>
                  resolveActiveSwal({ isConfirmed: true, isDismissed: false })
                }
              >
                {opts.confirmButtonText ?? "ตกลง"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>,
    document.body
  );
}

