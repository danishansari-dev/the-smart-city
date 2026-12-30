import * as THREE from 'three';
import { livingState } from '../state/appState';
import { renderer } from './renderer';

// Procedural skyscraper & shopfront window textures (replaces Blender node brick shader!)
export function makeWindowTexture(seed = 1, rows = 20, cols = 10, isWarmShop = false) {
  const w = 512, h = 1024;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = isWarmShop ? '#120d0a' : '#0b1018';
  ctx.fillRect(0, 0, w, h);

  let s = seed * 9973;
  const rand = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  const cw = w / cols, ch = h / rows;
  const padX = isWarmShop ? cw * 0.08 : cw * 0.14;
  const padY = isWarmShop ? ch * 0.10 : ch * 0.16;

  for (let r = 0; r < rows; r++) {
    for (let cc = 0; cc < cols; cc++) {
      const v = rand();
      const threshold = isWarmShop ? 0.18 : 0.56;
      if (v > threshold) {
        const cPick = rand();
        if (isWarmShop) {
          ctx.fillStyle = cPick > 0.35 ? '#ffb95e' : '#ffdca2';
        } else {
          ctx.fillStyle = cPick < 0.62 ? '#ffbf69' : (cPick < 0.85 ? '#ffe7b3' : '#7dd3fc');
        }
      } else {
        ctx.fillStyle = isWarmShop ? '#1e1612' : '#0f1d30';
      }
      ctx.fillRect(cc * cw + padX, r * ch + padY, cw - padX * 2, ch - padY * 2);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export const glassTextures: Record<string, { map: THREE.CanvasTexture; emissive?: number; tint: number }> = {
  Glass_CyberBlue: { map: makeWindowTexture(11, 26, 12, false), tint: 0x0b1d36, emissive: 1.15 },
  Glass_CyberTeal: { map: makeWindowTexture(23, 24, 10, false), tint: 0x0a252d, emissive: 1.15 },
  Glass_SilverBlue: { map: makeWindowTexture(37, 28, 14, false), tint: 0x162b44, emissive: 1.05 },
  Glass_BronzeDark: { map: makeWindowTexture(53, 22, 10, false), tint: 0x1c1414, emissive: 1.15 },
  CH_West_Dining_Glass: { map: makeWindowTexture(67, 4, 6, true), tint: 0x2a1c14, emissive: 1.25 },
  CH_East_Dining_Glass: { map: makeWindowTexture(79, 4, 6, true), tint: 0x2a1c14, emissive: 1.25 },
  CH_North_Mall_Glass: { map: makeWindowTexture(91, 6, 10, true), tint: 0x261a14, emissive: 1.25 },
};


export function makeRapidMetroLiveryAtlas() {
  const cA = document.createElement('canvas'); cA.width = 512; cA.height = 256;
  const cE = document.createElement('canvas'); cE.width = 512; cE.height = 256;
  const a = cA.getContext('2d')!; const e = cE.getContext('2d')!;
  e.fillStyle = '#000000'; e.fillRect(0, 0, 512, 256);

  // Roof strip (y: 0..64)
  a.fillStyle = '#b8c0c8'; a.fillRect(0, 0, 512, 64);
  a.fillStyle = '#737c88';
  a.fillRect(96, 12, 86, 40); a.fillRect(330, 12, 86, 40);
  a.strokeStyle = 'rgba(40,48,58,0.45)'; a.lineWidth = 2;
  for (let x = 64; x < 512; x += 64) { a.beginPath(); a.moveTo(x, 0); a.lineTo(x, 64); a.stroke(); }

  // Side fascia (y: 64..192): brushed silver + teal Rapid Metro stripe + tinted glowing window ribbon + doors
  a.fillStyle = '#cfd6dc'; a.fillRect(0, 64, 512, 128);
  a.fillStyle = '#0ea5a4'; a.fillRect(0, 146, 512, 16);
  a.fillStyle = '#0369a1'; a.fillRect(0, 162, 512, 6);
  // Dark tinted continuous window ribbon
  a.fillStyle = '#121821'; a.fillRect(10, 84, 492, 48);
  for (let wx = 18; wx < 490; wx += 42) {
    const isDoor = (wx > 120 && wx < 170) || (wx > 320 && wx < 370);
    if (isDoor) {
      a.fillStyle = '#9aa4b0'; a.fillRect(wx - 4, 80, 44, 98);
      a.fillStyle = '#121821'; a.fillRect(wx, 88, 16, 42); a.fillRect(wx + 20, 88, 16, 42);
      e.fillStyle = '#ffe5b4'; e.fillRect(wx + 2, 90, 12, 38); e.fillRect(wx + 22, 90, 12, 38);
      a.strokeStyle = '#475569'; a.lineWidth = 2; a.strokeRect(wx - 4, 80, 44, 98);
    } else {
      a.fillStyle = '#1e293b'; a.fillRect(wx, 88, 34, 40);
      e.fillStyle = (wx % 84 === 18) ? '#ffd799' : '#bae6fd';
      e.fillRect(wx + 2, 90, 30, 34);
      // Subtle passenger silhouette dividers
      e.fillStyle = 'rgba(0,0,0,0.55)'; e.fillRect(wx + 12, 98, 7, 26);
    }
  }

  // Cab ends (y: 192..256)
  a.fillStyle = '#cbd5e1'; a.fillRect(0, 192, 512, 64);
  a.fillStyle = '#0f172a'; a.fillRect(28, 200, 456, 32);
  a.fillStyle = '#0ea5a4'; a.fillRect(0, 238, 512, 12);
  e.fillStyle = '#fbbf24'; e.fillRect(190, 196, 132, 8);
  e.fillStyle = '#fff3d6'; e.fillRect(58, 240, 48, 8); e.fillRect(406, 240, 48, 8);

  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy?.() || 4);
  const map = new THREE.CanvasTexture(cA); map.colorSpace = THREE.SRGBColorSpace; map.flipY = false; map.anisotropy = maxAniso;
  const emap = new THREE.CanvasTexture(cE); emap.colorSpace = THREE.SRGBColorSpace; emap.flipY = false; emap.anisotropy = maxAniso;
  return { map, emap };
}

export function remapBoxGeoToAtlas(geo: THREE.BufferGeometry) {
  // Three.js BoxGeometry face order: +X, -X, +Y, -Y, +Z, -Z (4 verts per face)
  const uv = geo.attributes.uv;
  const setRect = (fi: number, v0: number, v1: number) => {
    const base = fi * 4;
    uv.setXY(base + 0, 0, v1); uv.setXY(base + 1, 1, v1);
    uv.setXY(base + 2, 0, v0); uv.setXY(base + 3, 1, v0);
  };
  setRect(0, 0.25, 0.75); setRect(1, 0.25, 0.75); // sides -> fascia
  setRect(2, 0.00, 0.25); setRect(3, 0.00, 0.25); // roof/bottom
  setRect(4, 0.75, 1.00); setRect(5, 0.75, 1.00); // front/rear cab ends
  uv.needsUpdate = true;
}

export function makeTaperedTrailTex() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 32;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 32);
  const g = ctx.createLinearGradient(0, 0, 128, 0);
  g.addColorStop(0.0, 'rgba(255,255,255,0.0)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.22)');
  g.addColorStop(0.85, 'rgba(255,255,255,0.78)');
  g.addColorStop(1.0, 'rgba(255,255,255,1.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 4, 128, 24);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function makeSoftDotTex(innerRgba: string, midRgba: string) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0.0, innerRgba); g.addColorStop(0.45, midRgba); g.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function makeCarShadowTex() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 32, 8, 64, 32, 58);
  g.addColorStop(0.0, 'rgba(0,0,0,0.72)'); g.addColorStop(0.6, 'rgba(0,0,0,0.40)'); g.addColorStop(1.0, 'rgba(0,0,0,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function attachWorldSidewalkShader(mat: THREE.MeshStandardMaterial) {
  mat.map = null; mat.roughnessMap = null;
  mat.metalness = 0.0; mat.roughness = 0.90; mat.envMapIntensity = 0.28;
  mat.customProgramCacheKey = () => 'hero-sidewalk-world-v2';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWetness = livingState.uWetness;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSwWorldPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSwWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uWetness;\nvarying vec3 vSwWorldPos;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         vec2 swP = vSwWorldPos.xz;
         vec2 tileSz = vec2(0.90, 0.60);
         float swRow = floor(swP.y / tileSz.y);
         vec2 swSt = vec2(swP.x + mod(swRow, 2.0) * (tileSz.x * 0.5), swP.y) / tileSz;
         vec2 swCell = floor(swSt);
         vec2 swF = fract(swSt);
         vec2 swFw = fwidth(swSt);
         vec2 swEdge = smoothstep(vec2(0.032) - swFw, vec2(0.032) + swFw, swF)
                     * smoothstep(vec2(0.032) - swFw, vec2(0.032) + swFw, 1.0 - swF);
         float slabMask = swEdge.x * swEdge.y;
         float hSlab = fract(sin(dot(swCell, vec2(127.1, 311.7))) * 43758.5453);
         float swGrain = fract(sin(dot(floor(swP * 18.0), vec2(12.9898, 78.233))) * 43758.5453);
         vec3 slabCol = diffuseColor.rgb * mix(0.88, 1.10, hSlab) * mix(0.94, 1.04, swGrain);
         diffuseColor.rgb = mix(diffuseColor.rgb * 0.52, slabCol, slabMask);
         float swPn = sin(swP.x * 0.19) * sin(swP.y * 0.23) * 0.5 + sin((swP.x + swP.y) * 0.11 + 1.7) * 0.5;
         float swPuddle = smoothstep(0.28, 0.62, swPn) * uWetness;
         diffuseColor.rgb *= mix(1.0, 0.52, swPuddle);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         roughnessFactor = mix(mix(0.92, 0.84, fract(sin(dot(floor(vSwWorldPos.xz / vec2(0.90, 0.60)), vec2(127.1, 311.7))) * 43758.5453)), 0.08, smoothstep(0.28, 0.62, sin(vSwWorldPos.x * 0.19) * sin(vSwWorldPos.z * 0.23) * 0.5 + sin((vSwWorldPos.x + vSwWorldPos.z) * 0.11 + 1.7) * 0.5) * uWetness);`
      );
  };
}

export function attachPoolRippleShader(mat: THREE.MeshStandardMaterial) {
  mat.customProgramCacheKey = () => 'hero-pool-ripple-v2';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = livingState.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec3 vWp;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float rw = sin(vWp.x * 2.4 + uTime * 2.2) * cos(vWp.z * 2.1 - uTime * 1.8)
                  + 0.5 * sin((vWp.x - vWp.z) * 3.8 + uTime * 3.1);
         diffuseColor.rgb *= (1.0 + rw * 0.12);`
      );
  };
}

