import { useEffect, useRef, useState } from "react";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";

const THAI_MONTHS = [
  "มกราคม",
  "กุมภาพันธ์",
  "มีนาคม",
  "เมษายน",
  "พฤษภาคม",
  "มิถุนายน",
  "กรกฎาคม",
  "สิงหาคม",
  "กันยายน",
  "ตุลาคม",
  "พฤศจิกายน",
  "ธันวาคม",
] as const;

const THAI_WEEKDAYS = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"] as const;

export function isoToThaiDisplay(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return "";
  const beYear = Number(m[1]) + 543;
  return `${m[3]}/${m[2]}/${beYear}`;
}

export function parseThaiDateToIso(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;

  let d: number;
  let mo: number;
  let be: number;

  const slash = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slash) {
    d = Number(slash[1]);
    mo = Number(slash[2]);
    be = Number(slash[3]);
  } else if (/^\d{8}$/.test(s)) {
    d = Number(s.slice(0, 2));
    mo = Number(s.slice(2, 4));
    be = Number(s.slice(4, 8));
  } else {
    return null;
  }

  if (be < 2400 || be > 2700 || mo < 1 || mo > 12 || d < 1 || d > 31) {
    return null;
  }

  const ce = be - 543;
  const check = new Date(Date.UTC(ce, mo - 1, d));
  if (
    check.getUTCFullYear() !== ce ||
    check.getUTCMonth() !== mo - 1 ||
    check.getUTCDate() !== d
  ) {
    return null;
  }

  return `${String(ce).padStart(4, "0")}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

interface Props {
  value: string;
  onChange: (isoDate: string) => void;
  required?: boolean;
}

export function ThaiDateInput({ value, onChange, required }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [text, setText] = useState(() => isoToThaiDisplay(value));
  const [open, setOpen] = useState(false);

  const parsedInitial = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const [viewYearCe, setViewYearCe] = useState(() =>
    parsedInitial ? Number(parsedInitial[1]) : new Date().getFullYear(),
  );
  const [viewMonthIdx, setViewMonthIdx] = useState(() =>
    parsedInitial ? Number(parsedInitial[2]) - 1 : new Date().getMonth(),
  );

  useEffect(() => {
    setText(isoToThaiDisplay(value));
    const m = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) {
      setViewYearCe(Number(m[1]));
      setViewMonthIdx(Number(m[2]) - 1);
    }
  }, [value]);

  useEffect(() => {
    if (!open) return;
    const onDocDown = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocDown);
    return () => document.removeEventListener("mousedown", onDocDown);
  }, [open]);

  const isInvalid = text.trim() !== "" && parseThaiDateToIso(text) === null;

  const handleTextChange = (raw: string) => {
    const cleaned = raw.replace(/[^\d/]/g, "").slice(0, 10);
    let formatted = cleaned;
    // Auto-insert "/" when typing digits continuously
    if (raw.length > text.length && !cleaned.includes("/")) {
      if (cleaned.length > 4) {
        formatted = `${cleaned.slice(0, 2)}/${cleaned.slice(2, 4)}/${cleaned.slice(4)}`;
      } else if (cleaned.length >= 2) {
        formatted = `${cleaned.slice(0, 2)}/${cleaned.slice(2)}`;
      }
    } else if (
      raw.length > text.length &&
      cleaned.split("/").length === 2 &&
      cleaned.split("/")[1].length === 2
    ) {
      formatted = `${cleaned}/`;
    }

    setText(formatted);
    const iso = parseThaiDateToIso(formatted);
    if (iso) {
      onChange(iso);
    }
  };

  const handleBlur = () => {
    const iso = parseThaiDateToIso(text);
    if (iso) {
      setText(isoToThaiDisplay(iso));
      onChange(iso);
    }
  };

  const daysInMonth = new Date(
    Date.UTC(viewYearCe, viewMonthIdx + 1, 0),
  ).getUTCDate();
  const firstWeekday = new Date(
    Date.UTC(viewYearCe, viewMonthIdx, 1),
  ).getUTCDay();
  const cells: (number | null)[] = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  const shiftMonth = (delta: number) => {
    let m = viewMonthIdx + delta;
    let y = viewYearCe;
    if (m < 0) {
      m = 11;
      y -= 1;
    } else if (m > 11) {
      m = 0;
      y += 1;
    }
    setViewMonthIdx(m);
    setViewYearCe(y);
  };

  const yearOptions = Array.from({ length: 41 }, (_, i) => 2010 + i);

  return (
    <div ref={containerRef} style={{ position: "relative" }}>
      <div
        style={{ position: "relative", display: "flex", alignItems: "center" }}
      >
        <input
          type="text"
          inputMode="numeric"
          maxLength={10}
          className="bo-input mono-num"
          placeholder="วว/ดด/พ.ศ."
          title="รูปแบบวัน/เดือน/พ.ศ. เช่น 01/12/2567"
          value={text}
          onChange={(e) => handleTextChange(e.target.value)}
          onBlur={handleBlur}
          required={required}
          style={{
            paddingRight: 34,
            borderColor: isInvalid ? "#C8102E" : undefined,
          }}
        />
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          title="เลือกจากปฏิทิน พ.ศ."
          style={{
            position: "absolute",
            right: 4,
            width: 28,
            height: 28,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            border: "none",
            background: "transparent",
            color: "#52525B",
            cursor: "pointer",
          }}
        >
          <Calendar size={15} />
        </button>
      </div>

      {open && (
        <div
          style={{
            position: "absolute",
            top: "calc(100% + 4px)",
            left: 0,
            zIndex: 80,
            width: 268,
            background: "#FFFFFF",
            border: "1px solid #D6D3CE",
            borderTop: "3px solid #C8102E",
            borderRadius: 3,
            padding: 10,
          }}
        >
          {/* Month / Year (พ.ศ.) Header */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 4,
              marginBottom: 8,
            }}
          >
            <button
              type="button"
              className="bo-btn bo-btn-sm"
              style={{ padding: "0 6px" }}
              onClick={() => shiftMonth(-1)}
            >
              <ChevronLeft size={14} />
            </button>

            <div style={{ display: "flex", gap: 4, flex: 1 }}>
              <select
                className="bo-select"
                style={{ height: 28, padding: "2px 4px", fontSize: 12 }}
                value={viewMonthIdx}
                onChange={(e) => setViewMonthIdx(Number(e.target.value))}
              >
                {THAI_MONTHS.map((label, idx) => (
                  <option key={label} value={idx}>
                    {label}
                  </option>
                ))}
              </select>

              <select
                className="bo-select mono-num"
                style={{
                  height: 28,
                  width: 78,
                  padding: "2px 4px",
                  fontSize: 12,
                }}
                value={viewYearCe}
                onChange={(e) => setViewYearCe(Number(e.target.value))}
              >
                {yearOptions.map((ce) => (
                  <option key={ce} value={ce}>
                    {ce + 543}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              className="bo-btn bo-btn-sm"
              style={{ padding: "0 6px" }}
              onClick={() => shiftMonth(1)}
            >
              <ChevronRight size={14} />
            </button>
          </div>

          {/* Weekday Headers */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(7, 1fr)",
              textAlign: "center",
              fontSize: 11,
              fontWeight: 700,
              color: "#71717A",
              marginBottom: 4,
            }}
          >
            {THAI_WEEKDAYS.map((w) => (
              <div key={w}>{w}</div>
            ))}
          </div>

          {/* Day Grid */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(7, 1fr)",
              gap: 2,
            }}
          >
            {cells.map((day, idx) => {
              if (!day) return <div key={`empty-${idx}`} />;
              const iso = `${String(viewYearCe).padStart(4, "0")}-${String(
                viewMonthIdx + 1,
              ).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
              const selected = iso === value;
              return (
                <button
                  key={iso}
                  type="button"
                  className="mono-num"
                  onClick={() => {
                    onChange(iso);
                    setText(isoToThaiDisplay(iso));
                    setOpen(false);
                  }}
                  style={{
                    height: 28,
                    border: selected
                      ? "1px solid #C8102E"
                      : "1px solid transparent",
                    background: selected ? "#C8102E" : "#FFFFFF",
                    color: selected ? "#FFFFFF" : "#18181B",
                    borderRadius: 3,
                    fontSize: 12,
                    fontWeight: selected ? 700 : 500,
                    cursor: "pointer",
                  }}
                >
                  {day}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
