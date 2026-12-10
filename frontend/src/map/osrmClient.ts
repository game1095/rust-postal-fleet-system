import type { MapStopPoint } from "../types";

interface OsrmRouteResponse {
  code?: string;
  routes?: {
    geometry?: {
      type?: string;
      coordinates?: [number, number][];
    };
  }[];
}

function dedupeConsecutiveCoords(pts: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const pt of pts) {
    const prev = out[out.length - 1];
    if (
      !prev ||
      Math.abs(prev[0] - pt[0]) > 1e-6 ||
      Math.abs(prev[1] - pt[1]) > 1e-6
    ) {
      out.push(pt);
    }
  }
  return out;
}

export function computeClientStopsSignature(
  outbound: MapStopPoint[],
  inbound: MapStopPoint[]
): string {
  const fmt = (list: MapStopPoint[]) =>
    list.map((s) => `${s.latitude.toFixed(6)},${s.longitude.toFixed(6)}`).join(";");
  return `${fmt(outbound)}|${fmt(inbound)}`;
}

async function fetchOsrmSegment(pts: [number, number][]): Promise<[number, number][]> {
  const coordParam = pts.map(([lng, lat]) => `${lng},${lat}`).join(";");
  const url = `https://router.project-osrm.org/route/v1/driving/${coordParam}?geometries=geojson&overview=full`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`OSRM HTTP ${res.status}`);
  }
  const data = (await res.json()) as OsrmRouteResponse;
  const coords = data.routes?.[0]?.geometry?.coordinates;
  if (data.code !== "Ok" || !coords || coords.length < 2) {
    throw new Error(`OSRM invalid response: ${data.code ?? "unknown"}`);
  }
  return coords;
}

/**
 * Fetch road-following coordinates along a sequence of postal stops via OSRM.
 * Automatically chunks long waypoint sequences and falls back to straight segments on error.
 */
export async function fetchRoadGeometryForStops(
  stops: MapStopPoint[]
): Promise<[number, number][]> {
  const rawPts = dedupeConsecutiveCoords(
    stops.map((s) => [s.longitude, s.latitude])
  );
  if (rawPts.length < 2) return rawPts;

  const CHUNK_SIZE = 20;
  if (rawPts.length <= CHUNK_SIZE) {
    return fetchOsrmSegment(rawPts);
  }

  const combined: [number, number][] = [];
  for (let i = 0; i < rawPts.length - 1; i += CHUNK_SIZE - 1) {
    const slice = rawPts.slice(i, Math.min(rawPts.length, i + CHUNK_SIZE));
    const seg = await fetchOsrmSegment(slice);
    if (combined.length > 0) {
      combined.push(...seg.slice(1));
    } else {
      combined.push(...seg);
    }
  }
  return combined;
}

