import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { isBlockedByCyberHubWall } from '../src/living/trafficMath';

describe('Step #23 · CyberHub Wall Guard, Soft Sky Sprites, Zeppelin Clearance & Skyline Ribbons', () => {
  it('blocks [F] vehicle prompts through the CyberHub courtyard wall while allowing NH-48 sidewalk entry', () => {
    // Inside CyberHub courtyard (z=12) looking at NH-48 car (z=22.5) -> BLOCKED
    expect(isBlockedByCyberHubWall(11, 12, 11, 22.5)).toBe(true);
    expect(isBlockedByCyberHubWall(0, 15.2, 0, 22.5)).toBe(true);
    // Standing outside on NH-48 sidewalk (z=18.5) -> ALLOWED
    expect(isBlockedByCyberHubWall(11, 18.5, 11, 22.5)).toBe(false);
    // Far away anywhere in 12 km² city -> ALLOWED
    expect(isBlockedByCyberHubWall(250, -140, 250, -135)).toBe(false);
  });

  it('uses soft circular radial sprites for stars and sky dust (no square pixels)', () => {
    const src = readFileSync(path.resolve(process.cwd(), 'src', 'scene', 'themes.ts'), 'utf8');
    expect(src).toContain('makeSoftStarTexture');
    expect(src).toContain('map: _softGlowDotTex');
  });

  it('includes Golf Course Rd golden balcony ribbons & tower fin accents gated by uDuskFactor', () => {
    const src = readFileSync(path.resolve(process.cwd(), 'src', 'gis', 'gurugramFacadeShader.ts'), 'utf8');
    expect(src).toContain('ribbonBand');
    expect(src).toContain('finStrip');
    expect(src).toContain('totalEmissiveRadiance = finalEmit * uDuskFactor;');
  });

  it('keeps Zeppelin orbit cleanly elevated above CyberHub roof & towers', () => {
    const src = readFileSync(path.resolve(process.cwd(), 'src', 'living', 'zeppelinAds.ts'), 'utf8');
    expect(src).toContain('y: 208');
    expect(src).toContain('y: 224');
  });
});
