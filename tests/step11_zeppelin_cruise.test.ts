import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { buildCruiseRoute } from '../src/player/cruiseMode';

describe('PR #18 · Giant Brushed-Silver Zeppelin, Cloth Ad Banners & Vibe Ride', () => {
  it('validates assets/zeppelin_blimp.glb budget, 0 NaNs & required nodes', () => {
    const p = path.resolve(process.cwd(), 'assets', 'zeppelin_blimp.glb');
    expect(existsSync(p)).toBe(true);
    const buf = readFileSync(p);
    expect(buf.byteLength / 1024).toBeLessThanOrEqual(350);

    const jlen = buf.readUInt32LE(12);
    const gltf = JSON.parse(buf.subarray(20, 20 + jlen).toString('utf8'));
    const names = new Set<string>((gltf.nodes ?? []).map((n: any) => n.name ?? ''));
    for (const req of ['Hull_Envelope', 'Banner_Cloth', 'Prop_L', 'Prop_R', 'Spreader_Bar']) {
      expect(names.has(req)).toBe(true);
    }

    for (const m of gltf.meshes ?? []) {
      for (const prim of m.primitives ?? []) {
        const pos = gltf.accessors[prim.attributes.POSITION];
        for (const v of [...(pos.min ?? []), ...(pos.max ?? [])]) {
          expect(Number.isFinite(v)).toBe(true);
        }
      }
    }
  });

  it('validates data/zeppelin_ads.json poster slots cleanly', () => {
    const p = path.resolve(process.cwd(), 'data', 'zeppelin_ads.json');
    const json = JSON.parse(readFileSync(p, 'utf8'));
    expect(Array.isArray(json.banners)).toBe(true);
    expect(json.banners.length).toBeGreaterThanOrEqual(2);
    for (const ad of json.banners) {
      expect(typeof ad.title).toBe('string');
      expect(ad.title.length).toBeGreaterThan(0);
      expect(ad.accent).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it('builds a closed continuous NH-48 Vibe Ride cruise route', () => {
    const route = buildCruiseRoute();
    expect(route.closed).toBe(true);
    expect(route.getLength()).toBeGreaterThan(380);
  });
});
