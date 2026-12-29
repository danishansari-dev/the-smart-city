import * as THREE from 'three';
import { ENABLE_GIS, colliders } from '../state/appState';
import { tableColliders } from '../living/npcs';

/**
 * Clamps walking player or flying plane against world bounds, building AABBs,
 * and outdoor cafe table circular colliders.
 */
export function resolveCollisions(
  nx: number,
  nz: number,
  py = 0.25,
  pad = 0.0,
  isPlane = false,
): [number, number] {
  const boundX = isPlane ? (ENABLE_GIS ? 2200 : 145) : 125;
  const boundZMin = isPlane ? (ENABLE_GIS ? -2200 : -125) : -98;
  const boundZMax = isPlane ? (ENABLE_GIS ? 2400 : 110) : 70;
  let x = THREE.MathUtils.clamp(nx, -boundX, boundX);
  let z = THREE.MathUtils.clamp(nz, boundZMin, boundZMax);
  for (const c of colliders) {
    if (c.maxY !== undefined && py > c.maxY + pad) continue;
    if (c.minY !== undefined && py + 1.5 < c.minY) continue;
    const minX = c.minX - pad;
    const maxX = c.maxX + pad;
    const minZ = c.minZ - pad;
    const maxZ = c.maxZ + pad;
    if (x > minX && x < maxX && z > minZ && z < maxZ) {
      const dl = Math.abs(x - minX);
      const dr = Math.abs(maxX - x);
      const dt = Math.abs(z - minZ);
      const db = Math.abs(maxZ - z);
      const m = Math.min(dl, dr, dt, db);
      if (m === dl) x = minX;
      else if (m === dr) x = maxX;
      else if (m === dt) z = minZ;
      else z = maxZ;
    }
  }
  // Solid circular colliders for outdoor café umbrella tables & chairs when walking
  if (!isPlane && py < 1.35) {
    for (const tc of tableColliders) {
      const dx = x - tc.x;
      const dz = z - tc.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.001 && dist < tc.r + pad) {
        const push = (tc.r + pad) / dist;
        x = tc.x + dx * push;
        z = tc.z + dz * push;
      }
    }
  }
  return [x, z];
}
