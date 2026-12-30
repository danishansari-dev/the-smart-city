import { describe, expect, it } from 'vitest';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { classifyMetroLine } from '../src/gis/gisMetroNetwork';
import { buildCityVehicleGeometry } from '../src/living/cityTraffic3D';

describe('Step #21 · DMRC Yellow & Rapid Metro Network + City-Wide 3D Vehicles', () => {
  it('classifies MG Road lines as DMRC Yellow and Cyber City loop as Rapid Metro Blue', () => {
    const l0 = classifyMetroLine(0);
    const l1 = classifyMetroLine(1);
    const l2 = classifyMetroLine(2);
    const l3 = classifyMetroLine(3);
    expect(l0.kind).toBe('rapid');
    expect(l0.accentHex).toBe(0x0284c7);
    expect(l1.kind).toBe('yellow');
    expect(l1.accentHex).toBe(0xfacc15);
    expect(l2.kind).toBe('yellow');
    expect(l3.kind).toBe('rapid');
  });

  it('includes compact Meshopt-compressed sculpted metro_cab.glb and metro_mid.glb assets', () => {
    for (const file of ['metro_cab.glb', 'metro_mid.glb']) {
      const p = path.resolve(process.cwd(), 'assets', 'vehicles', file);
      expect(existsSync(p)).toBe(true);
      const sz = statSync(p).size;
      expect(sz).toBeGreaterThan(20_000);
      expect(sz).toBeLessThan(120_000);
    }
  });

  it('builds upgraded multi-part city-wide vehicle silhouettes (sculpted hood, rims, lamps)', () => {
    const sedan = buildCityVehicleGeometry('sedan');
    const auto = buildCityVehicleGeometry('auto');
    const bus = buildCityVehicleGeometry('bus');
    expect(sedan.attributes.position.count).toBeGreaterThan(400);
    expect(auto.attributes.position.count).toBeGreaterThan(250);
    expect(bus.attributes.position.count).toBeGreaterThan(350);
    sedan.dispose();
    auto.dispose();
    bus.dispose();
  });
});
