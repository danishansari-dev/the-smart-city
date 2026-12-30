import * as THREE from 'three';
import type { CarGroupEntry, ColliderBox, TableCollider } from '../state/types';
import { loadRapier, type RapierModule } from './rapierLoader';
import { createIndianVehicle } from '../living/vehicleKit';
import { buildCitySedanEntry } from '../living/cityTraffic3D';
import { instantiateVehicleModel, loadVehicleGlb } from '../living/vehicleModels';
import {
  type VehicleSkin,
  cycleVehicleSkinId,
  getPooledPaintMaterial,
  getVehicleSkin,
  getVehicleSkinByHex,
} from '../living/vehicleSkins';
import { getKinematicCarY, isKinematicCarActive } from '../living/trafficMath';

export type DriveVehicleKind = 'suv' | 'auto' | 'bus' | 'bike';

export type DriveVisualKind =
  | 'suv'
  | 'auto'
  | 'bus'
  | 'bike'
  | 'sedan'
  | 'hero_blender'
  | 'sports_coupe'
  | 'concept_coupe'
  | 'auto_rickshaw'
  | 'sport_bike';

export interface DriveVisualDesc {
  visualKind: DriveVisualKind;
  label: string;
  paintHex?: number;
  /** Optional Vice City skin ID for instant [L] paint/livery cycling */
  skinId?: string;
  /** Original Blender hero car group cloned so [F] spawns the exact visible mesh */
  cloneSource?: THREE.Object3D;
  /** Heading direction of cloneSource (+1 eastbound +X, -1 westbound -X) */
  cloneDir?: number;
  /** Bounding half-size hints for light cones & collision consistency */
  halfLen?: number;
  halfWid?: number;
}

export interface DriveWheelSpec {
  id: number;
  conn: { x: number; y: number; z: number };
  radius: number;
  steer: boolean;
  drive: boolean;
  restLen: number;
  stiffness: number;
  travel: number;
}

export interface DriveSpec {
  kind: DriveVehicleKind;
  mass: number;
  halfExtents: { x: number; y: number; z: number };
  comOffsetY: number;
  maxSpeedMs: number;
  engineForce: number;
  brakeForce: number;
  maxSteerLow: number;
  maxSteerHigh: number;
  sideFriction: number;
  handbrakeFriction: number;
  wheels: DriveWheelSpec[];
}

