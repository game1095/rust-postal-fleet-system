import maplibregl, {
  type CustomLayerInterface,
  type CustomRenderMethodInput,
  type Map as MapLibreMap,
} from "maplibre-gl";
import * as THREE from "three";
import { SCENIC_TREE_CLUSTERS } from "./dioramaStyle";
import type { ActiveRouteMapItem, PostOffice } from "../types";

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
  mesh: THREE.Group;
}

interface OfficeMeshEntry {
  office: PostOffice;
  group: THREE.Group;
}

interface TreeMeshEntry {
  lngLat: [number, number];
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
 * Miniature Thailand Post Heritage Hub + Red Postbox Diorama Piece
 */
function createPostOfficeModel(): THREE.Group {
  const group = new THREE.Group();

  const navyMat = makeMat(0x1d2b44, 0.7);
  const creamMat = makeMat(0xfffdf9, 0.5);
  const redMat = makeMat(0xe30613, 0.42);
  const yellowMat = makeMat(0xf5b700, 0.38);

  // Soft ground shadow
  group.add(createShadowDisc(1.05));

  // Dark navy diorama plinth
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.65, 1.4, 0.22), navyMat);
  plinth.position.z = 0.12;
  group.add(plinth);

  // Main post office building (cream white)
  const building = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.92, 0.78), creamMat);
  building.position.set(-0.1, 0.05, 0.62);
  group.add(building);

  // Red Thailand Post roof slab + upper gable
  const roofBase = new THREE.Mesh(new THREE.BoxGeometry(1.34, 1.08, 0.2), redMat);
  roofBase.position.set(-0.1, 0.05, 1.1);
  group.add(roofBase);

  const roofTop = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.74, 0.22), redMat);
  roofTop.position.set(-0.1, 0.05, 1.3);
  group.add(roofTop);

  // Yellow heritage fascia stripe
  const fascia = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.96, 0.1), yellowMat);
  fascia.position.set(-0.1, 0.05, 0.96);
  group.add(fascia);

  // Iconic miniature red Thai postbox beside entrance
  const boxBody = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.64), redMat);
  boxBody.position.set(0.58, -0.28, 0.55);
  group.add(boxBody);

  const boxCap = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.38, 0.14), redMat);
  boxCap.position.set(0.58, -0.28, 0.91);
  group.add(boxCap);

  const boxBand = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.08), yellowMat);
  boxBand.position.set(0.58, -0.28, 0.75);
  group.add(boxBand);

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
  private treeEntries: TreeMeshEntry[] = [];
  private officeEntries: OfficeMeshEntry[] = [];
  private truckAnims: TruckAnim[] = [];
  private selectedContractIds = new Set<string>();
  private hoveredContractId: string | null = null;
  private isolatedContractIds: Set<string> | null = null;
  private showTrucks = true;
  private lastTime = performance.now();

  constructor() {
    const ambient = new THREE.AmbientLight(0xffffff, 1.48);
    this.scene.add(ambient);

    const sun = new THREE.DirectionalLight(0xfff7e8, 1.5);
    sun.position.set(0.65, -0.75, 1.3).normalize();
    this.scene.add(sun);

    const fill = new THREE.DirectionalLight(0xcbe4f0, 0.65);
    fill.position.set(-0.7, 0.5, 0.8).normalize();
    this.scene.add(fill);

    this.scene.add(this.sceneryGroup);
    this.scene.add(this.officeGroup);
    this.scene.add(this.truckGroup);

    // Populate scenic ridge trees once
    for (const lngLat of SCENIC_TREE_CLUSTERS) {
      const merc = maplibregl.MercatorCoordinate.fromLngLat(lngLat, 0);
      const tree = createDioramaTreeCluster();
      tree.position.set(merc.x, merc.y, 0);
      const s = merc.meterInMercatorCoordinateUnits() * 4600;
      tree.scale.set(s, s, s);
      this.sceneryGroup.add(tree);
      this.treeEntries.push({ lngLat, group: tree });
    }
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
  }

  setIsolatedContractIds(ids: string[] | null): void {
    this.isolatedContractIds = ids && ids.length > 0 ? new Set(ids) : null;
  }

  setShowTrucks(show: boolean): void {
    this.showTrucks = show;
    this.truckGroup.visible = show;
    this.map?.triggerRepaint();
  }

  hitTestTrucks(screenX: number, screenY: number): HitTruckInfo[] {
    if (!this.map || !this.showTrucks) return [];
    const hits: { dist: number; anim: TruckAnim }[] = [];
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
        hits.push({ dist, anim });
      }
    }
    hits.sort((a, b) => a.dist - b.dist);
    const seen = new Set<string>();
    const unique: HitTruckInfo[] = [];
    for (const { anim } of hits) {
      if (seen.has(anim.contractId)) continue;
      seen.add(anim.contractId);
      unique.push({
        contractId: anim.contractId,
        routeId: anim.routeId,
        routeName: anim.routeName,
        contractNumber: anim.contractNumber,
      });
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
    this.officeEntries = [];
    this.truckAnims = [];

    for (const office of postOffices) {
      const merc = maplibregl.MercatorCoordinate.fromLngLat(
        [office.longitude, office.latitude],
        0
      );
      const model = createPostOfficeModel();
      model.position.set(merc.x, merc.y, 0.000002);
      const baseScale = merc.meterInMercatorCoordinateUnits() * 4400;
      model.scale.set(baseScale, baseScale, baseScale);
      this.officeGroup.add(model);
      this.officeEntries.push({ office, group: model });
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
          mesh,
        });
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
    const dt = Math.min(0.1, (now - this.lastTime) / 1000);
    this.lastTime = now;

    const zoom = this.map.getZoom();
    const zoomFactor = Math.max(0.08, Math.min(2.2, Math.pow(2, 7.1 - zoom)));

    for (const t of this.treeEntries) {
      const merc = maplibregl.MercatorCoordinate.fromLngLat(t.lngLat, 0);
      const s = merc.meterInMercatorCoordinateUnits() * 3600 * zoomFactor;
      t.group.scale.set(s, s, s);
    }

    for (const entry of this.officeEntries) {
      const merc = maplibregl.MercatorCoordinate.fromLngLat(
        [entry.office.longitude, entry.office.latitude],
        0
      );
      const s = merc.meterInMercatorCoordinateUnits() * 3400 * zoomFactor;
      entry.group.scale.set(s, s, s);
    }

    if (this.showTrucks) {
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

        const isFocus =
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
          (isFocus ? 1.22 : 1.0);

        const liftZ = isFocus ? 0.000022 : 0.000008;
        anim.mesh.position.set(x, y, liftZ);
        anim.mesh.scale.set(truckScale, truckScale, truckScale);
        anim.mesh.rotation.z = Math.atan2(-dx, dy);
      }
    }

    this.camera.projectionMatrix = new THREE.Matrix4().fromArray(
      Array.from(matrix)
    );
    this.renderer.resetState();
    this.renderer.render(this.scene, this.camera);
    if (this.showTrucks) {
      this.map.triggerRepaint();
    }
  }
}
