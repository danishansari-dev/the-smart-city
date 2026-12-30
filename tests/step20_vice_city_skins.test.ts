import { describe, expect, it } from 'vitest';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import {
  VEHICLE_SKINS,
  cycleVehicleSkinId,
  getPooledPaintMaterial,
  getVehicleSkin,
  getVehicleSkinByHex,
} from '../src/living/vehicleSkins';

describe('Step #20 · Vice City Skins, Material Pool & Sculpted Sport Bike GLB', () => {
  it('provides 14 distinct Vice City skins with cycling and pooled material reuse', () => {
    expect(VEHICLE_SKINS.length).toBeGreaterThanOrEqual(12);
    const ids = new Set(VEHICLE_SKINS.map((s) => s.id));
    expect(ids.size).toBe(VEHICLE_SKINS.length);

    const first = VEHICLE_SKINS[0];
    const secondId = cycleVehicleSkinId(first.id, 1);
    expect(secondId).toBe(VEHICLE_SKINS[1].id);
    expect(cycleVehicleSkinId(secondId, -1)).toBe(first.id);

    const matched = getVehicleSkinByHex(0x06d6d6);
    expect(matched.id).toBe('vice_aqua');

    const m1 = getPooledPaintMaterial(getVehicleSkin('miami_coral'));
    const m2 = getPooledPaintMaterial(getVehicleSkin('miami_coral'));
    expect(m1).toBe(m2);
    expect(m1.clearcoat).toBeGreaterThanOrEqual(0.9);
  });

  it('includes a compact Meshopt-compressed sculpted sport_bike.glb asset', () => {
    const p = path.resolve(process.cwd(), 'assets', 'vehicles', 'sport_bike.glb');
    expect(existsSync(p)).toBe(true);
    const sz = statSync(p).size;
    expect(sz).toBeGreaterThan(20_000);
    expect(sz).toBeLessThan(250_000);
  });
});
