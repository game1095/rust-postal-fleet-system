import maplibregl, {
  type CustomLayerInterface,
  type CustomRenderMethodInput,
  type Map as MapLibreMap,
} from "maplibre-gl";
import * as THREE from "three";
import { SCENIC_MOUNTAIN_PEAKS, SCENIC_TREE_CLUSTERS } from "./dioramaStyle";
import type { ActiveRouteMapItem, MapStopPoint, PostOffice } from "../types";

export function isSortingCenterOffice(office: Pick<PostOffice, "name">): boolean {
  return office.name.includes("ศป.") || office.name.includes("ศูนย์ไปรษณีย์");
}

function parseTimeToMins(t: string | null | undefined): number | null {
  if (!t) return null;
  const parts = t.split(":");
  if (parts.length < 2) return null;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

interface ScheduledWaypoint {
  dist: number;
  arrMin: number;
  depMin: number;
}

interface ScheduledTripAnim {
  tripKey: string;
  routeId: string;
  routeName: string;
  contractNumber: string;
  contractId: string;
  scheduleNo: number;
  scheduleName: string;
  direction: "OUTBOUND" | "INBOUND";
  lngLatPoints: [number, number][];
  points: { x: number; y: number; z: number }[];
  cumDist: number[];
  totalDist: number;
  waypoints: ScheduledWaypoint[];
  startMin: number;
  endMin: number;
  currentLngLat: [number, number];
  currentBearingDeg: number;
  mesh: THREE.Group;
}

interface TruckAnim {
  routeId: string;
  routeName: string;
  contractNumber: string;
  contractId: string;
  lngLatPoints: [number, number][];
  points: { x: number; y: number; z: number }[];
  cumDist: number[];
  totalDist: number;
  offset: number;
  speed: number;
  currentLngLat: [number, number];
  currentBearingDeg: number;
  mesh: THREE.Group;
}

interface OfficeMeshEntry {
  office: PostOffice;
  isHub: boolean;
  group: THREE.Group;
}

interface SceneryMeshEntry {
  lngLat: [number, number];
  scaleMul: number;
  baseMeters: number;
  group: THREE.Group;
}

function makeMat(
  color: number,
  roughness = 0.5,
  opacity = 1
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    side: THREE.DoubleSide,
    transparent: opacity < 1,
    opacity,
  });
}

function createShadowDisc(radius = 1.0): THREE.Mesh {
  const geo = new THREE.CircleGeometry(radius, 18);
  const mat = new THREE.MeshBasicMaterial({
    color: 0x1d2b44,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.z = 0.01;
  return mesh;
}

/**
 * Low-poly craft-model pine tree cluster for mountain ridges
 */
function createDioramaTreeCluster(): THREE.Group {
  const group = new THREE.Group();
  const trunkMat = makeMat(0x7c5e44, 0.8);
  const sageDark = makeMat(0x6e8a59, 0.72);
  const sageMid = makeMat(0x88a46f, 0.68);
  const sageLight = makeMat(0xa5bd8a, 0.65);

  const offsets = [
    { x: 0, y: 0, s: 1.05, mat: sageMid },
    { x: -0.52, y: 0.25, s: 0.78, mat: sageDark },
    { x: 0.48, y: -0.22, s: 0.82, mat: sageLight },
  ];

  for (const o of offsets) {
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08 * o.s, 0.1 * o.s, 0.35 * o.s, 6),
      trunkMat
    );
    trunk.rotation.x = Math.PI / 2;
    trunk.position.set(o.x, o.y, 0.17 * o.s);
    group.add(trunk);

    const cone1 = new THREE.Mesh(
      new THREE.ConeGeometry(0.42 * o.s, 0.72 * o.s, 6),
      o.mat
    );
    cone1.rotation.x = Math.PI / 2;
    cone1.position.set(o.x, o.y, 0.6 * o.s);
    group.add(cone1);

    const cone2 = new THREE.Mesh(
      new THREE.ConeGeometry(0.3 * o.s, 0.56 * o.s, 6),
      o.mat
    );
    cone2.rotation.x = Math.PI / 2;
    cone2.position.set(o.x, o.y, 0.96 * o.s);
    group.add(cone2);
  }

  return group;
}

/**
 * Low-poly craft-paper mountain peak cluster for high ridges
 */