export function attachFoliageWindShader(mat: THREE.MeshStandardMaterial, isInstanced: boolean) {
  mat.customProgramCacheKey = () => `tsc-foliage-wind-${isInstanced ? 'inst' : 'hero'}-v2`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = livingState.uTime;
    shader.uniforms.uWindAmp = livingState.uWindAmp;
    shader.uniforms.uLeafRimColor = livingState.uLeafRimColor;
    shader.uniforms.uSunDir = livingState.uSunDir;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uTime;
         uniform float uWindAmp;
         varying vec3 vLeafWorldPos;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         ${isInstanced
           ? `vec2 wXZ = instanceMatrix[3].xz;
              float wPin = smoothstep(1.8, 7.2, transformed.y);`
           : `vec2 wXZ = position.xz * 0.45;
              float wPin = smoothstep(2.4, 6.8, position.y);`}
         float env = 0.55 + 0.45 * sin(uTime * 0.38 + dot(wXZ, vec2(0.014, 0.011)));
         float breeze = sin(uTime * 1.45 + dot(wXZ, vec2(0.09, 0.13))) * 0.24 * env;
         float flutter = sin(uTime * 4.4 + transformed.x * 3.1 + transformed.z * 2.7) * 0.04;
         transformed.x += (breeze + flutter) * wPin * uWindAmp;
         transformed.z += (breeze * 0.65 - flutter * 0.5) * wPin * uWindAmp;
         vLeafWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );
    if (!isInstanced) {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uLeafRimColor;\nuniform vec3 uSunDir;\nvarying vec3 vLeafWorldPos;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           // Multi-octave isotropic 3D value noise FBM kills corduroy striping on hero canopies!
           float lh1 = fract(sin(dot(floor(vLeafWorldPos * 0.90), vec3(127.1, 311.7, 74.7))) * 43758.5453);
           vec3 lp = vLeafWorldPos * 2.15 + vec3(17.3, 9.1, 23.7);
           vec3 li = floor(lp); vec3 lf = fract(lp); lf = lf * lf * (3.0 - 2.0 * lf);
           float n000 = fract(sin(dot(li, vec3(127.1, 311.7, 74.7))) * 43758.5453);
           float n100 = fract(sin(dot(li + vec3(1,0,0), vec3(127.1, 311.7, 74.7))) * 43758.5453);
           float n010 = fract(sin(dot(li + vec3(0,1,0), vec3(127.1, 311.7, 74.7))) * 43758.5453);
           float n110 = fract(sin(dot(li + vec3(1,1,0), vec3(127.1, 311.7, 74.7))) * 43758.5453);
           float n001 = fract(sin(dot(li + vec3(0,0,1), vec3(127.1, 311.7, 74.7))) * 43758.5453);
           float n101 = fract(sin(dot(li + vec3(1,0,1), vec3(127.1, 311.7, 74.7))) * 43758.5453);
           float n011 = fract(sin(dot(li + vec3(0,1,1), vec3(127.1, 311.7, 74.7))) * 43758.5453);
           float n111 = fract(sin(dot(li + vec3(1,1,1), vec3(127.1, 311.7, 74.7))) * 43758.5453);
           float n2 = mix(mix(mix(n000,n100,lf.x), mix(n010,n110,lf.x), lf.y), mix(mix(n001,n101,lf.x), mix(n011,n111,lf.x), lf.y), lf.z);
           float n3 = fract(sin(dot(floor(vLeafWorldPos * 5.2 + vec3(4.2, 31.8, 11.4)), vec3(12.9, 78.2, 45.1))) * 43758.5453);
           float fbmLeaf = lh1 * 0.35 + n2 * 0.50 + n3 * 0.15;
           diffuseColor.rgb *= mix(0.68, 1.24, fbmLeaf);
           diffuseColor.rgb *= mix(0.82, 1.12, smoothstep(2.2, 6.4, vLeafWorldPos.y));
           float rim = pow(clamp(dot(normalize(cameraPosition - vLeafWorldPos), -uSunDir), 0.0, 1.0), 3.0);
           diffuseColor.rgb += uLeafRimColor * rim * 0.18;`
        );
    }
  };
}

/**
 * Upgrades NH-48 / Cyber City asphalt with world-space dual-octave FBM micro-roughness,
 * subtle tire-track sheen along lane centers, and Monsoon wetness reflection response
 * (+0 extra draw calls; zero extra textures!).
 */
export function attachWetAsphaltShader(mat: THREE.MeshStandardMaterial): void {
  mat.customProgramCacheKey = () => 'tsc-wet-asphalt-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWetness = livingState.uWetness;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAspWorldPos;')
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvAspWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uWetness;
varying vec3 vAspWorldPos;
float aspHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float aspNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(aspHash(i), aspHash(i + vec2(1.0, 0.0)), f.x),
             mix(aspHash(i + vec2(0.0, 1.0)), aspHash(i + vec2(1.0, 1.0)), f.x), f.y);
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
// Dual-octave asphalt aggregate + damp puddle patches
float nCoarse = aspNoise(vAspWorldPos.xz * 0.14);
float nFine = aspNoise(vAspWorldPos.xz * 0.85);
float patchVal = nCoarse * 0.68 + nFine * 0.32;
// Subtle longitudinal tire tracks on east/west lanes
float track = smoothstep(0.6, 0.0, abs(sin((vAspWorldPos.z - 22.5) * 1.65)));
float darken = mix(0.84, 1.06, patchVal) * mix(1.0, 0.88, track * 0.5 + uWetness * 0.35);
diffuseColor.rgb *= darken;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
float rnC = aspNoise(vAspWorldPos.xz * 0.12 + vec2(4.2, -1.7));
float rnF = aspNoise(vAspWorldPos.xz * 0.75 + vec2(-2.1, 3.3));
float wetPatch = smoothstep(0.42, 0.74, rnC * 0.7 + rnF * 0.3);
float dryR = mix(0.76, 0.42, wetPatch * 0.55);
float wetR = mix(0.32, 0.16, wetPatch);
roughnessFactor = mix(dryR, wetR, uWetness);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
// Subtle grazing skyglow Fresnel rim on outer damp/wet asphalt between streetlights
float aspFres = pow(1.0 - max(dot(normalize(vNormal), normalize(vViewPosition)), 0.0), 4.0);
float aspWet = 1.0 - smoothstep(0.18, 0.46, roughnessFactor);
vec3 skyRim = mix(vec3(0.18, 0.24, 0.34), vec3(0.28, 0.33, 0.40), uWetness);
totalEmissiveRadiance += skyRim * aspFres * (0.08 + 0.26 * aspWet);`,
      );
  };
}

