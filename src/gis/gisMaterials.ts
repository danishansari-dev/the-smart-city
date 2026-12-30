import * as THREE from 'three';
import { livingState, runtime, timeOrder } from '../state/appState';
import { TIME_MODES } from '../scene/themes';
import { renderer } from '../scene/renderer';
import { attachGurugram5StyleShader, computeDuskFactor } from './gurugramFacadeShader';

// Shared procedural lit window facade materials for streamed GIS tiles (0 extra draw calls, uses TEXCOORD_0 world-meter UVs!)
export function makeGisFacadePair(kind: string) {
  const w = 512, h = 512;
  const cA = document.createElement('canvas'); cA.width = w; cA.height = h;
  const cE = document.createElement('canvas'); cE.width = w; cE.height = h;
  const a = cA.getContext('2d')!;
  const e = cE.getContext('2d')!;
  const rows = kind === 'office' ? 10 : (kind === 'res' ? 9 : 8);
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy?.() || 4);
  let s = (kind === 'office' ? 101 : kind === 'res' ? 211 : 307) * 9973;
  const rand = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };

  // Bright neutral cladding base so COLOR_0 chromatic palettes shine cleanly without crushing dark!
  a.fillStyle = kind === 'office' ? '#c8d2dc' : (kind === 'res' ? '#ede8e0' : (kind === 'comm' ? '#e2ddd4' : '#c6c9cc'));
  a.fillRect(0, 0, w, h);
  e.fillStyle = '#000000';
  e.fillRect(0, 0, w, h);

  const ch = h / rows;
  // Crisp floor spandrel bands in albedo only
  a.fillStyle = kind === 'office' ? '#adb8c4' : '#cbc4b8';
  for (let r = 0; r < rows; r++) a.fillRect(0, r * ch, w, kind === 'office' ? 6 : 8);

  if (kind === 'utility') {
    a.fillStyle = '#9aa0a6';
    for (let x = 0; x < w; x += 64) a.fillRect(x, 0, 2, h);
    const map = new THREE.CanvasTexture(cA);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(1 / 20, 1 / 24);
    map.anisotropy = maxAniso;
    return { map, emissiveMap: null };
  }

  // Irregular multi-bay window rhythms eliminate diagonal tiling artifacts at 185m altitude!
  const litProb = kind === 'office' ? 0.34 : (kind === 'comm' ? 0.30 : 0.26);
  const bayWidths = kind === 'office' ? [48, 64, 48, 80, 48, 64, 80, 80] : [72, 96, 72, 100, 72, 100];
  for (let r = 0; r < rows; r++) {
    const floorActive = rand() < (kind === 'office' ? 0.72 : 0.88);
    let x = 0;
    for (let bi = 0; bi < bayWidths.length && x < w; bi++) {
      const bw = bayWidths[(bi + r) % bayWidths.length];
      const px = kind === 'office' ? 3 : 8;
      const py = kind === 'office' ? 11 : 12;
      const ww = Math.max(8, bw - px * 2);
      const wh = Math.max(8, ch - py * 1.55);
      // Daylight glass albedo ONLY (reflective blue-slate / bronze-charcoal, zero neon glow baked in!)
      const gTone = rand();
      if (kind === 'office') {
        a.fillStyle = gTone > 0.5 ? '#5c7894' : (gTone > 0.2 ? '#4c657e' : '#738ea8');
      } else {
        a.fillStyle = gTone > 0.5 ? '#546476' : '#404c5a';
      }
      a.fillRect(x + px, r * ch + py, ww, wh);
      // Interior lights strictly in emissiveMap
      if (floorActive && rand() < litProb) {
        const p = rand();
        if (kind === 'office') {
          e.fillStyle = p < 0.58 ? '#ffd68a' : (p < 0.84 ? '#a5f3fc' : '#fff7ed');
        } else if (kind === 'res') {
          e.fillStyle = p < 0.76 ? '#ffcb74' : '#fff1cc';
        } else {
          e.fillStyle = p < 0.65 ? '#ffd285' : '#bae6fd';
        }
        e.fillRect(x + px + 1, r * ch + py + 1, Math.max(4, ww - 2), Math.max(4, wh - 2));
      }
      x += bw;
    }
  }

  const map = new THREE.CanvasTexture(cA);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1 / 32, 1 / 36);
  map.anisotropy = maxAniso;

  const emissiveMap = new THREE.CanvasTexture(cE);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.repeat.set(1 / 32, 1 / 36);
  emissiveMap.anisotropy = maxAniso;
  return { map, emissiveMap };
}


