import type * as THREE from 'three';

export type TimeModeKey =
  | 'sunset'
  | 'morning'
  | 'day'
  | 'night'
  | 'cyberpunk'
  | 'emerald'
  | 'rain';

export interface SkyDiscConfig {
  colA: string;
  colB: string;
  y: number;
  size: number;
  striped: boolean;
}

export interface TimeModeConfig {
  label: string;
  top: number;
  mid: number;
  horizon: number;
  fog: number;
  fogDensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiInt: number;
  sunCol: number;
  sunInt: number;
  fillInt: number;
  envInt: number;
  exposure: number;
  bloom: number;
  winEmit: number;
  winTint: number;
  stripEmit: number;
  stars: number;
  dust: number;
  dustOp: number;
  clouds: number;
  rain: boolean;
  disc: SkyDiscConfig;
}

export interface ColliderBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minY?: number;
  maxY?: number;
}

export interface TableCollider {
  x: number;
  z: number;
  r: number;
}

export interface WheelRef {
  mesh: THREE.Mesh;
  radius: number;
}

export interface CarGroupEntry {
  group: THREE.Group;
  dir: number;
  baseSpeed: number;
  speed: number;
  laneZ: number;
  homeX: number;
  halfLen: number;
  halfWid: number;
  headMeshes: THREE.Mesh[];
  tailMeshes: THREE.Mesh[];
  wheelMeshes: WheelRef[];
  blockedTimer: number;
  hornCooldown: number;
  blockedByPlayer: boolean;
  localFwd?: boolean;
  hornProfile?: 'auto' | 'bus' | 'bike' | 'car';
  /** Exact visual archetype so [F] entry spawns the same car the player approached */
  vehicleKind?: 'auto' | 'bus' | 'bike' | 'suv' | 'sedan' | 'sports_coupe' | 'concept_coupe' | 'auto_rickshaw' | 'sport_bike' | 'hero_blender';
  /** Exact body paint hex captured when the vehicle is spawned */
  paintHex?: number;
  /** Optional Vice City skin ID */
  skinId?: string;
  /** Optional glTF wheel nodes (+Z forward, axle = local X) for spinning GLB vehicles */
  glbWheelNodes?: Array<{ node: THREE.Object3D; isFront: boolean; radius: number }>;
}

export interface StationStructEntry {
  mat: THREE.MeshStandardMaterial;
  baseColor: THREE.Color;
}

export interface StringBulbEntry {
  mat: THREE.MeshStandardMaterial;
  phase: number;
}

export interface LivingState {
  uTime: { value: number };
  uWindAmp: { value: number };
  uWetness: { value: number };
  uLeafRimColor: { value: THREE.Color };
  uSunDir: { value: THREE.Vector3 };
  sidewalkMats: THREE.MeshStandardMaterial[];
  stationStructMats: StationStructEntry[];
  stationGlassMats: THREE.MeshStandardMaterial[];
  stringBulbMats: StringBulbEntry[];
  carConeMat: THREE.MeshBasicMaterial | null;
  carConeMesh: THREE.InstancedMesh | null;
  carHazardMesh: THREE.InstancedMesh | null;
  carShadowMesh: THREE.InstancedMesh | null;
  metroBeamMat: THREE.MeshBasicMaterial | null;
  metroBeamMesh: THREE.Mesh | null;
  distHeadMat: THREE.MeshBasicMaterial | null;
  distHeadMesh: THREE.InstancedMesh | null;
  distTailMesh: THREE.InstancedMesh | null;
  distCars: any[];
  distTrains: any[];
  distTrainMesh: THREE.InstancedMesh | null;
  distTrainMat: THREE.MeshStandardMaterial | null;
  distTrainLampMesh: THREE.InstancedMesh | null;
  metroPos: number;
  metroVel: number;
  metroDwell: number;
  metroDir: number;
  metroChimed: boolean;
  squashY: number;
  squashVel: number;
  camDipY: number;
  prevVy: number;
  sprintDustTimer: number;
  contrailTimer: number;
  contrailIdx: number;
  dustIdx: number;
}

export interface TeleportSpot {
  pos: [number, number, number];
  yaw: number;
  pitch: number;
}

export interface GisState {
  mode: 'auto' | 'lod1' | 'lod2';
  tileBase: string;
  root: THREE.Group | null;
  loader: any;
  tiles: any[];
  metaByTile: Map<string, any[]>;
  buildingMeshes: THREE.Mesh[];
  inFlight: number;
  lastTick: number;
  l1Count: number;
  l2Count: number;
  pendingCount: number;
}

export interface EnvScatterRefs {
  canopyMat: THREE.MeshStandardMaterial | null;
  trunkMat: THREE.MeshStandardMaterial | null;
  bulbMat: THREE.MeshBasicMaterial | null;
  poolMesh: THREE.InstancedMesh | null;
  poolMat: THREE.MeshBasicMaterial | null;
  beaconMesh: THREE.InstancedMesh | null;
  beaconMat?: THREE.MeshBasicMaterial | null;
  beacons: Array<[number, number, number, number]>;
  beaconDummy: THREE.Object3D;
  signPanelMat: THREE.MeshStandardMaterial | null;
}

export interface AppDebugSnapshot {
  hero: string;
  gis: {
    enabled: boolean;
    mode: string;
    tileBase: string;
    l1Count: number;
    l2Count: number;
    pendingCount: number;
    activeTiles: Array<{ id: string; lod: number; dist: number }>;
  };
  fps: number;
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
  cameraPos: [number, number, number];
  skylineHiddenCount: number;
}

declare global {
  interface Window {
    __TSC_DEBUG__?: {
      snapshot: () => AppDebugSnapshot;
      drawCallAudit?: () => unknown;
      plazaAnomalyAudit?: () => unknown;
    };
    webkitAudioContext?: typeof AudioContext;
  }
}