function createDioramaMountainPeak(seed: number): THREE.Group {
  const group = new THREE.Group();
  const baseMat = makeMat(0x9cb186, 0.82);
  const midMat = makeMat(0xafc299, 0.78);
  const capMat = makeMat(0xeef0e2, 0.72);

  const shadow = createShadowDisc(1.45);
  shadow.scale.set(1.15, 0.9, 1);
  group.add(shadow);

  // Main peak
  const mainCone = new THREE.Mesh(new THREE.ConeGeometry(1.15, 1.35, 6), baseMat);
  mainCone.rotation.x = Math.PI / 2;
  mainCone.rotation.y = seed * 0.7;
  mainCone.position.set(0, 0, 0.68);
  group.add(mainCone);

  // Subtle pale mist cap on crest
  const crest = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.5, 6), capMat);
  crest.rotation.x = Math.PI / 2;
  crest.rotation.y = seed * 0.7;
  crest.position.set(0, 0, 1.13);
  group.add(crest);

  // Shoulder peak
  const sideCone = new THREE.Mesh(new THREE.ConeGeometry(0.75, 0.85, 5), midMat);
  sideCone.rotation.x = Math.PI / 2;
  sideCone.rotation.y = seed * 1.1 + 0.5;
  sideCone.position.set(0.72, -0.32, 0.43);
  group.add(sideCone);

  return group;
}

/**
 * Grand Thailand Post Heritage Sorting Center (ศป.) 3D Diorama Piece
 */
function createSortingHubModel(): THREE.Group {
  const group = new THREE.Group();

  const navyMat = makeMat(0x1d2b44, 0.68);
  const creamMat = makeMat(0xfffdf9, 0.46);
  const windowMat = makeMat(0x2c4266, 0.42);
  const redMat = makeMat(0xd90817, 0.4);
  const redDarkMat = makeMat(0xa80712, 0.46);
  const yellowMat = makeMat(0xf5b700, 0.36);

  // Soft ground shadow
  group.add(createShadowDisc(1.28));

  // Stepped navy diorama plinth
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.62, 0.22), navyMat);
  plinth.position.z = 0.11;
  group.add(plinth);

  // Main sorting hall (cream white)
  const building = new THREE.Mesh(new THREE.BoxGeometry(1.48, 1.06, 0.86), creamMat);
  building.position.set(-0.12, 0.06, 0.65);
  group.add(building);

  // Subtle architectural window band
  const windows = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.84, 0.16), windowMat);
  windows.position.set(-0.12, 0.06, 0.66);
  group.add(windows);

  // Yellow Thailand Post heritage fascia stripe
  const fascia = new THREE.Mesh(new THREE.BoxGeometry(1.54, 1.12, 0.11), yellowMat);
  fascia.position.set(-0.12, 0.06, 1.03);
  group.add(fascia);

  // Layered pitched Thailand Post crimson roof
  const roofBase = new THREE.Mesh(new THREE.BoxGeometry(1.66, 1.24, 0.18), redMat);
  roofBase.position.set(-0.12, 0.06, 1.17);
  group.add(roofBase);

  const roofMid = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.94, 0.2), redMat);
  roofMid.position.set(-0.12, 0.06, 1.35);
  group.add(roofMid);

  const roofRidge = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.24, 0.14), redDarkMat);
  roofRidge.position.set(-0.12, 0.06, 1.5);
  group.add(roofRidge);

  // Loading dock awning on front face
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.34, 0.08), redDarkMat);
  canopy.position.set(-0.18, -0.58, 0.62);
  group.add(canopy);

  // Iconic miniature red Thai postbox beside entrance
  const boxBody = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.66), redMat);
  boxBody.position.set(0.74, -0.34, 0.55);
  group.add(boxBody);

  const boxCap = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.38, 0.14), redDarkMat);
  boxCap.position.set(0.74, -0.34, 0.92);
  group.add(boxCap);

  const boxBand = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.08), yellowMat);
  boxBand.position.set(0.74, -0.34, 0.76);
  group.add(boxBand);

  return group;
}

/**
 * Compact Branch Post Office Kiosk 3D Diorama Piece (clean, crisp, low visual clutter)
 */
function createBranchPostOfficeModel(): THREE.Group {
  const group = new THREE.Group();

  const navyMat = makeMat(0x1d2b44, 0.7);
  const creamMat = makeMat(0xfffdf9, 0.48);
  const redMat = makeMat(0xe30613, 0.42);
  const yellowMat = makeMat(0xf5b700, 0.38);

  group.add(createShadowDisc(0.92));

  const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.36, 1.18, 0.18), navyMat);
  plinth.position.z = 0.09;
  group.add(plinth);

  const building = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.86, 0.68), creamMat);
  building.position.set(0, 0, 0.52);
  group.add(building);

  const fascia = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.9, 0.09), yellowMat);
  fascia.position.set(0, 0, 0.83);
  group.add(fascia);

  const roofBase = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.02, 0.16), redMat);
  roofBase.position.set(0, 0, 0.96);
  group.add(roofBase);

  const roofTop = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.68, 0.18), redMat);
  roofTop.position.set(0, 0, 1.12);
  group.add(roofTop);

  return group;
}

/**
 * Low-poly Thailand Post Delivery Truck (Red & White with Yellow Accent)
 */
