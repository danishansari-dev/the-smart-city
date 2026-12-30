import * as THREE from 'three';
import { carGroups, gisState, livingState, runtime, state, timeOrder } from '../state/appState';
import { dynHeadlight, scene } from '../scene/renderer';
import { TIME_MODES } from '../scene/themes';
import { playCarHorn } from '../audio/soundEngine';
import { fxDummy, npcs } from './npcs';
import { type VehicleLightConfig, type VehicleLightRig, createVehicleLightRig } from './vehicleLights';
import { instantiateVehicleModel, loadVehicleGlb } from './vehicleModels';
import { getVehicleSkin } from './vehicleSkins';
import { getSedanPaintHex } from './cityTraffic3D';
import type { DriveVehicleKind, DriveVisualDesc, DriveVisualKind } from '../physics/driveMode';
import {
  computeDoorExitPosition,
  computeEnterableDistance,
  describePaintColor,
  getKinematicCarY,
  isBlockedByCyberHubWall,
  isKinematicCarActive,
  resolveEnterableRadius,
  shouldCityCarBrake,
} from './trafficMath';

export {
  computeDoorExitPosition,
  computeEnterableDistance,
  describePaintColor,
  getKinematicCarY,
  isBlockedByCyberHubWall,
  isKinematicCarActive,
  resolveEnterableRadius,
  shouldCityCarBrake,
};

const _tmpGisPlayer = new THREE.Vector3();
const _tmpWorldCar = new THREE.Vector3();

export interface EnterableVehicle {
  source: 'hero' | 'city' | 'parked';
  label: string;
  driveKind: DriveVehicleKind;
  visual: DriveVisualDesc;
  customGlb?: 'sports_coupe' | 'concept_coupe' | 'auto_rickshaw' | 'sport_bike';
  worldX: number;
  worldZ: number;
  yaw: number;
  distance: number;
  heroRef?: any;
  cityRef?: any;
}

export interface ParkedVehicleCandidate {
  worldX: number;
  worldZ: number;
  yaw: number;
  driveKind: DriveVehicleKind;
  visual: DriveVisualDesc;
  label: string;
}

/**
 * Resolves the latest world pose of an enterable vehicle right before spawning the Drive Mode chassis.
 * Necessary because Rapier3D WASM lazy-loading can take hundreds of milliseconds while AI cars keep moving.
 * @param target - Enterable vehicle selected by proximity lookup
 * @returns Fresh world X, Z, and heading yaw in radians
 */
export function getEnterableWorldPose(target: EnterableVehicle): { x: number; z: number; yaw: number } {
  if (target.source === 'hero' && target.heroRef) {
    return {
      x: target.heroRef.homeX + target.heroRef.group.position.x,
      z: target.heroRef.laneZ,
      yaw: target.heroRef.dir > 0 ? Math.PI / 2 : -Math.PI / 2,
    };
  }
  if (target.source === 'city' && target.cityRef && gisState.root) {
    const dc = target.cityRef;
    if (dc.lastWx !== undefined && dc.lastWz !== undefined) {
      _tmpWorldCar.set(dc.lastWx, 0, dc.lastWz).applyMatrix4(gisState.root.matrixWorld);
      return {
        x: _tmpWorldCar.x,
        z: _tmpWorldCar.z,
        yaw: (dc.lastYaw ?? 0) + gisState.root.rotation.y,
      };
    }
  }
  return { x: target.worldX, z: target.worldZ, yaw: target.yaw };
}

/**
 * Finds the closest enterable hero NH-48 car, city-wide 3D vehicle, or the player's own parked car
 * within maxDist meters so pressing [F] lets the player seamlessly hop in and drive ANY nearby vehicle.
 */
