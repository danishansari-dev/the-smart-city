import { describe, expect, it } from 'vitest';
import {
  PLANE_FLIGHT,
  computeAerialFogScale,
  computePlaneAltInput,
  computePlaneCameraOffset,
  formatAerialLocationLabel,
  getBearingFromOrigin,
  getCompassHeading,
} from '../src/player/planeFlightMath';

describe('PR #22 & #23 · Smooth Panoramic Plane Flight & Live Aerial Locator', () => {
  it('keeps flight turn, climb, cruise, and bank rates calm and controllable', () => {
    expect(PLANE_FLIGHT.turnRate).toBeLessThanOrEqual(1.0);
    expect(PLANE_FLIGHT.climbRate).toBeLessThanOrEqual(20.0);
    expect(PLANE_FLIGHT.defaultCruise).toBeLessThanOrEqual(18.0);
    expect(PLANE_FLIGHT.maxThrottle).toBeLessThanOrEqual(40.0);
    expect(PLANE_FLIGHT.maxBankRad).toBeLessThanOrEqual(0.42);
    expect(PLANE_FLIGHT.maxPitchRad).toBeLessThanOrEqual(0.42);
    expect(PLANE_FLIGHT.defaultLookPitch).toBeLessThan(-0.2);
  });

  it('positions the chase camera above and behind the jet when pitched downward over the city', () => {
    const off = computePlaneCameraOffset(0, PLANE_FLIGHT.defaultLookPitch, PLANE_FLIGHT.defaultCamDist);
    expect(off.dx).toBeCloseTo(0, 4);
    expect(off.dy).toBeGreaterThan(5.0);
    expect(off.dz).toBeGreaterThan(10.0);
  });

  it('clears aerial haze smoothly at higher altitudes while leaving street-level fog untouched', () => {
    expect(computeAerialFogScale(false, 120)).toBe(1.0);
    expect(computeAerialFogScale(true, 15)).toBe(1.0);
    expect(computeAerialFogScale(true, 95)).toBeCloseTo(0.58, 3);
    expect(computeAerialFogScale(true, 60)).toBeGreaterThan(0.58);
    expect(computeAerialFogScale(true, 60)).toBeLessThan(1.0);
  });

  it('maps heading yaw and origin offsets to accurate 8-point compass bearings', () => {
    expect(getCompassHeading(0)).toBe('N');
    expect(getCompassHeading(-Math.PI / 2)).toBe('E');
    expect(getCompassHeading(Math.PI)).toBe('S');
    expect(getCompassHeading(Math.PI / 2)).toBe('W');
    expect(getBearingFromOrigin(500, -500)).toBe('NE');
    expect(getBearingFromOrigin(-500, 500)).toBe('SW');
  });

  it('identifies hero CyberHub, nearest 12 km² landmark, and far-away distance cleanly', () => {
    const hero = formatAerialLocationLabel(11, 20, 78, 16, 0, false);
    expect(hero).toContain('DLF CyberHub · Gurugram');
    expect(hero).toContain('Alt 78m');
    expect(hero).toContain('58 km/h');

    const nearLm = formatAerialLocationLabel(720, -680, 90, 16, -Math.PI / 2, false, 'Ambience Mall', 240);
    expect(nearLm).toContain('0.2 km from Ambience Mall · Gurugram');
    expect(nearLm).toContain('E');

    const far = formatAerialLocationLabel(1600, -1400, 120, 0, 0, true);
    expect(far).toContain('2.1 km NE of CyberHub · Gurugram');
    expect(far).toContain('Hover');
  });

  it('uses inverted aviation/GTA pitch controls (W/Up dives down, S/Down climbs up)', () => {
    expect(computePlaneAltInput(true, false)).toBe(-1);
    expect(computePlaneAltInput(false, true)).toBe(1);
    expect(computePlaneAltInput(false, false)).toBe(0);
    expect(computePlaneAltInput(true, true)).toBe(0);
    expect(computePlaneAltInput(false, false, true, false)).toBe(1);
    expect(computePlaneAltInput(false, false, false, true)).toBe(-1);
  });
});
