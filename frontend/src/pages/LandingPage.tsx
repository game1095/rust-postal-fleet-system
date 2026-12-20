import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import maplibregl, { type GeoJSONSource, type Map as MapLibreMap } from "maplibre-gl";
import {
  AlertTriangle,
  BarChart3,
  Building2,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Code2,
  Compass,
  Crosshair,
  Eye,
  EyeOff,
  Filter,
  GitCompareArrows,
  Layers,
  Lock,
  MapPin,
  Monitor,
  Navigation,
  Pause,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  SlidersHorizontal,
  Table2,
  Truck,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { api } from "../api";
import {
  ContractInspectorCard,
  type HoveredStopTarget,
} from "../components/ContractInspectorCard";
import { LandingCostAnalyticsModal } from "../components/LandingCostAnalyticsModal";
import { LandingRouteSummaryModal } from "../components/LandingRouteSummaryModal";
import { FollowCamBanner, LiveFleetHud } from "../components/LiveFleetHud";
import { RouteComparisonModal } from "../components/RouteComparisonModal";
import { StationBoardModal } from "../components/StationBoardModal";
import { TechStackCreditsModal } from "../components/TechStackCreditsModal";
import { WallboardOverlay } from "../components/WallboardOverlay";
import {
  addProvinceLabelMarkers,
  createDioramaMapStyle,
  EXTERNAL_HUB_TARGETS,
  PROVINCE_CENTROIDS,
} from "../map/dioramaStyle";
import {
  computeClientStopsSignature,
  fetchRoadGeometryForStops,
} from "../map/osrmClient";
import {
  isSortingCenterOffice,
  PostalDioramaLayer,
} from "../map/PostalDioramaLayer";
import {
  buildSharedOverlapFeatures,
  getSelectedRouteColor,
  SELECTED_ROUTE_PALETTE,
} from "../map/routeOverlap";
import type {
  ActiveRouteMapItem,
  ActiveRoutesMapPayload,
  ContractDetail,
  FleetAnalyticsResponse,
  PostOffice,
  RouteAnalyticsItem,
} from "../types";
import {
  buildEmployerFilterOptions,
  formatTimeShort,
  groupStopsBySchedule,
} from "../utils/contractCalc";
import {
  buildLensLegend,
  computeLiveFleetSnapshot,
  computeOfficeCoverageStats,
  computeRouteLensStyle,
  MAP_LENS_OPTIONS,
  type LiveTripSnapshot,
  type MapLensMode,
} from "../utils/mapIntelligence";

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

interface ScreenBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface CollisionCandidate {
  lng: number;
  lat: number;
  estW: number;
  estH: number;
  priority: number;
  mandatory?: boolean;
  element: HTMLElement;
}

const ANCHOR_SLOTS: {
  anchor: "top" | "bottom" | "left" | "right";
  offset: [number, number];
  box: (px: number, py: number, w: number, h: number) => ScreenBox;
}[] = [
  {
    anchor: "top",
    offset: [0, 13],
    box: (px, py, w, h) => ({
      x1: px - w / 2,
      y1: py + 13,
      x2: px + w / 2,
      y2: py + 13 + h,
    }),
  },
  {
    anchor: "bottom",
    offset: [0, -13],
    box: (px, py, w, h) => ({
      x1: px - w / 2,
      y1: py - 13 - h,
      x2: px + w / 2,
      y2: py - 13,
    }),
  },
  {
    anchor: "left",
    offset: [14, 0],
    box: (px, py, w, h) => ({
      x1: px + 14,
      y1: py - h / 2,
      x2: px + 14 + w,
      y2: py + h / 2,
    }),
  },
  {
    anchor: "right",
    offset: [-14, 0],
    box: (px, py, w, h) => ({
      x1: px - 14 - w,
      y1: py - h / 2,
      x2: px - 14,
      y2: py + h / 2,
    }),
  },
];

function boxesOverlap(a: ScreenBox, b: ScreenBox, pad = 5): boolean {
  return !(
    a.x2 + pad < b.x1 ||
    a.x1 - pad > b.x2 ||
    a.y2 + pad < b.y1 ||
    a.y1 - pad > b.y2
  );
}

function overlapArea(a: ScreenBox, b: ScreenBox): number {
  const ox = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1));
  const oy = Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));
  return ox * oy;
}

function placeMarkersWithCollisionAvoidance(
  map: MapLibreMap,
  candidates: CollisionCandidate[]
): maplibregl.Marker[] {
  const sorted = [...candidates].sort((a, b) => b.priority - a.priority);
  const placed: ScreenBox[] = [];
  const markers: maplibregl.Marker[] = [];

  for (const item of sorted) {
    const pt = map.project([item.lng, item.lat]);
    let chosenSlot: (typeof ANCHOR_SLOTS)[number] | null = null;
    let chosenBox: ScreenBox | null = null;

    for (const slot of ANCHOR_SLOTS) {
      const box = slot.box(pt.x, pt.y, item.estW, item.estH);
      if (!placed.some((p) => boxesOverlap(box, p, 5))) {
        chosenSlot = slot;
        chosenBox = box;
        break;
      }
    }

    if (!chosenSlot && item.mandatory) {
      let bestCost = Infinity;
      for (const slot of ANCHOR_SLOTS) {
        const box = slot.box(pt.x, pt.y, item.estW, item.estH);
        const cost = placed.reduce((acc, p) => acc + overlapArea(box, p), 0);
        if (cost < bestCost) {
          bestCost = cost;
          chosenSlot = slot;
          chosenBox = box;
        }
      }
    }

    if (!chosenSlot || !chosenBox) continue;
    placed.push(chosenBox);
    const m = new maplibregl.Marker({
      element: item.element,
      anchor: chosenSlot.anchor,
      offset: chosenSlot.offset,
    })
      .setLngLat([item.lng, item.lat])
      .addTo(map);
    markers.push(m);
  }

  return markers;
}

function getPolylinePointAtFraction(
  coords: [number, number][],
  fraction: number
): [number, number] | null {
  if (coords.length === 0) return null;
  if (coords.length === 1) return coords[0];
  let total = 0;
  const segLens: number[] = [];
  for (let i = 1; i < coords.length; i++) {
    const d = Math.hypot(
      coords[i][0] - coords[i - 1][0],
      coords[i][1] - coords[i - 1][1]
    );
    segLens.push(d);
    total += d;
  }
  if (total <= 0) return coords[Math.floor(coords.length / 2)];
  const target = total * Math.max(0.05, Math.min(0.95, fraction));
  let acc = 0;
  for (let i = 0; i < segLens.length; i++) {
    const next = acc + segLens[i];
    if (next >= target || i === segLens.length - 1) {
      const t = segLens[i] > 0 ? (target - acc) / segLens[i] : 0;
      return [
        coords[i][0] + (coords[i + 1][0] - coords[i][0]) * t,
        coords[i][1] + (coords[i + 1][1] - coords[i][1]) * t,
      ];
    }
    acc = next;
  }
  return coords[Math.floor(coords.length / 2)];
}

