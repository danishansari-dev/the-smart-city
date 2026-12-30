import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ROCKETBOX_CAST, resolveRocketboxClip } from '../src/living/rocketboxRig';

describe('PR #16 · MIT Microsoft Rocketbox Photoreal Humans & Animations', () => {
  it('validates all 5 curated avatars and both shared animation GLBs on disk', () => {
    for (const spec of ROCKETBOX_CAST) {
      const rel = spec.file.replace('./', '');
      const p = path.resolve(process.cwd(), rel);
      expect(existsSync(p)).toBe(true);
      const buf = readFileSync(p);
      expect(buf.byteLength / 1024).toBeLessThan(700);
      const jlen = buf.readUInt32LE(12);
      const gltf = JSON.parse(buf.subarray(20, 20 + jlen).toString('utf8'));
      expect(gltf.extensionsUsed ?? []).toContain('EXT_meshopt_compression');
      expect((gltf.skins ?? []).length).toBeGreaterThanOrEqual(1);
    }

    for (const fn of ['rocketbox-anims-male.glb', 'rocketbox-anims-female.glb']) {
      const p = path.resolve(process.cwd(), 'assets', 'avatars', fn);
      expect(existsSync(p)).toBe(true);
      const buf = readFileSync(p);
      const jlen = buf.readUInt32LE(12);
      const gltf = JSON.parse(buf.subarray(20, 20 + jlen).toString('utf8'));
      const names = new Set<string>((gltf.animations ?? []).map((a: any) => a.name));
      for (const req of ['idle', 'idle_breathe', 'walk', 'stroll', 'wave', 'sit_chair_idle', 'sit_table_idle', 'phone_talk']) {
        expect(names.has(req)).toBe(true);
      }
    }
  });

  it('maps player & crowd speeds/poses to valid Rocketbox motion clips', () => {
    expect(resolveRocketboxClip({ speedMs: 0, seated: true, pose: 'eat' }).clip).toBe('sit_table_idle');
    expect(resolveRocketboxClip({ speedMs: 0, seated: true, pose: 'call' }).clip).toBe('sit_chair_idle');
    expect(resolveRocketboxClip({ speedMs: 1.5, waving: true }).clip).toBe('wave');
    expect(resolveRocketboxClip({ speedMs: 5.55 }).clip).toBe('walk');
    expect(resolveRocketboxClip({ speedMs: 5.55 }).timeScale).toBeGreaterThan(1.5);
    expect(resolveRocketboxClip({ speedMs: 0 }).clip).toBe('idle_breathe');
  });
});
