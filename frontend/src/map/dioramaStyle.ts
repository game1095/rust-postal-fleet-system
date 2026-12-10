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
  { code: "UTT", name: "อุตรดิตถ์", lat: 17.9799, lng: 100.0903, radiusKm: 30, tone: "#EFE9DC" },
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

// Topographic craft-paper hill contours (Western Thanon Thong Chai & Eastern Phetchabun ranges)
const HILL_CONTOURS_GEOJSON: GeoJSON.FeatureCollection = {
  type: "FeatureCollection",
  features: [
    // Tak Western Highlands (Outer & Inner terrace)
    {
      type: "Feature",
      properties: { level: 1 },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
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
          ],
        ],
      },
    },
    {
      type: "Feature",
      properties: { level: 2 },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [98.08, 17.42],
            [98.48, 17.38],
            [98.68, 17.12],
            [98.72, 16.72],
            [98.78, 16.28],
            [98.68, 16.52],
            [98.38, 16.95],
            [98.08, 17.42],
          ],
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
          [
            [99.10, 15.38],
            [99.45, 15.42],
            [99.52, 15.18],
            [99.32, 15.02],
            [99.08, 15.14],
            [99.10, 15.38],
          ],
        ],
      },
    },
    // Phetchabun & Phu Hin Rong Kla Mountain Ridge
    {
      type: "Feature",
      properties: { level: 1 },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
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
          ],
        ],
      },
    },
    {
      type: "Feature",
      properties: { level: 2 },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [100.92, 17.18],
            [101.18, 17.02],
            [101.48, 16.85],
            [101.45, 16.52],
            [101.28, 16.65],
            [100.98, 16.82],
            [100.92, 17.18],
          ],
        ],
      },
    },
  ],
};

