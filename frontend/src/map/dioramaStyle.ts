import maplibregl, { type Map as MapLibreMap, type StyleSpecification } from "maplibre-gl";

/**
 * 8 Lower-Northern Provinces of Thailand (ภาคเหนือตอนล่าง):
 * ตาก, สุโขทัย, กำแพงเพชร, พิษณุโลก, พิจิตร, เพชรบูรณ์, นครสวรรค์, อุทัยธานี
 * Tactile Diorama palette: craft-paper tones around #F4EFE6, rivers #CBE4F0, roads #FFFFFF.
 */

// Shared border chains (matching vertices cleanly between neighboring provinces)
const B_TAK_SUKHOTHAI: [number, number][] = [
  [99.32, 17.72],
  [99.28, 17.48],
  [99.34, 17.28],
  [99.30, 17.10],
  [99.33, 16.95],
];

const B_TAK_KAMPHAENG: [number, number][] = [
  [99.33, 16.95],
  [99.26, 16.75],
  [99.22, 16.58],
  [99.14, 16.40],
  [99.10, 16.22],
  [99.07, 16.02],
  [99.06, 15.86],
  [99.08, 15.78],
];

const B_TAK_NAKHONSAWAN: [number, number][] = [
  [99.08, 15.78],
  [99.05, 15.60],
  [99.04, 15.44],
];

const B_SUKHOTHAI_PHITSANULOK: [number, number][] = [
  [99.96, 17.70],
  [100.06, 17.50],
  [100.04, 17.30],
  [100.00, 17.10],
  [99.97, 16.92],
  [99.92, 16.76],
  [99.90, 16.65],
];

const B_SUKHOTHAI_KAMPHAENG: [number, number][] = [
  [99.90, 16.65],
  [99.76, 16.72],
  [99.60, 16.79],
  [99.45, 16.88],
  [99.33, 16.95],
];

const B_KAMPHAENG_PHITSANULOK: [number, number][] = [
  [99.90, 16.65],
  [99.95, 16.56],
  [99.99, 16.49],
];

const B_KAMPHAENG_PHICHIT: [number, number][] = [
  [99.99, 16.49],
  [100.02, 16.34],
  [100.01, 16.18],
  [99.98, 16.02],
  [99.95, 15.89],
];

const B_KAMPHAENG_NAKHONSAWAN: [number, number][] = [
  [99.95, 15.89],
  [99.75, 15.86],
  [99.52, 15.84],
  [99.30, 15.81],
  [99.08, 15.78],
];

const B_PHITSANULOK_PHICHIT: [number, number][] = [
  [99.99, 16.49],
  [100.18, 16.51],
  [100.38, 16.52],
  [100.56, 16.49],
  [100.72, 16.45],
];

const B_PHITSANULOK_PHETCHABUN: [number, number][] = [
  [101.08, 17.16],
  [101.04, 16.96],
  [100.98, 16.78],
  [100.89, 16.62],
  [100.78, 16.52],
  [100.72, 16.45],
];

const B_PHICHIT_PHETCHABUN: [number, number][] = [
  [100.72, 16.45],
  [100.75, 16.28],
  [100.74, 16.12],
  [100.72, 15.98],
  [100.68, 15.92],
];

const B_PHICHIT_NAKHONSAWAN: [number, number][] = [
  [100.68, 15.92],
  [100.50, 15.91],
  [100.32, 15.90],
  [100.14, 15.89],
  [99.95, 15.89],
];

const B_PHETCHABUN_NAKHONSAWAN: [number, number][] = [
  [100.68, 15.92],
  [100.72, 15.80],
  [100.76, 15.66],
  [100.78, 15.52],
];

const B_NAKHONSAWAN_UTHAI: [number, number][] = [
  [100.09, 15.40],
  [99.96, 15.49],
  [99.80, 15.55],
  [99.62, 15.56],
  [99.42, 15.54],
  [99.22, 15.49],
  [99.04, 15.44],
];

const rev = (pts: [number, number][]): [number, number][] => [...pts].reverse();

/** Chaikin corner-cutting for smooth organic river curves */
function smoothLine(pts: [number, number][], iterations = 2): [number, number][] {
  if (pts.length < 3) return pts;
  let curr = pts;
  for (let it = 0; it < iterations; it++) {
    const next: [number, number][] = [curr[0]];
    for (let i = 0; i < curr.length - 1; i++) {
      const [x0, y0] = curr[i];
      const [x1, y1] = curr[i + 1];
      next.push([
        Number((0.75 * x0 + 0.25 * x1).toFixed(5)),
        Number((0.75 * y0 + 0.25 * y1).toFixed(5)),
      ]);
      next.push([
        Number((0.25 * x0 + 0.75 * x1).toFixed(5)),
        Number((0.25 * y0 + 0.75 * y1).toFixed(5)),
      ]);
    }
    next.push(curr[curr.length - 1]);
    curr = next;
  }
  return curr;
}

