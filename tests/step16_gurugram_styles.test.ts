import { describe, expect, it } from 'vitest';
import { computeDuskFactor } from '../src/gis/gurugramFacadeShader';
import { computeRooftopProp, hashGers } from '../src/gis/rooftopProps';
import type { BuildingMetaRow } from '../src/gis/buildingMeta';

describe('Step 3 · Gurugram 5-Style Shader & Instanced Rooftop Props', () => {
  it('keeps daytime emissive strictly 0.0 and scales smoothly through sunset/night/rain', () => {
    expect(computeDuskFactor('day')).toBe(0.0);
    expect(computeDuskFactor('morning')).toBeGreaterThan(0);
    expect(computeDuskFactor('sunset')).toBeGreaterThan(computeDuskFactor('morning'));
    expect(computeDuskFactor('night')).toBe(1.0);
    expect(computeDuskFactor('cyberpunk')).toBe(1.0);
  });

  it('places deterministic water tanks on builder_floor/urban_village and HVAC units on office/retail/industrial roofs', () => {
    expect(hashGers('gers-a', 1)).toBeCloseTo(hashGers('gers-a', 1), 8);
    expect(hashGers('gers-a', 1)).not.toBeCloseTo(hashGers('gers-b', 1), 4);

    let sawTank = false;
    let sawHvac = false;
    for (let i = 0; i < 40; i++) {
      const resRow: BuildingMetaRow = {
        gers: `res-${i}`, s: 2, h: 14, hs: 'google_ob25d:2023', f: 4, a: 180, c: [100, 7, -100], half: [8, 7, 10],
      };
      const offRow: BuildingMetaRow = {
        gers: `off-${i}`, s: 0, h: 48, hs: 'osm:levels', f: 12, a: 900, c: [200, 24, -200], half: [18, 24, 15],
      };
      const pr = computeRooftopProp(0, 0, resRow);
      if (pr) {
        expect(pr.kind).toBe('tank');
        expect(pr.y).toBe(14);
        sawTank = true;
      }
      const po = computeRooftopProp(0, 0, offRow);
      if (po) {
        expect(po.kind).toBe('hvac');
        expect(po.y).toBe(48);
        sawHvac = true;
      }
    }
    expect(sawTank).toBe(true);
    expect(sawHvac).toBe(true);

    // Tiny sheds (< 28 m²) skip rooftop props so nothing floats awkwardly
    const tiny: BuildingMetaRow = { gers: 'tiny', s: 3, h: 3.5, hs: 'default', f: 1, a: 12, c: [0, 1.75, 0], half: [2, 1.75, 2] };
    expect(computeRooftopProp(0, 0, tiny)).toBeNull();
  });
});
