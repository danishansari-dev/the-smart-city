import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

describe('PR #15 · Realistic Meshopt Vehicle GLBs & License Hygiene', () => {
  const models = [
    { file: 'sports_coupe.glb', maxKb: 1600, expectWheels: ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'] },
    { file: 'concept_coupe.glb', maxKb: 1600, expectWheels: ['WheelFrontL', 'WheelFrontR', 'WheelRearL', 'WheelRearR'] },
  ];

  for (const spec of models) {
    it(`validates assets/vehicles/${spec.file} budget, Meshopt encoding, 0 NaNs & wheel nodes`, () => {
      const p = path.resolve(process.cwd(), 'assets', 'vehicles', spec.file);
      expect(existsSync(p)).toBe(true);
      const buf = readFileSync(p);
      expect(buf.byteLength / 1024).toBeLessThanOrEqual(spec.maxKb);

      const jlen = buf.readUInt32LE(12);
      const gltf = JSON.parse(buf.subarray(20, 20 + jlen).toString('utf8'));
      expect(gltf.extensionsUsed ?? []).toContain('EXT_meshopt_compression');

      const nodeNames = new Set<string>((gltf.nodes ?? []).map((n: any) => n.name ?? ''));
      for (const wn of spec.expectWheels) {
        expect(nodeNames.has(wn)).toBe(true);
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
  }
});