export function buildLandmarkSignAtlas(signedLandmarks: Array<any>) {
  const c = document.createElement('canvas');
  c.width = 2048; c.height = 1024;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#181b20';
  ctx.fillRect(0, 0, c.width, c.height);
  const cw = 512, ch = 256;
  signedLandmarks.slice(0, 16).forEach((lm, idx) => {
    const col = idx % 4, row = Math.floor(idx / 4);
    const x0 = col * cw, y0 = row * ch;
    const isMetro = lm.category === 'transit_station';
    ctx.fillStyle = isMetro ? '#112236' : '#181b20';
    ctx.fillRect(x0 + 4, y0 + 4, cw - 8, ch - 8);
    ctx.fillStyle = lm.accent_hex || '#f0d08a';
    ctx.fillRect(x0 + 4, y0 + ch - 18, cw - 8, 12);
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 4;
    ctx.strokeRect(x0 + 8, y0 + 8, cw - 16, ch - 16);

    ctx.textBaseline = 'middle';
    if (isMetro) {
      // Simple geometric MIT-clean M badge drawn with Canvas primitives
      ctx.fillStyle = '#0284c7';
      ctx.beginPath();
      ctx.roundRect(x0 + 26, y0 + 68, 92, 92, 16);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 56px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('M', x0 + 72, y0 + 116);
      ctx.textAlign = 'left';
      ctx.font = '800 38px system-ui, -apple-system, sans-serif';
      ctx.fillText(lm.sign_text, x0 + 136, y0 + 100, cw - 160);
      ctx.fillStyle = '#7dd3fc';
      ctx.font = '600 22px system-ui, -apple-system, sans-serif';
      ctx.fillText(lm.sign_subtext || 'RAPID METRO', x0 + 138, y0 + 146, cw - 160);
    } else {
      ctx.textAlign = 'center';
      ctx.fillStyle = lm.category === 'hospitality' ? '#f0d08a' : '#f4efe4';
      ctx.font = '800 46px system-ui, -apple-system, sans-serif';
      ctx.fillText(lm.sign_text, x0 + cw / 2, y0 + 106, cw - 52);
      ctx.fillStyle = lm.accent_hex || '#cbd5e1';
      ctx.font = '600 22px system-ui, -apple-system, sans-serif';
      ctx.fillText(lm.sign_subtext || 'GURUGRAM', x0 + cw / 2, y0 + 158, cw - 52);
    }
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy?.() || 4);
  tex.flipY = false;
  return tex;
}

export function appendBoxToArrays(posArr: number[], normArr: number[], uvArr: number[], idxArr: number[], mat4: THREE.Matrix4, w: number, h: number, d: number, uvRect: { u0: number; v0: number; u1: number; v1: number } | null) {
  const box = new THREE.BoxGeometry(w, h, d);
  box.applyMatrix4(mat4);
  const base = posArr.length / 3;
  const bp = box.attributes.position.array;
  const bn = box.attributes.normal.array;
  const bu = box.attributes.uv.array;
  for (let i = 0; i < bp.length; i++) posArr.push(bp[i]);
  for (let i = 0; i < bn.length; i++) normArr.push(bn[i]);
  for (let i = 0; i < bu.length; i += 2) {
    if (uvRect) {
      uvArr.push(uvRect.u0 + bu[i] * (uvRect.u1 - uvRect.u0), uvRect.v0 + (1 - bu[i + 1]) * (uvRect.v1 - uvRect.v0));
    } else {
      uvArr.push(bu[i], bu[i + 1]);
    }
  }
  const bi = box.index!.array;
  for (let i = 0; i < bi.length; i++) idxArr.push(base + bi[i]);
  box.dispose();
}

export function makeRadialGlowTex(innerHex: string, midHex: string, edgeRgba = 'rgba(255,140,40,0.16)') {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  g.addColorStop(0.0, innerHex);
  g.addColorStop(0.28, midHex);
  g.addColorStop(0.65, edgeRgba);
  g.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function attachGisTurfShader(mat: THREE.MeshStandardMaterial) {
  mat.customProgramCacheKey = () => 'tsc-gis-turf-v1';
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vTurfUv;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvTurfUv = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vTurfUv;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         // Dual-scale world-meter breakup removes flat bright-green polygon look
         float w1 = sin(vTurfUv.x / 42.0) * cos(vTurfUv.y / 38.0);
         float w2 = sin(vTurfUv.x / 13.0 + 1.4) * sin(vTurfUv.y / 13.0 - 0.8);
         float modVal = 1.0 + 0.14 * w1 + 0.08 * w2;
         diffuseColor.rgb *= clamp(modVal, 0.78, 1.18);`
      );
  };
}

export function makeFlatGrainTex(kind: string) {
  const c = document.createElement('canvas');
  const sz = kind === 'park' ? 512 : 256;
  c.width = sz; c.height = sz;
  const ctx = c.getContext('2d')!;
  let s = (kind === 'park' ? 701 : kind === 'concrete' ? 919 : 509) * 9973;
  const rand = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  if (kind === 'park') {
    // High-detail seamless North-Indian meadow turf (grass blades + mottled shade + subtle dusty paths)
    ctx.fillStyle = '#5e704c';
    ctx.fillRect(0, 0, sz, sz);
    for (let i = 0; i < 650; i++) {
      const r = rand();
      ctx.fillStyle = r > 0.62 ? 'rgba(130,148,96,0.28)' : r > 0.25 ? 'rgba(54,76,44,0.34)' : 'rgba(116,104,72,0.24)';
      ctx.beginPath(); ctx.arc(rand() * sz, rand() * sz, 6 + rand() * 24, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = 'rgba(154,142,102,0.12)';
    ctx.beginPath(); ctx.ellipse(sz * 0.45, sz * 0.55, sz * 0.18, 8, 0.35, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 2400; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(165,185,120,0.24)' : 'rgba(38,56,30,0.28)';
      ctx.fillRect(rand() * sz, rand() * sz, 1.5, 3 + rand() * 4);
    }
  } else if (kind === 'concrete') {
    ctx.fillStyle = '#9aa0a6';
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = 'rgba(70,76,84,0.35)';
    for (let x = 0; x < 256; x += 32) ctx.fillRect(x, 0, 2, 256);
    for (let i = 0; i < 200; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)';
      ctx.fillRect(rand() * 256, rand() * 256, 6 + rand() * 10, 6 + rand() * 10);
    }
  } else {
    ctx.fillStyle = kind === 'road_major' ? '#2c3038' : '#3d424b';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 850; i++) {
      const v = Math.floor(42 + rand() * 34);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
      ctx.fillRect(rand() * 256, rand() * 256, 2 + rand() * 3, 2 + rand() * 3);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(kind === 'park' ? 1 / 24 : 1 / 16, kind === 'park' ? 1 / 24 : 1 / 16);
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy?.() || 4);
  return tex;
}

export function attachGis3ZoneShader(mat: THREE.MeshStandardMaterial, hasLobby: boolean, initLobbyEmit: number) {
  const uLobby = { value: initLobbyEmit };
  mat.userData.uLobbyEmit = uLobby;
  mat.customProgramCacheKey = () => `tsc-gis-3zone-${hasLobby ? 'lobby' : 'plain'}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uLobbyEmit = uLobby;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGisWorldUv;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvGisWorldUv = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uLobbyEmit;\nvarying vec2 vGisWorldUv;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         // Gentle vertical grounding weathering near street level (0..8m)
         diffuseColor.rgb *= mix(0.84, 1.0, clamp(vGisWorldUv.y / 8.0, 0.0, 1.0));
         ${hasLobby ? 'if (vGisWorldUv.y > 4.35 && vGisWorldUv.y < 4.85) diffuseColor.rgb *= 0.65;' : ''}`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         // Macro 16m x 12m office suite occupancy breakup (eliminates repeating texture seams at 185m!)
         float suiteHash = fract(sin(dot(floor(vGisWorldUv / vec2(16.0, 12.0)), vec2(12.9898, 78.233))) * 43758.5453);
         totalEmissiveRadiance *= mix(0.18, 1.28, suiteHash);
         ${hasLobby ? `
         // Double-height lit ground-floor storefronts / lobbies (0.2m .. 4.4m)
         if (vGisWorldUv.y > 0.2 && vGisWorldUv.y < 4.4) {
           float bay = fract(vGisWorldUv.x / 4.5);
           float isGlass = step(0.12, bay) * step(bay, 0.88);
           totalEmissiveRadiance = mix(totalEmissiveRadiance, vec3(1.0, 0.78, 0.45) * uLobbyEmit * 0.85, isGlass);
         }` : ''}`
      );
  };
}

