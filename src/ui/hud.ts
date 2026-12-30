import * as THREE from 'three';
import {
  ENABLE_GIS, carGroups, colliders, gisLandmarkProxies, keys, metroGroup, runtime, state, teleports, timeOrder,
} from '../state/appState';
import { bloom, camera, composer, renderer, scene } from '../scene/renderer';
import { applyTimeMode } from '../scene/themes';
import { birds, player, tableColliders } from '../living/npcs';
import { plane } from '../player/planeController';
import { resolveCollisions } from '../player/walkController';
import { GTA_MOVE } from '../player/cameraController';
import { PLANE_FLIGHT } from '../player/planeFlightMath';
import { playCarHorn, updateDriveAudio } from '../audio/soundEngine';
import {
  type EnterableVehicle,
  type ParkedVehicleCandidate,
  computeDoorExitPosition,
  findNearestEnterableVehicle,
  getEnterableWorldPose,
  resolveEnterableRadius,
} from '../living/traffic';
import { initNcrFullMap } from './ncrMap';
import { DriveModeController } from '../physics/driveMode';

const ncrMap = initNcrFullMap({
  getPlayerXZ: () => ({ x: state.pos.x, z: state.pos.z, yaw: state.charYaw }),
  onTeleportKey: (tpKey) => {
    const t = teleports[tpKey];
    if (!t) return;
    if (state.planeMode) togglePlaneMode();
    if (state.driveMode) void enterVehicleWithF();
    state.pos.set(...t.pos);
    state.yaw = t.yaw;
    state.targetYaw = t.yaw;
    state.charYaw = t.yaw;
    state.pitch = t.pitch;
    state.targetPitch = t.pitch;
    state.velX = 0; state.velY = 0; state.velZ = 0;
    runtime.snapCamNextFrame = true;
  },
});
import { CRUISE_ANGLE_LABELS, CruiseModeController } from '../player/cruiseMode';

export const driveCtrl = new DriveModeController(scene);
export const cruiseCtrl = new CruiseModeController(scene);
export const btnDrive = document.getElementById('btn-drive')!;
export const btnDriveHud = document.getElementById('btn-drive-hud')!;
export const btnPaint = document.getElementById('btn-paint');
export const btnCruise = document.getElementById('btn-cruise')!;
export const btnCruiseHud = document.getElementById('btn-cruise-hud')!;

export function syncCruiseHudLabel() {
  if (!btnCruiseHud) return;
  btnCruiseHud.textContent = cruiseCtrl.preset === 'zeppelin'
    ? 'Zeppelin · Orbit'
    : `Coupe · ${CRUISE_ANGLE_LABELS[cruiseCtrl.angle]}`;
}

export async function toggleCruiseMode(forceOff = false) {
  const wantOn = forceOff ? false : !cruiseCtrl.active;
  if (!wantOn) {
    await cruiseCtrl.setActive(false);
    btnCruise?.classList.remove('primary');
    btnCruise.textContent = '✨ Vibe Ride';
    if (btnCruiseHud) btnCruiseHud.style.display = 'none';
    player.root.visible = !state.firstPerson && !state.driveMode && !state.planeMode;
    renderControlsBar();
    return;
  }
  if (state.planeMode) togglePlaneMode();
  if (state.driveMode) await toggleDriveMode();
  player.root.visible = false;
  plane.root.visible = false;
  await cruiseCtrl.setActive(true, 'coupe');
  btnCruise?.classList.add('primary');
  btnCruise.textContent = '🚶 Exit Ride';
  if (btnCruiseHud) btnCruiseHud.style.display = 'inline-block';
  syncCruiseHudLabel();
  zoneDot.style.background = '#f43f5e';
  zoneDot.style.boxShadow = '0 0 10px #f43f5e';
  renderControlsBar();
}
btnCruise?.addEventListener('click', (e) => {
  void toggleCruiseMode();
  (e.currentTarget as HTMLElement | null)?.blur();
});
btnCruiseHud?.addEventListener('click', (e) => {
  if (cruiseCtrl.preset === 'zeppelin') {
    cruiseCtrl.togglePreset();
    cruiseCtrl.angle = 0;
  } else if (cruiseCtrl.angle === 2) {
    cruiseCtrl.togglePreset();
  } else {
    cruiseCtrl.cycleAngle();
  }
  syncCruiseHudLabel();
  (e.currentTarget as HTMLElement | null)?.blur();
});

export const btnPlane = document.getElementById('btn-plane')!;
const controlsBar = document.getElementById('controls-bar')!;
const btnHelpToggle = document.getElementById('btn-help-toggle')!;
const zoneDot = document.getElementById('zone-dot')!;
const hudBottomEl = document.querySelector('.hud-bottom');