export const DRIVE_SPECS: Record<DriveVehicleKind, DriveSpec> = {
  suv: {
    kind: 'suv',
    mass: 1350,
    halfExtents: { x: 0.94, y: 0.56, z: 2.15 },
    comOffsetY: -0.35,
    maxSpeedMs: 29.0, // ~105 km/h
    engineForce: 3400,
    brakeForce: 82,
    maxSteerLow: 0.52,
    maxSteerHigh: 0.16,
    sideFriction: 1.75,
    handbrakeFriction: 0.65,
    wheels: [
      { id: 0, conn: { x: -0.88, y: -0.08, z:  1.36 }, radius: 0.36, steer: true,  drive: false, restLen: 0.36, stiffness: 34, travel: 0.24 },
      { id: 1, conn: { x:  0.88, y: -0.08, z:  1.36 }, radius: 0.36, steer: true,  drive: false, restLen: 0.36, stiffness: 34, travel: 0.24 },
      { id: 2, conn: { x: -0.88, y: -0.08, z: -1.34 }, radius: 0.36, steer: false, drive: true,  restLen: 0.36, stiffness: 34, travel: 0.24 },
      { id: 3, conn: { x:  0.88, y: -0.08, z: -1.34 }, radius: 0.36, steer: false, drive: true,  restLen: 0.36, stiffness: 34, travel: 0.24 },
    ],
  },
  auto: {
    kind: 'auto',
    mass: 420,
    halfExtents: { x: 0.64, y: 0.58, z: 1.32 },
    comOffsetY: -0.28,
    maxSpeedMs: 15.3, // ~55 km/h
    engineForce: 1150,
    brakeForce: 40,
    maxSteerLow: 0.68,
    maxSteerHigh: 0.22,
    sideFriction: 1.55,
    handbrakeFriction: 0.75,
    wheels: [
      { id: 0, conn: { x:  0.00, y: -0.14, z:  1.05 }, radius: 0.24, steer: true,  drive: false, restLen: 0.28, stiffness: 28, travel: 0.18 },
      { id: 1, conn: { x: -0.58, y: -0.14, z: -0.88 }, radius: 0.24, steer: false, drive: true,  restLen: 0.28, stiffness: 28, travel: 0.18 },
      { id: 2, conn: { x:  0.58, y: -0.14, z: -0.88 }, radius: 0.24, steer: false, drive: true,  restLen: 0.28, stiffness: 28, travel: 0.18 },
    ],
  },
  bus: {
    kind: 'bus',
    mass: 8600,
    halfExtents: { x: 1.22, y: 1.05, z: 4.55 },
    comOffsetY: -0.55,
    maxSpeedMs: 20.5, // ~74 km/h
    engineForce: 19500,
    brakeForce: 420,
    maxSteerLow: 0.42,
    maxSteerHigh: 0.14,
    sideFriction: 2.0,
    handbrakeFriction: 0.9,
    wheels: [
      { id: 0, conn: { x: -1.12, y: -0.10, z:  2.95 }, radius: 0.46, steer: true,  drive: false, restLen: 0.42, stiffness: 46, travel: 0.24 },
      { id: 1, conn: { x:  1.12, y: -0.10, z:  2.95 }, radius: 0.46, steer: true,  drive: false, restLen: 0.42, stiffness: 46, travel: 0.24 },
      { id: 2, conn: { x: -1.12, y: -0.10, z: -3.10 }, radius: 0.46, steer: false, drive: true,  restLen: 0.42, stiffness: 46, travel: 0.24 },
      { id: 3, conn: { x:  1.12, y: -0.10, z: -3.10 }, radius: 0.46, steer: false, drive: true,  restLen: 0.42, stiffness: 46, travel: 0.24 },
    ],
  },
  bike: {
    kind: 'bike',
    mass: 260,
    halfExtents: { x: 0.46, y: 0.42, z: 0.96 },
    comOffsetY: -0.46,
    maxSpeedMs: 32.0, // ~115 km/h
    engineForce: 440,
    brakeForce: 26,
    maxSteerLow: 0.50,
    maxSteerHigh: 0.18,
    sideFriction: 2.0,
    handbrakeFriction: 0.80,
    // Low-CoM narrow 4-contact stabilizer keeps the arcade bike planted under full throttle without wheelies
    wheels: [
      { id: 0, conn: { x: -0.46, y: -0.14, z:  0.90 }, radius: 0.30, steer: true,  drive: false, restLen: 0.28, stiffness: 36, travel: 0.16 },
      { id: 1, conn: { x:  0.46, y: -0.14, z:  0.90 }, radius: 0.30, steer: true,  drive: false, restLen: 0.28, stiffness: 36, travel: 0.16 },
      { id: 2, conn: { x: -0.46, y: -0.14, z: -0.90 }, radius: 0.30, steer: false, drive: true,  restLen: 0.28, stiffness: 36, travel: 0.16 },
      { id: 3, conn: { x:  0.46, y: -0.14, z: -0.90 }, radius: 0.30, steer: false, drive: true,  restLen: 0.28, stiffness: 36, travel: 0.16 },
    ],
  },
};

export interface DriveControlsInput {
  throttle: number; // -1 (reverse/brake) .. +1 (forward)
  steer: number;    // -1 (right) .. +1 (left)
  handbrake: boolean;
  turbo: boolean;
}

export interface HeadlessDriveRig {
  kind: DriveVehicleKind;
  spec: DriveSpec;
  world: any;
  chassis: any;
  controller: any;
  reset: (x: number, y: number, z: number, yawRad?: number) => void;
  step: (dt: number, input: DriveControlsInput) => { speedMs: number; kmh: number; isDrifting: boolean; impactDv: number };
}

/**
 * Creates a standalone deterministic Rapier3D DynamicRayCastVehicleController rig
 * shared between the live browser Drive Mode and Node headless Vitest tests.
 */
