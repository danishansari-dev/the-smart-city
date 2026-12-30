import * as THREE from 'three';

export const GTA_MOVE = {
  slowWalkSpeed: 1.60,
  walkSpeed: 2.65,
  jogSpeed: 4.50,
  sprintSpeed: 7.20,
  groundAccel: 13.0,
  groundDecel: 15.0,
  airAccel: 5.0,
  airDrag: 1.5,
  turnRate: 11.0,
  jumpVel: 7.5,
  gravity: 16.5,
  defaultCamDist: 4.2,
  defaultPitch: -0.14,
  minPitch: -0.88,
  maxPitch: 0.68,
  pivotHeight: 1.54,
  shoulderOffset: 0.44,
  autoRecenterDelaySec: 1.6,
  autoRecenterRate: 2.2,
  camLookSmoothRate: 20.0,
  camDistOutRate: 6.5,
} as const;

/**
 * Computes signed shortest angular difference from `from` to `to` in [-PI, PI].
 */
export function shortestAngleDelta(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

/**
 * Steps horizontal character velocity with GTA-style ground acceleration,
 * friction deceleration, and lighter mid-air steering control.
 */
export function stepWalkVelocity(
  vx: number,
  vz: number,
  wishDirX: number,
  wishDirZ: number,
  targetSpeed: number,
  onGround: boolean,
  dt: number,
): { vx: number; vz: number; speed: number } {
  const safeDt = Math.min(Math.max(dt, 0), 0.05);
  const hasInput = Math.hypot(wishDirX, wishDirZ) > 0.001;
  const tvx = hasInput ? wishDirX * targetSpeed : 0;
  const tvz = hasInput ? wishDirZ * targetSpeed : 0;
  const rate = onGround
    ? (hasInput ? GTA_MOVE.groundAccel : GTA_MOVE.groundDecel)
    : (hasInput ? GTA_MOVE.airAccel : GTA_MOVE.airDrag);
  const k = 1 - Math.exp(-rate * safeDt);
  let nvx = vx + (tvx - vx) * k;
  let nvz = vz + (tvz - vz) * k;
  const speed = Math.hypot(nvx, nvz);
  if (!hasInput && onGround && speed < 0.05) {
    nvx = 0;
    nvz = 0;
    return { vx: 0, vz: 0, speed: 0 };
  }
  return { vx: nvx, vz: nvz, speed };
}

/**
 * Gently re-centers the 3rd-person camera behind the character heading ONLY when
 * moving mostly forward and after the player stops touching the mouse for a short
 * grace window — preventing nauseating spin on A/D strafing or fighting manual orbits.
 */
export function computeAutoRecenterDelta(
  charYaw: number,
  camYaw: number,
  isMovingForward: boolean,
  mouseIdleSec: number,
  dt: number,
): number {
  if (!isMovingForward || mouseIdleSec < GTA_MOVE.autoRecenterDelaySec) return 0;
  const diff = shortestAngleDelta(camYaw, charYaw);
  if (Math.abs(diff) < 0.002) return 0;
  return diff * (1 - Math.exp(-GTA_MOVE.autoRecenterRate * Math.min(dt, 0.05)));
}

/**
 * Resolves a GTA over-the-shoulder 3rd-person camera position with a right-shoulder
 * offset and fine 16-step wall sweep so buildings never occlude the player.
 */
export function computeGtaCameraTarget(params: {
  posX: number;
  posY: number;
  posZ: number;
  yaw: number;
  pitch: number;
  desiredDist: number;
  shoulderOffset?: number;
  camDipY?: number;
  getGroundHeight: (x: number, z: number) => number;
  isBlocked: (x: number, y: number, z: number) => boolean;
}): {
  pivot: THREE.Vector3;
  targetPos: THREE.Vector3;
  effectiveDist: number;
  blocked: boolean;
} {
  const sinY = Math.sin(params.yaw);
  const cosY = Math.cos(params.yaw);
  const cosP = Math.cos(params.pitch);
  const sinP = Math.sin(params.pitch);
  const shoulder = params.shoulderOffset ?? GTA_MOVE.shoulderOffset;

  // Camera-right vector in world XZ (forward is -sinY, -cosY)
  const rightX = cosY;
  const rightZ = -sinY;

  const basePivotX = params.posX;
  const basePivotY = params.posY + GTA_MOVE.pivotHeight + (params.camDipY ?? 0);
  const basePivotZ = params.posZ;

  // Ensure the shoulder offset itself never pokes inside a building wall
  let safeShoulder = shoulder;
  if (shoulder > 0.01 && params.isBlocked(basePivotX + rightX * shoulder, basePivotY, basePivotZ + rightZ * shoulder)) {
    safeShoulder = 0;
  }
  const pivot = new THREE.Vector3(
    basePivotX + rightX * safeShoulder,
    basePivotY,
    basePivotZ + rightZ * safeShoulder,
  );

  // Fine 16-step sweep from player pivot outward along camera arm
  let effectiveDist = params.desiredDist;
  let blocked = false;
  const steps = 16;
  const minDist = Math.min(0.85, params.desiredDist);
  for (let i = 1; i <= steps; i++) {
    const testDist = (params.desiredDist * i) / steps;
    const tx = pivot.x + sinY * cosP * testDist;
    const tz = pivot.z + cosY * cosP * testDist;
    const ty = Math.max(params.getGroundHeight(tx, tz) + 0.42, pivot.y - sinP * testDist);
    if (params.isBlocked(tx, ty, tz)) {
      effectiveDist = Math.max(minDist, (params.desiredDist * (i - 1)) / steps - 0.15);
      blocked = true;
      break;
    }
  }

  const camX = pivot.x + sinY * cosP * effectiveDist;
  const camZ = pivot.z + cosY * cosP * effectiveDist;
  const camGround = params.getGroundHeight(camX, camZ);
  const camY = Math.max(camGround + 0.42, pivot.y - sinP * effectiveDist);
  return {
    pivot,
    targetPos: new THREE.Vector3(camX, camY, camZ),
    effectiveDist,
    blocked,
  };
}
