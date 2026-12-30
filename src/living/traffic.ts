import * as THREE from 'three';
import { carGroups, livingState, runtime, state, timeOrder } from '../state/appState';
import { dynHeadlight, scene } from '../scene/renderer';
import { TIME_MODES } from '../scene/themes';
import { playCarHorn } from '../audio/soundEngine';
import { fxDummy } from './npcs';
import { type VehicleLightConfig, type VehicleLightRig, createVehicleLightRig } from './vehicleLights';
import { instantiateVehicleModel, loadVehicleGlb } from './vehicleModels';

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
 * Lazily upgrades select NH-48 traffic slots with CC-BY 4.0 Meshopt PBR coupes
 * (sports_coupe.glb & concept_coupe.glb) while preserving procedural traffic fallback.
 */
export async function initRealisticTrafficModels(): Promise<void> {
  if (_modelsStarted) return;
  _modelsStarted = true;
  const [sportsTpl, conceptTpl] = await Promise.all([
    loadVehicleGlb('sports_coupe'),
    loadVehicleGlb('concept_coupe'),
  ]);
  const slots: Array<{
    tpl: THREE.Object3D | null;
    kind: 'sports_coupe' | 'concept_coupe';
    x: number;
    laneZ: number;
    dir: number;
    paint: number;
  }> = [
    { tpl: sportsTpl, kind: 'sports_coupe', x: -30, laneZ: 35.8, dir: 1, paint: 0xb91c1c },
    { tpl: conceptTpl, kind: 'concept_coupe', x: 44, laneZ: 22.5, dir: -1, paint: 0x1e3a8a },
    { tpl: conceptTpl, kind: 'concept_coupe', x: -8, laneZ: 39.5, dir: 1, paint: 0xcbd5e1 },
  ];
  for (const s of slots) {
    if (!s.tpl) continue;
    const clash = carGroups.some(
      (ex) => Math.abs(ex.laneZ - s.laneZ) < 1.5 && Math.abs((ex.homeX + ex.group.position.x) - s.x) < 11.5,
    );
    if (clash) continue;
    const prep = instantiateVehicleModel(s.kind, s.tpl, s.paint);
    // Vehicle GLB nose is +Z; orient +X (dir=1) or -X (dir=-1)
    prep.root.rotation.y = s.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
    const wrapper = new THREE.Group();
    wrapper.add(prep.root);
    wrapper.position.set(s.x, 0.0, s.laneZ);
    scene.add(wrapper);
    carGroups.push({
      group: wrapper,
      dir: s.dir,
      baseSpeed: s.kind === 'sports_coupe' ? 18.5 : 15.8,
      speed: s.kind === 'sports_coupe' ? 18.5 : 15.8,
      laneZ: s.laneZ,
      homeX: s.x,
      halfLen: prep.halfLen,
      halfWid: prep.halfWid,
      headMeshes: prep.headMeshes,
      tailMeshes: prep.tailMeshes,
      wheelMeshes: [],
      blockedTimer: 0,
      hornCooldown: 0,
      blockedByPlayer: false,
      localFwd: true,
      hornProfile: 'car',
    });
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
    const carX = c.homeX + c.group.position.x;
    let shouldStop = false;
    let blockedByPlayer = false;

    // 1. Stop smoothly if walking player steps in front of the car in this lane
    if (!state.planeMode && state.pos.y < 2.2 && Math.abs(state.pos.z - c.laneZ) < (c.halfWid + 1.35)) {
      const distAhead = (state.pos.x - carX) * c.dir;
      if (distAhead > -0.8 && distAhead < c.halfLen + 9.5) {
        shouldStop = true;
        blockedByPlayer = true;
      }
      // Soft physical bumper block so player cannot pass through stopped car
      if (Math.abs(state.pos.x - carX) < (c.halfLen + 0.65) && Math.abs(state.pos.z - c.laneZ) < (c.halfWid + 0.55)) {
        state.pos.z += (state.pos.z >= c.laneZ ? 1 : -1) * 0.25;
      }
    }

    // 2. Also keep safe spacing behind the car ahead in the same lane
    if (!shouldStop) {
      for (let j = 0; j < carGroups.length; j++) {
        if (i === j) continue;
        const o = carGroups[j];
        if (o.dir !== c.dir || Math.abs(o.laneZ - c.laneZ) > 1.2) continue;
        const otherX = o.homeX + o.group.position.x;
        const gap = (otherX - carX) * c.dir;
        if (gap > 0 && gap < computeHeadwayGap(c.halfLen, o.halfLen, 4.5)) { shouldStop = true; break; }
      }
    }

    const targetCarSpeed = shouldStop ? 0 : c.baseSpeed;
    const ease = shouldStop ? 7.5 : 3.2;
    c.speed += (targetCarSpeed - c.speed) * (1 - Math.exp(-ease * dt));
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
    // Exact axle spin: Blender rotated Car_N_Wheel +90 deg X so cylinder axle is local Y (zero sideways tilt!)
    if (c.wheelMeshes) {
      const dDist = c.localFwd ? c.speed * dt : c.dir * c.speed * dt;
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
    for (let i = 0; i < hCars.length; i++) {
      const dc = hCars[i];
      dc.d += dc.dir * dc.speed * dt;
      const sp = samplePolyAt(dc.poly, dc.d);
      const nx = -sp.tz, nz = sp.tx;
      const hx = sp.x + nx * dc.laneOff;
      const hz = sp.z + nz * dc.laneOff;
      const yaw = Math.atan2(sp.tx * dc.dir, sp.tz * dc.dir);
      const halfLen = dc.halfLen ?? 2.15;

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
      for (let ci = 0; ci < 3; ci++) {
        const cp = samplePolyAt(tr.poly, tr.d - tr.dir * ci * 14.6);
        fxDummy.position.set(cp.x, 11.45, cp.z);
        fxDummy.rotation.set(0, Math.atan2(cp.tx * tr.dir, cp.tz * tr.dir), 0);
        fxDummy.scale.set(1, 1, 1);
        fxDummy.updateMatrix();
        livingState.distTrainMesh.setMatrixAt(idx++, fxDummy.matrix);
      }
      if (livingState.distTrainLampMesh && livingState.distTrainLampMesh.visible) {
        const hp = samplePolyAt(tr.poly, tr.d + tr.dir * 7.2);
        const tp = samplePolyAt(tr.poly, tr.d - tr.dir * (2 * 14.6 + 7.2));
        const hYaw = Math.atan2(hp.tx * tr.dir, hp.tz * tr.dir);
        fxDummy.position.set(hp.x, 11.0, hp.z); fxDummy.rotation.set(0, hYaw, 0); fxDummy.scale.setScalar(1.3); fxDummy.updateMatrix();
        livingState.distTrainLampMesh.setMatrixAt(lIdx++, fxDummy.matrix);
        fxDummy.position.set(tp.x, 11.0, tp.z); fxDummy.rotation.set(0, hYaw, 0); fxDummy.scale.setScalar(1.1); fxDummy.updateMatrix();
        livingState.distTrainLampMesh.setMatrixAt(lIdx++, fxDummy.matrix);
      }
    }
    livingState.distTrainMesh.instanceMatrix.needsUpdate = true;
    if (livingState.distTrainLampMesh && livingState.distTrainLampMesh.visible) livingState.distTrainLampMesh.instanceMatrix.needsUpdate = true;
  }

}
