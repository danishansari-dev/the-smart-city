/**
 * Pure zero-DOM floating-origin helper for Step 4 NCR regional expansion.
 * Rapier3D JS uses 32-bit floats, so once the map unfreezes beyond 12 km² (toward Delhi & Noida),
 * rebasing the local world origin whenever the player travels > 2,000 m keeps rendering and
 * physics jitter-free down to sub-millimeter precision.
 */

export const WORLD_REBASE_THRESHOLD_M = 2000;

export interface OriginOffset {
  ox: number;
  oz: number;
}

/**
 * Reports whether the active camera/player XZ coordinates have drifted far enough
 * from the current floating origin to justify rebasing.
 */
export function shouldRebaseOrigin(
  localX: number,
  localZ: number,
  thresholdM = WORLD_REBASE_THRESHOLD_M,
): boolean {
  return Math.hypot(localX, localZ) >= thresholdM;
}

/**
 * Computes a new snapped floating origin and the delta to shift scene/physics objects by.
 */
export function computeOriginRebase(
  current: OriginOffset,
  localX: number,
  localZ: number,
  snapGridM = 500,
): { nextOrigin: OriginOffset; shiftX: number; shiftZ: number } {
  const shiftX = Math.round(localX / snapGridM) * snapGridM;
  const shiftZ = Math.round(localZ / snapGridM) * snapGridM;
  return {
    nextOrigin: { ox: current.ox + shiftX, oz: current.oz + shiftZ },
    shiftX,
    shiftZ,
  };
}

/**
 * Converts a local-origin point back into absolute regional coordinates.
 */
export function localToAbsoluteXZ(
  origin: OriginOffset,
  localX: number,
  localZ: number,
): [number, number] {
  return [origin.ox + localX, origin.oz + localZ];
}
