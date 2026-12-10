import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import maplibregl, { type GeoJSONSource, type Map as MapLibreMap } from "maplibre-gl";
import {
  Building2,
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  Crosshair,
  Eye,
  EyeOff,
  Layers,
  Lock,
  RotateCcw,
  Search,
  Truck,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { api } from "../api";
import { ContractInspectorCard } from "../components/ContractInspectorCard";
import { addProvinceLabelMarkers, createDioramaMapStyle } from "../map/dioramaStyle";
import {
  computeClientStopsSignature,
  fetchRoadGeometryForStops,
} from "../map/osrmClient";
import { PostalDioramaLayer } from "../map/PostalDioramaLayer";
import {
  buildSharedOverlapFeatures,
  getSelectedRouteColor,
  SELECTED_ROUTE_PALETTE,
} from "../map/routeOverlap";
import type {
  ActiveRouteMapItem,
  ActiveRoutesMapPayload,
  ContractDetail,
  PostOffice,
} from "../types";
import { buildEmployerFilterOptions, formatTimeShort } from "../utils/contractCalc";

const INITIAL_CENTER: [number, number] = [100.18, 16.50];
const INITIAL_ZOOM = 9.0;
const INITIAL_PITCH = 42;
const INITIAL_BEARING = -8;
const REGION_MAX_BOUNDS: [[number, number], [number, number]] = [
  [93.0, 12.0],
  [106.0, 21.0],
];

interface TooltipRouteItem {
  contractId: string;
  routeCode: string;
  routeName: string;
  selected: boolean;
  color?: string;
}

export function LandingPage() {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const topLeftRef = useRef<HTMLDivElement | null>(null);
  const overlapMenuRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const threeLayerRef = useRef<PostalDioramaLayer | null>(null);
  const selectedIdsRef = useRef<string[]>([]);
  const hoveredIdRef = useRef<string | null>(null);
  const overlapMenuOpenRef = useRef(false);
  const detailReqSeqRef = useRef(0);
  const officeLabelMarkersRef = useRef<maplibregl.Marker[]>([]);

  const [mapPayload, setMapPayload] = useState<ActiveRoutesMapPayload | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [selectedContract, setSelectedContract] = useState<ContractDetail | null>(null);
  const [inspectingContractId, setInspectingContractId] = useState<string | null>(null);
  const [selectedContractIds, setSelectedContractIds] = useState<string[]>([]);
  const [selectedEmployer, setSelectedEmployer] = useState<string>("ALL");
  const [isolateSelected, setIsolateSelected] = useState(false);
  const [showOfficeNames, setShowOfficeNames] = useState(true);
  const [showStopTimes, setShowStopTimes] = useState(true);
  const [showTrucks, setShowTrucks] = useState(true);
  const [hoveredContractId, setHoveredContractId] = useState<string | null>(null);
  const [loadingContract, setLoadingContract] = useState(false);
  const [is3D, setIs3D] = useState(true);
  const [mapZoom, setMapZoom] = useState(INITIAL_ZOOM);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [overlapMenu, setOverlapMenu] = useState<{
    x: number;
    y: number;
    routes: ActiveRouteMapItem[];
  } | null>(null);
  const [tooltip, setTooltip] = useState<{
    x: number;
    y: number;
    title: string;
    subtitle: string;
    items?: TooltipRouteItem[];
  } | null>(null);

  const loadContractDetail = async (contractId: string) => {
    const reqId = ++detailReqSeqRef.current;
    setInspectingContractId(contractId);
    setLoadingContract(true);
    try {
      const detail = await api.getContractDetail(contractId);
      if (reqId === detailReqSeqRef.current) {
        setSelectedContract(detail);
      }
    } catch (e) {
      console.error(e);
    } finally {
      if (reqId === detailReqSeqRef.current) {
        setLoadingContract(false);
      }
    }
  };

  const fitMapToRoutes = (items: ActiveRouteMapItem[], rightPadding = 480) => {
    if (!mapRef.current || items.length === 0) return;
    const bounds = new maplibregl.LngLatBounds();
    let count = 0;
    for (const item of items) {
      const pts =
        item.outbound_stops.length >= 2
          ? item.outbound_stops
          : item.inbound_stops;
      for (const p of pts) {
        bounds.extend([p.longitude, p.latitude]);
        count++;
      }
    }
    if (count >= 2) {
      mapRef.current.fitBounds(bounds, {
        padding: { top: 90, bottom: 90, left: 70, right: rightPadding },
        pitch: is3D ? 52 : 0,
        duration: 1000,
      });
    }
  };

  const toggleRouteSelection = async (
    contractId: string,
    routeItem?: ActiveRouteMapItem,
    options?: { flyIfAdding?: boolean }
  ) => {
    const exists = selectedIdsRef.current.includes(contractId);
    if (exists) {
      const nextIds = selectedIdsRef.current.filter((id) => id !== contractId);
      selectedIdsRef.current = nextIds;
      setSelectedContractIds(nextIds);
      threeLayerRef.current?.setHighlight(nextIds, hoveredIdRef.current);

      if (selectedContract?.id === contractId) {
        if (nextIds.length > 0) {
          await loadContractDetail(nextIds[nextIds.length - 1]);
        } else {
          detailReqSeqRef.current++;
          setInspectingContractId(null);
          setSelectedContract(null);
          setLoadingContract(false);
        }
      }
      return;
    }

    const nextIds = [...selectedIdsRef.current, contractId];
    selectedIdsRef.current = nextIds;
    setSelectedContractIds(nextIds);
    threeLayerRef.current?.setHighlight(nextIds, hoveredIdRef.current);

    if (options?.flyIfAdding && routeItem) {
      fitMapToRoutes([routeItem]);
    }
    await loadContractDetail(contractId);
  };

  const focusRouteDetail = async (
    contractId: string,
    routeItem?: ActiveRouteMapItem,
    fly = true
  ) => {
    if (!selectedIdsRef.current.includes(contractId)) {
      const nextIds = [...selectedIdsRef.current, contractId];
      selectedIdsRef.current = nextIds;
      setSelectedContractIds(nextIds);
      threeLayerRef.current?.setHighlight(nextIds, hoveredIdRef.current);
    }
    if (fly && routeItem) {
      fitMapToRoutes([routeItem]);
    }
    await loadContractDetail(contractId);
  };

  const focusOnlyRoute = async (
    contractId: string,
    routeItem?: ActiveRouteMapItem
  ) => {
    const nextIds = [contractId];
    selectedIdsRef.current = nextIds;
    setSelectedContractIds(nextIds);
    threeLayerRef.current?.setHighlight(nextIds, hoveredIdRef.current);
    setOverlapMenu(null);
    if (routeItem) {
      fitMapToRoutes([routeItem]);
    }
    await loadContractDetail(contractId);
  };

  const employerOptions = useMemo(
    () => (mapPayload ? buildEmployerFilterOptions(mapPayload.routes) : []),
    [mapPayload]
  );

  const visibleRoutes = useMemo(() => {
    if (!mapPayload) return [] as ActiveRouteMapItem[];
    if (selectedEmployer === "ALL") return mapPayload.routes;
    return mapPayload.routes.filter(
      (r) => r.employer_name.trim() === selectedEmployer
    );
  }, [mapPayload, selectedEmployer]);

  const displayedRoutes = useMemo(() => {
    if (isolateSelected && selectedContractIds.length > 0) {
      const selSet = new Set(selectedContractIds);
      return visibleRoutes.filter((r) => selSet.has(r.contract_id));
    }
    return visibleRoutes;
  }, [visibleRoutes, isolateSelected, selectedContractIds]);

  const routeColorById = useMemo(() => {
    const map = new Map<string, string>();
    for (const cid of selectedContractIds) {
      map.set(cid, getSelectedRouteColor(cid, selectedContractIds));
    }
    return map;
  }, [selectedContractIds]);

  const selectedRoutesForCard = useMemo(
    () =>
      selectedContractIds
        .map((id) => visibleRoutes.find((r) => r.contract_id === id))
        .filter((r): r is ActiveRouteMapItem => Boolean(r))
        .map((r) => ({
          contract_id: r.contract_id,
          route_code: r.route_code,
          route_name: r.route_name,
          color: routeColorById.get(r.contract_id) ?? SELECTED_ROUTE_PALETTE[0],
        })),
    [selectedContractIds, visibleRoutes, routeColorById]
  );

  const selectAllRoutes = () => {
    const allIds = visibleRoutes.map((r) => r.contract_id);
    selectedIdsRef.current = allIds;
    setSelectedContractIds(allIds);
    threeLayerRef.current?.setHighlight(allIds, hoveredIdRef.current);
    fitMapToRoutes(visibleRoutes, 90);
    if (visibleRoutes.length > 0 && (!selectedContract || !allIds.includes(selectedContract.id))) {
      loadContractDetail(visibleRoutes[0].contract_id);
    }
  };

  const handleEmployerChange = (nextEmployer: string) => {
    setSelectedEmployer(nextEmployer);
    if (!mapPayload) return;

    const nextRoutes =
      nextEmployer === "ALL"
        ? mapPayload.routes
        : mapPayload.routes.filter(
            (r) => r.employer_name.trim() === nextEmployer
          );
    const allowedIds = new Set(nextRoutes.map((r) => r.contract_id));

    // Selecting an employer highlights all its routes in red; resetting to ALL clears selection back to gray
    const nextSelected =
      nextEmployer === "ALL" ? [] : nextRoutes.map((r) => r.contract_id);
    selectedIdsRef.current = nextSelected;
    setSelectedContractIds(nextSelected);

    const nextHover =
      hoveredIdRef.current && allowedIds.has(hoveredIdRef.current)
        ? hoveredIdRef.current
        : null;
    if (!nextHover && hoveredIdRef.current) {
      hoveredIdRef.current = null;
      setHoveredContractId(null);
      setTooltip(null);
    }
    threeLayerRef.current?.setHighlight(nextSelected, nextHover);

    if (nextEmployer === "ALL") {
      setIsolateSelected(false);
      detailReqSeqRef.current++;
      setInspectingContractId(null);
      setSelectedContract(null);
      setLoadingContract(false);
    } else if (nextRoutes.length > 0) {
      if (!selectedContract || !allowedIds.has(selectedContract.id)) {
        loadContractDetail(nextRoutes[0].contract_id);
      }
    } else {
      detailReqSeqRef.current++;
      setInspectingContractId(null);
      setSelectedContract(null);
      setLoadingContract(false);
    }

    if (nextEmployer !== "ALL" && nextRoutes.length > 0) {
      fitMapToRoutes(nextRoutes, 90);
    } else if (nextEmployer === "ALL") {
      resetCamera();
    }
  };

  const clearSelectedRoutes = () => {
    selectedIdsRef.current = [];
    setSelectedContractIds([]);
    setIsolateSelected(false);
    threeLayerRef.current?.setHighlight([], hoveredIdRef.current);
    detailReqSeqRef.current++;
    setInspectingContractId(null);
    setSelectedContract(null);
    setLoadingContract(false);
  };

  useEffect(() => {
    overlapMenuOpenRef.current = Boolean(overlapMenu);
  }, [overlapMenu]);

  useEffect(() => {
    if (!overlapMenu) return;
    const onPointerDown = (ev: PointerEvent) => {
      if (
        overlapMenuRef.current &&
        !overlapMenuRef.current.contains(ev.target as Node)
      ) {
        setOverlapMenu(null);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        setOverlapMenu(null);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [overlapMenu]);

  useEffect(() => {
    if (!searchOpen) return;
    const onPointerDown = (ev: PointerEvent) => {
      if (topLeftRef.current && !topLeftRef.current.contains(ev.target as Node)) {
        setSearchOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [searchOpen]);

  useEffect(() => {
    let cancelled = false;
    const applyRoadCoordinatesToPayload = (
      prev: ActiveRoutesMapPayload | null,
      contractId: string,
      outboundCoords: [number, number][],
      inboundCoords: [number, number][]
    ): ActiveRoutesMapPayload | null => {
      if (!prev) return prev;
      const lineCoords =
        outboundCoords.length >= 2 ? outboundCoords : inboundCoords;
      return {
        ...prev,
        features: prev.features.map((f) => {
          if (
            f.geometry.type === "LineString" &&
            String(f.properties?.contract_id ?? "") === contractId &&
            lineCoords.length >= 2
          ) {
            return {
              ...f,
              geometry: {
                type: "LineString",
                coordinates: lineCoords,
              },
            };
          }
          return f;
        }),
        routes: prev.routes.map((r) =>
          r.contract_id === contractId
            ? {
                ...r,
                geometry_cached: true,
                road_outbound_coordinates: outboundCoords,
                road_inbound_coordinates: inboundCoords,
              }
            : r
        ),
      };
    };

    api
      .getActiveMapRoutes()
      .then(async (data) => {
        if (cancelled) return;

        // Hydrate any uncached routes from browser localStorage first if available
        let hydrated = data;
        const missingRoutes: ActiveRouteMapItem[] = [];
        for (const r of data.routes) {
          if (r.geometry_cached) continue;
          const sig =
            r.stops_signature ??
            computeClientStopsSignature(r.outbound_stops, r.inbound_stops);
          try {
            const raw = localStorage.getItem(`osrm_geom_${r.contract_id}`);
            if (raw) {
              const parsed = JSON.parse(raw) as {
                sig?: string;
                outbound?: [number, number][];
                inbound?: [number, number][];
              };
              if (
                parsed.sig === sig &&
                ((parsed.outbound?.length ?? 0) >= 2 ||
                  (parsed.inbound?.length ?? 0) >= 2)
              ) {
                hydrated =
                  applyRoadCoordinatesToPayload(
                    hydrated,
                    r.contract_id,
                    parsed.outbound ?? [],
                    parsed.inbound ?? []
                  ) ?? hydrated;
                // Sync browser-cached geometry up to DB cache if backend supports it
                api
                  .saveRouteGeometry({
                    contract_id: r.contract_id,
                    stops_signature: sig,
                    outbound: parsed.outbound ?? [],
                    inbound: parsed.inbound ?? [],
                  })
                  .catch(() => {});
                continue;
              }
            }
          } catch {
            // Ignore malformed localStorage entries
          }
          if (r.outbound_stops.length >= 2 || r.inbound_stops.length >= 2) {
            missingRoutes.push(r);
          }
        }

        if (!cancelled) setMapPayload(hydrated);
        if (missingRoutes.length === 0) return;

        // Resolve uncached routes via OSRM with small concurrency & persist to Postgres + localStorage
        let cursor = 0;
        const worker = async () => {
          while (!cancelled) {
            const idx = cursor++;
            if (idx >= missingRoutes.length) break;
            const r = missingRoutes[idx];
            const sig =
              r.stops_signature ??
              computeClientStopsSignature(r.outbound_stops, r.inbound_stops);
            try {
              const outboundCoords =
                r.outbound_stops.length >= 2
                  ? await fetchRoadGeometryForStops(r.outbound_stops)
                  : [];
              const inboundCoords =
                r.inbound_stops.length >= 2
                  ? await fetchRoadGeometryForStops(r.inbound_stops)
                  : [];
              if (
                cancelled ||
                (outboundCoords.length < 2 && inboundCoords.length < 2)
              ) {
                continue;
              }

              try {
                localStorage.setItem(
                  `osrm_geom_${r.contract_id}`,
                  JSON.stringify({
                    sig,
                    outbound: outboundCoords,
                    inbound: inboundCoords,
                  })
                );
              } catch {
                // Ignore storage quota errors
              }

              if (!cancelled) {
                setMapPayload((prev) =>
                  applyRoadCoordinatesToPayload(
                    prev,
                    r.contract_id,
                    outboundCoords,
                    inboundCoords
                  )
                );
              }

              await api
                .saveRouteGeometry({
                  contract_id: r.contract_id,
                  stops_signature: sig,
                  outbound: outboundCoords,
                  inbound: inboundCoords,
                })
                .catch(() => {});
            } catch (err) {
              console.warn(`OSRM route lookup skipped for ${r.route_code}:`, err);
            }
          }
        };

        await Promise.all([worker(), worker()]);
      })
      .catch((err) => console.error("Failed to load active map routes:", err));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!mapContainerRef.current) return;

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: createDioramaMapStyle(),
      center: INITIAL_CENTER,
      zoom: INITIAL_ZOOM,
      pitch: INITIAL_PITCH,
      bearing: INITIAL_BEARING,
      maxBounds: REGION_MAX_BOUNDS,
      antialias: true,
    });
    mapRef.current = map;

    const dioramaLayer = new PostalDioramaLayer();
    threeLayerRef.current = dioramaLayer;

    map.on("load", () => {
      map.addSource("active-routes", {
        type: "geojson",
        promoteId: "contract_id",
        data: { type: "FeatureCollection", features: [] },
      });

      map.addSource("overlap-shared-routes", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });

      map.addSource("post-offices-pts", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });

      map.addSource("focused-route-stops", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });

      // Elevated route shadow for diorama depth
      map.addLayer({
        id: "active-routes-shadow",
        type: "line",
        source: "active-routes",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#1D2B44",
          "line-opacity": 0.1,
          "line-translate": [1.5, 2.5],
          "line-width": ["interpolate", ["linear"], ["zoom"], 5, 3.5, 10, 5.5],
        },
      });

      // Route casing (subtle slate when unselected, navy on hover)
      map.addLayer({
        id: "active-routes-casing",
        type: "line",
        source: "active-routes",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": [
            "case",
            ["boolean", ["feature-state", "hover"], false],
            "#1D2B44",
            "#64748B",
          ],
          "line-width": [
            "case",
            ["boolean", ["feature-state", "hover"], false],
            7,
            4.6,
          ],
        },
      });

      // Main route line (neutral gray when unselected, yellow highlight on hover)
      map.addLayer({
        id: "active-routes-line",
        type: "line",
        source: "active-routes",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": [
            "case",
            ["boolean", ["feature-state", "hover"], false],
            "#F5B700",
            "#A1A1AA",
          ],
          "line-width": [
            "case",
            ["boolean", ["feature-state", "hover"], false],
            5,
            2.8,
          ],
        },
      });

      // Subtle dashes along unselected route
      map.addLayer({
        id: "active-routes-dashes",
        type: "line",
        source: "active-routes",
        layout: { "line-cap": "butt", "line-join": "round" },
        paint: {
          "line-color": "#F4F4F5",
          "line-opacity": 0.45,
          "line-width": 1.1,
          "line-dasharray": [2.2, 2.8],
        },
      });

      // Highlighted selected routes (uniform equal width across all selected routes)
      map.addLayer({
        id: "selected-route-casing",
        type: "line",
        source: "active-routes",
        filter: ["==", ["get", "contract_id"], "__none__"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#1D2B44",
          "line-width": 7.5,
        },
      });

      map.addLayer({
        id: "selected-route-line",
        type: "line",
        source: "active-routes",
        filter: ["==", ["get", "contract_id"], "__none__"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": ["coalesce", ["get", "selected_color"], "#E30613"],
          "line-width": 5,
        },
      });

      map.addLayer({
        id: "selected-route-dashes",
        type: "line",
        source: "active-routes",
        filter: ["==", ["get", "contract_id"], "__none__"],
        layout: { "line-cap": "butt", "line-join": "round" },
        paint: {
          "line-color": "#FFFDF9",
          "line-opacity": 0.85,
          "line-width": 1.35,
          "line-dasharray": [2.2, 2.8],
        },
      });

      // Equal-width alternating multi-color stripes on shared segments between 2+ selected routes
      map.addLayer({
        id: "overlap-shared-base",
        type: "line",
        source: "overlap-shared-routes",
        filter: ["==", ["get", "slot"], 0],
        layout: { "line-cap": "butt", "line-join": "round" },
        paint: {
          "line-color": ["get", "color"],
          "line-width": 5,
        },
      });

      const overlapStripeSpecs: {
        id: string;
        total: number;
        slot: number;
        dash: number[];
      }[] = [
        { id: "overlap-shared-2-1", total: 2, slot: 1, dash: [2.2, 2.2] },
        { id: "overlap-shared-3-1", total: 3, slot: 1, dash: [4, 2] },
        { id: "overlap-shared-3-2", total: 3, slot: 2, dash: [2, 4] },
        { id: "overlap-shared-4-1", total: 4, slot: 1, dash: [4.5, 1.5] },
        { id: "overlap-shared-4-2", total: 4, slot: 2, dash: [3, 3] },
        { id: "overlap-shared-4-3", total: 4, slot: 3, dash: [1.5, 4.5] },
      ];

      for (const spec of overlapStripeSpecs) {
        map.addLayer({
          id: spec.id,
          type: "line",
          source: "overlap-shared-routes",
          filter: [
            "all",
            ["==", ["get", "total"], spec.total],
            ["==", ["get", "slot"], spec.slot],
          ],
          layout: { "line-cap": "butt", "line-join": "round" },
          paint: {
            "line-color": ["get", "color"],
            "line-width": 5,
            "line-dasharray": spec.dash,
          },
        });
      }

      // Topmost hovered route highlight (always pops above overlapping lines)
      map.addLayer({
        id: "hovered-route-casing",
        type: "line",
        source: "active-routes",
        filter: ["==", ["get", "contract_id"], "__none__"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#1D2B44",
          "line-width": 8.5,
        },
      });

      map.addLayer({
        id: "hovered-route-line",
        type: "line",
        source: "active-routes",
        filter: ["==", ["get", "contract_id"], "__none__"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#F5B700",
          "line-width": 5.5,
        },
      });

      // Invisible wider hit layer
      map.addLayer({
        id: "active-routes-hit",
        type: "line",
        source: "active-routes",
        paint: {
          "line-color": "#000000",
          "line-opacity": 0,
          "line-width": 18,
        },
      });

      // Post office base circles
      map.addLayer({
        id: "post-offices-dots",
        type: "circle",
        source: "post-offices-pts",
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, 3.5, 9, 6.5],
          "circle-color": "#F5B700",
          "circle-stroke-color": "#1D2B44",
          "circle-stroke-width": 2,
        },
      });

      // Highlighted stops for hovered/selected route
      map.addLayer({
        id: "focused-route-stops-dots",
        type: "circle",
        source: "focused-route-stops",
        paint: {
          "circle-radius": 9,
          "circle-color": [
            "match",
            ["get", "role"],
            "origin",
            "#E30613",
            "destination",
            "#1D2B44",
            "#F5B700",
          ],
          "circle-stroke-color": "#FFFDF9",
          "circle-stroke-width": 2.5,
        },
      });

      // Add Three.js 3D diorama custom layer
      map.addLayer(dioramaLayer);
      addProvinceLabelMarkers(map);

      map.on("zoomend", () => {
        setMapZoom(map.getZoom());
      });

      // Interactions (supports clicking/hovering routes, overlapping routes, 3D delivery trucks, and 3D post offices)
      const collectHitRoutes = (pt: maplibregl.Point) => {
        const seen = new Set<string>();
        const hits: {
          contractId: string;
          routeName: string;
          contractNumber: string;
        }[] = [];

        for (const th of dioramaLayer.hitTestTrucks(pt.x, pt.y)) {
          if (seen.has(th.contractId)) continue;
          seen.add(th.contractId);
          hits.push({
            contractId: th.contractId,
            routeName: th.routeName,
            contractNumber: th.contractNumber,
          });
        }

        const feats = map.queryRenderedFeatures(pt, {
          layers: ["active-routes-hit"],
        });
        for (const f of feats) {
          const cid = String(f.properties?.contract_id ?? "");
          if (!cid || seen.has(cid)) continue;
          seen.add(cid);
          hits.push({
            contractId: cid,
            routeName: String(f.properties?.route_name ?? ""),
            contractNumber: String(f.properties?.contract_number ?? ""),
          });
        }

        return hits;
      };

      map.on("mousemove", (e) => {
        if (overlapMenuOpenRef.current) return;

        const hits = collectHitRoutes(e.point);
        if (hits.length > 0) {
          map.getCanvas().style.cursor = "pointer";
          window.dispatchEvent(
            new CustomEvent("postal:hover-routes", {
              detail: {
                point: { x: e.point.x, y: e.point.y },
                routes: hits,
              },
            })
          );
          return;
        }

        if (hoveredIdRef.current) {
          window.dispatchEvent(
            new CustomEvent("postal:hover-routes", {
              detail: { point: null, routes: [] },
            })
          );
        }

        const officeHit = dioramaLayer.hitTestPostOffice(e.point.x, e.point.y);
        if (officeHit) {
          map.getCanvas().style.cursor = "pointer";
          setTooltip({
            x: e.point.x,
            y: e.point.y,
            title: `${officeHit.office_code} — ${officeHit.name}`,
            subtitle: "ที่ทำการไปรษณีย์ · คลิกเพื่อซูมดูตำแหน่ง",
          });
        } else {
          map.getCanvas().style.cursor = "";
          setTooltip(null);
        }
      });

      map.on("click", (e) => {
        const hits = collectHitRoutes(e.point);
        if (hits.length > 0) {
          window.dispatchEvent(
            new CustomEvent("postal:click-routes", {
              detail: {
                point: { x: e.point.x, y: e.point.y },
                routes: hits,
              },
            })
          );
          return;
        }

        const officeHit = dioramaLayer.hitTestPostOffice(e.point.x, e.point.y);
        if (officeHit) {
          map.flyTo({
            center: [officeHit.longitude, officeHit.latitude],
            zoom: 10.5,
            pitch: 52,
            duration: 900,
          });
        }
      });

      setMapReady(true);
    });

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Push fetched & filtered map payload + equal-width selected colors & shared stripes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !mapPayload) return;

    const displayedIds = new Set(displayedRoutes.map((r) => r.contract_id));
    const routeFeatures = mapPayload.features
      .filter(
        (f) =>
          f.geometry.type === "LineString" &&
          displayedIds.has(String(f.properties?.contract_id ?? ""))
      )
      .map((f) => {
        const cid = String(f.properties?.contract_id ?? "");
        const selColor = routeColorById.get(cid) ?? "#E30613";
        return {
          ...f,
          properties: {
            ...(f.properties ?? {}),
            contract_id: cid,
            selected_color: selColor,
          },
        };
      });

    const selectedFeatureInputs = selectedContractIds
      .map((cid) => {
        const feat = routeFeatures.find((f) => f.properties.contract_id === cid);
        if (!feat || feat.geometry.type !== "LineString") return null;
        return {
          contractId: cid,
          color: routeColorById.get(cid) ?? "#E30613",
          coordinates: (feat.geometry as GeoJSON.LineString).coordinates as [
            number,
            number
          ][],
        };
      })
      .filter(
        (x): x is { contractId: string; color: string; coordinates: [number, number][] } =>
          Boolean(x)
      );

    const sharedFeatures = buildSharedOverlapFeatures(selectedFeatureInputs);

    const officeFeatures = mapPayload.features.filter(
      (f) => f.geometry.type === "Point"
    );
    const routeSrc = map.getSource("active-routes") as GeoJSONSource | undefined;
    const overlapSrc = map.getSource("overlap-shared-routes") as
      | GeoJSONSource
      | undefined;
    const officeSrc = map.getSource("post-offices-pts") as GeoJSONSource | undefined;
    if (routeSrc) {
      routeSrc.setData({ type: "FeatureCollection", features: routeFeatures });
    }
    if (overlapSrc) {
      overlapSrc.setData({ type: "FeatureCollection", features: sharedFeatures });
    }
    if (officeSrc) {
      officeSrc.setData({ type: "FeatureCollection", features: officeFeatures });
    }
  }, [
    mapReady,
    mapPayload,
    displayedRoutes,
    selectedContractIds,
    routeColorById,
  ]);

  // Populate 3D diorama meshes only when payload or employer filter changes (keeps truck positions smooth)
  useEffect(() => {
    if (!mapReady || !mapPayload) return;
    threeLayerRef.current?.setData(mapPayload.post_offices, visibleRoutes);
  }, [mapReady, mapPayload, visibleRoutes]);

  // Sync 3D truck isolation & visibility without resetting animations
  useEffect(() => {
    if (!mapReady) return;
    threeLayerRef.current?.setIsolatedContractIds(
      isolateSelected && selectedContractIds.length > 0
        ? selectedContractIds
        : null
    );
  }, [mapReady, isolateSelected, selectedContractIds]);

  useEffect(() => {
    if (!mapReady) return;
    threeLayerRef.current?.setShowTrucks(showTrucks);
  }, [mapReady, showTrucks]);

  // Keep MapLibre hover layers + Three.js highlight synced with hoveredContractId
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    if (hoveredIdRef.current && hoveredIdRef.current !== hoveredContractId) {
      map.setFeatureState(
        { source: "active-routes", id: hoveredIdRef.current },
        { hover: false }
      );
    }
    hoveredIdRef.current = hoveredContractId;

    const hoverFilter: maplibregl.FilterSpecification = hoveredContractId
      ? ["==", ["get", "contract_id"], hoveredContractId]
      : ["==", ["get", "contract_id"], "__none__"];

    for (const layerId of ["hovered-route-casing", "hovered-route-line"]) {
      if (map.getLayer(layerId)) {
        map.setFilter(layerId, hoverFilter);
      }
    }
    if (hoveredContractId) {
      map.setFeatureState(
        { source: "active-routes", id: hoveredContractId },
        { hover: true }
      );
    }
    threeLayerRef.current?.setHighlight(selectedIdsRef.current, hoveredContractId);
  }, [mapReady, hoveredContractId]);

  // Highlight selected routes in solid red and subtly dim unselected routes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const hasSelection = selectedContractIds.length > 0;
    const filterExpr: maplibregl.FilterSpecification = hasSelection
      ? ["in", ["get", "contract_id"], ["literal", selectedContractIds]]
      : ["==", ["get", "contract_id"], "__none__"];

    for (const layerId of [
      "selected-route-casing",
      "selected-route-line",
      "selected-route-dashes",
    ]) {
      if (map.getLayer(layerId)) {
        map.setFilter(layerId, filterExpr);
      }
    }
    if (map.getLayer("selected-route-dashes")) {
      map.setPaintProperty(
        "selected-route-dashes",
        "line-opacity",
        selectedContractIds.length > 1 ? 0 : 0.85
      );
    }

    const dimOpacity = hasSelection ? 0.28 : 1;
    if (map.getLayer("active-routes-casing")) {
      map.setPaintProperty("active-routes-casing", "line-opacity", dimOpacity);
    }
    if (map.getLayer("active-routes-line")) {
      map.setPaintProperty("active-routes-line", "line-opacity", dimOpacity);
    }
    if (map.getLayer("active-routes-dashes")) {
      map.setPaintProperty(
        "active-routes-dashes",
        "line-opacity",
        hasSelection ? 0.14 : 0.45
      );
    }
    if (map.getLayer("active-routes-shadow")) {
      map.setPaintProperty(
        "active-routes-shadow",
        "line-opacity",
        hasSelection ? 0.06 : 0.14
      );
    }
  }, [mapReady, selectedContractIds, visibleRoutes, mapPayload]);

  // Smart numbered stop markers + post office badges on the 3D diorama map
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !mapPayload) return;

    const focusedRoutes: ActiveRouteMapItem[] =
      selectedContractIds.length > 0
        ? selectedContractIds
            .map((id) => visibleRoutes.find((r) => r.contract_id === id))
            .filter((r): r is ActiveRouteMapItem => Boolean(r))
        : hoveredContractId
        ? (() => {
            const hr = visibleRoutes.find(
              (r) => r.contract_id === hoveredContractId
            );
            return hr ? [hr] : [];
          })()
        : [];

    const formatStopRange = (
      arr: string | null | undefined,
      dep: string | null | undefined
    ): string | null => {
      const a = arr ? formatTimeShort(arr) : null;
      const d = dep ? formatTimeShort(dep) : null;
      if (a && d && a !== d) return `${a}–${d}`;
      return d ?? a ?? null;
    };

    const getRouteSeq = (r: ActiveRouteMapItem) => {
      const outbound =
        selectedContract?.id === r.contract_id
          ? selectedContract.stops
              .filter((s) => s.direction === "OUTBOUND")
              .sort((a, b) => a.stop_order - b.stop_order)
          : r.outbound_stops;
      const inbound =
        selectedContract?.id === r.contract_id
          ? selectedContract.stops
              .filter((s) => s.direction === "INBOUND")
              .sort((a, b) => a.stop_order - b.stop_order)
          : r.inbound_stops;
      return { outbound, inbound, seq: outbound.length > 0 ? outbound : inbound };
    };

    const renderMarkers = () => {
      const focusedSrc = map.getSource("focused-route-stops") as
        | GeoJSONSource
        | undefined;

      // Collect deduplicated stop points for map circles
      const stopDotByOffice = new Map<
        string,
        { lng: number; lat: number; role: "origin" | "destination" | "mid" }
      >();
      const roleRank = { origin: 3, destination: 2, mid: 1 };

      for (const r of focusedRoutes) {
        const { seq } = getRouteSeq(r);
        seq.forEach((s, idx) => {
          const role: "origin" | "destination" | "mid" =
            idx === 0
              ? "origin"
              : idx === seq.length - 1
              ? "destination"
              : "mid";
          const prev = stopDotByOffice.get(s.post_office_id);
          if (!prev || roleRank[role] > roleRank[prev.role]) {
            stopDotByOffice.set(s.post_office_id, {
              lng: s.longitude,
              lat: s.latitude,
              role,
            });
          }
        });
      }

      if (focusedSrc) {
        focusedSrc.setData({
          type: "FeatureCollection",
          features: Array.from(stopDotByOffice.values()).map((pt) => ({
            type: "Feature",
            geometry: {
              type: "Point",
              coordinates: [pt.lng, pt.lat],
            },
            properties: {
              role: pt.role,
            },
          })),
        });
      }

      officeLabelMarkersRef.current.forEach((m) => m.remove());

      const makeNameMarker = (name: string, lng: number, lat: number) => {
        const el = document.createElement("div");
        el.textContent = name;
        el.style.cursor = "pointer";
        el.style.fontFamily = "var(--font-thai)";
        el.style.fontSize = "11px";
        el.style.fontWeight = "700";
        el.style.color = "#1D2B44";
        el.style.background = "#FFFDF9";
        el.style.border = "1.5px solid #1D2B44";
        el.style.boxShadow = "2px 2px 0 #1D2B44";
        el.style.padding = "1px 6px";
        el.style.borderRadius = "3px";
        el.style.whiteSpace = "nowrap";
        el.addEventListener("click", (ev) => {
          ev.stopPropagation();
          map.flyTo({
            center: [lng, lat],
            zoom: 10.5,
            pitch: is3D ? 52 : 0,
            duration: 900,
          });
        });
        return new maplibregl.Marker({ element: el, anchor: "top", offset: [0, 12] })
          .setLngLat([lng, lat])
          .addTo(map);
      };

      // When times are hidden on focused routes, render only clean post office names (or nothing)
      if (focusedRoutes.length >= 1 && !showStopTimes) {
        if (!showOfficeNames) {
          officeLabelMarkersRef.current = [];
          return;
        }
        const uniqueOffices = new Map<
          string,
          { name: string; lng: number; lat: number }
        >();
        for (const r of focusedRoutes) {
          const { seq } = getRouteSeq(r);
          for (const s of seq) {
            if (!uniqueOffices.has(s.post_office_id)) {
              uniqueOffices.set(s.post_office_id, {
                name: s.office_name,
                lng: s.longitude,
                lat: s.latitude,
              });
            }
          }
        }
        officeLabelMarkersRef.current = Array.from(uniqueOffices.values()).map((o) =>
          makeNameMarker(o.name, o.lng, o.lat)
        );
        return;
      }

      if (focusedRoutes.length === 1) {
        if (!showOfficeNames && !showStopTimes) {
          officeLabelMarkersRef.current = [];
          return;
        }
        const route = focusedRoutes[0];
        const { outbound, inbound, seq } = getRouteSeq(route);
        const inboundByOfficeId = new Map<
          string,
          { arrival_time: string | null; departure_time: string | null }
        >();
        for (const s of inbound) {
          inboundByOfficeId.set(s.post_office_id, {
            arrival_time: s.arrival_time,
            departure_time: s.departure_time,
          });
        }

        officeLabelMarkersRef.current = seq.map((s, idx) => {
          const isFirst = idx === 0;
          const isLast = idx === seq.length - 1;
          const badgeBg = isFirst ? "#E30613" : isLast ? "#1D2B44" : "#F5B700";
          const badgeFg = isFirst || isLast ? "#FFFFFF" : "#1D2B44";

          const el = document.createElement("div");
          el.style.cursor = "pointer";
          el.style.display = "inline-flex";
          el.style.flexDirection = "column";
          el.style.gap = "2px";
          el.style.fontFamily = "var(--font-thai)";
          el.style.color = "#1D2B44";
          el.style.background = "#FFFDF9";
          el.style.border = "2px solid #1D2B44";
          el.style.boxShadow = "2px 2px 0 #1D2B44";
          el.style.padding = "3px 7px 3px 4px";
          el.style.borderRadius = "4px";
          el.style.whiteSpace = "nowrap";

          const topRow = document.createElement("div");
          topRow.style.display = "flex";
          topRow.style.alignItems = "center";
          topRow.style.gap = "5px";
          topRow.style.fontSize = "11.5px";
          topRow.style.fontWeight = "700";

          const num = document.createElement("span");
          num.textContent = String(s.stop_order);
          num.style.display = "inline-flex";
          num.style.alignItems = "center";
          num.style.justifyContent = "center";
          num.style.minWidth = "18px";
          num.style.height = "18px";
          num.style.borderRadius = "3px";
          num.style.fontFamily = "var(--font-mono)";
          num.style.fontSize = "11px";
          num.style.fontWeight = "700";
          num.style.background = badgeBg;
          num.style.color = badgeFg;

          topRow.appendChild(num);
          if (showOfficeNames) {
            const nameSpan = document.createElement("span");
            nameSpan.textContent = s.office_name;
            topRow.appendChild(nameSpan);
          }

          const outTime = showStopTimes
            ? outbound.length > 0
              ? formatStopRange(s.arrival_time, s.departure_time)
              : null
            : null;
          const inRec = inboundByOfficeId.get(s.post_office_id);
          const inTime = showStopTimes
            ? inRec
              ? formatStopRange(inRec.arrival_time, inRec.departure_time)
              : outbound.length === 0
              ? formatStopRange(s.arrival_time, s.departure_time)
              : null
            : null;

          if (!showOfficeNames && (outTime || inTime)) {
            if (outTime) {
              const outSpan = document.createElement("span");
              outSpan.style.fontFamily = "var(--font-mono)";
              outSpan.style.fontSize = "10.5px";
              outSpan.style.color = "#C8102E";
              outSpan.textContent = `ไป ${outTime}`;
              topRow.appendChild(outSpan);
            }
            if (inTime) {
              const inSpan = document.createElement("span");
              inSpan.style.fontFamily = "var(--font-mono)";
              inSpan.style.fontSize = "10.5px";
              inSpan.style.color = "#1D2B44";
              inSpan.textContent = `กลับ ${inTime}`;
              topRow.appendChild(inSpan);
            }
            el.appendChild(topRow);
          } else {
            el.appendChild(topRow);
            if (outTime || inTime) {
              const timeRow = document.createElement("div");
              timeRow.style.fontFamily = "var(--font-mono)";
              timeRow.style.fontSize = "10px";
              timeRow.style.fontWeight = "600";
              timeRow.style.paddingLeft = "2px";
              timeRow.style.display = "flex";
              timeRow.style.gap = "6px";
              if (outTime) {
                const outSpan = document.createElement("span");
                outSpan.style.color = "#C8102E";
                outSpan.textContent = `ไป ${outTime}`;
                timeRow.appendChild(outSpan);
              }
              if (inTime) {
                const inSpan = document.createElement("span");
                inSpan.style.color = "#1D2B44";
                inSpan.textContent = `กลับ ${inTime}`;
                timeRow.appendChild(inSpan);
              }
              el.appendChild(timeRow);
            }
          }
          el.addEventListener("click", (ev) => {
            ev.stopPropagation();
            map.flyTo({
              center: [s.longitude, s.latitude],
              zoom: 10.5,
              pitch: is3D ? 52 : 0,
              duration: 900,
            });
          });
          return new maplibregl.Marker({
            element: el,
            anchor: "top",
            offset: [0, 12],
          })
            .setLngLat([s.longitude, s.latitude])
            .addTo(map);
        });
        return;
      }

      if (focusedRoutes.length > 1) {
        if (!showOfficeNames && !showStopTimes) {
          officeLabelMarkersRef.current = [];
          return;
        }
        // Group stops by post office so shared hubs combine cleanly without overlapping
        const grouped = new Map<
          string,
          {
            office_name: string;
            latitude: number;
            longitude: number;
            entries: {
              contract_id: string;
              route_code: string;
              stop_order: number;
              isFirst: boolean;
              isLast: boolean;
              outTime: string | null;
              inTime: string | null;
            }[];
          }
        >();

        for (const route of focusedRoutes) {
          const { outbound, inbound, seq } = getRouteSeq(route);
          const inboundByOffice = new Map(
            inbound.map((s) => [s.post_office_id, s])
          );
          seq.forEach((s, idx) => {
            const outTime =
              outbound.length > 0
                ? formatStopRange(s.arrival_time, s.departure_time)
                : null;
            const inRec = inboundByOffice.get(s.post_office_id);
            const inTime = inRec
              ? formatStopRange(inRec.arrival_time, inRec.departure_time)
              : outbound.length === 0
              ? formatStopRange(s.arrival_time, s.departure_time)
              : null;
            const bucket = grouped.get(s.post_office_id) ?? {
              office_name: s.office_name,
              latitude: s.latitude,
              longitude: s.longitude,
              entries: [],
            };
            bucket.entries.push({
              contract_id: route.contract_id,
              route_code: route.route_code,
              stop_order: s.stop_order,
              isFirst: idx === 0,
              isLast: idx === seq.length - 1,
              outTime,
              inTime,
            });
            grouped.set(s.post_office_id, bucket);
          });
        }

        officeLabelMarkersRef.current = Array.from(grouped.values()).map((g) => {
          const el = document.createElement("div");
          el.style.cursor = "pointer";
          el.style.display = "inline-flex";
          el.style.flexDirection = "column";
          el.style.gap = "2px";
          el.style.fontFamily = "var(--font-thai)";
          el.style.color = "#1D2B44";
          el.style.background = "#FFFDF9";
          el.style.border = "2px solid #1D2B44";
          el.style.boxShadow = "2px 2px 0 #1D2B44";
          el.style.padding = "3px 7px 3px 5px";
          el.style.borderRadius = "4px";
          el.style.whiteSpace = "nowrap";

          if (g.entries.length === 1) {
            const item = g.entries[0];
            const badgeBg = item.isFirst
              ? "#E30613"
              : item.isLast
              ? "#1D2B44"
              : "#F5B700";
            const badgeFg = item.isFirst || item.isLast ? "#FFFFFF" : "#1D2B44";

            const topRow = document.createElement("div");
            topRow.style.display = "flex";
            topRow.style.alignItems = "center";
            topRow.style.gap = "5px";
            topRow.style.fontSize = "11.5px";
            topRow.style.fontWeight = "700";

            const num = document.createElement("span");
            num.textContent = String(item.stop_order);
            num.style.display = "inline-flex";
            num.style.alignItems = "center";
            num.style.justifyContent = "center";
            num.style.minWidth = "18px";
            num.style.height = "18px";
            num.style.borderRadius = "3px";
            num.style.fontFamily = "var(--font-mono)";
            num.style.fontSize = "11px";
            num.style.fontWeight = "700";
            num.style.background = badgeBg;
            num.style.color = badgeFg;

            const nameSpan = document.createElement("span");
            nameSpan.textContent = g.office_name;

            const codeSpan = document.createElement("span");
            codeSpan.textContent = item.route_code;
            codeSpan.style.fontFamily = "var(--font-mono)";
            codeSpan.style.fontSize = "9.5px";
            codeSpan.style.color = "#E30613";
            codeSpan.style.background = "#FEF2F2";
            codeSpan.style.border = "1px solid #FECACA";
            codeSpan.style.padding = "0 4px";
            codeSpan.style.borderRadius = "2px";

            topRow.appendChild(num);
            if (showOfficeNames) {
              const nameSpan = document.createElement("span");
              nameSpan.textContent = g.office_name;
              topRow.appendChild(nameSpan);
            }
            topRow.appendChild(codeSpan);
            el.appendChild(topRow);

            if (showStopTimes && (item.outTime || item.inTime)) {
              const timeRow = document.createElement("div");
              timeRow.style.fontFamily = "var(--font-mono)";
              timeRow.style.fontSize = "10px";
              timeRow.style.fontWeight = "600";
              timeRow.style.display = "flex";
              timeRow.style.gap = "6px";
              if (item.outTime) {
                const outSpan = document.createElement("span");
                outSpan.style.color = "#C8102E";
                outSpan.textContent = `ไป ${item.outTime}`;
                timeRow.appendChild(outSpan);
              }
              if (item.inTime) {
                const inSpan = document.createElement("span");
                inSpan.style.color = "#1D2B44";
                inSpan.textContent = `กลับ ${item.inTime}`;
                timeRow.appendChild(inSpan);
              }
              el.appendChild(timeRow);
            }
          } else {
            const topRow = document.createElement("div");
            topRow.style.display = "flex";
            topRow.style.alignItems = "center";
            topRow.style.gap = "5px";
            topRow.style.fontSize = "11.5px";
            topRow.style.fontWeight = "700";

            const countBadge = document.createElement("span");
            countBadge.textContent = `${g.entries.length}`;
            countBadge.style.display = "inline-flex";
            countBadge.style.alignItems = "center";
            countBadge.style.justifyContent = "center";
            countBadge.style.minWidth = "18px";
            countBadge.style.height = "18px";
            countBadge.style.borderRadius = "3px";
            countBadge.style.fontFamily = "var(--font-mono)";
            countBadge.style.fontSize = "10.5px";
            countBadge.style.fontWeight = "700";
            countBadge.style.background = "#E30613";
            countBadge.style.color = "#FFFFFF";

            topRow.appendChild(countBadge);
            if (showOfficeNames) {
              const nameSpan = document.createElement("span");
              nameSpan.textContent = g.office_name;
              topRow.appendChild(nameSpan);
            } else {
              const labelSpan = document.createElement("span");
              labelSpan.textContent = `${g.entries.length} เส้นทาง`;
              topRow.appendChild(labelSpan);
            }
            el.appendChild(topRow);

            const shown = g.entries.slice(0, 3);
            for (const entry of shown) {
              const row = document.createElement("div");
              row.style.fontFamily = "var(--font-mono)";
              row.style.fontSize = "10px";
              row.style.display = "flex";
              row.style.alignItems = "center";
              row.style.gap = "5px";
              row.style.color = "#52525B";
              const dot = document.createElement("span");
              dot.style.width = "7px";
              dot.style.height = "7px";
              dot.style.borderRadius = "50%";
              dot.style.flexShrink = "0";
              dot.style.background =
                routeColorById.get(entry.contract_id) ?? "#E30613";
              row.appendChild(dot);
              const routePart = document.createElement("strong");
              routePart.style.color = "#1D2B44";
              routePart.textContent = `${entry.route_code} #${entry.stop_order}`;
              row.appendChild(routePart);
              if (showStopTimes && entry.outTime) {
                const tOut = document.createElement("span");
                tOut.style.color = "#C8102E";
                tOut.textContent = `ไป ${entry.outTime}`;
                row.appendChild(tOut);
              }
              if (showStopTimes && entry.inTime) {
                const tIn = document.createElement("span");
                tIn.style.color = "#1D2B44";
                tIn.textContent = `กลับ ${entry.inTime}`;
                row.appendChild(tIn);
              }
              el.appendChild(row);
            }
            if (g.entries.length > 3) {
              const more = document.createElement("div");
              more.style.fontSize = "10px";
              more.style.color = "#71717A";
              more.textContent = `+ อีก ${g.entries.length - 3} เส้นทาง`;
              el.appendChild(more);
            }
          }

          el.addEventListener("click", (ev) => {
            ev.stopPropagation();
            map.flyTo({
              center: [g.longitude, g.latitude],
              zoom: 10.5,
              pitch: is3D ? 52 : 0,
              duration: 900,
            });
          });

          return new maplibregl.Marker({
            element: el,
            anchor: "top",
            offset: [0, 12],
          })
            .setLngLat([g.longitude, g.latitude])
            .addTo(map);
        });
        return;
      }

      if (!showOfficeNames) {
        officeLabelMarkersRef.current = [];
        return;
      }

      const visibleIds = new Set<string>();
      if (mapZoom >= 9.6) {
        mapPayload.post_offices.forEach((po) => visibleIds.add(po.id));
      } else {
        for (const r of visibleRoutes) {
          const seq =
            r.outbound_stops.length > 0 ? r.outbound_stops : r.inbound_stops;
          if (seq.length > 0) {
            visibleIds.add(seq[0].post_office_id);
            visibleIds.add(seq[seq.length - 1].post_office_id);
          }
        }
        if (visibleIds.size === 0 && selectedEmployer === "ALL") {
          mapPayload.post_offices.slice(0, 8).forEach((po) => visibleIds.add(po.id));
        }
      }

      officeLabelMarkersRef.current = mapPayload.post_offices
        .filter((po) => visibleIds.has(po.id))
        .map((po) => makeNameMarker(po.name, po.longitude, po.latitude));
    };

    renderMarkers();
  }, [
    mapReady,
    mapPayload,
    visibleRoutes,
    selectedEmployer,
    selectedContractIds,
    selectedContract,
    hoveredContractId,
    showOfficeNames,
    showStopTimes,
    mapZoom,
    is3D,
    routeColorById,
  ]);

  // Bridge custom click & hover events (including overlapping route clusters) to React state
  useEffect(() => {
    interface HitRouteDetail {
      contractId: string;
      routeName: string;
      contractNumber: string;
    }

    const onClickRoutes = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{
          point: { x: number; y: number };
          routes: HitRouteDetail[];
        }>
      ).detail;
      if (!detail || detail.routes.length === 0) return;

      if (detail.routes.length === 1) {
        setOverlapMenu(null);
        const cid = detail.routes[0].contractId;
        const item = mapPayload?.routes.find((r) => r.contract_id === cid);
        toggleRouteSelection(cid, item, {
          flyIfAdding: selectedIdsRef.current.length === 0,
        });
        return;
      }

      const matched = detail.routes
        .map((hit) => mapPayload?.routes.find((r) => r.contract_id === hit.contractId))
        .filter((r): r is ActiveRouteMapItem => Boolean(r));

      if (matched.length <= 1) {
        const cid = matched[0]?.contract_id ?? detail.routes[0].contractId;
        const item = matched[0];
        setOverlapMenu(null);
        toggleRouteSelection(cid, item, {
          flyIfAdding: selectedIdsRef.current.length === 0,
        });
        return;
      }

      setTooltip(null);
      setOverlapMenu({
        x: detail.point.x,
        y: detail.point.y,
        routes: matched,
      });
    };

    const onHoverRoutes = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{
          point: { x: number; y: number } | null;
          routes: HitRouteDetail[];
        }>
      ).detail;

      if (!detail || !detail.point || detail.routes.length === 0) {
        setHoveredContractId(null);
        setTooltip(null);
        return;
      }

      const topHit = detail.routes[0];
      setHoveredContractId(topHit.contractId);

      if (detail.routes.length === 1) {
        const isSelected = selectedIdsRef.current.includes(topHit.contractId);
        const routeObj = mapPayload?.routes.find(
          (r) => r.contract_id === topHit.contractId
        );
        const title = routeObj
          ? `[${routeObj.route_code}] ${routeObj.route_name}`
          : topHit.routeName;
        setTooltip({
          x: detail.point.x,
          y: detail.point.y,
          title,
          subtitle: isSelected
            ? "เลือกแสดงอยู่ · คลิกเพื่อนำออก"
            : "คลิกเพื่อเลือกดูเส้นทางนี้",
        });
        return;
      }

      const items: TooltipRouteItem[] = detail.routes.slice(0, 5).map((hit) => {
        const r = mapPayload?.routes.find((x) => x.contract_id === hit.contractId);
        const selected = selectedIdsRef.current.includes(hit.contractId);
        return {
          contractId: hit.contractId,
          routeCode: r?.route_code ?? "",
          routeName: r?.route_name ?? hit.routeName,
          selected,
          color: selected
            ? routeColorById.get(hit.contractId) ?? SELECTED_ROUTE_PALETTE[0]
            : undefined,
        };
      });

      setTooltip({
        x: detail.point.x,
        y: detail.point.y,
        title: `พบ ${detail.routes.length} เส้นทางวิ่งซ้อนกัน`,
        subtitle:
          detail.routes.length > 5
            ? `คลิกเพื่อเลือกดู (และอีก ${detail.routes.length - 5} เส้นทาง)`
            : "คลิกตรงจุดนี้เพื่อเลือกเส้นทางที่ต้องการ",
        items,
      });
    };

    window.addEventListener("postal:click-routes", onClickRoutes);
    window.addEventListener("postal:hover-routes", onHoverRoutes);
    return () => {
      window.removeEventListener("postal:click-routes", onClickRoutes);
      window.removeEventListener("postal:hover-routes", onHoverRoutes);
    };
  });

  const toggleViewMode = () => {
    const next = !is3D;
    setIs3D(next);
    mapRef.current?.easeTo({
      pitch: next ? INITIAL_PITCH : 0,
      bearing: next ? INITIAL_BEARING : 0,
      duration: 600,
    });
  };

  const resetCamera = () => {
    mapRef.current?.flyTo({
      center: INITIAL_CENTER,
      zoom: INITIAL_ZOOM,
      pitch: is3D ? INITIAL_PITCH : 0,
      bearing: is3D ? INITIAL_BEARING : 0,
      duration: 900,
    });
  };

  const searchResults = useMemo(() => {
    if (!mapPayload) return { routes: [], offices: [] as PostOffice[] };
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return {
        routes: visibleRoutes,
        offices: [],
      };
    }
    return {
      routes: visibleRoutes.filter(
        (r) =>
          r.route_name.toLowerCase().includes(q) ||
          r.route_code.toLowerCase().includes(q) ||
          r.contract_number.toLowerCase().includes(q) ||
          r.vendor_name.toLowerCase().includes(q) ||
          r.employer_name.toLowerCase().includes(q)
      ),
      offices: mapPayload.post_offices.filter(
        (o) =>
          o.name.toLowerCase().includes(q) ||
          o.office_code.toLowerCase().includes(q)
      ),
    };
  }, [mapPayload, visibleRoutes, searchQuery]);

  return (
    <div style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }}>
      {/* Fullscreen MapLibre + Three.js 3D Canvas */}
      <div ref={mapContainerRef} style={{ width: "100%", height: "100%" }} />

      {/* Top-Left Unified Map Control Card */}
      <div
        ref={topLeftRef}
        style={{
          position: "fixed",
          top: 16,
          left: 16,
          width: "min(390px, calc(100vw - 32px))",
          zIndex: 20,
        }}
      >
        <div
          className="diorama-panel"
          style={{
            overflow: "hidden",
            display: "flex",
            flexDirection: "column",
          }}
        >
          {/* Row 1: Search Input + Route Picker Toggle */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              padding: "6px 8px 6px 10px",
              gap: 6,
            }}
          >
            <Search size={16} color="#E30613" style={{ flexShrink: 0 }} />
            <input
              type="text"
              value={searchQuery}
              onFocus={() => setSearchOpen(true)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchOpen(true);
              }}
              placeholder="ค้นหาเส้นทาง / สัญญา / ที่ทำการ..."
              style={{
                flex: 1,
                minWidth: 0,
                border: "none",
                outline: "none",
                background: "transparent",
                fontFamily: "var(--font-thai)",
                fontSize: 13,
                color: "#1D2B44",
                fontWeight: 500,
              }}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                style={{
                  border: "none",
                  background: "transparent",
                  cursor: "pointer",
                  padding: 2,
                  color: "#71717A",
                  display: "inline-flex",
                  alignItems: "center",
                }}
                title="ล้างคำค้นหา"
              >
                <X size={14} />
              </button>
            )}
            <button
              type="button"
              onClick={() => setSearchOpen((v) => !v)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                padding: "4px 8px",
                borderRadius: 4,
                border: `1.5px solid ${searchOpen ? "#E30613" : "#1D2B44"}`,
                background: searchOpen ? "#E30613" : "#F4EFE6",
                color: searchOpen ? "#FFFFFF" : "#1D2B44",
                fontFamily: "var(--font-thai)",
                fontSize: 11.5,
                fontWeight: 700,
                cursor: "pointer",
                whiteSpace: "nowrap",
                flexShrink: 0,
              }}
            >
              <span>เลือกเส้นทาง ({visibleRoutes.length})</span>
              {searchOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>
          </div>

          {/* Row 2: 1-Click Employer Quick Filter Pills */}
          <div
            style={{
              borderTop: "1px solid #E7E0D3",
              padding: "6px 10px",
              display: "flex",
              alignItems: "center",
              gap: 6,
              flexWrap: "wrap",
              background: "#FAF7F2",
            }}
          >
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                fontSize: 11,
                fontWeight: 700,
                color: "#71717A",
                whiteSpace: "nowrap",
              }}
            >
              <Building2 size={12} color="#1D2B44" />
              <span>ผู้ว่าจ้าง:</span>
            </span>
            <button
              type="button"
              onClick={() => handleEmployerChange("ALL")}
              style={{
                padding: "2px 8px",
                borderRadius: 999,
                fontSize: 11,
                fontWeight: 700,
                cursor: "pointer",
                fontFamily: "var(--font-thai)",
                border: `1.5px solid ${selectedEmployer === "ALL" ? "#1D2B44" : "#D6D3CE"}`,
                background: selectedEmployer === "ALL" ? "#1D2B44" : "#FFFDF9",
                color: selectedEmployer === "ALL" ? "#FFFFFF" : "#52525B",
                whiteSpace: "nowrap",
              }}
            >
              ทั้งหมด ({mapPayload?.routes.length ?? 0})
            </button>
            {employerOptions.map((emp) => {
              const active = selectedEmployer === emp.name;
              return (
                <button
                  key={emp.name}
                  type="button"
                  onClick={() =>
                    handleEmployerChange(active ? "ALL" : emp.name)
                  }
                  style={{
                    padding: "2px 8px",
                    borderRadius: 999,
                    fontSize: 11,
                    fontWeight: 700,
                    cursor: "pointer",
                    fontFamily: "var(--font-thai)",
                    border: `1.5px solid ${active ? "#E30613" : "#D6D3CE"}`,
                    background: active ? "#E30613" : "#FFFDF9",
                    color: active ? "#FFFFFF" : "#1D2B44",
                    whiteSpace: "nowrap",
                  }}
                >
                  {emp.name} ({emp.count})
                </button>
              );
            })}
          </div>

          {/* Row 3: Active Selected Routes Chips (when list closed & >= 1 route selected) */}
          {!searchOpen && selectedContractIds.length > 0 && mapPayload && (
            <div
              style={{
                borderTop: "1px solid #E7E0D3",
                padding: "6px 10px",
                background: "#FFF8F8",
                display: "flex",
                flexDirection: "column",
                gap: 5,
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  fontSize: 11,
                  fontWeight: 700,
                  color: "#1D2B44",
                  gap: 6,
                }}
              >
                <span>กำลังแสดง {selectedContractIds.length} เส้นทาง</span>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <button
                    type="button"
                    onClick={() => setIsolateSelected((v) => !v)}
                    title={
                      isolateSelected
                        ? "แสดงเส้นทางอื่นทั้งหมดกลับมา"
                        : "ซ่อนเส้นทางอื่นที่ไม่ได้เลือก เพื่อให้ดูเส้นทางที่เลือกง่ายขึ้น"
                    }
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                      border: `1.5px solid ${isolateSelected ? "#1D2B44" : "#D6D3CE"}`,
                      background: isolateSelected ? "#1D2B44" : "#FFFDF9",
                      color: isolateSelected ? "#FFFFFF" : "#1D2B44",
                      borderRadius: 4,
                      padding: "2px 6px",
                      cursor: "pointer",
                      fontSize: 10.5,
                      fontWeight: 700,
                      fontFamily: "var(--font-thai)",
                    }}
                  >
                    {isolateSelected ? <Eye size={11} /> : <EyeOff size={11} />}
                    <span>{isolateSelected ? "แสดงเส้นอื่น" : "ซ่อนเส้นอื่น"}</span>
                  </button>
                  {!selectedContract && !loadingContract && selectedRoutesForCard.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const first = visibleRoutes.find(
                          (r) => r.contract_id === selectedRoutesForCard[0].contract_id
                        );
                        focusRouteDetail(
                          selectedRoutesForCard[0].contract_id,
                          first,
                          false
                        );
                      }}
                      style={{
                        border: "none",
                        background: "transparent",
                        cursor: "pointer",
                        fontSize: 11,
                        fontWeight: 700,
                        color: "#1D2B44",
                      }}
                    >
                      ดูรายละเอียด
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={clearSelectedRoutes}
                    style={{
                      border: "none",
                      background: "transparent",
                      cursor: "pointer",
                      fontSize: 11,
                      fontWeight: 700,
                      color: "#E30613",
                    }}
                  >
                    ล้างทั้งหมด
                  </button>
                </div>
              </div>
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: 5,
                  maxHeight: 110,
                  overflowY: "auto",
                }}
              >
                {selectedContractIds.map((cid) => {
                  const route = mapPayload.routes.find((r) => r.contract_id === cid);
                  if (!route) return null;
                  const isInspecting = selectedContract?.id === cid;
                  const routeColor =
                    routeColorById.get(cid) ?? SELECTED_ROUTE_PALETTE[0];
                  return (
                    <div
                      key={cid}
                      onMouseEnter={() => setHoveredContractId(cid)}
                      onMouseLeave={() =>
                        setHoveredContractId((prev) => (prev === cid ? null : prev))
                      }
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        background: isInspecting ? "#FEF2F2" : "#FFFDF9",
                        border: `1.5px solid ${isInspecting ? routeColor : "#1D2B44"}`,
                        boxShadow: isInspecting ? `0 0 0 1px ${routeColor}` : "none",
                        borderRadius: 4,
                        padding: "2px 6px",
                        fontSize: 11,
                        fontWeight: 600,
                        color: "#1D2B44",
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => focusRouteDetail(cid, route)}
                        style={{
                          border: "none",
                          background: "transparent",
                          padding: 0,
                          cursor: "pointer",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 5,
                          color: "inherit",
                          fontWeight: "inherit",
                          fontSize: "inherit",
                        }}
                        title="คลิกเพื่อดูรายละเอียดเส้นทางนี้"
                      >
                        <span
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: "50%",
                            background: routeColor,
                            border: "1px solid #1D2B44",
                            display: "inline-block",
                            flexShrink: 0,
                          }}
                        />
                        <span>{route.route_name}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleRouteSelection(cid, route)}
                        style={{
                          border: "none",
                          background: "transparent",
                          padding: 1,
                          cursor: "pointer",
                          color: "#71717A",
                          display: "inline-flex",
                          alignItems: "center",
                        }}
                        title="นำเส้นทางนี้ออก"
                      >
                        <X size={11} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Row 4: Uniform Checkbox Label Toggles */}
          <div
            style={{
              borderTop: "1px solid #E7E0D3",
              padding: "5px 10px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              background: "#FFFDF9",
            }}
          >
            <span style={{ fontSize: 11, fontWeight: 700, color: "#71717A" }}>
              ป้ายบนไอคอน:
            </span>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <button
                type="button"
                onClick={() => setShowOfficeNames((v) => !v)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  padding: "3px 8px",
                  borderRadius: 4,
                  fontSize: 11.5,
                  fontWeight: 600,
                  cursor: "pointer",
                  fontFamily: "var(--font-thai)",
                  border: `1.5px solid ${showOfficeNames ? "#1D2B44" : "#D6D3CE"}`,
                  background: showOfficeNames ? "#F1F5F9" : "#FFFDF9",
                  color: showOfficeNames ? "#1D2B44" : "#71717A",
                }}
              >
                <span
                  style={{
                    width: 13,
                    height: 13,
                    borderRadius: 2.5,
                    border: `1.5px solid ${showOfficeNames ? "#1D2B44" : "#A1A1AA"}`,
                    background: showOfficeNames ? "#1D2B44" : "#FFFFFF",
                    color: "#FFFFFF",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {showOfficeNames && <Check size={9} strokeWidth={3} />}
                </span>
                <span>ชื่อที่ทำการ</span>
              </button>
              <button
                type="button"
                onClick={() => setShowStopTimes((v) => !v)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  padding: "3px 8px",
                  borderRadius: 4,
                  fontSize: 11.5,
                  fontWeight: 600,
                  cursor: "pointer",
                  fontFamily: "var(--font-thai)",
                  border: `1.5px solid ${showStopTimes ? "#E30613" : "#D6D3CE"}`,
                  background: showStopTimes ? "#FEF2F2" : "#FFFDF9",
                  color: showStopTimes ? "#C8102E" : "#71717A",
                }}
              >
                <span
                  style={{
                    width: 13,
                    height: 13,
                    borderRadius: 2.5,
                    border: `1.5px solid ${showStopTimes ? "#E30613" : "#A1A1AA"}`,
                    background: showStopTimes ? "#E30613" : "#FFFFFF",
                    color: "#FFFFFF",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {showStopTimes && <Check size={9} strokeWidth={3} />}
                </span>
                <span>เวลาเข้า-ออก</span>
              </button>
            </div>
          </div>
        </div>

        {searchOpen && (
          <div
            className="diorama-panel"
            style={{
              marginTop: 6,
              maxHeight: 340,
              overflowY: "auto",
              padding: 6,
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 6,
                padding: "2px 6px 6px",
                fontSize: 11,
                fontWeight: 700,
                color: "#71717A",
              }}
            >
              <span>
                เส้นทางใช้งาน ({searchResults.routes.length}) · เลือก{" "}
                {selectedContractIds.length}
              </span>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                {visibleRoutes.length > 0 &&
                  selectedContractIds.length < visibleRoutes.length && (
                    <button
                      type="button"
                      onClick={selectAllRoutes}
                      style={{
                        border: "none",
                        background: "transparent",
                        cursor: "pointer",
                        fontSize: 11,
                        color: "#E30613",
                        fontWeight: 700,
                      }}
                    >
                      เลือกทั้งหมด
                    </button>
                  )}
                {selectedContractIds.length > 0 && (
                  <button
                    type="button"
                    onClick={clearSelectedRoutes}
                    style={{
                      border: "none",
                      background: "transparent",
                      cursor: "pointer",
                      fontSize: 11,
                      color: "#71717A",
                      fontWeight: 700,
                    }}
                  >
                    ล้าง
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSearchOpen(false)}
                  style={{
                    border: "none",
                    background: "transparent",
                    cursor: "pointer",
                    fontSize: 11,
                    color: "#1D2B44",
                    fontWeight: 700,
                  }}
                >
                  ปิด
                </button>
              </div>
            </div>
            {searchResults.routes.map((r) => {
              const checked = selectedContractIds.includes(r.contract_id);
              const routeColor = checked
                ? routeColorById.get(r.contract_id) ?? SELECTED_ROUTE_PALETTE[0]
                : "#1D2B44";
              const isHovered = hoveredContractId === r.contract_id;
              return (
                <div
                  key={r.contract_id}
                  onMouseEnter={() => setHoveredContractId(r.contract_id)}
                  onMouseLeave={() =>
                    setHoveredContractId((prev) =>
                      prev === r.contract_id ? null : prev
                    )
                  }
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 4,
                    borderBottom: "1px solid #E7E0D3",
                    background: checked
                      ? "#FEF2F2"
                      : isHovered
                      ? "#FAF7F2"
                      : "transparent",
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      toggleRouteSelection(r.contract_id, r, {
                        flyIfAdding: true,
                      });
                    }}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      textAlign: "left",
                      border: "none",
                      background: "transparent",
                      padding: "7px 8px",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "flex-start",
                      gap: 8,
                    }}
                  >
                    <span
                      style={{
                        marginTop: 2,
                        width: 16,
                        height: 16,
                        borderRadius: 3,
                        border: `1.5px solid ${checked ? routeColor : "#1D2B44"}`,
                        background: checked ? routeColor : "#FFFDF9",
                        color: "#FFFFFF",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                      }}
                    >
                      {checked && <Check size={12} strokeWidth={3} />}
                    </span>
                    <div
                      style={{
                        flex: 1,
                        minWidth: 0,
                        display: "flex",
                        flexDirection: "column",
                        gap: 2,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          gap: 8,
                        }}
                      >
                        <span style={{ fontSize: 13, fontWeight: 700, color: "#1D2B44" }}>
                          {r.route_name}
                        </span>
                        <span
                          className="mono-num"
                          style={{
                            fontSize: 11,
                            fontWeight: 700,
                            color: checked ? routeColor : "#E30613",
                          }}
                        >
                          {r.route_code}
                        </span>
                      </div>
                      <div className="mono-num" style={{ fontSize: 11.5, color: "#52525B" }}>
                        สัญญา {r.contract_number} · {r.employer_name} · {r.vehicle_count} คัน
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchOpen(false);
                      focusOnlyRoute(r.contract_id, r);
                    }}
                    title="ดูเฉพาะเส้นทางนี้"
                    style={{
                      marginRight: 6,
                      padding: "4px 6px",
                      borderRadius: 4,
                      border: "1px solid #D6D3CE",
                      background: "#FFFDF9",
                      color: "#1D2B44",
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 3,
                      fontSize: 10.5,
                      fontWeight: 700,
                      fontFamily: "var(--font-thai)",
                      whiteSpace: "nowrap",
                      flexShrink: 0,
                    }}
                  >
                    <Crosshair size={11} />
                    <span>ดูเดี่ยว</span>
                  </button>
                </div>
              );
            })}

            {searchResults.offices.length > 0 && (
              <>
                <div
                  style={{
                    padding: "8px 6px 4px",
                    fontSize: 11,
                    fontWeight: 700,
                    color: "#71717A",
                  }}
                >
                  ที่ทำการไปรษณีย์ ({searchResults.offices.length})
                </div>
                {searchResults.offices.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => {
                      setSearchOpen(false);
                      mapRef.current?.flyTo({
                        center: [o.longitude, o.latitude],
                        zoom: 10.5,
                        pitch: is3D ? 55 : 0,
                        duration: 950,
                      });
                    }}
                    style={{
                      width: "100%",
                      textAlign: "left",
                      border: "none",
                      borderBottom: "1px solid #E7E0D3",
                      background: "transparent",
                      padding: "6px 8px",
                      cursor: "pointer",
                      fontSize: 12.5,
                      color: "#1D2B44",
                    }}
                  >
                    <strong className="mono-num">{o.office_code}</strong> — {o.name}
                  </button>
                ))}
              </>
            )}
          </div>
        )}
      </div>

      {/* Top-Right Controls */}
      <div
        style={{
          position: "fixed",
          top: 16,
          right: 16,
          zIndex: 20,
          display: "flex",
          alignItems: "center",
          gap: 8,
          flexWrap: "wrap",
          justifyContent: "flex-end",
        }}
      >
        <button
          type="button"
          onClick={() => setShowTrucks((v) => !v)}
          className="diorama-btn"
          title={showTrucks ? "ปิดการแสดงรถยนต์บนแผนที่" : "เปิดการแสดงรถยนต์บนแผนที่"}
          style={
            showTrucks
              ? undefined
              : {
                  background: "#1D2B44",
                  color: "#FFFFFF",
                }
          }
        >
          <Truck size={15} />
          <span>{showTrucks ? "ซ่อนรถยนต์" : "แสดงรถยนต์"}</span>
        </button>

        <button
          type="button"
          onClick={() => mapRef.current?.zoomIn({ duration: 350 })}
          className="diorama-btn"
          style={{ padding: "8px 10px" }}
          title="ซูมเข้า (ขยายแผนที่)"
        >
          <ZoomIn size={15} />
        </button>

        <button
          type="button"
          onClick={() => mapRef.current?.zoomOut({ duration: 350 })}
          className="diorama-btn"
          style={{ padding: "8px 10px" }}
          title="ซูมออก (ย่อแผนที่)"
        >
          <ZoomOut size={15} />
        </button>

        <button type="button" onClick={toggleViewMode} className="diorama-btn">
          <Layers size={15} />
          <span>{is3D ? "มุมมอง 3D" : "มุมมอง 2D"}</span>
        </button>

        <button type="button" onClick={resetCamera} className="diorama-btn">
          <RotateCcw size={15} />
          <span>รีเซ็ตกล้อง</span>
        </button>

        <Link to="/backoffice" className="diorama-btn diorama-btn-red">
          <Lock size={15} />
          <span>เข้าสู่ระบบ Backoffice</span>
        </Link>
      </div>

      {/* Bottom-Left Compact Legend */}
      <div
        className="diorama-panel"
        style={{
          position: "fixed",
          left: 16,
          bottom: 16,
          zIndex: 20,
          padding: "10px 14px",
          fontSize: 12,
          color: "#1D2B44",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            fontFamily: "var(--font-display)",
            fontWeight: 700,
            fontSize: 13,
            marginBottom: 6,
          }}
        >
          <Compass size={15} color="#E30613" />
          <span>โครงข่ายขนส่งไปรษณีย์ 8 จังหวัด</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>
              <span
                style={{
                  width: 8,
                  height: 4,
                  background: "#A1A1AA",
                  border: "1px solid #64748B",
                  display: "inline-block",
                }}
              />
              <span
                style={{
                  width: 8,
                  height: 4,
                  background: "#E30613",
                  border: "1px solid #1D2B44",
                  display: "inline-block",
                }}
              />
              <span
                style={{
                  width: 8,
                  height: 4,
                  background: "#1D4ED8",
                  border: "1px solid #1D2B44",
                  display: "inline-block",
                }}
              />
            </span>
            <span>เส้นทางเดินรถ (เทา = ปกติ · สี = ที่เลือก)</span>
          </div>
          <div style={{ fontSize: 11, color: "#52525B", paddingLeft: 2 }}>
            ช่วงทางร่วมแสดงลายสลับสี · คลิกจุดซ้อนเพื่อเลือก
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span
              style={{
                width: 12,
                height: 12,
                background: "#E30613",
                border: "2px solid #1D2B44",
                boxShadow: "inset 0 3px 0 #F5B700",
                borderRadius: 2,
                display: "inline-block",
              }}
            />
            <span>ที่ทำการไปรษณีย์ (โมเดล 3D)</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span
              style={{
                width: 14,
                height: 9,
                background: "#FFFDF9",
                border: "1.5px solid #1D2B44",
                boxShadow: "inset -5px 0 0 #E30613",
                borderRadius: 2,
                display: "inline-block",
              }}
            />
            <span>รถขนส่งไปรษณีย์ 3D กำลังเดินรถ</span>
          </div>
        </div>
      </div>

      {/* Hover Tooltip */}
      {tooltip && !overlapMenu && (
        <div
          className="diorama-panel"
          style={{
            position: "fixed",
            left: Math.min(tooltip.x + 14, window.innerWidth - 290),
            top: Math.max(12, Math.min(tooltip.y - 14, window.innerHeight - 180)),
            maxWidth: 280,
            zIndex: 40,
            padding: "6px 10px",
            pointerEvents: "none",
          }}
        >
          <div style={{ fontSize: 12.5, fontWeight: 700, color: "#1D2B44" }}>
            {tooltip.title}
          </div>
          <div className="mono-num" style={{ fontSize: 11, color: "#E30613", marginTop: 2 }}>
            {tooltip.subtitle}
          </div>
          {tooltip.items && tooltip.items.length > 0 && (
            <div
              style={{
                marginTop: 5,
                paddingTop: 5,
                borderTop: "1px solid #E7E0D3",
                display: "flex",
                flexDirection: "column",
                gap: 3,
              }}
            >
              {tooltip.items.map((it) => (
                <div
                  key={it.contractId}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    fontSize: 11.5,
                    color: "#1D2B44",
                  }}
                >
                  <span
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: "50%",
                      background: it.selected
                        ? it.color ?? "#E30613"
                        : "#A1A1AA",
                      border: "1px solid #1D2B44",
                      flexShrink: 0,
                    }}
                  />
                  {it.routeCode && (
                    <span
                      className="mono-num"
                      style={{ fontSize: 10.5, fontWeight: 700, color: "#E30613" }}
                    >
                      {it.routeCode}
                    </span>
                  )}
                  <span
                    style={{
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      fontWeight: it.selected ? 700 : 500,
                    }}
                  >
                    {it.routeName}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Overlapping Routes Disambiguation Popover */}
      {overlapMenu && (
        <div
          ref={overlapMenuRef}
          className="diorama-panel"
          style={{
            position: "fixed",
            left: Math.max(
              16,
              Math.min(overlapMenu.x + 12, window.innerWidth - 360)
            ),
            top: Math.max(
              16,
              Math.min(overlapMenu.y - 16, window.innerHeight - 320)
            ),
            width: "min(340px, calc(100vw - 32px))",
            maxHeight: 300,
            zIndex: 45,
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          <div className="airmail-stripe" />
          <div
            style={{
              padding: "7px 10px",
              borderBottom: "1.5px solid #1D2B44",
              background: "#FAF7F2",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <div>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: "#1D2B44" }}>
                เส้นทางบริเวณนี้ ({overlapMenu.routes.length} เส้นทาง)
              </div>
              <div style={{ fontSize: 10.5, color: "#52525B" }}>
                ชี้เพื่อไฮไลต์บนแผนที่ · คลิกเพื่อเลือก/นำออก
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOverlapMenu(null)}
              style={{
                border: "1px solid #D6D3CE",
                background: "#FFFDF9",
                borderRadius: 4,
                width: 24,
                height: 24,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                color: "#1D2B44",
              }}
              title="ปิดหน้าต่าง"
            >
              <X size={13} />
            </button>
          </div>
          <div style={{ overflowY: "auto", padding: "4px 6px" }}>
            {overlapMenu.routes.map((r) => {
              const checked = selectedContractIds.includes(r.contract_id);
              const routeColor = checked
                ? routeColorById.get(r.contract_id) ?? SELECTED_ROUTE_PALETTE[0]
                : "#1D2B44";
              const isHovered = hoveredContractId === r.contract_id;
              return (
                <div
                  key={r.contract_id}
                  onMouseEnter={() => setHoveredContractId(r.contract_id)}
                  onMouseLeave={() =>
                    setHoveredContractId((prev) =>
                      prev === r.contract_id ? null : prev
                    )
                  }
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 4,
                    borderBottom: "1px solid #E7E0D3",
                    background: checked
                      ? "#FEF2F2"
                      : isHovered
                      ? "#FAF7F2"
                      : "transparent",
                    borderRadius: 3,
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      toggleRouteSelection(r.contract_id, r, {
                        flyIfAdding: selectedIdsRef.current.length === 0,
                      });
                    }}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      textAlign: "left",
                      border: "none",
                      background: "transparent",
                      padding: "6px 6px",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "flex-start",
                      gap: 7,
                    }}
                  >
                    <span
                      style={{
                        marginTop: 2,
                        width: 15,
                        height: 15,
                        borderRadius: 3,
                        border: `1.5px solid ${checked ? routeColor : "#1D2B44"}`,
                        background: checked ? routeColor : "#FFFDF9",
                        color: "#FFFFFF",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                      }}
                    >
                      {checked && <Check size={11} strokeWidth={3} />}
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 5,
                          flexWrap: "wrap",
                        }}
                      >
                        <span
                          className="mono-num"
                          style={{
                            fontSize: 10.5,
                            fontWeight: 700,
                            color: checked ? routeColor : "#E30613",
                          }}
                        >
                          [{r.route_code}]
                        </span>
                        <span
                          style={{
                            fontSize: 12,
                            fontWeight: 700,
                            color: "#1D2B44",
                          }}
                        >
                          {r.route_name}
                        </span>
                      </div>
                      <div
                        className="mono-num"
                        style={{ fontSize: 10.5, color: "#52525B", marginTop: 1 }}
                      >
                        สัญญา {r.contract_number} · {r.employer_name}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => focusOnlyRoute(r.contract_id, r)}
                    title="เลือกดูเฉพาะเส้นทางนี้"
                    style={{
                      marginRight: 4,
                      padding: "3px 6px",
                      borderRadius: 4,
                      border: "1px solid #1D2B44",
                      background: "#FFFDF9",
                      color: "#1D2B44",
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 3,
                      fontSize: 10.5,
                      fontWeight: 700,
                      fontFamily: "var(--font-thai)",
                      whiteSpace: "nowrap",
                      flexShrink: 0,
                    }}
                  >
                    <Crosshair size={11} />
                    <span>ดูเดี่ยว</span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Slide-over Postal Card Inspector */}
      <ContractInspectorCard
        contract={selectedContract}
        loading={loadingContract}
        activeContractId={inspectingContractId}
        selectedRoutes={selectedRoutesForCard}
        onSelectRoute={(cid) => {
          const item = visibleRoutes.find((r) => r.contract_id === cid);
          focusRouteDetail(cid, item, false);
        }}
        onClose={() => {
          detailReqSeqRef.current++;
          setInspectingContractId(null);
          setSelectedContract(null);
          setLoadingContract(false);
        }}
        onFlyToStop={(lat, lng) => {
          mapRef.current?.flyTo({
            center: [lng, lat],
            zoom: 10.5,
            pitch: is3D ? 55 : 0,
            duration: 950,
          });
        }}
      />
    </div>
  );
}

