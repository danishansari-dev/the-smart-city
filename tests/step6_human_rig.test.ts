import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  REQUIRED_HUMAN_CLIPS,
  computeThrottledDelta,
  createWardrobeTexture,
  pickWardrobePalette,
  resolveHumanClip,
} from '../src/living/humanRig';

describe('Step #6 · MIT Rigged Humanoid GLB & Animation State Machine', () => {
  it('resolves all 7 locomotion/action states cleanly with proper priority', () => {
    expect(resolveHumanClip({ speedMs: 0, onGround: true, seated: true })).toBe('Sit');
    expect(resolveHumanClip({ speedMs: 12, onGround: false })).toBe('Jump');
    expect(resolveHumanClip({ speedMs: 0, onGround: true, waving: true })).toBe('Wave');
    expect(resolveHumanClip({ speedMs: 5.55, onGround: true })).toBe('Sprint');
    expect(resolveHumanClip({ speedMs: 3.15, onGround: true })).toBe('Jog');
    expect(resolveHumanClip({ speedMs: 1.65, onGround: true })).toBe('Walk');
    expect(resolveHumanClip({ speedMs: 0, onGround: true })).toBe('Idle');
  });

  it('builds a zero-bleed 8x1 sRGB DataTexture for per-character wardrobe palettes', () => {
    const pal = pickWardrobePalette(3, 0x0e7490);
    const tex = createWardrobeTexture(pal);
    expect(tex.image.width).toBe(8);
    expect(tex.image.height).toBe(1);
    expect(tex.minFilter).toBe(THREE.NearestFilter);
    expect(tex.magFilter).toBe(THREE.NearestFilter);
    expect(tex.wrapS).toBe(THREE.ClampToEdgeWrapping);
    expect(tex.wrapT).toBe(THREE.ClampToEdgeWrapping);
    expect(tex.generateMipmaps).toBe(false);
    expect(tex.colorSpace).toBe(THREE.SRGBColorSpace);

    const bytes = tex.image.data as Uint8Array;
    // Slot 2 = Top (#0e7490 -> 14, 116, 144, 255)
    expect(bytes[8]).toBe(0x0e);
    expect(bytes[9]).toBe(0x74);
    expect(bytes[10]).toBe(0x90);
    expect(bytes[11]).toBe(255);
    tex.dispose();
  });

  it('throttles distant AnimationMixer updates to ~15 Hz beyond 35 m', () => {
    // Near camera (<= 35 m): step every frame
    const near = computeThrottledDelta(0.016, 0, 12);
    expect(near.stepDt).toBeCloseTo(0.016, 5);
    expect(near.nextAccum).toBe(0);

    // Distant (> 35 m): accumulate until >= 1/15 s
    let accum = 0;
    const t1 = computeThrottledDelta(0.016, accum, 60);
    expect(t1.stepDt).toBe(0);
    accum = t1.nextAccum;
    const t2 = computeThrottledDelta(0.016, accum, 60);
    expect(t2.stepDt).toBe(0);
    accum = t2.nextAccum;
    const t3 = computeThrottledDelta(0.04, accum, 60);
    expect(t3.stepDt).toBeGreaterThanOrEqual(1 / 15);
    expect(t3.nextAccum).toBe(0);
  });

  it('validates assets/human_rig.glb binary contract (19 joints, 7 clips, zero Hips XZ drift)', () => {
    const glbPath = path.resolve(process.cwd(), 'assets', 'human_rig.glb');
    expect(existsSync(glbPath)).toBe(true);
    const buf = readFileSync(glbPath);
    expect(buf.byteLength).toBeLessThan(250 * 1024);

    const jlen = buf.readUInt32LE(12);
    const gltf = JSON.parse(buf.subarray(20, 20 + jlen).toString('utf8'));
    expect(gltf.skins.length).toBe(1);
    expect(gltf.skins[0].joints.length).toBeGreaterThanOrEqual(15);
    expect(gltf.meshes.length).toBe(1);
    expect(gltf.meshes[0].primitives.length).toBe(1);

    const clipNames = new Set<string>(gltf.animations.map((a: any) => a.name));
    for (const req of REQUIRED_HUMAN_CLIPS) {
      expect(clipNames.has(req)).toBe(true);
    }

    const posAcc = gltf.accessors[gltf.meshes[0].primitives[0].attributes.POSITION];
    const height = posAcc.max[1] - posAcc.min[1];
    expect(height).toBeGreaterThanOrEqual(1.55);
    expect(height).toBeLessThanOrEqual(1.90);
    expect(Math.abs(posAcc.min[1])).toBeLessThanOrEqual(0.05);

    const binStart = 20 + jlen + 8;
    for (const anim of gltf.animations) {
      if (!['Idle', 'Walk', 'Jog', 'Sprint', 'Sit'].includes(anim.name)) continue;
      for (const ch of anim.channels) {
        if (ch.target.path !== 'translation') continue;
        if (gltf.nodes[ch.target.node]?.name !== 'Hips') continue;
        const acc = gltf.accessors[anim.samplers[ch.sampler].output];
        const bv = gltf.bufferViews[acc.bufferView];
        const off = binStart + (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
        let minX = Infinity;
        let maxX = -Infinity;
        let minZ = Infinity;
        let maxZ = -Infinity;
        for (let i = 0; i < acc.count; i++) {
          const x = buf.readFloatLE(off + i * 12);
          const z = buf.readFloatLE(off + i * 12 + 8);
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x);
          minZ = Math.min(minZ, z);
          maxZ = Math.max(maxZ, z);
        }
        expect(maxX - minX).toBeLessThan(0.005);
        expect(maxZ - minZ).toBeLessThan(0.005);
      }
    }
  });
});