export function findNearestEnterableVehicle(
  playerX: number,
  playerZ: number,
  maxDist = resolveEnterableRadius(true),
  parked?: ParkedVehicleCandidate | null,
): EnterableVehicle | null {
  let best: EnterableVehicle | null = null;
  let bestDist = maxDist;

  if (parked) {
    if (!isBlockedByCyberHubWall(playerX, playerZ, parked.worldX, parked.worldZ)) {
      const halfLen = parked.visual.halfLen ?? (parked.driveKind === 'bus' ? 4.9 : parked.driveKind === 'auto' ? 1.32 : parked.driveKind === 'bike' ? 1.0 : 2.15);
      const d = computeEnterableDistance(playerX, playerZ, parked.worldX, parked.worldZ, halfLen);
      if (d < bestDist) {
        bestDist = d;
        best = {
          source: 'parked',
          label: parked.label,
          driveKind: parked.driveKind,
          visual: parked.visual,
          worldX: parked.worldX,
          worldZ: parked.worldZ,
          yaw: parked.yaw,
          distance: d,
        };
      }
    }
  }

  for (const c of carGroups) {
    if (!c.group.visible) continue;
    const cx = c.homeX + c.group.position.x;
    const cz = c.laneZ;
    if (isBlockedByCyberHubWall(playerX, playerZ, cx, cz)) continue;
    const d = computeEnterableDistance(playerX, playerZ, cx, cz, c.halfLen);
    if (d < bestDist) {
      bestDist = d;
      const customGlb = (c as any).customGlb as 'sports_coupe' | 'concept_coupe' | 'auto_rickshaw' | 'sport_bike' | undefined;
      const vKind = (c.vehicleKind ?? customGlb ?? (c.hornProfile === 'auto' ? 'auto' : c.hornProfile === 'bus' ? 'bus' : c.hornProfile === 'bike' ? 'bike' : 'hero_blender')) as DriveVisualKind;
      const driveKind: DriveVehicleKind = vKind === 'auto' || vKind === 'auto_rickshaw'
        ? 'auto'
        : vKind === 'bus'
          ? 'bus'
          : vKind === 'bike' || vKind === 'sport_bike'
            ? 'bike'
            : 'suv';
      const colorWord = describePaintColor(c.paintHex);
      const baseName = vKind === 'sports_coupe'
        ? 'Sports Coupe'
        : vKind === 'concept_coupe'
          ? 'Concept GT'
          : vKind === 'auto' || vKind === 'auto_rickshaw'
            ? 'Auto-Rickshaw'
            : vKind === 'bus'
              ? 'City Bus'
              : vKind === 'bike' || vKind === 'sport_bike'
                ? 'Sport Bike'
                : vKind === 'suv'
                  ? 'SUV'
                  : 'Sedan';
      const label = (vKind === 'auto' || vKind === 'auto_rickshaw' || !colorWord)
        ? baseName
        : `${colorWord} ${baseName}`;
      best = {
        source: 'hero',
        label,
        driveKind,
        customGlb,
        visual: {
          visualKind: vKind,
          label,
          paintHex: c.paintHex,
          skinId: c.skinId,
          cloneSource: vKind === 'hero_blender' ? c.group : undefined,
          cloneDir: c.dir,
          halfLen: c.halfLen,
          halfWid: c.halfWid,
        },
        worldX: cx,
        worldZ: cz,
        yaw: c.dir > 0 ? Math.PI / 2 : -Math.PI / 2,
        distance: d,
        heroRef: c,
      };
    }
  }

  // Also check all 320 city-wide 3D vehicles in world space
  if (gisState.root && livingState.distCars.length > 0) {
    const rotY = gisState.root.rotation.y;
    for (const dc of livingState.distCars) {
      if (dc.hijacked) continue;
      if (dc.lastWx === undefined || dc.lastWz === undefined) continue;
      _tmpWorldCar.set(dc.lastWx, 0, dc.lastWz).applyMatrix4(gisState.root.matrixWorld);
      if (isBlockedByCyberHubWall(playerX, playerZ, _tmpWorldCar.x, _tmpWorldCar.z)) continue;
      const d = computeEnterableDistance(playerX, playerZ, _tmpWorldCar.x, _tmpWorldCar.z, dc.halfLen ?? 2.0);
      if (d < bestDist) {
        bestDist = d;
        const isAuto = dc.kind === 'auto';
        const isBus = dc.kind === 'bus';
        const driveKind: DriveVehicleKind = isAuto ? 'auto' : isBus ? 'bus' : 'suv';
        const vKind: DriveVisualKind = isAuto ? 'auto' : isBus ? 'bus' : 'sedan';
        const paintHex = vKind === 'sedan'
          ? getSedanPaintHex(dc.archIdx ?? 0)
          : isBus
            ? 0x0f766e
            : 0x0b7a3b;
        const colorWord = vKind === 'sedan' ? describePaintColor(paintHex) : '';
        const label = isAuto
          ? 'Auto-Rickshaw'
          : isBus
            ? 'City Bus'
            : (colorWord ? `${colorWord} Sedan` : 'Sedan');
        best = {
          source: 'city',
          label,
          driveKind,
          visual: {
            visualKind: vKind,
            label,
            paintHex,
            halfLen: dc.halfLen ?? (isBus ? 5.1 : isAuto ? 1.24 : 2.15),
            halfWid: isBus ? 1.25 : isAuto ? 0.68 : 0.91,
          },
          worldX: _tmpWorldCar.x,
          worldZ: _tmpWorldCar.z,
          yaw: (dc.lastYaw ?? 0) + rotY,
          distance: d,
          cityRef: dc,
        };
      }
    }
  }

  return best;
}