function createDeliveryTruckModel(): THREE.Group {
  const truck = new THREE.Group();

  const whiteMat = makeMat(0xfffdf9, 0.45);
  const redMat = makeMat(0xe30613, 0.4);
  const navyMat = makeMat(0x1d2b44, 0.65);
  const yellowMat = makeMat(0xf5b700, 0.38);

  // Soft shadow disc
  const shadow = createShadowDisc(1.1);
  shadow.scale.set(0.65, 1.05, 1);
  truck.add(shadow);

  // Chassis
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.95, 0.22), navyMat);
  chassis.position.z = 0.24;
  truck.add(chassis);

  // White cargo box
  const cargo = new THREE.Mesh(new THREE.BoxGeometry(0.98, 1.32, 0.88), whiteMat);
  cargo.position.set(0, -0.24, 0.75);
  truck.add(cargo);

  // Red postal stripe along cargo sides
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.02, 1.34, 0.24), redMat);
  stripe.position.set(0, -0.24, 0.74);
  truck.add(stripe);

  // Yellow postal accent stripe
  const trim = new THREE.Mesh(new THREE.BoxGeometry(1.03, 1.35, 0.09), yellowMat);
  trim.position.set(0, -0.24, 0.92);
  truck.add(trim);

  // Red cab pointing along +Y
  const cab = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.56, 0.68), redMat);
  cab.position.set(0, 0.68, 0.64);
  truck.add(cab);

  // Windshield
  const glass = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.12, 0.28), navyMat);
  glass.position.set(0, 0.93, 0.74);
  truck.add(glass);

  // Headlights
  const lights = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.08, 0.12), yellowMat);
  lights.position.set(0, 0.97, 0.42);
  truck.add(lights);

  // 4 wheels
  const wheelGeo = new THREE.CylinderGeometry(0.2, 0.2, 1.04, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  const frontWheel = new THREE.Mesh(wheelGeo, navyMat);
  frontWheel.position.set(0, 0.62, 0.2);
  truck.add(frontWheel);

  const rearWheel = new THREE.Mesh(wheelGeo, navyMat);
  rearWheel.position.set(0, -0.62, 0.2);
  truck.add(rearWheel);

  return truck;
}

export interface HitTruckInfo {
  contractId: string;
  routeId: string;
  routeName: string;
  contractNumber: string;
  tripKey?: string;
}

export interface FollowedTruckPosition {
  lngLat: [number, number];
  bearingDeg: number;
  active: boolean;
}

export class PostalDioramaLayer implements CustomLayerInterface {
  id = "postal-diorama-3d";
  type = "custom" as const;
  renderingMode = "3d" as const;

  private map: MapLibreMap | null = null;
  private camera = new THREE.Camera();
  private scene = new THREE.Scene();
  private renderer: THREE.WebGLRenderer | null = null;

  private sceneryGroup = new THREE.Group();
  private officeGroup = new THREE.Group();
  private truckGroup = new THREE.Group();
  private scheduledTruckGroup = new THREE.Group();
  private sceneryEntries: SceneryMeshEntry[] = [];
  private officeEntries: OfficeMeshEntry[] = [];
  private truckAnims: TruckAnim[] = [];
  private scheduledTripAnims: ScheduledTripAnim[] = [];
  private selectedContractIds = new Set<string>();
  private hoveredContractId: string | null = null;
  private followedTripKey: string | null = null;
  private followedContractId: string | null = null;
  private isolatedContractIds: Set<string> | null = null;
  private focusedOfficeIds: Set<string> | null = null;
  private showAllBranches = false;
  private showTrucks = true;
  private paused = false;
  private scheduleMode = false;
  private simMinutes = 8 * 60;
  private lastTime = performance.now();

  constructor() {
    // Painterly warm hemisphere + afternoon sun + cool sea bounce
    const hemi = new THREE.HemisphereLight(0xfffdf5, 0x9bb5c7, 1.25);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff1d6, 1.38);
    sun.position.set(0.68, -0.78, 1.35).normalize();
    this.scene.add(sun);

    const fill = new THREE.DirectionalLight(0xcbe4f0, 0.52);
    fill.position.set(-0.75, 0.55, 0.85).normalize();
    this.scene.add(fill);

    this.scene.add(this.sceneryGroup);
    this.scene.add(this.officeGroup);
    this.scene.add(this.truckGroup);
    this.scheduledTruckGroup.visible = false;
    this.scene.add(this.scheduledTruckGroup);

    // Populate low-poly craft mountain peaks along Western & Eastern ranges
    SCENIC_MOUNTAIN_PEAKS.forEach((lngLat, idx) => {
      const merc = maplibregl.MercatorCoordinate.fromLngLat(lngLat, 0);
      const peak = createDioramaMountainPeak(idx + 1);
      peak.position.set(merc.x, merc.y, 0);
      const scaleMul = 0.88 + ((idx * 17) % 5) * 0.08;
      const s = merc.meterInMercatorCoordinateUnits() * 5200 * scaleMul;
      peak.scale.set(s, s, s);
      this.sceneryGroup.add(peak);
      this.sceneryEntries.push({
        lngLat,
        scaleMul,
        baseMeters: 5200,
        group: peak,
      });
    });

