import { useMemo, useState, type DragEvent, type FormEvent } from "react";
import {
  ArrowDown,
  ArrowUp,
  FileText,
  GripVertical,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { api } from "../api";
import { ThaiDateInput } from "./ThaiDateInput";
import type {
  ContractDetail,
  ContractType,
  ContractUpsertInput,
  PostOffice,
  StopDirection,
} from "../types";
import {
  EMPLOYER_PRESETS,
  calculateContractDuration,
  formatMoney,
  formatNumber,
  formatTimeShort,
} from "../utils/contractCalc";

interface Props {
  mode: "replace" | "edit";
  routeId: string;
  routeCode: string;
  routeName: string;
  postOffices: PostOffice[];
  initialContract?: ContractDetail | null;
  onClose: () => void;
  onSaved: (saved: ContractDetail) => void;
}

interface VehicleDraft {
  license_plate: string;
  vehicle_type: string;
}

interface StopDraft {
  uid: string;
  post_office_id: string;
  direction: StopDirection;
  arrival_time: string;
  departure_time: string;
}

function makeUid(): string {
  return Math.random().toString(36).slice(2, 10);
}

const EMPLOYER_OTHER_VALUE = "__OTHER__";

function extractRouteOriginName(routeName: string): string {
  const parts = routeName.split(/\s*[-–—→]\s*/);
  const firstPart = parts[0]?.trim() ?? "";
  if (parts.length >= 2) return firstPart;
  if (/^(ศป\.|ปณ\.)/.test(firstPart)) return firstPart;
  return "";
}

function matchEmployerValue(rawOrigin: string): {
  selectValue: string;
  customValue: string;
} {
  const cleaned = rawOrigin.trim();
  if (!cleaned) {
    return { selectValue: EMPLOYER_PRESETS[0], customValue: "" };
  }
  const compact = cleaned.replace(/\s+/g, "");
  const stripPrefix = (s: string) => s.replace(/^(ศป\.|ปณ\.)\s*/, "").trim();
  const base = stripPrefix(compact);

  for (const preset of EMPLOYER_PRESETS) {
    const presetCompact = preset.replace(/\s+/g, "");
    if (compact === presetCompact || base === stripPrefix(presetCompact)) {
      return { selectValue: preset, customValue: "" };
    }
  }
  return { selectValue: EMPLOYER_OTHER_VALUE, customValue: cleaned };
}

const TIME_24H_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

function normalizeTime24(raw: string): string {
  const s = raw.trim();
  if (!s) return "";
  const digitsOnly = s.replace(/[^\d]/g, "");
  if (s.includes(":")) {
    const [hPart = "", mPart = ""] = s.split(":");
    const h = Number(hPart);
    const m = Number(mPart);
    if (
      /^\d{1,2}$/.test(hPart) &&
      /^\d{1,2}$/.test(mPart) &&
      h >= 0 &&
      h <= 23 &&
      m >= 0 &&
      m <= 59
    ) {
      return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
    }
    return s;
  }
  if (digitsOnly.length === 4) {
    const h = Number(digitsOnly.slice(0, 2));
    const m = Number(digitsOnly.slice(2, 4));
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${digitsOnly.slice(0, 2)}:${digitsOnly.slice(2, 4)}`;
    }
  }
  return s;
}

function Time24Input({
  value,
  onChange,
}: {
  value: string;
  onChange: (next: string) => void;
}) {
  const isInvalid =
    value.trim() !== "" && !TIME_24H_REGEX.test(value.trim());

  const handleChange = (raw: string) => {
    const cleaned = raw.replace(/[^\d:]/g, "").slice(0, 5);
    // Auto-insert ":" after typing 2 hour digits (e.g. "1830" -> "18:30")
    if (
      cleaned.length === 3 &&
      !cleaned.includes(":") &&
      raw.length > value.length
    ) {
      onChange(`${cleaned.slice(0, 2)}:${cleaned.slice(2)}`);
      return;
    }
    if (
      cleaned.length === 4 &&
      !cleaned.includes(":")
    ) {
      onChange(`${cleaned.slice(0, 2)}:${cleaned.slice(2)}`);
      return;
    }
    onChange(cleaned);
  };

  return (
    <input
      type="text"
      inputMode="numeric"
      maxLength={5}
      className="bo-input mono-num"
      placeholder="HH:MM"
      title="รูปแบบ 24 ชั่วโมง (00:00 - 23:59)"
      value={value}
      onChange={(e) => handleChange(e.target.value)}
      onBlur={() => {
        const norm = normalizeTime24(value);
        if (norm !== value) onChange(norm);
      }}
      style={{
        textAlign: "center",
        borderColor: isInvalid ? "#C8102E" : undefined,
      }}
    />
  );
}

export function ContractFormModal({
  mode,
  routeId,
  routeCode,
  routeName,
  postOffices,
  initialContract,
  onClose,
  onSaved,
}: Props) {
  const today = new Date().toISOString().slice(0, 10);

  const [contractNumber, setContractNumber] = useState(
    mode === "edit" && initialContract ? initialContract.contract_number : ""
  );
  const [contractType, setContractType] = useState<ContractType>(
    initialContract?.contract_type ?? "WITH_CONTRACT"
  );
  const [vendorName, setVendorName] = useState(
    initialContract?.vendor_name ?? ""
  );
  const routeOriginText = extractRouteOriginName(routeName);
  const initialEmployer =
    initialContract?.employer_name?.trim() || routeOriginText || EMPLOYER_PRESETS[0];
  const initialEmployerResolved = matchEmployerValue(initialEmployer);
  const [employerSelect, setEmployerSelect] = useState<string>(
    initialEmployerResolved.selectValue
  );
  const [customEmployer, setCustomEmployer] = useState<string>(
    initialEmployerResolved.customValue
  );
  const [employerTouched, setEmployerTouched] = useState<boolean>(
    Boolean(initialContract?.employer_name?.trim())
  );
  const [startDate, setStartDate] = useState(
    mode === "edit" && initialContract ? initialContract.start_date : today
  );
  const [endDate, setEndDate] = useState(
    mode === "edit" && initialContract ? initialContract.end_date : today
  );
  const [monthlyFee, setMonthlyFee] = useState(
    initialContract ? String(initialContract.monthly_fee) : "0"
  );

  const [vehicleCount, setVehicleCount] = useState(
    initialContract ? String(initialContract.vehicle_count) : "1"
  );
  const [vehicles, setVehicles] = useState<VehicleDraft[]>(() =>
    initialContract && initialContract.vehicles.length > 0
      ? initialContract.vehicles.map((v) => ({
          license_plate: v.license_plate,
          vehicle_type: v.vehicle_type ?? "",
        }))
      : [{ license_plate: "", vehicle_type: "" }]
  );
  const [dailyDistanceKm, setDailyDistanceKm] = useState(
    initialContract ? String(initialContract.daily_distance_km) : "0"
  );

  const [activeTab, setActiveTab] = useState<StopDirection>("OUTBOUND");
  const [officeSearch, setOfficeSearch] = useState("");
  const [selectedOfficeId, setSelectedOfficeId] = useState(() => {
    if (routeOriginText && postOffices.length > 0) {
      const originBase = routeOriginText.replace(/^(ศป\.|ปณ\.)\s*/, "").trim();
      const matched = postOffices.find(
        (po) =>
          po.name.trim() === routeOriginText ||
          po.name.trim() === originBase ||
          po.name.includes(routeOriginText)
      );
      if (matched) return matched.id;
    }
    return postOffices[0]?.id ?? "";
  });
  const [stops, setStops] = useState<StopDraft[]>(() =>
    initialContract
      ? initialContract.stops.map((s) => ({
          uid: makeUid(),
          post_office_id: s.post_office_id,
          direction: s.direction,
          arrival_time: s.arrival_time ? formatTimeShort(s.arrival_time) : "",
          departure_time: s.departure_time
            ? formatTimeShort(s.departure_time)
            : "",
        }))
      : []
  );
  const [dragUid, setDragUid] = useState<string | null>(null);
  const [inboundEdited, setInboundEdited] = useState(() =>
    Boolean(initialContract?.stops.some((s) => s.direction === "INBOUND"))
  );

  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const duration = useMemo(
    () => calculateContractDuration(startDate, endDate),
    [startDate, endDate]
  );

  const parsedMonthlyFee = Number(monthlyFee) || 0;
  const totalContractFee = parsedMonthlyFee * duration.totalMonths;
  const parsedDailyKm = Number(dailyDistanceKm) || 0;
  const monthlyDistanceKm = parsedDailyKm * 30;

  const filteredPostOffices = useMemo(() => {
    const q = officeSearch.trim().toLowerCase();
    if (!q) return postOffices;
    return postOffices.filter(
      (po) =>
        po.office_code.toLowerCase().includes(q) ||
        po.name.toLowerCase().includes(q)
    );
  }, [postOffices, officeSearch]);

  const officeLookup = useMemo(() => {
    const map = new Map<string, PostOffice>();
    postOffices.forEach((po) => map.set(po.id, po));
    return map;
  }, [postOffices]);

  const tabStops = useMemo(
    () => stops.filter((s) => s.direction === activeTab),
    [stops, activeTab]
  );

  const outboundStops = useMemo(
    () => stops.filter((s) => s.direction === "OUTBOUND"),
    [stops]
  );

  const syncInboundReverseFromOutbound = (force = false) => {
    setStops((prev) => {
      const outbound = prev.filter((s) => s.direction === "OUTBOUND");
      const inbound = prev.filter((s) => s.direction === "INBOUND");
      if (outbound.length === 0) return prev;
      if (!force && inbound.length > 0 && inboundEdited) return prev;
      const reversed: StopDraft[] = [...outbound].reverse().map((s) => ({
        uid: makeUid(),
        post_office_id: s.post_office_id,
        direction: "INBOUND",
        arrival_time: "",
        departure_time: "",
      }));
      return [...outbound, ...reversed];
    });
  };

  const handleTabSwitch = (nextTab: StopDirection) => {
    if (nextTab === "INBOUND") {
      syncInboundReverseFromOutbound(false);
    }
    setActiveTab(nextTab);
  };

  const addStopToTab = (officeId: string) => {
    if (!officeId) return;
    if (activeTab === "INBOUND") setInboundEdited(true);
    const hasNoOutboundYet =
      activeTab === "OUTBOUND" &&
      !stops.some((s) => s.direction === "OUTBOUND");
    if (hasNoOutboundYet && !employerTouched && !routeOriginText) {
      const po = officeLookup.get(officeId);
      if (po) {
        const resolved = matchEmployerValue(po.name);
        setEmployerSelect(resolved.selectValue);
        setCustomEmployer(resolved.customValue);
      }
    }
    setStops((prev) => [
      ...prev,
      {
        uid: makeUid(),
        post_office_id: officeId,
        direction: activeTab,
        arrival_time: "",
        departure_time: "",
      },
    ]);
  };

  const reorderTabStop = (uid: string, delta: -1 | 1) => {
    if (activeTab === "INBOUND") setInboundEdited(true);
    setStops((prev) => {
      const sameDir = prev.filter((s) => s.direction === activeTab);
      const otherDir = prev.filter((s) => s.direction !== activeTab);
      const idx = sameDir.findIndex((s) => s.uid === uid);
      if (idx < 0) return prev;
      const target = idx + delta;
      if (target < 0 || target >= sameDir.length) return prev;
      const copy = [...sameDir];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return [...otherDir, ...copy];
    });
  };

  const handleDropOnStop = (targetUid: string, e: DragEvent) => {
    e.preventDefault();
    if (!dragUid || dragUid === targetUid) return;
    if (activeTab === "INBOUND") setInboundEdited(true);
    setStops((prev) => {
      const sameDir = prev.filter((s) => s.direction === activeTab);
      const otherDir = prev.filter((s) => s.direction !== activeTab);
      const fromIdx = sameDir.findIndex((s) => s.uid === dragUid);
      const toIdx = sameDir.findIndex((s) => s.uid === targetUid);
      if (fromIdx < 0 || toIdx < 0) return prev;
      const copy = [...sameDir];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      return [...otherDir, ...copy];
    });
    setDragUid(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);

    try {
      for (const s of stops) {
        const po = officeLookup.get(s.post_office_id);
        const label = po ? `${po.office_code} ${po.name}` : "จุดจอด";
        const arr = normalizeTime24(s.arrival_time);
        const dep = normalizeTime24(s.departure_time);
        if (arr && !TIME_24H_REGEX.test(arr)) {
          throw new Error(`เวลาเข้าของ ${label} ไม่ถูกต้อง (${arr}) — ต้องเป็นรูปแบบ 24 ชม. 00:00–23:59`);
        }
        if (dep && !TIME_24H_REGEX.test(dep)) {
          throw new Error(`เวลาออกของ ${label} ไม่ถูกต้อง (${dep}) — ต้องเป็นรูปแบบ 24 ชม. 00:00–23:59`);
        }
      }

      const outbound = stops
        .filter((s) => s.direction === "OUTBOUND")
        .map((s, i) => ({
          post_office_id: s.post_office_id,
          stop_order: i + 1,
          direction: "OUTBOUND" as const,
          arrival_time: normalizeTime24(s.arrival_time) || null,
          departure_time: normalizeTime24(s.departure_time) || null,
        }));

      const inbound = stops
        .filter((s) => s.direction === "INBOUND")
        .map((s, i) => ({
          post_office_id: s.post_office_id,
          stop_order: i + 1,
          direction: "INBOUND" as const,
          arrival_time: normalizeTime24(s.arrival_time) || null,
          departure_time: normalizeTime24(s.departure_time) || null,
        }));

      const resolvedEmployer =
        employerSelect === EMPLOYER_OTHER_VALUE
          ? customEmployer.trim()
          : employerSelect;

      const payload: ContractUpsertInput = {
        contract_number: contractNumber.trim(),
        monthly_fee: Number(monthlyFee) || 0,
        vendor_name: vendorName.trim(),
        start_date: startDate,
        end_date: endDate,
        vehicle_count: Math.max(1, Number(vehicleCount) || 1),
        daily_distance_km: Number(dailyDistanceKm) || 0,
        employer_name: resolvedEmployer,
        contract_type: contractType,
        vehicles: vehicles
          .filter((v) => v.license_plate.trim() !== "")
          .map((v) => ({
            license_plate: v.license_plate.trim(),
            vehicle_type: v.vehicle_type.trim() || null,
          })),
        stops: [...outbound, ...inbound],
      };

      let saved =
        mode === "replace"
          ? await api.replaceRouteContract(routeId, payload)
          : await api.updateContract(initialContract!.id, payload);

      if (pdfFile) {
        saved = await api.uploadContractPdf(saved.id, pdfFile);
      }

      onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : "บันทึกสัญญาไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  };

  const sectionCardStyle = {
    background: "#FFFFFF",
    border: "1px solid #D6D3CE",
    borderRadius: 3,
    padding: 18,
  } as const;

  const labelStyle = {
    display: "block",
    fontSize: 12,
    fontWeight: 600,
    color: "#52525B",
    marginBottom: 4,
  } as const;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 60,
        background: "rgba(24, 24, 27, 0.55)",
        display: "flex",
        justifyContent: "center",
        alignItems: "flex-start",
        padding: "24px 16px",
        overflowY: "auto",
      }}
    >
      <div
        style={{
          width: "min(920px, 100%)",
          background: "#F7F6F2",
          border: "1px solid #D6D3CE",
          borderRadius: 4,
          overflow: "hidden",
        }}
      >
        {/* Header */}
        <div
          style={{
            background: "#FFFFFF",
            borderBottom: "1px solid #D6D3CE",
            padding: "14px 20px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
          }}
        >
          <div>
            <div
              className="mono-num"
              style={{ fontSize: 11, fontWeight: 700, color: "#C8102E" }}
            >
              {mode === "replace"
                ? "REPLACE / NEW ACTIVE CONTRACT"
                : "EDIT ACTIVE CONTRACT"}{" "}
              · {routeCode}
            </div>
            <h2 style={{ margin: "2px 0 0", fontSize: 18, fontWeight: 700 }}>
              {mode === "replace"
                ? "ต่อสัญญา / แทนที่สัญญาใหม่"
                : "แก้ไขข้อมูลสัญญาปัจจุบัน"}{" "}
              — {routeName}
            </h2>
          </div>
          <button type="button" onClick={onClose} className="bo-btn bo-btn-sm">
            <X size={15} />
            <span>ปิด</span>
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          style={{ padding: 20, display: "flex", flexDirection: "column", gap: 16 }}
        >
          {error && (
            <div
              style={{
                padding: "10px 14px",
                background: "#FEF2F2",
                border: "1px solid #FCA5A5",
                color: "#991B1B",
                fontSize: 13,
                borderRadius: 3,
              }}
            >
              {error}
            </div>
          )}

          {/* Section 1: ข้อมูลสัญญาและการเงิน */}
          <section style={sectionCardStyle}>
            <div
              style={{
                fontSize: 14,
                fontWeight: 700,
                borderBottom: "1px solid #E4E4E7",
                paddingBottom: 8,
                marginBottom: 14,
              }}
            >
              Section 1: ข้อมูลสัญญาและการเงิน
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
                gap: 12,
              }}
            >
              <div>
                <label style={labelStyle}>เลขที่สัญญา *</label>
                <input
                  className="bo-input mono-num"
                  value={contractNumber}
                  onChange={(e) => setContractNumber(e.target.value)}
                  placeholder="เช่น ปณท-น.01/2569"
                  required
                />
              </div>

              <div>
                <label style={labelStyle}>ประเภทสัญญา *</label>
                <select
                  className="bo-select"
                  value={contractType}
                  onChange={(e) =>
                    setContractType(e.target.value as ContractType)
                  }
                >
                  <option value="WITH_CONTRACT">มีสัญญา (WITH_CONTRACT)</option>
                  <option value="WITHOUT_CONTRACT">
                    ไม่มีสัญญา (WITHOUT_CONTRACT)
                  </option>
                </select>
              </div>

              <div>
                <label style={labelStyle}>คู่ค้า (ผู้รับจ้าง) *</label>
                <input
                  className="bo-input"
                  value={vendorName}
                  onChange={(e) => setVendorName(e.target.value)}
                  placeholder="ชื่อบริษัท/ห้างหุ้นส่วนคู่ค้า"
                  required
                />
              </div>

              <div>
                <label style={labelStyle}>ผู้ว่าจ้าง *</label>
                <select
                  className="bo-select"
                  value={employerSelect}
                  onChange={(e) => {
                    setEmployerTouched(true);
                    setEmployerSelect(e.target.value);
                  }}
                >
                  {EMPLOYER_PRESETS.map((emp) => (
                    <option key={emp} value={emp}>
                      {emp}
                    </option>
                  ))}
                  <option value={EMPLOYER_OTHER_VALUE}>อื่น ๆ (ระบุเอง)</option>
                </select>
                {employerSelect === EMPLOYER_OTHER_VALUE && (
                  <input
                    className="bo-input"
                    style={{ marginTop: 6 }}
                    value={customEmployer}
                    onChange={(e) => {
                      setEmployerTouched(true);
                      setCustomEmployer(e.target.value);
                    }}
                    placeholder="กรอกชื่อผู้ว่าจ้าง..."
                    required
                  />
                )}
              </div>

              <div>
                <label style={labelStyle}>วันเริ่มสัญญา * (วว/ดด/พ.ศ.)</label>
                <ThaiDateInput
                  value={startDate}
                  onChange={setStartDate}
                  required
                />
              </div>

              <div>
                <label style={labelStyle}>วันสิ้นสุดสัญญา * (วว/ดด/พ.ศ.)</label>
                <ThaiDateInput
                  value={endDate}
                  onChange={setEndDate}
                  required
                />
              </div>

              <div>
                <label style={labelStyle}>ค่าจ้างต่อเดือน (บาท) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  className="bo-input mono-num"
                  value={monthlyFee}
                  onChange={(e) => setMonthlyFee(e.target.value)}
                  required
                />
              </div>

              <div>
                <label style={labelStyle}>ระยะเวลาสัญญา (คำนวณอัตโนมัติ)</label>
                <input
                  className="bo-input mono-num"
                  readOnly
                  value={`${duration.years} ปี ${duration.months} เดือน (${duration.totalMonths} เดือน)`}
                />
              </div>

              <div>
                <label style={labelStyle}>
                  ค่าจ้างตลอดอายุสัญญา (คำนวณอัตโนมัติ)
                </label>
                <input
                  className="bo-input mono-num"
                  readOnly
                  style={{ fontWeight: 700, color: "#18181B" }}
                  value={`฿${formatMoney(totalContractFee)}`}
                />
              </div>
            </div>
          </section>

          {/* Section 2: ยานพาหนะและระยะทาง */}
          <section style={sectionCardStyle}>
            <div
              style={{
                fontSize: 14,
                fontWeight: 700,
                borderBottom: "1px solid #E4E4E7",
                paddingBottom: 8,
                marginBottom: 14,
              }}
            >
              Section 2: ยานพาหนะและระยะทาง
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
                gap: 12,
                marginBottom: 14,
              }}
            >
              <div>
                <label style={labelStyle}>จำนวนรถ (คัน) *</label>
                <input
                  type="number"
                  min="1"
                  className="bo-input mono-num"
                  value={vehicleCount}
                  onChange={(e) => setVehicleCount(e.target.value)}
                  required
                />
              </div>

              <div>
                <label style={labelStyle}>ระยะทางไป-กลับ / วัน (กม.) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  className="bo-input mono-num"
                  value={dailyDistanceKm}
                  onChange={(e) => setDailyDistanceKm(e.target.value)}
                  required
                />
              </div>

              <div>
                <label style={labelStyle}>
                  ระยะทางไป-กลับ / เดือน (×30 อัตโนมัติ)
                </label>
                <input
                  className="bo-input mono-num"
                  readOnly
                  value={`${formatNumber(monthlyDistanceKm)} กม./เดือน`}
                />
              </div>
            </div>

            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 8,
              }}
            >
              <span style={{ fontSize: 12.5, fontWeight: 600 }}>
                รายการทะเบียนรถ ({vehicles.length} รายการ)
              </span>
              <button
                type="button"
                className="bo-btn bo-btn-sm"
                onClick={() =>
                  setVehicles((prev) => [
                    ...prev,
                    { license_plate: "", vehicle_type: "" },
                  ])
                }
              >
                <Plus size={14} />
                <span>เพิ่มทะเบียนรถ</span>
              </button>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {vehicles.map((v, idx) => (
                <div
                  key={idx}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr auto",
                    gap: 8,
                    alignItems: "center",
                  }}
                >
                  <input
                    className="bo-input mono-num"
                    placeholder="ทะเบียนรถ เช่น 72-8801 กทม"
                    value={v.license_plate}
                    onChange={(e) =>
                      setVehicles((prev) =>
                        prev.map((item, i) =>
                          i === idx
                            ? { ...item, license_plate: e.target.value }
                            : item
                        )
                      )
                    }
                  />
                  <input
                    className="bo-input"
                    placeholder="ประเภทรถ เช่น รถบรรทุก 10 ล้อ ตู้ทึบ"
                    value={v.vehicle_type}
                    onChange={(e) =>
                      setVehicles((prev) =>
                        prev.map((item, i) =>
                          i === idx
                            ? { ...item, vehicle_type: e.target.value }
                            : item
                        )
                      )
                    }
                  />
                  <button
                    type="button"
                    className="bo-btn bo-btn-sm"
                    disabled={vehicles.length <= 1}
                    onClick={() =>
                      setVehicles((prev) => prev.filter((_, i) => i !== idx))
                    }
                    title="ลบแถว"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* Section 3: ตารางจุดจอดและเวลาเข้า-ออก */}
          <section style={sectionCardStyle}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                borderBottom: "1px solid #E4E4E7",
                paddingBottom: 10,
                marginBottom: 14,
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              <span style={{ fontSize: 14, fontWeight: 700 }}>
                Section 3: ตารางจุดจอดและเวลาเข้า-ออก (ลากสลับลำดับได้)
              </span>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {activeTab === "INBOUND" && outboundStops.length > 0 && (
                  <button
                    type="button"
                    className="bo-btn bo-btn-sm"
                    onClick={() => {
                      setInboundEdited(false);
                      syncInboundReverseFromOutbound(true);
                    }}
                    title="ดึงลำดับจุดจอดย้อนกลับจากเที่ยวไป (เว้นว่างเวลา)"
                  >
                    <RotateCcw size={13} />
                    <span>เรียงย้อนกลับจากเที่ยวไป</span>
                  </button>
                )}
                <button
                  type="button"
                  className={`bo-btn bo-btn-sm ${
                    activeTab === "OUTBOUND" ? "bo-btn-primary" : ""
                  }`}
                  onClick={() => handleTabSwitch("OUTBOUND")}
                >
                  เที่ยวไป (OUTBOUND)
                </button>
                <button
                  type="button"
                  className={`bo-btn bo-btn-sm ${
                    activeTab === "INBOUND" ? "bo-btn-primary" : ""
                  }`}
                  onClick={() => handleTabSwitch("INBOUND")}
                >
                  เที่ยวกลับ (INBOUND)
                </button>
              </div>
            </div>

            {/* Searchable Post Office Picker */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1.6fr auto",
                gap: 8,
                marginBottom: 12,
                alignItems: "center",
              }}
            >
              <input
                className="bo-input"
                placeholder="ค้นหาที่ทำการ (รหัส/ชื่อ)..."
                value={officeSearch}
                onChange={(e) => {
                  const val = e.target.value;
                  setOfficeSearch(val);
                  const first = postOffices.find(
                    (po) =>
                      po.office_code.toLowerCase().includes(val.toLowerCase()) ||
                      po.name.toLowerCase().includes(val.toLowerCase())
                  );
                  if (first) setSelectedOfficeId(first.id);
                }}
              />
              <select
                className="bo-select"
                value={selectedOfficeId}
                onChange={(e) => setSelectedOfficeId(e.target.value)}
              >
                {filteredPostOffices.map((po) => (
                  <option key={po.id} value={po.id}>
                    {po.office_code} — {po.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="bo-btn"
                onClick={() => addStopToTab(selectedOfficeId)}
              >
                <Plus size={15} />
                <span>เพิ่มจุดจอด</span>
              </button>
            </div>

            {tabStops.length === 0 ? (
              <div
                style={{
                  padding: 16,
                  border: "1px dashed #D6D3CE",
                  textAlign: "center",
                  fontSize: 12.5,
                  color: "#71717A",
                }}
              >
                ยังไม่มีจุดจอดในทิศทาง {activeTab} — เลือกที่ทำการด้านบนแล้วกด “เพิ่มจุดจอด”
              </div>
            ) : (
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
                      }}
                    >
                      <th style={{ padding: "8px 8px", width: 58 }}>ลำดับ</th>
                      <th style={{ padding: "8px 8px" }}>ที่ทำการไปรษณีย์</th>
                      <th style={{ padding: "8px 8px", width: 130 }}>เวลาเข้า</th>
                      <th style={{ padding: "8px 8px", width: 130 }}>เวลาออก</th>
                      <th style={{ padding: "8px 8px", width: 110 }}>จัดการ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tabStops.map((s, idx) => {
                      const po = officeLookup.get(s.post_office_id);
                      return (
                        <tr
                          key={s.uid}
                          draggable
                          onDragStart={() => setDragUid(s.uid)}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={(e) => handleDropOnStop(s.uid, e)}
                          style={{
                            borderBottom: "1px solid #E4E4E7",
                            background: dragUid === s.uid ? "#F4F4F5" : "#FFFFFF",
                          }}
                        >
                          <td className="mono-num" style={{ padding: "6px 8px" }}>
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 4,
                                cursor: "grab",
                              }}
                            >
                              <GripVertical size={14} color="#71717A" />
                              {idx + 1}
                            </span>
                          </td>
                          <td style={{ padding: "6px 8px" }}>
                            <strong className="mono-num">
                              {po?.office_code ?? ""}
                            </strong>{" "}
                            {po?.name ?? s.post_office_id}
                          </td>
                          <td style={{ padding: "6px 8px" }}>
                            <Time24Input
                              value={s.arrival_time}
                              onChange={(val) => {
                                if (activeTab === "INBOUND") setInboundEdited(true);
                                setStops((prev) =>
                                  prev.map((item) =>
                                    item.uid === s.uid
                                      ? { ...item, arrival_time: val }
                                      : item
                                  )
                                );
                              }}
                            />
                          </td>
                          <td style={{ padding: "6px 8px" }}>
                            <Time24Input
                              value={s.departure_time}
                              onChange={(val) => {
                                if (activeTab === "INBOUND") setInboundEdited(true);
                                setStops((prev) =>
                                  prev.map((item) =>
                                    item.uid === s.uid
                                      ? { ...item, departure_time: val }
                                      : item
                                  )
                                );
                              }}
                            />
                          </td>
                          <td style={{ padding: "6px 8px" }}>
                            <div style={{ display: "flex", gap: 4 }}>
                              <button
                                type="button"
                                className="bo-btn bo-btn-sm"
                                style={{ padding: "0 6px" }}
                                disabled={idx === 0}
                                onClick={() => reorderTabStop(s.uid, -1)}
                                title="เลื่อนขึ้น"
                              >
                                <ArrowUp size={13} />
                              </button>
                              <button
                                type="button"
                                className="bo-btn bo-btn-sm"
                                style={{ padding: "0 6px" }}
                                disabled={idx === tabStops.length - 1}
                                onClick={() => reorderTabStop(s.uid, 1)}
                                title="เลื่อนลง"
                              >
                                <ArrowDown size={13} />
                              </button>
                              <button
                                type="button"
                                className="bo-btn bo-btn-sm"
                                style={{ padding: "0 6px" }}
                                onClick={() => {
                                  if (activeTab === "INBOUND") setInboundEdited(true);
                                  setStops((prev) =>
                                    prev.filter((item) => item.uid !== s.uid)
                                  );
                                }}
                                title="ลบจุดจอด"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Section 4: เอกสารแนบ PDF */}
          <section style={sectionCardStyle}>
            <div
              style={{
                fontSize: 14,
                fontWeight: 700,
                borderBottom: "1px solid #E4E4E7",
                paddingBottom: 8,
                marginBottom: 14,
              }}
            >
              Section 4: เอกสารแนบ (ไฟล์สัญญา .pdf)
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                flexWrap: "wrap",
              }}
            >
              <label
                className="bo-btn"
                style={{ cursor: "pointer" }}
              >
                <Upload size={15} />
                <span>เลือกไฟล์ PDF</span>
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  style={{ display: "none" }}
                  onChange={(e) => setPdfFile(e.target.files?.[0] ?? null)}
                />
              </label>

              {pdfFile ? (
                <span className="mono-num" style={{ fontSize: 12.5, color: "#065F46" }}>
                  ไฟล์ที่เลือก: {pdfFile.name} ({Math.round(pdfFile.size / 1024)} KB)
                </span>
              ) : mode === "edit" && initialContract?.pdf_url ? (
                <a
                  href={initialContract.pdf_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="bo-btn bo-btn-sm"
                >
                  <FileText size={14} />
                  <span>พรีวิวไฟล์ PDF ปัจจุบัน</span>
                </a>
              ) : (
                <span style={{ fontSize: 12.5, color: "#71717A" }}>
                  ยังไม่ได้เลือกไฟล์ (สามารถอัปโหลดภายหลังได้ · ตรวจสอบ Magic Bytes %PDF-)
                </span>
              )}
            </div>
          </section>

          {/* Submit Footer */}
          <div
            style={{
              display: "flex",
              justifyContent: "flex-end",
              gap: 10,
              paddingTop: 4,
            }}
          >
            <button type="button" onClick={onClose} className="bo-btn">
              ยกเลิก
            </button>
            <button
              type="submit"
              className="bo-btn bo-btn-primary"
              disabled={saving}
            >
              {saving
                ? "กำลังบันทึก..."
                : mode === "replace"
                ? "บันทึกและใช้งานสัญญาใหม่ (แทนที่สัญญาเดิม)"
                : "บันทึกการแก้ไขสัญญา"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
