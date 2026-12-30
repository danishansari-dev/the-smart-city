import * as THREE from 'three';
import type {
  CarGroupEntry,
  ColliderBox,
  EnvScatterRefs,
  GisState,
  LivingState,
  TeleportSpot,
  TimeModeKey,
} from './types';

export const urlParams = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
const gisParam = urlParams.get('gis');

export const ENABLE_GIS = gisParam !== '0' && gisParam !== 'false';
export const GIS_MODE: 'auto' | 'lod1' | 'lod2' =
  gisParam === 'lod1' ? 'lod1' : gisParam === 'lod2' ? 'lod2' : 'auto';
export const ENABLE_DEBUG = urlParams.has('debug');
export const USE_HERO_OPT = false;
export const HERO_GLB_URL = './cybercity.glb';

/**
 * Safe ?tileBase= override (default: 'tiles/') — allows local CORS / R2 testing with zero code changes.
 */
export function resolveTileBase(raw: string | null): string {
  if (!raw) return 'tiles/';
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const u = new URL(trimmed);
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        const p = u.pathname.endsWith('/') ? u.pathname : `${u.pathname}/`;
        return `${u.origin}${p}`;
      }
    } catch {
      /* fall through */
    }
  } else if (/^[a-zA-Z0-9._/-]+$/.test(trimmed) && !trimmed.includes('..')) {
    return trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
  }
  console.warn('[GIS] Rejected unsafe tileBase, falling back to tiles/');
  return 'tiles/';
}

export const TILE_BASE = resolveTileBase(urlParams.get('tileBase'));
export const SKY_SCALE = ENABLE_GIS ? 6.5 : 1.0;

export const timeOrder: TimeModeKey[] = [
  'sunset',
  'morning',
  'day',
  'night',
  'cyberpunk',
  'emerald',
  'rain',
];

export const runtime = {
  timeIdx: 0,
  snapCamNextFrame: true,
  controlsVisible: true,
  skylineHiddenCount: 0,
  metroOffset: 0,
  gisGroundMat: null as THREE.MeshBasicMaterial | null,
  gisGroundHorizonU: { value: new THREE.Color(0xb27670) },
  gisMatBundle: null as Record<string, any> | null,
  dragging: false,
  dragButton: 0,
  downX: 0,
  downY: 0,
  lastX: 0,
  lastY: 0,
  clock: new THREE.Clock(),
};

export const upgradedGlassMats: THREE.MeshStandardMaterial[] = [];
export const accentLightMats: THREE.MeshStandardMaterial[] = [];
export const clickableMeshes: THREE.Object3D[] = [];
export const metroGroup = new THREE.Group();
export const carGroups: CarGroupEntry[] = [];
export const colliders: ColliderBox[] = [];
export const gisLandmarkProxies: THREE.Mesh[] = [];
export const keys: Record<string, boolean> = {};

// Player physics & camera state (unobstructed street/sidewalk sightlines!)
export const teleports: Record<string, TeleportSpot> = {
  gate:    { pos: [11, 0.24, 15.2], yaw: 0, pitch: -0.04 },
  amphi:   { pos: [11, 0.25, 8.8],  yaw: 0, pitch: -0.06 },
  shops:   { pos: [-1.2, 0.25, 8.5], yaw: 0.48, pitch: -0.04 },
  road:    { pos: [-14, 0.20, 16.9], yaw: -1.32, pitch: -0.02 },
  metro:   { pos: [33.2, 0.20, 16.9], yaw: Math.PI, pitch: 0.16 },
  gateway: { pos: [-38, 0.20, 16.8], yaw: -0.24, pitch: 0.28 },
};

export const state = {
  pos: new THREE.Vector3(...teleports.gate.pos),
  velX: 0,
  velY: 0,
  velZ: 0,
  yaw: 0, // 0 = looking north (-Z) into CyberHub!
  pitch: -0.14,
  targetYaw: 0,
  targetPitch: -0.14,
  mouseIdleSec: 99,
  driveYawOffset: 0,
  drivePitchOffset: 0,
  driveCamIdleSec: 99,
  camDist: 4.4,
  firstPerson: false,
  planeMode: false,
  driveMode: false,
  planeSpeed: 16.0,
  planeThrottle: 16.0,
  planeYawRate: 0.0,
  planeClimbRate: 0.0,
  planeBank: 0.0,
  planePitch: 0.0,
  planeCamY: null as number | null,
  onGround: true,
  coyoteTimer: 0,
  jumpBufferTimer: 0,
  walkPhase: 0,
  charYaw: 0,
};

// Living-World Iteration 1+2+3 shared state (zero per-frame allocations!)
export const livingState: LivingState = {
  uTime: { value: 0 },
  uWindAmp: { value: 1.0 },
  uWetness: { value: 0.0 },
  uLeafRimColor: { value: new THREE.Color(0xffcfa0) },
  uSunDir: { value: new THREE.Vector3(-0.6, 0.5, 0.6).normalize() },
  sidewalkMats: [],
  stationStructMats: [],
  stationGlassMats: [],
  stringBulbMats: [],
  carConeMat: null,
  carConeMesh: null,
  carHazardMesh: null,
  carShadowMesh: null,
  metroBeamMat: null,
  metroBeamMesh: null,
  distHeadMat: null,
  distHeadMesh: null,
  distTailMesh: null,
  distCars: [],
  distTrains: [],
  distTrainMesh: null,
  distTrainMat: null,
  distTrainLampMesh: null,
  metroPos: 0,
  metroVel: 14,
  metroDwell: 0,
  metroDir: 1,
  metroChimed: false,
  squashY: 1.0,
  squashVel: 0.0,
  camDipY: 0.0,
  prevVy: 0.0,
  sprintDustTimer: 0.0,
  contrailTimer: 0.0,
  contrailIdx: 0,
  dustIdx: 0,
};

export const gisState: GisState = {
  mode: GIS_MODE,
  tileBase: TILE_BASE,
  root: null,
  loader: null,
  tiles: [],
  metaByTile: new Map(),
  buildingMeshes: [],
  inFlight: 0,
  lastTick: 0,
  l1Count: 0,
  l2Count: 0,
  pendingCount: 0,
};

export const envScatterRefs: EnvScatterRefs = {
  canopyMat: null,
  trunkMat: null,
  bulbMat: null,
  poolMesh: null,
  poolMat: null,
  beaconMesh: null,
  beacons: [],
  beaconDummy: new THREE.Object3D(),
  signPanelMat: null,
};