/** Chaikin corner-cutting for closed topographic contour rings */
function smoothRing(ring: [number, number][], iterations = 2): [number, number][] {
  if (ring.length < 4) return ring;
  let open = ring.slice(0, -1);
  for (let it = 0; it < iterations; it++) {
    const next: [number, number][] = [];
    const n = open.length;
    for (let i = 0; i < n; i++) {
      const [x0, y0] = open[i];
      const [x1, y1] = open[(i + 1) % n];
      next.push([
        Number((0.75 * x0 + 0.25 * x1).toFixed(5)),
        Number((0.75 * y0 + 0.25 * y1).toFixed(5)),
      ]);
      next.push([
        Number((0.25 * x0 + 0.75 * x1).toFixed(5)),
        Number((0.25 * y0 + 0.75 * y1).toFixed(5)),
      ]);
    }
    open = next;
  }
  return [...open, open[0]];
}

interface ExternalHubSpec {
  code: string;
  name: string;
  lat: number;
  lng: number;
  radiusKm: number;
  tone: string;
}

const EXTERNAL_HUB_SPECS: ExternalHubSpec[] = [
  { code: "AYA", name: "อยุธยา", lat: 14.3846, lng: 100.5374, radiusKm: 30, tone: "#F5EFE2" },
  { code: "KKN", name: "ขอนแก่น", lat: 16.5028, lng: 102.8328, radiusKm: 30, tone: "#F7F2E8" },
  { code: "UDN", name: "อุดรธานี", lat: 17.3240, lng: 102.8437, radiusKm: 30, tone: "#F3EDE0" },
  { code: "LPN", name: "ลำพูน", lat: 18.6257, lng: 99.0489, radiusKm: 30, tone: "#F6F1E6" },
  { code: "DCH", name: "เด่นชัย", lat: 17.9799, lng: 100.0903, radiusKm: 30, tone: "#EFE9DC" },
];

function createCircleRingCW(
  latDeg: number,
  lngDeg: number,
  radiusKm: number,
  steps = 48
): [number, number][] {
  const dLat = radiusKm / 110.574;
  const dLng = radiusKm / (111.32 * Math.cos((latDeg * Math.PI) / 180));
  const ring: [number, number][] = [];
  for (let i = 0; i < steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    ring.push([
      Number((lngDeg + dLng * Math.sin(theta)).toFixed(6)),
      Number((latDeg + dLat * Math.cos(theta)).toFixed(6)),
    ]);
  }
  ring.push(ring[0]);
  return ring;
}

const EXTERNAL_HUB_RINGS_CW = EXTERNAL_HUB_SPECS.map((hub) => ({
  ...hub,
  cwRing: createCircleRingCW(hub.lat, hub.lng, hub.radiusKm),
}));

const PROVINCES_GEOJSON: GeoJSON.FeatureCollection = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      properties: { code: "TAK", name: "ตาก", tone: "#F3EDE0" },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [97.72, 17.64],
            [98.02, 17.78],
            [98.35, 17.74],
            [98.68, 17.68],
            [99.02, 17.64],
            [99.32, 17.72],
            ...B_TAK_SUKHOTHAI.slice(1),
            ...B_TAK_KAMPHAENG.slice(1),
            ...B_TAK_NAKHONSAWAN.slice(1),
            [98.96, 15.26],
            [98.82, 15.08],
            [98.60, 15.14],
            [98.48, 15.36],
            [98.54, 15.64],
            [98.60, 15.95],
            [98.68, 16.25],
            [98.64, 16.52],
            [98.48, 16.74],
            [98.26, 16.92],
            [98.04, 17.16],
            [97.86, 17.42],
            [97.72, 17.64],
          ],
        ],
      },
    },
    {
      type: "Feature",
      properties: { code: "STI", name: "สุโขทัย", tone: "#F7F2E8" },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [99.32, 17.72],
            [99.55, 17.82],
            [99.78, 17.78],
            [99.96, 17.70],
            ...B_SUKHOTHAI_PHITSANULOK.slice(1),
            ...B_SUKHOTHAI_KAMPHAENG.slice(1),
            ...rev(B_TAK_SUKHOTHAI).slice(1),
          ],
        ],
      },
    },
    {
      type: "Feature",
      properties: { code: "KPT", name: "กำแพงเพชร", tone: "#EFE7D6" },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [99.33, 16.95],
            ...rev(B_SUKHOTHAI_KAMPHAENG).slice(1),
            ...B_KAMPHAENG_PHITSANULOK.slice(1),
            ...B_KAMPHAENG_PHICHIT.slice(1),
            ...B_KAMPHAENG_NAKHONSAWAN.slice(1),
            ...rev(B_TAK_KAMPHAENG).slice(1),
          ],
        ],
      },
    },
    {
      type: "Feature",
      properties: { code: "PLK", name: "พิษณุโลก", tone: "#F4EFE4" },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [99.96, 17.70],
            [100.22, 17.64],
            [100.46, 17.72],
            [100.72, 17.66],
            [100.96, 17.54],
            [101.08, 17.34],
            [101.08, 17.16],
            ...B_PHITSANULOK_PHETCHABUN.slice(1),
            ...rev(B_PHITSANULOK_PHICHIT).slice(1),
            ...rev(B_KAMPHAENG_PHITSANULOK).slice(1),
            ...rev(B_SUKHOTHAI_PHITSANULOK).slice(1),
          ],
        ],
      },
    },
    {
      type: "Feature",
      properties: { code: "PCT", name: "พิจิตร", tone: "#F8F4EB" },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [99.99, 16.49],
            ...B_PHITSANULOK_PHICHIT.slice(1),
            ...B_PHICHIT_PHETCHABUN.slice(1),
            ...B_PHICHIT_NAKHONSAWAN.slice(1),
            ...rev(B_KAMPHAENG_PHICHIT).slice(1),
          ],
        ],
      },
    },
    {
      type: "Feature",
      properties: { code: "PNB", name: "เพชรบูรณ์", tone: "#EFE9DC" },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [101.08, 17.16],
            [101.30, 17.20],
            [101.52, 17.14],
            [101.72, 16.96],
            [101.74, 16.72],
            [101.62, 16.48],
            [101.48, 16.22],
            [101.40, 15.94],
            [101.38, 15.65],
            [101.34, 15.38],
            [101.22, 15.20],
            [100.98, 15.22],
            [100.84, 15.36],
            [100.78, 15.52],
            ...rev(B_PHETCHABUN_NAKHONSAWAN).slice(1),
            ...rev(B_PHICHIT_PHETCHABUN).slice(1),
            ...rev(B_PHITSANULOK_PHETCHABUN).slice(1),
          ],
        ],
      },
    },
    {
      type: "Feature",
      properties: { code: "NSN", name: "นครสวรรค์", tone: "#F6F1E6" },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [99.08, 15.78],
            ...rev(B_KAMPHAENG_NAKHONSAWAN).slice(1),
            ...rev(B_PHICHIT_NAKHONSAWAN).slice(1),
            ...B_PHETCHABUN_NAKHONSAWAN.slice(1),
            [100.74, 15.34],
            [100.62, 15.16],
            [100.42, 15.08],
            [100.24, 15.16],
            [100.14, 15.26],
            [100.09, 15.40],
            ...B_NAKHONSAWAN_UTHAI.slice(1),
            ...rev(B_TAK_NAKHONSAWAN).slice(1),
          ],
        ],
      },
    },
    {
      type: "Feature",
      properties: { code: "UTI", name: "อุทัยธานี", tone: "#EDE5D4" },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [99.04, 15.44],
            ...rev(B_NAKHONSAWAN_UTHAI).slice(1),
            [100.12, 15.28],
            [100.04, 15.10],
            [99.86, 14.98],
            [99.58, 14.94],
            [99.28, 14.96],
            [99.06, 15.08],
            [98.98, 15.26],
            [99.04, 15.44],
          ],
        ],
      },
    },
    ...EXTERNAL_HUB_RINGS_CW.map((hub) => ({
      type: "Feature" as const,
      properties: { code: hub.code, name: hub.name, tone: hub.tone },
      geometry: {
        type: "Polygon" as const,
        coordinates: [rev(hub.cwRing)],
      },
    })),
  ],
};

