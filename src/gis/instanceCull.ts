import * as THREE from 'three';

/**
 * Dynamic view-cone + distance InstancedMesh culler ported from `git-city` (`src/lib/instance-cull.ts`).
 * Keeps each instance's original matrix (and optional RGB color) in typed arrays and packs only
 * visible instances to the front of the GPU buffer using `addUpdateRange(0, k * ...)`, slashing
 * vertex work for thousands of city-wide trees and streetlights without extra draw calls.
 */
export interface CullSet {
  /** Source matrices, 16 floats per instance (in gisRoot local space). */
  src: Float32Array;
  /** Optional source instance colors, 3 floats (RGB) per instance. */
  colors?: Float32Array;
  /** Instance XZ coordinates, 2 floats per instance (in gisRoot local space). */
  pos: Float32Array;
  /** Target InstancedMesh sharing this set's placement and culling mask. */
  mesh: THREE.InstancedMesh;
  /** Maximum draw distance in meters (beyond this, skip). */
  maxDistance: number;
  /** Always-draw radius in meters so camera turns never reveal pop-in gaps. */
  nearRadius: number;
  /** Representative elevation Y in meters for distance/cone checks. */
  groundY?: number;
}

export interface CullState {
  lastTimeMs: number;
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  dirty: boolean;
}

const cullState: CullState = {
  lastTimeMs: -1,
  x: Number.NaN,
  y: 0,
  z: 0,
  qx: 0,
  qy: 0,
  qz: 0,
  qw: 1,
  dirty: true,
};

const cullSets: CullSet[] = [];
const _localCamPos = new THREE.Vector3();
const _worldFwd = new THREE.Vector3();
const _localFwd = new THREE.Vector3();
const _rootInvQuat = new THREE.Quaternion();
const _localQuat = new THREE.Quaternion();

/**
 * Registers an InstancedMesh for view-cone + distance culling in `gisRoot` local space.
 * @param set - Source matrices, optional colors, XZ positions, and distance thresholds
 */
export function registerCullSet(set: CullSet): void {
  cullSets.push(set);
  cullState.dirty = true;
}

/**
 * Forces the next `updateInstanceCulling()` call to repack all registered buffers.
 */
export function markCullDirty(): void {
  cullState.dirty = true;
}

/**
 * Repacks only visible instances inside the camera view cone and distance budget.
 * Runs at most ~10 Hz and early-exits when the camera has not moved or rotated meaningfully.
 * @param root - Parent transform (e.g. `gisState.root`) defining the instances' local space
 * @param camera - Active perspective camera
 * @param nowMs - Current `performance.now()` timestamp
 */
export function updateInstanceCulling(
  root: THREE.Object3D | null,
  camera: THREE.PerspectiveCamera,
  nowMs: number,
): void {
  if (!root || cullSets.length === 0) return;
  if (!cullState.dirty && nowMs - cullState.lastTimeMs < 100) return;

  root.worldToLocal(_localCamPos.copy(camera.position));
  root.getWorldQuaternion(_rootInvQuat).invert();
  _localQuat.multiplyQuaternions(_rootInvQuat, camera.quaternion);

  const moved = Math.hypot(_localCamPos.x - cullState.x, _localCamPos.y - cullState.y, _localCamPos.z - cullState.z);
  const turned = 1 - Math.abs(
    _localQuat.x * cullState.qx +
    _localQuat.y * cullState.qy +
    _localQuat.z * cullState.qz +
    _localQuat.w * cullState.qw,
  );
  if (!cullState.dirty && moved < 28 && turned < 0.0018) return;

  cullState.lastTimeMs = nowMs;
  cullState.x = _localCamPos.x;
  cullState.y = _localCamPos.y;
  cullState.z = _localCamPos.z;
  cullState.qx = _localQuat.x;
  cullState.qy = _localQuat.y;
  cullState.qz = _localQuat.z;
  cullState.qw = _localQuat.w;
  cullState.dirty = false;

  camera.getWorldDirection(_worldFwd);
  _localFwd.copy(_worldFwd).applyQuaternion(_rootInvQuat).normalize();

  const halfV = ((camera.fov ?? 62) * Math.PI) / 360;
  // Widen the diagonal cone by 0.35 rad so fast mouse pans never expose missing trees/lamps
  const halfDiag = Math.atan(Math.tan(halfV) * Math.hypot(1, camera.aspect ?? 1.8)) + 0.35;
  const minCos = Math.cos(Math.min(Math.PI, halfDiag));

  for (const set of cullSets) {
    const { src, colors, pos, mesh, maxDistance, nearRadius } = set;
    if (!mesh.visible) continue;
    const groundY = set.groundY ?? 4;
    const far2 = maxDistance * maxDistance;
    const near2 = nearRadius * nearRadius;
    const matArr = mesh.instanceMatrix.array as Float32Array;
    const colAttr = mesh.instanceColor;
    const colArr = colAttr ? (colAttr.array as Float32Array) : null;
    const n = pos.length / 2;

    let k = 0;
    for (let i = 0; i < n; i++) {
      const dx = pos[i * 2] - _localCamPos.x;
      const dy = groundY - _localCamPos.y;
      const dz = pos[i * 2 + 1] - _localCamPos.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > far2) continue;
      if (d2 > near2 && dx * _localFwd.x + dy * _localFwd.y + dz * _localFwd.z < minCos * Math.sqrt(d2)) continue;

      matArr.set(src.subarray(i * 16, i * 16 + 16), k * 16);
      if (colors && colArr) {
        colArr[k * 3] = colors[i * 3];
        colArr[k * 3 + 1] = colors[i * 3 + 1];
        colArr[k * 3 + 2] = colors[i * 3 + 2];
      }
      k++;
    }

    mesh.count = k;
    mesh.instanceMatrix.clearUpdateRanges();
    if (k > 0) mesh.instanceMatrix.addUpdateRange(0, k * 16);
    mesh.instanceMatrix.needsUpdate = true;

    if (colAttr) {
      colAttr.clearUpdateRanges();
      if (k > 0) colAttr.addUpdateRange(0, k * 3);
      colAttr.needsUpdate = true;
    }
  }
}