export function getGisMatBundle(): Record<string, any> {
  if (runtime.gisMatBundle) return runtime.gisMatBundle;
  const curKey = timeOrder[runtime.timeIdx];
  const tm = TIME_MODES[curKey];
  const initWallEmit = ({ day: 0.0, morning: 0.10, sunset: 0.60, rain: 0.70, night: 1.25, emerald: 1.15, cyberpunk: 1.35 } as Record<string, number>)[curKey] ?? 0.60;
  const initDusk = computeDuskFactor(curKey);
  const sharedDuskRef = { value: initDusk };
  const initAccent = ({ day: 0.15, morning: 0.35, sunset: 1.35, rain: 1.45, night: 1.85, emerald: 1.95, cyberpunk: 2.10 } as Record<string, number>)[curKey] ?? 1.35;
  const tPark = makeFlatGrainTex('park');
  const tRdMaj = makeFlatGrainTex('road_major');
  const tRdMin = makeFlatGrainTex('road_minor');
  const tConc = makeFlatGrainTex('concrete');
  const make = (name: string, pair: any, opts: any = {}) => {
    const tex = pair?.map || pair || null;
    const emap = pair?.emissiveMap || null;
    const mat = new THREE.MeshStandardMaterial({
      name,
      map: tex,
      color: opts.color,
      metalness: opts.metalness,
      roughness: opts.roughness,
      vertexColors: opts.vertexColors ?? true,
      emissive: emap ? new THREE.Color(curKey === 'day' || curKey === 'morning' ? 0xffffff : tm.winTint) : new THREE.Color(0x000000),
      emissiveMap: emap,
      emissiveIntensity: emap ? initWallEmit * (opts.emitMul ?? 1.0) : 0,
      polygonOffset: !!opts.polyOffset,
      polygonOffsetFactor: opts.polyOffset ?? 0,
      polygonOffsetUnits: opts.polyOffset ?? 0,
    });
    mat.userData.sharedGis = true;
    mat.userData.gisEmitMul = opts.emitMul ?? 1.0;
    if (opts.gurugram5) {
      attachGurugram5StyleShader(mat, initDusk, sharedDuskRef);
    } else if (opts.threeZone) {
      attachGis3ZoneShader(mat, !!opts.hasLobby, initWallEmit);
    }
    return mat;
  };
  const accentMat = new THREE.MeshBasicMaterial({
    name: 'mat_rooftop_accent',
    vertexColors: true,
    toneMapped: false,
    color: new THREE.Color().setScalar(initAccent),
  });
  accentMat.userData.sharedGis = true;
  runtime.gisMatBundle = {
    mat_glass_office: make('mat_glass_office', null, { color: 0xffffff, metalness: 0.68, roughness: 0.18, emitMul: 1.0, gurugram5: true }),
    mat_concrete_commercial: make('mat_concrete_commercial', null, { color: 0xffffff, metalness: 0.08, roughness: 0.72, emitMul: 0.9, gurugram5: true }),
    mat_residential: make('mat_residential', null, { color: 0xffffff, metalness: 0.04, roughness: 0.80, emitMul: 0.85, gurugram5: true }),
    mat_utility_low: make('mat_utility_low', null, { color: 0xffffff, metalness: 0.18, roughness: 0.78, emitMul: 0.75, gurugram5: true }),
    mat_roof_cap: make('mat_roof_cap', null, { color: 0x3b4252, metalness: 0.05, roughness: 0.92 }),
    mat_lod2_walls: make('mat_lod2_walls', null, { color: 0xffffff, metalness: 0.22, roughness: 0.60, emitMul: 0.85, gurugram5: true }),
    mat_lod2_roof: make('mat_lod2_roof', null, { color: 0x3b4252, metalness: 0.05, roughness: 0.92 }),
    mat_park_green: make('mat_park_green', tPark, { color: 0xc8d0b8, metalness: 0.0, roughness: 0.95, polyOffset: -1 }),
    mat_road_minor: make('mat_road_minor', tRdMin, { color: 0xd1d5db, metalness: 0.05, roughness: 0.90, polyOffset: -2 }),
    mat_road_major: make('mat_road_major', tRdMaj, { color: 0xe2e8f0, metalness: 0.08, roughness: 0.88, polyOffset: -3 }),
    mat_infra_elevated: make('mat_infra_elevated', tConc, { color: 0xf8fafc, metalness: 0.06, roughness: 0.82 }),
    mat_rooftop_accent: accentMat,
  };
  attachGisTurfShader(runtime.gisMatBundle.mat_park_green);
  return runtime.gisMatBundle;
}