// Topographic craft-paper hill contours (Western Thanon Thong Chai, Huai Kha Khaeng & Eastern Phetchabun ranges)
const HILL_CONTOURS_GEOJSON: GeoJSON.FeatureCollection = {
  type: "FeatureCollection",
  features: [
    // Tak Western Highlands (3-tier smoothed topographic relief)
    {
      type: "Feature",
      properties: { level: 1 },
      geometry: {
        type: "Polygon",
        coordinates: [
          smoothRing([
            [97.92, 17.55],
            [98.42, 17.52],
            [98.76, 17.32],
            [98.84, 16.92],
            [98.88, 16.45],
            [98.92, 15.92],
            [98.92, 15.32],
            [98.66, 15.20],
            [98.58, 15.65],
            [98.74, 16.25],
            [98.55, 16.65],
            [98.25, 17.02],
            [97.92, 17.55],
          ]),
        ],
      },
    },
    {
      type: "Feature",
      properties: { level: 2 },
      geometry: {
        type: "Polygon",
        coordinates: [
          smoothRing([
            [98.08, 17.42],
            [98.48, 17.38],
            [98.68, 17.12],
            [98.72, 16.72],
            [98.78, 16.28],
            [98.68, 16.52],
            [98.38, 16.95],
            [98.08, 17.42],
          ]),
        ],
      },
    },
    {
      type: "Feature",
      properties: { level: 3 },
      geometry: {
        type: "Polygon",
        coordinates: [
          smoothRing([
            [98.22, 17.32],
            [98.48, 17.26],
            [98.58, 17.04],
            [98.46, 16.92],
            [98.26, 17.12],
            [98.22, 17.32],
          ]),
        ],
      },
    },
    // Huai Kha Khaeng / Western Uthai Thani hills
    {
      type: "Feature",
      properties: { level: 1 },
      geometry: {
        type: "Polygon",
        coordinates: [
          smoothRing([
            [99.10, 15.38],
            [99.45, 15.42],
            [99.52, 15.18],
            [99.32, 15.02],
            [99.08, 15.14],
            [99.10, 15.38],
          ]),
        ],
      },
    },
    {
      type: "Feature",
      properties: { level: 2 },
      geometry: {
        type: "Polygon",
        coordinates: [
          smoothRing([
            [99.18, 15.31],
            [99.38, 15.33],
            [99.41, 15.18],
            [99.26, 15.10],
            [99.15, 15.19],
            [99.18, 15.31],
          ]),
        ],
      },
    },
    // Northern Sukhothai / Si Satchanalai foothills
    {
      type: "Feature",
      properties: { level: 1 },
      geometry: {
        type: "Polygon",
        coordinates: [
          smoothRing([
            [99.36, 17.66],
            [99.64, 17.74],
            [99.84, 17.60],
            [99.70, 17.44],
            [99.42, 17.46],
            [99.36, 17.66],
          ]),
        ],
      },
    },
    // Phetchabun & Phu Hin Rong Kla Mountain Ridge (3-tier smoothed)
    {
      type: "Feature",
      properties: { level: 1 },
      geometry: {
        type: "Polygon",
        coordinates: [
          smoothRing([
            [100.78, 17.48],
            [101.02, 17.12],
            [101.36, 17.08],
            [101.62, 16.82],
            [101.48, 16.38],
            [101.32, 15.88],
            [101.24, 15.42],
            [101.04, 15.48],
            [101.02, 16.05],
            [100.98, 16.58],
            [100.62, 17.05],
            [100.78, 17.48],
          ]),
        ],
      },
    },
    {
      type: "Feature",
      properties: { level: 2 },
      geometry: {
        type: "Polygon",
        coordinates: [
          smoothRing([
            [100.92, 17.18],
            [101.18, 17.02],
            [101.48, 16.85],
            [101.45, 16.52],
            [101.28, 16.65],
            [100.98, 16.82],
            [100.92, 17.18],
          ]),
        ],
      },
    },
    {
      type: "Feature",
      properties: { level: 3 },
      geometry: {
        type: "Polygon",
        coordinates: [
          smoothRing([
            [101.04, 17.06],
            [101.28, 16.96],
            [101.40, 16.78],
            [101.28, 16.72],
            [101.08, 16.86],
            [101.04, 17.06],
          ]),
        ],
      },
    },
  ],
};