let _lightRig: VehicleLightRig | null = null;
let _modelsStarted = false;
const _lightList: VehicleLightConfig[] = [];

function ensureLightRig(): VehicleLightRig {
  if (!_lightRig) {
    _lightRig = createVehicleLightRig(scene, 64);
  }
  return _lightRig;
}

/**
 * Lazily upgrades NH-48 showcase traffic with vibrant Vice City clearcoat GLBs
 * (`sports_coupe`, `concept_coupe`, `auto_rickshaw`, and sculpted Blender `sport_bike`).
 */
export async function initRealisticTrafficModels(): Promise<void> {
  if (_modelsStarted) return;
  _modelsStarted = true;
  const [sportsTpl, conceptTpl, autoTpl, bikeTpl] = await Promise.all([
    loadVehicleGlb('sports_coupe'),
    loadVehicleGlb('concept_coupe'),
    loadVehicleGlb('auto_rickshaw'),
    loadVehicleGlb('sport_bike'),
  ]);
  const slots: Array<{
    tpl: THREE.Object3D | null;
    kind: 'sports_coupe' | 'concept_coupe' | 'auto_rickshaw' | 'sport_bike';
    x: number;
    laneZ: number;
    dir: number;
    skinId?: string;
  }> = [
    { tpl: sportsTpl, kind: 'sports_coupe', x: -30, laneZ: 35.8, dir: 1, skinId: 'miami_coral' },
    { tpl: conceptTpl, kind: 'concept_coupe', x: 44, laneZ: 22.5, dir: -1, skinId: 'vice_aqua' },
    { tpl: conceptTpl, kind: 'concept_coupe', x: -8, laneZ: 39.5, dir: 1, skinId: 'canary_yellow' },
    { tpl: autoTpl, kind: 'auto_rickshaw', x: 18, laneZ: 22.5, dir: -1 },
    { tpl: bikeTpl, kind: 'sport_bike', x: -16, laneZ: 22.5, dir: -1, skinId: 'miami_coral' },
    { tpl: bikeTpl, kind: 'sport_bike', x: 64, laneZ: 35.8, dir: 1, skinId: 'vice_aqua' },
    { tpl: bikeTpl, kind: 'sport_bike', x: -4, laneZ: 39.5, dir: 1, skinId: 'cobalt_stripe' },
  ];
  for (const s of slots) {
    if (!s.tpl) continue;
    const clash = carGroups.some(
      (ex) => Math.abs(ex.laneZ - s.laneZ) < 1.5 && Math.abs((ex.homeX + ex.group.position.x) - s.x) < 10.0,
    );
    if (clash) continue;
    const skin = s.skinId ? getVehicleSkin(s.skinId) : undefined;
    const prep = instantiateVehicleModel(
      s.kind,
      s.tpl,
      skin?.hex,
      skin && s.kind !== 'sport_bike' ? skin : undefined,
    );
    // Vehicle GLB nose is +Z; orient +X (dir=1) or -X (dir=-1)
    prep.root.rotation.y = s.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
    const wrapper = new THREE.Group();
    wrapper.add(prep.root);
    wrapper.position.set(s.x, 0.0, s.laneZ);
    scene.add(wrapper);
    carGroups.push({
      group: wrapper,
      dir: s.dir,
      baseSpeed: s.kind === 'sports_coupe' ? 18.5 : (s.kind === 'sport_bike' ? 16.8 : (s.kind === 'auto_rickshaw' ? 9.5 : 15.8)),
      speed: s.kind === 'sports_coupe' ? 18.5 : (s.kind === 'sport_bike' ? 16.8 : (s.kind === 'auto_rickshaw' ? 9.5 : 15.8)),
      laneZ: s.laneZ,
      homeX: s.x,
      halfLen: prep.halfLen,
      halfWid: prep.halfWid,
      headMeshes: prep.headMeshes,
      tailMeshes: prep.tailMeshes,
      wheelMeshes: [],
      glbWheelNodes: prep.wheelNodes,
      blockedTimer: 0,
      hornCooldown: 0,
      blockedByPlayer: false,
      localFwd: true,
      hornProfile: s.kind === 'auto_rickshaw' ? 'auto' : (s.kind === 'sport_bike' ? 'bike' : 'car'),
      customGlb: s.kind,
      vehicleKind: s.kind,
      paintHex: skin?.hex,
      skinId: skin?.id,
    } as any);
  }
}