export function createHeadlessDriveRig(
  R: RapierModule,
  world: any,
  kind: DriveVehicleKind,
  spawnX: number,
  spawnY: number,
  spawnZ: number,
  yawRad = Math.PI / 2,
): HeadlessDriveRig {
  const spec = DRIVE_SPECS[kind];
  const halfYaw = yawRad * 0.5;
  const rbDesc = R.RigidBodyDesc.dynamic()
    .setTranslation(spawnX, spawnY, spawnZ)
    .setRotation({ x: 0, y: Math.sin(halfYaw), z: 0, w: Math.cos(halfYaw) })
    .setLinearDamping(0.12)
    .setAngularDamping(1.65)
    .setCanSleep(false);
  // Keep arcade sportbike upright (allow Y yaw steering only; block pitch backflips & roll tip-overs!)
  if (kind === 'bike') {
    rbDesc.enabledRotations(false, true, false);
  }

  const chassis = world.createRigidBody(rbDesc);
  const colDesc = R.ColliderDesc.cuboid(spec.halfExtents.x, spec.halfExtents.y, spec.halfExtents.z)
    .setTranslation(0, -spec.comOffsetY * 0.25, 0)
    .setMass(spec.mass)
    .setFriction(0.6)
    .setRestitution(0.05);
  world.createCollider(colDesc, chassis);

  const controller = world.createVehicleController(chassis);
  // Three.js convention: +Y up (axis 1), +Z forward (axis 2) — Rapier 0.21 exposes this as a property setter
  controller.setIndexForwardAxis = 2;

  for (const w of spec.wheels) {
    controller.addWheel(
      w.conn,
      { x: 0, y: -1, z: 0 },
      { x: -1, y: 0, z: 0 },
      w.restLen,
      w.radius,
    );
    controller.setWheelSuspensionStiffness(w.id, w.stiffness);
    controller.setWheelSuspensionCompression(w.id, 3.8);
    controller.setWheelSuspensionRelaxation(w.id, 4.6);
    controller.setWheelMaxSuspensionTravel(w.id, w.travel);
    controller.setWheelMaxSuspensionForce(w.id, spec.mass * 24);
    controller.setWheelFrictionSlip(w.id, 1.9);
    controller.setWheelSideFrictionStiffness(w.id, spec.sideFriction);
  }

  let prevSpeed = 0;

  const reset = (x: number, y: number, z: number, yaw = Math.PI / 2) => {
    const hy = yaw * 0.5;
    chassis.setTranslation({ x, y, z }, true);
    chassis.setRotation({ x: 0, y: Math.sin(hy), z: 0, w: Math.cos(hy) }, true);
    chassis.setLinvel({ x: 0, y: 0, z: 0 }, true);
    chassis.setAngvel({ x: 0, y: 0, z: 0 }, true);
    prevSpeed = 0;
  };

  const step = (dt: number, input: DriveControlsInput) => {
    const speedSigned = Number(controller.currentVehicleSpeed() || 0);
    const absSpeed = Math.abs(speedSigned);
    const speedT = Math.min(1, absSpeed / spec.maxSpeedMs);

    // Speed-tapered steering angle prevents high-speed flip/spin-out on keyboard taps
    const maxSteer = spec.maxSteerLow + (spec.maxSteerHigh - spec.maxSteerLow) * speedT;
    const steerAngle = THREE.MathUtils.clamp(input.steer, -1, 1) * maxSteer;

    // Gentle soft drag limit near top speed
    const forceScale = input.turbo ? 1.25 : 1.0;
    const overCap = absSpeed >= spec.maxSpeedMs * (input.turbo ? 1.12 : 1.0);
    const wantBrake =
      input.handbrake ||
      (input.throttle < -0.1 && speedSigned > 1.2) ||
      (input.throttle > 0.1 && speedSigned < -1.2);
    const engine = wantBrake || overCap ? 0 : input.throttle * spec.engineForce * forceScale;
    const brake = input.handbrake ? spec.brakeForce * 1.65 : wantBrake ? spec.brakeForce * 1.15 : 0;

    for (const w of spec.wheels) {
      if (w.steer) controller.setWheelSteering(w.id, steerAngle);
      if (w.drive) {
        controller.setWheelEngineForce(w.id, engine);
      } else {
        controller.setWheelEngineForce(w.id, 0);
      }
      controller.setWheelBrake(w.id, brake);
      controller.setWheelSideFrictionStiffness(
        w.id,
        input.handbrake && !w.steer ? spec.handbrakeFriction : spec.sideFriction,
      );
    }

    controller.updateVehicle(dt);
    world.step();

    const newSpeed = Math.abs(Number(controller.currentVehicleSpeed() || 0));
    const impactDv = Math.max(0, prevSpeed - newSpeed);
    prevSpeed = newSpeed;

    return {
      speedMs: Number(controller.currentVehicleSpeed() || 0),
      kmh: Math.round(newSpeed * 3.6),
      isDrifting: input.handbrake && newSpeed > 6.9,
      impactDv,
    };
  };

  return { kind, spec, world, chassis, controller, reset, step };
}

/** Centered cleanly between NH-48 eastbound dashed lines (Z=35.8 and Z=39.5) from cybercity.glb */
export const DRIVE_SPAWN_LANE_Z = 37.65;
export const DRIVE_SPAWN_X = -8;

export class DriveModeController {
  private R: RapierModule | null = null;
  private world: any = null;
  private rig: HeadlessDriveRig | null = null;
  private aiBodies: Array<{ car: CarGroupEntry; body: any }> = [];
  private visualRoot = new THREE.Group();
  private visualEntry: CarGroupEntry | null = null;
  private activePaintMeshes: THREE.Mesh[] = [];
  private activeGlbWheels: Array<{ node: THREE.Object3D; isFront: boolean; radius: number }> = [];
  private steerPivots: Array<{ pivot: THREE.Group; baseY: number; isFront: boolean; restLen: number }> = [];
  private skidMesh: THREE.InstancedMesh | null = null;
  private skidIdx = 0;
  private skidTimer = 0;
  private skidDummy = new THREE.Object3D();
  private playerCone: THREE.Mesh | null = null;
  private accumulator = 0;
  private smoothSteer = 0;
  private ready = false;
  private loading = false;
  private activeKind: DriveVehicleKind = 'suv';
  private activeVisual: DriveVisualDesc = {
    visualKind: 'sports_coupe',
    label: 'Miami Coral Sports Coupe',
    paintHex: 0xfb4f78,
    skinId: 'miami_coral',
    halfLen: 2.25,
    halfWid: 0.96,
  };
  private scene: THREE.Scene;

