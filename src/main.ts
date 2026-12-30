import * as THREE from 'three';
import {
  ENABLE_DEBUG, ENABLE_GIS, GIS_MODE, TILE_BASE, USE_HERO_OPT,
  carGroups, colliders, envScatterRefs, gisState, keys, livingState, metroGroup,
  runtime, state, timeOrder,
} from './state/appState';
import {
  PERF_MODE, USE_BLOOM, camera, composer, dynHeadlight, renderer, scene, sun, zoneEl,
} from './scene/renderer';
import { snapShadowCenterXZ } from './scene/shadowSnap';
import {
  TIME_MODES, applyTimeMode, balloons, bannerTex, blimp, cloudGroup, dustCount, dustGeo, dustPos,
  meteor, meteorMat, meteorState, rainCount, rainDrops, rainGeo, rainMat, rainPos, skyDust, starMat,
} from './scene/themes';
import { computeNearestMetroAudio, type MetroAudioTrain } from './audio/metroAudio';
import './scene/storefronts';
import { initHeroLoader } from './scene/heroLoader';
import { initRealisticTrafficModels, updateTrafficAndStreams } from './living/traffic';
import { initSilverZeppelins, updateSilverZeppelins } from './living/zeppelinAds';
import { initCitySearch } from './ui/searchBar';
import {
  audioCtx, playCarHorn, playDriveImpact, playFootstep, playLandingThud, playMetroChime, sfxState, updateDriveAudio,
} from './audio/soundEngine';
import {
  BIRD_COUNT, DUST_COUNT, TRAIL_COUNT, birdCol, birdDummy, birdGeo, birdMesh, birdWingData, birds,
  diners, dustPool, dustPuffMesh, fxDummy, initHumanRigs, initRocketboxHumans, npcs, player, spawnDustBurst, tableColliders,
  trailMesh, trailPool,
} from './living/npcs';
import { resolveHumanClip } from './living/humanRig';
import { resolveRocketboxClip } from './living/rocketboxRig';
import { plane } from './player/planeController';
import { resolveCollisions } from './player/walkController';
import {
  GTA_MOVE, computeAutoRecenterDelta, computeGtaCameraTarget, shortestAngleDelta, stepWalkVelocity,
} from './player/cameraController';
import {
  PLANE_FLIGHT, computeAerialFogScale, computePlaneAltInput, computePlaneCameraOffset, formatAerialLocationLabel,
} from './player/planeFlightMath';
import { initGisStreamer, tickGisStreaming } from './gis/tileStreamer';
import { updateInstanceCulling } from './gis/instanceCull';
import { updateGisSignals } from './gis/gisRoads';
import { updateRooftopProps } from './gis/rooftopProps';
import { initYukaCrowd, updateYukaCrowd } from './living/crowdAI';
import {
  btnDriveHud, cruiseCtrl, detectZone, drawMinimap, driveCtrl, findNearestGisLandmark, getGroundHeight, syncHudBottomOffsets, toggleCameraMode, togglePlaneMode, updateEnterHint,
} from './ui/hud';

// Main animation loop
const forward = new THREE.Vector3();
const right = new THREE.Vector3();
const moveDir = new THREE.Vector3();
// Reused scratch vectors to avoid per-frame GC allocations inside animate()
const tmpCamTarget = new THREE.Vector3();
const tmpLookAt = new THREE.Vector3();
let lastMinimapDraw = 0;


const gisTmpCam = new THREE.Vector3();


