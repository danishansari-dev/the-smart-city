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