  public kmh = 0;
  public isDrifting = false;
  public isBraking = false;
  public isFlipped = false;
  public steerAngle = 0;
  public impactDv = 0;
  public headingYaw = Math.PI / 2;
  public position = new THREE.Vector3(DRIVE_SPAWN_X, 1.0, DRIVE_SPAWN_LANE_Z);
  public speedMs = 0;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.visualRoot.visible = false;
    this.visualRoot.name = 'PlayerDriveVehicle';
    this.scene.add(this.visualRoot);

    // Pooled ring buffer of 120 drift rubber skidmark quad decals (+1 InstancedMesh call, 0 KB assets)
    const sg = new THREE.PlaneGeometry(0.32, 1.15);
    sg.rotateX(-Math.PI / 2);
    const sm = new THREE.MeshBasicMaterial({
      color: 0x0b0d12,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5,
    });
    const skid = new THREE.InstancedMesh(sg, sm, 120);
    skid.name = 'DriveSkidmarks';
    skid.frustumCulled = false;
    this.skidDummy.position.set(0, -99, 0);
    this.skidDummy.scale.setScalar(0.001);
    this.skidDummy.updateMatrix();
    for (let i = 0; i < 120; i++) skid.setMatrixAt(i, this.skidDummy.matrix);
    skid.instanceMatrix.needsUpdate = true;
    this.skidMesh = skid;
    this.scene.add(skid);
  }

  public isReady(): boolean {
    return this.ready;
  }

  public isLoading(): boolean {
    return this.loading;
  }

  public getKind(): DriveVehicleKind {
    return this.activeKind;
  }

  /**
   * Returns the display label matching the exact vehicle the player entered (e.g. "Red Sports Coupe").
   */
  public getVisualLabel(): string {
    return this.activeVisual.label;
  }

  /**
   * Returns the active visual descriptor so parked re-entry preserves exact vehicle identity.
   */
  public getVisualDesc(): DriveVisualDesc {
    return { ...this.activeVisual };
  }

  /**
   * Returns half-length / half-width / single-lamp flags for the active driven vehicle light rig.
   */
  public getActiveHalfExtents(): { halfLen: number; halfWid: number; singleLamp: boolean } {
    const spec = DRIVE_SPECS[this.activeKind];
    return {
      halfLen: this.activeVisual.halfLen ?? spec.halfExtents.z,
      halfWid: this.activeVisual.halfWid ?? spec.halfExtents.x,
      singleLamp: this.activeKind === 'auto' || this.activeKind === 'bike',
    };
  }

  /**
   * Returns the active Vice City paint/livery skin applied to the player's driven vehicle.
   */
  public getActiveSkin(): VehicleSkin {
    return this.activeVisual.skinId
      ? getVehicleSkin(this.activeVisual.skinId)
      : getVehicleSkinByHex(this.activeVisual.paintHex);
  }

  /**
   * Cycles to the next Vice City paint/livery skin instantaneously with zero reload.
   * @returns Newly applied VehicleSkin
   */
  public cycleActiveSkin(step = 1): VehicleSkin {
    const curId = this.getActiveSkin().id;
    const nextSkin = getVehicleSkin(cycleVehicleSkinId(curId, step));
    this.activeVisual.skinId = nextSkin.id;
    this.activeVisual.paintHex = nextSkin.hex;
    const useMap =
      nextSkin.livery !== 'solid' &&
      (this.activeVisual.visualKind === 'sports_coupe' || this.activeVisual.visualKind === 'concept_coupe');
    const mat = getPooledPaintMaterial(nextSkin, { useLiveryMap: useMap });
    for (const m of this.activePaintMeshes) {
      m.material = mat;
    }
    const baseNoun = this.activeVisual.visualKind === 'sports_coupe'
      ? 'Sports Coupe'
      : this.activeVisual.visualKind === 'concept_coupe'
        ? 'Concept GT'
        : this.activeVisual.visualKind === 'sport_bike' || this.activeVisual.visualKind === 'bike'
          ? 'Sport Bike'
          : this.activeVisual.visualKind === 'auto' || this.activeVisual.visualKind === 'auto_rickshaw'
            ? 'Auto-Rickshaw'
            : this.activeVisual.visualKind === 'bus'
              ? 'City Bus'
              : this.activeVisual.visualKind === 'suv'
                ? 'SUV'
                : 'Sedan';
    this.activeVisual.label = `${nextSkin.name} ${baseNoun}`;
    return nextSkin;
  }

  public async ensureInitialized(
    colliders: ColliderBox[],
    tableColliders: TableCollider[],
    carGroups: CarGroupEntry[],
  ): Promise<void> {
    if (this.ready) return;
    if (this.loading) {
      while (this.loading) await new Promise((r) => setTimeout(r, 40));
      return;
    }
    this.loading = true;
    try {
      const R = await loadRapier();
      this.R = R;
      this.world = new R.World({ x: 0, y: -9.81, z: 0 });

      // Wide ground slab covering the entire 12 km² road network
      const groundBody = this.world.createRigidBody(R.RigidBodyDesc.fixed());
      this.world.createCollider(
        R.ColliderDesc.cuboid(2000, 0.5, 2000).setTranslation(0, -0.5, 0).setFriction(0.95),
        groundBody,
      );

      // Register existing hero building AABBs (bounded cleanly < 250 active static bodies)
      let staticCount = 0;
      for (const c of colliders) {
        if (staticCount >= 180) break;
        const hx = Math.max(0.4, (c.maxX - c.minX) * 0.5);
        const hz = Math.max(0.4, (c.maxZ - c.minZ) * 0.5);
        const hy = Math.max(2.0, ((c.maxY ?? 24) - (c.minY ?? 0)) * 0.5);
        const cx = (c.minX + c.maxX) * 0.5;
        const cz = (c.minZ + c.maxZ) * 0.5;
        const cy = (c.minY ?? 0) + hy;
        this.world.createCollider(
          R.ColliderDesc.cuboid(hx, hy, hz).setTranslation(cx, cy, cz),
          groundBody,
        );
        staticCount++;
      }
      for (const tc of tableColliders) {
        this.world.createCollider(
          R.ColliderDesc.cylinder(0.65, tc.r * 0.9).setTranslation(tc.x, 0.65, tc.z),
          groundBody,
        );
      }

      // Register NH-48 AI vehicles as kinematic position-based bodies for real bump physics
      this.aiBodies = carGroups.map((car) => {
        // Park hidden/hijacked cars out-of-bounds so they never trap the player's spawned chassis
        const active = isKinematicCarActive(car.group.visible);
        const bx = active ? car.homeX + car.group.position.x : 0;
        const bz = active ? car.laneZ : 0;
        const rb = this.world.createRigidBody(
          R.RigidBodyDesc.kinematicPositionBased().setTranslation(bx, getKinematicCarY(active), bz),
        );
        this.world.createCollider(
          R.ColliderDesc.cuboid(Math.max(0.4, car.halfLen), 0.68, Math.max(0.3, car.halfWid)),
          rb,
        );
        return { car, body: rb };
      });

      this.spawnVehicle(this.activeKind, DRIVE_SPAWN_X, 1.15, DRIVE_SPAWN_LANE_Z, Math.PI / 2);
      this.ready = true;
    } finally {
      this.loading = false;
    }
  }

  public spawnVehicle(
    kind: DriveVehicleKind,
    x: number,
    y: number,
    z: number,
    yaw = Math.PI / 2,
    visual?: DriveVisualDesc,
  ): void {
    if (!this.R || !this.world) return;
    this.activeKind = kind;

    const resolved: DriveVisualDesc = visual ?? {
      visualKind: kind === 'auto' ? 'auto_rickshaw' : (kind === 'bus' ? 'bus' : (kind === 'bike' ? 'sport_bike' : 'sports_coupe')),
      label: kind === 'auto' ? 'Auto-Rickshaw' : (kind === 'bus' ? 'City Bus' : (kind === 'bike' ? 'Electric Aqua Sport Bike' : 'Miami Coral Sports Coupe')),
      paintHex: kind === 'auto' ? 0x0b7a3b : (kind === 'bus' ? 0x0f766e : (kind === 'bike' ? 0x06d6d6 : 0xfb4f78)),
      skinId: kind === 'auto' ? undefined : (kind === 'bike' ? 'vice_aqua' : 'miami_coral'),
    };
    this.activeVisual = { ...resolved };
    this.activePaintMeshes = [];
    this.activeGlbWheels = [];

    if (this.rig) {
      try { this.world.removeRigidBody(this.rig.chassis); } catch { /* noop */ }
      this.rig = null;
    }
    while (this.visualRoot.children.length > 0) {
      this.visualRoot.remove(this.visualRoot.children[0]);
    }
    this.steerPivots = [];

    this.rig = createHeadlessDriveRig(this.R, this.world, kind, x, y, z, yaw);
    const spec = DRIVE_SPECS[kind];

    const attachWheelPivots = (wheelMeshes: Array<{ mesh: THREE.Mesh; radius: number }>) => {
      this.steerPivots = [];
      wheelMeshes.forEach((wm) => {
        const parent = wm.mesh.parent;
        if (!parent) return;
        const pivot = new THREE.Group();
        pivot.position.copy(wm.mesh.position);
        wm.mesh.position.set(0, 0, 0);
        parent.add(pivot);
        pivot.add(wm.mesh);
        const isFront = pivot.position.x > 0.2;
        const restLen = spec.wheels.find((sw) => (sw.conn.z > 0) === isFront)?.restLen ?? 0.34;
        this.steerPivots.push({ pivot, baseY: pivot.position.y, isFront, restLen });
      });
    };

    if (resolved.visualKind === 'hero_blender' && resolved.cloneSource) {
      // Clone the exact approached Blender hero car so body shape, paint, and trim stay 1:1
      const cloneWrap = new THREE.Group();
      const clone = resolved.cloneSource.clone(true);
      clone.visible = true;
      clone.position.set(0, 0, 0);
      clone.rotation.set(0, 0, 0);
      clone.updateMatrixWorld(true);
      // Blender hero cars face +X when dir > 0 and -X when dir < 0; align nose to +Z
      clone.rotation.y = (resolved.cloneDir ?? 1) > 0 ? -Math.PI / 2 : Math.PI / 2;
      clone.updateMatrixWorld(true);
      const localBox = new THREE.Box3().setFromObject(clone);
      const center = localBox.getCenter(new THREE.Vector3());
      clone.position.set(-center.x, -0.52 - localBox.min.y, -center.z);
      cloneWrap.add(clone);
      this.visualRoot.add(cloneWrap);

      const headMeshes: THREE.Mesh[] = [];
      const tailMeshes: THREE.Mesh[] = [];
      clone.traverse((raw) => {
        const m = raw as THREE.Mesh;
        if (!m.isMesh) return;
        m.castShadow = true;
        m.receiveShadow = true;
        if (m.name.includes('_Lower') || m.name.includes('_Roof')) {
          this.activePaintMeshes.push(m);
        }
        if (m.name.includes('_HL_') && m.material) {
          m.material = (m.material as THREE.Material).clone();
          headMeshes.push(m);
        } else if (m.name.includes('_TL_') && m.material) {
          m.material = (m.material as THREE.Material).clone();
          tailMeshes.push(m);
        }
      });
      this.visualEntry = {
        group: cloneWrap,
        dir: 1,
        baseSpeed: spec.maxSpeedMs,
        speed: 0,
        laneZ: z,
        homeX: x,
        halfLen: resolved.halfLen ?? spec.halfExtents.z,
        halfWid: resolved.halfWid ?? spec.halfExtents.x,
        headMeshes,
        tailMeshes,
        wheelMeshes: [],
        blockedTimer: 0,
        hornCooldown: 0,
        blockedByPlayer: false,
        vehicleKind: 'hero_blender',
        paintHex: resolved.paintHex,
      };
    } else if (resolved.visualKind === 'sedan') {
      // Match the exact 320-car city traffic sedan geometry and instance palette paint hex
      const sed = buildCitySedanEntry(resolved.paintHex ?? 0xe2e8f0);
      sed.group.position.set(0, -0.52, 0);
      sed.group.rotation.y = -Math.PI / 2;
      this.visualRoot.add(sed.group);
      sed.group.traverse((raw) => {
        const m = raw as THREE.Mesh;
        if (m.isMesh && m.material && !(m.material as THREE.MeshStandardMaterial).emissive?.g) {
          const c = (m.material as THREE.MeshStandardMaterial).color?.getHex();
          if (c === (resolved.paintHex ?? 0xe2e8f0)) this.activePaintMeshes.push(m);
        }
      });
      this.visualEntry = {
        group: sed.group,
        dir: 1,
        baseSpeed: spec.maxSpeedMs,
        speed: 0,
        laneZ: z,
        homeX: x,
        halfLen: 2.15,
        halfWid: 0.91,
        headMeshes: sed.headMeshes,
        tailMeshes: sed.tailMeshes,
        wheelMeshes: [],
        blockedTimer: 0,
        hornCooldown: 0,
        blockedByPlayer: false,
        paintHex: resolved.paintHex,
      };
    } else {
      // Build exact matching procedural vehicle first (also instant fallback while any GLB loads)
      const procKind = resolved.visualKind === 'bus' || resolved.visualKind === 'bike' || resolved.visualKind === 'auto'
        ? resolved.visualKind
        : (kind === 'auto' ? 'auto' : 'suv');
      const fallbackPaint = resolved.paintHex ?? (procKind === 'auto' ? 0x0b7a3b : (procKind === 'bus' ? 0x0f766e : 0x0284c7));
      const entry = createIndianVehicle(procKind, 0, 0, 1, fallbackPaint);
      entry.group.position.set(0, -0.52, 0);
      entry.group.rotation.y = -Math.PI / 2;
      this.visualRoot.add(entry.group);
      this.visualEntry = entry;
      attachWheelPivots(entry.wheelMeshes);

      // Only swap in a GLB when the approached vehicle IS that exact GLB model (never overwrite a different car!)
      const wantGlb =
        resolved.visualKind === 'sports_coupe' ||
        resolved.visualKind === 'concept_coupe' ||
        resolved.visualKind === 'auto_rickshaw' ||
        resolved.visualKind === 'sport_bike' ||
        resolved.visualKind === 'bike'
          ? (resolved.visualKind === 'bike' ? 'sport_bike' : resolved.visualKind)
          : null;
      if (wantGlb) {
        const targetRoot = this.visualRoot;
        const fallbackGroup = entry.group;
        const requestedPaint = wantGlb === 'auto_rickshaw' ? undefined : resolved.paintHex;
        const requestedSkin = resolved.skinId
          ? getVehicleSkin(resolved.skinId)
          : (requestedPaint !== undefined ? getVehicleSkinByHex(requestedPaint) : undefined);
        void loadVehicleGlb(wantGlb).then((tpl) => {
          if (!tpl || this.visualRoot !== targetRoot) return;
          const curVk = this.activeVisual.visualKind === 'bike' ? 'sport_bike' : this.activeVisual.visualKind;
          if (curVk !== wantGlb) return;
          const prep = instantiateVehicleModel(wantGlb, tpl, requestedPaint, requestedSkin);
          prep.root.position.set(0, -0.52, 0);
          fallbackGroup.visible = false;
          targetRoot.add(prep.root);
          this.activePaintMeshes = prep.paintMeshes;
          this.activeGlbWheels = prep.wheelNodes;
          // Attach custom GLB headlight/taillight meshes for brake bloom
          this.visualEntry = {
            ...entry,
            headMeshes: prep.headMeshes,
            tailMeshes: prep.tailMeshes,
            wheelMeshes: [],
          };
        });
      }
    }

    // Legacy flat quad disabled (superseded by 4-layer GTA volumetric Fresnel rig + SpotLight)
    this.playerCone = null;

    this.accumulator = 0;
    this.smoothSteer = 0;
    this.speedMs = 0;
    this.kmh = 0;
    this.isDrifting = false;
    this.isBraking = false;
    this.impactDv = 0;
    this.isFlipped = false;

    // Immediately sync visual & cached world pose on spawn so frame 1 never reads stale car coordinates
    const halfYaw = yaw * 0.5;
    this.visualRoot.position.set(x, y, z);
    this.visualRoot.quaternion.set(0, Math.sin(halfYaw), 0, Math.cos(halfYaw));
    this.position.set(x, y, z);
    this.headingYaw = yaw;
  }

  public setVisible(v: boolean): void {
    this.visualRoot.visible = v;
  }

  /**
   * Reports whether the player's driven/parked vehicle mesh is currently visible in the scene.
   * @returns True if the vehicle is visible and can be re-entered on foot
   */
  public isVisible(): boolean {
    return this.visualRoot.visible;
  }

  /**
   * Halts linear and angular momentum cleanly when the player steps out so the parked car stays put.
   */
  public stopVehicle(): void {
    if (!this.rig) return;
    this.rig.chassis.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.rig.chassis.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.speedMs = 0;
    this.kmh = 0;
    this.isDrifting = false;
    this.isBraking = false;
  }

  public resetOnNh48(): void {
    if (!this.rig) return;
    this.rig.reset(-8, 1.15, 35.8, Math.PI / 2);
    this.smoothSteer = 0;
  }

  public toggleVehicleKind(): DriveVehicleKind {
    const order: DriveVehicleKind[] = ['suv', 'auto', 'bus', 'bike'];
    const next = order[(order.indexOf(this.activeKind) + 1) % order.length];
    this.spawnVehicle(next, this.position.x, Math.max(1.15, this.position.y + 0.4), this.position.z, this.headingYaw);
    return next;
  }

  public update(
    dt: number,
    throttle: number,
    steerInput: number,
    handbrake: boolean,
    turbo: boolean,
  ): void {
    if (!this.ready || !this.rig) return;

    const clampedDt = Math.min(dt, 0.05);
    this.smoothSteer += (steerInput - this.smoothSteer) * (1 - Math.exp(-9.5 * clampedDt));
    this.accumulator += clampedDt;

    // Sync AI NH-48 kinematic bodies before stepping; park hijacked (hidden) cars safely below ground
    for (const ab of this.aiBodies) {
      if (!isKinematicCarActive(ab.car.group.visible)) {
        ab.body.setNextKinematicTranslation({ x: 0, y: getKinematicCarY(false), z: 0 });
        continue;
      }
      const wx = ab.car.homeX + ab.car.group.position.x;
      ab.body.setNextKinematicTranslation({ x: wx, y: getKinematicCarY(true), z: ab.car.laneZ });
    }

    const FIXED_DT = 1 / 60;
    let substeps = 0;
    let lastRes = { speedMs: this.speedMs, kmh: this.kmh, isDrifting: false, impactDv: 0 };
    while (this.accumulator >= FIXED_DT && substeps < 3) {
      lastRes = this.rig.step(FIXED_DT, {
        throttle,
        steer: this.smoothSteer,
        handbrake,
        turbo,
      });
      this.accumulator -= FIXED_DT;
      substeps++;
    }

    this.speedMs = lastRes.speedMs;
    this.kmh = lastRes.kmh;
    this.isDrifting = lastRes.isDrifting;
    this.impactDv = lastRes.impactDv;

    const t = this.rig.chassis.translation();
    const q = this.rig.chassis.rotation();
    this.visualRoot.position.set(t.x, t.y, t.z);
    this.visualRoot.quaternion.set(q.x, q.y, q.z, q.w);
    this.position.set(t.x, t.y, t.z);

    // Derive world heading yaw & flipped tilt state cleanly
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(this.visualRoot.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.visualRoot.quaternion);
    this.headingYaw = Math.atan2(fwd.x, fwd.z);
    this.isFlipped = up.y < 0.42; // > ~65 deg roll/pitch tilt triggers "Press R to flip" prompt

    // Sync wheel steering pivots, suspension spring bounce, brake/reverse lights & drift skidmarks
    const spec = DRIVE_SPECS[this.activeKind];
    const speedT = Math.min(1, Math.abs(this.speedMs) / spec.maxSpeedMs);
    const maxSteer = spec.maxSteerLow + (spec.maxSteerHigh - spec.maxSteerLow) * speedT;
    this.steerAngle = this.smoothSteer * maxSteer;

    this.steerPivots.forEach((sp, wi) => {
      if (sp.isFront) {
        sp.pivot.rotation.y = this.steerAngle;
      }
      const wLen = Number(this.rig!.controller.wheelSuspensionLength(Math.min(wi, spec.wheels.length - 1)));
      if (Number.isFinite(wLen)) {
        const bounce = THREE.MathUtils.clamp((sp.restLen - wLen) * 0.65, -0.14, 0.16);
        sp.pivot.position.y = sp.baseY + bounce;
      }
    });

    // Stamp dark rubber skidmarks under rear wheels while drifting > 18 km/h
    const wantSkid = handbrake && this.kmh > 18 && up.y > 0.7;
    this.isDrifting = wantSkid || this.isDrifting;
    if (wantSkid && this.skidMesh) {
      this.skidTimer += clampedDt;
      if (this.skidTimer >= 0.045) {
        this.skidTimer = 0;
        const rx = Math.cos(this.headingYaw);
        const rz = -Math.sin(this.headingYaw);
        const backOff = this.activeKind === 'auto' ? -0.85 : (this.activeKind === 'bus' ? -3.05 : (this.activeKind === 'bike' ? -0.68 : -1.32));
        const trackHalf = this.activeKind === 'auto' ? 0.56 : (this.activeKind === 'bus' ? 1.12 : (this.activeKind === 'bike' ? 0.14 : 0.86));
        for (const side of [-1, 1]) {
          this.skidDummy.position.set(
            t.x + Math.sin(this.headingYaw) * backOff + rx * side * trackHalf,
            0.035,
            t.z + Math.cos(this.headingYaw) * backOff + rz * side * trackHalf,
          );
          this.skidDummy.rotation.set(0, this.headingYaw, 0);
          this.skidDummy.scale.set(1, 1, 1);
          this.skidDummy.updateMatrix();
          this.skidMesh.setMatrixAt(this.skidIdx % 120, this.skidDummy.matrix);
          this.skidIdx++;
        }
        this.skidMesh.instanceMatrix.needsUpdate = true;
      }
    }

    // Spin visual wheels upright & drive brake/reverse taillight states
    const dDist = this.speedMs * clampedDt;
    if (this.activeGlbWheels.length > 0) {
      for (const gw of this.activeGlbWheels) {
        // GLB vehicle noses point +Z -> wheel axle is local X
        gw.node.rotateX(dDist / Math.max(0.22, gw.radius));
      }
    }
    if (this.visualEntry) {
      for (const wm of this.visualEntry.wheelMeshes) {
        wm.mesh.rotateY(-dDist / wm.radius);
      }
      const braking = handbrake || (throttle < -0.1 && this.speedMs > 1.0);
      this.isBraking = braking;
      const reversing = throttle < -0.1 && this.speedMs < -0.25;
      for (const tm of this.visualEntry.tailMeshes) {
        const mat = tm.material as THREE.MeshStandardMaterial | undefined;
        if (mat && 'emissiveIntensity' in mat) {
          mat.emissive.setHex(reversing ? 0xf8fafc : 0xff180c);
          mat.emissiveIntensity = braking ? 5.8 : (reversing ? 3.5 : 2.2);
        }
      }
    }
    if (this.playerCone) {
      this.playerCone.visible = this.visualRoot.visible;
    }
  }
}
