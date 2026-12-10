export const SELECTED_ROUTE_PALETTE = [
  "#E30613", // Thailand Post Red (1st / single selected route)
  "#1D4ED8", // Royal Cobalt Blue
  "#D97706", // Deep Amber
  "#0F766E", // Deep Teal
  "#7C3AED", // Royal Violet
  "#BE185D", // Magenta Rose
  "#15803D", // Forest Green
  "#EA580C", // Burnt Orange
] as const;

export function getSelectedRouteColor(
  contractId: string,
  selectedContractIds: string[]
): string {
  if (selectedContractIds.length <= 1) {
    return SELECTED_ROUTE_PALETTE[0];
  }
  const idx = selectedContractIds.indexOf(contractId);
  if (idx < 0) return SELECTED_ROUTE_PALETTE[0];
  return SELECTED_ROUTE_PALETTE[idx % SELECTED_ROUTE_PALETTE.length];
}

export interface SelectedRouteGeometry {
  contractId: string;
  color: string;
  coordinates: [number, number][];
}

const MATCH_CELL = 0.0025; // ~275m spatial bucket
const MATCH_RADIUS = 0.0028; // ~310m proximity threshold
const DENSIFY_MAX_STEP = 0.004; // ~450m max segment length for straight fallbacks
const MIN_SHARED_RUN_DEG = 0.004; // ~450m minimum shared run to ignore brief crossings

function densifyCoords(coords: [number, number][]): [number, number][] {
  if (coords.length < 2) return coords;
  const out: [number, number][] = [coords[0]];
  for (let i = 1; i < coords.length; i++) {
    const [x0, y0] = coords[i - 1];
    const [x1, y1] = coords[i];
    const dist = Math.hypot(x1 - x0, y1 - y0);
    if (dist > DENSIFY_MAX_STEP) {
      const steps = Math.ceil(dist / DENSIFY_MAX_STEP);
      for (let s = 1; s < steps; s++) {
        const t = s / steps;
        out.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]);
      }
    }
    out.push([x1, y1]);
  }
  return out;
}

function polylineLength(coords: [number, number][]): number {
  let len = 0;
  for (let i = 1; i < coords.length; i++) {
    len += Math.hypot(coords[i][0] - coords[i - 1][0], coords[i][1] - coords[i - 1][1]);
  }
  return len;
}

/**
 * Extracts road segments shared by >= 2 selected routes and emits equal-width
 * alternating stripe GeoJSON features so all selected routes keep identical width
 * while shared corridors visibly show every participating route color.
 */
export function buildSharedOverlapFeatures(
  routes: SelectedRouteGeometry[]
): GeoJSON.Feature[] {
  if (routes.length < 2) return [];

  const denseRoutes = routes.map((r) => ({
    ...r,
    pts: densifyCoords(r.coordinates),
  }));

  // Spatial bucket index: cellKey -> list of { routeIdx, lng, lat }
  const grid = new Map<string, { routeIdx: number; lng: number; lat: number }[]>();
  for (let rIdx = 0; rIdx < denseRoutes.length; rIdx++) {
    for (const [lng, lat] of denseRoutes[rIdx].pts) {
      const cx = Math.floor(lng / MATCH_CELL);
      const cy = Math.floor(lat / MATCH_CELL);
      const key = `${cx}:${cy}`;
      let list = grid.get(key);
      if (!list) {
        list = [];
        grid.set(key, list);
      }
      list.push({ routeIdx: rIdx, lng, lat });
    }
  }

  const findParticipants = (lng: number, lat: number): number[] => {
    const cx = Math.floor(lng / MATCH_CELL);
    const cy = Math.floor(lat / MATCH_CELL);
    const matched = new Set<number>();
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const list = grid.get(`${cx + dx}:${cy + dy}`);
        if (!list) continue;
        for (const p of list) {
          if (matched.has(p.routeIdx)) continue;
          if (Math.hypot(p.lng - lng, p.lat - lat) <= MATCH_RADIUS) {
            matched.add(p.routeIdx);
          }
        }
      }
    }
    return Array.from(matched).sort((a, b) => a - b);
  };

  const features: GeoJSON.Feature[] = [];

  for (let rIdx = 0; rIdx < denseRoutes.length; rIdx++) {
    const pts = denseRoutes[rIdx].pts;
    if (pts.length < 2) continue;

    let currentGroupKey = "";
    let currentGroup: number[] = [];
    let currentRun: [number, number][] = [];

    const flushRun = () => {
      if (
        currentGroup.length >= 2 &&
        currentRun.length >= 2 &&
        polylineLength(currentRun) >= MIN_SHARED_RUN_DEG
      ) {
        const n = Math.min(currentGroup.length, 4);
        const coords = currentRun;
        for (let slot = 0; slot < n; slot++) {
          features.push({
            type: "Feature",
            geometry: {
              type: "LineString",
              coordinates: coords,
            },
            properties: {
              slot,
              total: n,
              color: denseRoutes[currentGroup[slot]].color,
            },
          });
        }
      }
      currentGroupKey = "";
      currentGroup = [];
      currentRun = [];
    };

    for (let i = 0; i < pts.length; i++) {
      const pt = pts[i];
      const participants = findParticipants(pt[0], pt[1]);
      // Only emit from the lowest-indexed participating route to avoid duplicate overlays
      const active =
        participants.length >= 2 && participants[0] === rIdx;

      if (!active) {
        flushRun();
        continue;
      }

      const key = participants.slice(0, 4).join(",");
      if (key === currentGroupKey) {
        currentRun.push(pt);
      } else {
        // Carry boundary vertex into new run so adjacent shared segments connect seamlessly
        const prevLast =
          currentRun.length > 0 ? currentRun[currentRun.length - 1] : null;
        flushRun();
        currentGroupKey = key;
        currentGroup = participants;
        currentRun = prevLast ? [prevLast, pt] : [pt];
      }
    }
    flushRun();
  }

  return features;
}
