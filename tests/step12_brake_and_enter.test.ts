import { describe, expect, it } from 'vitest';
import {
  computeDoorExitPosition,
  getKinematicCarY,
  isKinematicCarActive,
  resolveEnterableRadius,
  shouldCityCarBrake,
} from '../src/living/trafficMath';

describe('PR #20 · Full-City Braking & GTA [F] Enter/Exit Vehicle', () => {
  it('stops cars when player stands ahead in lane and ignores adjacent lanes or cars past player', () => {
    // Player standing 8 m straight ahead of eastbound car -> normal brake
    const rNormal = shouldCityCarBrake(0, 35.8, 1, 0, 2.2, 0.95, 8.0, 35.8);
    expect(rNormal.stop).toBe(true);
    expect(rNormal.emergency).toBe(false);
    expect(rNormal.hardHalt).toBe(false);

    // Player standing 3.5 m straight ahead -> emergency slam brake
    const rEmerg = shouldCityCarBrake(0, 35.8, 1, 0, 2.2, 0.95, 3.5, 35.8);
    expect(rEmerg.stop).toBe(true);
    expect(rEmerg.emergency).toBe(true);

    // Player standing 1.8 m ahead -> hard instant halt
    const rHard = shouldCityCarBrake(0, 35.8, 1, 0, 2.2, 0.95, 1.8, 35.8);
    expect(rHard.hardHalt).toBe(true);

    // Player standing in adjacent lane (4 m sideways) -> do NOT stop
    const rSide = shouldCityCarBrake(0, 35.8, 1, 0, 2.2, 0.95, 5.0, 39.8);
    expect(rSide.stop).toBe(false);

    // Player already behind car -> do NOT stop
    const rBehind = shouldCityCarBrake(0, 35.8, 1, 0, 2.2, 0.95, -5.0, 35.8);
    expect(rBehind.stop).toBe(false);
  });

  it('steps player cleanly out the left driver door on [F] exit', () => {
    // Facing +Z (headingYaw = 0) -> left door is +X
    const [ex, ez] = computeDoorExitPosition(10, 20, 0, 2.2);
    expect(ex).toBeCloseTo(12.2, 3);
    expect(ez).toBeCloseTo(20, 3);
  });

  it('parks hidden/hijacked AI car colliders out of bounds and widens [F] curb radius (PR #21)', () => {
    expect(isKinematicCarActive(true)).toBe(true);
    expect(isKinematicCarActive(false)).toBe(false);
    expect(getKinematicCarY(true)).toBeCloseTo(0.72, 3);
    expect(getKinematicCarY(false)).toBeLessThan(-100);
    // NH-48 curb (z=15.2) to nearest lane (z=22.5) is 7.3 m -> must be reachable
    expect(resolveEnterableRadius(true)).toBeGreaterThanOrEqual(8.5);
    expect(resolveEnterableRadius(false)).toBeGreaterThan(resolveEnterableRadius(true));
  });
});