// Sinuous, Chaikin-smoothed major rivers of the Chao Phraya upper basin
const RIVERS_GEOJSON: GeoJSON.FeatureCollection = {
  type: "FeatureCollection",
  features: [
    // แม่น้ำปิง
    {
      type: "Feature",
      properties: { name: "แม่น้ำปิง", rank: "major" },
      geometry: {
        type: "LineString",
        coordinates: smoothLine([
          [99.03, 17.58],
          [99.07, 17.36],
          [99.05, 17.18],
          [99.13, 17.00],
          [99.11, 16.86],
          [99.22, 16.74],
          [99.33, 16.64],
          [99.43, 16.56],
          [99.53, 16.47],
          [99.64, 16.36],
          [99.76, 16.22],
          [99.84, 16.08],
          [99.96, 15.95],
          [100.05, 15.82],
          [100.14, 15.70],
        ]),
      },
    },
    // แม่น้ำวัง
    {
      type: "Feature",
      properties: { name: "แม่น้ำวัง", rank: "tributary" },
      geometry: {
        type: "LineString",
        coordinates: smoothLine([
          [99.24, 17.68],
          [99.21, 17.50],
          [99.16, 17.34],
          [99.12, 17.21],
          [99.08, 17.12],
        ]),
      },
    },
    // แม่น้ำยม
    {
      type: "Feature",
      properties: { name: "แม่น้ำยม", rank: "major" },
      geometry: {
        type: "LineString",
        coordinates: smoothLine([
          [99.56, 17.68],
          [99.64, 17.50],
          [99.76, 17.33],
          [99.81, 17.16],
          [99.83, 17.01],
          [99.92, 16.88],
          [100.03, 16.74],
          [100.10, 16.58],
          [100.16, 16.44],
          [100.21, 16.27],
          [100.24, 16.10],
          [100.21, 15.89],
          [100.14, 15.70],
        ]),
      },
    },
    // แม่น้ำน่าน
    {
      type: "Feature",
      properties: { name: "แม่น้ำน่าน", rank: "major" },
      geometry: {
        type: "LineString",
        coordinates: smoothLine([
          [100.44, 17.64],
          [100.37, 17.42],
          [100.32, 17.22],
          [100.28, 17.02],
          [100.26, 16.82],
          [100.31, 16.62],
          [100.35, 16.44],
          [100.34, 16.24],
          [100.31, 16.06],
          [100.23, 15.87],
          [100.14, 15.70],
        ]),
      },
    },
    // แม่น้ำเจ้าพระยา (ปากน้ำโพ ลงใต้)
    {
      type: "Feature",
      properties: { name: "แม่น้ำเจ้าพระยา", rank: "main" },
      geometry: {
        type: "LineString",
        coordinates: smoothLine([
          [100.14, 15.70],
          [100.13, 15.58],
          [100.15, 15.45],
          [100.13, 15.32],
          [100.16, 15.18],
        ]),
      },
    },
    // แม่น้ำสะแกกรัง
    {
      type: "Feature",
      properties: { name: "แม่น้ำสะแกกรัง", rank: "tributary" },
      geometry: {
        type: "LineString",
        coordinates: smoothLine([
          [99.54, 15.46],
          [99.69, 15.43],
          [99.83, 15.40],
          [99.96, 15.39],
          [100.05, 15.37],
          [100.14, 15.32],
        ]),
      },
    },
    // แม่น้ำป่าสัก
    {
      type: "Feature",
      properties: { name: "แม่น้ำป่าสัก", rank: "major" },
      geometry: {
        type: "LineString",
        coordinates: smoothLine([
          [101.26, 17.08],
          [101.25, 16.92],
          [101.23, 16.76],
          [101.19, 16.58],
          [101.16, 16.41],
          [101.12, 16.18],
          [101.10, 15.95],
          [101.08, 15.66],
          [101.09, 15.36],
        ]),
      },
    },
  ],
};

