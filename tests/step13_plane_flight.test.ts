import { describe, expect, it } from 'vitest';
import {
  PLANE_FLIGHT,
  computeAerialFogScale,
  computePlaneCameraOffset,
} from '../src/player/planeFlightMath';

describe('PR #22 · Smooth Panoramic Plane Flight & Full-City View', () => {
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
});