export function syncHudBottomOffsets() {
  if (!hudBottomEl) return;
  const rect = hudBottomEl.getBoundingClientRect();
  const baseBottom = Math.max(58, Math.round(window.innerHeight - rect.top) + 10);
  const attrEl = document.getElementById('gis-attribution');
  const dbgEl = document.getElementById('debug-hud');
  if (attrEl) attrEl.style.bottom = `${baseBottom}px`;
  if (dbgEl) dbgEl.style.bottom = `${attrEl ? baseBottom + Math.max(24, Math.round(attrEl.getBoundingClientRect().height) + 6) : baseBottom}px`;
}
if (window.ResizeObserver && hudBottomEl) {
  new ResizeObserver(() => syncHudBottomOffsets()).observe(hudBottomEl);
}

export const enterHintEl = document.getElementById('enter-hint');
let activeHijackedVehicle: EnterableVehicle | null = null;
let enteringVehicleInFlight = false;
let enterFeedbackText = '';
let enterFeedbackUntil = 0;
export let nearestEnterable: EnterableVehicle | null = null;

/**
 * Displays a transient non-blocking message inside the #enter-hint pill so pressing [F]
 * out of range or in an incompatible mode never fails silently.
 */
function flashEnterFeedback(msg: string, durationMs = 2200) {
  enterFeedbackText = msg;
  enterFeedbackUntil = performance.now() + durationMs;
  if (enterHintEl) {
    enterHintEl.textContent = msg;
    enterHintEl.style.display = 'block';
  }
}

/**
 * Restores any previously hijacked hero or city AI vehicle back into active simulation.
 */
function restoreHijackedVehicle() {
  if (activeHijackedVehicle?.source === 'hero' && activeHijackedVehicle.heroRef) {
    activeHijackedVehicle.heroRef.group.visible = true;
  }
  if (activeHijackedVehicle?.source === 'city' && activeHijackedVehicle.cityRef) {
    activeHijackedVehicle.cityRef.hijacked = false;
  }
  activeHijackedVehicle = null;
}

/**
 * Builds a candidate entry for the player's own parked Drive Mode vehicle so [F] can re-enter it.
 */
function getParkedPlayerCandidate(): ParkedVehicleCandidate | null {
  if (!driveCtrl.isReady() || !driveCtrl.isVisible()) return null;
  const visual = driveCtrl.getVisualDesc();
  return {
    worldX: driveCtrl.position.x,
    worldZ: driveCtrl.position.z,
    yaw: driveCtrl.headingYaw,
    driveKind: driveCtrl.getKind(),
    visual,
    label: `Your ${visual.label}`,
  };
}

export function updateEnterHint() {
  if (!enterHintEl) return;
  if (performance.now() < enterFeedbackUntil) {
    nearestEnterable = null;
    enterHintEl.textContent = enterFeedbackText;
    enterHintEl.style.display = 'block';
    return;
  }
  if (state.planeMode || state.driveMode || cruiseCtrl.active) {
    nearestEnterable = null;
    enterHintEl.style.display = 'none';
    return;
  }
  nearestEnterable = findNearestEnterableVehicle(
    state.pos.x,
    state.pos.z,
    resolveEnterableRadius(true),
    getParkedPlayerCandidate(),
  );
  if (nearestEnterable) {
    enterHintEl.textContent = `Press F to drive · ${nearestEnterable.label}`;
    enterHintEl.style.display = 'block';
  } else {
    enterHintEl.style.display = 'none';
  }
}