const HIGHWAYS_GEOJSON: GeoJSON.FeatureCollection = {
  type: "FeatureCollection",
  features: [
    // ทล.1 พหลโยธิน: นครสวรรค์ - กำแพงเพชร - ตาก
    {
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: [
          [100.18, 15.18],
          [100.14, 15.70],
          [99.78, 16.12],
          [99.52, 16.48],
          [99.13, 16.88],
          [99.05, 17.42],
        ],
      },
      properties: {},
    },
    // ทล.12 / ทล.105: แม่สอด - ตาก - สุโขทัย - พิษณุโลก - หล่มสัก
    {
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: [
          [98.57, 16.71],
          [99.13, 16.88],
          [99.82, 17.01],
          [100.27, 16.82],
          [100.85, 16.80],
          [101.24, 16.78],
        ],
      },
      properties: {},
    },
    // ทล.117: นครสวรรค์ - พิจิตร - พิษณุโลก
    {
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: [
          [100.14, 15.70],
          [100.25, 16.25],
          [100.35, 16.44],
          [100.27, 16.82],
        ],
      },
      properties: {},
    },
    // ทล.11: อินทร์บุรี - ตากฟ้า - สากเหล็ก - พิษณุโลก
    {
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: [
          [100.48, 15.34],
          [100.56, 15.88],
          [100.47, 16.48],
          [100.27, 16.82],
        ],
      },
      properties: {},
    },
    // ทล.21: วิเชียรบุรี - เพชรบูรณ์ - หล่มสัก
    {
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: [
          [101.10, 15.36],
          [101.08, 15.98],
          [101.16, 16.42],
          [101.24, 16.78],
        ],
      },
      properties: {},
    },
    // ทล.333: อุทัยธานี - นครสวรรค์
    {
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: [
          [99.52, 15.08],
          [100.03, 15.38],
          [100.14, 15.70],
        ],
      },
      properties: {},
    },
  ],
};

const REGION_GRID_GEOJSON: GeoJSON.FeatureCollection = {
  type: "FeatureCollection",
  features: [
    ...Array.from({ length: 18 }, (_, i) => {
      const lat = 13.6 + i * 0.35;
      return {
        type: "Feature" as const,
        geometry: {
          type: "LineString" as const,
          coordinates: [
            [96.6, lat],
            [104.2, lat],
          ],
        },
        properties: {},
      };
    }),
    ...Array.from({ length: 18 }, (_, i) => {
      const lng = 96.6 + i * 0.44;
      return {
        type: "Feature" as const,
        geometry: {
          type: "LineString" as const,
          coordinates: [
            [lng, 13.4],
            [lng, 19.8],
          ],
        },
        properties: {},
      };
    }),
  ],
};

export const PROVINCE_CENTROIDS = [
  { code: "TAK", name: "ตาก", lng: 98.82, lat: 16.62, zoom: 9.2 },
  { code: "STI", name: "สุโขทัย", lng: 99.68, lat: 17.26, zoom: 9.6 },
  { code: "KPT", name: "กำแพงเพชร", lng: 99.55, lat: 16.30, zoom: 9.5 },
  { code: "PLK", name: "พิษณุโลก", lng: 100.32, lat: 16.84, zoom: 9.8 },
  { code: "PCT", name: "พิจิตร", lng: 100.34, lat: 16.32, zoom: 9.8 },
  { code: "PNB", name: "เพชรบูรณ์", lng: 101.16, lat: 16.32, zoom: 9.3 },
  { code: "NSN", name: "นครสวรรค์", lng: 100.14, lat: 15.68, zoom: 9.6 },
  { code: "UTI", name: "อุทัยธานี", lng: 99.62, lat: 15.32, zoom: 9.6 },
];

export const EXTERNAL_HUB_TARGETS = EXTERNAL_HUB_SPECS.map((hub) => ({
  code: hub.code,
  name: hub.name,
  lng: hub.lng,
  lat: hub.lat,
  zoom: 10.4,
}));

export const SCENIC_TREE_CLUSTERS: [number, number][] = [
  // Tak western ridges (Thanon Thong Chai)
  [98.08, 17.48],
  [98.36, 17.36],
  [98.58, 17.16],
  [98.72, 16.96],
  [98.66, 16.62],
  [98.78, 16.34],
  [98.72, 15.96],
  [98.74, 15.54],
  [98.79, 15.22],
  // Sukhothai northern hills
  [99.52, 17.64],
  [99.72, 17.56],
  // Uthai Thani Huai Kha Khaeng
  [99.22, 15.28],
  [99.38, 15.14],
  // Phetchabun & Phu Hin Rong Kla
  [100.78, 17.34],
  [100.92, 17.12],
  [101.18, 17.02],
  [101.44, 16.88],
  [101.52, 16.62],
  [101.36, 16.34],
  [101.28, 15.98],
  [101.22, 15.58],
];

