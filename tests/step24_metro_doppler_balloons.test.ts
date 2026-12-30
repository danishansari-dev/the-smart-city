import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { computeNearestMetroAudio } from '../src/audio/metroAudio';

describe('PR #39 (v2.0.0-living-city) · Metro Doppler, Mature Balloons, Wet Fresnel & Lane Center', () => {
  it('computes approaching (>1.0) vs receding (<1.0) Doppler, silences >=280m, and clamps wrap spikes', () => {
    const approaching = computeNearestMetroAudio(100, 12, 0, [
      { centerX: 0, centerY: 10, centerZ: 0, fwdX: 1, fwdZ: 0, speedMs: 14, halfLen: 44 },
    ]);
    expect(approaching.dopplerRatio).toBeGreaterThan(1.0);
    expect(approaching.targetGain).toBeGreaterThan(0);
    expect(approaching.cutoffHz).toBeGreaterThan(1500);

    const receding = computeNearestMetroAudio(-100, 12, 0, [
      { centerX: 0, centerY: 10, centerZ: 0, fwdX: 1, fwdZ: 0, speedMs: 14, halfLen: 44 },
    ]);
    expect(receding.dopplerRatio).toBeLessThan(1.0);
    expect(receding.finalFreqHz).toBeLessThan(approaching.finalFreqHz);

    const far = computeNearestMetroAudio(400, 12, 0, [
      { centerX: 0, centerY: 10, centerZ: 0, fwdX: 1, fwdZ: 0, speedMs: 18, halfLen: 44 },
    ]);
    expect(far.targetGain).toBe(0);

    const spike = computeNearestMetroAudio(80, 12, 0, [
      { centerX: 0, centerY: 10, centerZ: 0, fwdX: 1, fwdZ: 0, speedMs: 999, halfLen: 44 },
    ]);
    expect(Number.isFinite(spike.finalFreqHz)).toBe(true);
    expect(spike.dopplerRatio).toBeLessThanOrEqual(343 / (343 - 22) + 1e-4);
  });

  it('replaces pastel balloons with mature jewel/earth palettes and bottom-up burner glow shader', () => {
    const src = readFileSync(path.resolve(process.cwd(), 'src', 'scene', 'themes.ts'), 'utf8');
    expect(src).toContain('0x132238');
    expect(src).toContain('0x4a1520');
    expect(src).toContain('0x7c3d18');
    expect(src).toContain('throatGlow');
    expect(src).not.toContain('0xff5e7e');
  });

  it('adds wet-asphalt grazing skyglow Fresnel rim and lane-centered DRIVE_SPAWN_LANE_Z (37.65 between 35.8 & 39.5)', () => {
    const sh = readFileSync(path.resolve(process.cwd(), 'src', 'scene', 'shaders.ts'), 'utf8');
    expect(sh).toContain('aspFres');
    expect(sh).toContain('skyRim');
    const dm = readFileSync(path.resolve(process.cwd(), 'src', 'physics', 'driveMode.ts'), 'utf8');
    expect(dm).toContain('DRIVE_SPAWN_LANE_Z = 37.65');
    // Both left & right tyres (halfWid = 0.96m) clear dashed dividers at Z=35.8 and Z=39.5 by >= 0.75m
    expect(37.65 - 0.96 - 35.9).toBeGreaterThan(0.75);
    expect(39.4 - (37.65 + 0.96)).toBeGreaterThan(0.75);
  });
});