const RIVERS_GEOJSON: GeoJSON.FeatureCollection = {
  type: "FeatureCollection",
  features: [
    // แม่น้ำปิง
    {
      type: "Feature",
      properties: { name: "แม่น้ำปิง" },
      geometry: {
        type: "LineString",
        coordinates: [
          [99.04, 17.55],
          [99.09, 17.22],
          [99.13, 16.88],
          [99.32, 16.65],
          [99.52, 16.48],
          [99.78, 16.22],
          [99.96, 15.95],
          [100.14, 15.70],
        ],
      },
    },
    // แม่น้ำวัง
    {
      type: "Feature",
      properties: { name: "แม่น้ำวัง" },
      geometry: {
        type: "LineString",
        coordinates: [
          [99.22, 17.68],
          [99.16, 17.36],
          [99.08, 17.12],
        ],
      },
    },
    // แม่น้ำยม
    {
      type: "Feature",
      properties: { name: "แม่น้ำยม" },
      geometry: {
        type: "LineString",
        coordinates: [
          [99.58, 17.68],
          [99.76, 17.32],
          [99.82, 17.01],
          [100.02, 16.75],
          [100.16, 16.46],
          [100.24, 16.12],
          [100.14, 15.70],
        ],
      },
    },
    // แม่น้ำน่าน
    {
      type: "Feature",
      properties: { name: "แม่น้ำน่าน" },
      geometry: {
        type: "LineString",
        coordinates: [
          [100.42, 17.62],
          [100.32, 17.22],
          [100.27, 16.82],
          [100.34, 16.44],
          [100.32, 16.08],
          [100.14, 15.70],
        ],
      },
    },
    // แม่น้ำเจ้าพระยา
    {
      type: "Feature",
      properties: { name: "แม่น้ำเจ้าพระยา" },
      geometry: {
        type: "LineString",
        coordinates: [
          [100.14, 15.70],
          [100.14, 15.44],
          [100.15, 15.18],
        ],
      },
    },
    // แม่น้ำสะแกกรัง
    {
      type: "Feature",
      properties: { name: "แม่น้ำสะแกกรัง" },
      geometry: {
        type: "LineString",
        coordinates: [
          [99.54, 15.46],
          [99.82, 15.40],
          [100.03, 15.38],
          [100.14, 15.32],
        ],
      },
    },
    // แม่น้ำป่าสัก
    {
      type: "Feature",
      properties: { name: "แม่น้ำป่าสัก" },
      geometry: {
        type: "LineString",
        coordinates: [
          [101.26, 17.08],
          [101.24, 16.78],
          [101.16, 16.42],
          [101.10, 15.95],
          [101.08, 15.36],
        ],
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
  { code: "TAK", name: "ตาก", lng: 98.82, lat: 16.62 },
  { code: "STI", name: "สุโขทัย", lng: 99.68, lat: 17.26 },
  { code: "KPT", name: "กำแพงเพชร", lng: 99.55, lat: 16.30 },
  { code: "PLK", name: "พิษณุโลก", lng: 100.52, lat: 17.05 },
  { code: "PCT", name: "พิจิตร", lng: 100.38, lat: 16.22 },
  { code: "PNB", name: "เพชรบูรณ์", lng: 101.20, lat: 16.24 },
  { code: "NSN", name: "นครสวรรค์", lng: 100.12, lat: 15.60 },
  { code: "UTI", name: "อุทัยธานี", lng: 99.52, lat: 15.25 },
];

export const SCENIC_TREE_CLUSTERS: [number, number][] = [
  // Tak western ridges
  [98.18, 17.44],
  [98.48, 17.28],
  [98.72, 16.98],
  [98.78, 16.36],
  [98.74, 15.56],
  [98.78, 15.22],
  // Uthai Thani Huai Kha Khaeng
  [99.26, 15.22],
  // Phetchabun & Phu Hin Rong Kla
  [100.84, 17.28],
  [101.36, 16.92],
  [101.48, 16.65],
  [101.34, 16.08],
  [101.22, 15.62],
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
  return PROVINCE_CENTROIDS.map((prov) => {
    const el = document.createElement("div");
    el.textContent = prov.name;
    el.style.pointerEvents = "none";
    el.style.fontFamily = "var(--font-display)";
    el.style.fontSize = "13.5px";
    el.style.fontWeight = "700";
    el.style.color = "#5E5242";
    el.style.textShadow =
      "0 1.5px 0 #FAF6EE, 0 -1.5px 0 #FAF6EE, 1.5px 0 0 #FAF6EE, -1.5px 0 0 #FAF6EE";
    el.style.letterSpacing = "0.03em";
    el.style.userSelect = "none";
    return new maplibregl.Marker({ element: el, anchor: "center" })
      .setLngLat([prov.lng, prov.lat])
      .addTo(map);
  });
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
          "background-color": "#CBE4F0",
        },
      },
      {
        id: "sea-grid",
        type: "line",
        source: "diorama-grid",
        paint: {
          "line-color": "#B5D8E9",
          "line-width": 1,
          "line-dasharray": [4, 4],
        },
      },
      // Multi-tier craftboard plinth shadow beneath the 8-province island
      {
        id: "provinces-plinth-deep",
        type: "fill",
        source: "lower-north-provinces",
        paint: {
          "fill-color": "#9EB6C4",
          "fill-translate": [14, 15],
        },
      },
      {
        id: "provinces-plinth-edge",
        type: "fill",
        source: "lower-north-provinces",
        paint: {
          "fill-color": "#B8AA93",
          "fill-translate": [6, 7],
        },
      },
      // Distinct warm craft-paper tone per province
      {
        id: "provinces-ground",
        type: "fill",
        source: "lower-north-provinces",
        paint: {
          "fill-color": ["get", "tone"],
          "fill-outline-color": "#C4B9A5",
        },
      },
      // Topographic mountain terraces (sage-cream craft layers)
      {
        id: "hills-terrace-1",
        type: "fill",
        source: "lower-north-hills",
        filter: ["==", ["get", "level"], 1],
        paint: {
          "fill-color": "#E5E6D3",
          "fill-opacity": 0.78,
        },
      },
      {
        id: "hills-terrace-2",
        type: "fill",
        source: "lower-north-hills",
        filter: ["==", ["get", "level"], 2],
        paint: {
          "fill-color": "#D7DEC5",
          "fill-opacity": 0.85,
        },
      },
      // Fallback simplified highways (shown softly at low zoom or if offline)
      {
        id: "lower-north-highways-casing",
        type: "line",
        source: "lower-north-highways",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#DDD3C2",
          "line-opacity": 0.55,
          "line-width": ["interpolate", ["linear"], ["zoom"], 6, 3.2, 10, 5],
        },
      },
      // Real OSM Waterways & Roads from OpenFreeMap styled in Tactile Diorama palette
      {
        id: "osm-waterway",
        type: "line",
        source: "openfreemap",
        "source-layer": "waterway",
        minzoom: 8,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#CBE4F0",
          "line-width": ["interpolate", ["linear"], ["zoom"], 8, 1.2, 13, 5],
        },
      },
      {
        id: "osm-roads-minor",
        type: "line",
        source: "openfreemap",
        "source-layer": "transportation",
        minzoom: 9,
        filter: ["in", "class", "minor", "tertiary", "secondary"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#FAF7F0",
          "line-width": ["interpolate", ["linear"], ["zoom"], 9, 0.7, 13, 3.8],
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
          "line-color": "#D6CBB8",
          "line-width": ["interpolate", ["linear"], ["zoom"], 6, 2.2, 12, 8.5],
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
          "line-color": "#FFFFFF",
          "line-width": ["interpolate", ["linear"], ["zoom"], 6, 1.3, 12, 5.8],
        },
      },
      // Clip real vector roads strictly to the 8-province island
      {
        id: "outside-region-mask-fill",
        type: "fill",
        source: "outside-region-mask",
        paint: {
          "fill-color": "#CBE4F0",
        },
      },
      {
        id: "outside-sea-grid",
        type: "line",
        source: "diorama-grid",
        paint: {
          "line-color": "#B5D8E9",
          "line-opacity": 0.65,
          "line-width": 1,
          "line-dasharray": [4, 4],
        },
      },
      // Crisp province border strokes on top of roads and mask
      {
        id: "provinces-borders",
        type: "line",
        source: "lower-north-provinces",
        paint: {
          "line-color": "#AA9B82",
          "line-width": ["interpolate", ["linear"], ["zoom"], 6, 1.6, 10, 2.5],
        },
      },
      // Major rivers with soft bank casing + pastel stream + shimmer centerline
      {
        id: "lower-north-rivers-bank",
        type: "line",
        source: "lower-north-rivers",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#9EC8DC",
          "line-width": ["interpolate", ["linear"], ["zoom"], 6, 6.5, 10, 13],
        },
      },
      {
        id: "lower-north-rivers",
        type: "line",
        source: "lower-north-rivers",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#CBE4F0",
          "line-width": ["interpolate", ["linear"], ["zoom"], 6, 4.5, 10, 10],
        },
      },
      {
        id: "lower-north-rivers-shimmer",
        type: "line",
        source: "lower-north-rivers",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#E5F3FA",
          "line-width": ["interpolate", ["linear"], ["zoom"], 6, 1.2, 10, 2.5],
          "line-dasharray": [4, 3],
        },
      },
    ],
  };
}