export const SCENIC_MOUNTAIN_PEAKS: [number, number][] = [
  [98.34, 17.24],
  [98.62, 16.84],
  [98.74, 15.72],
  [99.28, 15.21],
  [101.12, 16.98],
  [101.38, 16.74],
  [101.26, 16.16],
];

// Inverted polygon mask covering outside the 8 Lower-Northern provinces so real OSM road tiles clip cleanly to the island
const REGION_OUTER_RING: [number, number][] = [
  [97.72, 17.64],
  [98.02, 17.78],
  [98.35, 17.74],
  [98.68, 17.68],
  [99.02, 17.64],
  [99.32, 17.72],
  [99.55, 17.82],
  [99.78, 17.78],
  [99.96, 17.70],
  [100.22, 17.64],
  [100.46, 17.72],
  [100.72, 17.66],
  [100.96, 17.54],
  [101.08, 17.34],
  [101.08, 17.16],
  [101.30, 17.20],
  [101.52, 17.14],
  [101.72, 16.96],
  [101.74, 16.72],
  [101.62, 16.48],
  [101.48, 16.22],
  [101.40, 15.94],
  [101.38, 15.65],
  [101.34, 15.38],
  [101.22, 15.20],
  [100.98, 15.22],
  [100.84, 15.36],
  [100.78, 15.52],
  [100.74, 15.34],
  [100.62, 15.16],
  [100.42, 15.08],
  [100.24, 15.16],
  [100.14, 15.26],
  [100.12, 15.28],
  [100.04, 15.10],
  [99.86, 14.98],
  [99.58, 14.94],
  [99.28, 14.96],
  [99.06, 15.08],
  [98.98, 15.26],
  [99.04, 15.44],
  [98.96, 15.26],
  [98.82, 15.08],
  [98.60, 15.14],
  [98.48, 15.36],
  [98.54, 15.64],
  [98.60, 15.95],
  [98.68, 16.25],
  [98.64, 16.52],
  [98.48, 16.74],
  [98.26, 16.92],
  [98.04, 17.16],
  [97.86, 17.42],
  [97.72, 17.64],
];

const REGION_COASTLINE_GEOJSON: GeoJSON.FeatureCollection = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      properties: { kind: "region" },
      geometry: {
        type: "LineString",
        coordinates: REGION_OUTER_RING,
      },
    },
    ...EXTERNAL_HUB_RINGS_CW.map((hub) => ({
      type: "Feature" as const,
      properties: { kind: "hub", code: hub.code, name: hub.name },
      geometry: {
        type: "LineString" as const,
        coordinates: hub.cwRing,
      },
    })),
  ],
};

const EXTERNAL_HUB_HALOS_GEOJSON: GeoJSON.FeatureCollection = {
  type: "FeatureCollection",
  features: EXTERNAL_HUB_SPECS.map((hub) => ({
    type: "Feature" as const,
    properties: { code: hub.code, name: hub.name },
    geometry: {
      type: "LineString" as const,
      coordinates: createCircleRingCW(hub.lat, hub.lng, hub.radiusKm + 5.5),
    },
  })),
};

const OUTSIDE_REGION_MASK_GEOJSON: GeoJSON.FeatureCollection = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      properties: {},
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [85, 0],
            [120, 0],
            [120, 30],
            [85, 30],
            [85, 0],
          ],
          REGION_OUTER_RING,
          ...EXTERNAL_HUB_RINGS_CW.map((hub) => hub.cwRing),
        ],
      },
    },
  ],
};

export function addProvinceLabelMarkers(map: MapLibreMap): maplibregl.Marker[] {
  const provinceMarkers = PROVINCE_CENTROIDS.map((prov) => {
    const el = document.createElement("div");
    el.textContent = prov.name;
    el.style.pointerEvents = "none";
    el.style.fontFamily = "var(--font-display)";
    el.style.fontSize = "13.5px";
    el.style.fontWeight = "700";
    el.style.color = "#4C4032";
    el.style.opacity = "0.88";
    el.style.textShadow =
      "0 1.5px 0 rgba(252,248,240,0.95), 0 -1.5px 0 rgba(252,248,240,0.95), 1.5px 0 0 rgba(252,248,240,0.95), -1.5px 0 0 rgba(252,248,240,0.95)";
    el.style.letterSpacing = "0.06em";
    el.style.userSelect = "none";
    return new maplibregl.Marker({ element: el, anchor: "center" })
      .setLngLat([prov.lng, prov.lat])
      .addTo(map);
  });

  // Cartographic medallion labels for the 5 external 30 km hub portals
  const hubMarkers = EXTERNAL_HUB_SPECS.map((hub) => {
    const el = document.createElement("div");
    el.textContent = hub.name;
    el.style.pointerEvents = "none";
    el.style.fontFamily = "var(--font-display)";
    el.style.fontSize = "11px";
    el.style.fontWeight = "700";
    el.style.color = "#3E586B";
    el.style.background = "rgba(255, 253, 249, 0.88)";
    el.style.border = "1px solid #9EB8C9";
    el.style.borderRadius = "999px";
    el.style.padding = "1px 8px";
    el.style.letterSpacing = "0.04em";
    el.style.userSelect = "none";
    return new maplibregl.Marker({ element: el, anchor: "top", offset: [0, 18] })
      .setLngLat([hub.lng, hub.lat - 0.14])
      .addTo(map);
  });

  return [...provinceMarkers, ...hubMarkers];
}

