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

const COMPASS_8 = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

/**
 * Converts a Three.js heading yaw (where 0 faces -Z North, -PI/2 faces +X East)
 * into an 8-point compass bearing string.
 * @param yawRad - Heading yaw in radians
 * @returns Compass label such as 'N', 'NE', 'E', 'SE', 'S', 'SW', 'W', or 'NW'
 */
export function getCompassHeading(yawRad: number): string {
  // Forward vector in world XZ is (-sin(yaw), -cos(yaw)); bearing clockwise from North (-Z) is atan2(fx, -fz)
  const fx = -Math.sin(yawRad);
  const fz = -Math.cos(yawRad);
  const deg = ((Math.atan2(fx, -fz) * 180) / Math.PI + 360) % 360;
  return COMPASS_8[Math.round(deg / 45) % 8];
}

/**
 * Converts a world offset vector from CyberHub (11, 0) into an 8-point cardinal bearing.
 * @param dx - World X offset in meters (+East)
 * @param dz - World Z offset in meters (+South)
 * @returns Compass bearing from origin ('N', 'NE', ..., 'NW')
 */
export function getBearingFromOrigin(dx: number, dz: number): string {
  const deg = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
  return COMPASS_8[Math.round(deg / 45) % 8];
}

/**
 * Computes approximate Gurugram corridor zone, distance from CyberHub, and live aerial readout
 * so the pilot always knows WHICH area/landmark they are flying over even far from the plaza.
 * @param x - World X position in meters
 * @param z - World Z position in meters
 * @param altY - Altitude in meters
 * @param speedMs - Speed in m/s
 * @param yawRad - Plane heading yaw in radians
 * @param holdingStop - Whether Space hover-brake is held
 * @param nearestName - Optional nearest loaded landmark title from gisLandmarkProxies
 * @param nearestDistM - Distance in meters to that landmark
 * @returns Crisp human-readable status pill string
 */
export function formatAerialLocationLabel(
  x: number,
  z: number,
  altY: number,
  speedMs: number,
  yawRad: number,
  holdingStop: boolean,
  nearestName?: string | null,
  nearestDistM = Infinity,
): string {
  const heading = getCompassHeading(yawRad);
  const kmh = Math.round(speedMs * 3.6);
  const homeDx = x - 11;
  const homeDz = z;
  const homeDistM = Math.hypot(homeDx, homeDz);

  let place: string;
  if (homeDistM < 165) {
    place = 'DLF CyberHub · Gurugram';
  } else if (nearestName && Number.isFinite(nearestDistM) && nearestDistM < 1200) {
    const cleanName = nearestName.replace(/\s*\(OSM echo\)\s*/i, '').trim();
    const dStr = nearestDistM < 150 ? 'Over' : `${(nearestDistM / 1000).toFixed(1)} km from`;
    place = `${dStr} ${cleanName} · Gurugram`;
  } else {
    const dir = getBearingFromOrigin(homeDx, homeDz);
    place = `${(homeDistM / 1000).toFixed(1)} km ${dir} of CyberHub · Gurugram`;
  }

  return `✈ ${place} · ${heading} · Alt ${Math.round(altY)}m · ${kmh} km/h${holdingStop ? ' · Hover' : ''}`;
}

/**
 * Resolves inverted aviation/GTA plane pitch input:
 *   - Pressing W / ArrowUp (stick forward) dives DOWN (-1)
 *   - Pressing S / ArrowDown (stick back) climbs UP (+1)
 * Explicit utility keys (E / PageUp = climb, PageDown = dive) keep their direct direction.
 * @param stickFwd - True when W or ArrowUp is held
 * @param stickBack - True when S or ArrowDown is held
 * @param climbOverride - Optional direct climb key (E / PageUp)
 * @param diveOverride - Optional direct dive key (PageDown)
 * @returns Vertical input in {-1, 0, +1} where +1 climbs and -1 dives
 */
export function computePlaneAltInput(
  stickFwd: boolean,
  stickBack: boolean,
  climbOverride = false,
  diveOverride = false,
): number {
  const climb = stickBack || climbOverride;
  const dive = stickFwd || diveOverride;
  return (climb ? 1 : 0) - (dive ? 1 : 0);
}