export async function enterVehicleWithF() {
  if (enteringVehicleInFlight) return;
  ncrMap.toggle(false);

  if (state.driveMode) {
    // Step cleanly out the left driver door, halt momentum, & leave the car parked so [F] can re-enter!
    const [ex, ez] = computeDoorExitPosition(driveCtrl.position.x, driveCtrl.position.z, driveCtrl.headingYaw, 2.2);
    driveCtrl.stopVehicle();
    state.driveMode = false;
    updateDriveAudio(false, 0, false, 0, false);
    state.pos.set(ex, getGroundHeight(ex, ez), ez);
    state.velX = 0; state.velY = 0; state.velZ = 0;
    state.yaw = driveCtrl.headingYaw + Math.PI;
    state.targetYaw = state.yaw;
    state.charYaw = state.yaw;
    player.root.visible = !state.firstPerson;
    btnDrive.textContent = '🚗 Drive';
    btnDrive.classList.remove('primary');
    btnDriveHud.style.display = 'none';
    if (btnPaint) btnPaint.style.display = 'none';
    zoneDot.style.background = '#38bdf8';
    zoneDot.style.boxShadow = '0 0 10px #38bdf8';
    renderControlsBar();
    return;
  }
  if (state.planeMode || cruiseCtrl.active) {
    flashEnterFeedback(state.planeMode ? 'Press P to land first, then F near a car' : 'Press B to exit Vibe Ride first');
    return;
  }
  const target = findNearestEnterableVehicle(
    state.pos.x,
    state.pos.z,
    resolveEnterableRadius(false),
    getParkedPlayerCandidate(),
  );
  if (!target) {
    flashEnterFeedback('Walk closer to a car (or press V to drive)');
    return;
  }

  enteringVehicleInFlight = true;
  btnDrive.textContent = '⏳ Entering…';
  btnDrive.setAttribute('disabled', 'true');
  try {
    await driveCtrl.ensureInitialized(colliders, tableColliders, carGroups);
  } catch (err) {
    console.error('[Physics] Failed to lazy-load Rapier3D:', err);
    btnDrive.textContent = '🚗 Drive';
    btnDrive.removeAttribute('disabled');
    enteringVehicleInFlight = false;
    flashEnterFeedback('Drive physics failed to load — try again');
    return;
  }
  btnDrive.removeAttribute('disabled');

  const isReenteringParked = target.source === 'parked';
  if (!isReenteringParked) {
    // Restore previous AI car only when switching into a different vehicle
    restoreHijackedVehicle();
    activeHijackedVehicle = target;
    if (target.source === 'hero' && target.heroRef) target.heroRef.group.visible = false;
    if (target.source === 'city' && target.cityRef) target.cityRef.hijacked = true;
  }

  // Re-sample live world pose after awaiting Rapier WASM load so moving cars never misplace spawn
  const pose = getEnterableWorldPose(target);
  state.driveMode = true;
  state.driveYawOffset = 0;
  state.drivePitchOffset = 0;
  player.root.visible = false;
  plane.root.visible = false;
  driveCtrl.setVisible(true);
  if (!isReenteringParked) {
    driveCtrl.spawnVehicle(target.driveKind, pose.x, 1.2, pose.z, pose.yaw, target.visual);
  }
  runtime.snapCamNextFrame = true;
  enterFeedbackUntil = 0;
  if (enterHintEl) enterHintEl.style.display = 'none';
  btnDrive.textContent = '🚶 Exit [F]';
  btnDrive.classList.add('primary');
  btnDriveHud.style.display = 'inline-block';
  btnDriveHud.textContent = `0 km/h · ${target.label}`;
  if (btnPaint) {
    btnPaint.style.display = 'inline-block';
    const sk = driveCtrl.getActiveSkin();
    btnPaint.textContent = `🎨 ${sk.name}`;
  }
  zoneDot.style.background = '#22c55e';
  zoneDot.style.boxShadow = '0 0 10px #22c55e';
  enteringVehicleInFlight = false;
  renderControlsBar();
}
enterHintEl?.addEventListener('click', (e) => {
  e.stopPropagation();
  void enterVehicleWithF();
});

export function renderControlsBar() {
  if (cruiseCtrl.active) {
    controlsBar.innerHTML = '<span><kbd>Tab</kbd> Angle / Zeppelin</span><span><kbd>B</kbd>/<kbd>Esc</kbd> Exit Ride</span>';
  } else if (state.planeMode) {
    controlsBar.innerHTML = '<span><kbd>W</kbd>/<kbd>↑</kbd> Dive</span><span><kbd>S</kbd>/<kbd>↓</kbd> Climb</span><span><kbd>A</kbd>/<kbd>D</kbd> Turn</span><span><kbd>Space</kbd> Hold Stop</span><span><kbd>Shift</kbd> Boost</span><span><kbd>Drag</kbd> Look</span><span><kbd>Scroll</kbd> Speed</span><span><kbd>P</kbd> Walk</span>';
  } else if (state.driveMode) {
    controlsBar.innerHTML = '<span><kbd>W</kbd>/<kbd>S</kbd> Gas/Brake</span><span><kbd>A</kbd>/<kbd>D</kbd> Steer</span><span><kbd>Space</kbd> Brake/Drift</span><span><kbd>L</kbd> Paint</span><span><kbd>Shift</kbd> Turbo</span><span><kbd>H</kbd> Horn</span><span><kbd>F</kbd> Exit Car</span>';
  } else {
    controlsBar.innerHTML = '<span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> Move</span><span><kbd>Shift</kbd> Sprint</span><span><kbd>Alt</kbd> Walk</span><span><kbd>Space</kbd> Jump</span><span><kbd>F</kbd> Enter Car</span><span><kbd>V</kbd> Drive</span><span><kbd>B</kbd> Vibe Ride</span><span><kbd>P</kbd> Plane</span>';
  }
  requestAnimationFrame(syncHudBottomOffsets);
}
renderControlsBar();
btnHelpToggle?.addEventListener('click', (e) => {
  runtime.controlsVisible = !runtime.controlsVisible;
  controlsBar.style.display = runtime.controlsVisible ? 'flex' : 'none';
  btnHelpToggle.textContent = runtime.controlsVisible ? '×' : '?';
  requestAnimationFrame(syncHudBottomOffsets);
  (e.currentTarget as HTMLElement | null)?.blur();
});