export function createDioramaMapStyle(): StyleSpecification {
  return {
    version: 8,
    name: "Lower North Thailand 8 Provinces Tactile Diorama",
    sources: {
      "diorama-grid": {
        type: "geojson",
        data: REGION_GRID_GEOJSON,
      },
      "lower-north-provinces": {
        type: "geojson",
        data: PROVINCES_GEOJSON,
      },
      "region-coastline": {
        type: "geojson",
        data: REGION_COASTLINE_GEOJSON,
      },
      "external-hub-halos": {
        type: "geojson",
        data: EXTERNAL_HUB_HALOS_GEOJSON,
      },
      "lower-north-hills": {
        type: "geojson",
        data: HILL_CONTOURS_GEOJSON,
      },
      "lower-north-rivers": {
        type: "geojson",
        data: RIVERS_GEOJSON,
      },
      "lower-north-highways": {
        type: "geojson",
        data: HIGHWAYS_GEOJSON,
      },
      "outside-region-mask": {
        type: "geojson",
        data: OUTSIDE_REGION_MASK_GEOJSON,
      },
      openfreemap: {
        type: "vector",
        url: "https://tiles.openfreemap.org/planet",
      },
    },
    layers: [
      {
        id: "sea-background",
        type: "background",
        paint: {
          "background-color": "#C5DFED",
        },
      },
      // Distinct warm craft-paper tone per province
      {
        id: "provinces-ground",
        type: "fill",
        source: "lower-north-provinces",
        paint: {
          "fill-color": ["get", "tone"],
        },
      },
      // Subtle real-world forest & natural green landcover from OpenFreeMap
      {
        id: "osm-landcover-wood",
        type: "fill",
        source: "openfreemap",
        "source-layer": "landcover",
        minzoom: 7,
        filter: ["in", "class", "wood", "forest"],
        paint: {
          "fill-color": "#C7D6B0",
          "fill-opacity": ["interpolate", ["linear"], ["zoom"], 7, 0.14, 11, 0.24],
        },
      },
      {
        id: "osm-landcover-grass",
        type: "fill",
        source: "openfreemap",
        "source-layer": "landcover",
        minzoom: 8,
        filter: ["in", "class", "grass", "wetland", "scrub"],
        paint: {
          "fill-color": "#DCE2C6",
          "fill-opacity": 0.18,
        },
      },
      // Warm residential town footprints revealed when zooming in
      {
        id: "osm-landuse-urban",
        type: "fill",
        source: "openfreemap",
        "source-layer": "landuse",
        minzoom: 9.5,
        filter: ["in", "class", "residential", "commercial", "industrial"],
        paint: {
          "fill-color": "#E7DCC8",
          "fill-opacity": ["interpolate", ["linear"], ["zoom"], 9.5, 0.2, 12, 0.48],
        },
      },
      // 3-tier smoothed topographic mountain terraces (craft-paper contour relief)
      {
        id: "hills-terrace-1",
        type: "fill",
        source: "lower-north-hills",
        filter: ["==", ["get", "level"], 1],
        paint: {
          "fill-color": "#E5E7D2",
          "fill-opacity": 0.72,
        },
      },
      {
        id: "hills-terrace-1-stroke",
        type: "line",
        source: "lower-north-hills",
        filter: ["==", ["get", "level"], 1],
        paint: {
          "line-color": "#C8D0B4",
          "line-width": 1,
          "line-opacity": 0.65,
        },
      },
      {
        id: "hills-terrace-2",
        type: "fill",
        source: "lower-north-hills",
        filter: ["==", ["get", "level"], 2],
        paint: {
          "fill-color": "#D7E0C3",
          "fill-opacity": 0.82,
        },
      },
      {
        id: "hills-terrace-2-stroke",
        type: "line",
        source: "lower-north-hills",
        filter: ["==", ["get", "level"], 2],
        paint: {
          "line-color": "#B5C49B",
          "line-width": 1,
          "line-opacity": 0.7,
        },
      },
      {
        id: "hills-terrace-3",
        type: "fill",
        source: "lower-north-hills",
        filter: ["==", ["get", "level"], 3],
        paint: {
          "fill-color": "#C8D6AF",
          "fill-opacity": 0.86,
        },
      },
      // Real lakes, reservoirs & dams (เขื่อนภูมิพล, บึงบอระเพ็ด, เขื่อนสิริกิติ์)
      {
        id: "osm-water-fill",
        type: "fill",
        source: "openfreemap",
        "source-layer": "water",
        minzoom: 7,
        paint: {
          "fill-color": "#B6DCF0",
          "fill-opacity": 0.92,
        },
      },
      {
        id: "osm-water-outline",
        type: "line",
        source: "openfreemap",
        "source-layer": "water",
        minzoom: 8,
        paint: {
          "line-color": "#89B7CE",
          "line-width": 1,
        },
      },
      // Sinuous major rivers placed BENEATH roads so bridges & highways cross naturally
      {
        id: "lower-north-rivers-bank",
        type: "line",
        source: "lower-north-rivers",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#94C0D6",
          "line-opacity": 0.72,
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            6,
            ["match", ["get", "rank"], "main", 4.8, "tributary", 2.8, 3.8],
            10,
            ["match", ["get", "rank"], "main", 9.0, "tributary", 5.0, 6.8],
          ],
        },
      },
      {
        id: "lower-north-rivers",
        type: "line",
        source: "lower-north-rivers",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#C0E1F2",
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            6,
            ["match", ["get", "rank"], "main", 3.4, "tributary", 1.8, 2.6],
            10,
            ["match", ["get", "rank"], "main", 6.8, "tributary", 3.4, 5.0],
          ],
        },
      },
      {
        id: "lower-north-rivers-shimmer",
        type: "line",
        source: "lower-north-rivers",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#ECF7FD",
          "line-opacity": 0.75,
          "line-width": ["interpolate", ["linear"], ["zoom"], 6, 0.8, 10, 1.5],
          "line-dasharray": [4, 4],
        },
      },
      // Real OSM Waterways from OpenFreeMap
      {
        id: "osm-waterway",
        type: "line",
        source: "openfreemap",
        "source-layer": "waterway",
        minzoom: 8,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#B3D9ED",
          "line-width": ["interpolate", ["linear"], ["zoom"], 8, 1.0, 13, 4.2],
        },
      },
      // Fallback simplified highways (shown softly at low zoom or if offline)
      {
        id: "lower-north-highways-casing",
        type: "line",
        source: "lower-north-highways",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#D9CEBC",
          "line-opacity": 0.42,
          "line-width": ["interpolate", ["linear"], ["zoom"], 6, 2.4, 10, 4],
        },
      },
      // Real OSM Roads styled in refined Warm Diorama palette
      {
        id: "osm-roads-minor",
        type: "line",
        source: "openfreemap",
        "source-layer": "transportation",
        minzoom: 9,
        filter: ["in", "class", "minor", "tertiary", "secondary"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#FBF8F1",
          "line-opacity": 0.88,
          "line-width": ["interpolate", ["linear"], ["zoom"], 9, 0.65, 13, 3.4],
        },
      },
      {
        id: "osm-roads-major-casing",
        type: "line",
        source: "openfreemap",
        "source-layer": "transportation",
        filter: ["in", "class", "primary", "trunk", "motorway"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#CFC2AC",
          "line-width": ["interpolate", ["linear"], ["zoom"], 6, 2.0, 12, 7.8],
        },
      },
      {
        id: "osm-roads-major",
        type: "line",
        source: "openfreemap",
        "source-layer": "transportation",
        filter: ["in", "class", "primary", "trunk", "motorway"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#FFFDF8",
          "line-width": ["interpolate", ["linear"], ["zoom"], 6, 1.15, 12, 5.2],
        },
      },
      // Subtle interior province borders (fine warm ink dashes, beneath outer island frame)
      {
        id: "provinces-borders-inner",
        type: "line",
        source: "lower-north-provinces",
        paint: {
          "line-color": "#A8967A",
          "line-opacity": 0.72,
          "line-width": ["interpolate", ["linear"], ["zoom"], 6, 1.1, 10, 1.8],
          "line-dasharray": [4, 2.5],
        },
      },
      // Clip real vector tiles cleanly outside the 8-province island + 5 hub portals
      {
        id: "outside-region-mask-fill",
        type: "fill",
        source: "outside-region-mask",
        paint: {
          "fill-color": "#C5DFED",
        },
      },
      // Delicate vintage cartographic graticule lines over sea water
      {
        id: "outside-sea-grid",
        type: "line",
        source: "diorama-grid",
        paint: {
          "line-color": "#9AC0D6",
          "line-opacity": 0.28,
          "line-width": 0.9,
          "line-dasharray": [3, 5],
        },
      },
      // Outer bathymetric contour ring around the 5 circular external hub portals
      {
        id: "external-hub-bathymetry",
        type: "line",
        source: "external-hub-halos",
        paint: {
          "line-color": "#8EB7CE",
          "line-opacity": 0.55,
          "line-width": 1.2,
          "line-dasharray": [3, 3],
        },
      },
      // Soft diorama craftboard drop shadow along the island & portal outer rims
      {
        id: "region-coastline-shadow",
        type: "line",
        source: "region-coastline",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#5A849E",
          "line-opacity": 0.34,
          "line-blur": 6,
          "line-translate": [5, 7],
          "line-width": ["interpolate", ["linear"], ["zoom"], 6, 6, 10, 10],
        },
      },
      // Crisp craftboard woodblock rim (warm umber outer edge + parchment inner bevel)
      {
        id: "region-coastline-rim",
        type: "line",
        source: "region-coastline",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#867660",
          "line-width": ["interpolate", ["linear"], ["zoom"], 6, 2.2, 10, 3.2],
        },
      },
      {
        id: "region-coastline-highlight",
        type: "line",
        source: "region-coastline",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#FAF5EA",
          "line-opacity": 0.72,
          "line-width": ["interpolate", ["linear"], ["zoom"], 6, 0.8, 10, 1.2],
        },
      },
    ],
  };
}