/**
 * Minimum safe center-to-center headway distance between two vehicles in the same lane,
 * guaranteeing >= 4.5 m bumper-to-bumper clearance even for a 10.4 m City Bus behind a Bike.
 */
export function computeHeadwayGap(halfLenA: number, halfLenB: number, minClearance = 4.5): number {
  return halfLenA + halfLenB + minClearance;
}

export function updateTrafficAndStreams(
  dt: number,
  nowT: number,
  playerVehicleLight?: VehicleLightConfig | null,
): void {
  const lightRig = ensureLightRig();
  _lightList.length = 0;
  // Disable legacy flat white quad cones now superseded by the 4-layer Fresnel volumetric rig
  if (livingState.carConeMesh) livingState.carConeMesh.visible = false;

  // Smart NH-48 Traffic AI + wheel spin + 4-layer GTA volumetric lighting + amber hazards + contact shadows!
  let closestCarDist = 18.0;
  let closestCarX = 0, closestCarZ = 0;
  const hazOn = Math.floor(nowT * 4.2) % 2 === 0;
  const curThemeKey = timeOrder[runtime.timeIdx];
  const darkTime = curThemeKey !== 'day' && curThemeKey !== 'morning';
  for (let i = 0; i < carGroups.length; i++) {
    const c = carGroups[i];
    // Skip hijacked (hidden) hero cars so they never cast phantom shadows, honk, or push the player
    if (!c.group.visible) {
      c.blockedByPlayer = false;
      c.blockedTimer = 0;
      c.speed = 0;
      if (livingState.carShadowMesh && i < livingState.carShadowMesh.count) {
        fxDummy.position.set(0, -999, 0);
        fxDummy.scale.setScalar(0.001);
        fxDummy.updateMatrix();
        livingState.carShadowMesh.setMatrixAt(i, fxDummy.matrix);
      }
      if (livingState.carHazardMesh && i * 4 + 3 < livingState.carHazardMesh.count) {
        fxDummy.position.set(0, -999, 0);
        fxDummy.scale.setScalar(0.001);
        fxDummy.updateMatrix();
        for (let ci = 0; ci < 4; ci++) livingState.carHazardMesh.setMatrixAt(i * 4 + ci, fxDummy.matrix);
      }
      continue;
    }
    const carX = c.homeX + c.group.position.x;
    let shouldStop = false;
    let blockedByPlayer = false;

    // 1. Progressive smart braking if player OR any walking pedestrian stands in front of car!
    let emergencyStop = false;
    let hardHalt = false;
    if (!state.planeMode && !state.driveMode && state.pos.y < 2.2) {
      const br = shouldCityCarBrake(carX, c.laneZ, c.dir, 0, c.halfLen, c.halfWid, state.pos.x, state.pos.z);
      if (br.stop) {
        shouldStop = true;
        blockedByPlayer = true;
        emergencyStop = br.emergency;
        hardHalt = br.hardHalt;
      }
      // Soft physical bumper block so player cannot pass through stopped car
      if (Math.abs(state.pos.x - carX) < (c.halfLen + 0.72) && Math.abs(state.pos.z - c.laneZ) < (c.halfWid + 0.62)) {
        state.pos.z += (state.pos.z >= c.laneZ ? 1 : -1) * 0.28;
      }
    }
    if (!shouldStop) {
      for (const n of npcs) {
        if (Math.abs(n.hz - c.laneZ) > c.halfWid + 1.05) continue;
        const nBr = shouldCityCarBrake(carX, c.laneZ, c.dir, 0, c.halfLen, c.halfWid, n.hx, n.hz);
        if (nBr.stop) {
          shouldStop = true;
          emergencyStop = nBr.emergency;
          hardHalt = nBr.hardHalt;
          break;
        }
      }
    }

    // 2. Also keep safe spacing behind the visible car ahead in the same lane
    if (!shouldStop) {
      for (let j = 0; j < carGroups.length; j++) {
        if (i === j) continue;
        const o = carGroups[j];
        if (!o.group.visible) continue;
        if (o.dir !== c.dir || Math.abs(o.laneZ - c.laneZ) > 1.2) continue;
        const otherX = o.homeX + o.group.position.x;
        const gap = (otherX - carX) * c.dir;
        if (gap > 0 && gap < computeHeadwayGap(c.halfLen, o.halfLen, 4.5)) { shouldStop = true; break; }
      }
    }

    const targetCarSpeed = shouldStop ? 0 : c.baseSpeed;
    const ease = hardHalt ? 28.0 : (emergencyStop ? 18.0 : (shouldStop ? 10.5 : 3.4));
    c.speed += (targetCarSpeed - c.speed) * (1 - Math.exp(-ease * dt));
    if (hardHalt && c.speed < 0.8) c.speed = 0;
    c.blockedByPlayer = blockedByPlayer;
    c.hornCooldown = Math.max(0, c.hornCooldown - dt);
    if (blockedByPlayer && c.speed < 0.8) {
      c.blockedTimer += dt;
      if (c.blockedTimer >= 0.55 && c.hornCooldown <= 0) {
        playCarHorn(Math.hypot(state.pos.x - carX, state.pos.z - c.laneZ), c.hornProfile ?? 'car');
        c.hornCooldown = 4.5;
      }
    } else {
      c.blockedTimer = 0;
    }
    // Realistic running-light floor in dark themes + intense crimson brake bloom (5.8!) when stopping
    if (c.headMeshes) {
      c.headMeshes.forEach((hm) => {
        if (hm.material && 'emissiveIntensity' in hm.material) {
          hm.material.emissiveIntensity = darkTime ? 4.2 : 1.4;
        }
      });
    }
    if (c.tailMeshes) {
      c.tailMeshes.forEach((tm) => {
        if (tm.material && 'emissiveIntensity' in tm.material) {
          tm.material.emissiveIntensity = shouldStop ? 5.8 : (darkTime ? 2.4 : 0.8);
        }
      });
    }
    // Exact axle spin for both Blender procedural cars (local Y) and GLB cars/bikes (local X!)
    const dDist = c.localFwd ? c.speed * dt : c.dir * c.speed * dt;
    if (c.glbWheelNodes && c.glbWheelNodes.length > 0) {
      for (const gw of c.glbWheelNodes) {
        gw.node.rotateX(dDist / Math.max(0.22, gw.radius));
      }
    }
    if (c.wheelMeshes) {
      for (const wm of c.wheelMeshes) {
        wm.mesh.rotateY(-dDist / wm.radius);
      }
    }
    c.group.position.x += c.dir * c.speed * dt;
    const worldX = c.homeX + c.group.position.x;
    if (c.dir > 0 && worldX > 135) c.group.position.x -= 270;
    if (c.dir < 0 && worldX < -135) c.group.position.x += 270;

    const curCarX = c.homeX + c.group.position.x;
    _lightList.push({
      x: curCarX,
      y: 0,
      z: c.laneZ,
      forwardX: c.dir,
      forwardZ: 0,
      halfLen: c.halfLen,
      halfWid: c.halfWid,
      isBraking: shouldStop || c.speed < 0.8,
      isHazardOn: c.blockedByPlayer && c.blockedTimer >= 0.9 && hazOn,
      singleLamp: c.hornProfile === 'bike' || c.hornProfile === 'auto',
    });
    // Track closest car bumper for reused dynamic headlight spill light on player & curb
    if (!state.planeMode && darkTime) {
      const bX = curCarX + c.dir * (c.halfLen + 0.8);
      const dp = Math.hypot(state.pos.x - bX, state.pos.z - c.laneZ);
      if (dp < closestCarDist) { closestCarDist = dp; closestCarX = bX; closestCarZ = c.laneZ; }
    }
    if (livingState.carShadowMesh && i < livingState.carShadowMesh.count) {
      fxDummy.position.set(curCarX, 0.045, c.laneZ);
      fxDummy.rotation.set(0, 0, 0);
      fxDummy.scale.set(c.halfLen * 2.24, 1, c.halfWid * 2.48);
      fxDummy.updateMatrix();
      livingState.carShadowMesh.setMatrixAt(i, fxDummy.matrix);
    }
    if (livingState.carHazardMesh && i * 4 + 3 < livingState.carHazardMesh.count) {
      const showHaz = c.blockedByPlayer && c.blockedTimer >= 0.9 && hazOn;
      const corners = [
        [curCarX + c.halfLen * 0.96, 0.72, c.laneZ - c.halfWid * 0.88],
        [curCarX + c.halfLen * 0.96, 0.72, c.laneZ + c.halfWid * 0.88],
        [curCarX - c.halfLen * 0.96, 0.72, c.laneZ - c.halfWid * 0.88],
        [curCarX - c.halfLen * 0.96, 0.72, c.laneZ + c.halfWid * 0.88],
      ];
      corners.forEach((cn, ci) => {
        if (showHaz) {
          fxDummy.position.set(cn[0], cn[1], cn[2]);
          fxDummy.rotation.set(0, c.dir > 0 ? Math.PI / 2 : -Math.PI / 2, 0);
          fxDummy.scale.setScalar(1.25);
        } else {
          fxDummy.position.set(0, -999, 0);
          fxDummy.scale.setScalar(0.001);
        }
        fxDummy.updateMatrix();
        livingState.carHazardMesh!.setMatrixAt(i * 4 + ci, fxDummy.matrix);
      });
    }
  }
  if (livingState.carShadowMesh) livingState.carShadowMesh.instanceMatrix.needsUpdate = true;
  if (livingState.carHazardMesh) livingState.carHazardMesh!.instanceMatrix.needsUpdate = true;
  lightRig.update(_lightList, curThemeKey, nowT, playerVehicleLight ?? null);
  if (!state.planeMode && !state.driveMode && darkTime && closestCarDist < 18.0) {
    dynHeadlight.position.set(closestCarX, 1.3, closestCarZ);
    dynHeadlight.intensity = 14.0 * Math.pow(1 - closestCarDist / 18.0, 1.4);
  } else {
    dynHeadlight.intensity = 0;
  }

  // Gentle breathing warmth on CyberHub café string lights
  if (livingState.stringBulbMats.length > 0 && curThemeKey !== 'day') {
    const baseE = TIME_MODES[curThemeKey].stripEmit;
    for (const sb of livingState.stringBulbMats) {
      sb.mat.emissiveIntensity = baseE * (0.90 + 0.11 * Math.sin(nowT * 1.8 + sb.phase));
    }
  }

  // (C2) Animate flowing 12 km^2 NH-48 / MG Road traffic streams & 3 illuminated Rapid Metro trains!
  const samplePolyAt = (pl: any, d: number) => {
    const s = ((d % pl.total) + pl.total) % pl.total;
    let lo = 0, hi = pl.cum.length - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (pl.cum[mid] <= s) lo = mid; else hi = mid;
    }
    const segLen = Math.max(0.01, pl.cum[hi] - pl.cum[lo]);
    const t = (s - pl.cum[lo]) / segLen;
    const [x0, z0] = pl.pts[lo]; const [x1, z1] = pl.pts[hi];
    const tx = (x1 - x0) / segLen, tz = (z1 - z0) / segLen;
    return { x: x0 + (x1 - x0) * t, z: z0 + (z1 - z0) * t, tx, tz };
  };
  if (livingState.distCars.length > 0 && livingState.distHeadMesh) {
    const hCars = livingState.distCars;
    const cityFleet = (livingState as any).cityFleet as {
      updateMatrixAt: (gi: number, ai: number, x: number, y: number, z: number, yaw: number) => void;
      commit: () => void;
    } | undefined;
    const altMul = 1.0 + 0.45 * THREE.MathUtils.clamp((state.pos.y - 40) / 140, 0, 1);
    const isDayTime = timeOrder[runtime.timeIdx] === 'day';
    const checkPlayerOnCityRoads = !state.planeMode && !state.driveMode && state.pos.y < 2.5 && !!gisState.root;
    if (checkPlayerOnCityRoads && gisState.root) {
      gisState.root.worldToLocal(_tmpGisPlayer.copy(state.pos));
    }
    for (let i = 0; i < hCars.length; i++) {
      const dc = hCars[i];
      if (dc.hijacked) {
        if (cityFleet && dc.archIdx !== undefined) {
          cityFleet.updateMatrixAt(i, dc.archIdx, 0, -999, 0, 0);
        }
        fxDummy.position.set(0, -999, 0);
        fxDummy.scale.setScalar(0.001);
        fxDummy.updateMatrix();
        livingState.distHeadMesh.setMatrixAt(i, fxDummy.matrix);
        if (livingState.distTailMesh?.visible) livingState.distTailMesh.setMatrixAt(i, fxDummy.matrix);
        continue;
      }

      const prevSp = samplePolyAt(dc.poly, dc.d);
      const pNx = -prevSp.tz, pNz = prevSp.tx;
      const prevHx = prevSp.x + pNx * dc.laneOff;
      const prevHz = prevSp.z + pNz * dc.laneOff;
      const halfLen = dc.halfLen ?? 2.15;
      const halfWid = dc.kind === 'bus' ? 1.25 : (dc.kind === 'auto' ? 0.68 : 0.95);

      let dcStop = false;
      let dcEmergency = false;
      let dcHard = false;
      if (checkPlayerOnCityRoads) {
        const br = shouldCityCarBrake(
          prevHx, prevHz, prevSp.tx * dc.dir, prevSp.tz * dc.dir,
          halfLen, halfWid, _tmpGisPlayer.x, _tmpGisPlayer.z,
        );
        if (br.stop) {
          dcStop = true;
          dcEmergency = br.emergency;
          dcHard = br.hardHalt;
        }
      }

      if (dc.curSpeed === undefined) dc.curSpeed = dc.speed;
      const dcEase = dcHard ? 28.0 : (dcEmergency ? 18.0 : (dcStop ? 11.0 : 3.2));
      dc.curSpeed += ((dcStop ? 0 : dc.speed) - dc.curSpeed) * (1 - Math.exp(-dcEase * dt));
      if (dcHard && dc.curSpeed < 0.8) dc.curSpeed = 0;

      dc.d += dc.dir * dc.curSpeed * dt;
      const sp = samplePolyAt(dc.poly, dc.d);
      const nx = -sp.tz, nz = sp.tx;
      const hx = sp.x + nx * dc.laneOff;
      const hz = sp.z + nz * dc.laneOff;
      const yaw = Math.atan2(sp.tx * dc.dir, sp.tz * dc.dir);
      dc.lastWx = hx;
      dc.lastWz = hz;
      dc.lastYaw = yaw;

      // Update real solid 3D sedan/auto/bus instance across ALL 62 city road segments!
      if (cityFleet && dc.archIdx !== undefined) {
        const roadY = dc.poly.elev ? 6.55 : 0.16;
        cityFleet.updateMatrixAt(i, dc.archIdx, hx, roadY, hz, yaw);
      }

      const fast = dc.speed >= 20;
      const hlLen = isDayTime ? 0.0 : ((fast ? 10.5 : 7.0) * altMul);
      const fX = hx + sp.tx * dc.dir * (halfLen + hlLen * 0.45);
      const fZ = hz + sp.tz * dc.dir * (halfLen + hlLen * 0.45);
      fxDummy.position.set(fX, dc.poly.elev ? 7.05 : 0.65, fZ);
      fxDummy.rotation.set(0, yaw, 0);
      if (hlLen > 0.1) {
        fxDummy.scale.set(dc.kind === 'bus' ? 2.2 : (dc.kind === 'auto' ? 0.9 : 1.55), 0.75, hlLen);
      } else {
        fxDummy.scale.setScalar(0.001);
      }
      fxDummy.updateMatrix();
      livingState.distHeadMesh.setMatrixAt(i, fxDummy.matrix);
      if (livingState.distTailMesh?.visible) {
        const tlLen = (fast ? 12.0 : 8.2) * altMul;
        const rX = hx - sp.tx * dc.dir * (halfLen + tlLen * 0.42);
        const rZ = hz - sp.tz * dc.dir * (halfLen + tlLen * 0.42);
        fxDummy.position.set(rX, dc.poly.elev ? 7.02 : 0.62, rZ);
        fxDummy.scale.set(dc.kind === 'bus' ? 2.1 : (dc.kind === 'auto' ? 0.85 : 1.45), 0.7, tlLen);
        fxDummy.updateMatrix();
        livingState.distTailMesh!.setMatrixAt(i, fxDummy.matrix);
      }
    }
    if (cityFleet) cityFleet.commit();
    livingState.distHeadMesh.instanceMatrix.needsUpdate = true;
    if (livingState.distTailMesh?.visible) livingState.distTailMesh.instanceMatrix.needsUpdate = true;
  }
  if (livingState.distTrains.length > 0 && livingState.distTrainMesh) {
    let idx = 0, lIdx = 0;
    for (const tr of livingState.distTrains) {
      if (tr.dwell > 0) {
        tr.dwell -= dt; tr.vel = 0;
      } else {
        tr.vel += (tr.speed - tr.vel) * (1 - Math.exp(-2 * dt));
        tr.d = (tr.d + tr.dir * tr.vel * dt + tr.poly.total) % tr.poly.total;
        const headP = samplePolyAt(tr.poly, tr.d);
        tr.stations.forEach((st: any, si: number) => {
          if (si !== tr.lastStIdx && Math.hypot(headP.x - st[0], headP.z - st[1]) < 15) {
            tr.dwell = 4.5; tr.lastStIdx = si;
          }
        });
      }
      const coaches = tr.coaches as THREE.Group[] | undefined;
      const coachCount = coaches && coaches.length > 0 ? coaches.length : 4;
      const railY = tr.lineSpec?.railTopY ?? 9.75;
      for (let ci = 0; ci < coachCount; ci++) {
        const cp = samplePolyAt(tr.poly, tr.d - tr.dir * ci * 14.4);
        const yaw = Math.atan2(cp.tx * tr.dir, cp.tz * tr.dir);
        if (coaches && coaches[ci]) {
          coaches[ci].position.set(cp.x, railY, cp.z);
          coaches[ci].rotation.set(0, yaw, 0);
        } else {
          fxDummy.position.set(cp.x, railY + 1.7, cp.z);
          fxDummy.rotation.set(0, yaw, 0);
          fxDummy.scale.set(1, 1, 1);
          fxDummy.updateMatrix();
          livingState.distTrainMesh.setMatrixAt(idx++, fxDummy.matrix);
        }
      }
      if (livingState.distTrainLampMesh && livingState.distTrainLampMesh.visible) {
        const hp = samplePolyAt(tr.poly, tr.d + tr.dir * 7.4);
        const tp = samplePolyAt(tr.poly, tr.d - tr.dir * ((coachCount - 1) * 14.4 + 7.4));
        const hYaw = Math.atan2(hp.tx * tr.dir, hp.tz * tr.dir);
        fxDummy.position.set(hp.x, railY + 1.25, hp.z); fxDummy.rotation.set(0, hYaw, 0); fxDummy.scale.setScalar(1.3); fxDummy.updateMatrix();
        livingState.distTrainLampMesh.setMatrixAt(lIdx++, fxDummy.matrix);
        fxDummy.position.set(tp.x, railY + 1.25, tp.z); fxDummy.rotation.set(0, hYaw, 0); fxDummy.scale.setScalar(1.1); fxDummy.updateMatrix();
        livingState.distTrainLampMesh.setMatrixAt(lIdx++, fxDummy.matrix);
      }
    }
    livingState.distTrainMesh.instanceMatrix.needsUpdate = true;
    if (livingState.distTrainLampMesh && livingState.distTrainLampMesh.visible) livingState.distTrainLampMesh.instanceMatrix.needsUpdate = true;
  }

}
