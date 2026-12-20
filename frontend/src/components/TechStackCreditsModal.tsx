import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { Code2, Pause, Play, ShieldCheck, Sparkles, X } from "lucide-react";

interface TechItem {
  id: string;
  shortName: string;
  name: string;
  version: string;
  category: string;
  dotColor: string;
  description: string;
  renderIcon: (size?: number) => ReactNode;
}

function TechGlyph({
  bg,
  fg = "#FFFDF9",
  label,
  size = 34,
  fontSize = 12,
}: {
  bg: string;
  fg?: string;
  label: string;
  size?: number;
  fontSize?: number;
}) {
  return (
    <span
      className="mono-num"
      style={{
        width: size,
        height: size,
        borderRadius: 4,
        background: bg,
        color: fg,
        border: "1.5px solid #1D2B44",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        fontWeight: 800,
        fontSize,
        letterSpacing: "-0.03em",
        lineHeight: 1,
        userSelect: "none",
      }}
    >
      {label}
    </span>
  );
}

const TECH_STACK_ITEMS: TechItem[] = [
  {
    id: "rust",
    shortName: "Rust",
    name: "Rust",
    version: "Edition 2024",
    category: "CORE BACKEND",
    dotColor: "#EA580C",
    description:
      "ภาษาหลักฝั่งเซิร์ฟเวอร์ ให้ประสิทธิภาพสูง ประหยัดหน่วยความจำ และตรวจสอบความปลอดภัยของหน่วยความจำตั้งแต่ตอน Compile",
    renderIcon: (size = 34) => (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none">
        <rect x="2" y="2" width="32" height="32" rx="5" fill="#1D2B44" stroke="#1D2B44" strokeWidth="2" />
        <circle cx="18" cy="18" r="10.5" stroke="#F5B700" strokeWidth="2.2" strokeDasharray="3 2.2" />
        <text
          x="18"
          y="22.5"
          textAnchor="middle"
          fill="#FFFDF9"
          fontSize="12.5"
          fontWeight="800"
          fontFamily="monospace"
        >
          Rs
        </text>
      </svg>
    ),
  },
  {
    id: "axum",
    shortName: "Axum",
    name: "Axum Web Framework",
    version: "v0.8",
    category: "REST API SERVER",
    dotColor: "#E30613",
    description:
      "เฟรมเวิร์กสร้าง REST API ทั้งหน้าแผนที่และระบบหลังบ้าน รองรับคำขอพร้อมกันจำนวนมากและการอัปโหลดไฟล์สัญญา PDF (multipart)",
    renderIcon: (size = 34) => (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none">
        <rect x="2" y="2" width="32" height="32" rx="5" fill="#E30613" stroke="#1D2B44" strokeWidth="2" />
        <path d="M18 8L26.5 26H22.2L20.5 22H15.5L13.8 26H9.5L18 8ZM19.4 18.7L18 15.2L16.6 18.7H19.4Z" fill="#FFFDF9" />
      </svg>
    ),
  },
  {
    id: "tokio",
    shortName: "Tokio",
    name: "Tokio Async Runtime",
    version: "v1.x",
    category: "ASYNC ENGINE",
    dotColor: "#0284C7",
    description:
      "Async Runtime ขับเคลื่อนการรับส่งคำขอ HTTP และการคิวรีฐานข้อมูลพร้อมกันหลายรายการอย่างลื่นไหลไม่สะดุด",
    renderIcon: (size = 34) => (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none">
        <rect x="2" y="2" width="32" height="32" rx="5" fill="#1D2B44" stroke="#1D2B44" strokeWidth="2" />
        <path d="M20 7.5L11.5 19.5H18L16 28.5L24.5 16.5H18L20 7.5Z" fill="#CBE4F0" />
      </svg>
    ),
  },
  {
    id: "sqlx",
    shortName: "SQLx",
    name: "SQLx Async Driver",
    version: "v0.8",
    category: "DATA ACCESS",
    dotColor: "#0EA5E9",
    description:
      "เชื่อมต่อ PostgreSQL แบบ Async พร้อมแปลงชนิดข้อมูลอย่างปลอดภัย และรันสคริปต์ Migration อัปเดตโครงสร้างตารางอัตโนมัติ",
    renderIcon: (size = 34) => (
      <TechGlyph bg="#0284C7" fg="#FFFDF9" label="SQLx" size={size} fontSize={9.5} />
    ),
  },
  {
    id: "postgres",
    shortName: "Postgres",
    name: "PostgreSQL",
    version: "JSONB / SQL",
    category: "RELATIONAL DATABASE",
    dotColor: "#1D4ED8",
    description:
      "ฐานข้อมูลหลักเก็บที่ทำการ เส้นทาง สัญญา รถขนส่ง ตารางเดินรถหลายเที่ยว ผู้ใช้งาน Audit Log และแคชพิกัดถนนจริงจาก OSRM",
    renderIcon: (size = 34) => (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none">
        <rect x="2" y="2" width="32" height="32" rx="5" fill="#1D4ED8" stroke="#1D2B44" strokeWidth="2" />
        <ellipse cx="18" cy="12" rx="8" ry="3.2" fill="#CBE4F0" />
        <path d="M10 12V23C10 24.8 13.6 26.2 18 26.2C22.4 26.2 26 24.8 26 23V12" stroke="#FFFDF9" strokeWidth="2" />
        <path d="M10 17.5C10 19.3 13.6 20.7 18 20.7C22.4 20.7 26 19.3 26 17.5" stroke="#CBE4F0" strokeWidth="1.7" />
      </svg>
    ),
  },
  {
    id: "decimal",
    shortName: "Decimal",
    name: "Rust Decimal",
    version: "v1.x",
    category: "FINANCIAL PRECISION",
    dotColor: "#D97706",
    description:
      "คำนวณค่าจ้างรายเดือน มูลค่าตลอดอายุสัญญา และต้นทุนต่อกิโลเมตรด้วยเลขทศนิยมแม่นยำ ป้องกันความคลาดเคลื่อนแบบ Floating-Point",
    renderIcon: (size = 34) => (
      <TechGlyph bg="#F5B700" fg="#1D2B44" label="฿.00" size={size} fontSize={10} />
    ),
  },
  {
    id: "argon2",
    shortName: "Argon2",
    name: "Argon2 & RBAC Auth",
    version: "v0.5",
    category: "SECURITY & AUTH",
    dotColor: "#6D28D9",
    description:
      "เข้ารหัสรหัสผ่านด้วย Argon2 สร้าง Session Token แบบสุ่มที่ปลอดภัย และควบคุมสิทธิ์ผู้ใช้ระดับ ADMIN / OPERATOR / VIEWER",
    renderIcon: (size = 34) => (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none">
        <path d="M18 4L28.5 8.5V17.4C28.5 24.1 24 29.4 18 31.6C12 29.4 7.5 24.1 7.5 17.4V8.5L18 4Z" fill="#1D2B44" stroke="#1D2B44" strokeWidth="2" />
        <path d="M13.5 18.2L16.6 21.3L22.8 14.8" stroke="#F5B700" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    id: "serde",
    shortName: "Serde",
    name: "Tower-HTTP & Serde",
    version: "v0.6 / v1.x",
    category: "MIDDLEWARE & JSON",
    dotColor: "#475569",
    description:
      "เสิร์ฟไฟล์ Frontend และเอกสาร PDF แปลงข้อมูล JSON ระหว่าง Rust Struct กับหน้าเว็บ พร้อมบันทึก Tracing Log ของระบบ",
    renderIcon: (size = 34) => (
      <TechGlyph bg="#334155" fg="#FFFDF9" label="{ }" size={size} fontSize={12.5} />
    ),
  },
  {
    id: "react",
    shortName: "React 18",
    name: "React 18",
    version: "v18.3",
    category: "UI FRAMEWORK",
    dotColor: "#0891B2",
    description:
      "สร้างส่วนติดต่อผู้ใช้แบบ Component ทั้งหน้าแผนที่โต้ตอบ บอร์ดเวลาเดินรถ ตารางสรุปสัญญา และระบบจัดการ Backoffice",
    renderIcon: (size = 34) => (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none">
        <rect x="2" y="2" width="32" height="32" rx="5" fill="#CBE4F0" stroke="#1D2B44" strokeWidth="2" />
        <ellipse cx="18" cy="18" rx="10.5" ry="4.2" stroke="#1D2B44" strokeWidth="1.8" />
        <ellipse cx="18" cy="18" rx="10.5" ry="4.2" transform="rotate(60 18 18)" stroke="#1D2B44" strokeWidth="1.8" />
        <ellipse cx="18" cy="18" rx="10.5" ry="4.2" transform="rotate(120 18 18)" stroke="#1D2B44" strokeWidth="1.8" />
        <circle cx="18" cy="18" r="2.5" fill="#E30613" />
      </svg>
    ),
  },
  {
    id: "typescript",
    shortName: "TS",
    name: "TypeScript",
    version: "v5.6",
    category: "TYPE SAFETY",
    dotColor: "#3178C6",
    description:
      "ตรวจสอบชนิดข้อมูลทุกจุดตั้งแต่ API Response จนถึงตารางจุดจอด ลดข้อผิดพลาดและทำให้ดูแลต่อยอดระบบได้อย่างมั่นใจ",
    renderIcon: (size = 34) => (
      <TechGlyph bg="#3178C6" fg="#FFFDF9" label="TS" size={size} fontSize={12.5} />
    ),
  },
  {
    id: "vite",
    shortName: "Vite",
    name: "Vite Bundler",
    version: "v5.4",
    category: "BUILD TOOL",
    dotColor: "#7C3AED",
    description:
      "เครื่องมือพัฒนาแบบ Hot Reload ที่รวดเร็ว และสร้าง Production Bundle ขนาดกะทัดรัดพร้อมเสิร์ฟผ่านเซิร์ฟเวอร์ Rust",
    renderIcon: (size = 34) => (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none">
        <rect x="2" y="2" width="32" height="32" rx="5" fill="#1D2B44" stroke="#1D2B44" strokeWidth="2" />
        <path d="M21 7.5L12 19.5H18L15.5 28.5L24.5 16H18.5L21 7.5Z" fill="#F5B700" />
      </svg>
    ),
  },
  {
    id: "maplibre",
    shortName: "MapLibre",
    name: "MapLibre GL JS",
    version: "v4.7",
    category: "VECTOR MAP ENGINE",
    dotColor: "#059669",
    description:
      "เอนจินแผนที่เวกเตอร์ WebGL แสดงขอบเขต 8 จังหวัด 5 ศูนย์นอกเขตรัศมี 30 กม. แม่น้ำ ภูมิประเทศ และควบคุมมุมกล้อง 2D/3D",
    renderIcon: (size = 34) => (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none">
        <rect x="2" y="2" width="32" height="32" rx="5" fill="#0F766E" stroke="#1D2B44" strokeWidth="2" />
        <path d="M18 8.5C14.4 8.5 11.5 11.4 11.5 15C11.5 19.8 18 27 18 27C18 27 24.5 19.8 24.5 15C24.5 11.4 21.6 8.5 18 8.5Z" fill="#FFFDF9" />
        <circle cx="18" cy="15" r="2.7" fill="#E30613" />
      </svg>
    ),
  },
  {
    id: "threejs",
    shortName: "Three.js",
    name: "Three.js 3D Layer",
    version: "v0.170",
    category: "3D WEBGL DIORAMA",
    dotColor: "#1D2B44",
    description:
      "วาดโมเดล 3 มิติซ้อนบน MapLibre โดยตรง ทั้งอาคารศูนย์ไปรษณีย์ (ศป.)/สาขาย่อย แนวภูเขา และรถบรรทุก 3D จำลองวิ่งตามเวลาจริง 00:00–23:59",
    renderIcon: (size = 34) => (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none">
        <rect x="2" y="2" width="32" height="32" rx="5" fill="#F4EFE6" stroke="#1D2B44" strokeWidth="2" />
        <path d="M18 7.5L26.5 12.5V23.5L18 28.5L9.5 23.5V12.5L18 7.5Z" fill="#FFFDF9" stroke="#1D2B44" strokeWidth="2" />
        <path d="M18 7.5V18M18 18L26.5 12.5M18 18L9.5 12.5M18 18V28.5" stroke="#E30613" strokeWidth="1.8" />
      </svg>
    ),
  },
  {
    id: "osrm",
    shortName: "OSRM",
    name: "OSRM Road Routing",
    version: "Road API",
    category: "ROUTE GEOMETRY",
    dotColor: "#E30613",
    description:
      "คำนวณแนวถนนจริงขาไป–ขากลับระหว่างจุดจอดแต่ละที่ทำการ พร้อมเก็บแคชลงฐานข้อมูลเพื่อให้เส้นเดินรถและรถ 3D วิ่งตามทางหลวงจริง",
    renderIcon: (size = 34) => (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none">
        <rect x="2" y="2" width="32" height="32" rx="5" fill="#E30613" stroke="#1D2B44" strokeWidth="2" />
        <path d="M10.5 25C10.5 18 25.5 18 25.5 11" stroke="#FFFDF9" strokeWidth="2.8" strokeLinecap="round" />
        <circle cx="10.5" cy="25" r="2.8" fill="#F5B700" stroke="#1D2B44" strokeWidth="1.2" />
        <circle cx="25.5" cy="11" r="2.8" fill="#FFFDF9" stroke="#1D2B44" strokeWidth="1.2" />
      </svg>
    ),
  },
  {
    id: "router",
    shortName: "Router",
    name: "React Router",
    version: "v6.28",
    category: "NAVIGATION & SHARE URL",
    dotColor: "#BE123C",
    description:
      "จัดการเส้นทางระหว่างแผนที่สาธารณะ (/) กับระบบ Backoffice (/backoffice/*) พร้อมซิงก์ตัวกรองและเส้นทางที่เลือกผ่านลิงก์แชร์",
    renderIcon: (size = 34) => (
      <TechGlyph bg="#BE123C" fg="#FFFDF9" label="RR6" size={size} fontSize={10.5} />
    ),
  },
  {
    id: "fonts-export",
    shortName: "Export/UI",
    name: "Offline Fonts & Export",
    version: "PNG / CSV / A4",
    category: "TYPOGRAPHY & PRINT",
    dotColor: "#B45309",
    description:
      "ฝังฟอนต์ไทย/ตัวเลขตรงแนว (@fontsource) และ Lucide Icons ในตัวระบบ พร้อมส่งออกภาพแผนที่ PNG, ไฟล์ CSV และพิมพ์ใบตารางเวลา A4",
    renderIcon: (size = 34) => (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none">
        <rect x="2" y="2" width="32" height="32" rx="5" fill="#F5B700" stroke="#1D2B44" strokeWidth="2" />
        <rect x="9.5" y="10" width="17" height="16" rx="2" fill="#FFFDF9" stroke="#1D2B44" strokeWidth="1.8" />
        <path d="M13 14.5H23M13 18.5H20.5M13 22.5H18" stroke="#E30613" strokeWidth="2" strokeLinecap="round" />
      </svg>
    ),
  },
];

interface SphereNode {
  item: TechItem;
  x: number;
  y: number;
  z: number;
}

function buildFibonacciSphere(items: TechItem[]): SphereNode[] {
  const n = items.length;
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  return items.map((item, idx) => {
    const y = 1 - (idx / Math.max(1, n - 1)) * 2;
    const radius = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * idx;
    return {
      item,
      x: Math.cos(theta) * radius,
      y,
      z: Math.sin(theta) * radius,
    };
  });
}

function rotatePoint(x: number, y: number, z: number, rx: number, ry: number) {
  const cosY = Math.cos(ry);
  const sinY = Math.sin(ry);
  const x1 = x * cosY + z * sinY;
  const z1 = -x * sinY + z * cosY;

  const cosX = Math.cos(rx);
  const sinX = Math.sin(rx);
  const y2 = y * cosX - z1 * sinX;
  const z2 = y * sinX + z1 * cosX;

  return { x: x1, y: y2, z: z2 };
}

/**
 * Vintage Thailand Post Heritage × Megamind Mascot (Navy #1D2B44, Post Red #E30613,
 * Post Gold #F5B700, Sky Pastel #CBE4F0, Kraft #F4EFE6 — no neon/cyberpunk).
 */
function MegamindPostalMascotSvg() {
  return (
    <svg
      viewBox="0 0 220 220"
      width="100%"
      height="100%"
      style={{ display: "block" }}
      aria-label="Megamind Thailand Post Mascot"
    >
      {/* Vintage Postal Navy Backdrop with subtle retro stamp border */}
      <rect width="220" height="220" rx="6" fill="#1D2B44" />
      <rect
        x="8"
        y="8"
        width="204"
        height="204"
        rx="4"
        fill="none"
        stroke="#CBE4F0"
        strokeWidth="1.5"
        strokeDasharray="4 4"
        opacity="0.45"
      />

      {/* Warm Vintage Sunburst Disc behind character */}
      <circle cx="110" cy="100" r="68" fill="#273A5B" />
      <circle cx="110" cy="100" r="52" fill="#CBE4F0" opacity="0.16" />

      {/* Crescent Moon & Vintage Gold Stars */}
      <path
        d="M36 30C29 35 27 44 32 51C37 58 46 60 53 55C45 55 39 49 38 41C37 37 38 33 36 30Z"
        fill="#F5B700"
      />
      <path d="M170 30L172.4 36L178.5 38.4L172.4 40.8L170 46.8L167.6 40.8L161.5 38.4L167.6 36L170 30Z" fill="#F5B700" />
      <path d="M186 68L187.8 72L192 73.8L187.8 75.5L186 79.5L184.2 75.5L180 73.8L184.2 72L186 68Z" fill="#CBE4F0" />
      <circle cx="44" cy="92" r="2.4" fill="#CBE4F0" opacity="0.85" />
      <circle cx="176" cy="116" r="2.2" fill="#F5B700" opacity="0.8" />

      {/* Kraft Ground Platform */}
      <rect x="38" y="182" width="144" height="11" rx="3" fill="#F5B700" stroke="#1D2B44" strokeWidth="2.5" />

      {/* Body / Postal Jacket */}
      <path
        d="M72 138C72 126 84 120 110 120C136 120 148 126 148 138L154 182H66L72 138Z"
        fill="#FFFDF9"
        stroke="#1D2B44"
        strokeWidth="3.5"
      />
      {/* Jacket Lapels & Center Stripe */}
      <path d="M110 132V182" stroke="#1D2B44" strokeWidth="2.5" />
      <rect x="82" y="150" width="18" height="12" rx="2" fill="#E30613" stroke="#1D2B44" strokeWidth="2" />
      <path d="M85 154L91 158L97 154" stroke="#FFFDF9" strokeWidth="1.6" fill="none" />

      {/* Megamind Iconic Big-Brain Silhouette (Pastel Sky Blue #6CB4EE -> #3B82C4) */}
      <path
        d="M110 38C82 38 66 56 68 82C69 96 76 112 85 121C92 128 100 132 110 132C120 132 128 128 135 121C144 112 151 96 152 82C154 56 138 38 110 38Z"
        fill="#7CC0E8"
        stroke="#1D2B44"
        strokeWidth="3.5"
      />
      {/* Crisp Retro Print Highlight */}
      <ellipse cx="92" cy="60" rx="13" ry="7.5" transform="rotate(-24 92 60)" fill="#FFFDF9" opacity="0.55" />
      {/* Gold Genius Idea Spark */}
      <path d="M110 22V31M98 25L103 33M122 25L117 33" stroke="#F5B700" strokeWidth="3" strokeLinecap="round" />

      {/* Ears */}
      <circle cx="67" cy="96" r="7.5" fill="#7CC0E8" stroke="#1D2B44" strokeWidth="3" />
      <circle cx="153" cy="96" r="7.5" fill="#7CC0E8" stroke="#1D2B44" strokeWidth="3" />

      {/* Expressive Oversized Glasses */}
      <circle cx="93" cy="94" r="16.5" fill="#FFFDF9" stroke="#1D2B44" strokeWidth="3.5" />
      <circle cx="127" cy="94" r="16.5" fill="#FFFDF9" stroke="#1D2B44" strokeWidth="3.5" />
      <path d="M109.5 94H110.5" stroke="#1D2B44" strokeWidth="3.5" strokeLinecap="round" />
      <circle cx="95" cy="95" r="8" fill="#1D2B44" />
      <circle cx="125" cy="95" r="8" fill="#1D2B44" />
      <circle cx="95" cy="95" r="4.5" fill="#F5B700" />
      <circle cx="125" cy="95" r="4.5" fill="#F5B700" />
      <circle cx="95" cy="95" r="2.4" fill="#1D2B44" />
      <circle cx="125" cy="95" r="2.4" fill="#1D2B44" />
      <circle cx="98" cy="91.5" r="2.5" fill="#FFFDF9" />
      <circle cx="128" cy="91.5" r="2.5" fill="#FFFDF9" />

      {/* Confident Smile & Goatee */}
      <path d="M101 115C105 120 115 120 119 115" stroke="#1D2B44" strokeWidth="2.8" strokeLinecap="round" fill="none" />
      <path d="M106 125L110 130L114 125Z" fill="#1D2B44" />

      {/* Thailand Post Red Scarf (#E30613) */}
      <rect x="75" y="127" width="70" height="14" rx="4" fill="#E30613" stroke="#1D2B44" strokeWidth="3" />
      <path
        d="M126 138L142 138L146 161L132 163L126 138Z"
        fill="#E30613"
        stroke="#1D2B44"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <line x1="86" y1="134" x2="102" y2="134" stroke="#F5B700" strokeWidth="2.6" strokeLinecap="round" />

      {/* Vintage Postcard </> Code Tag */}
      <g transform="translate(147, 152) rotate(-8)">
        <rect x="0" y="0" width="36" height="24" rx="4" fill="#F4EFE6" stroke="#1D2B44" strokeWidth="2.6" />
        <text
          x="18"
          y="15.5"
          textAnchor="middle"
          fill="#E30613"
          fontSize="11.5"
          fontWeight="800"
          fontFamily="monospace"
        >
          &lt;/&gt;
        </text>
      </g>
    </svg>
  );
}

interface Props {
  open: boolean;
  onClose: () => void;
}

export function TechStackCreditsModal({ open, onClose }: Props) {
  const [selectedId, setSelectedId] = useState<string>(TECH_STACK_ITEMS[0].id);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [hoveredCloudId, setHoveredCloudId] = useState<string | null>(null);
  const [, setFrameTick] = useState<number>(0);

  const sphereNodes = useMemo(() => buildFibonacciSphere(TECH_STACK_ITEMS), []);

  const rotRef = useRef({ x: 0.24, y: 0.42 });
  const targetRotRef = useRef<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{
    active: boolean;
    lastX: number;
    lastY: number;
    moved: boolean;
  }>({ active: false, lastX: 0, lastY: 0, moved: false });
  const playingRef = useRef(isPlaying);
  const hoveredRef = useRef(false);

  useEffect(() => {
    playingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    hoveredRef.current = hoveredCloudId !== null;
  }, [hoveredCloudId]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    let rafId = 0;
    const step = () => {
      if (!dragRef.current.active) {
        if (targetRotRef.current) {
          const dx = targetRotRef.current.x - rotRef.current.x;
          const dy = targetRotRef.current.y - rotRef.current.y;
          rotRef.current.x += dx * 0.14;
          rotRef.current.y += dy * 0.14;
          if (Math.abs(dx) < 0.008 && Math.abs(dy) < 0.008) {
            targetRotRef.current = null;
          }
          setFrameTick((t) => (t + 1) % 100000);
        } else if (playingRef.current && !hoveredRef.current) {
          rotRef.current.y += 0.0055;
          rotRef.current.x = Math.sin(rotRef.current.y * 0.35) * 0.24;
          setFrameTick((t) => (t + 1) % 100000);
        }
      }
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [open]);

  const focusNodeInCloud = (id: string) => {
    setSelectedId(id);
    const node = sphereNodes.find((n) => n.item.id === id);
    if (!node) return;
    const targetY = -Math.atan2(node.x, node.z);
    const horiz = Math.hypot(node.x, node.z);
    const targetX = Math.atan2(node.y, horiz);
    const curY = rotRef.current.y;
    const deltaY =
      (((targetY - curY + Math.PI) % (Math.PI * 2)) + Math.PI * 2) %
        (Math.PI * 2) -
      Math.PI;
    targetRotRef.current = { x: targetX, y: curY + deltaY };
  };

  const handleCloudPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    targetRotRef.current = null;
    dragRef.current = {
      active: true,
      lastX: e.clientX,
      lastY: e.clientY,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleCloudPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.lastX;
    const dy = e.clientY - dragRef.current.lastY;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
      dragRef.current.moved = true;
    }
    rotRef.current.y += dx * 0.009;
    rotRef.current.x = Math.max(
      -1.2,
      Math.min(1.2, rotRef.current.x + dy * 0.009)
    );
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;
    setFrameTick((t) => (t + 1) % 100000);
  };

  const handleCloudPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    dragRef.current.active = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  if (!open) return null;

  const selectedTech =
    TECH_STACK_ITEMS.find((t) => t.id === selectedId) ?? TECH_STACK_ITEMS[0];

  const projectedNodes = sphereNodes
    .map((node) => {
      const p = rotatePoint(
        node.x,
        node.y,
        node.z,
        rotRef.current.x,
        rotRef.current.y
      );
      const depth = (p.z + 1) / 2;
      return {
        item: node.item,
        px: p.x,
        py: p.y,
        pz: p.z,
        depth,
      };
    })
    .sort((a, b) => a.pz - b.pz);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="megamind-credits-title"
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 75,
        background: "rgba(29, 43, 68, 0.62)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
    >
      {/* Tactile Retro-Print Postal Card (strictly follows landing.md) */}
      <div
        className="diorama-panel"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(880px, calc(100vw - 24px))",
          maxHeight: "calc(100vh - 28px)",
          background: "#FFFDF9",
          border: "2px solid #1D2B44",
          boxShadow: "6px 6px 0px #1D2B44",
          borderRadius: 6,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          position: "relative",
        }}
      >
        {/* Official Airmail Stripe (Red #E30613 / White #FFFDF9 / Navy #1D2B44) */}
        <div className="airmail-stripe" style={{ flexShrink: 0 }} />

        {/* Top-Right Tactile Close Button */}
        <button
          type="button"
          className="diorama-btn"
          onClick={onClose}
          aria-label="ปิดหน้าต่าง"
          title="ปิดหน้าต่าง (ESC)"
          style={{
            position: "absolute",
            top: 18,
            right: 18,
            zIndex: 5,
            width: 34,
            height: 34,
            padding: 0,
            borderRadius: 4,
            boxShadow: "2px 2px 0px #1D2B44",
          }}
        >
          <X size={16} />
        </button>

        {/* Scrollable Postcard Body */}
        <div
          className="bo-scroll"
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: "auto",
            padding: "22px 24px 20px",
            display: "flex",
            flexDirection: "column",
            gap: 20,
          }}
        >
          {/* TOP HERO: Commemorative Postal Polaroid + Bio */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 22,
              flexWrap: "wrap",
            }}
          >
            {/* Tilted Retro-Print Postal Polaroid */}
            <div
              style={{
                width: 208,
                flexShrink: 0,
                background: "#FFFDF9",
                borderRadius: 4,
                border: "2px solid #1D2B44",
                boxShadow: "4px 4px 0px #1D2B44",
                padding: "10px 10px 11px",
                transform: "rotate(-2deg)",
              }}
            >
              <div
                style={{
                  width: "100%",
                  aspectRatio: "1 / 1",
                  borderRadius: 4,
                  border: "1.5px solid #1D2B44",
                  overflow: "hidden",
                }}
              >
                <MegamindPostalMascotSvg />
              </div>
              <div
                style={{
                  marginTop: 9,
                  padding: "0 2px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 6,
                }}
              >
                <span
                  className="mono-num"
                  style={{
                    fontSize: 10.5,
                    fontWeight: 700,
                    color: "#1D2B44",
                    letterSpacing: "0.04em",
                  }}
                >
                  MEGAMIND LAB
                </span>
                <span
                  className="mono-num"
                  style={{
                    fontSize: 9.5,
                    fontWeight: 800,
                    color: "#1D2B44",
                    background: "#F5B700",
                    border: "1.5px solid #1D2B44",
                    padding: "1px 6px",
                    borderRadius: 3,
                  }}
                >
                  RUST &amp; 3D
                </span>
              </div>
            </div>

            {/* Right Bio Column */}
            <div style={{ flex: "1 1 360px", minWidth: 0, paddingRight: 32 }}>
              {/* Thailand Post Red Tag + Postmark Stamp */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  flexWrap: "wrap",
                  marginBottom: 10,
                }}
              >
                <span
                  className="mono-num"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 5,
                    padding: "4px 10px",
                    borderRadius: 4,
                    background: "#E30613",
                    color: "#FFFDF9",
                    border: "2px solid #1D2B44",
                    boxShadow: "2px 2px 0px #1D2B44",
                    fontSize: 11,
                    fontWeight: 700,
                    letterSpacing: "0.03em",
                  }}
                >
                  <Sparkles size={12} color="#F5B700" />
                  <span>CRAFT &amp; DESIGN BY MEGAMIND</span>
                </span>

                <span className="postmark-stamp" style={{ padding: "3px 10px" }}>
                  THP REGION 6
                </span>
              </div>

              {/* Display Heading (Anuphan / Kanit) */}
              <h2
                id="megamind-credits-title"
                style={{
                  margin: 0,
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  flexWrap: "wrap",
                  fontFamily: "var(--font-display)",
                  fontSize: 26,
                  fontWeight: 700,
                  color: "#1D2B44",
                  lineHeight: 1.2,
                }}
              >
                <span>นักพัฒนา</span>
                <span
                  style={{
                    display: "inline-block",
                    background: "#F5B700",
                    color: "#1D2B44",
                    border: "2px solid #1D2B44",
                    boxShadow: "3px 3px 0px #1D2B44",
                    padding: "1px 14px",
                    borderRadius: 4,
                    fontSize: 24,
                  }}
                >
                  Megamind
                </span>
              </h2>

              <div
                className="mono-num"
                style={{
                  marginTop: 7,
                  fontSize: 12,
                  color: "#52525B",
                  fontWeight: 600,
                }}
              >
                Full-Stack Rust Craftsman • Tactile 3D Postal Diorama &amp; UI/UX
              </div>

              {/* Kraft Paper Story Postcard (#F4EFE6 + 2px #1D2B44) */}
              <div
                style={{
                  marginTop: 12,
                  background: "#F4EFE6",
                  border: "2px solid #1D2B44",
                  boxShadow: "3px 3px 0px #1D2B44",
                  borderRadius: 4,
                  padding: "12px 15px",
                  fontSize: 13.5,
                  color: "#1D2B44",
                  lineHeight: 1.65,
                }}
              >
                “<strong>Megamind</strong>” พัฒนาระบบนี้โดยผสานความเร็วและความปลอดภัยของ{" "}
                <strong
                  style={{
                    color: "#E30613",
                    borderBottom: "2px solid #E30613",
                    paddingBottom: 1,
                  }}
                >
                  Rust + 3D GIS
                </strong>{" "}
                เข้ากับงานออกแบบแผนที่จำลอง 3 มิติสไตล์ไปรษณีย์ไทยและตารางบริหารสัญญาที่อ่านง่าย
                ใช้งานได้จริงสำหรับบุคลากรสำนักงานไปรษณีย์เขต 6
              </div>
            </div>
          </div>

          {/* BOTTOM SECTION: Tech Stack & Interactive 3D Diorama Cloud */}
          <div>
            {/* Section Header */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
                flexWrap: "wrap",
                marginBottom: 12,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                <span
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 4,
                    background: "#CBE4F0",
                    border: "2px solid #1D2B44",
                    boxShadow: "2px 2px 0px #1D2B44",
                    color: "#1D2B44",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Code2 size={15} />
                </span>
                <span
                  style={{
                    fontFamily: "var(--font-display)",
                    fontSize: 16.5,
                    fontWeight: 700,
                    color: "#1D2B44",
                  }}
                >
                  Tech Stack ที่ใช้พัฒนาเว็บไซต์นี้
                </span>
              </div>

              <span
                className="mono-num"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "4px 10px",
                  borderRadius: 4,
                  background: "#FFFDF9",
                  border: "2px solid #1D2B44",
                  boxShadow: "2px 2px 0px #1D2B44",
                  fontSize: 11,
                  fontWeight: 700,
                  color: "#1D2B44",
                }}
              >
                <ShieldCheck size={13} color="#E30613" />
                <span>{TECH_STACK_ITEMS.length} TECHNOLOGIES • 3D CLOUD</span>
              </span>
            </div>

            {/* 2-Column Interactive Split */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
                gap: 16,
                alignItems: "stretch",
              }}
            >
              {/* Left: Kraft-Paper Map Board 3D Rotating Tech Cloud */}
              <div
                onPointerDown={handleCloudPointerDown}
                onPointerMove={handleCloudPointerMove}
                onPointerUp={handleCloudPointerUp}
                onPointerCancel={handleCloudPointerUp}
                style={{
                  position: "relative",
                  height: 282,
                  backgroundColor: "#F4EFE6",
                  backgroundImage:
                    "radial-gradient(#D4CBB8 1.2px, transparent 1.2px)",
                  backgroundSize: "16px 16px",
                  border: "2px solid #1D2B44",
                  boxShadow: "4px 4px 0px #1D2B44",
                  borderRadius: 4,
                  overflow: "hidden",
                  cursor: dragRef.current.active ? "grabbing" : "grab",
                  userSelect: "none",
                  touchAction: "none",
                }}
                title="ลากเพื่อหมุนกลุ่มไอคอน 3D หรือคลิกไอคอนเพื่อดูรายละเอียด"
              >
                {/* Pause / Play Tactile Button */}
                <button
                  type="button"
                  className="diorama-btn"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => setIsPlaying((v) => !v)}
                  title={isPlaying ? "หยุดการหมุน 3D Cloud" : "เล่นการหมุน 3D Cloud"}
                  aria-label={isPlaying ? "หยุดการหมุน" : "เล่นการหมุน"}
                  style={{
                    position: "absolute",
                    top: 10,
                    right: 10,
                    zIndex: 120,
                    width: 30,
                    height: 30,
                    padding: 0,
                    borderRadius: 4,
                    boxShadow: "2px 2px 0px #1D2B44",
                  }}
                >
                  {isPlaying ? <Pause size={13} /> : <Play size={13} />}
                </button>

                {/* Subtle Map Legend Hint */}
                <div
                  className="mono-num"
                  style={{
                    position: "absolute",
                    left: 10,
                    bottom: 8,
                    fontSize: 10,
                    fontWeight: 700,
                    color: "#52525B",
                    background: "rgba(255, 253, 249, 0.88)",
                    border: "1px solid #1D2B44",
                    borderRadius: 3,
                    padding: "1px 6px",
                    pointerEvents: "none",
                  }}
                >
                  DRAG TO SPIN • CLICK ICON
                </div>

                {/* Projected 3D Tech Stamps */}
                {projectedNodes.map(({ item, px, py, depth }) => {
                  const isSelected = item.id === selectedTech.id;
                  const isHovered = item.id === hoveredCloudId;
                  const scale =
                    (0.6 + depth * 0.52) *
                    (isSelected ? 1.14 : isHovered ? 1.08 : 1);
                  const opacity = isSelected ? 1 : 0.4 + depth * 0.6;
                  const leftPct = 50 + px * 35;
                  const topPct = 50 + py * 37;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onMouseEnter={() => setHoveredCloudId(item.id)}
                      onMouseLeave={() =>
                        setHoveredCloudId((prev) =>
                          prev === item.id ? null : prev
                        )
                      }
                      onClick={() => {
                        if (!dragRef.current.moved) {
                          focusNodeInCloud(item.id);
                        }
                      }}
                      title={`${item.name} (${item.version})`}
                      style={{
                        position: "absolute",
                        left: `${leftPct}%`,
                        top: `${topPct}%`,
                        transform: `translate(-50%, -50%) scale(${scale.toFixed(3)})`,
                        opacity,
                        zIndex: isSelected ? 110 : Math.round(depth * 90),
                        border: isSelected
                          ? "2px solid #1D2B44"
                          : "2px solid transparent",
                        padding: 3,
                        borderRadius: 6,
                        background: isSelected ? "#F5B700" : "transparent",
                        boxShadow: isSelected
                          ? "3px 3px 0px #1D2B44"
                          : "none",
                        cursor: "pointer",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        transition:
                          "box-shadow 0.14s ease, background-color 0.14s ease",
                      }}
                    >
                      {item.renderIcon(34)}
                    </button>
                  );
                })}
              </div>

              {/* Right: Active Tech Detail Ticket + Stamp Pill Selector */}
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 12,
                  justifyContent: "space-between",
                }}
              >
                {/* Selected Tech Spotlight Ticket */}
                <div
                  style={{
                    background: "#FFFDF9",
                    border: "2px solid #1D2B44",
                    borderTop: "4px solid #E30613",
                    boxShadow: "4px 4px 0px #1D2B44",
                    borderRadius: 4,
                    padding: "14px 16px",
                    flex: "1 1 auto",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "center",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 11,
                        minWidth: 0,
                      }}
                    >
                      <div
                        style={{
                          width: 44,
                          height: 44,
                          borderRadius: 4,
                          background: "#F4EFE6",
                          border: "2px solid #1D2B44",
                          boxShadow: "2px 2px 0px #1D2B44",
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          flexShrink: 0,
                        }}
                      >
                        {selectedTech.renderIcon(30)}
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div
                          className="mono-num"
                          style={{
                            fontSize: 10.5,
                            fontWeight: 700,
                            color: "#E30613",
                            letterSpacing: "0.06em",
                          }}
                        >
                          {selectedTech.category}
                        </div>
                        <div
                          style={{
                            fontFamily: "var(--font-display)",
                            fontSize: 18,
                            fontWeight: 700,
                            color: "#1D2B44",
                            lineHeight: 1.2,
                            marginTop: 1,
                          }}
                        >
                          {selectedTech.name}
                        </div>
                      </div>
                    </div>

                    <span
                      className="mono-num"
                      style={{
                        fontSize: 11,
                        fontWeight: 800,
                        color: "#1D2B44",
                        background: "#F5B700",
                        border: "1.5px solid #1D2B44",
                        borderRadius: 4,
                        padding: "2px 8px",
                        whiteSpace: "nowrap",
                        flexShrink: 0,
                      }}
                    >
                      {selectedTech.version}
                    </span>
                  </div>

                  <p
                    style={{
                      margin: "11px 0 0",
                      paddingTop: 10,
                      borderTop: "1.5px dashed #D6D0C4",
                      fontSize: 13.5,
                      color: "#1D2B44",
                      lineHeight: 1.6,
                    }}
                  >
                    {selectedTech.description}
                  </p>
                </div>

                {/* Tactile Stamp Pill Selector Box */}
                <div
                  style={{
                    background: "#F4EFE6",
                    border: "2px solid #1D2B44",
                    boxShadow: "4px 4px 0px #1D2B44",
                    borderRadius: 4,
                    padding: "10px 11px",
                    display: "flex",
                    flexWrap: "wrap",
                    gap: 6,
                  }}
                >
                  {TECH_STACK_ITEMS.map((item) => {
                    const active = item.id === selectedTech.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => focusNodeInCloud(item.id)}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 5,
                          padding: "4px 9px",
                          borderRadius: 4,
                          border: "1.5px solid #1D2B44",
                          background: active ? "#1D2B44" : "#FFFDF9",
                          color: active ? "#FFFDF9" : "#1D2B44",
                          boxShadow: active
                            ? "2px 2px 0px #E30613"
                            : "1px 1px 0px #1D2B44",
                          fontFamily: "var(--font-mono)",
                          fontSize: 11,
                          fontWeight: 700,
                          cursor: "pointer",
                          transition:
                            "background-color 0.12s ease, transform 0.1s ease",
                        }}
                      >
                        <span
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: "50%",
                            background: active ? "#F5B700" : item.dotColor,
                            border: "1px solid #1D2B44",
                            flexShrink: 0,
                          }}
                        />
                        <span>{item.shortName}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Postal Card Footer */}
        <div
          style={{
            padding: "11px 24px",
            borderTop: "2px solid #1D2B44",
            background: "#F4EFE6",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
            flexShrink: 0,
          }}
        >
          <span
            className="mono-num"
            style={{ fontSize: 12, color: "#1D2B44", fontWeight: 700 }}
          >
            Craft &amp; Design by Megamind • Tactile 3D Postal Diorama
          </span>
          <button
            type="button"
            className="diorama-btn diorama-btn-red"
            onClick={onClose}
            style={{ padding: "6px 18px", fontSize: 13 }}
          >
            ปิดหน้าต่าง
          </button>
        </div>
      </div>
    </div>
  );
}
