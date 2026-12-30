/**
 * Pure zero-DOM flight constants and camera/visibility helpers for the Explorer Mini-Jet.
 * Tuned for calm, cinematic GTA-style city sightseeing instead of twitchy arcade speeds:
 *   - Halved turn rate (~54 deg/s vs 109 deg/s) and climb rate (18 m/s vs 38 m/s)
 *   - Slower default cruise (16 m/s ≈ 58 km/h) and gentle pitch/bank limits
 *   - Downward-angled panoramic chase camera so the entire 12 km² city fills the viewport
 */

export const PLANE_FLIGHT = {
  defaultCruise: 16.0,
  maxThrottle: 36.0,
  boostMul: 1.55,
  brakeMul: 0.25,
  turnRate: 0.95,
  climbRate: 18.0,
  maxBankRad: 0.36,
  maxPitchRad: 0.38,
  yawEase: 4.5,
  climbEase: 4.2,
  speedEaseUp: 1.8,
  speedEaseDown: 3.0,
  stopEase: 10.0,
  bankEase: 4.0,
  pitchEase: 4.2,
  minAlt: 10.0,
  maxAlt: 190.0,
  defaultCamDist: 16.0,
  defaultLookPitch: -0.32,
  minLookPitch: -0.88,
  maxLookPitch: 0.25,
  autoRecenterDelaySec: 2.2,
  spawn: {
    x: 11,
    y: 78,
    z: 118,
    yaw: 0.06,
  },
} as const;

/**
 * Computes the chase camera offset behind and above the plane for a given yaw,
 * lookPitch (negative = looking down over the city skyline), and arm distance.
 * @param yaw - Camera orbit yaw in radians (0 = looking north / -Z)
 * @param lookPitch - Camera pitch in radians (negative tilts camera UP to look DOWN)
 * @param camArm - Radial chase distance in meters
 * @returns Relative offset vector (dx, dy, dz) from the plane center
 */
export function computePlaneCameraOffset(
  yaw: number,
  lookPitch: number,
  camArm: number,
): { dx: number; dy: number; dz: number } {
  const cp = Math.cos(lookPitch);
  const sp = Math.sin(lookPitch);
  return {
    dx: Math.sin(yaw) * cp * camArm,
    dy: -sp * camArm + 2.2,
    dz: Math.cos(yaw) * cp * camArm,
  };
}

/**
 * Scales scene exponential fog density down smoothly at aerial altitudes so the entire
 * 12 km² Gurugram corridor remains clearly visible from the sky instead of turning into haze.
 * @param planeMode - Whether aerial plane mode is active
 * @param altY - Current world altitude in meters
 * @returns Multiplier in [0.58, 1.0] applied to the active theme's base fog density
 */
export function computeAerialFogScale(planeMode: boolean, altY: number): number {
  if (!planeMode || altY <= 25) return 1.0;
  const t = Math.min(1, (altY - 25) / 70);
  return 1.0 - 0.42 * t;
}