export async function toggleDriveMode() {
  if (state.driveMode) {
    state.driveMode = false;
    driveCtrl.setVisible(false);
    restoreHijackedVehicle();
    updateDriveAudio(false, 0, false, 0, false);
    player.root.visible = !state.firstPerson;
    state.pos.set(driveCtrl.position.x, 0.25, Math.min(16.9, driveCtrl.position.z));
    state.velX = 0;
    state.velY = 0;
    state.velZ = 0;
    state.driveYawOffset = 0;
    state.drivePitchOffset = 0;
    state.targetYaw = state.yaw;
    state.targetPitch = state.pitch;
    btnDrive.textContent = '🚗 Drive';
    btnDrive.classList.remove('primary');
    btnDriveHud.style.display = 'none';
    if (btnPaint) btnPaint.style.display = 'none';
    zoneDot.style.background = '#38bdf8';
    zoneDot.style.boxShadow = '0 0 10px #38bdf8';
    renderControlsBar();
    return;
  }
  if (state.planeMode) togglePlaneMode();
  restoreHijackedVehicle();
  btnDrive.textContent = '⏳ Loading Physics…';
  btnDrive.setAttribute('disabled', 'true');
  try {
    await driveCtrl.ensureInitialized(colliders, tableColliders, carGroups);
  } catch (err) {
    console.error('[Physics] Failed to lazy-load Rapier3D:', err);
    btnDrive.textContent = '🚗 Drive';
    btnDrive.removeAttribute('disabled');
    return;
  }
  btnDrive.removeAttribute('disabled');
  state.driveMode = true;
  player.root.visible = false;
  plane.root.visible = false;
  driveCtrl.setVisible(true);
  driveCtrl.resetOnNh48();
  runtime.snapCamNextFrame = true;
  btnDrive.textContent = '🚶 Walk';
  btnDrive.classList.add('primary');
  btnDriveHud.style.display = 'inline-block';
  btnDriveHud.textContent = `0 km/h · ${driveCtrl.getVisualLabel()}`;
  if (btnPaint) {
    btnPaint.style.display = 'inline-block';
    const sk = driveCtrl.getActiveSkin();
    btnPaint.textContent = `🎨 ${sk.name}`;
  }
  zoneDot.style.background = '#22c55e';
  zoneDot.style.boxShadow = '0 0 10px #22c55e';
  renderControlsBar();
}
btnDrive?.addEventListener('click', (e) => {
  void toggleDriveMode();
  (e.currentTarget as HTMLElement | null)?.blur();
});
btnDriveHud?.addEventListener('click', (e) => {
  driveCtrl.toggleVehicleKind();
  btnDriveHud.textContent = `${driveCtrl.kmh} km/h · ${driveCtrl.getVisualLabel()}`;
  if (btnPaint) btnPaint.textContent = `🎨 ${driveCtrl.getActiveSkin().name}`;
  (e.currentTarget as HTMLElement | null)?.blur();
});
function cycleDrivePaint(): void {
  if (!state.driveMode) return;
  const sk = driveCtrl.cycleActiveSkin(1);
  if (btnPaint) btnPaint.textContent = `🎨 ${sk.name}`;
  btnDriveHud.textContent = `${driveCtrl.kmh} km/h · ${driveCtrl.getVisualLabel()}`;
}
btnPaint?.addEventListener('click', (e) => {
  cycleDrivePaint();
  (e.currentTarget as HTMLElement | null)?.blur();
});

export function togglePlaneMode() {
  if (!state.planeMode && state.driveMode) {
    state.driveMode = false;
    driveCtrl.setVisible(false);
    restoreHijackedVehicle();
    updateDriveAudio(false, 0, false, 0, false);
    btnDrive.textContent = '🚗 Drive';
    btnDrive.classList.remove('primary');
    btnDriveHud.style.display = 'none';
    if (btnPaint) btnPaint.style.display = 'none';
  }
  state.planeMode = !state.planeMode;
  if (cruiseCtrl.active) {
    controlsBar.innerHTML = '<span><kbd>Tab</kbd> Angle / Zeppelin</span><span><kbd>B</kbd>/<kbd>Esc</kbd> Exit Ride</span>';
  } else if (state.planeMode) {
    player.root.visible = false;
    plane.root.visible = !state.firstPerson;
    // Panoramic aerial vantage above NH-48 overlooking CyberHub, Gateway Tower & full 12 km² skyline!
    state.pos.set(PLANE_FLIGHT.spawn.x, Math.max(PLANE_FLIGHT.spawn.y, state.pos.y + 58), PLANE_FLIGHT.spawn.z);
    state.yaw = PLANE_FLIGHT.spawn.yaw;
    state.targetYaw = PLANE_FLIGHT.spawn.yaw;
    state.charYaw = PLANE_FLIGHT.spawn.yaw;
    state.pitch = PLANE_FLIGHT.defaultLookPitch;
    state.targetPitch = PLANE_FLIGHT.defaultLookPitch;
    state.velX = 0;
    state.velZ = 0;
    state.planeThrottle = PLANE_FLIGHT.defaultCruise;
    state.planeSpeed = PLANE_FLIGHT.defaultCruise;
    state.planeYawRate = 0.0;
    state.planeClimbRate = 0.0;
    state.planeBank = 0.0;
    state.planePitch = 0.0;
    state.planeCamY = null;
    state.camDist = PLANE_FLIGHT.defaultCamDist;
    state.mouseIdleSec = 99;
    runtime.snapCamNextFrame = true;
    btnPlane.textContent = '🚶 Walk Mode';
    btnPlane.classList.add('primary');
    zoneDot.style.background = '#f59e0b';
    zoneDot.style.boxShadow = '0 0 10px #f59e0b';
    renderControlsBar();
  } else {
    plane.root.visible = false;
    player.root.visible = !state.firstPerson;
    state.pos.set(11, 0.24, 15.2);
    state.velX = 0;
    state.velY = 0;
    state.velZ = 0;
    state.yaw = 0;
    state.targetYaw = 0;
    state.charYaw = 0;
    state.pitch = GTA_MOVE.defaultPitch;
    state.targetPitch = GTA_MOVE.defaultPitch;
    state.planeCamY = null;
    state.camDist = GTA_MOVE.defaultCamDist;
    runtime.snapCamNextFrame = true;
    btnPlane.textContent = '✈ Plane Mode';
    btnPlane.classList.remove('primary');
    zoneDot.style.background = '#38bdf8';
    zoneDot.style.boxShadow = '0 0 10px #38bdf8';
    renderControlsBar();
  }
  btnPlane.blur();
}
btnPlane?.addEventListener('click', togglePlaneMode);