export function makeSidewalkPaverTex() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#c8c4bc'; ctx.fillRect(0, 0, 256, 256);
  let s = 31337;
  const rand = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  for (let y = 0; y < 256; y += 32) {
    for (let x = 0; x < 256; x += 32) {
      const v = Math.floor(182 + rand() * 32);
      ctx.fillStyle = `rgb(${v},${v - 2},${v - 6})`;
      ctx.fillRect(x + 1, y + 1, 30, 30);
    }
  }
  ctx.strokeStyle = 'rgba(70,74,82,0.45)'; ctx.lineWidth = 2;
  for (let k = 0; k < 256; k += 32) {
    ctx.beginPath(); ctx.moveTo(k, 0); ctx.lineTo(k, 256); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, k); ctx.lineTo(256, k); ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 2);
  tex.anisotropy = 4;
  return tex;
}

export function makeHeadlightConeTex() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);
  // Dual soft headlight beams pointing toward -Y (mapped along forward car axis!)
  [42, 86].forEach((cx) => {
    const g = ctx.createRadialGradient(cx, 118, 2, cx, 66, 62);
    g.addColorStop(0.0, 'rgba(255,246,214,0.92)');
    g.addColorStop(0.35, 'rgba(255,228,168,0.40)');
    g.addColorStop(1.0, 'rgba(255,210,120,0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(cx - 7, 122);
    ctx.lineTo(cx - 32, 8);
    ctx.lineTo(cx + 32, 8);
    ctx.lineTo(cx + 7, 122);
    ctx.closePath();
    ctx.fill();
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// (B2) 24-Bird Living Flocks: 10 startled CyberHub plaza pigeons + 14 soaring urban birds (1 InstancedMesh call!)
