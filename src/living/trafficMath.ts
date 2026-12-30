/**
 * Pure directional proximity brake check for both hero NH-48 cars and all 320 city-wide
 * 3D instanced vehicles. Zero DOM dependencies for fast Node/Vitest unit testing.
 */
export function shouldCityCarBrake(
  carX: number,
  carZ: number,
  dirX: number,
  dirZ: number,
  halfLen: number,
  halfWid: number,
  pX: number,
  pZ: number,
): { stop: boolean; emergency: boolean; hardHalt: boolean; distAhead: number } {
  const dx = pX - carX;
  const dz = pZ - carZ;
  const distAhead = dx * dirX + dz * dirZ;
  const lateral = Math.abs(-dx * dirZ + dz * dirX);
  if (lateral > halfWid + 1.45 || distAhead < -0.6 || distAhead > halfLen + 14.0) {
    return { stop: false, emergency: false, hardHalt: false, distAhead };
  }
  return {
    stop: true,
    emergency: distAhead < halfLen + 5.2,
    hardHalt: distAhead < halfLen + 2.6,
    distAhead,
  };
}

/**
 * Computes a safe left-side driver door exit coordinate when stepping out of a vehicle.
 * Forward is (sin(yaw), cos(yaw)), left is (cos(yaw), -sin(yaw)).
 */
export function computeDoorExitPosition(
  carX: number,
  carZ: number,
  headingYaw: number,
  offsetLeft = 2.2,
): [number, number] {
  return [carX + Math.cos(headingYaw) * offsetLeft, carZ - Math.sin(headingYaw) * offsetLeft];
}

/**
 * Resolves the enterable-vehicle proximity radius in meters.
 * Widened to 9.0 m (prompt) / 9.5 m (press [F]) so players standing on the
 * NH-48 sidewalk curb (z = 15.2) can reach the nearest lane (z = 22.5, 7.3 m away).
 * @param forHint - True when checking the passive HUD prompt; false when executing [F]
 * @returns Proximity radius in meters
 */
export function resolveEnterableRadius(forHint: boolean): number {
  return forHint ? 9.0 : 9.5;
}

/**
 * Returns whether an AI vehicle's kinematic collider should remain active in the physics world.
 * Hidden/hijacked hero cars must park out-of-bounds so the spawned player vehicle never intersects them.
 * @param visible - Visibility flag of the AI car's visual group
 * @returns True when the kinematic body should track the car on the road
 */
export function isKinematicCarActive(visible: boolean): boolean {
  return visible;
}

/**
 * Returns the world Y coordinate for an AI vehicle's kinematic Rapier3D collider.
 * @param visible - Visibility flag of the AI car's visual group
 * @returns Road collider center Y (0.72) when active, or -999 when parked out of bounds
 */
export function getKinematicCarY(visible: boolean): number {
  return visible ? 0.72 : -999;
}