    // Populate scenic ridge trees with organic scale & rotation variety
    SCENIC_TREE_CLUSTERS.forEach((lngLat, idx) => {
      const merc = maplibregl.MercatorCoordinate.fromLngLat(lngLat, 0);
      const tree = createDioramaTreeCluster();
      tree.position.set(merc.x, merc.y, 0);
      tree.rotation.z = ((idx * 1.37) % (Math.PI * 2));
      const scaleMul = 0.84 + ((idx * 13) % 5) * 0.09;
      const s = merc.meterInMercatorCoordinateUnits() * 3500 * scaleMul;
      tree.scale.set(s, s, s);
      this.sceneryGroup.add(tree);
      this.sceneryEntries.push({
        lngLat,
        scaleMul,
        baseMeters: 3500,
        group: tree,
      });
    });
  }

  onAdd(map: MapLibreMap, gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    this.map = map;
    this.renderer = new THREE.WebGLRenderer({
      canvas: map.getCanvas(),
      context: gl,
      antialias: true,
    });
    this.renderer.autoClear = false;
  }

  onRemove(): void {
    this.renderer?.dispose();
    this.renderer = null;
    this.map = null;
  }

  setHighlight(selectedIds: string[], hoveredId: string | null): void {
    this.selectedContractIds = new Set(selectedIds);
    this.hoveredContractId = hoveredId;
    if (this.scheduleMode) {
      this.map?.triggerRepaint();
    }
  }

  setFollowedTarget(tripKey: string | null, contractId: string | null): void {
    this.followedTripKey = tripKey;
    this.followedContractId = contractId;
    this.map?.triggerRepaint();
  }

  getFollowedPosition(): FollowedTruckPosition | null {
    if (this.scheduleMode && this.followedTripKey) {
      const trip = this.scheduledTripAnims.find(
        (t) => t.tripKey === this.followedTripKey
      );
      if (trip) {
        return {
          lngLat: trip.currentLngLat,
          bearingDeg: trip.currentBearingDeg,
          active: trip.mesh.visible,
        };
      }
    }
    if (this.followedContractId) {
      if (this.scheduleMode) {
        const trip = this.scheduledTripAnims.find(
          (t) => t.contractId === this.followedContractId && t.mesh.visible
        );
        if (trip) {
          return {
            lngLat: trip.currentLngLat,
            bearingDeg: trip.currentBearingDeg,
            active: true,
          };
        }
      } else {
        const anim = this.truckAnims.find(
          (a) => a.contractId === this.followedContractId && a.mesh.visible
        );
        if (anim) {
          return {
            lngLat: anim.currentLngLat,
            bearingDeg: anim.currentBearingDeg,
            active: true,
          };
        }
      }
    }
    return null;
  }

  setIsolatedContractIds(ids: string[] | null): void {
    this.isolatedContractIds = ids && ids.length > 0 ? new Set(ids) : null;
  }

  setShowTrucks(show: boolean): void {
    this.showTrucks = show;
    this.truckGroup.visible = show && !this.scheduleMode;
    this.scheduledTruckGroup.visible = show && this.scheduleMode;
    this.map?.triggerRepaint();
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    if (!paused) {
      this.lastTime = performance.now();
      this.map?.triggerRepaint();
    }
  }

  setScheduleSimulation(enabled: boolean, simMinutes: number): number {
    this.scheduleMode = enabled;
    this.simMinutes = ((simMinutes % 1440) + 1440) % 1440;
    this.truckGroup.visible = this.showTrucks && !enabled;
    this.scheduledTruckGroup.visible = this.showTrucks && enabled;
    const activeCount = enabled ? this.countActiveScheduledTrips(this.simMinutes) : this.truckAnims.length;
    this.map?.triggerRepaint();
    return activeCount;
  }

  private isScheduledTripFilteredOut(contractId: string): boolean {
    if (
      this.selectedContractIds.size > 0 &&
      !this.selectedContractIds.has(contractId)
    ) {
      return true;
    }
    if (
      this.isolatedContractIds &&
      !this.isolatedContractIds.has(contractId)
    ) {
      return true;
    }
    return false;
  }

  countActiveScheduledTrips(simMins: number): number {
    const t = ((simMins % 1440) + 1440) % 1440;
    let count = 0;
    for (const trip of this.scheduledTripAnims) {
      if (this.isScheduledTripFilteredOut(trip.contractId)) {
        continue;
      }
      if (
        (t >= trip.startMin && t <= trip.endMin) ||
        (t + 1440 >= trip.startMin && t + 1440 <= trip.endMin)
      ) {
        count++;
      }
    }
    return count;
  }

  getScheduledTripCount(): number {
    return this.scheduledTripAnims.length;
  }

  setOfficeVisibilityOptions(
    focusedOfficeIds: Set<string> | null,
    showAllBranches: boolean
  ): void {
    this.focusedOfficeIds =
      focusedOfficeIds && focusedOfficeIds.size > 0 ? focusedOfficeIds : null;
    this.showAllBranches = showAllBranches;
    this.map?.triggerRepaint();
  }

  hitTestTrucks(screenX: number, screenY: number): HitTruckInfo[] {
    if (!this.map || !this.showTrucks) return [];
    const hits: {
      dist: number;
      info: HitTruckInfo;
    }[] = [];

    if (this.scheduleMode) {
      for (const trip of this.scheduledTripAnims) {
        if (!trip.mesh.visible) continue;
        if (this.isScheduledTripFilteredOut(trip.contractId)) {
          continue;
        }
        const projected = this.map.project(trip.currentLngLat);
        const dist = Math.hypot(projected.x - screenX, projected.y - screenY);
        if (dist <= 22) {
          hits.push({
            dist,
            info: {
              contractId: trip.contractId,
              routeId: trip.routeId,
              routeName: trip.routeName,
              contractNumber: trip.contractNumber,
              tripKey: trip.tripKey,
            },
          });
        }
      }
    } else {
      for (const anim of this.truckAnims) {
        if (
          this.isolatedContractIds &&
          !this.isolatedContractIds.has(anim.contractId)
        ) {
          continue;
        }
        const projected = this.map.project(anim.currentLngLat);
        const dist = Math.hypot(projected.x - screenX, projected.y - screenY);
        if (dist <= 22) {
          hits.push({
            dist,
            info: {
              contractId: anim.contractId,
              routeId: anim.routeId,
              routeName: anim.routeName,
              contractNumber: anim.contractNumber,
            },
          });
        }
      }
    }

    hits.sort((a, b) => a.dist - b.dist);
    const seen = new Set<string>();
    const unique: HitTruckInfo[] = [];
    for (const { info } of hits) {
      if (seen.has(info.contractId)) continue;
      seen.add(info.contractId);
      unique.push(info);
    }
    return unique;
  }

  hitTestTruck(screenX: number, screenY: number): HitTruckInfo | null {
    return this.hitTestTrucks(screenX, screenY)[0] ?? null;
  }

  hitTestPostOffice(screenX: number, screenY: number): PostOffice | null {
    if (!this.map) return null;
    let best: { dist: number; office: PostOffice } | null = null;
    for (const entry of this.officeEntries) {
      if (!entry.group.visible) continue;
      const projected = this.map.project([
        entry.office.longitude,
        entry.office.latitude,
      ]);
      const dist = Math.hypot(projected.x - screenX, projected.y - screenY);
      if (dist <= 18 && (!best || dist < best.dist)) {
        best = { dist, office: entry.office };
      }
    }
    return best?.office ?? null;
  }

  setData(postOffices: PostOffice[], routes: ActiveRouteMapItem[]): void {
    while (this.officeGroup.children.length > 0) {
      this.officeGroup.remove(this.officeGroup.children[0]);
    }
    while (this.truckGroup.children.length > 0) {
      this.truckGroup.remove(this.truckGroup.children[0]);
    }
    while (this.scheduledTruckGroup.children.length > 0) {
      this.scheduledTruckGroup.remove(this.scheduledTruckGroup.children[0]);
    }
    this.officeEntries = [];
    this.truckAnims = [];
    this.scheduledTripAnims = [];

    for (const office of postOffices) {
      const isHub = isSortingCenterOffice(office);
      const merc = maplibregl.MercatorCoordinate.fromLngLat(
        [office.longitude, office.latitude],
        0
      );
      const model = isHub
        ? createSortingHubModel()
        : createBranchPostOfficeModel();
      model.position.set(merc.x, merc.y, isHub ? 0.000004 : 0.000002);
      const baseScale =
        merc.meterInMercatorCoordinateUnits() * (isHub ? 4200 : 2800);
      model.scale.set(baseScale, baseScale, baseScale);
      this.officeGroup.add(model);
      this.officeEntries.push({ office, isHub, group: model });
    }

    let routeIdx = 0;
    for (const route of routes) {
      const stopSeq =
        route.outbound_stops.length >= 2
          ? route.outbound_stops
          : route.inbound_stops;
      if (stopSeq.length < 2) continue;

      const outMerc = stopSeq.map((s) =>
        maplibregl.MercatorCoordinate.fromLngLat([s.longitude, s.latitude], 0)
      );

      const outRoad =
        route.road_outbound_coordinates &&
        route.road_outbound_coordinates.length >= 2
          ? route.road_outbound_coordinates
          : stopSeq.map((s): [number, number] => [s.longitude, s.latitude]);

      const inFallback =
        route.inbound_stops.length >= 2
          ? route.inbound_stops.map((s): [number, number] => [
              s.longitude,
              s.latitude,
            ])
          : [...outRoad].reverse().slice(1);

      const inRoad =
        route.road_inbound_coordinates &&
        route.road_inbound_coordinates.length >= 2
          ? route.road_inbound_coordinates
          : inFallback;

      const lngLatPoints: [number, number][] = [...outRoad, ...inRoad];
      const points = lngLatPoints.map(([lng, lat]) => {
        const merc = maplibregl.MercatorCoordinate.fromLngLat([lng, lat], 0);
        return { x: merc.x, y: merc.y, z: merc.z };
      });

      const cumDist: number[] = [0];
      let totalDist = 0;
      for (let i = 1; i < points.length; i++) {
        const dx = points[i].x - points[i - 1].x;
        const dy = points[i].y - points[i - 1].y;
        totalDist += Math.hypot(dx, dy);
        cumDist.push(totalDist);
      }
      if (totalDist <= 0) continue;

      const trucksToSpawn = Math.max(1, Math.min(route.vehicle_count, 3));
      const phaseStagger = (routeIdx * 0.13) % 1;
      routeIdx++;
      for (let i = 0; i < trucksToSpawn; i++) {
        const mesh = createDeliveryTruckModel();
        const s = outMerc[0].meterInMercatorCoordinateUnits() * 4800;
        mesh.scale.set(s, s, s);
        this.truckGroup.add(mesh);

        this.truckAnims.push({
          routeId: route.route_id,
          routeName: route.route_name,
          contractNumber: route.contract_number,
          contractId: route.contract_id,
          lngLatPoints,
          points,
          cumDist,
          totalDist,
          offset: (i / trucksToSpawn + phaseStagger) % 1,
          speed: 0.05,
          currentLngLat: lngLatPoints[0],
          currentBearingDeg: 0,
          mesh,
        });
      }

      // Build scheduled real-time trips for every schedule & direction with timed stops
      const schedules =
        route.schedules && route.schedules.length > 0
          ? route.schedules
          : [
              {
                schedule_no: 1,
                schedule_name: "ตารางที่ 1",
                outbound_stops: route.outbound_stops,
                inbound_stops: route.inbound_stops,
              },
            ];

      const registerScheduledDirection = (
        dirStops: MapStopPoint[],
        dirRoad: [number, number][],
        scheduleNo: number,
        scheduleName: string,
        direction: "OUTBOUND" | "INBOUND"
      ) => {
        if (dirStops.length < 2 || dirRoad.length < 2) return;
        const pts = dirRoad.map(([lng, lat]) => {
          const merc = maplibregl.MercatorCoordinate.fromLngLat([lng, lat], 0);
          return { x: merc.x, y: merc.y, z: merc.z };
        });
        const cDist: number[] = [0];
        let tot = 0;
        for (let k = 1; k < pts.length; k++) {
          tot += Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y);
          cDist.push(tot);
        }
        if (tot <= 0) return;

        // Map each stop monotonically to nearest vertex along dirRoad
        const stopDists: number[] = [];
        let cursorIdx = 0;
        for (let si = 0; si < dirStops.length; si++) {
          if (si === 0) {
            stopDists.push(0);
            continue;
          }
          if (si === dirStops.length - 1) {
            stopDists.push(tot);
            continue;
          }
          const sm = maplibregl.MercatorCoordinate.fromLngLat(
            [dirStops[si].longitude, dirStops[si].latitude],
            0
          );
          let bestIdx = cursorIdx;
          let bestD = Infinity;
          for (let k = cursorIdx; k < pts.length; k++) {
            const d = Math.hypot(pts[k].x - sm.x, pts[k].y - sm.y);
            if (d < bestD) {
              bestD = d;
              bestIdx = k;
            }
          }
          cursorIdx = bestIdx;
          stopDists.push(cDist[bestIdx]);
        }

        // Collect timed waypoints, unwrapping midnight crossover monotonically
        const rawTimed: ScheduledWaypoint[] = [];
        let dayOffset = 0;
        let lastTime: number | null = null;
        for (let si = 0; si < dirStops.length; si++) {
          const aRaw = parseTimeToMins(dirStops[si].arrival_time);
          const dRaw = parseTimeToMins(dirStops[si].departure_time);
          if (aRaw === null && dRaw === null) continue;
          let arr = (aRaw ?? dRaw!) + dayOffset;
          if (lastTime !== null && arr < lastTime - 30) {
            dayOffset += 1440;
            arr += 1440;
          }
          let dep = (dRaw ?? aRaw!) + dayOffset;
          if (dep < arr) {
            dayOffset += 1440;
            dep += 1440;
          }
          lastTime = dep;
          rawTimed.push({ dist: stopDists[si], arrMin: arr, depMin: dep });
        }

        if (rawTimed.length < 2) return;
        const startMin = rawTimed[0].arrMin;
        const endMin = rawTimed[rawTimed.length - 1].depMin;
        if (endMin <= startMin) return;

        const mesh = createDeliveryTruckModel();
        const s = outMerc[0].meterInMercatorCoordinateUnits() * 4800;
        mesh.scale.set(s, s, s);
        mesh.visible = false;
        this.scheduledTruckGroup.add(mesh);

        this.scheduledTripAnims.push({
          tripKey: `${route.contract_id}:${scheduleNo}:${direction}`,
          routeId: route.route_id,
          routeName: route.route_name,
          contractNumber: route.contract_number,
          contractId: route.contract_id,
          scheduleNo,
          scheduleName,
          direction,
          lngLatPoints: dirRoad,
          points: pts,
          cumDist: cDist,
          totalDist: tot,
          waypoints: rawTimed,
          startMin,
          endMin,
          currentLngLat: dirRoad[0],
          currentBearingDeg: 0,
          mesh,
        });
      };

      for (const sc of schedules) {
        const scOutRoad =
          sc.schedule_no === schedules[0].schedule_no
            ? outRoad
            : sc.outbound_stops.map((s): [number, number] => [s.longitude, s.latitude]);
        const scInRoad =
          sc.schedule_no === schedules[0].schedule_no
            ? inRoad
            : sc.inbound_stops.map((s): [number, number] => [s.longitude, s.latitude]);
        registerScheduledDirection(
          sc.outbound_stops,
          scOutRoad,
          sc.schedule_no,
          sc.schedule_name,
          "OUTBOUND"
        );
        registerScheduledDirection(
          sc.inbound_stops,
          scInRoad,
          sc.schedule_no,
          sc.schedule_name,
          "INBOUND"
        );
      }
    }
  }

  render(
    _gl: WebGLRenderingContext | WebGL2RenderingContext,
    matrix: ArrayLike<number>,
    _options?: CustomRenderMethodInput
  ): void {
    if (!this.renderer || !this.map) return;

    const now = performance.now();
    const dt = this.paused ? 0 : Math.min(0.1, (now - this.lastTime) / 1000);
    this.lastTime = now;

    const zoom = this.map.getZoom();
    const zoomFactor = Math.max(0.08, Math.min(2.2, Math.pow(2, 7.1 - zoom)));

    for (const item of this.sceneryEntries) {
      const merc = maplibregl.MercatorCoordinate.fromLngLat(item.lngLat, 0);
      const s =
        merc.meterInMercatorCoordinateUnits() *
        item.baseMeters *
        item.scaleMul *
        zoomFactor;
      item.group.scale.set(s, s, s);
    }

    const hasFocusedOffices =
      this.focusedOfficeIds !== null && this.focusedOfficeIds.size > 0;

    for (const entry of this.officeEntries) {
      const isFocusedOffice =
        hasFocusedOffices && this.focusedOfficeIds!.has(entry.office.id);

      // Progressive LOD & Focus decluttering:
      // - Hubs (ศป.) always remain visible
      // - When routes are selected/hovered, show focused offices + hubs (or branches if showAllBranches is forced)
      // - At wide overview zoom (< 8.4), hide non-hub branches unless showAllBranches is enabled
      let visible = true;
      if (!entry.isHub && !isFocusedOffice) {
        if (hasFocusedOffices) {
          visible = this.showAllBranches && zoom >= 9.0;
        } else if (!this.showAllBranches && zoom < 8.4) {
          visible = false;
        }
      }
      entry.group.visible = visible;
      if (!visible) continue;

      const merc = maplibregl.MercatorCoordinate.fromLngLat(
        [entry.office.longitude, entry.office.latitude],
        0
      );
      const focusBoost = isFocusedOffice && !entry.isHub ? 1.15 : 1.0;
      const baseMeters = (entry.isHub ? 3950 : 2650) * focusBoost;
      const s = merc.meterInMercatorCoordinateUnits() * baseMeters * zoomFactor;
      entry.group.scale.set(s, s, s);
    }

    if (this.showTrucks && !this.scheduleMode) {
      for (const anim of this.truckAnims) {
        const visible =
          !this.isolatedContractIds ||
          this.isolatedContractIds.has(anim.contractId);
        anim.mesh.visible = visible;

        anim.offset = (anim.offset + dt * anim.speed) % 1;
        if (!visible) continue;

        const targetDist = anim.offset * anim.totalDist;

        let lo = 0;
        let hi = anim.cumDist.length - 2;
        while (lo < hi) {
          const mid = (lo + hi + 1) >> 1;
          if (anim.cumDist[mid] <= targetDist) {
            lo = mid;
          } else {
            hi = mid - 1;
          }
        }
        const segIdx = lo;

        const d0 = anim.cumDist[segIdx];
        const d1 = anim.cumDist[segIdx + 1];
        const segLen = Math.max(1e-12, d1 - d0);
        const t = (targetDist - d0) / segLen;

        const p0 = anim.points[segIdx];
        const p1 = anim.points[segIdx + 1];
        const ll0 = anim.lngLatPoints[segIdx];
        const ll1 = anim.lngLatPoints[segIdx + 1];

        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;
        const x = p0.x + dx * t;
        const y = p0.y + dy * t;

        anim.currentLngLat = [
          ll0[0] + (ll1[0] - ll0[0]) * t,
          ll0[1] + (ll1[1] - ll0[1]) * t,
        ];
        anim.currentBearingDeg = (Math.atan2(dx, -dy) * 180) / Math.PI;

        const isFollowed = this.followedContractId === anim.contractId;
        const isFocus =
          isFollowed ||
          this.selectedContractIds.has(anim.contractId) ||
          anim.contractId === this.hoveredContractId;
        const refMerc = maplibregl.MercatorCoordinate.fromLngLat(
          anim.currentLngLat,
          0
        );
        const truckScale =
          refMerc.meterInMercatorCoordinateUnits() *
          3800 *
          zoomFactor *
          (isFollowed ? 1.42 : isFocus ? 1.22 : 1.0);

        const liftZ = isFollowed ? 0.00003 : isFocus ? 0.000022 : 0.000008;
        anim.mesh.position.set(x, y, liftZ);
        anim.mesh.scale.set(truckScale, truckScale, truckScale);
        anim.mesh.rotation.z = Math.atan2(-dx, dy);
      }
    }

    if (this.showTrucks && this.scheduleMode) {
      const baseT = this.simMinutes;
      for (const trip of this.scheduledTripAnims) {
        const filteredOut = this.isScheduledTripFilteredOut(trip.contractId);
        let effT: number | null = null;
        if (!filteredOut) {
          if (baseT >= trip.startMin && baseT <= trip.endMin) {
            effT = baseT;
          } else if (baseT + 1440 >= trip.startMin && baseT + 1440 <= trip.endMin) {
            effT = baseT + 1440;
          }
        }
        if (effT === null) {
          trip.mesh.visible = false;
          continue;
        }
        trip.mesh.visible = true;

        // Interpolate distance along waypoints
        let targetDist = trip.waypoints[0].dist;
        for (let wi = 0; wi < trip.waypoints.length; wi++) {
          const wp = trip.waypoints[wi];
          if (effT <= wp.depMin) {
            targetDist = wp.dist;
            break;
          }
          const next = trip.waypoints[wi + 1];
          if (!next) {
            targetDist = wp.dist;
            break;
          }
          if (effT < next.arrMin) {
            const span = Math.max(1e-6, next.arrMin - wp.depMin);
            const frac = (effT - wp.depMin) / span;
            targetDist = wp.dist + (next.dist - wp.dist) * frac;
            break;
          }
        }

        let lo = 0;
        let hi = trip.cumDist.length - 2;
        while (lo < hi) {
          const mid = (lo + hi + 1) >> 1;
          if (trip.cumDist[mid] <= targetDist) {
            lo = mid;
          } else {
            hi = mid - 1;
          }
        }
        const segIdx = lo;
        const d0 = trip.cumDist[segIdx];
        const d1 = trip.cumDist[segIdx + 1];
        const segLen = Math.max(1e-12, d1 - d0);
        const t = Math.max(0, Math.min(1, (targetDist - d0) / segLen));

        const p0 = trip.points[segIdx];
        const p1 = trip.points[segIdx + 1];
        const ll0 = trip.lngLatPoints[segIdx];
        const ll1 = trip.lngLatPoints[segIdx + 1];
        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;
        const x = p0.x + dx * t;
        const y = p0.y + dy * t;

        trip.currentLngLat = [
          ll0[0] + (ll1[0] - ll0[0]) * t,
          ll0[1] + (ll1[1] - ll0[1]) * t,
        ];
        trip.currentBearingDeg = (Math.atan2(dx, -dy) * 180) / Math.PI;

        const isFollowed =
          this.followedTripKey === trip.tripKey ||
          (!this.followedTripKey && this.followedContractId === trip.contractId);
        const isFocus =
          isFollowed ||
          this.selectedContractIds.has(trip.contractId) ||
          trip.contractId === this.hoveredContractId;
        const refMerc = maplibregl.MercatorCoordinate.fromLngLat(
          trip.currentLngLat,
          0
        );
        const truckScale =
          refMerc.meterInMercatorCoordinateUnits() *
          4100 *
          zoomFactor *
          (isFollowed ? 1.45 : isFocus ? 1.25 : 1.0);

        trip.mesh.position.set(x, y, isFollowed ? 0.000032 : isFocus ? 0.000024 : 0.00001);
        trip.mesh.scale.set(truckScale, truckScale, truckScale);
        trip.mesh.rotation.z = Math.atan2(-dx, dy);
      }
    }

    this.camera.projectionMatrix = new THREE.Matrix4().fromArray(
      Array.from(matrix)
    );
    this.renderer.resetState();
    this.renderer.render(this.scene, this.camera);
    if (!this.paused && this.showTrucks && !this.scheduleMode) {
      this.map.triggerRepaint();
    }
  }
}
