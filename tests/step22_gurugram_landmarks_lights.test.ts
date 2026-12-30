import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { makeDualBeamAsphaltTexture, makeTailReflectionTexture } from '../src/living/vehicleLights';

describe('Step #22 · Iconic Gurugram Blender Landmarks, GTA Lights & Search Console SEO', () => {
  it('ships all 4 compact Meshopt Gurugram landmark GLBs under assets/landmarks/', () => {
    for (const file of ['ship_tower.glb', 'downtown_tower.glb', 'cyberhub_pylon.glb', 'gateway_pylon.glb']) {
      const p = path.resolve(process.cwd(), 'assets', 'landmarks', file);
      expect(existsSync(p)).toBe(true);
      const sz = statSync(p).size;
      expect(sz).toBeGreaterThan(3_000);
      expect(sz).toBeLessThan(80_000);
    }
  });

  it('exports vehicle headlight & taillight generators cleanly and orients volumetric cones forward', () => {
    expect(typeof makeDualBeamAsphaltTexture).toBe('function');
    expect(typeof makeTailReflectionTexture).toBe('function');
    const src = readFileSync(path.resolve(process.cwd(), 'src', 'living', 'vehicleLights.ts'), 'utf8');
    // Narrow headlamp tip (+Y in CylinderGeometry) must rotate to origin (z=0), wide flare to +Z
    expect(src).toContain('beamGeo.rotateX(-Math.PI / 2)');
  });

  it('includes Google Search Console verification, inline SVG favicon, robots.txt, and sitemap.xml', () => {
    const html = readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    expect(html).toContain('google-site-verification');
    expect(html).toContain('rel="icon" type="image/svg+xml"');
    expect(html).toContain('rel="canonical" href="https://thesmartcity.pages.dev/"');
    expect(existsSync(path.resolve(process.cwd(), 'public', 'robots.txt'))).toBe(true);
    expect(existsSync(path.resolve(process.cwd(), 'public', 'sitemap.xml'))).toBe(true);
  });
});