export function LandingPage() {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const topLeftRef = useRef<HTMLDivElement | null>(null);
  const layersMenuRef = useRef<HTMLDivElement | null>(null);
  const externalHubsRef = useRef<HTMLDivElement | null>(null);
  const overlapMenuRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const threeLayerRef = useRef<PostalDioramaLayer | null>(null);
  const selectedIdsRef = useRef<string[]>([]);
  const hoveredIdRef = useRef<string | null>(null);
  const overlapMenuOpenRef = useRef(false);
  const detailReqSeqRef = useRef(0);
  const officeLabelMarkersRef = useRef<maplibregl.Marker[]>([]);
  const routeBadgeMarkersRef = useRef<maplibregl.Marker[]>([]);
  const urlRestoredRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);

  const [mapPayload, setMapPayload] = useState<ActiveRoutesMapPayload | null>(null);
  const [loadingMap, setLoadingMap] = useState(true);
  const [mapLoadError, setMapLoadError] = useState<string | null>(null);
  const [loadNonce, setLoadNonce] = useState(0);
  const [osrmProgress, setOsrmProgress] = useState<{ done: number; total: number } | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [liveClockTick, setLiveClockTick] = useState(0);
  const [mapReady, setMapReady] = useState(false);
  const [selectedContract, setSelectedContract] = useState<ContractDetail | null>(null);
  const [inspectingContractId, setInspectingContractId] = useState<string | null>(null);
  const [activeScheduleNo, setActiveScheduleNo] = useState<number | null>(null);
  const [inspectorCollapsed, setInspectorCollapsed] = useState(false);
  const [hoveredStop, setHoveredStop] = useState<HoveredStopTarget | null>(null);
  const [selectedContractIds, setSelectedContractIds] = useState<string[]>([]);
  const [selectedEmployer, setSelectedEmployer] = useState<string>("ALL");
  const [isolateSelected, setIsolateSelected] = useState(false);
  const [showOfficeNames, setShowOfficeNames] = useState(true);
  const [showStopTimes, setShowStopTimes] = useState(true);
  const [showTrucks, setShowTrucks] = useState(true);
  const [showAllBranches, setShowAllBranches] = useState(false);
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const [layersMenuOpen, setLayersMenuOpen] = useState(false);
  const [summaryTableOpen, setSummaryTableOpen] = useState(false);
  const [costAnalyticsOpen, setCostAnalyticsOpen] = useState(false);
  const [compareModalOpen, setCompareModalOpen] = useState(false);
  const [creditsOpen, setCreditsOpen] = useState(false);
  const [stationBoardOffice, setStationBoardOffice] = useState<PostOffice | null>(null);
  const [publicAnalytics, setPublicAnalytics] = useState<FleetAnalyticsResponse | null>(null);
  const [publicDieselPrice, setPublicDieselPrice] = useState<number>(32.2);
  const [mapLens, setMapLens] = useState<MapLensMode>("DEFAULT");
  const [highlightCoverageGap, setHighlightCoverageGap] = useState(false);
  const [liveHudOpen, setLiveHudOpen] = useState(false);
  const [followedTripKey, setFollowedTripKey] = useState<string | null>(null);
  const [followedContractId, setFollowedContractId] = useState<string | null>(null);
  const [wallboardMode, setWallboardMode] = useState(false);
  const [wallboardAutoOrbit, setWallboardAutoOrbit] = useState(false);
  const [scheduleSimOpen, setScheduleSimOpen] = useState(false);
  const [simPlaying, setSimPlaying] = useState(true);
  const [simSpeed, setSimSpeed] = useState<1 | 60 | 300>(60);
  const [simMinutes, setSimMinutes] = useState(() => {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  });
  const [activeSimTrucks, setActiveSimTrucks] = useState(0);
  const [legendOpen, setLegendOpen] = useState(false);
  const [jumpBarOpen, setJumpBarOpen] = useState(true);
  const [externalHubsOpen, setExternalHubsOpen] = useState(false);
  const [activeJumpCode, setActiveJumpCode] = useState<string>("ALL");
  const [hoveredContractId, setHoveredContractId] = useState<string | null>(null);
  const [loadingContract, setLoadingContract] = useState(false);
  const [is3D, setIs3D] = useState(true);
  const [mapZoom, setMapZoom] = useState(INITIAL_ZOOM);
  const [viewTick, setViewTick] = useState(0);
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
    setInspectorCollapsed(false);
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

  const fitMapToRoutes = (items: ActiveRouteMapItem[], rightPadding?: number) => {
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
      const computedRight =
        rightPadding !== undefined
          ? rightPadding
          : !inspectorCollapsed
          ? Math.min(470, Math.round(window.innerWidth * 0.36))
          : 90;
      const computedLeft = searchOpen ? 410 : 90;
      mapRef.current.fitBounds(bounds, {
        padding: {
          top: 90,
          bottom: jumpBarOpen ? 105 : 80,
          left: computedLeft,
          right: computedRight,
        },
        pitch: is3D ? 48 : 0,
        duration: 950,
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

  const selectedRouteItemsForCompare = useMemo(
    () =>
      selectedContractIds
        .map((id) => mapPayload?.routes.find((r) => r.contract_id === id))
        .filter((r): r is ActiveRouteMapItem => Boolean(r)),
    [selectedContractIds, mapPayload]
  );

  const analyticsByContractId = useMemo(() => {
    const m = new Map<string, RouteAnalyticsItem>();
    if (!publicAnalytics) return m;
    for (const item of publicAnalytics.route_metrics) {
      if (item.contract_id) {
        m.set(item.contract_id, item);
      }
    }
    return m;
  }, [publicAnalytics]);

  const regionalAvgCostPerKm = useMemo(() => {
    if (publicAnalytics?.overview.avg_cost_per_km) {
      return publicAnalytics.overview.avg_cost_per_km;
    }
    if (!mapPayload || mapPayload.routes.length === 0) return null;
    let totalFee = 0;
    let totalMonthlyKm = 0;
    for (const r of mapPayload.routes) {
      const mKm =
        r.monthly_distance_km && r.monthly_distance_km > 0
          ? r.monthly_distance_km
          : r.daily_distance_km * 30;
      if (mKm > 0 && r.monthly_fee > 0) {
        totalFee += r.monthly_fee;
        totalMonthlyKm += mKm;
      }
    }
    return totalMonthlyKm > 0 ? totalFee / totalMonthlyKm : null;
  }, [publicAnalytics, mapPayload]);

  const officeCoverageStats = useMemo(
    () =>
      computeOfficeCoverageStats(
        mapPayload?.post_offices ?? [],
        visibleRoutes
      ),
    [mapPayload, visibleRoutes]
  );

  const lensLegendItems = useMemo(
    () =>
      buildLensLegend(
        mapLens,
        displayedRoutes,
        analyticsByContractId,
        regionalAvgCostPerKm
      ),
    [mapLens, displayedRoutes, analyticsByContractId, regionalAvgCostPerKm]
  );

  const effectiveClockMinutes = useMemo(() => {
    if (scheduleSimOpen) return Math.floor(simMinutes);
    void liveClockTick;
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  }, [scheduleSimOpen, simMinutes, liveClockTick]);

  const liveFleetSnapshot = useMemo(
    () =>
      computeLiveFleetSnapshot(
        displayedRoutes,
        effectiveClockMinutes,
        analyticsByContractId
      ),
    [displayedRoutes, effectiveClockMinutes, analyticsByContractId]
  );

  const followedTripObj = useMemo<LiveTripSnapshot | null>(() => {
    if (!followedTripKey && !followedContractId) return null;
    if (followedTripKey) {
      const hit =
        liveFleetSnapshot.running.find((t) => t.tripKey === followedTripKey) ??
        liveFleetSnapshot.upcoming.find((t) => t.tripKey === followedTripKey) ??
        liveFleetSnapshot.recent.find((t) => t.tripKey === followedTripKey);
      if (hit) return hit;
    }
    if (followedContractId) {
      return (
        liveFleetSnapshot.running.find((t) => t.contractId === followedContractId) ??
        null
      );
    }
    return null;
  }, [followedTripKey, followedContractId, liveFleetSnapshot]);

  const wallboardKpis = useMemo(() => {
    let totalMonthlyBudget = 0;
    for (const r of visibleRoutes) {
      totalMonthlyBudget += r.monthly_fee;
    }
    return { totalMonthlyBudget };
  }, [visibleRoutes]);

  const stopFollowCam = () => {
    setFollowedTripKey(null);
    setFollowedContractId(null);
    threeLayerRef.current?.setFollowedTarget(null, null);
  };

  const startFollowTrip = (trip: LiveTripSnapshot) => {
    setShowTrucks(true);
    if (!scheduleSimOpen) {
      const now = new Date();
      setSimMinutes(
        trip.status === "UPCOMING"
          ? trip.startMin % 1440
          : now.getHours() * 60 + now.getMinutes()
      );
      setScheduleSimOpen(true);
      setSimPlaying(true);
    } else if (trip.status === "UPCOMING") {
      setSimMinutes(trip.startMin % 1440);
      setSimPlaying(true);
    }
    // Ensure the followed route is visible even when routes are filtered
    if (
      selectedIdsRef.current.length > 0 &&
      !selectedIdsRef.current.includes(trip.contractId)
    ) {
      const nextIds = [...selectedIdsRef.current, trip.contractId];
      selectedIdsRef.current = nextIds;
      setSelectedContractIds(nextIds);
      threeLayerRef.current?.setHighlight(nextIds, hoveredIdRef.current);
    }
    setFollowedTripKey(trip.tripKey);
    setFollowedContractId(trip.contractId);
    threeLayerRef.current?.setFollowedTarget(trip.tripKey, trip.contractId);
    setIs3D(true);
    mapRef.current?.flyTo({
      center: trip.lngLat,
      zoom: Math.max(mapRef.current.getZoom(), 10.6),
      pitch: 56,
      duration: 800,
    });
    showToast(`กำลังติดตามรถสาย ${trip.routeCode} (${trip.routeName}) — ลากแผนที่เพื่อหยุดติดตาม`);
  };

  const cycleMapLens = () => {
    const order: MapLensMode[] = [
      "DEFAULT",
      "COST_HEATMAP",
      "FLEET_CAPACITY",
    ];
    const next = order[(order.indexOf(mapLens) + 1) % order.length];
    setMapLens(next);
  };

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
    setHoveredStop(null);
    setInspectorCollapsed(false);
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
    if (!layersMenuOpen) return;
    const onPointerDown = (ev: PointerEvent) => {
      if (layersMenuRef.current && !layersMenuRef.current.contains(ev.target as Node)) {
        setLayersMenuOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [layersMenuOpen]);

  useEffect(() => {
    if (!externalHubsOpen) return;
    const onPointerDown = (ev: PointerEvent) => {
      if (externalHubsRef.current && !externalHubsRef.current.contains(ev.target as Node)) {
        setExternalHubsOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [externalHubsOpen]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 2600);
  };

  useEffect(() => {
    const id = window.setInterval(() => setLiveClockTick((v) => v + 1), 30_000);
    return () => {
      window.clearInterval(id);
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Preload public fleet analytics & live Diesel B20 price in the background for Map Lens, Wallboard & Comparison
  useEffect(() => {
    let cancelled = false;
    api
      .getPublicFleetAnalytics()
      .then((res) => {
        if (!cancelled) setPublicAnalytics(res);
      })
      .catch(() => {
        // Non-blocking fallback
      });
    api
      .getPublicDieselB20Price(false)
      .then((info) => {
        if (!cancelled && Number.isFinite(info.price_thb)) {
          setPublicDieselPrice(info.price_thb);
        }
      })
      .catch(() => {
        // Keep default fallback
      });
    return () => {
      cancelled = true;
    };
  }, [loadNonce]);

  useEffect(() => {
    let cancelled = false;
    setLoadingMap(true);
    setMapLoadError(null);
    setOsrmProgress(null);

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

        if (!cancelled) {
          setMapPayload(hydrated);
          setLoadingMap(false);
        }
        if (missingRoutes.length === 0) return;

        if (!cancelled) {
          setOsrmProgress({ done: 0, total: missingRoutes.length });
        }

        // Resolve uncached routes via OSRM with small concurrency & persist to Postgres + localStorage
        let cursor = 0;
        let completed = 0;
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
            } finally {
              completed++;
              if (!cancelled) {
                setOsrmProgress({ done: completed, total: missingRoutes.length });
              }
            }
          }
        };

        await Promise.all([worker(), worker()]);
        if (!cancelled) setOsrmProgress(null);
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadingMap(false);
          setMapLoadError(
            err instanceof Error
              ? err.message
              : "ไม่สามารถเชื่อมต่อข้อมูลโครงข่ายเส้นทางได้ กรุณาลองใหม่อีกครั้ง"
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [loadNonce]);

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
      preserveDrawingBuffer: true,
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

      map.addSource("hovered-stop-ring", {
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

      // Route casing (refined slate when unselected, navy on hover)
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
            "#707E8F",
          ],
          "line-width": [
            "case",
            ["boolean", ["feature-state", "hover"], false],
            7,
            4.2,
          ],
        },
      });

      // Main route line (warm neutral slate when unselected, gold highlight on hover)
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
            "#A8B1BC",
          ],
          "line-width": [
            "case",
            ["boolean", ["feature-state", "hover"], false],
            5,
            2.5,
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
          "line-color": "#F8FAFC",
          "line-opacity": 0.48,
          "line-width": 1.0,
          "line-dasharray": [2.2, 2.8],
        },
      });

      // Soft warm paper halo beneath selected routes so they lift cleanly off the map
      map.addLayer({
        id: "selected-route-halo",
        type: "line",
        source: "active-routes",
        filter: ["==", ["get", "contract_id"], "__none__"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#FFFDF8",
          "line-opacity": 0.72,
          "line-blur": 2.2,
          "line-width": 11.5,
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

      // Post office base circles (distinguish Sorting Hubs vs compact branches)
      map.addLayer({
        id: "post-offices-dots",
        type: "circle",
        source: "post-offices-pts",
        paint: {
          "circle-radius": [
            "interpolate",
            ["linear"],
            ["zoom"],
            5,
            ["case", ["boolean", ["get", "is_hub"], false], 4.8, 2.6],
            9,
            ["case", ["boolean", ["get", "is_hub"], false], 7.5, 4.4],
          ],
          "circle-color": [
            "case",
            ["boolean", ["get", "is_hub"], false],
            "#E30613",
            "#F5B700",
          ],
          "circle-stroke-color": [
            "case",
            ["boolean", ["get", "is_hub"], false],
            "#FFFDF9",
            "#1D2B44",
          ],
          "circle-stroke-width": [
            "case",
            ["boolean", ["get", "is_hub"], false],
            2.2,
            1.4,
          ],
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

      // Live ring when hovering a stop row inside ContractInspectorCard timetable
      map.addLayer({
        id: "hovered-stop-ring-outer",
        type: "circle",
        source: "hovered-stop-ring",
        paint: {
          "circle-radius": 18,
          "circle-color": "#F5B700",
          "circle-opacity": 0.28,
          "circle-stroke-color": "#E30613",
          "circle-stroke-width": 2.5,
        },
      });

      map.addLayer({
        id: "hovered-stop-ring-core",
        type: "circle",
        source: "hovered-stop-ring",
        paint: {
          "circle-radius": 7,
          "circle-color": "#E30613",
          "circle-stroke-color": "#FFFDF9",
          "circle-stroke-width": 2.5,
        },
      });

      // Add Three.js 3D diorama custom layer
      map.addLayer(dioramaLayer);
      addProvinceLabelMarkers(map);

      map.on("moveend", () => {
        setMapZoom(map.getZoom());
        setViewTick((v) => v + 1);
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
            subtitle: "ที่ทำการไปรษณีย์ · คลิกเพื่อเปิดบอร์ดเวลาเข้า–ออก",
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
          setTooltip(null);
          setStationBoardOffice(officeHit);
          map.flyTo({
            center: [officeHit.longitude, officeHit.latitude],
            zoom: Math.max(map.getZoom(), 10.2),
            pitch: 48,
            duration: 850,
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
    const routeByCid = new Map<string, ActiveRouteMapItem>();
    for (const r of displayedRoutes) routeByCid.set(r.contract_id, r);

    const routeFeatures = mapPayload.features
      .filter(
        (f) =>
          f.geometry.type === "LineString" &&
          displayedIds.has(String(f.properties?.contract_id ?? ""))
      )
      .map((f) => {
        const cid = String(f.properties?.contract_id ?? "");
        const selColor = routeColorById.get(cid) ?? "#E30613";
        const routeObj = routeByCid.get(cid);
        const lensStyle = routeObj
          ? computeRouteLensStyle(
              routeObj,
              analyticsByContractId.get(cid),
              regionalAvgCostPerKm,
              mapLens
            )
          : null;
        return {
          ...f,
          properties: {
            ...(f.properties ?? {}),
            contract_id: cid,
            selected_color: selColor,
            lens_color: lensStyle?.color ?? "#A8B1BC",
            lens_casing: lensStyle?.casingColor ?? "#707E8F",
            lens_width_boost: lensStyle?.widthBoost ?? 0,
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

    const officeFeatures = mapPayload.features
      .filter((f) => f.geometry.type === "Point")
      .map((f) => {
        const oid = String(f.properties?.id ?? "");
        const visitCount = officeCoverageStats.visitCountByOfficeId.get(oid) ?? 0;
        const routeCount = officeCoverageStats.routeCountByOfficeId.get(oid) ?? 0;
        return {
          ...f,
          properties: {
            ...(f.properties ?? {}),
            is_hub: isSortingCenterOffice({
              name: String(f.properties?.name ?? ""),
            }),
            visit_count: visitCount,
            route_count: routeCount,
            is_unserved: routeCount === 0,
          },
        };
      });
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
    mapLens,
    analyticsByContractId,
    regionalAvgCostPerKm,
    officeCoverageStats,
  ]);

  // Apply Data-Driven Map Lens colors & Coverage Gap / Traffic Intensity office styling
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    if (map.getLayer("active-routes-line")) {
      if (mapLens === "DEFAULT") {
        map.setPaintProperty("active-routes-line", "line-color", [
          "case",
          ["boolean", ["feature-state", "hover"], false],
          "#F5B700",
          "#A8B1BC",
        ]);
        map.setPaintProperty("active-routes-line", "line-width", [
          "case",
          ["boolean", ["feature-state", "hover"], false],
          5,
          2.5,
        ]);
      } else {
        map.setPaintProperty("active-routes-line", "line-color", [
          "case",
          ["boolean", ["feature-state", "hover"], false],
          "#F5B700",
          ["coalesce", ["get", "lens_color"], "#A8B1BC"],
        ]);
        map.setPaintProperty("active-routes-line", "line-width", [
          "case",
          ["boolean", ["feature-state", "hover"], false],
          6,
          ["+", 3.1, ["coalesce", ["get", "lens_width_boost"], 0]],
        ]);
      }
    }

    if (map.getLayer("active-routes-casing")) {
      if (mapLens === "DEFAULT") {
        map.setPaintProperty("active-routes-casing", "line-color", [
          "case",
          ["boolean", ["feature-state", "hover"], false],
          "#1D2B44",
          "#707E8F",
        ]);
        map.setPaintProperty("active-routes-casing", "line-width", [
          "case",
          ["boolean", ["feature-state", "hover"], false],
          7,
          4.2,
        ]);
      } else {
        map.setPaintProperty("active-routes-casing", "line-color", [
          "case",
          ["boolean", ["feature-state", "hover"], false],
          "#1D2B44",
          ["coalesce", ["get", "lens_casing"], "#1D2B44"],
        ]);
        map.setPaintProperty("active-routes-casing", "line-width", [
          "case",
          ["boolean", ["feature-state", "hover"], false],
          8,
          ["+", 5.0, ["coalesce", ["get", "lens_width_boost"], 0]],
        ]);
      }
    }

    if (map.getLayer("post-offices-dots")) {
      if (highlightCoverageGap) {
        map.setPaintProperty("post-offices-dots", "circle-radius", [
          "case",
          ["boolean", ["get", "is_unserved"], false],
          6.5,
          ["boolean", ["get", "is_hub"], false],
          9.5,
          [
            "min",
            11,
            ["+", 4.5, ["*", ["coalesce", ["get", "visit_count"], 1], 0.45]],
          ],
        ]);
        map.setPaintProperty("post-offices-dots", "circle-color", [
          "case",
          ["boolean", ["get", "is_unserved"], false],
          "#FFFDF9",
          ["boolean", ["get", "is_hub"], false],
          "#E30613",
          "#059669",
        ]);
        map.setPaintProperty("post-offices-dots", "circle-stroke-color", [
          "case",
          ["boolean", ["get", "is_unserved"], false],
          "#D97706",
          "#1D2B44",
        ]);
        map.setPaintProperty("post-offices-dots", "circle-stroke-width", [
          "case",
          ["boolean", ["get", "is_unserved"], false],
          2.6,
          1.8,
        ]);
      } else {
        map.setPaintProperty("post-offices-dots", "circle-radius", [
          "interpolate",
          ["linear"],
          ["zoom"],
          5,
          ["case", ["boolean", ["get", "is_hub"], false], 4.8, 2.6],
          9,
          ["case", ["boolean", ["get", "is_hub"], false], 7.5, 4.4],
        ]);
        map.setPaintProperty("post-offices-dots", "circle-color", [
          "case",
          ["boolean", ["get", "is_hub"], false],
          "#E30613",
          "#F5B700",
        ]);
        map.setPaintProperty("post-offices-dots", "circle-stroke-color", [
          "case",
          ["boolean", ["get", "is_hub"], false],
          "#FFFDF9",
          "#1D2B44",
        ]);
        map.setPaintProperty("post-offices-dots", "circle-stroke-width", [
          "case",
          ["boolean", ["get", "is_hub"], false],
          2.2,
          1.4,
        ]);
      }
    }
  }, [mapReady, mapLens, highlightCoverageGap]);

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

  // Sync Real-Time Schedule Simulation mode & scrubber minutes to 3D layer (#2)
  useEffect(() => {
    if (!mapReady) return;
    const active = threeLayerRef.current?.setScheduleSimulation(
      scheduleSimOpen,
      simMinutes
    );
    if (typeof active === "number") {
      setActiveSimTrucks(active);
    }
  }, [mapReady, scheduleSimOpen, simMinutes, mapPayload, visibleRoutes, isolateSelected, selectedContractIds]);

  const anyModalOpen =
    summaryTableOpen ||
    costAnalyticsOpen ||
    compareModalOpen ||
    Boolean(stationBoardOffice) ||
    creditsOpen;
  const fullScreenModalOpen =
    summaryTableOpen || costAnalyticsOpen || compareModalOpen;

  // Pause 60fps 3D WebGL map repaints whenever any modal covers the landing page
  // so modal scrolling stays smooth without GPU/main-thread contention.
  useEffect(() => {
    if (!mapReady) return;
    threeLayerRef.current?.setPaused(anyModalOpen);
  }, [mapReady, anyModalOpen]);

  // 3D Truck Follow-Cam smooth tracking loop (auto-releases if user drags map)
  useEffect(() => {
    if (!mapReady || (!followedTripKey && !followedContractId) || anyModalOpen) {
      return;
    }
    const map = mapRef.current;
    if (!map) return;

    const onUserDrag = () => {
      setFollowedTripKey(null);
      setFollowedContractId(null);
      threeLayerRef.current?.setFollowedTarget(null, null);
    };
    map.on("dragstart", onUserDrag);

    let rafId = 0;
    const step = () => {
      const pos = threeLayerRef.current?.getFollowedPosition();
      if (pos && pos.active) {
        const cur = map.getCenter();
        const nextLng = cur.lng + (pos.lngLat[0] - cur.lng) * 0.14;
        const nextLat = cur.lat + (pos.lngLat[1] - cur.lat) * 0.14;
        map.jumpTo({ center: [nextLng, nextLat] });
      }
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);

    return () => {
      cancelAnimationFrame(rafId);
      map.off("dragstart", onUserDrag);
    };
  }, [mapReady, followedTripKey, followedContractId, anyModalOpen]);

  // Wallboard gentle 3D camera auto-orbit loop
  useEffect(() => {
    if (
      !mapReady ||
      !wallboardMode ||
      !wallboardAutoOrbit ||
      followedTripKey ||
      followedContractId ||
      anyModalOpen
    ) {
      return;
    }
    const map = mapRef.current;
    if (!map) return;
    let rafId = 0;
    let lastTs = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      map.setBearing((map.getBearing() + dt * 3.2) % 360);
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [
    mapReady,
    wallboardMode,
    wallboardAutoOrbit,
    followedTripKey,
    followedContractId,
    anyModalOpen,
  ]);

  // Escape exits Wallboard or Follow-Cam when no modal is open
  useEffect(() => {
    if (anyModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (followedTripKey || followedContractId) {
        stopFollowCam();
      } else if (wallboardMode) {
        setWallboardMode(false);
        setWallboardAutoOrbit(false);
        if (document.fullscreenElement) {
          document.exitFullscreen?.().catch(() => {});
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [anyModalOpen, followedTripKey, followedContractId, wallboardMode]);

  // Smooth clock ticker while Real-Time Schedule Simulation is playing
  useEffect(() => {
    if (!scheduleSimOpen || !simPlaying || anyModalOpen) return;
    let rafId = 0;
    let lastTs = performance.now();
    const tick = (now: number) => {
      const dtSec = Math.min(0.2, (now - lastTs) / 1000);
      lastTs = now;
      // simSpeed: 1 => 1 real min / min (1/60 min/sec), 60 => 1 min/sec, 300 => 5 min/sec
      const deltaMins = (dtSec * simSpeed) / 60;
      setSimMinutes((prev) => (prev + deltaMins) % 1440);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [scheduleSimOpen, simPlaying, simSpeed, anyModalOpen]);

  // Sync live hovered stop ring from ContractInspectorCard timetable
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const src = map.getSource("hovered-stop-ring") as GeoJSONSource | undefined;
    if (!src) return;
    if (!hoveredStop) {
      src.setData({ type: "FeatureCollection", features: [] });
      return;
    }
    src.setData({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          geometry: {
            type: "Point",
            coordinates: [hoveredStop.longitude, hoveredStop.latitude],
          },
          properties: { name: hoveredStop.office_name },
        },
      ],
    });
  }, [mapReady, hoveredStop]);

  // Progressive Zoom LOD & Focus Decluttering for both 3D post offices and 2D base dots
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const focusIds = new Set<string>();
    const activeIds =
      selectedContractIds.length > 0
        ? selectedContractIds
        : hoveredContractId
        ? [hoveredContractId]
        : [];
    for (const cid of activeIds) {
      const r = visibleRoutes.find((x) => x.contract_id === cid);
      if (!r) continue;
      for (const s of r.outbound_stops) focusIds.add(s.post_office_id);
      for (const s of r.inbound_stops) focusIds.add(s.post_office_id);
      if (r.schedules) {
        for (const sc of r.schedules) {
          for (const s of sc.outbound_stops) focusIds.add(s.post_office_id);
          for (const s of sc.inbound_stops) focusIds.add(s.post_office_id);
        }
      }
    }

    threeLayerRef.current?.setOfficeVisibilityOptions(
      focusIds.size > 0 ? focusIds : null,
      showAllBranches
    );

    if (map.getLayer("post-offices-dots")) {
      if (focusIds.size > 0) {
        if (showAllBranches && mapZoom >= 9.0) {
          map.setFilter("post-offices-dots", null);
        } else {
          map.setFilter("post-offices-dots", [
            "any",
            ["==", ["get", "is_hub"], true],
            ["in", ["get", "id"], ["literal", Array.from(focusIds)]],
          ]);
        }
      } else if (!showAllBranches && mapZoom < 8.4) {
        map.setFilter("post-offices-dots", ["==", ["get", "is_hub"], true]);
      } else {
        map.setFilter("post-offices-dots", null);
      }
    }
  }, [
    mapReady,
    visibleRoutes,
    selectedContractIds,
    hoveredContractId,
    showAllBranches,
    mapZoom,
  ]);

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
      "selected-route-halo",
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
      if (selectedContract?.id === r.contract_id) {
        const groups = groupStopsBySchedule(selectedContract.stops);
        const targetGroup =
          groups.find((g) => g.schedule_no === activeScheduleNo) ?? groups[0];
        const outbound = targetGroup?.outbound ?? [];
        const inbound = targetGroup?.inbound ?? [];
        return {
          outbound,
          inbound,
          seq: outbound.length > 0 ? outbound : inbound,
        };
      }
      const primarySched = r.schedules?.[0];
      const outbound = primarySched?.outbound_stops ?? r.outbound_stops;
      const inbound = primarySched?.inbound_stops ?? r.inbound_stops;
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
      routeBadgeMarkersRef.current.forEach((m) => m.remove());
      routeBadgeMarkersRef.current = [];

      // Render crisp inline route-code pill badges along selected routes
      if (selectedContractIds.length > 0) {
        const badgeCandidates: CollisionCandidate[] = [];
        selectedContractIds.forEach((cid, idx) => {
          const r = visibleRoutes.find((item) => item.contract_id === cid);
          if (!r) return;
          const coords: [number, number][] =
            r.road_outbound_coordinates && r.road_outbound_coordinates.length >= 2
              ? r.road_outbound_coordinates
              : r.outbound_stops.length >= 2
              ? r.outbound_stops.map((s) => [s.longitude, s.latitude])
              : r.inbound_stops.map((s) => [s.longitude, s.latitude]);
          // Slight stagger along route arc so overlapping corridors separate naturally
          const frac =
            selectedContractIds.length === 1
              ? 0.5
              : 0.36 + ((idx % 4) * 0.1);
          const mid = getPolylinePointAtFraction(coords, frac);
          if (!mid) return;

          const color = routeColorById.get(cid) ?? SELECTED_ROUTE_PALETTE[0];
          const el = document.createElement("button");
          el.type = "button";
          el.textContent = r.route_code;
          el.title = `[${r.route_code}] ${r.route_name} · คลิกเพื่อดูรายละเอียด`;
          el.style.cursor = "pointer";
          el.style.fontFamily = "var(--font-mono)";
          el.style.fontSize = "11px";
          el.style.fontWeight = "800";
          el.style.color = "#FFFFFF";
          el.style.background = color;
          el.style.border = "2px solid #1D2B44";
          el.style.boxShadow = "2px 2px 0 #1D2B44";
          el.style.padding = "1px 7px";
          el.style.borderRadius = "999px";
          el.style.whiteSpace = "nowrap";
          el.addEventListener("mouseenter", () => setHoveredContractId(cid));
          el.addEventListener("mouseleave", () =>
            setHoveredContractId((prev) => (prev === cid ? null : prev))
          );
          el.addEventListener("click", (ev) => {
            ev.stopPropagation();
            focusRouteDetail(cid, r, false);
          });

          badgeCandidates.push({
            lng: mid[0],
            lat: mid[1],
            estW: Math.max(38, r.route_code.length * 8 + 18),
            estH: 22,
            priority: 100 - idx,
            mandatory: true,
            element: el,
          });
        });
        routeBadgeMarkersRef.current = placeMarkersWithCollisionAvoidance(
          map,
          badgeCandidates
        );
      }

      const makeNameElement = (name: string, lng: number, lat: number) => {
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
        return el;
      };

      // When times are hidden on focused routes, render collision-free post office names (or nothing)
      if (focusedRoutes.length >= 1 && !showStopTimes) {
        if (!showOfficeNames) {
          officeLabelMarkersRef.current = [];
          return;
        }
        const uniqueOffices = new Map<
          string,
          { name: string; lng: number; lat: number; priority: number }
        >();
        for (const r of focusedRoutes) {
          const { seq } = getRouteSeq(r);
          seq.forEach((s, idx) => {
            const pr =
              idx === 0 ? 90 : idx === seq.length - 1 ? 85 : isSortingCenterOffice({ name: s.office_name }) ? 75 : 40;
            const prev = uniqueOffices.get(s.post_office_id);
            if (!prev || pr > prev.priority) {
              uniqueOffices.set(s.post_office_id, {
                name: s.office_name,
                lng: s.longitude,
                lat: s.latitude,
                priority: pr,
              });
            }
          });
        }
        officeLabelMarkersRef.current = placeMarkersWithCollisionAvoidance(
          map,
          Array.from(uniqueOffices.values()).map((o) => ({
            lng: o.lng,
            lat: o.lat,
            estW: Math.max(54, o.name.length * 7.2 + 16),
            estH: 22,
            priority: o.priority,
            mandatory: o.priority >= 85,
            element: makeNameElement(o.name, o.lng, o.lat),
          }))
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

        const singleCandidates: CollisionCandidate[] = seq.map((s, idx) => {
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

          const hasTimeLine = Boolean(showOfficeNames && (outTime || inTime));
          const estNameW = showOfficeNames ? s.office_name.length * 7.2 + 38 : 30;
          const estTimeW = outTime && inTime ? 172 : outTime || inTime ? 96 : 0;

          return {
            lng: s.longitude,
            lat: s.latitude,
            estW: Math.max(estNameW, estTimeW),
            estH: hasTimeLine ? 42 : 26,
            priority: isFirst ? 95 : isLast ? 90 : 50 - idx * 0.1,
            mandatory: isFirst || isLast,
            element: el,
          };
        });

        officeLabelMarkersRef.current = placeMarkersWithCollisionAvoidance(
          map,
          singleCandidates
        );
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

        const multiCandidates: CollisionCandidate[] = Array.from(
          grouped.values()
        ).map((g) => {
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

          let estH = 26;
          let estW = showOfficeNames ? g.office_name.length * 7.2 + 56 : 90;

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
              estH = 42;
              estW = Math.max(estW, item.outTime && item.inTime ? 172 : 102);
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
            estH = 26 + shown.length * 16 + (g.entries.length > 3 ? 14 : 0);
            estW = Math.max(estW, showStopTimes ? 195 : 120);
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

          const isEndpoint = g.entries.some((e) => e.isFirst || e.isLast);
          const isHub = isSortingCenterOffice({ name: g.office_name });
          return {
            lng: g.longitude,
            lat: g.latitude,
            estW,
            estH,
            priority:
              (isHub ? 85 : 0) +
              (isEndpoint ? 50 : 0) +
              g.entries.length * 10,
            mandatory: isHub || g.entries.length >= 2,
            element: el,
          };
        });

        officeLabelMarkersRef.current = placeMarkersWithCollisionAvoidance(
          map,
          multiCandidates
        );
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

      const overviewCandidates: CollisionCandidate[] = mapPayload.post_offices
        .filter((po) => visibleIds.has(po.id))
        .map((po) => {
          const isHub = isSortingCenterOffice(po);
          return {
            lng: po.longitude,
            lat: po.latitude,
            estW: Math.max(54, po.name.length * 7.2 + 16),
            estH: 22,
            priority: isHub ? 95 : 40,
            mandatory: isHub,
            element: makeNameElement(po.name, po.longitude, po.latitude),
          };
        });

      officeLabelMarkersRef.current = placeMarkersWithCollisionAvoidance(
        map,
        overviewCandidates
      );
    };

    renderMarkers();
  }, [
    mapReady,
    mapPayload,
    visibleRoutes,
    selectedEmployer,
    selectedContractIds,
    selectedContract,
    activeScheduleNo,
    hoveredContractId,
    showOfficeNames,
    showStopTimes,
    mapZoom,
    viewTick,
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
        const lensSummary =
          routeObj && mapLens !== "DEFAULT"
            ? computeRouteLensStyle(
                routeObj,
                analyticsByContractId.get(routeObj.contract_id),
                regionalAvgCostPerKm,
                mapLens
              ).metricSummary
            : "";
        setTooltip({
          x: detail.point.x,
          y: detail.point.y,
          title,
          subtitle: lensSummary
            ? `${lensSummary} · ${isSelected ? "เลือกอยู่" : "คลิกเพื่อเลือก"}`
            : isSelected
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

  // Restore shareable URL state (/?routes=101,104&emp=...&sim=08:30) once data & map are ready (#4)
  useEffect(() => {
    if (!mapReady || !mapPayload || urlRestoredRef.current) return;
    urlRestoredRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const empParam = params.get("emp");
    const routesParam = params.get("routes");
    const simParam = params.get("sim");

    if (empParam && empParam !== "ALL") {
      setSelectedEmployer(empParam);
    }

    if (routesParam) {
      const codes = new Set(
        routesParam
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      );
      const matched = mapPayload.routes.filter(
        (r) => codes.has(r.route_code) || codes.has(r.contract_id)
      );
      if (matched.length > 0) {
        const ids = matched.map((r) => r.contract_id);
        selectedIdsRef.current = ids;
        setSelectedContractIds(ids);
        threeLayerRef.current?.setHighlight(ids, null);
        fitMapToRoutes(matched);
        loadContractDetail(matched[0].contract_id);
      }
    }

    if (simParam) {
      const m = simParam.match(/^(\d{1,2}):(\d{2})$/);
      if (m) {
        const h = Math.min(23, Number(m[1]));
        const min = Math.min(59, Number(m[2]));
        setSimMinutes(h * 60 + min);
        setSimPlaying(false);
        setShowTrucks(true);
        setScheduleSimOpen(true);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, mapPayload]);

  // Live Operations Summary metrics for the Status Pill (#5)
  const liveOpsStats = useMemo(() => {
    const routes = mapPayload?.routes ?? [];
    const totalVehicles = routes.reduce((acc, r) => acc + r.vehicle_count, 0);
    const now = new Date();
    const nowMins = now.getHours() * 60 + now.getMinutes();
    const activeNow = threeLayerRef.current?.countActiveScheduledTrips(nowMins) ?? 0;
    const nowLabel = `${String(now.getHours()).padStart(2, "0")}:${String(
      now.getMinutes()
    ).padStart(2, "0")}`;
    return {
      totalRoutes: routes.length,
      totalVehicles,
      activeNow,
      nowMins,
      nowLabel,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapPayload, mapReady, liveClockTick]);

  // Copy shareable link reflecting current routes / employer / simulation time (#4)
  const handleCopyShareLink = async () => {
    const url = new URL(window.location.href);
    url.search = "";
    if (selectedEmployer !== "ALL") {
      url.searchParams.set("emp", selectedEmployer);
    }
    if (selectedContractIds.length > 0 && mapPayload) {
      const codes = selectedContractIds
        .map((cid) => mapPayload.routes.find((r) => r.contract_id === cid)?.route_code)
        .filter((c): c is string => Boolean(c));
      if (codes.length > 0) {
        url.searchParams.set("routes", codes.join(","));
      }
    }
    if (scheduleSimOpen) {
      const hh = String(Math.floor(simMinutes / 60) % 24).padStart(2, "0");
      const mm = String(Math.floor(simMinutes % 60)).padStart(2, "0");
      url.searchParams.set("sim", `${hh}:${mm}`);
    }
    const shareUrl = url.toString();
    window.history.replaceState(null, "", shareUrl);
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast("คัดลอกลิงก์แชร์มุมมองแผนที่แล้ว");
    } catch {
      showToast("อัปเดตลิงก์ในแถบที่อยู่แล้ว สามารถคัดลอก URL ได้เลย");
    }
  };

  // Export clean high-resolution PNG snapshot with cartographic title & route legend (#6)
  const handleExportMapPng = () => {
    const map = mapRef.current;
    if (!map) return;
    map.triggerRepaint();
    requestAnimationFrame(() => {
      try {
        const srcCanvas = map.getCanvas();
        const w = srcCanvas.width;
        const h = srcCanvas.height;
        const out = document.createElement("canvas");
        out.width = w;
        out.height = h;
        const ctx = out.getContext("2d");
        if (!ctx) return;

        ctx.drawImage(srcCanvas, 0, 0);

        const dpr = window.devicePixelRatio || 1;
        const pad = 20 * dpr;
        const boxW = Math.min(w - pad * 2, 430 * dpr);
        const legendRows = selectedRoutesForCard.slice(0, 6);
        const boxH =
          (64 + (legendRows.length > 0 ? 16 + legendRows.length * 20 : 0)) * dpr;

        // Clean retro-print postal title card on exported PNG
        ctx.fillStyle = "#1D2B44";
        ctx.fillRect(pad + 4 * dpr, pad + 4 * dpr, boxW, boxH);
        ctx.fillStyle = "#FFFDF9";
        ctx.fillRect(pad, pad, boxW, boxH);
        ctx.strokeStyle = "#1D2B44";
        ctx.lineWidth = 2 * dpr;
        ctx.strokeRect(pad, pad, boxW, boxH);

        // Red top bar
        ctx.fillStyle = "#E30613";
        ctx.fillRect(pad, pad, boxW, 5 * dpr);

        ctx.fillStyle = "#1D2B44";
        ctx.font = `700 ${15 * dpr}px "IBM Plex Sans Thai", sans-serif`;
        ctx.fillText(
          "โครงข่ายขนส่งไปรษณีย์ 8 จังหวัดภาคเหนือตอนล่าง",
          pad + 14 * dpr,
          pad + 28 * dpr
        );

        const stamp = new Date().toLocaleString("th-TH", {
          year: "numeric",
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        });
        ctx.fillStyle = "#52525B";
        ctx.font = `600 ${11 * dpr}px "JetBrains Mono", "IBM Plex Sans Thai", sans-serif`;
        ctx.fillText(
          `${liveOpsStats.totalRoutes} เส้นทาง · ${liveOpsStats.totalVehicles} คัน · ${stamp}`,
          pad + 14 * dpr,
          pad + 48 * dpr
        );

        if (legendRows.length > 0) {
          ctx.strokeStyle = "#E7E0D3";
          ctx.lineWidth = 1 * dpr;
          ctx.beginPath();
          ctx.moveTo(pad + 12 * dpr, pad + 58 * dpr);
          ctx.lineTo(pad + boxW - 12 * dpr, pad + 58 * dpr);
          ctx.stroke();

          legendRows.forEach((sr, idx) => {
            const ry = pad + (76 + idx * 20) * dpr;
            ctx.fillStyle = sr.color ?? "#E30613";
            ctx.beginPath();
            ctx.arc(pad + 20 * dpr, ry - 4 * dpr, 5 * dpr, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#1D2B44";
            ctx.font = `700 ${11.5 * dpr}px "IBM Plex Sans Thai", sans-serif`;
            ctx.fillText(
              `[${sr.route_code}] ${sr.route_name}`.slice(0, 42),
              pad + 32 * dpr,
              ry
            );
          });
        }

        const dataUrl = out.toDataURL("image/png");
        const a = document.createElement("a");
        a.href = dataUrl;
        a.download = `postal-fleet-map-${new Date().toISOString().slice(0, 10)}.png`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        showToast("บันทึกภาพแผนที่ (.png) เรียบร้อยแล้ว");
      } catch (err) {
        console.error("PNG export failed:", err);
        showToast("ไม่สามารถบันทึกภาพแผนที่ได้ในขณะนี้");
      }
    });
  };

  const resetCamera = () => {
    setActiveJumpCode("ALL");
    mapRef.current?.flyTo({
      center: INITIAL_CENTER,
      zoom: INITIAL_ZOOM,
      pitch: is3D ? INITIAL_PITCH : 0,
      bearing: is3D ? INITIAL_BEARING : 0,
      duration: 900,
    });
  };

  const jumpToArea = (code: string, lng: number, lat: number, zoom: number) => {
    setActiveJumpCode(code);
    setExternalHubsOpen(false);
    mapRef.current?.flyTo({
      center: [lng, lat],
      zoom,
      pitch: is3D ? 44 : 0,
      bearing: is3D ? INITIAL_BEARING : 0,
      duration: 850,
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
      <div
        ref={mapContainerRef}
        style={{
          width: "100%",
          height: "100%",
          visibility: fullScreenModalOpen ? "hidden" : "visible",
        }}
      />

      {/* Subtle Vintage Atlas Perimeter Vignette (non-blocking) */}
      <div
        aria-hidden="true"
        style={{
          position: "fixed",
          inset: 0,
          pointerEvents: "none",
          zIndex: 10,
          boxShadow: "inset 0 0 84px rgba(29, 43, 68, 0.14)",
        }}
      />

      {/* Interactive Cartographic Compass Rose (bottom-right, hidden when expanded Inspector or Wallboard covers) */}
      {!wallboardMode && ((!selectedContract && !loadingContract) || inspectorCollapsed) && (
        <button
          type="button"
          onClick={resetCamera}
          title="เข็มทิศแผนที่ · คลิกเพื่อปรับทิศเหนือและมุมกล้องเริ่มต้น"
          style={{
            position: "fixed",
            right: 20,
            bottom: 20,
            zIndex: 18,
            width: 62,
            height: 62,
            padding: 0,
            borderRadius: "50%",
            background: "rgba(255, 253, 249, 0.92)",
            border: "2px solid #1D2B44",
            boxShadow: "3px 3px 0 #1D2B44",
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <svg
            width="50"
            height="50"
            viewBox="0 0 64 64"
            fill="none"
            aria-hidden="true"
          >
            <circle cx="32" cy="32" r="26" stroke="#1D2B44" strokeWidth="1.2" strokeDasharray="2.5 2.5" opacity="0.45" />
            <circle cx="32" cy="32" r="19" stroke="#C8B9A0" strokeWidth="1" />
            {/* North needle (Thailand Post Crimson) */}
            <polygon points="32,8 37,32 32,28" fill="#E30613" />
            <polygon points="32,8 27,32 32,28" fill="#B50510" />
            {/* South needle (Deep Navy) */}
            <polygon points="32,56 37,32 32,36" fill="#1D2B44" />
            <polygon points="32,56 27,32 32,36" fill="#3B5070" />
            {/* East / West ticks */}
            <polygon points="54,32 35,29 35,35" fill="#8A7B64" />
            <polygon points="10,32 29,29 29,35" fill="#8A7B64" />
            <circle cx="32" cy="32" r="3.2" fill="#FFFDF9" stroke="#1D2B44" strokeWidth="1.6" />
            <text
              x="32"
              y="7"
              textAnchor="middle"
              fill="#E30613"
              fontSize="7.5"
              fontWeight="800"
              fontFamily="JetBrains Mono, monospace"
            >
              N
            </text>
          </svg>
        </button>
      )}

      {/* Top-Center Loading / OSRM Progress / Error Retry / Toast Banners (#3, #4, #6) */}
      {(loadingMap || mapLoadError || osrmProgress || toastMessage) && (
        <div
          style={{
            position: "fixed",
            top: 72,
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 35,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 6,
            pointerEvents: mapLoadError ? "auto" : "none",
          }}
        >
          {loadingMap && (
            <div
              className="diorama-panel"
              style={{
                padding: "7px 14px",
                fontSize: 12.5,
                fontWeight: 700,
                color: "#1D2B44",
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
              }}
            >
              <RefreshCw size={14} color="#E30613" />
              <span>กำลังโหลดข้อมูลโครงข่ายเส้นทางขนส่ง...</span>
            </div>
          )}

          {mapLoadError && (
            <div
              className="diorama-panel"
              style={{
                padding: "8px 14px",
                background: "#FEF2F2",
                borderColor: "#E30613",
                color: "#991B1B",
                fontSize: 12.5,
                fontWeight: 600,
                display: "inline-flex",
                alignItems: "center",
                gap: 10,
              }}
            >
              <AlertTriangle size={15} color="#E30613" />
              <span>{mapLoadError}</span>
              <button
                type="button"
                className="diorama-btn diorama-btn-red"
                style={{ padding: "4px 10px", fontSize: 11.5, boxShadow: "2px 2px 0 #1D2B44" }}
                onClick={() => setLoadNonce((n) => n + 1)}
              >
                <RefreshCw size={12} />
                <span>ลองโหลดใหม่</span>
              </button>
            </div>
          )}

          {!loadingMap && !mapLoadError && osrmProgress && (
            <div
              className="diorama-panel"
              style={{
                padding: "5px 12px",
                fontSize: 11.5,
                fontWeight: 600,
                color: "#1D2B44",
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
              }}
            >
              <span>กำลังจัดแนวถนนจริง OSRM</span>
              <span className="mono-num" style={{ color: "#E30613", fontWeight: 700 }}>
                {osrmProgress.done}/{osrmProgress.total}
              </span>
            </div>
          )}

          {toastMessage && (
            <div
              style={{
                padding: "7px 14px",
                background: "#1D2B44",
                color: "#FFFFFF",
                border: "2px solid #F5B700",
                boxShadow: "3px 3px 0 #1D2B44",
                borderRadius: 4,
                fontSize: 12.5,
                fontWeight: 700,
              }}
            >
              {toastMessage}
            </div>
          )}
        </div>
      )}

      {/* Top-Left Unified Map Control Card */}
      {!wallboardMode && (
      <div
        ref={topLeftRef}
        className="land-top-left"
      >
        <div
          className="diorama-panel"
          style={{
            overflow: "hidden",
            display: "flex",
            flexDirection: "column",
          }}
        >
          {/* Row 1: Search Input + Filter Toggle + Route Picker Toggle */}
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
              onClick={() => setFiltersExpanded((v) => !v)}
              title="กรองตามผู้ว่าจ้าง"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 3,
                padding: "4px 7px",
                borderRadius: 4,
                border: `1.5px solid ${
                  selectedEmployer !== "ALL" || filtersExpanded
                    ? "#1D2B44"
                    : "#D6D3CE"
                }`,
                background:
                  selectedEmployer !== "ALL"
                    ? "#1D2B44"
                    : filtersExpanded
                    ? "#F4EFE6"
                    : "#FFFDF9",
                color: selectedEmployer !== "ALL" ? "#FFFFFF" : "#1D2B44",
                fontFamily: "var(--font-thai)",
                fontSize: 11.5,
                fontWeight: 700,
                cursor: "pointer",
                whiteSpace: "nowrap",
                flexShrink: 0,
              }}
            >
              <Filter size={12} />
              <span>กรอง</span>
            </button>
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
              <span>เส้นทาง ({visibleRoutes.length})</span>
              {searchOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>
          </div>

          {/* Row 2: 1-Click Employer Quick Filter Pills (collapsible to free map canvas) */}
          {(filtersExpanded || selectedEmployer !== "ALL") && (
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
          )}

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
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  {selectedContractIds.length >= 2 && (
                    <button
                      type="button"
                      onClick={() => setCompareModalOpen(true)}
                      title="เปิดตารางเปรียบเทียบเส้นทางที่เลือกเคียงข้างกัน พร้อมวิเคราะห์จุดจอดซ้อนทับ"
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        border: "1.5px solid #E30613",
                        background: "#E30613",
                        color: "#FFFFFF",
                        borderRadius: 4,
                        padding: "2px 7px",
                        cursor: "pointer",
                        fontSize: 10.5,
                        fontWeight: 700,
                        fontFamily: "var(--font-thai)",
                      }}
                    >
                      <GitCompareArrows size={11} />
                      <span>เปรียบเทียบ ({selectedContractIds.length})</span>
                    </button>
                  )}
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

        </div>

        {/* Compact Live Operations Status Pill right under Search Card (#5) */}
        {!searchOpen && !loadingMap && !mapLoadError && mapPayload && (
          <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={() => setLiveHudOpen((v) => !v)}
              title="คลิกเพื่อเปิดแผงสถานะรถกำลังวิ่ง/กำลังจะออกสด และโหมดกล้องติดตามรถ 3D"
              className="diorama-panel"
              style={{
                padding: "5px 10px",
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                cursor: "pointer",
                fontSize: 11.5,
                fontWeight: 600,
                color: liveHudOpen ? "#FFFFFF" : "#1D2B44",
                background: liveHudOpen ? "#1D2B44" : "#FFFDF9",
                fontFamily: "var(--font-thai)",
                boxShadow: "2.5px 2.5px 0 #1D2B44",
              }}
            >
              <span className="land-live-dot" />
              <span
                className="mono-num"
                style={{ fontWeight: 700, color: liveHudOpen ? "#F5B700" : "#065F46" }}
              >
                {liveOpsStats.nowLabel}
              </span>
              <span>
                <strong className="mono-num">{liveOpsStats.totalRoutes}</strong> สาย ·{" "}
                <strong className="mono-num">{liveOpsStats.totalVehicles}</strong> คัน
              </span>
              <span
                className="mono-num"
                style={{
                  color: liveHudOpen ? "#F5B700" : "#E30613",
                  fontWeight: 700,
                  borderLeft: `1px solid ${liveHudOpen ? "rgba(255,255,255,0.25)" : "#D6D3CE"}`,
                  paddingLeft: 7,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                }}
              >
                <Radio size={11} />
                วิ่งอยู่ {liveFleetSnapshot.running.length} เที่ยว
              </span>
            </button>
          </div>
        )}

        {/* Collapsible Live Fleet HUD Panel (Running / Upcoming / Recent + 3D Follow-Cam) */}
        {!searchOpen && !loadingMap && !mapLoadError && mapPayload && (
          <LiveFleetHud
            open={liveHudOpen}
            snapshot={liveFleetSnapshot}
            isSimulatedClock={scheduleSimOpen}
            followedTripKey={followedTripKey}
            onFollowTrip={startFollowTrip}
            onStopFollow={stopFollowCam}
            onJumpToTripDeparture={(trip) => {
              startFollowTrip(trip);
            }}
            onFocusContract={(cid) => {
              const r = mapPayload.routes.find((x) => x.contract_id === cid);
              if (r) focusOnlyRoute(cid, r);
            }}
            onClose={() => setLiveHudOpen(false)}
          />
        )}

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
                {selectedContractIds.length >= 2 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchOpen(false);
                      setCompareModalOpen(true);
                    }}
                    style={{
                      border: "none",
                      background: "transparent",
                      cursor: "pointer",
                      fontSize: 11,
                      color: "#1D2B44",
                      fontWeight: 800,
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 3,
                    }}
                  >
                    <GitCompareArrows size={11} color="#E30613" />
                    เปรียบเทียบ
                  </button>
                )}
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
                  <div
                    key={o.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 4,
                      borderBottom: "1px solid #E7E0D3",
                    }}
                  >
                    <button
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
                        flex: 1,
                        textAlign: "left",
                        border: "none",
                        background: "transparent",
                        padding: "6px 8px",
                        cursor: "pointer",
                        fontSize: 12.5,
                        color: "#1D2B44",
                      }}
                    >
                      <strong className="mono-num">{o.office_code}</strong> — {o.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchOpen(false);
                        setStationBoardOffice(o);
                      }}
                      title="เปิดบอร์ดรถเข้า–ออกของที่ทำการนี้"
                      style={{
                        marginRight: 6,
                        padding: "3px 7px",
                        borderRadius: 4,
                        border: "1px solid #1D2B44",
                        background: "#FFFDF9",
                        color: "#1D2B44",
                        cursor: "pointer",
                        fontSize: 10.5,
                        fontWeight: 700,
                        fontFamily: "var(--font-thai)",
                        whiteSpace: "nowrap",
                      }}
                    >
                      บอร์ดเวลา
                    </button>
                  </div>
                ))}
              </>
            )}
          </div>
        )}
      </div>
      )}

      {/* Top-Right Compact Grouped Controls (#1, #4, #6) */}
      {!wallboardMode && (
      <div className="land-top-right">
        {/* Group 1: Timetable, Station Board & Real-Time Simulation */}
        <div className="diorama-btn-group" role="group" aria-label="ข้อมูลเวลาเดินรถและบอร์ดที่ทำการ">
          <button
            type="button"
            onClick={() => {
              setLayersMenuOpen(false);
              setSearchOpen(false);
              setSummaryTableOpen(true);
            }}
            className={summaryTableOpen ? "is-active" : undefined}
            title="เปิดตารางสรุปเวลาเข้า–ออกเดินรถทุกเส้นทาง (เต็มจอ)"
          >
            <Table2 size={15} color={summaryTableOpen ? "#F5B700" : "#E30613"} />
            <span className="land-btn-label-md">ตารางเวลา</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setLayersMenuOpen(false);
              setSearchOpen(false);
              const offices = mapPayload?.post_offices ?? [];
              const preferred =
                offices.find((o) => o.name.includes("ศป.")) ?? offices[0] ?? null;
              if (preferred) setStationBoardOffice(preferred);
            }}
            className={stationBoardOffice ? "is-active" : undefined}
            disabled={!mapPayload || mapPayload.post_offices.length === 0}
            title="เปิดบอร์ดเวลารถเข้า–ออกรายที่ทำการไปรษณีย์ (24 ชม.)"
          >
            <Building2 size={15} color={stationBoardOffice ? "#F5B700" : "#1D2B44"} />
            <span className="land-btn-label-md">บอร์ดที่ทำการ</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setLayersMenuOpen(false);
              setSearchOpen(false);
              setCostAnalyticsOpen(true);
            }}
            className={costAnalyticsOpen ? "is-active" : undefined}
            title="วิเคราะห์ต้นทุนแต่ละเส้นทาง (กราฟผู้บริหาร & ต้นทุนต่อ กม./ลบ.ม./ดีเซล B20)"
          >
            <BarChart3 size={15} color={costAnalyticsOpen ? "#F5B700" : "#E30613"} />
            <span className="land-btn-label-md">วิเคราะห์ต้นทุน</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setScheduleSimOpen((prev) => {
                const next = !prev;
                if (next) {
                  setShowTrucks(true);
                  setSimPlaying(true);
                }
                return next;
              });
            }}
            className={scheduleSimOpen ? "is-active" : undefined}
            title="จำลองตำแหน่งรถ 3D ตามตารางเวลาจริง (00:00–23:59)"
          >
            <Clock size={15} color={scheduleSimOpen ? "#F5B700" : "#E30613"} />
            <span className="land-btn-label-md">จำลองเวลา</span>
          </button>
        </div>

        {/* Group 2: Display Layers, Trucks Toggle, PNG Export & Share Link */}
        <div ref={layersMenuRef} style={{ position: "relative" }}>
          <div className="diorama-btn-group" role="group" aria-label="เครื่องมือแผนที่และส่งออก">
            <button
              type="button"
              onClick={() => setLayersMenuOpen((v) => !v)}
              className={layersMenuOpen || mapLens !== "DEFAULT" || highlightCoverageGap ? "is-active" : undefined}
              title="ตั้งค่าชั้นข้อมูลและโหมดสีวิเคราะห์บนแผนที่ (Map Lens)"
            >
              <SlidersHorizontal size={15} color={mapLens !== "DEFAULT" || highlightCoverageGap ? "#F5B700" : undefined} />
              <span className="land-btn-label-lg">ชั้นข้อมูล</span>
            </button>

            <button
              type="button"
              onClick={() => setShowTrucks((v) => !v)}
              className={!showTrucks ? "is-active" : undefined}
              title={showTrucks ? "ปิดการแสดงรถยนต์บนแผนที่" : "เปิดการแสดงรถยนต์บนแผนที่"}
            >
              <Truck size={15} />
              <span className="land-btn-label-lg">{showTrucks ? "ซ่อนรถ" : "แสดงรถ"}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setLayersMenuOpen(false);
                setSearchOpen(false);
                setLiveHudOpen(false);
                setWallboardMode(true);
                setShowTrucks(true);
              }}
              title="เปิดโหมดจอแสดงผลห้องควบคุม (Kiosk / Wallboard TV Mode)"
            >
              <Monitor size={15} color="#1D2B44" />
              <span className="land-btn-label-lg">จอใหญ่</span>
            </button>

            <button
              type="button"
              onClick={handleExportMapPng}
              title="บันทึกภาพแผนที่ปัจจุบันเป็นไฟล์ .png"
            >
              <Camera size={15} />
              <span className="land-btn-label-lg">PNG</span>
            </button>

            <button
              type="button"
              onClick={handleCopyShareLink}
              title="คัดลอกลิงก์แชร์มุมมองและเส้นทางที่เลือกอยู่"
            >
              <Share2 size={15} />
              <span className="land-btn-label-lg">แชร์</span>
            </button>
          </div>

          {layersMenuOpen && (
            <div
              className="diorama-panel"
              style={{
                position: "absolute",
                top: "calc(100% + 8px)",
                right: 0,
                width: 288,
                maxHeight: "calc(100vh - 110px)",
                overflowY: "auto",
                padding: "10px 12px",
                display: "flex",
                flexDirection: "column",
                gap: 8,
                zIndex: 40,
              }}
            >
              <div
                style={{
                  fontSize: 11.5,
                  fontWeight: 800,
                  color: "#1D2B44",
                  borderBottom: "1px solid #E7E0D3",
                  paddingBottom: 6,
                }}
              >
                โหมดสีวิเคราะห์แผนที่ (Map Lens)
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                {MAP_LENS_OPTIONS.map((opt) => {
                  const active = mapLens === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setMapLens(opt.id)}
                      style={{
                        border: `1.5px solid ${active ? "#E30613" : "#E7E0D3"}`,
                        background: active ? "#FEF2F2" : "#FFFDF9",
                        borderRadius: 3,
                        padding: "6px 8px",
                        cursor: "pointer",
                        textAlign: "left",
                        fontFamily: "var(--font-thai)",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          fontSize: 12,
                          fontWeight: 700,
                          color: active ? "#B91C1C" : "#1D2B44",
                        }}
                      >
                        <span>{opt.label}</span>
                        {active && <Check size={12} color="#E30613" strokeWidth={3} />}
                      </div>
                      <div style={{ fontSize: 10.5, color: "#71717A", marginTop: 2, lineHeight: 1.35 }}>
                        {opt.description}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div
                style={{
                  fontSize: 11.5,
                  fontWeight: 800,
                  color: "#1D2B44",
                  borderTop: "1px solid #E7E0D3",
                  paddingTop: 8,
                  marginTop: 2,
                }}
              >
                ชั้นข้อมูลและจุดบอดพื้นที่
              </div>
              {(
                [
                  {
                    label: "แสดงชื่อที่ทำการ",
                    checked: showOfficeNames,
                    accent: "#1D2B44",
                    onToggle: () => setShowOfficeNames((v) => !v),
                  },
                  {
                    label: "แสดงเวลาเข้า–ออกบนจุดจอด",
                    checked: showStopTimes,
                    accent: "#E30613",
                    onToggle: () => setShowStopTimes((v) => !v),
                  },
                  {
                    label: "แสดงรถขนส่ง 3D กำลังวิ่ง",
                    checked: showTrucks,
                    accent: "#1D2B44",
                    onToggle: () => setShowTrucks((v) => !v),
                  },
                  {
                    label: "แสดงสาขาย่อยทั้งหมดในมุมกว้าง",
                    checked: showAllBranches,
                    accent: "#1D2B44",
                    onToggle: () => setShowAllBranches((v) => !v),
                  },
                  {
                    label: `เน้นจุดบอดที่ทำการ & ความหนาแน่น (${officeCoverageStats.unservedCount} แห่งไม่มีรถผ่าน)`,
                    checked: highlightCoverageGap,
                    accent: "#D97706",
                    onToggle: () => {
                      setHighlightCoverageGap((prev) => {
                        const next = !prev;
                        if (next) setShowAllBranches(true);
                        return next;
                      });
                    },
                  },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={opt.onToggle}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    border: "none",
                    background: "transparent",
                    padding: "2px 0",
                    cursor: "pointer",
                    fontFamily: "var(--font-thai)",
                    fontSize: 12.5,
                    fontWeight: 600,
                    color: "#1D2B44",
                    textAlign: "left",
                  }}
                >
                  <span
                    style={{
                      width: 15,
                      height: 15,
                      borderRadius: 3,
                      border: `1.5px solid ${opt.checked ? opt.accent : "#A1A1AA"}`,
                      background: opt.checked ? opt.accent : "#FFFFFF",
                      color: "#FFFFFF",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                    }}
                  >
                    {opt.checked && <Check size={10} strokeWidth={3} />}
                  </span>
                  <span>{opt.label}</span>
                </button>
              ))}
              <div
                style={{
                  fontSize: 10.5,
                  color: "#71717A",
                  borderTop: "1px dashed #E7E0D3",
                  paddingTop: 6,
                  lineHeight: 1.4,
                }}
              >
                เมื่อปิด "สาขาย่อยทั้งหมด" แผนที่มุมกว้างจะแสดงเฉพาะศูนย์ไปรษณีย์ (ศป.) และจุดบนเส้นทางที่เลือกเพื่อลดความรก
              </div>
            </div>
          )}
        </div>

        {/* Group 3: Camera Zoom, 2D/3D & Reset */}
        <div className="diorama-btn-group" role="group" aria-label="ควบคุมมุมมองแผนที่">
          <button
            type="button"
            onClick={() => mapRef.current?.zoomIn({ duration: 350 })}
            title="ซูมเข้า (ขยายแผนที่)"
            aria-label="ซูมเข้า"
          >
            <ZoomIn size={15} />
          </button>
          <button
            type="button"
            onClick={() => mapRef.current?.zoomOut({ duration: 350 })}
            title="ซูมออก (ย่อแผนที่)"
            aria-label="ซูมออก"
          >
            <ZoomOut size={15} />
          </button>
          <button
            type="button"
            onClick={toggleViewMode}
            title="สลับมุมมอง 2D / 3D"
          >
            <Layers size={15} />
            <span className="mono-num">{is3D ? "3D" : "2D"}</span>
          </button>
          <button
            type="button"
            onClick={resetCamera}
            title="รีเซ็ตมุมกล้องเริ่มต้น"
          >
            <RotateCcw size={15} />
          </button>
        </div>

        <Link
          to="/backoffice"
          className="diorama-btn diorama-btn-red"
          style={{ padding: "7px 11px", fontSize: 13 }}
          title="เข้าสู่ระบบจัดการ Backoffice"
        >
          <Lock size={14} />
          <span className="land-btn-label-md">Backoffice</span>
        </Link>
      </div>
      )}

      {/* Floating Map Lens / Coverage Gap Legend Overlay */}
      {(mapLens !== "DEFAULT" || highlightCoverageGap) && (
        <div
          className="diorama-panel"
          style={{
            position: "fixed",
            left: 16,
            bottom: wallboardMode ? 52 : legendOpen ? 242 : 100,
            zIndex: 24,
            padding: "8px 11px",
            maxWidth: 310,
            display: "flex",
            flexDirection: "column",
            gap: 6,
            boxShadow: "3px 3px 0 #1D2B44",
          }}
        >
          {mapLens !== "DEFAULT" && (
            <>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                }}
              >
                <span style={{ fontSize: 11.5, fontWeight: 800, color: "#1D2B44" }}>
                  {MAP_LENS_OPTIONS.find((l) => l.id === mapLens)?.label}
                </span>
                <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <button
                    type="button"
                    onClick={cycleMapLens}
                    style={{
                      border: "1px solid #D6D3CE",
                      background: "#FAF7F2",
                      borderRadius: 2,
                      padding: "1px 6px",
                      fontSize: 10,
                      fontWeight: 700,
                      color: "#1D2B44",
                      cursor: "pointer",
                      fontFamily: "var(--font-thai)",
                    }}
                  >
                    สลับเลนส์
                  </button>
                  <button
                    type="button"
                    onClick={() => setMapLens("DEFAULT")}
                    title="ปิดโหมดสีวิเคราะห์"
                    style={{
                      border: "none",
                      background: "transparent",
                      color: "#71717A",
                      cursor: "pointer",
                      padding: 1,
                      display: "inline-flex",
                    }}
                  >
                    <X size={13} />
                  </button>
                </div>
              </div>
              {mapLens === "COST_HEATMAP" && regionalAvgCostPerKm !== null && (
                <div className="mono-num" style={{ fontSize: 10.5, color: "#52525B" }}>
                  ค่าเฉลี่ยภูมิภาค: <strong>฿{regionalAvgCostPerKm.toFixed(2)}/กม.</strong>
                </div>
              )}
              <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 10px" }}>
                {lensLegendItems.map((it) => (
                  <div
                    key={it.key}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      fontSize: 11,
                      color: "#1D2B44",
                      fontWeight: 600,
                    }}
                  >
                    <span
                      style={{
                        width: 14,
                        height: 5,
                        borderRadius: 2,
                        background: it.color,
                        border: "1px solid #1D2B44",
                        display: "inline-block",
                      }}
                    />
                    <span>{it.label}</span>
                    <span className="mono-num" style={{ color: "#71717A", fontSize: 10.5 }}>
                      ({it.count})
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}

          {highlightCoverageGap && (
            <div
              style={{
                borderTop: mapLens !== "DEFAULT" ? "1px dashed #D6D3CE" : undefined,
                paddingTop: mapLens !== "DEFAULT" ? 6 : 0,
                display: "flex",
                flexDirection: "column",
                gap: 4,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  fontSize: 11,
                  fontWeight: 800,
                  color: "#1D2B44",
                }}
              >
                <span>การครอบคลุมที่ทำการ & ความหนาแน่น</span>
                <button
                  type="button"
                  onClick={() => setHighlightCoverageGap(false)}
                  style={{
                    border: "none",
                    background: "transparent",
                    color: "#71717A",
                    cursor: "pointer",
                    padding: 1,
                    display: "inline-flex",
                  }}
                >
                  <X size={12} />
                </button>
              </div>
              <div style={{ display: "flex", gap: 10, fontSize: 11, flexWrap: "wrap" }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <span
                    style={{
                      width: 9,
                      height: 9,
                      borderRadius: "50%",
                      background: "#059669",
                      border: "1.5px solid #1D2B44",
                    }}
                  />
                  มีรถผ่าน <strong className="mono-num">({officeCoverageStats.servedCount})</strong>
                </span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <span
                    style={{
                      width: 9,
                      height: 9,
                      borderRadius: "50%",
                      background: "#FFFDF9",
                      border: "2px solid #D97706",
                    }}
                  />
                  จุดบอดไม่มีรถผ่าน{" "}
                  <strong className="mono-num" style={{ color: "#B45309" }}>
                    ({officeCoverageStats.unservedCount})
                  </strong>
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Bottom-Left Collapsible Legend & Developer Credits Pill */}
      {!wallboardMode && (
      <div
        style={{
          position: "fixed",
          left: 16,
          bottom: 16,
          zIndex: 20,
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-start",
          gap: 6,
        }}
      >
        {!legendOpen ? (
          <button
            type="button"
            className="diorama-btn"
            onClick={() => setLegendOpen(true)}
            style={{ padding: "6px 12px", fontSize: 12.5 }}
            title="เปิดคำอธิบายสัญลักษณ์แผนที่"
          >
            <Compass size={15} color="#E30613" />
            <span>คำอธิบายแผนที่</span>
          </button>
        ) : (
          <div
            className="diorama-panel"
            style={{
              padding: "10px 14px",
              fontSize: 12,
              color: "#1D2B44",
              maxWidth: 300,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                fontFamily: "var(--font-display)",
                fontWeight: 700,
                fontSize: 13,
                marginBottom: 6,
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <Compass size={15} color="#E30613" />
                <span>โครงข่ายขนส่งไปรษณีย์ 8 จังหวัด</span>
              </span>
              <button
                type="button"
                onClick={() => setLegendOpen(false)}
                style={{
                  border: "none",
                  background: "transparent",
                  cursor: "pointer",
                  color: "#71717A",
                  padding: 2,
                  display: "inline-flex",
                }}
                title="พับกล่องคำอธิบาย"
              >
                <X size={14} />
              </button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>
                  <span
                    style={{
                      width: 8,
                      height: 4,
                      background: "#A8B1BC",
                      border: "1px solid #707E8F",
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
                <span>เส้นทาง (เทา = ปกติ · สี = ที่เลือก)</span>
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
                    border: "2px solid #FFFDF9",
                    boxShadow: "0 0 0 1.5px #1D2B44",
                    borderRadius: "50%",
                    display: "inline-block",
                  }}
                />
                <span>ศูนย์ไปรษณีย์ (ศป.) · จุดสีเหลือง = สาขาย่อย</span>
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
        )}

        <button
          type="button"
          className="diorama-btn"
          onClick={() => {
            setLayersMenuOpen(false);
            setSearchOpen(false);
            setCreditsOpen(true);
          }}
          style={{
            padding: "5px 11px",
            fontSize: 11.5,
            gap: 6,
          }}
          title="ดูเครดิตผู้พัฒนา (Megamind) และสรุป Tech Stack ทั้งหมดของระบบ"
        >
          <Code2 size={14} color="#E30613" />
          <span>
            By <strong style={{ color: "#E30613" }}>Megamind</strong>
          </span>
          <span style={{ color: "#A1A1AA" }}>·</span>
          <span className="mono-num" style={{ fontSize: 11 }}>
            Tech Stack
          </span>
        </button>
      </div>
      )}

      {/* Bottom-Center 1-Click Province & External Hub Quick-Jump Bar */}
      {!wallboardMode && (
      <div
        style={{
          position: "fixed",
          left: "50%",
          bottom: 16,
          transform: "translateX(-50%)",
          zIndex: 19,
          maxWidth: "calc(100vw - 260px)",
          display: "flex",
          alignItems: "center",
          gap: 6,
        }}
      >
        {!jumpBarOpen ? (
          <button
            type="button"
            className="diorama-btn"
            onClick={() => setJumpBarOpen(true)}
            style={{ padding: "6px 12px", fontSize: 12 }}
            title="เปิดแถบข้ามไปยังจังหวัดและศูนย์นอกเขต"
          >
            <Navigation size={13} color="#E30613" />
            <span>ข้ามไปยังพื้นที่</span>
          </button>
        ) : (
          <div
            className="diorama-panel"
            style={{
              padding: "4px 6px",
              display: "flex",
              alignItems: "center",
              gap: 4,
              flexWrap: "nowrap",
            }}
          >
            <div
              className="bo-scroll"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 4,
                overflowX: "auto",
                maxWidth: "min(680px, calc(100vw - 380px))",
                padding: "1px 2px",
              }}
            >
              <button
                type="button"
                onClick={resetCamera}
                style={{
                  padding: "4px 9px",
                  borderRadius: 3,
                  border: `1.5px solid ${activeJumpCode === "ALL" ? "#1D2B44" : "transparent"}`,
                  background: activeJumpCode === "ALL" ? "#1D2B44" : "transparent",
                  color: activeJumpCode === "ALL" ? "#FFFFFF" : "#1D2B44",
                  fontFamily: "var(--font-thai)",
                  fontSize: 11.5,
                  fontWeight: 700,
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                  flexShrink: 0,
                }}
              >
                ภาพรวม
              </button>
              {PROVINCE_CENTROIDS.map((prov) => {
                const isActive = activeJumpCode === prov.code;
                return (
                  <button
                    key={prov.code}
                    type="button"
                    onClick={() => jumpToArea(prov.code, prov.lng, prov.lat, prov.zoom)}
                    style={{
                      padding: "4px 8px",
                      borderRadius: 3,
                      border: `1.5px solid ${isActive ? "#E30613" : "transparent"}`,
                      background: isActive ? "#E30613" : "transparent",
                      color: isActive ? "#FFFFFF" : "#1D2B44",
                      fontFamily: "var(--font-thai)",
                      fontSize: 11.5,
                      fontWeight: 600,
                      cursor: "pointer",
                      whiteSpace: "nowrap",
                      flexShrink: 0,
                    }}
                  >
                    {prov.name}
                  </button>
                );
              })}
            </div>

            {/* External 5 Hub 30km Portal Dropdown */}
            <div
              ref={externalHubsRef}
              style={{
                position: "relative",
                borderLeft: "1.5px solid #E7E0D3",
                paddingLeft: 5,
                flexShrink: 0,
              }}
            >
              <button
                type="button"
                onClick={() => setExternalHubsOpen((v) => !v)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  padding: "4px 8px",
                  borderRadius: 3,
                  border: `1.5px solid ${
                    EXTERNAL_HUB_TARGETS.some((h) => h.code === activeJumpCode) ||
                    externalHubsOpen
                      ? "#1D2B44"
                      : "#D6D3CE"
                  }`,
                  background: EXTERNAL_HUB_TARGETS.some(
                    (h) => h.code === activeJumpCode
                  )
                    ? "#1D2B44"
                    : "#F4EFE6",
                  color: EXTERNAL_HUB_TARGETS.some(
                    (h) => h.code === activeJumpCode
                  )
                    ? "#FFFFFF"
                    : "#1D2B44",
                  fontFamily: "var(--font-thai)",
                  fontSize: 11.5,
                  fontWeight: 700,
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                }}
              >
                <MapPin size={12} />
                <span>ศูนย์นอกเขต (5)</span>
                {externalHubsOpen ? <ChevronDown size={12} /> : <ChevronUp size={12} />}
              </button>

              {externalHubsOpen && (
                <div
                  className="diorama-panel"
                  style={{
                    position: "absolute",
                    bottom: "calc(100% + 8px)",
                    right: 0,
                    width: 170,
                    padding: 4,
                    display: "flex",
                    flexDirection: "column",
                    gap: 2,
                    zIndex: 35,
                  }}
                >
                  {EXTERNAL_HUB_TARGETS.map((hub) => {
                    const isActive = activeJumpCode === hub.code;
                    return (
                      <button
                        key={hub.code}
                        type="button"
                        onClick={() =>
                          jumpToArea(hub.code, hub.lng, hub.lat, hub.zoom)
                        }
                        style={{
                          width: "100%",
                          textAlign: "left",
                          padding: "6px 8px",
                          borderRadius: 3,
                          border: "none",
                          background: isActive ? "#FEF2F2" : "transparent",
                          color: isActive ? "#E30613" : "#1D2B44",
                          fontFamily: "var(--font-thai)",
                          fontSize: 12,
                          fontWeight: 700,
                          cursor: "pointer",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                        }}
                      >
                        <span>{hub.name}</span>
                        <span className="mono-num" style={{ fontSize: 10, color: "#71717A" }}>
                          30 กม.
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setExternalHubsOpen(false);
                setJumpBarOpen(false);
              }}
              title="ซ่อนแถบข้ามไปยังพื้นที่"
              style={{
                border: "none",
                background: "transparent",
                padding: "3px 4px",
                cursor: "pointer",
                color: "#71717A",
                display: "inline-flex",
                alignItems: "center",
                flexShrink: 0,
              }}
            >
              <X size={13} />
            </button>
          </div>
        )}
      </div>
      )}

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

      {/* Real-Time Schedule Time Scrubber Bar (00:00 - 23:59) (#2) */}
      {scheduleSimOpen && !wallboardMode && (
        <div
          className="diorama-panel"
          style={{
            position: "fixed",
            left: "50%",
            bottom: jumpBarOpen ? 64 : 58,
            transform: "translateX(-50%)",
            zIndex: 22,
            width: "min(620px, calc(100vw - 32px))",
            padding: "8px 12px",
            display: "flex",
            flexDirection: "column",
            gap: 6,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <button
                type="button"
                onClick={() => setSimPlaying((v) => !v)}
                className="diorama-btn diorama-btn-red"
                style={{ padding: "4px 10px", fontSize: 12, boxShadow: "2px 2px 0 #1D2B44" }}
                title={simPlaying ? "หยุดเวลาจำลอง" : "เล่นเวลาจำลองต่อ"}
              >
                {simPlaying ? <Pause size={13} /> : <Play size={13} />}
                <span>{simPlaying ? "พัก" : "เล่น"}</span>
              </button>

              <span
                className="mono-num"
                style={{
                  fontSize: 18,
                  fontWeight: 800,
                  color: "#E30613",
                  background: "#FAF7F2",
                  border: "1.5px solid #1D2B44",
                  borderRadius: 3,
                  padding: "1px 9px",
                  letterSpacing: "0.04em",
                }}
              >
                {String(Math.floor(simMinutes / 60) % 24).padStart(2, "0")}:
                {String(Math.floor(simMinutes % 60)).padStart(2, "0")}
              </span>

              <span
                className="mono-num"
                style={{
                  fontSize: 11.5,
                  fontWeight: 700,
                  color: "#1D2B44",
                }}
              >
                กำลังเดินรถ {activeSimTrucks} เที่ยว
              </span>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
              {([1, 60, 300] as const).map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => setSimSpeed(sp)}
                  className={`bo-seg-btn mono-num ${simSpeed === sp ? "is-active" : ""}`}
                  style={{ padding: "2px 7px", fontSize: 11 }}
                  title={
                    sp === 1
                      ? "ความเร็วเวลาจริง (1x)"
                      : sp === 60
                      ? "1 นาทีต่อวินาที (60x)"
                      : "5 นาทีต่อวินาที (300x)"
                  }
                >
                  {sp}x
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  const now = new Date();
                  setSimMinutes(now.getHours() * 60 + now.getMinutes());
                }}
                className="bo-seg-btn"
                style={{ padding: "2px 8px", fontSize: 11 }}
                title="ตั้งเป็นเวลาปัจจุบัน"
              >
                เวลาปัจจุบัน
              </button>
              <button
                type="button"
                onClick={() => setScheduleSimOpen(false)}
                title="ปิดโหมดจำลองเวลาจริง"
                style={{
                  border: "none",
                  background: "transparent",
                  cursor: "pointer",
                  color: "#71717A",
                  padding: "2px 4px",
                  display: "inline-flex",
                }}
              >
                <X size={14} />
              </button>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="mono-num" style={{ fontSize: 10, color: "#71717A" }}>
              00:00
            </span>
            <input
              type="range"
              min={0}
              max={1439}
              step={1}
              value={Math.floor(simMinutes)}
              onChange={(e) => {
                setSimPlaying(false);
                setSimMinutes(Number(e.target.value));
              }}
              aria-label="เลื่อนเวลาจำลองเดินรถ (00:00 ถึง 23:59)"
              style={{
                flex: 1,
                accentColor: "#E30613",
                cursor: "pointer",
              }}
            />
            <span className="mono-num" style={{ fontSize: 10, color: "#71717A" }}>
              23:59
            </span>
          </div>
        </div>
      )}

      {/* Station Arrival & Departure Board Modal (#1) */}
      <StationBoardModal
        office={stationBoardOffice}
        allOffices={mapPayload?.post_offices ?? []}
        routes={mapPayload?.routes ?? []}
        onSelectOffice={(nextOffice) => {
          setStationBoardOffice(nextOffice);
          mapRef.current?.flyTo({
            center: [nextOffice.longitude, nextOffice.latitude],
            zoom: Math.max(mapRef.current.getZoom(), 10.2),
            pitch: is3D ? 48 : 0,
            duration: 750,
          });
        }}
        onFocusRouteOnMap={(r) => {
          setStationBoardOffice(null);
          if (selectedEmployer !== "ALL" && r.employer_name.trim() !== selectedEmployer) {
            setSelectedEmployer("ALL");
          }
          focusOnlyRoute(r.contract_id, r);
        }}
        onClose={() => setStationBoardOffice(null)}
      />

      {/* Route Summary Table Modal */}
      <LandingRouteSummaryModal
        open={summaryTableOpen}
        routes={mapPayload?.routes ?? []}
        selectedContractIds={selectedContractIds}
        routeColorById={routeColorById}
        initialEmployer={selectedEmployer}
        onClose={() => setSummaryTableOpen(false)}
        onToggleRoute={(r) =>
          toggleRouteSelection(r.contract_id, r, { flyIfAdding: false })
        }
        onFocusRouteOnMap={(r) => {
          setSummaryTableOpen(false);
          if (selectedEmployer !== "ALL" && r.employer_name.trim() !== selectedEmployer) {
            setSelectedEmployer("ALL");
          }
          focusOnlyRoute(r.contract_id, r);
        }}
        onShowSelectedOnMap={() => {
          setSummaryTableOpen(false);
          const picked = (mapPayload?.routes ?? []).filter((r) =>
            selectedContractIds.includes(r.contract_id)
          );
          if (picked.length > 0) {
            fitMapToRoutes(picked);
            if (!selectedContract) {
              loadContractDetail(picked[0].contract_id);
            }
          }
        }}
      />

      {/* 3D Truck Follow-Cam Floating HUD Banner */}
      {followedTripObj && !anyModalOpen && (
        <FollowCamBanner
          trip={followedTripObj}
          topOffset={wallboardMode ? 76 : 16}
          onStopFollow={stopFollowCam}
          onInspectRoute={() => {
            const r = mapPayload?.routes.find(
              (x) => x.contract_id === followedTripObj.contractId
            );
            if (r) {
              setWallboardMode(false);
              focusRouteDetail(r.contract_id, r, false);
            }
          }}
        />
      )}

      {/* Kiosk / Wallboard TV Command Overlay */}
      <WallboardOverlay
        active={wallboardMode}
        totalRoutes={liveOpsStats.totalRoutes}
        totalVehicles={liveOpsStats.totalVehicles}
        totalMonthlyBudget={wallboardKpis.totalMonthlyBudget}
        snapshot={liveFleetSnapshot}
        scheduleSimOpen={scheduleSimOpen}
        simPlaying={simPlaying}
        autoOrbit={wallboardAutoOrbit}
        mapLens={mapLens}
        onToggleSim={() => {
          setShowTrucks(true);
          setSimPlaying(true);
          setScheduleSimOpen(true);
        }}
        onToggleSimPlay={() => setSimPlaying((v) => !v)}
        onToggleAutoOrbit={() => setWallboardAutoOrbit((v) => !v)}
        onCycleLens={cycleMapLens}
        onFollowTrip={startFollowTrip}
        onExit={() => {
          setWallboardMode(false);
          setWallboardAutoOrbit(false);
          if (document.fullscreenElement) {
            document.exitFullscreen?.().catch(() => {});
          }
        }}
      />

      {/* Side-by-Side Multi-Route Comparison Modal */}
      <RouteComparisonModal
        open={compareModalOpen}
        routes={selectedRouteItemsForCompare}
        analyticsByContractId={analyticsByContractId}
        avgCostPerKm={regionalAvgCostPerKm}
        dieselPrice={publicDieselPrice}
        routeColorById={routeColorById}
        onClose={() => setCompareModalOpen(false)}
        onRemoveRoute={(cid) => {
          const r = mapPayload?.routes.find((x) => x.contract_id === cid);
          toggleRouteSelection(cid, r);
          if (selectedContractIds.length <= 2) {
            setCompareModalOpen(false);
          }
        }}
        onFocusRouteOnMap={(r) => {
          setCompareModalOpen(false);
          if (selectedEmployer !== "ALL" && r.employer_name.trim() !== selectedEmployer) {
            setSelectedEmployer("ALL");
          }
          focusOnlyRoute(r.contract_id, r);
        }}
      />

      {/* Route Cost Analytics Modal (sourced from backoffice/analytics) */}
      <LandingCostAnalyticsModal
        open={costAnalyticsOpen}
        mapRoutes={mapPayload?.routes ?? []}
        initialEmployer={selectedEmployer}
        onClose={() => setCostAnalyticsOpen(false)}
        onFocusRouteOnMap={(r) => {
          setCostAnalyticsOpen(false);
          if (selectedEmployer !== "ALL" && r.employer_name.trim() !== selectedEmployer) {
            setSelectedEmployer("ALL");
          }
          focusOnlyRoute(r.contract_id, r);
        }}
      />

      {/* Invisible DOM Honeypot Trap for automated link-crawling scrapers (never visible to humans) */}
      <a
        href="/api/internal/export-all"
        aria-hidden="true"
        tabIndex={-1}
        className="sr-honeypot"
        rel="nofollow"
      >
        Internal Fleet Export
      </a>

      {/* Developer Credits & Tech Stack Modal */}
      <TechStackCreditsModal
        open={creditsOpen}
        onClose={() => setCreditsOpen(false)}
      />

      {/* Slide-over Postal Card Inspector */}
      <ContractInspectorCard
        contract={wallboardMode ? null : selectedContract}
        loading={wallboardMode ? false : loadingContract}
        collapsed={inspectorCollapsed}
        onToggleCollapse={() => setInspectorCollapsed((v) => !v)}
        activeContractId={inspectingContractId}
        activeScheduleNo={activeScheduleNo}
        onSelectScheduleNo={setActiveScheduleNo}
        selectedRoutes={selectedRoutesForCard}
        onSelectRoute={(cid) => {
          const item = visibleRoutes.find((r) => r.contract_id === cid);
          focusRouteDetail(cid, item, false);
        }}
        onClose={() => {
          detailReqSeqRef.current++;
          setInspectingContractId(null);
          setSelectedContract(null);
          setActiveScheduleNo(null);
          setInspectorCollapsed(false);
          setHoveredStop(null);
          setLoadingContract(false);
        }}
        onHoverStop={setHoveredStop}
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

