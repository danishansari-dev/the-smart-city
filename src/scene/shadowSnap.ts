/**
 * Pure zero-DOM texel-snapping math for the hero directional sun shadow camera.
 * Prevents shimmering / crawling shadow edges as the player walks or drives slowly.
 */

/**
 * Snaps a directional light shadow camera target coordinate to an exact shadow-map texel step.
 * @param x - Desired world X target in meters
 * @param z - Desired world Z target in meters
 * @param frustumWidthM - Full orthographic shadow width in meters (e.g., 230 m for [-115..115])
 * @param shadowMapSize - Square shadow map resolution in pixels (e.g., 2048)
 * @returns Texel-snapped (sx, sz) coordinates in meters
 */
export function snapShadowCenterXZ(
  x: number,
  z: number,
  frustumWidthM = 230,
  shadowMapSize = 2048,
): [number, number] {
  const texelSize = frustumWidthM / Math.max(1, shadowMapSize);
  return [
    Math.round(x / texelSize) * texelSize,
    Math.round(z / texelSize) * texelSize,
  ];
}