// Read-only telemetry hook (?debug=1 or ?gis=1) + lightweight corner HUD when ?debug=1
let smoothedFps = 0;
let lastDebugUpdate = 0;
let debugHud: HTMLDivElement | null = null;
if (ENABLE_DEBUG) {
  renderer.info.autoReset = false;
  debugHud = document.createElement('div');
  debugHud.id = 'debug-hud';
  debugHud.style.cssText =
    'position:fixed;right:12px;bottom:94px;z-index:20;pointer-events:none;font:600 11px/1.4 ui-monospace,monospace;' +
    'color:#e2e8f0;background:rgba(15,23,42,0.82);border:1px solid rgba(56,189,248,0.4);border-radius:8px;padding:6px 10px;';
  document.body.appendChild(debugHud);
  requestAnimationFrame(syncHudBottomOffsets);
}
if (ENABLE_DEBUG || ENABLE_GIS) {
  window.__TSC_DEBUG__ = {
    snapshot: () => ({
      hero: USE_HERO_OPT ? 'opt' : 'default',
      gis: {
        enabled: ENABLE_GIS,
        mode: GIS_MODE,
        tileBase: TILE_BASE,
        l1Count: gisState.l1Count,
        l2Count: gisState.l2Count,
        pendingCount: gisState.pendingCount,
        activeTiles: gisState.tiles.map((t) => ({ id: t.id, lod: t.activeLod, dist: Math.round(t.edgeDist) })),
      },
      fps: Number(smoothedFps.toFixed(1)),
      perfMode: PERF_MODE,
      bloom: USE_BLOOM,
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      cameraPos: [Number(camera.position.x.toFixed(2)), Number(camera.position.y.toFixed(2)), Number(camera.position.z.toFixed(2))],
      skylineHiddenCount: runtime.skylineHiddenCount,
    }),
    /**
     * Groups all visible meshes by top-level scene child / prefix to pinpoint draw-call offenders.
     */
    drawCallAudit: () => {
      const buckets = new Map<string, { drawCalls: number; mats: Set<string>; instanced: number; sample: string[] }>();
      scene.traverse((raw) => {
        const m = raw as THREE.Mesh;
        if (!m.isMesh || !m.visible) return;
        let cur: THREE.Object3D = m;
        while (cur.parent && cur.parent !== scene) cur = cur.parent;
        const name = cur.name || cur.type || 'unnamed';
        let key = name;
        if (name.startsWith('GIS_')) key = name.split('_').slice(0, 2).join('_');
        let b = buckets.get(key);
        if (!b) {
          b = { drawCalls: 0, mats: new Set(), instanced: 0, sample: [] };
          buckets.set(key, b);
        }
        b.drawCalls++;
        if ((m as THREE.InstancedMesh).isInstancedMesh) b.instanced++;
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) if (mat) b.mats.add(mat.uuid);
        if (b.sample.length < 4 && m.name) b.sample.push(m.name);
      });
      const rows = Array.from(buckets.entries())
        .map(([bucket, b]) => ({
          bucket,
          drawCalls: b.drawCalls,
          uniqueMats: b.mats.size,
          instanced: b.instanced,
          sample: b.sample,
        }))
        .sort((a, b) => b.drawCalls - a.drawCalls);
      console.table(rows.slice(0, 20));
      return rows;
    },
    /**
     * Finds floating or coplanar meshes inside the CyberHub plaza (stage z-fight & wedge checks).
     */
    plazaAnomalyAudit: () => {
      const box = new THREE.Box3();
      const center = new THREE.Vector3();
      const floating: Array<{ name: string; parent: string; minY: number; maxY: number; x: number; z: number; mat: string }> = [];
      const stageMeshes: Array<{ name: string; minY: number; maxY: number; mat: string }> = [];
      scene.traverse((raw) => {
        const m = raw as THREE.Mesh;
        if (!m.isMesh || !m.visible || (m as THREE.InstancedMesh).isInstancedMesh) return;
        box.setFromObject(m);
        if (box.isEmpty()) return;
        box.getCenter(center);
        const dist = Math.hypot(center.x - 11, center.z - 0);
        if (dist > 40) return;
        const mn = m.name || '';
        const matName = Array.isArray(m.material) ? 'multi' : (m.material?.name || '');
        if (/amphi|stage|plaza|step/i.test(mn)) {
          stageMeshes.push({ name: mn, minY: Number(box.min.y.toFixed(3)), maxY: Number(box.max.y.toFixed(3)), mat: matName });
        }
        if (box.min.y >= 4.0 && box.min.y <= 25.0 && box.max.y - box.min.y < 18.0) {
          floating.push({
            name: mn || '(anon)',
            parent: m.parent?.name || m.parent?.type || '',
            minY: Number(box.min.y.toFixed(2)),
            maxY: Number(box.max.y.toFixed(2)),
            x: Number(center.x.toFixed(1)),
            z: Number(center.z.toFixed(1)),
            mat: matName,
          });
        }
      });
      return { stageMeshes, floatingCount: floating.length, floating: floating.slice(0, 40) };
    },
  };
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(runtime.clock.getDelta(), 0.05);
  if (dt > 0) smoothedFps = smoothedFps === 0 ? 1 / dt : smoothedFps * 0.92 + (1 / dt) * 0.08;

  let cruiseVehLight = null;
  if (cruiseCtrl.active) {
    cruiseVehLight = cruiseCtrl.update(dt, camera);
  } else if (state.driveMode) {
    const throttle = (keys['KeyW'] || keys['ArrowUp'] ? 1 : 0) - (keys['KeyS'] || keys['ArrowDown'] ? 1 : 0);
    const steer = (keys['KeyA'] || keys['ArrowLeft'] ? 1 : 0) - (keys['KeyD'] || keys['ArrowRight'] ? 1 : 0);
    const handbrake = !!keys['Space'];
    const turbo = !!(keys['ShiftLeft'] || keys['ShiftRight']);
    driveCtrl.update(dt, throttle, steer, handbrake, turbo);
    state.pos.copy(driveCtrl.position);
    state.charYaw = driveCtrl.headingYaw;

    const isAuto = driveCtrl.getKind() === 'auto';
    btnDriveHud.textContent = `${driveCtrl.kmh} km/h · ${driveCtrl.getVisualLabel()}`;
    updateDriveAudio(true, driveCtrl.kmh, isAuto, throttle, driveCtrl.isDrifting);
    if (driveCtrl.impactDv > 4.0) playDriveImpact(driveCtrl.impactDv);
    if (driveCtrl.isDrifting && Math.random() < 0.45) {
      spawnDustBurst(driveCtrl.position.x, 0.15, driveCtrl.position.z, 2, 0.85);
    }

    // Subtle dynamic headlight spill on player curb/road during Sunset/Night/Monsoon
    const dk = timeOrder[runtime.timeIdx];
    if (dk !== 'day' && dk !== 'morning') {
      dynHeadlight.position.set(
        driveCtrl.position.x + Math.sin(driveCtrl.headingYaw) * 3.8,
        1.25,
        driveCtrl.position.z + Math.cos(driveCtrl.headingYaw) * 3.8,
      );
      dynHeadlight.intensity = 18;
    }

    // Subtle FOV speed kick (60 -> 72 deg) & weighted drift chase / hood camera
    const targetFov = 60 + Math.min(12, (driveCtrl.kmh / (isAuto ? 55 : 105)) * 12);
    if (Math.abs(camera.fov - targetFov) > 0.08) {
      camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6);
      camera.updateProjectionMatrix();
    }
    const sinH = Math.sin(driveCtrl.headingYaw);
    const cosH = Math.cos(driveCtrl.headingYaw);
    if (state.firstPerson) {
      camera.position.set(
        driveCtrl.position.x + sinH * 0.45,
        Math.max(1.2, driveCtrl.position.y + (driveCtrl.getKind() === 'bus' ? 2.15 : (isAuto ? 1.15 : 1.05))),
        driveCtrl.position.z + cosH * 0.45,
      );
      camera.lookAt(
        driveCtrl.position.x + sinH * 18,
        driveCtrl.position.y + 0.9,
        driveCtrl.position.z + cosH * 18,
      );
    } else {
      // Auto-recenter Drive Mode mouse orbit back behind bumper after 1.6 s idle (GTA driving feel)
      state.driveCamIdleSec += dt;
      if (!runtime.dragging && state.driveCamIdleSec >= 1.6) {
        const rec = 1 - Math.exp(-3.2 * dt);
        state.driveYawOffset += (0 - state.driveYawOffset) * rec;
        state.drivePitchOffset += (0 - state.drivePitchOffset) * rec;
        if (Math.abs(state.driveYawOffset) < 0.002) state.driveYawOffset = 0;
      }
      const camYaw = driveCtrl.headingYaw + state.driveYawOffset;
      const sinC = Math.sin(camYaw);
      const cosC = Math.cos(camYaw);
      const driftLag = driveCtrl.isDrifting ? 6.2 : 8.8;
      const wantCamX = driveCtrl.position.x - sinC * 7.2;
      const wantCamZ = driveCtrl.position.z - cosC * 7.2;
      const wantCamY = Math.max(1.45, driveCtrl.position.y + 2.75 + state.drivePitchOffset * 4.2);
      if (runtime.snapCamNextFrame) {
        camera.position.set(wantCamX, wantCamY, wantCamZ);
        runtime.snapCamNextFrame = false;
      } else {
        tmpCamTarget.set(wantCamX, wantCamY, wantCamZ);
        camera.position.lerp(tmpCamTarget, 1 - Math.exp(-driftLag * dt));
      }
      camera.lookAt(driveCtrl.position.x + sinH * 2.4, driveCtrl.position.y + 0.9, driveCtrl.position.z + cosH * 2.4);
    }
  } else if (state.planeMode) {
    // Calm, panoramic flight physics (see src/player/planeFlightMath.ts):
    // Inverted GTA/aviation pitch: W/ArrowUp = Dive | S/ArrowDown = Climb | A/D = Turn | Space = Hold Stop | Shift = Boost
    const turnInput = ((keys['KeyA'] || keys['ArrowLeft']) ? 1 : 0) - ((keys['KeyD'] || keys['ArrowRight']) ? 1 : 0);
    const altInput = computePlaneAltInput(
      !!(keys['KeyW'] || keys['ArrowUp']),
      !!(keys['KeyS'] || keys['ArrowDown']),
      !!(keys['KeyE'] || keys['PageUp']),
      !!keys['PageDown'],
    );
    const boosting = keys['ShiftLeft'] || keys['ShiftRight'];
    const braking = keys['AltLeft'] || keys['AltRight'] || keys['KeyQ'];
    const holdingStop = !!keys['Space'];

    // Smoothly damped yaw rate driving gentle symmetric wing bank
    const yawTarget = holdingStop ? 0 : (turnInput * PLANE_FLIGHT.turnRate);
    state.planeYawRate += (yawTarget - state.planeYawRate) * (1 - Math.exp(-(holdingStop ? PLANE_FLIGHT.stopEase : PLANE_FLIGHT.yawEase) * dt));
    state.charYaw += state.planeYawRate * dt;

    // Hold Space = smooth air-brake hover stop; release Space = smoothly resumes cruise
    const baseCruise = state.planeThrottle;
    const targetSpeed = holdingStop ? 0 : (baseCruise * (braking ? PLANE_FLIGHT.brakeMul : (boosting ? PLANE_FLIGHT.boostMul : 1.0)));
    const speedEase = holdingStop ? PLANE_FLIGHT.stopEase : (targetSpeed > state.planeSpeed ? PLANE_FLIGHT.speedEaseUp : PLANE_FLIGHT.speedEaseDown);
    state.planeSpeed += (targetSpeed - state.planeSpeed) * (1 - Math.exp(-speedEase * dt));
    if ((holdingStop || (baseCruise === 0 && !boosting)) && Math.abs(state.planeSpeed) < 0.25) state.planeSpeed = 0;

    // Gentle speed-scaled climb/dive rate (no sudden vertical rocketing out of city view!)
    const climbScale = Math.max(0.55, Math.min(1.15, Math.sqrt(Math.max(1, state.planeSpeed) / PLANE_FLIGHT.defaultCruise)));
    const climbTarget = holdingStop ? 0 : (altInput * PLANE_FLIGHT.climbRate * climbScale);
    state.planeClimbRate += (climbTarget - state.planeClimbRate) * (1 - Math.exp(-(holdingStop ? PLANE_FLIGHT.stopEase : PLANE_FLIGHT.climbEase) * dt));
    if (holdingStop && Math.abs(state.planeClimbRate) < 0.2) state.planeClimbRate = 0;

    const fx = -Math.sin(state.charYaw);
    const fz = -Math.cos(state.charYaw);
    let nextY = state.pos.y + state.planeClimbRate * dt;
    if (nextY <= PLANE_FLIGHT.minAlt || nextY >= PLANE_FLIGHT.maxAlt) state.planeClimbRate = 0;
    nextY = THREE.MathUtils.clamp(nextY, PLANE_FLIGHT.minAlt, PLANE_FLIGHT.maxAlt);
    const [px, pz] = resolveCollisions(state.pos.x + fx * state.planeSpeed * dt, state.pos.z + fz * state.planeSpeed * dt, nextY, 2.6, true);
    state.pos.x = px;
    state.pos.z = pz;
    state.pos.y = nextY;

    // Subtle, graceful roll & nose pitch in YXZ order
    const targetBank = -(state.planeYawRate / PLANE_FLIGHT.turnRate) * PLANE_FLIGHT.maxBankRad;
    state.planeBank += (targetBank - state.planeBank) * (1 - Math.exp(-PLANE_FLIGHT.bankEase * dt));
    const targetPitch = (holdingStop ? 0 : altInput) * PLANE_FLIGHT.maxPitchRad;
    state.planePitch += (targetPitch - state.planePitch) * (1 - Math.exp(-PLANE_FLIGHT.pitchEase * dt));

    plane.root.position.copy(state.pos);
    plane.root.rotation.order = 'YXZ';
    plane.root.rotation.set(0, state.charYaw, 0);
    plane.model.rotation.order = 'YXZ';
    plane.model.rotation.set(state.planePitch, 0, state.planeBank);

    // Twin jet cone pulse + wingtip beacons + vapor contrails when flying fast
    const speedK = THREE.MathUtils.clamp((state.planeSpeed / Math.max(8, baseCruise) - 1.05) / 0.55, 0, 1);
    const pulse = 0.85 + Math.sin(runtime.clock.elapsedTime * 22) * 0.14 + speedK * 0.55;
    plane.jets.forEach((j) => { j.scale.set(1, pulse, 1); });
    const blink = Math.sin(runtime.clock.elapsedTime * 6) > 0.2;
    plane.lTip.visible = blink;
    plane.rTip.visible = blink;
    livingState.contrailTimer -= dt;
    if (!holdingStop && state.planeSpeed > 15 && livingState.contrailTimer <= 0) {
      livingState.contrailTimer = 0.055;
      const rx = Math.cos(state.charYaw), rz = -Math.sin(state.charYaw);
      [-2.9, 2.9].forEach((ws) => {
        const tp = trailPool[livingState.contrailIdx % TRAIL_COUNT];
        livingState.contrailIdx++;
        tp.x = state.pos.x + rx * ws - fx * 0.8;
        tp.y = state.pos.y + 0.15 + Math.sin(state.planeBank) * (ws * 0.8);
        tp.z = state.pos.z + rz * ws - fz * 0.8;
        tp.yaw = state.charYaw; tp.age = 0; tp.life = 0.65 + speedK * 0.45;
        tp.w = 0.42 + speedK * 0.55;
      });
    }

    // Gentle FOV speed response (62 -> 69 deg, zero disorienting zoom)
    const targetFov = 62 + 7 * speedK;
    if (Math.abs(targetFov - camera.fov) > 0.05) {
      camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-4.0 * dt));
      camera.updateProjectionMatrix();
    }

    // Panoramic free-orbit chase camera angled gently downward over the ENTIRE 12 km² city!
    // Auto-recenters gently behind the jet only after mouse idle >= 2.2 s (never fights manual drag look).
    state.mouseIdleSec += dt;
    if (!runtime.dragging && state.mouseIdleSec >= PLANE_FLIGHT.autoRecenterDelaySec) {
      state.targetYaw += shortestAngleDelta(state.targetYaw, state.charYaw) * (1 - Math.exp(-2.8 * dt));
      state.targetPitch += (PLANE_FLIGHT.defaultLookPitch - state.targetPitch) * (1 - Math.exp(-2.4 * dt));
    }
    state.targetPitch = THREE.MathUtils.clamp(state.targetPitch, PLANE_FLIGHT.minLookPitch, PLANE_FLIGHT.maxLookPitch);
    state.yaw += shortestAngleDelta(state.yaw, state.targetYaw) * (1 - Math.exp(-10.0 * dt));
    state.pitch += (state.targetPitch - state.pitch) * (1 - Math.exp(-10.0 * dt));

    const camArm = Math.max(12.0, state.camDist) * (1 + 0.08 * speedK);
    const camOff = computePlaneCameraOffset(state.yaw, state.pitch, camArm);
    const shakeX = speedK > 0.15 ? Math.sin(runtime.clock.elapsedTime * 31.0) * 0.025 * speedK : 0;
    const shakeY = speedK > 0.15 ? Math.sin(runtime.clock.elapsedTime * 35.3 + 1.7) * 0.018 * speedK : 0;
    const wantCamY = Math.max(10.0, state.pos.y + camOff.dy);
    if (state.planeCamY === null || runtime.snapCamNextFrame) {
      state.planeCamY = wantCamY;
      runtime.snapCamNextFrame = false;
    } else {
      state.planeCamY += (wantCamY - state.planeCamY) * (1 - Math.exp(-5.0 * dt));
    }
    camera.position.set(
      state.pos.x + camOff.dx + shakeX,
      state.planeCamY + shakeY,
      state.pos.z + camOff.dz,
    );
    // Look straight down the camera's own viewing ray ahead of the jet so dragging left/right/down pans cleanly across the city
    const lookX = state.pos.x - Math.sin(state.yaw) * Math.cos(state.pitch) * 24;
    const lookY = state.pos.y + Math.sin(state.pitch) * 24;
    const lookZ = state.pos.z - Math.cos(state.yaw) * Math.cos(state.pitch) * 24;
    camera.lookAt(lookX, lookY, lookZ);
  } else {
    // Smooth GTA camera look damping toward mouse target angles
    state.mouseIdleSec += dt;
    const lookK = 1 - Math.exp(-GTA_MOVE.camLookSmoothRate * dt);
    state.yaw += shortestAngleDelta(state.yaw, state.targetYaw) * lookK;
    state.pitch += (state.targetPitch - state.pitch) * lookK;

    // Camera-relative walking vector
    forward.set(-Math.sin(state.yaw), 0, -Math.cos(state.yaw));
    right.set(Math.cos(state.yaw), 0, -Math.sin(state.yaw));
    const fwdIn = (keys['KeyW'] || keys['ArrowUp'] ? 1 : 0) - (keys['KeyS'] || keys['ArrowDown'] ? 1 : 0);
    const sideIn = (keys['KeyD'] || keys['ArrowRight'] ? 1 : 0) - (keys['KeyA'] || keys['ArrowLeft'] ? 1 : 0);
    moveDir.set(0, 0, 0);
    if (fwdIn !== 0) moveDir.addScaledVector(forward, fwdIn);
    if (sideIn !== 0) moveDir.addScaledVector(right, sideIn);

    const hasInput = moveDir.lengthSq() > 0.001;
    const running = !!(keys['ShiftLeft'] || keys['ShiftRight']);
    const slowWalk = !!(keys['AltLeft'] || keys['AltRight']);
    const targetSpeed = hasInput
      ? (running ? GTA_MOVE.sprintSpeed : (slowWalk ? GTA_MOVE.slowWalkSpeed : GTA_MOVE.walkSpeed))
      : 0;
    if (hasInput) moveDir.normalize();

    // Smooth GTA inertia velocity (snappy accel/decel + lighter mid-air steering)
    const vel = stepWalkVelocity(state.velX, state.velZ, moveDir.x, moveDir.z, targetSpeed, state.onGround, dt);
    state.velX = vel.vx;
    state.velZ = vel.vz;
    const moving = vel.speed > 0.15;

    if (moving) {
      const [nx, nz] = resolveCollisions(state.pos.x + state.velX * dt, state.pos.z + state.velZ * dt, state.pos.y, 0.25);
      state.pos.x = nx;
      state.pos.z = nz;
      // Rotate smoothly toward actual velocity direction (zero snap-spin!)
      const targetYaw = Math.atan2(-state.velX, -state.velZ);
      const diff = shortestAngleDelta(state.charYaw, targetYaw);
      state.charYaw += diff * (1 - Math.exp(-GTA_MOVE.turnRate * dt));
      state.walkPhase += dt * (vel.speed * 1.9);
    }

    // GTA camera auto-recenter ONLY when moving forward & mouse idle >= 1.6 s (never spins on A/D strafe!)
    if (!runtime.dragging && document.pointerLockElement !== renderer.domElement && !state.firstPerson) {
      const recDelta = computeAutoRecenterDelta(
        state.charYaw,
        state.targetYaw,
        fwdIn > 0 && Math.abs(sideIn) === 0,
        state.mouseIdleSec,
        dt,
      );
      if (recDelta !== 0) state.targetYaw += recDelta;
    }

    // GTA jump physics: coyote time (0.10 s), input buffer (0.12 s), asymmetric rising/falling gravity!
    const wasOnGround = state.onGround;
    const prevVy = state.velY;
    state.coyoteTimer = wasOnGround ? 0.10 : Math.max(0, state.coyoteTimer - dt);
    state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - dt);
    if (state.jumpBufferTimer > 0 && state.coyoteTimer > 0) {
      state.velY = GTA_MOVE.jumpVel;
      state.onGround = false;
      state.coyoteTimer = 0;
      state.jumpBufferTimer = 0;
      // Athletic forward leap kick when jumping from a sprint!
      if (vel.speed > 4.0) {
        const inv = 1 / Math.max(0.01, vel.speed);
        state.velX += state.velX * inv * 0.9;
        state.velZ += state.velZ * inv * 0.9;
      }
      spawnDustBurst(state.pos.x, state.pos.y, state.pos.z, 3, 0.72);
    }
    const grav = state.velY > 0 ? 16.5 : 23.5; // crisp, readable GTA jump arc & weighty landing!
    state.velY -= grav * dt;
    state.pos.y += state.velY * dt;
    const groundY = getGroundHeight(state.pos.x, state.pos.z);
    if (state.pos.y <= groundY) {
      if (!wasOnGround && prevVy < -3.2) {
        const hitK = Math.min(1.0, Math.abs(prevVy) / 10.5);
        livingState.squashY = 1.0 - 0.16 * hitK;
        livingState.camDipY = -0.20 * hitK;
        spawnDustBurst(state.pos.x, groundY, state.pos.z, 6, 0.95 + hitK * 0.55);
        playLandingThud(hitK);
      }
      state.pos.y += (groundY - state.pos.y) * (1 - Math.exp(-20 * dt));
      if (Math.abs(state.pos.y - groundY) < 0.01) state.pos.y = groundY;
      state.velY = 0;
      state.onGround = true;
    }
    if (moving && state.onGround) {
      playFootstep(vel.speed >= 6.5);
      if (vel.speed >= 7.2) {
        livingState.sprintDustTimer -= dt;
        if (livingState.sprintDustTimer <= 0) {
          livingState.sprintDustTimer = 0.24;
          spawnDustBurst(state.pos.x, state.pos.y, state.pos.z, 2, 0.45);
        }
      }
    }
    // Damped spring recovery for landing squash & camera dip
    livingState.squashY += (1.0 - livingState.squashY) * (1 - Math.exp(-14 * dt));
    livingState.camDipY += (0.0 - livingState.camDipY) * (1 - Math.exp(-12 * dt));

    // Animate character rig with speed-matched cadence + subtle airborne GTA lean!
    player.root.position.copy(state.pos);
    player.root.rotation.y = state.charYaw;
    const wantAirLean = !state.onGround ? THREE.MathUtils.clamp(-state.velY * 0.022, -0.16, 0.14) : 0;
    player.root.rotation.x += (wantAirLean - player.root.rotation.x) * (1 - Math.exp(-12 * dt));
    player.root.scale.set(1 + (1 - livingState.squashY) * 0.5, livingState.squashY, 1 + (1 - livingState.squashY) * 0.5);
    if (player.rbRig) {
      const { clip } = resolveRocketboxClip({ speedMs: vel.speed });
      const nativeSpd = Math.max(0.65, player.rbRig.getNativeSpeed(clip));
      const matchedScale = !state.onGround
        ? 0.25
        : (clip === 'idle_breathe' || clip === 'wave'
            ? 1.0
            : THREE.MathUtils.clamp(vel.speed / nativeSpd, 0.75, 2.05));
      player.rbRig.setClip(clip, 0.22);
      // Drive real-time 3-phase GTA/Vice City airborne knee-tuck & raised-arms pose over Bip01 bones
      player.rbRig.setAirborneState(state.onGround, state.velY, vel.speed);
      player.rbRig.update(dt, 0, matchedScale);
    } else if (player.rig) {
      const pClip = resolveHumanClip({
        speedMs: vel.speed,
        onGround: state.onGround,
      });
      const refSpeed = pClip === 'Sprint' ? GTA_MOVE.sprintSpeed : (pClip === 'Jog' ? 6.2 : GTA_MOVE.walkSpeed);
      const timeScale = pClip === 'Idle' || pClip === 'Jump' ? 1.0 : vel.speed / refSpeed;
      player.rig.setClip(pClip, pClip === 'Jump' ? 0.12 : 0.20);
      player.rig.update(dt, 0, timeScale);
    } else if (!state.onGround) {
      // Fallback procedural explorer character GTA airborne tuck pose (both knees up & arms raised!)
      const k = 1 - Math.exp(-14 * dt);
      const phase = THREE.MathUtils.clamp(state.velY / 5.2, -1, 1);
      const legTuck = phase >= 0 ? 0.78 : 0.42;
      player.legL.rotation.x += (-legTuck - player.legL.rotation.x) * k;
      player.legR.rotation.x += (-legTuck * 0.92 - player.legR.rotation.x) * k;
      player.armL.rotation.x += (-1.25 - player.armL.rotation.x) * k;
      player.armR.rotation.x += (-1.25 - player.armR.rotation.x) * k;
      player.armL.rotation.z += (-0.42 - player.armL.rotation.z) * k;
      player.armR.rotation.z += (0.42 - player.armR.rotation.z) * k;
    } else if (moving && state.onGround) {
      const swing = Math.sin(state.walkPhase) * Math.min(0.9, vel.speed / 10);
      player.legL.rotation.x = swing;
      player.legR.rotation.x = -swing;
      player.armL.rotation.x = -swing * 0.8;
      player.armR.rotation.x = swing * 0.8;
      player.armL.rotation.z *= Math.exp(-10 * dt);
      player.armR.rotation.z *= Math.exp(-10 * dt);
      player.body.position.y = Math.abs(Math.sin(state.walkPhase * 2)) * 0.05;
    } else {
      const damp = Math.exp(-10 * dt);
      player.legL.rotation.x *= damp;
      player.legR.rotation.x *= damp;
      player.armL.rotation.x *= damp;
      player.armR.rotation.x *= damp;
      player.armL.rotation.z *= damp;
      player.armR.rotation.z *= damp;
      player.body.position.y = Math.sin(runtime.clock.elapsedTime * 2.2) * 0.015;
    }

    // Position camera (GTA over-the-shoulder 3rd-person orbit or crisp 1st-person eye-level)
    if (state.firstPerson) {
      camera.position.set(state.pos.x, state.pos.y + 1.62 + livingState.camDipY, state.pos.z);
      tmpLookAt.set(
        camera.position.x - Math.sin(state.yaw) * Math.cos(state.pitch) * 10,
        camera.position.y + Math.sin(state.pitch) * 10,
        camera.position.z - Math.cos(state.yaw) * Math.cos(state.pitch) * 10
      );
      camera.lookAt(tmpLookAt);
    } else {
      const camTarget = computeGtaCameraTarget({
        posX: state.pos.x,
        posY: state.pos.y,
        posZ: state.pos.z,
        yaw: state.yaw,
        pitch: state.pitch,
        desiredDist: state.camDist,
        camDipY: livingState.camDipY,
        getGroundHeight,
        isBlocked: (tx, ty, tz) => {
          for (const c of colliders) {
            if (c.maxY !== undefined && ty > c.maxY) continue;
            if (c.minY !== undefined && ty < c.minY) continue;
            if (tx > c.minX - 0.15 && tx < c.maxX + 0.15 && tz > c.minZ - 0.15 && tz < c.maxZ + 0.15) {
              return true;
            }
          }
          if (ty < 1.3) {
            for (const tc of tableColliders) {
              if (Math.hypot(tx - tc.x, tz - tc.z) < tc.r + 0.1) return true;
            }
          }
          return false;
        },
      });
      if (runtime.snapCamNextFrame || camTarget.blocked) {
        // Snap immediately when pulled in by a wall so camera never clips inside buildings!
        camera.position.copy(camTarget.targetPos);
        runtime.snapCamNextFrame = false;
      } else {
        camera.position.lerp(camTarget.targetPos, 1 - Math.exp(-16 * dt));
      }
      camera.lookAt(camTarget.pivot);
    }
  }

  // Gentle FOV return in walk mode
  if (!state.planeMode && !state.driveMode && Math.abs(camera.fov - 62) > 0.1) {
    camera.fov += (62 - camera.fov) * Math.min(1, dt * 5);
    camera.updateProjectionMatrix();
  }

  // Animate floating dust/fireflies & occasional shooting stars!
  skyDust.rotation.y += dt * 0.015;
  if (starMat.opacity > 0.5) {
    meteorState.timer -= dt;
    if (meteorState.timer <= 0 && meteorState.life <= 0) {
      meteor.position.set((Math.random() - 0.5) * 260, 120 + Math.random() * 60, -210);
      meteorState.life = 0.75;
      meteorState.timer = 4.5 + Math.random() * 6.0;
    }
    if (meteorState.life > 0) {
      meteorState.life -= dt;
      meteor.position.x -= dt * 165;
      meteor.position.y -= dt * 55;
      meteorMat.opacity = Math.max(0, Math.sin((meteorState.life / 0.75) * Math.PI) * 0.9);
    } else {
      meteorMat.opacity = 0;
    }
  } else {
    meteorMat.opacity = 0;
  }

  // Animate floating hot-air balloons with realistic staggered propane burner pulses + cruising blimp!
  const bNightK = Math.max(0.18, starMat.opacity);
  balloons.forEach((b, bi) => {
    const t = runtime.clock.elapsedTime * b.base.sp + b.phase;
    b.g.position.x = b.base.x + Math.cos(t) * b.base.rad * 0.45;
    b.g.position.z = b.base.z + Math.sin(t) * b.base.rad * 0.35;
    b.g.position.y = b.base.y + Math.sin(t * 1.8) * 2.8;
    b.g.rotation.y = t * 0.3;
    if (b.uBurnerIntensity) {
      const elapsed = runtime.clock.elapsedTime;
      const ph = bi * 2.17;
      const cycle = (elapsed * 0.09 + ph) % 1.0;
      const ss = (e0: number, e1: number, x: number) => {
        const k = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
        return k * k * (3 - 2 * k);
      };
      const burst = ss(0.0, 0.04, cycle) * (1.0 - ss(0.18, 0.28, cycle));
      const flicker = 0.88 + 0.12 * Math.sin(elapsed * 23.0 + ph * 5.0) * Math.sin(elapsed * 11.7);
      b.uBurnerIntensity.value = (0.14 + 0.86 * burst * flicker) * bNightK;
    }
  });
  blimp.position.x += dt * 7.5;
  blimp.position.y = 108 + Math.sin(runtime.clock.elapsedTime * 0.6) * 2.2;
  bannerTex.offset.x = (runtime.clock.elapsedTime * 0.14) % 1;
  if (blimp.position.x > 165) blimp.position.x = -165;
  updateSilverZeppelins(dt, runtime.clock.elapsedTime, timeOrder[runtime.timeIdx]);

  livingState.uTime.value = runtime.clock.elapsedTime;

  // (B1) Alive CyberHub pedestrians: steering avoidance, player proximity glance/wave/sidestep & articulated gait!
  const nowT = runtime.clock.elapsedTime;
  for (let ni = 0; ni < npcs.length; ni++) {
    const n = npcs[ni];
    n.waveCooldown = Math.max(0, n.waveCooldown - dt);
    if (n.waveTimer > 0) n.waveTimer = Math.max(0, n.waveTimer - dt);

    const targetX = n.dir > 0 ? n.path.bx : n.path.ax;
    const targetZ = n.dir > 0 ? n.path.bz : n.path.az;
    let dxT = targetX - n.hx, dzT = targetZ - n.hz;
    const dGoal = Math.hypot(dxT, dzT);
    if (dGoal < 0.75) { n.dir *= -1; }
    let vx = dGoal > 0.01 ? dxT / dGoal : 0;
    let vz = dGoal > 0.01 ? dzT / dGoal : 0;

    // Soft steering repulsion from umbrella café tables
    for (const tc of tableColliders) {
      const rx = n.hx - tc.x, rz = n.hz - tc.z;
      const rd = Math.hypot(rx, rz);
      const clear = tc.r + 0.85;
      if (rd > 0.01 && rd < clear) {
        const push = (clear - rd) / clear * 2.2;
        vx += (rx / rd) * push; vz += (rz / rd) * push;
      }
    }
    // Player personal-space sidestep & friendly wave reaction!
    let distP = 999;
    if (!state.planeMode) {
      const px = n.hx - state.pos.x, pz = n.hz - state.pos.z;
      distP = Math.hypot(px, pz);
      if (distP > 0.01 && distP < 2.2) {
        const push = (2.2 - distP) / 2.2 * 2.6;
        vx += (px / distP) * push + (-pz / distP) * 0.65 * n.sidestepSign;
        vz += (pz / distP) * push + (px / distP) * 0.65 * n.sidestepSign;
      }
      if (distP < 3.2 && n.waveCooldown <= 0 && n.pose === 'walk' && (ni % 3 === 0)) {
        n.waveTimer = 1.15;
        n.waveCooldown = 14.0;
      }
    }
    // Anti-clump neighbor separation (1.85m quadratic repulsion + right-hand pass bias!)
    for (let nj = 0; nj < npcs.length; nj++) {
      if (ni === nj) continue;
      const o = npcs[nj];
      const nx = n.hx - o.hx, nz = n.hz - o.hz;
      const nd = Math.hypot(nx, nz);
      if (nd > 0.01 && nd < 1.85) {
        const kSep = (1.85 - nd) / 1.85;
        const push = kSep * kSep * 2.4;
        vx += (nx / nd) * push + (-nz / nd) * 0.25;
        vz += (nz / nd) * push + (nx / nd) * 0.25;
      }
    }
    const vLen = Math.hypot(vx, vz) || 1;
    const speedMul = n.waveTimer > 0 ? 0.15 : 1.0;
    // Gently blend Yuka MIT autonomous steering velocity (separation + table avoidance)
    const ya = n.yukaAgent;
    if (ya) {
      ya.vehicle.position.set(n.hx, 0, n.hz);
      const yvx = ya.vehicle.velocity.x;
      const yvz = ya.vehicle.velocity.z;
      const yl = Math.hypot(yvx, yvz);
      if (yl > 0.05) {
        vx = vx * 0.65 + (yvx / yl) * 0.35;
        vz = vz * 0.65 + (yvz / yl) * 0.35;
      }
    }
    const nvLen = Math.hypot(vx, vz) || 1;
    // Clamp per-frame step so zero sudden rubber-banding or teleports happen around corners
    const maxStep = Math.min(n.speedM * speedMul * dt, n.speedM * 0.05 * 1.5);
    n.hx += (vx / nvLen) * maxStep;
    n.hz += (vz / nvLen) * maxStep;
    n.g.position.set(n.hx, n.path.y, n.hz);

    let wantYaw = Math.atan2(-vx, -vz);
    if (!state.planeMode && distP < 4.8 && n.waveTimer > 0) {
      wantYaw = Math.atan2(-(state.pos.x - n.hx), -(state.pos.z - n.hz));
    }
    const yawDelta = Math.atan2(Math.sin(wantYaw - n.curYaw), Math.cos(wantYaw - n.curYaw));
    n.curYaw += yawDelta * (1 - Math.exp(-5.0 * dt));
    n.g.rotation.y = n.curYaw;

    if (n.rbRig) {
      n.g.position.y = n.path.y;
      n.g.rotation.z = 0;
      const curNpcSpeed = n.waveTimer > 0 ? 0 : n.speedM * speedMul;
      const { clip } = resolveRocketboxClip({
        speedMs: curNpcSpeed,
        waving: n.waveTimer > 0,
      });
      const nativeSpd = Math.max(0.65, n.rbRig.getNativeSpeed(clip));
      const matchedScale = clip === 'wave' || clip === 'idle_breathe'
        ? 1.0
        : THREE.MathUtils.clamp(curNpcSpeed / nativeSpd, 0.72, 1.55);
      n.rbRig.setClip(clip, 0.24);
      if (!state.planeMode && distP < 5.5) {
        const toPlayerYaw = Math.atan2(-(state.pos.x - n.hx), -(state.pos.z - n.hz));
        const headRel = Math.atan2(Math.sin(toPlayerYaw - n.curYaw), Math.cos(toPlayerYaw - n.curYaw));
        n.rbRig.setHeadLookYaw(headRel);
      } else {
        n.rbRig.setHeadLookYaw(0);
      }
      // World-space distance to camera (never throttle within 35 m!)
      const distCam = Math.hypot(n.hx - camera.position.x, n.path.y - camera.position.y, n.hz - camera.position.z);
      n.rbRig.update(dt, distCam, matchedScale);
    } else if (n.rig) {
      n.g.position.y = n.path.y;
      n.g.rotation.z = 0;
      const nClip = resolveHumanClip({
        speedMs: n.speedM * speedMul,
        onGround: true,
        waving: n.waveTimer > 0,
      });
      n.rig.setClip(nClip, 0.22);
      // Subtle head glance toward nearby walking player (+-35 deg clamp inside HumanRig)
      if (!state.planeMode && distP < 5.5) {
        const toPlayerYaw = Math.atan2(-(state.pos.x - n.hx), -(state.pos.z - n.hz));
        const headRel = Math.atan2(Math.sin(toPlayerYaw - n.curYaw), Math.cos(toPlayerYaw - n.curYaw));
        n.rig.setHeadLookYaw(headRel);
      } else {
        n.rig.setHeadLookYaw(0);
      }
      const distCam = Math.hypot(n.hx - camera.position.x, n.hz - camera.position.z);
      n.rig.update(dt, distCam);
    } else {
      const stride = nowT * 7.2 + n.phase;
      const sw = Math.sin(stride) * (n.waveTimer > 0 ? 0.1 : 0.48);
      n.legL.rotation.x = sw;
      n.legR.rotation.x = -sw;
      n.g.position.y = n.path.y + Math.abs(Math.sin(stride)) * 0.055 * speedMul;
      n.g.rotation.z = Math.sin(stride) * 0.035 * speedMul;
      if (n.waveTimer > 0) {
        n.armR.rotation.x = 2.65;
        n.armR.rotation.z = -0.35 + Math.sin(nowT * 13.0) * 0.35;
        n.armL.rotation.x = 0.0;
      } else if (n.pose === 'walk') {
        n.armR.rotation.z = 0;
        n.armL.rotation.x = -sw * 0.72;
        n.armR.rotation.x = sw * 0.72;
      }
    }
  }
  updateYukaCrowd(dt, state.pos.x, state.pos.z, !state.planeMode && state.pos.y < 2.2);
  // Seated cafe guests (Rocketbox motion-captured sit_table_idle -> human_rig Sit fallback)
  for (const d of diners) {
    if (d.rbRig) {
      const dCam = Math.hypot(d.g.position.x - camera.position.x, d.g.position.z - camera.position.z);
      d.rbRig.update(dt, dCam, 1.0);
    } else if (d.rig) {
      const dCam = Math.hypot(d.g.position.x - camera.position.x, d.g.position.z - camera.position.z);
      d.rig.update(dt, dCam);
    } else if (d.pose === 'eat') {
      d.armR.rotation.x = 1.18 + Math.sin(nowT * 2.1 + d.phase) * 0.32;
    }
  }

  // (B2) Update 24 living birds: startled CyberHub plaza pigeons + soaring urban birds!
  for (let i = 0; i < BIRD_COUNT; i++) {
    const b = birds[i];
    let flapFreq = 1.0, flapAmp = 0.0;
    if (b.isPigeon) {
      const dp = state.planeMode ? 99 : Math.hypot(b.x - state.pos.x, b.z - state.pos.z);
      if (dp < 3.8 && b.scared <= 0.1) b.scared = 10.0 + Math.random() * 4.0;
      if (b.scared > 0) {
        b.scared -= dt;
        const ang = nowT * 1.45 + b.phase;
        const tx = 11 + Math.cos(ang) * b.orbitR;
        const tz = 1.5 + Math.sin(ang) * b.orbitR;
        const ty = b.scared > 2.2 ? (7.5 + Math.sin(ang * 2) * 2.5) : b.baseY;
        const dx = tx - b.x, dz = tz - b.z;
        b.x += dx * dt * 1.8; b.z += dz * dt * 1.8; b.y += (ty - b.y) * dt * 2.4;
        b.yaw = Math.atan2(-dx, -dz);
        flapFreq = 18.0; flapAmp = 0.32;
      } else {
        // Calm strut & occasional head-peck dip cleanly on top of plaza pavers (avoiding umbrella tables!)
        const ang = nowT * 0.24 + b.phase;
        let tx = b.homeX + Math.sin(ang) * 0.85;
        let tz = b.homeZ + Math.cos(ang * 1.3) * 0.85;
        for (const tc of tableColliders) {
          const rx = tx - tc.x, rz = tz - tc.z;
          const rd = Math.hypot(rx, rz);
          if (rd > 0.001 && rd < tc.r + 0.85) {
            tx = tc.x + (rx / rd) * (tc.r + 0.85);
            tz = tc.z + (rz / rd) * (tc.r + 0.85);
          }
        }
        b.yaw = Math.atan2(-(tx - b.x), -(tz - b.z));
        b.x = tx; b.z = tz; b.y = b.baseY + Math.max(0, Math.sin(nowT * 5 + b.phase)) * 0.035;
        b.peck = Math.max(0, Math.sin(nowT * 4.2 + b.phase * 1.7)) > 0.72 ? 0.32 : 0.0;
        flapFreq = 2.0; flapAmp = 0.015;
      }
    } else {
      const ang = nowT * b.orbitSpeed + b.phase;
      const nx = b.homeX + Math.cos(ang) * b.orbitR;
      const nz = b.homeZ + Math.sin(ang) * (b.orbitR * 0.65);
      b.yaw = Math.atan2(-(nx - b.x), -(nz - b.z));
      b.x = nx; b.z = nz; b.y = b.baseY + Math.sin(ang * 2.2) * 2.2;
      b.peck = 0;
      const gliding = Math.sin(nowT * 0.55 + b.phase) > 0.2;
      flapFreq = gliding ? 1.5 : 5.5; flapAmp = gliding ? 0.03 : 0.22;
    }
    birdWingData[i * 2] = flapFreq;
    birdWingData[i * 2 + 1] = flapAmp;
    birdDummy.position.set(b.x, b.y, b.z);
    birdDummy.rotation.set(b.peck || 0, b.yaw, 0);
    birdDummy.scale.setScalar(b.isPigeon ? 1.25 : 1.55);
    birdDummy.updateMatrix();
    birdMesh.setMatrixAt(i, birdDummy.matrix);
  }
  birdMesh.instanceMatrix.needsUpdate = true;
  birdGeo.attributes.aWing.needsUpdate = true;

  // (D2) Update pooled dust puffs & wingtip contrails
  for (let i = 0; i < DUST_COUNT; i++) {
    const p = dustPool[i];
    p.age += dt;
    if (p.age >= p.life) {
      fxDummy.position.set(0, -999, 0); fxDummy.scale.setScalar(0.001);
    } else {
      const k = p.age / p.life;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      fxDummy.position.set(p.x, p.y, p.z);
      fxDummy.rotation.set(0, state.yaw, 0);
      fxDummy.scale.setScalar(p.scale * (0.6 + k * 1.4) * (1 - k * 0.7));
    }
    fxDummy.updateMatrix();
    dustPuffMesh.setMatrixAt(i, fxDummy.matrix);
  }
  dustPuffMesh.instanceMatrix.needsUpdate = true;
  for (let i = 0; i < TRAIL_COUNT; i++) {
    const p = trailPool[i];
    p.age += dt;
    if (p.age >= p.life || state.planeSpeed < 16) {
      fxDummy.position.set(0, -999, 0); fxDummy.scale.setScalar(0.001);
    } else {
      const k = p.age / p.life;
      fxDummy.position.set(p.x, p.y, p.z);
      fxDummy.rotation.set(0, p.yaw, 0);
      fxDummy.scale.set(p.w * (1 - k * 0.85), 1, 0.85 + k * 0.35);
    }
    fxDummy.updateMatrix();
    trailMesh.setMatrixAt(i, fxDummy.matrix);
  }
  trailMesh.instanceMatrix.needsUpdate = true;

  // Animate feathery drifting clouds & monsoon rain!
  cloudGroup.children.forEach((cl) => {
    cl.position.x += dt * (cl.userData.speed || 1.8);
    if (cl.position.x > 240) cl.position.x = -240;
  });
  if (rainDrops.visible) {
    const rp = rainGeo.attributes.position.array;
    for (let i = 0; i < rainCount; i++) {
      const idx6 = i * 6;
      rp[idx6 + 1] -= dt * 64;
      rp[idx6] -= dt * 8;
      if (rp[idx6 + 1] < 0) {
        rp[idx6] = (Math.random() - 0.5) * 160;
        rp[idx6 + 1] = 86 + Math.random() * 14;
      }
      rp[idx6 + 3] = rp[idx6] - 0.45;
      rp[idx6 + 4] = rp[idx6 + 1] - 3.6;
      rp[idx6 + 5] = rp[idx6 + 2];
    }
    rainGeo.attributes.position.needsUpdate = true;
    // Re-center rain volume on camera Y so Monsoon rain falls right around the Mini-Jet even at Alt 185m+!
    rainDrops.position.set(camera.position.x, Math.max(0, camera.position.y - 44), camera.position.z);
    rainMat.opacity = camera.position.y > 30 ? 0.68 : 0.48;
  }

  // (C3) Hero Rapid Metro kinematic station stop/dwell at Station_Concourse + chime + pass-by camera micro-rumble!
  const stopPos = 104.0;
  if (livingState.metroDwell > 0) {
    livingState.metroDwell -= dt;
    livingState.metroVel *= Math.exp(-10 * dt);
    if (livingState.metroDwell <= 0) { livingState.metroChimed = false; livingState.metroPos += 2.0; }
  } else {
    const distToStop = stopPos - livingState.metroPos;
    if (distToStop > 0 && distToStop < 32.0) {
      livingState.metroVel = Math.max(0.8, 14.0 * Math.sqrt(distToStop / 32.0));
      if (distToStop < 1.2) {
        livingState.metroVel = 0;
        livingState.metroDwell = 4.5;
        if (!livingState.metroChimed) {
          livingState.metroChimed = true;
          const dPlayer = Math.hypot(state.pos.x - (-80 + livingState.metroPos), state.pos.z - 45.2);
          playMetroChime(dPlayer);
        }
      }
    } else {
      livingState.metroVel += (14.0 - livingState.metroVel) * (1 - Math.exp(-1.8 * dt));
    }
    livingState.metroPos = (livingState.metroPos + livingState.metroVel * dt) % 240;
  }
  metroGroup.position.x = -80 + livingState.metroPos;
  const metroDistP = Math.hypot(state.pos.x - metroGroup.position.x, state.pos.z - 45.2, state.pos.y - 10);
  if (metroDistP < 38 && livingState.metroVel > 2) {
    const kR = Math.pow(1 - metroDistP / 38, 2) * (livingState.metroVel / 14);
    camera.position.y += Math.sin(nowT * 46) * 0.038 * kR;
  }

  const activeDims = driveCtrl.getActiveHalfExtents();
  const playerVehLight = state.driveMode
    ? {
        x: driveCtrl.position.x,
        y: Math.max(0, driveCtrl.position.y - 0.52),
        z: driveCtrl.position.z,
        forwardX: Math.sin(driveCtrl.headingYaw),
        forwardZ: Math.cos(driveCtrl.headingYaw),
        halfLen: activeDims.halfLen,
        halfWid: activeDims.halfWid,
        isBraking: driveCtrl.isBraking,
        singleLamp: activeDims.singleLamp,
      }
    : null;
  updateTrafficAndStreams(dt, nowT, cruiseVehLight ?? playerVehLight);
  updateEnterHint();
  updateGisSignals(nowT);
  // (D3) Dynamic Web Audio Ambient & SFX bus modulation
  if (sfxState.enabled && sfxState.gain && audioCtx && audioCtx.state === 'running') {
    const at = audioCtx.currentTime;
    const altK = Math.max(0, 1 - state.pos.y / 140);
    sfxState.cityGain.gain.setTargetAtTime(0.08 + 0.24 * altK, at, 0.25);
    const cafeDist = Math.hypot(state.pos.x - 11, state.pos.z - 2);
    const cafeK = (!state.planeMode && cafeDist < 48) ? Math.pow(1 - cafeDist / 48, 1.4) : 0;
    sfxState.cafeGain.gain.setTargetAtTime(0.16 * cafeK, at, 0.25);
    const airSpeed = state.planeMode ? (keys['Space'] ? 0 : state.planeSpeed) : 0;
    sfxState.windGain.gain.setTargetAtTime(state.planeMode ? Math.min(0.32, 0.04 + airSpeed * 0.005) : (rainDrops.visible ? 0.14 : 0.04), at, 0.18);
    sfxState.windFilter.frequency.setTargetAtTime(260 + airSpeed * 18, at, 0.18);
    sfxState.rainGain.gain.setTargetAtTime(rainDrops.visible ? 0.20 : 0.0, at, 0.25);
    if (document.hidden) {
      sfxState.metroGain.gain.setTargetAtTime(0, at, 0.05);
      if (sfxState.metroHumGain) sfxState.metroHumGain.gain.setTargetAtTime(0, at, 0.05);
    } else {
      // Track ALL 6 moving 4-coach trains + hero Cyber City metro with true radial Doppler!
      const trains: MetroAudioTrain[] = [{
        centerX: metroGroup.position.x, centerY: 10.0, centerZ: 45.2,
        fwdX: 1, fwdZ: 0, speedMs: livingState.metroVel, halfLen: 36,
      }];
      for (const dtTr of livingState.distTrains) {
        const coaches = dtTr.coaches as THREE.Group[] | undefined;
        const mid = coaches && coaches[1] ? coaches[1] : coaches?.[0];
        if (!mid) continue;
        const yaw = mid.rotation.y;
        trains.push({
          centerX: mid.position.x,
          centerY: mid.position.y,
          centerZ: mid.position.z,
          fwdX: Math.sin(yaw),
          fwdZ: Math.cos(yaw),
          speedMs: dtTr.vel ?? 0,
          halfLen: 44,
        });
      }
      const mp = computeNearestMetroAudio(camera.position.x, camera.position.y, camera.position.z, trains);
      sfxState.metroGain.gain.setTargetAtTime(mp.targetGain, at, 0.07);
      if (sfxState.metroFilter) sfxState.metroFilter.frequency.setTargetAtTime(mp.cutoffHz, at, 0.07);
      if (sfxState.metroHumGain) sfxState.metroHumGain.gain.setTargetAtTime(mp.targetGain * 0.34, at, 0.07);
      if (sfxState.metroOsc) sfxState.metroOsc.frequency.setTargetAtTime(mp.finalFreqHz, at, 0.07);
    }
    sfxState.jetGain.gain.setTargetAtTime(state.planeMode ? Math.min(0.12, 0.02 + airSpeed * 0.0018) : 0.0, at, 0.18);
    if (sfxState.jetOsc) sfxState.jetOsc.frequency.setTargetAtTime(85 + airSpeed * 2.1, at, 0.15);
  }

  // Gentle ICAO Annex 14 ~0.5 Hz pulse on >=45m DGCA crimson aviation beacons
  if (envScatterRefs.beaconMesh && envScatterRefs.beaconMesh.visible && envScatterRefs.beacons.length > 0) {
    const bm = envScatterRefs.beaconMesh;
    const dmy = envScatterRefs.beaconDummy;
    const nowSec = performance.now() * 0.001;
    for (let i = 0; i < envScatterRefs.beacons.length; i++) {
      const b = envScatterRefs.beacons[i];
      const pulse = 0.55 + 0.45 * Math.sin(nowSec * 3.14 + b[3]);
      dmy.position.set(b[0], b[1], b[2]);
      dmy.rotation.set(0, 0, 0);
      dmy.scale.setScalar(6.5 + pulse * 6.5);
      dmy.updateMatrix();
      bm.setMatrixAt(i, dmy.matrix);
    }
    bm.instanceMatrix.needsUpdate = true;
  }

  // Dynamic near-plane protection & gentle aerial haze clearing above 25 m so the full 12 km² city reads clearly!
  const wantNear = (ENABLE_GIS && state.planeMode && state.pos.y > 40) ? 1.2 : 0.12;
  if (Math.abs(camera.near - wantNear) > 0.01) {
    camera.near = wantNear;
    camera.updateProjectionMatrix();
  }
  const activeFog = scene.fog as THREE.FogExp2 | null;
  if (activeFog) {
    const themeBaseFog = TIME_MODES[timeOrder[runtime.timeIdx]].fogDensity;
    const baseDensity = ENABLE_GIS ? themeBaseFog * 0.30 : themeBaseFog;
    activeFog.density = baseDensity * computeAerialFogScale(state.planeMode, state.pos.y);
  }
  zoneEl.textContent = cruiseCtrl.active
    ? `✨ Vibe Ride · ${cruiseCtrl.preset === 'zeppelin' ? 'Silver Zeppelin Sky Orbit' : 'NH-48 Sports Coupe Cruise'}`
    : (state.planeMode
    ? (() => {
        const nearest = findNearestGisLandmark(state.pos.x, state.pos.z);
        return formatAerialLocationLabel(
          state.pos.x, state.pos.z, state.pos.y, state.planeSpeed, state.charYaw,
          !!keys['Space'], nearest?.name, nearest?.distM,
        );
      })()
    : (state.driveMode
      ? `🚗 ${driveCtrl.getVisualLabel()} · ${driveCtrl.kmh} km/h${driveCtrl.isFlipped ? ' · Press R to flip' : ''}`
      : detectZone(state.pos.x, state.pos.z)));
  // Texel-snap the hero directional shadow camera while walking/driving so shadows never shimmer
  if (!state.planeMode) {
    const [sx, sz] = snapShadowCenterXZ(state.pos.x, state.pos.z, 230, 2048);
    sun.target.position.set(sx, 0, sz);
    sun.position.set(sx - 90, 68, sz + 85);
    sun.target.updateMatrixWorld();
  }
  const frameNow = performance.now();
  if (frameNow - lastMinimapDraw >= 66) {
    lastMinimapDraw = frameNow;
    drawMinimap();
  }
  if (ENABLE_DEBUG) renderer.info.reset();
  // Low tier / ?bloom=0 bypasses EffectComposer completely for direct GPU rendering (git-city pattern)
  if (USE_BLOOM) {
    composer.render();
  } else {
    renderer.render(scene, camera);
  }
  if (ENABLE_GIS) {
    updateInstanceCulling(gisState.root, camera, frameNow);
    if (frameNow - gisState.lastTick > 250) {
      gisState.lastTick = frameNow;
      tickGisStreaming();
      updateRooftopProps(camera.position);
    }
  }
  if (debugHud && frameNow - lastDebugUpdate > 250) {
    lastDebugUpdate = frameNow;
    const calls = renderer.info.render.calls;
    const tris = renderer.info.render.triangles;
    const trisK = tris >= 1e6 ? `${(tris / 1e6).toFixed(2)}M` : `${Math.round(tris / 1000)}k`;
    debugHud.textContent =
      `FPS ${smoothedFps.toFixed(0)} | Calls ${calls}/300 | Tris ${trisK}/1.5M | Geoms ${renderer.info.memory.geometries} | Tex ${renderer.info.memory.textures}` +
      (USE_HERO_OPT ? ' | Hero:opt' : '') +
      (ENABLE_GIS ? ` | L1:${gisState.l1Count} L2:${gisState.l2Count} Meta:${gisState.metaByTile.size}` : '');
  }
}

initHeroLoader();
initGisStreamer(() => {});
initYukaCrowd(npcs, tableColliders);
void initHumanRigs();
void initRocketboxHumans();
void initRealisticTrafficModels();
void initSilverZeppelins(scene, blimp);
initCitySearch();
animate();
