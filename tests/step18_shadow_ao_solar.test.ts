import { describe, expect, it } from 'vitest';
import { snapShadowCenterXZ } from '../src/scene/shadowSnap';
import { computeSolarRackProp } from '../src/gis/rooftopProps';
import type { BuildingMetaRow } from '../src/gis/buildingMeta';

describe('Step 5B · Texel-Snapped Shadows & Rooftop Solar PV Micro-Kit', () => {
  it('snaps directional shadow target strictly to shadow-map texel steps (zero shimmer)', () => {
    const [sx1, sz1] = snapShadowCenterXZ(10.01, -4.02, 230, 2048);
    const [sx2, sz2] = snapShadowCenterXZ(10.03, -4.01, 230, 2048);
    expect(sx1).toBe(sx2);
    expect(sz1).toBe(sz2);
    const texel = 230 / 2048;
    expect(Math.abs(sx1 / texel - Math.round(sx1 / texel))).toBeLessThan(1e-6);
  });

  it('clamps solar PV arrays safely inside flat office/retail/industrial roofs with zero overflow', () => {
    let sawSolar = false;
    for (let i = 0; i < 40; i++) {
      const office: BuildingMetaRow = {
        gers: `solar-off-${i}`, s: 0, h: 42, hs: 'osm:levels', f: 10, a: 800, c: [150, 21, -150], half: [16, 21, 14],
      };
      const sp = computeSolarRackProp(0, 0, office);
      if (sp) {
        expect(sp.kind).toBe('solar');
        expect(sp.y).toBeCloseTo(42.08, 3);
        expect(Math.abs(sp.x - 150)).toBeLessThanOrEqual(16 - 1.5);
        expect(Math.abs(sp.z - (-150))).toBeLessThanOrEqual(14 - 1.5);
        sawSolar = true;
      }
      const village: BuildingMetaRow = {
        gers: `solar-vil-${i}`, s: 3, h: 9, hs: 'google_ob25d:2023', f: 3, a: 120, c: [50, 4.5, -50], half: [6, 4.5, 6],
      };
      expect(computeSolarRackProp(0, 0, village)).toBeNull();
    }
    expect(sawSolar).toBe(true);
  });
});
