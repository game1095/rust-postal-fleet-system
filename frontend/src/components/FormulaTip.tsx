import { useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

export interface FormulaTipProps {
  /** Short title of the calculated metric */
  title: string;
  /** Symbolic formula lines (e.g. "ค่าจ้าง/เดือน ÷ ระยะทาง/เดือน") */
  formula: string | string[];
  /** Live substituted calculation (e.g. "฿77,900.00 ÷ 1,980 กม. = ฿39.34/กม.") */
  calculation?: string | string[];
  /** Optional regulatory or assumption note */
  note?: string;
  /** Show subtle dotted underline to indicate hoverable formula (default true) */
  underline?: boolean;
  /** Optional wrapper style */
  style?: React.CSSProperties;
  children: ReactNode;
}

/**
 * Swiss Grid / Official Ledger hover tooltip explaining calculation formulas
 * and live substituted numbers. Uses a fixed portal clamped to the viewport
 * so tooltips never clip inside overflow:hidden cards or scrolled tables.
 */
export function FormulaTip({
  title,
  formula,
  calculation,
  note,
  underline = true,
  style,
  children,
}: FormulaTipProps) {
  const triggerRef = useRef<HTMLSpanElement | null>(null);
  const [coords, setCoords] = useState<{
    left: number;
    top: number;
    placeBelow: boolean;
  } | null>(null);

  const openTip = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const estWidth = 330;
    const margin = 12;
    const centerX = rect.left + rect.width / 2;
    const left = Math.max(
      margin,
      Math.min(window.innerWidth - estWidth - margin, centerX - estWidth / 2)
    );
    const placeBelow = rect.top < 170;
    const top = placeBelow ? rect.bottom + 8 : rect.top - 8;
    setCoords({ left, top, placeBelow });
  };

  const closeTip = () => setCoords(null);

  const formulaLines = Array.isArray(formula) ? formula : [formula];
  const calcLines =
    calculation == null
      ? []
      : Array.isArray(calculation)
        ? calculation
        : [calculation];

  return (
    <span
      ref={triggerRef}
      onMouseEnter={openTip}
      onMouseLeave={closeTip}
      onFocus={openTip}
      onBlur={closeTip}
      style={{
        display: "inline-flex",
        alignItems: "center",
        cursor: "help",
        borderBottom: underline ? "1px dotted #A1A1AA" : undefined,
        ...style,
      }}
    >
      {children}
      {coords &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="tooltip"
            style={{
              position: "fixed",
              left: coords.left,
              top: coords.top,
              transform: coords.placeBelow ? "none" : "translateY(-100%)",
              width: 330,
              maxWidth: "calc(100vw - 24px)",
              background: "#18181B",
              color: "#F4F4F5",
              border: "1px solid #3F3F46",
              borderTop: "2px solid #C8102E",
              borderRadius: 2,
              padding: "9px 11px",
              zIndex: 9999,
              pointerEvents: "none",
              textAlign: "left",
              lineHeight: 1.45,
              fontFamily: "'IBM Plex Sans Thai', sans-serif",
            }}
          >
            <div
              style={{
                fontSize: 11.5,
                fontWeight: 700,
                color: "#FFFFFF",
                marginBottom: 5,
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 6,
              }}
            >
              <span>{title}</span>
              <span
                className="mono-num"
                style={{
                  fontSize: 9.5,
                  fontWeight: 700,
                  color: "#A1A1AA",
                  letterSpacing: "0.06em",
                }}
              >
                FORMULA
              </span>
            </div>

            <div
              style={{
                background: "#27272A",
                border: "1px solid #3F3F46",
                borderRadius: 2,
                padding: "5px 8px",
                marginBottom: calcLines.length > 0 || note ? 6 : 0,
              }}
            >
              <div
                style={{
                  fontSize: 10,
                  color: "#A1A1AA",
                  marginBottom: 2,
                  fontWeight: 600,
                }}
              >
                สูตรคำนวณ
              </div>
              {formulaLines.map((line, i) => (
                <div
                  key={i}
                  style={{
                    fontSize: 11.5,
                    color: "#FAFAFA",
                    fontWeight: 500,
                  }}
                >
                  {line}
                </div>
              ))}
            </div>

            {calcLines.length > 0 && (
              <div
                style={{
                  padding: "4px 0 2px",
                  borderTop: "1px solid #27272A",
                  marginBottom: note ? 5 : 0,
                }}
              >
                <div
                  style={{
                    fontSize: 10,
                    color: "#A1A1AA",
                    marginBottom: 2,
                    fontWeight: 600,
                  }}
                >
                  แทนค่าจริง
                </div>
                {calcLines.map((line, i) => (
                  <div
                    key={i}
                    className="mono-num"
                    style={{
                      fontSize: 11,
                      color: "#E4E4E7",
                      fontWeight: 600,
                    }}
                  >
                    {line}
                  </div>
                ))}
              </div>
            )}

            {note && (
              <div
                style={{
                  fontSize: 10.5,
                  color: "#A1A1AA",
                  borderTop: "1px solid #27272A",
                  paddingTop: 5,
                }}
              >
                * {note}
              </div>
            )}
          </div>,
          document.body
        )}
    </span>
  );
}