// Live 2D radar mini-map drawer (auto-zooms out to 12 km² corridor when flying far from CyberHub!)
const mmCanvas = document.getElementById('minimap') as HTMLCanvasElement;
const mmCtx = mmCanvas.getContext('2d')!;
const _lmCenterTmp = new THREE.Vector3();
let lastMinimapWide = false;
let lastMinimapHalfSpan = 1600;

/**
 * Finds the nearest loaded 12 km² landmark proxy name and distance in meters to (x, z).
 * @param x - World X coordinate
 * @param z - World Z coordinate
 * @returns Closest landmark title and distance, or null if none are loaded
 */
export function findNearestGisLandmark(x: number, z: number): { name: string; distM: number } | null {
  let bestName: string | null = null;
  let bestDist = Infinity;
  for (const px of gisLandmarkProxies as any[]) {
    if (!px?.worldBox || !px?.info?.title) continue;
    px.worldBox.getCenter(_lmCenterTmp);
    const d = Math.hypot(_lmCenterTmp.x - x, _lmCenterTmp.z - z);
    if (d < bestDist) {
      bestDist = d;
      bestName = px.info.title;
    }
  }
  return bestName ? { name: bestName, distM: bestDist } : null;
}

export function drawMinimap() {
  const w = mmCanvas.width, h = mmCanvas.height;
  mmCtx.clearRect(0, 0, w, h);
  mmCtx.fillStyle = 'rgba(10, 16, 30, 0.92)';
  mmCtx.fillRect(0, 0, w, h);

  // Switch seamlessly to wide-area 12 km² radar whenever player flies/drives outside the hero plaza
  const isWide = state.planeMode || Math.abs(state.pos.x) > 105 || state.pos.z < -92 || state.pos.z > 65;
  lastMinimapWide = isWide;

  if (isWide) {
    const halfSpan = Math.max(950, Math.ceil(Math.max(Math.abs(state.pos.x - 11), Math.abs(state.pos.z)) * 1.25 / 100) * 100);
    lastMinimapHalfSpan = halfSpan;
    const toWX = (wx: number) => w * 0.5 + ((wx - 11) / (halfSpan * 2)) * w;
    const toWZ = (wz: number) => h * 0.5 + (wz / (halfSpan * 2)) * h;

    // Subtle radar grid & distance ring
    mmCtx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    mmCtx.lineWidth = 1;
    mmCtx.beginPath();
    mmCtx.arc(w * 0.5, h * 0.5, Math.min(w, h) * 0.36, 0, Math.PI * 2);
    mmCtx.stroke();

    // All loaded real-world 12 km² landmarks
    for (const px of gisLandmarkProxies as any[]) {
      if (!px?.worldBox) continue;
      px.worldBox.getCenter(_lmCenterTmp);
      const lx = toWX(_lmCenterTmp.x);
      const lz = toWZ(_lmCenterTmp.z);
      if (lx < 2 || lx > w - 2 || lz < 2 || lz > h - 2) continue;
      mmCtx.fillStyle = '#38bdf8';
      mmCtx.beginPath();
      mmCtx.arc(lx, lz, 2.2, 0, Math.PI * 2);
      mmCtx.fill();
    }

    // CyberHub Home beacon ('CH')
    mmCtx.fillStyle = '#f59e0b';
    mmCtx.beginPath();
    mmCtx.arc(toWX(11), toWZ(0), 4, 0, Math.PI * 2);
    mmCtx.fill();
    mmCtx.fillStyle = '#fef3c7';
    mmCtx.font = '700 8px system-ui,sans-serif';
    mmCtx.textAlign = 'center';
    mmCtx.fillText('CH', toWX(11), toWZ(0) - 6);

    // Compass 'N' marker at top-center
    mmCtx.fillStyle = 'rgba(226, 232, 240, 0.78)';
    mmCtx.font = '700 9px system-ui,sans-serif';
    mmCtx.fillText('N', w * 0.5, 10);

    // Scale label in top-left
    mmCtx.textAlign = 'left';
    mmCtx.fillStyle = 'rgba(148, 163, 184, 0.85)';
    mmCtx.font = '600 8px system-ui,sans-serif';
    mmCtx.fillText(`${((halfSpan * 2) / 1000).toFixed(1)} km`, 5, 10);

    // Live Player / Plane directional arrow
    const ppx = toWX(state.pos.x);
    const ppy = toWZ(state.pos.z);
    mmCtx.save();
    mmCtx.translate(ppx, ppy);
    mmCtx.rotate(-state.charYaw);
    mmCtx.fillStyle = state.planeMode ? '#fbbf24' : '#38bdf8';
    mmCtx.beginPath();
    mmCtx.moveTo(0, -6);
    mmCtx.lineTo(4.5, 5);
    mmCtx.lineTo(0, 2.5);
    mmCtx.lineTo(-4.5, 5);
    mmCtx.closePath();
    mmCtx.fill();
    mmCtx.restore();
    return;
  }

  // World bounds: X -110..110, Z -95..70
  const toX = (wx: number) => ((wx + 110) / 220) * w;
  const toY = (wz: number) => ((wz + 95) / 165) * h;

  // NH-48 Boulevard
  mmCtx.fillStyle = '#334155';
  mmCtx.fillRect(0, toY(18), w, toY(44) - toY(18));
  // Rapid Metro viaduct line
  mmCtx.strokeStyle = '#06b6d4';
  mmCtx.lineWidth = 2;
  mmCtx.beginPath(); mmCtx.moveTo(0, toY(52)); mmCtx.lineTo(w, toY(52)); mmCtx.stroke();
  // CyberHub Plaza
  mmCtx.fillStyle = 'rgba(245, 158, 11, 0.35)';
  mmCtx.fillRect(toX(-26), toY(-26), toX(48) - toX(-26), toY(15) - toY(-26));
  mmCtx.strokeStyle = '#fbbf24';
  mmCtx.lineWidth = 1;
  mmCtx.strokeRect(toX(-26), toY(-26), toX(48) - toX(-26), toY(15) - toY(-26));

  // Tower footprints
  const towers: Array<[number, number, number, number, string]> = [
    [-24, -38, 22, 14, '#2dd4bf'], [12, -48, 22, 18, '#38bdf8'], [40, -46, 20, 18, '#a78bfa'],
    [68, -34, 19, 17, '#fbbf24'], [-68, -18, 21, 18, '#60a5fa'], [-68, -48, 23, 20, '#60a5fa'],
    [68, 2, 20, 19, '#86efac'], [-4, -72, 24, 19, '#38bdf8'],
  ];
  towers.forEach(([tx, tz, sx, sz, col]) => {
    mmCtx.fillStyle = col;
    mmCtx.globalAlpha = 0.72;
    mmCtx.fillRect(toX(tx - sx/2), toY(tz - sz/2), (sx/220)*w, (sz/165)*h);
  });
  mmCtx.globalAlpha = 1.0;

  // Live moving Rapid Metro train marker (glowing cyan bar on viaduct!)
  const trainX = toX(-22 + metroGroup.position.x);
  mmCtx.fillStyle = '#22d3ee';
  mmCtx.fillRect(trainX - 6, toY(52) - 2, 12, 4);

  // Player / Plane live directional marker
  const px = toX(state.pos.x), py = toY(state.pos.z);
  mmCtx.save();
  mmCtx.translate(px, py);
  mmCtx.rotate(-state.charYaw);
  mmCtx.fillStyle = state.planeMode ? '#fbbf24' : '#38bdf8';
  mmCtx.beginPath();
  mmCtx.moveTo(0, -6);
  mmCtx.lineTo(4.5, 5);
  mmCtx.lineTo(0, 2.5);
  mmCtx.lineTo(-4.5, 5);
  mmCtx.closePath();
  mmCtx.fill();
  mmCtx.restore();
}

