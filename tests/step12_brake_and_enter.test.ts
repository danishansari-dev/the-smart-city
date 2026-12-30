import { describe, expect, it } from 'vitest';
import {
  computeDoorExitPosition,
  computeEnterableDistance,
  describePaintColor,
  getKinematicCarY,
  isKinematicCarActive,
  resolveEnterableRadius,
  shouldCityCarBrake,
} from '../src/living/trafficMath';
import { getSedanPaintHex } from '../src/living/cityTraffic3D';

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

  it('matches exact approached car color names, palette hexes & caps bus proximity bias (PR #31)', () => {
    expect(describePaintColor(0xb91c1c)).toBe('Red');
    expect(describePaintColor(0x991b1b)).toBe('Crimson');
    expect(describePaintColor(0x1e3a8a)).toBe('Blue');
    expect(describePaintColor(0xcbd5e1)).toBe('Silver');
    expect(describePaintColor(0xe2e8f0)).toBe('White');
    expect(describePaintColor(0x334155)).toBe('Grey');
    expect(describePaintColor(0xea580c)).toBe('Orange');
    expect(describePaintColor(0x0f766e)).toBe('Teal');
    expect(describePaintColor(0x10b981)).toBe('Green');
    expect(describePaintColor(undefined)).toBe('');

    // City sedan palette wraps deterministically & uses vibrant Vice City colors
    expect(getSedanPaintHex(0)).toBe(0xfb4f78); // Miami Coral
    expect(getSedanPaintHex(1)).toBe(0x06d6d6); // Electric Aqua
    expect(getSedanPaintHex(12)).toBe(getSedanPaintHex(0));

    // A sedan 3.2 m away beats a 10 m bus 5.0 m away despite the bus's longer half-length
    const dSedan = computeEnterableDistance(0, 0, 3.2, 0, 2.15);
    const dBus = computeEnterableDistance(0, 0, 5.0, 0, 5.1);
    expect(dSedan).toBeLessThan(dBus);
  });
});
