import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { isBlockedByCyberHubWall } from '../src/living/trafficMath';

describe('Step #23 · CyberHub Wall Guard, Soft Sky Sprites, Zeppelin Clearance & Skyline Ribbons', () => {
  it('blocks [F] vehicle prompts through the CyberHub courtyard wall and across vertical decks', () => {
    // Inside CyberHub courtyard (z=12) looking at NH-48 car (z=22.5) -> BLOCKED
    expect(isBlockedByCyberHubWall(11, 12, 11, 22.5)).toBe(true);
    expect(isBlockedByCyberHubWall(0, 15.2, 0, 22.5)).toBe(true);
    // Standing outside on NH-48 sidewalk (z=18.5) -> ALLOWED
    expect(isBlockedByCyberHubWall(11, 18.5, 11, 22.5)).toBe(false);
    // Far away anywhere in 12 km² city -> ALLOWED
    expect(isBlockedByCyberHubWall(250, -140, 250, -135)).toBe(false);
    // Stage-2 vertical elevation guard: viaduct / sunken deck (>1.8m diff) -> BLOCKED
    expect(isBlockedByCyberHubWall(250, -140, 250, -138, 0, 6.5)).toBe(true);
  });

  it('uses custom twinkling circular star shader, soft sky dust, and wet-asphalt FBM shader', () => {
    const tSrc = readFileSync(path.resolve(process.cwd(), 'src', 'scene', 'themes.ts'), 'utf8');
    expect(tSrc).toContain('starShaderMat');
    expect(tSrc).toContain('vHorizonFade');
    expect(tSrc).toContain('vTwinkle');
    expect(tSrc).toContain('map: _softGlowDotTex');
    const sSrc = readFileSync(path.resolve(process.cwd(), 'src', 'scene', 'shaders.ts'), 'utf8');
    expect(sSrc).toContain('attachWetAsphaltShader');
  });

  it('includes AA golden balcony ribbons with mullion gaps & tower fin accents gated by uDuskFactor', () => {
    const src = readFileSync(path.resolve(process.cwd(), 'src', 'gis', 'gurugramFacadeShader.ts'), 'utf8');
    expect(src).toContain('colGap');
    expect(src).toContain('ribbonDistFade');
    expect(src).toContain('finStrip');
    expect(src).toContain('totalEmissiveRadiance = finalEmit * uDuskFactor;');
  });

  it('keeps Zeppelin orbit cleanly elevated above CyberHub roof & towers', () => {
    const src = readFileSync(path.resolve(process.cwd(), 'src', 'living', 'zeppelinAds.ts'), 'utf8');
    expect(src).toContain('y: 208');
    expect(src).toContain('y: 224');
  });
});