// Right-click or double-click minimap opens full Delhi-NCR map [M]
mmCanvas.addEventListener('dblclick', (e) => { e.stopPropagation(); ncrMap.toggle(true); });
const mmWrap = document.getElementById('minimap-wrap');
if (mmWrap) {
  const mapBtn = document.createElement('button');
  mapBtn.textContent = 'NCR Map [M]';
  mapBtn.style.cssText = 'position:absolute;right:4px;bottom:4px;font:700 9px/1 system-ui,sans-serif;padding:3px 6px;border-radius:4px;border:1px solid rgba(56,189,248,0.5);background:rgba(15,23,42,0.86);color:#e2e8f0;cursor:pointer;';
  mapBtn.addEventListener('click', (e) => { e.stopPropagation(); ncrMap.toggle(true); });
  mmWrap.style.position = 'relative';
  mmWrap.appendChild(mapBtn);
}
// Click anywhere on the Mini-Map to teleport / fly straight there (respects wide vs hero radar scale)!
mmCanvas.style.cursor = 'pointer';
mmCanvas.addEventListener('click', (e) => {
  e.stopPropagation();
  const rect = mmCanvas.getBoundingClientRect();
  const nx = (e.clientX - rect.left) / rect.width;
  const ny = (e.clientY - rect.top) / rect.height;
  const wx = lastMinimapWide
    ? THREE.MathUtils.clamp(11 + (nx - 0.5) * lastMinimapHalfSpan * 2, -2100, 2100)
    : THREE.MathUtils.clamp(nx * 220 - 110, -105, 105);
  const wz = lastMinimapWide
    ? THREE.MathUtils.clamp((ny - 0.5) * lastMinimapHalfSpan * 2, -2100, 2300)
    : THREE.MathUtils.clamp(ny * 165 - 95, -88, 60);
  if (cruiseCtrl.active) {
    controlsBar.innerHTML = '<span><kbd>Tab</kbd> Angle / Zeppelin</span><span><kbd>B</kbd>/<kbd>Esc</kbd> Exit Ride</span>';
  } else if (state.planeMode) {
    state.pos.set(wx, Math.max(46, state.pos.y), wz);
  } else {
    const [sx, sz] = resolveCollisions(wx, wz, 0.24, 0.5);
    state.pos.set(sx, getGroundHeight(sx, sz), sz);
    state.velY = 0;
    runtime.snapCamNextFrame = true;
  }
});

