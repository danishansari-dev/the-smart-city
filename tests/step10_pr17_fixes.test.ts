import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { stripRocketboxRootMotion } from '../src/living/rocketboxRig';
import { assignCityTrafficSlots, buildCityVehicleGeometry } from '../src/living/cityTraffic3D';
import { GTA_MOVE } from '../src/player/cameraController';

describe('PR #17 · Zero-Teleport Root-Motion Strip, Calm GTA Walk & 12 km² 3D Traffic', () => {
  it('strips horizontal Bip01 Pelvis XZ root motion while preserving vertical Y bounce', () => {
    const times = [0, 0.4, 0.8, 1.2];
    // Simulate Rocketbox walk clip drifting 1.21 m forward along Z with 0.04 m vertical bob
    const values = [
      0.01, 0.89, 0.00,
      0.02, 0.86, 0.40,
      0.00, 0.90, 0.82,
      0.01, 0.89, 1.21,
    ];
    const track = new THREE.VectorKeyframeTrack('Bip01 Pelvis.position', times, values);
    const clip = new THREE.AnimationClip('walk', 1.2, [track]);
    const { clip: clean, nativeSpeedMs } = stripRocketboxRootMotion(clip);

    expect(nativeSpeedMs).toBeCloseTo(1.21 / 1.2, 2);
    const out = clean.tracks[0].values;
    for (let i = 0; i < out.length; i += 3) {
      expect(out[i]).toBeCloseTo(0.01, 5);     // X locked to frame 0
      expect(out[i + 2]).toBeCloseTo(0.00, 5); // Z locked to frame 0
    }
    expect(out[4]).toBeCloseTo(0.86, 4); // Y bounce preserved!
    expect(out[7]).toBeCloseTo(0.90, 4);
  });

  it('uses calm grounded GTA walk pacing (1.65 m/s default walk, 5.55 m/s sprint)', () => {
    expect(GTA_MOVE.walkSpeed).toBe(1.65);
    expect(GTA_MOVE.slowWalkSpeed).toBeLessThan(GTA_MOVE.walkSpeed);
    expect(GTA_MOVE.sprintSpeed).toBe(5.55);
  });

  it('builds valid merged 3D sedan, auto-rickshaw & bus geometries across all 320 city slots', () => {
    for (const kind of ['sedan', 'auto', 'bus'] as const) {
      const geo = buildCityVehicleGeometry(kind);
      const pos = geo.attributes.position;
      expect(pos.count).toBeGreaterThan(24);
      expect(geo.attributes.color.count).toBe(pos.count);
      for (let i = 0; i < pos.count; i++) {
        expect(Number.isFinite(pos.getX(i))).toBe(true);
        expect(Number.isFinite(pos.getY(i))).toBe(true);
        expect(Number.isFinite(pos.getZ(i))).toBe(true);
      }
      geo.dispose();
    }

    const { archetypes } = assignCityTrafficSlots(320, (i) => i >= 175);
    const sedans = archetypes.filter((a) => a === 'sedan').length;
    const autos = archetypes.filter((a) => a === 'auto').length;
    const buses = archetypes.filter((a) => a === 'bus').length;
    expect(sedans + autos + buses).toBe(320);
    expect(autos).toBeGreaterThan(20);
    expect(buses).toBeGreaterThan(15);
  });
});