// Floor height check (steps up onto CyberHub raised plaza, NH-48 sidewalk curb & amphitheater)
export function getGroundHeight(x: number, z: number): number {
  let h = 0.05;
  if (x >= -135 && x <= 135 && z >= -26.5 && z <= 19.2) {
    // Keep NH-48 sidewalk pavers (z = 15.8..19.2) flush so player ankles never sink
    h = 0.24;
  }
  if (x >= -27 && x <= 49 && z >= -26.5 && z <= 15.8) {
    h = 0.24;
    const dx = x - 11, dz = z + 1.5;
    const dist = Math.hypot(dx, dz);
    if (dist < 7.6) h = 0.80;
    else if (dist < 9.4) h = 0.62;
    else if (dist < 11.3) h = 0.46;
    else if (dist < 13.2) h = 0.30;
  }
  return h;
}

export function detectZone(x: number, z: number): string {
  if (Math.hypot(x + 24, z + 38) < 28) return 'DLF Gateway Tower · Hafeez Contractor';
  if (Math.hypot(x - 12, z + 48) < 22) return 'Building 10A · Corporate Hub';
  if (Math.hypot(x - 40, z + 46) < 22) return 'Building 10B · Tower Plaza';
  if (Math.hypot(x - 68, z + 34) < 22) return 'Building 10C · Cyber City';
  if (Math.hypot(x + 4, z + 72) < 26) return 'Infinity Tower · DLF Forum';
  if (Math.hypot(x - 68, z - 2) < 24) return 'Cyber Greens · Mohit Gujral';
  if (Math.hypot(x + 68, z + 33) < 28) return 'Building 9A/9B · Twin Towers';
  if (Math.hypot(x - 11, z + 1.5) < 13.5) return 'DLF CyberHub · Amphitheater';
  if (x >= -27 && x <= 49 && z >= -26.5 && z <= 15.8) return 'DLF CyberHub · Shops & Mall';
  if (z >= 40) return 'Rapid Metro · Cyber City Station';
  if (z > 16 && z < 40) return 'NH-48 Boulevard';
  if (x < -27 && z < 16) return 'DLF Gateway Tower District';
  return 'DLF Cyber City, Gurugram';
}

// Reset stuck keys & drag state on tab blur / alt-tab
window.addEventListener('blur', () => {
  Object.keys(keys).forEach((k) => { keys[k] = false; });
  runtime.dragging = false;
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    Object.keys(keys).forEach((k) => { keys[k] = false; });
    runtime.dragging = false;
  }
});

// Input listeners
window.addEventListener('keydown', (e: KeyboardEvent) => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'AltLeft', 'AltRight'].includes(e.code)) {
    e.preventDefault();
  }
  keys[e.code] = true;
  if (e.code === 'KeyM' && !e.repeat) ncrMap.toggle();
  if (e.code === 'Escape' && !e.repeat) ncrMap.toggle(false);
  if (e.code === 'KeyF' && !e.repeat) void enterVehicleWithF();
  if (e.code === 'KeyB' && !e.repeat) void toggleCruiseMode();
  if (e.code === 'Tab' && cruiseCtrl.active) {
    e.preventDefault();
    if (cruiseCtrl.preset === 'zeppelin') {
      cruiseCtrl.togglePreset();
      cruiseCtrl.angle = 0;
    } else if (cruiseCtrl.angle === 2) {
      cruiseCtrl.togglePreset();
    } else {
      cruiseCtrl.cycleAngle();
    }
    syncCruiseHudLabel();
  }
  if (e.code === 'Escape' && !e.repeat && cruiseCtrl.active) void toggleCruiseMode(true);
  if (e.code === 'KeyV' && !e.repeat && !state.planeMode) void toggleDriveMode();
  if (e.code === 'KeyL' && !e.repeat && state.driveMode) cycleDrivePaint();
  if (e.code === 'KeyC' && !e.repeat && !state.planeMode) toggleCameraMode();
  if (e.code === 'KeyP' && !e.repeat) togglePlaneMode();
  if (e.code === 'KeyR' && state.driveMode) driveCtrl.resetOnNh48();
  if (e.code === 'KeyH' && state.driveMode) {
    const isAuto = driveCtrl.getKind() === 'auto';
    playCarHorn(0.5, isAuto ? 'auto' : 'car');
    // Startle nearby plaza pigeons!
    for (const b of birds) {
      if (b.isPigeon && Math.hypot(b.x - driveCtrl.position.x, b.z - driveCtrl.position.z) < 28) {
        b.scared = 9.0 + Math.random() * 4.0;
      }
    }
  }
  if (e.code === 'Space' && !state.planeMode && !state.driveMode) {
    // Buffer Space for 120 ms so pressing right before landing still fires a crisp GTA jump!
    state.jumpBufferTimer = 0.12;
  }
});
window.addEventListener('keyup', (e: KeyboardEvent) => { keys[e.code] = false; });

const raycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2();


const btnGis = document.getElementById('btn-gis');
if (btnGis) {
  if (ENABLE_GIS) {
    btnGis.classList.add('primary');
    btnGis.textContent = 'City: On (12 km²)';
    btnGis.title = 'Click to switch to Hero Only (faster)';
  } else {
    btnGis.classList.remove('primary');
    btnGis.textContent = 'City: Off (Hero)';
    btnGis.title = 'Click to enable 12 km² Gurugram GIS City';
  }
  btnGis.addEventListener('click', () => {
    const u = new URL(window.location.href);
    if (ENABLE_GIS) {
      u.searchParams.set('gis', '0');
    } else {
      u.searchParams.delete('gis');
    }
    window.location.assign(u.toString());
  });
}

export const btnTime = document.getElementById('btn-time')!;
btnTime?.addEventListener('click', () => {
  runtime.timeIdx = (runtime.timeIdx + 1) % timeOrder.length;
  applyTimeMode(timeOrder[runtime.timeIdx]);
  btnTime.blur();
});

export const btnCam = document.getElementById('btn-cam')!;
export function toggleCameraMode() {
  state.firstPerson = !state.firstPerson;
  if (cruiseCtrl.active) {
    controlsBar.innerHTML = '<span><kbd>Tab</kbd> Angle / Zeppelin</span><span><kbd>B</kbd>/<kbd>Esc</kbd> Exit Ride</span>';
  } else if (state.planeMode) {
    plane.root.visible = !state.firstPerson;
    player.root.visible = false;
  } else if (state.driveMode) {
    player.root.visible = false;
    driveCtrl.setVisible(true);
  } else {
    player.root.visible = !state.firstPerson;
  }
  btnCam.textContent = state.firstPerson ? '1st Person' : '3rd Person';
  btnCam.blur();
}
btnCam?.addEventListener('click', toggleCameraMode);

document.getElementById('btn-lock')?.addEventListener('click', (e) => {
  renderer.domElement.requestPointerLock?.();
  (e.currentTarget as HTMLElement | null)?.blur();
});

const tpBtns = document.querySelectorAll('[data-tp]');
tpBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    if (state.planeMode) togglePlaneMode();
    if (state.driveMode) void toggleDriveMode();
    const t = teleports[(btn as HTMLElement).dataset.tp ?? ""];
    if (!t) return;
    tpBtns.forEach((b) => b.classList.toggle('primary', b === btn));
    state.pos.set(...t.pos);
    state.yaw = t.yaw;
    state.targetYaw = t.yaw;
    state.charYaw = t.yaw;
    state.pitch = t.pitch;
    state.targetPitch = t.pitch;
    state.velX = 0;
    state.velY = 0;
    state.velZ = 0;
    runtime.snapCamNextFrame = true;
    (btn as HTMLElement).blur();
  });
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
  bloom.resolution.set(Math.max(1, Math.floor(window.innerWidth * 0.5)), Math.max(1, Math.floor(window.innerHeight * 0.5)));
  syncHudBottomOffsets();
});
