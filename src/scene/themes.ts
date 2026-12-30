import * as THREE from 'three';
import {
  ENABLE_GIS, accentLightMats, envScatterRefs, livingState, runtime, timeOrder, upgradedGlassMats,
} from '../state/appState';
import { bloom, fillLight, hemiLight, renderer, scene, skyMat, sun } from './renderer';
import type { TimeModeConfig, TimeModeKey } from '../state/types';
import { computeDuskFactor } from '../gis/gurugramFacadeShader';

export const TIME_MODES: Record<TimeModeKey, TimeModeConfig> = {
  sunset: {
    label: 'Sunset',
    top: 0x160f30, mid: 0x7b3e60, horizon: 0xf4a26e,
    fog: 0x8a5264, fogDensity: 0.0012,
    hemiSky: 0xd99e8f, hemiGround: 0x452b2d, hemiInt: 1.05,
    sunCol: 0xffb976, sunInt: 1.85, fillInt: 0.65,
    envInt: 0.85, exposure: 1.02, bloom: 0.13,
    winEmit: 1.15, winTint: 0xffdfa8, stripEmit: 1.35,
    stars: 0.25, dust: 0xffc88a, dustOp: 0.55,
    clouds: 0xf6b99c, rain: false,
    disc: { colA: '#fff4d6', colB: '#ff7e47', y: 34, size: 78, striped: false },
  },
  morning: {
    label: 'Morning',
    top: 0x2b6fd6, mid: 0x8cc5f8, horizon: 0xffe6c7,
    fog: 0xd4e2f0, fogDensity: 0.0012,
    hemiSky: 0xfff5e6, hemiGround: 0x7a6c5d, hemiInt: 1.42,
    sunCol: 0xffe6bd, sunInt: 2.25, fillInt: 0.82,
    envInt: 1.12, exposure: 1.06, bloom: 0.08,
    winEmit: 0.35, winTint: 0xfff6e0, stripEmit: 0.95,
    stars: 0.0, dust: 0xffffff, dustOp: 0.15,
    clouds: 0xffffff, rain: false,
    disc: { colA: '#ffffff', colB: '#fde68a', y: 68, size: 54, striped: false },
  },
  day: {
    label: 'Day',
    top: 0x1d4ed8, mid: 0x7dd3fc, horizon: 0xe0f2fe,
    fog: 0xc2daf2, fogDensity: 0.0011,
    hemiSky: 0xffffff, hemiGround: 0x8c7f70, hemiInt: 1.50,
    sunCol: 0xffffff, sunInt: 2.45, fillInt: 0.85,
    envInt: 1.25, exposure: 1.08, bloom: 0.05,
    winEmit: 0.16, winTint: 0xffffff, stripEmit: 0.72,
    stars: 0.0, dust: 0xffffff, dustOp: 0.0,
    clouds: 0xffffff, rain: false,
    disc: { colA: '#ffffff', colB: '#fef9c3', y: 120, size: 46, striped: false },
  },
  night: {
    label: 'Night',
    top: 0x050916, mid: 0x121d38, horizon: 0x263864,
    fog: 0x24345a, fogDensity: 0.0019,
    hemiSky: 0x6b8cff, hemiGround: 0x252a38, hemiInt: 0.92,
    sunCol: 0xcad8ff, sunInt: 0.78, fillInt: 0.50,
    envInt: 0.52, exposure: 1.04, bloom: 0.17,
    winEmit: 1.55, winTint: 0xdcecff, stripEmit: 1.55,
    stars: 1.0, dust: 0x93c5fd, dustOp: 0.4,
    clouds: 0x1e2c4a, rain: false,
    disc: { colA: '#f8fafc', colB: '#cbd5e1', y: 92, size: 42, striped: false },
  },
  cyberpunk: {
    label: 'Neon',
    top: 0x09011f, mid: 0x2e0b4c, horizon: 0xff2a85,
    fog: 0x2a0f44, fogDensity: 0.0022,
    hemiSky: 0x00f0ff, hemiGround: 0xff2a85, hemiInt: 1.05,
    sunCol: 0xff4da6, sunInt: 1.25, fillInt: 0.92,
    envInt: 0.78, exposure: 1.08, bloom: 0.32,
    winEmit: 2.0, winTint: 0xffc8ff, stripEmit: 2.6,
    stars: 1.0, dust: 0x22d3ee, dustOp: 0.75,
    clouds: 0x5b21b6, rain: false,
    disc: { colA: '#fde047', colB: '#ff1e8a', y: 38, size: 118, striped: true },
  },
  emerald: {
    label: 'Emerald',
    top: 0x02120a, mid: 0x0a3822, horizon: 0x16a34a,
    fog: 0x0a2e1c, fogDensity: 0.0021,
    hemiSky: 0x4ade80, hemiGround: 0x0f291c, hemiInt: 0.95,
    sunCol: 0x86efac, sunInt: 1.05, fillInt: 0.65,
    envInt: 0.65, exposure: 1.08, bloom: 0.25,
    winEmit: 1.75, winTint: 0x86efac, stripEmit: 2.1,
    stars: 0.85, dust: 0x4ade80, dustOp: 0.65,
    clouds: 0x14532d, rain: false,
    disc: { colA: '#dcfce7', colB: '#22c55e', y: 84, size: 48, striped: false },
  },
  rain: {
    label: 'Monsoon',
    top: 0x0b1220, mid: 0x263449, horizon: 0x4b5c74,
    fog: 0x435269, fogDensity: 0.0038,
    hemiSky: 0x8ea0b8, hemiGround: 0x1e293b, hemiInt: 0.88,
    sunCol: 0xbfd0e2, sunInt: 0.65, fillInt: 0.50,
    envInt: 0.82, exposure: 1.00, bloom: 0.16,
    winEmit: 1.15, winTint: 0xffe8c2, stripEmit: 1.55,
    stars: 0.0, dust: 0x7dd3fc, dustOp: 0.12,
    clouds: 0x3b4960, rain: true,
    disc: { colA: '#cbd5e1', colB: '#475569', y: 66, size: 48, striped: false },
  },
};

// Procedural Celestial Disc (crisp moon / glowing sun / striped synthwave disc!)
const discCanvas = document.createElement('canvas');
discCanvas.width = 256; discCanvas.height = 256;
const discCtx = discCanvas.getContext('2d')!;
const SKY_SCALE = ENABLE_GIS ? 6.5 : 1.0;
const discTex = new THREE.CanvasTexture(discCanvas);
discTex.colorSpace = THREE.SRGBColorSpace;
const discMat = new THREE.SpriteMaterial({ map: discTex, transparent: true, fog: false, depthWrite: false });
export const skyDisc = new THREE.Sprite(discMat);
skyDisc.position.set(-45 * SKY_SCALE, 34 * SKY_SCALE, -270 * SKY_SCALE);
skyDisc.scale.set(78 * SKY_SCALE, 78 * SKY_SCALE, 1);
scene.add(skyDisc);

export function paintSkyDisc(cfg: TimeModeConfig['disc']) {
  discCtx.clearRect(0, 0, 256, 256);
  const grad = discCtx.createLinearGradient(0, 18, 0, 238);
  grad.addColorStop(0, cfg.colA);
  grad.addColorStop(1, cfg.colB);
  discCtx.save();
  discCtx.beginPath();
  discCtx.arc(128, 128, 110, 0, Math.PI * 2);
  discCtx.closePath();
  discCtx.clip();
  discCtx.fillStyle = grad;
  discCtx.fillRect(0, 0, 256, 256);
  if (cfg.striped) {
    discCtx.globalCompositeOperation = 'destination-out';
    for (let y = 132; y < 245; y += 16) {
      discCtx.fillRect(0, y, 256, 4 + ((y - 132) / 110) * 6);
    }
  }
  discCtx.restore();
  discTex.needsUpdate = true;
  skyDisc.position.y = cfg.y * SKY_SCALE;
  skyDisc.scale.set(cfg.size * SKY_SCALE, cfg.size * SKY_SCALE, 1);
}
paintSkyDisc(TIME_MODES.sunset.disc);

// Floating Atmospheric Dust / Firefly particles per theme
// Soft glowing circular sprite texture (eliminates square pixel stars AND square sky dust!)
function makeSoftStarTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
  g.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  g.addColorStop(0.18, 'rgba(235,244,255,0.92)');
  g.addColorStop(0.45, 'rgba(186,214,255,0.28)');
  g.addColorStop(1.0, 'rgba(148,184,255,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
const _softGlowDotTex = makeSoftStarTexture();

export const dustCount = 260;
export const dustGeo = new THREE.BufferGeometry();
export const dustPos = new Float32Array(dustCount * 3);
for (let i = 0; i < dustCount; i++) {
  dustPos[i * 3] = (Math.random() - 0.5) * 200;
  dustPos[i * 3 + 1] = 3 + Math.random() * 105;
  dustPos[i * 3 + 2] = (Math.random() - 0.5) * 180;
}
dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
const dustMat = new THREE.PointsMaterial({
  map: _softGlowDotTex,
  color: 0xffc88a,
  size: 1.9,
  transparent: true,
  opacity: 0.48,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
});
export const skyDust = new THREE.Points(dustGeo, dustMat);
scene.add(skyDust);

// Shooting star meteor streak (Night / Neon / Emerald)
const meteorGeo = new THREE.BufferGeometry().setFromPoints([
  new THREE.Vector3(0, 0, 0), new THREE.Vector3(18, 6, -4),
]);
export const meteorMat = new THREE.LineBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.0 });
export const meteor = new THREE.Line(meteorGeo, meteorMat);
scene.add(meteor);
export const meteorState = { timer: 2.0, life: 0.0 };

// Floating Hot-Air Balloons (mature dark jewel/earth matte ripstop + staggered propane throat glow!)
export const skyCraftGroup = new THREE.Group();
export const balloons: Array<any> = [];
const balloonSpecs = [
  { x: -48, y: 76, z: -20, col: 0x132238, stripe: 0xb58234, trim: 0x23262e, r: 4.4, sp: 0.22, rad: 18 }, // Midnight Navy & Antique Gold
  { x: 48,  y: 84, z: -12, col: 0x4a1520, stripe: 0xc8b69a, trim: 0x2a3038, r: 5.0, sp: 0.16, rad: 22 }, // Oxblood Burgundy & Warm Sand
  { x: 8,   y: 96, z: -62, col: 0x7c3d18, stripe: 0x14333a, trim: 0x1b1f26, r: 4.2, sp: 0.19, rad: 16 }, // Burnt Copper & Deep Petrol
];
balloonSpecs.forEach((b, idx) => {
  const g = new THREE.Group();
  const uBurnerIntensity = { value: 0.25 };
  const envMat = new THREE.MeshStandardMaterial({
    color: b.col,
    roughness: 0.72,
    metalness: 0.05,
  });
  envMat.customProgramCacheKey = () => 'tsc-balloon-throat-glow-v1';
  envMat.onBeforeCompile = (shader) => {
    shader.uniforms.uBurnerIntensity = uBurnerIntensity;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBalLocal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBalLocal = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uBurnerIntensity;\nvarying vec3 vBalLocal;',
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float hNorm = clamp((vBalLocal.y + ${b.r.toFixed(2)}) / ${(b.r * 2).toFixed(2)}, 0.0, 1.0);
        float throatGlow = pow(clamp(1.0 - hNorm, 0.0, 1.0), 2.35);
        float az = atan(vBalLocal.z, vBalLocal.x);
        float seamShade = 0.82 + 0.18 * abs(sin(az * 6.0));
        totalEmissiveRadiance += vec3(1.0, 0.55, 0.16) * throatGlow * seamShade * uBurnerIntensity * 1.25;`,
      );
  };
  const env = new THREE.Mesh(new THREE.SphereGeometry(b.r, 20, 16), envMat);
  env.scale.set(1, 1.24, 1);
  g.add(env);
  const band = new THREE.Mesh(
    new THREE.TorusGeometry(b.r * 0.99, b.r * 0.075, 10, 24),
    new THREE.MeshStandardMaterial({ color: b.stripe, roughness: 0.68, metalness: 0.18 }),
  );
  band.rotation.x = Math.PI / 2;
  g.add(band);
  // Subtle dark skirt throat + warm propane burner + wicker basket suspended underneath
  const skirt = new THREE.Mesh(
    new THREE.CylinderGeometry(b.r * 0.34, b.r * 0.20, b.r * 0.36, 12),
    new THREE.MeshStandardMaterial({ color: b.trim, roughness: 0.82, metalness: 0.08 }),
  );
  skirt.position.y = -b.r * 1.18;
  g.add(skirt);
  const burner = new THREE.Mesh(
    new THREE.SphereGeometry(0.58, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xffa742 }),
  );
  burner.position.y = -b.r * 1.38;
  g.add(burner);
  const basket = new THREE.Mesh(
    new THREE.BoxGeometry(1.4, 1.1, 1.4),
    new THREE.MeshStandardMaterial({ color: 0x4e321d, roughness: 0.88 }),
  );
  basket.position.y = -b.r * 1.66;
  g.add(basket);
  g.position.set(b.x, b.y, b.z);
  skyCraftGroup.add(g);
  balloons.push({ g, base: b, phase: idx * 2.17, uBurnerIntensity });
});

// Sleek glowing Sky Blimp slowly orbiting across the horizon with CYBER HUB banner
export const blimp = new THREE.Group();
const blimpHull = new THREE.Mesh(
  new THREE.SphereGeometry(5.5, 24, 16),
  new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.45, roughness: 0.28 })
);
blimpHull.scale.set(2.4, 0.9, 0.9);
blimp.add(blimpHull);
const gondola = new THREE.Mesh(
  new THREE.BoxGeometry(4.2, 1.4, 1.6),
  new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.35 })
);
gondola.position.y = -5.4;
blimp.add(gondola);
// Crisp LED dot-matrix scrolling banner texture for the Cyber Hub sky blimp
const bannerCanvas = document.createElement('canvas');
bannerCanvas.width = 512; bannerCanvas.height = 96;
const bCtx = bannerCanvas.getContext('2d')!;
bCtx.fillStyle = '#050814';
bCtx.fillRect(0, 0, 512, 96);
bCtx.fillStyle = '#38bdf8';
bCtx.font = 'bold 42px monospace';
bCtx.textAlign = 'left';
bCtx.textBaseline = 'middle';
bCtx.fillText('  CYBER HUB · GURUGRAM · DLF  ', 8, 50);
// Subtle dark LED pixel grid overlay
bCtx.fillStyle = 'rgba(0,0,0,0.45)';
for (let x = 0; x < 512; x += 4) bCtx.fillRect(x, 0, 1, 96);
for (let y = 0; y < 96; y += 4) bCtx.fillRect(0, y, 512, 1);
export const bannerTex = new THREE.CanvasTexture(bannerCanvas);
bannerTex.colorSpace = THREE.SRGBColorSpace;
bannerTex.wrapS = THREE.RepeatWrapping;
bannerTex.magFilter = THREE.NearestFilter;
const bannerMat = new THREE.MeshBasicMaterial({ map: bannerTex, side: THREE.DoubleSide, toneMapped: false });
const banner = new THREE.Mesh(new THREE.PlaneGeometry(18, 3.6), bannerMat);
banner.position.set(0, -0.2, 5.15);
blimp.add(banner);
const bannerBack = banner.clone();
bannerBack.position.z = -5.15;
bannerBack.rotation.y = Math.PI;
blimp.add(bannerBack);
blimp.position.set(-110, 108, -18);
skyCraftGroup.add(blimp);
scene.add(skyCraftGroup);

// Atmospheric Twinkling Starfield ShaderMaterial (1,650 stars, horizon skyglow fade, soft glow!)
const starGeo = new THREE.BufferGeometry();
const starCount = 1650;
const starPos = new Float32Array(starCount * 3);
const starTint = new Float32Array(starCount * 3);
const starSize = new Float32Array(starCount);
const starPhase = new Float32Array(starCount);
const starSpeed = new Float32Array(starCount);
const _stCol = new THREE.Color();
for (let i = 0; i < starCount; i++) {
  const th = Math.random() * Math.PI * 2;
  // Clamp above 7 deg elevation so stars stay clear of NH-48 skyline haze
  const ph = Math.acos(0.12 + Math.random() * 0.88);
  const r = 460 + Math.random() * 140;
  starPos[i * 3] = Math.sin(ph) * Math.cos(th) * r;
  starPos[i * 3 + 1] = Math.cos(ph) * r;
  starPos[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * r;
  const temp = Math.random();
  _stCol.setHex(temp < 0.20 ? 0xb8d4ff : (temp < 0.85 ? 0xe8f0ff : 0xffe3b3));
  starTint[i * 3] = _stCol.r;
  starTint[i * 3 + 1] = _stCol.g;
  starTint[i * 3 + 2] = _stCol.b;
  starSize[i] = 2.2 + Math.random() * 3.4;
  starPhase[i] = Math.random() * Math.PI * 2;
  starSpeed[i] = 0.6 + Math.random() * 1.4;
}
starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
starGeo.setAttribute('aTint', new THREE.BufferAttribute(starTint, 3));
starGeo.setAttribute('aSize', new THREE.BufferAttribute(starSize, 1));
starGeo.setAttribute('aPhase', new THREE.BufferAttribute(starPhase, 1));
starGeo.setAttribute('aSpeed', new THREE.BufferAttribute(starSpeed, 1));

export const starShaderMat = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  fog: false,
  uniforms: {
    uTime: livingState.uTime,
    uNightFactor: { value: 0.25 },
    uPixelRatio: { value: Math.min(typeof window !== 'undefined' ? window.devicePixelRatio : 1, 2) },
  },
  vertexShader: `
    attribute float aSize;
    attribute float aPhase;
    attribute float aSpeed;
    attribute vec3 aTint;
    uniform float uTime;
    uniform float uPixelRatio;
    varying float vTwinkle;
    varying float vHorizonFade;
    varying vec3 vTint;
    void main() {
      vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mvPos;
      gl_PointSize = clamp(aSize * uPixelRatio, 1.5, 9.0);
      vTwinkle = 0.78 + 0.22 * sin(uTime * aSpeed + aPhase);
      float elev = normalize(position).y;
      vHorizonFade = smoothstep(0.10, 0.34, elev);
      vTint = aTint;
    }
  `,
  fragmentShader: `
    uniform float uNightFactor;
    varying float vTwinkle;
    varying float vHorizonFade;
    varying vec3 vTint;
    void main() {
      vec2 uv = gl_PointCoord * 2.0 - 1.0;
      float r2 = dot(uv, uv);
      if (r2 > 1.0) discard;
      float r = sqrt(r2);
      float core = exp(-r2 * 10.0);
      float halo = pow(1.0 - r, 2.6) * 0.42;
      float alpha = (core + halo) * vTwinkle * vHorizonFade * uNightFactor;
      gl_FragColor = vec4(vTint * (0.9 + core * 0.5), alpha);
    }
  `,
});
// Compatibility shim so existing starMat.opacity reads/writes drive uNightFactor cleanly
export const starMat = {
  get opacity() { return starShaderMat.uniforms.uNightFactor.value; },
  set opacity(v: number) { starShaderMat.uniforms.uNightFactor.value = v; },
};
export const stars = new THREE.Points(starGeo, starShaderMat);
scene.add(stars);

// Volumetric-style feathery procedural clouds (soft layered radial puffs — zero blobby spheres!)
function makeCloudTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 256);
  const puffs = [
    [160, 148, 86], [220, 122, 102], [292, 130, 94], [358, 152, 76], [248, 158, 92], [116, 162, 58],
  ];
  puffs.forEach(([px, py, pr]) => {
    const g = ctx.createRadialGradient(px, py - pr * 0.12, pr * 0.08, px, py, pr);
    g.addColorStop(0.0, 'rgba(255,255,255,0.85)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.42)');
    g.addColorStop(1.0, 'rgba(255,255,255,0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const cloudTex = makeCloudTexture();
export const cloudMat = new THREE.SpriteMaterial({ map: cloudTex, color: 0xf6b99c, transparent: true, opacity: 0.62, depthWrite: false });
export const cloudGroup = new THREE.Group();
for (let i = 0; i < 20; i++) {
  const sp = new THREE.Sprite(cloudMat);
  const sc = 56 + (i % 5) * 18;
  sp.scale.set(sc * 1.9, sc * 0.72, 1);
  sp.position.set((Math.random() - 0.5) * 440, 108 + Math.random() * 68, (Math.random() - 0.5) * 340);
  sp.userData.speed = 1.4 + (i % 4) * 0.65;
  cloudGroup.add(sp);
}
if (ENABLE_GIS) cloudGroup.scale.setScalar(3.5);
scene.add(cloudGroup);

// Crisp diagonal falling Monsoon rain streaks (LineSegments — looks like real Gurgaon rain!)
export const rainCount = 900;
export const rainGeo = new THREE.BufferGeometry();
export const rainPos = new Float32Array(rainCount * 6);
for (let i = 0; i < rainCount; i++) {
  const rx = (Math.random() - 0.5) * 160;
  const ry = Math.random() * 88;
  const rz = (Math.random() - 0.5) * 140;
  rainPos[i * 6] = rx;
  rainPos[i * 6 + 1] = ry;
  rainPos[i * 6 + 2] = rz;
  rainPos[i * 6 + 3] = rx - 0.45;
  rainPos[i * 6 + 4] = ry - 3.6;
  rainPos[i * 6 + 5] = rz;
}
rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
export const rainMat = new THREE.LineBasicMaterial({ color: 0xcbe8ff, transparent: true, opacity: 0.48, depthWrite: false });
export const rainDrops = new THREE.LineSegments(rainGeo, rainMat);
rainDrops.visible = false;
scene.add(rainDrops);

// 360° Distant Gurugram Skyline Silhouette Ring (eliminates empty grey horizon south of Rapid Metro & between towers!)
export const horizonGroup = new THREE.Group();
const hMat = new THREE.MeshStandardMaterial({ color: 0x162033, roughness: 0.72, metalness: 0.35 });
const hCapMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
for (let i = 0; i < 40; i++) {
  const ang = (i / 40) * Math.PI * 2;
  const dist = 175 + ((i * 37) % 75);
  const w = 14 + ((i * 13) % 16);
  const d = 14 + ((i * 17) % 14);
  const h = 22 + ((i * 29) % 58);
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), hMat);
  b.position.set(Math.cos(ang) * dist, h / 2 - 0.5, Math.sin(ang) * dist);
  b.rotation.y = -ang;
  horizonGroup.add(b);
  if (i % 3 === 0) {
    const cap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, 0.5, d + 0.4), hCapMat);
    cap.position.set(b.position.x, h - 0.4, b.position.z);
    cap.rotation.y = -ang;
    horizonGroup.add(cap);
  }
}
scene.add(horizonGroup);


function makeUrbanApronTex() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#d4d0c8';
  ctx.fillRect(0, 0, 256, 256);
  let s = 4242;
  const rand = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  for (let i = 0; i < 650; i++) {
    const g = Math.floor(192 + rand() * 36);
    ctx.fillStyle = `rgb(${g},${g - 3},${g - 7})`;
    ctx.fillRect(rand() * 256, rand() * 256, 6 + rand() * 14, 6 + rand() * 14);
  }
  ctx.strokeStyle = 'rgba(130,130,135,0.28)';
  ctx.lineWidth = 2;
  for (let k = 0; k < 256; k += 64) {
    ctx.beginPath(); ctx.moveTo(k, 0); ctx.lineTo(k, 256); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, k); ctx.lineTo(256, k); ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(38, 38);
  return tex;
}

if (ENABLE_GIS) {
  horizonGroup.visible = false;
  runtime.gisGroundMat = new THREE.MeshBasicMaterial({ map: makeUrbanApronTex(), color: 0x5c5852, depthWrite: true });
  runtime.gisGroundMat.customProgramCacheKey = () => 'tsc-gis-apron-fade-v1';
  runtime.gisGroundMat.onBeforeCompile = (shader) => {
    shader.uniforms.uHorizonColor = runtime.gisGroundHorizonU;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vApronWorldPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvApronWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uHorizonColor;\nvarying vec3 vApronWorldPos;')
      .replace(
        '#include <dithering_fragment>',
        `float apronR = length(vApronWorldPos.xz);
         gl_FragColor.rgb = mix(gl_FragColor.rgb, uHorizonColor, smoothstep(1450.0, 2950.0, apronR));
         #include <dithering_fragment>`
      );
  };
  const gisApron = new THREE.Mesh(new THREE.CircleGeometry(3100, 48), runtime.gisGroundMat);
  gisApron.rotation.x = -Math.PI / 2;
  gisApron.position.y = -0.25;
  gisApron.receiveShadow = false;
  gisApron.castShadow = false;
  gisApron.name = 'GIS_GroundApron';
  scene.add(gisApron);
  // Subtle required ODbL attribution strip visible strictly under ?gis=1
  const gisAttr = document.createElement('div');
  gisAttr.id = 'gis-attribution';
  gisAttr.style.cssText =
    'position:fixed;right:12px;bottom:68px;z-index:18;pointer-events:none;font:500 10px/1.2 system-ui,sans-serif;' +
    'color:rgba(226,232,240,0.92);background:rgba(15,23,42,0.72);border-radius:6px;padding:3px 8px;';
  gisAttr.textContent = 'GIS Data: © Overture Maps · © OpenStreetMap · Google Open Buildings 2.5D (ODbL)';
  document.body.appendChild(gisAttr);
}

export function applyTimeMode(key: TimeModeKey) {
  const m = TIME_MODES[key];
  skyMat.uniforms.topColor.value.setHex(m.top);
  skyMat.uniforms.midColor.value.setHex(m.mid);
  skyMat.uniforms.horizonColor.value.setHex(m.horizon);
  (scene.background as THREE.Color).setHex(m.mid);
  const fog = scene.fog as THREE.FogExp2; fog.color.setHex(m.fog);
  fog.density = ENABLE_GIS ? m.fogDensity * 0.30 : m.fogDensity;
  if (runtime.gisGroundMat) {
    const apronTint = ({ sunset: 0x4f434a, morning: 0x7b756b, day: 0x878379, night: 0x1f2634, cyberpunk: 0x261a38, emerald: 0x162b22, rain: 0x262e38 } as Record<string, number>);
    runtime.gisGroundMat.color.setHex(apronTint[key] ?? m.hemiGround);
    runtime.gisGroundHorizonU.value.setHex(key === 'sunset' ? 0xb27670 : m.fog);
  }
  const bundle = runtime.gisMatBundle;
  if (bundle) {
    const roadRough = m.rain ? 0.32 : 0.88;
    bundle.mat_road_major.roughness = roadRough;
    bundle.mat_road_minor.roughness = m.rain ? 0.38 : 0.90;
    const gisWallEmit = ({ day: 0.0, morning: 0.10, sunset: 0.60, rain: 0.70, night: 1.25, emerald: 1.15, cyberpunk: 1.35 } as Record<string, number>)[key] ?? 0.60;
    const accentGlow = ({ day: 0.15, morning: 0.35, sunset: 1.35, rain: 1.45, night: 1.85, emerald: 1.95, cyberpunk: 2.10 } as Record<string, number>)[key] ?? 1.35;
    ['mat_glass_office', 'mat_concrete_commercial', 'mat_residential', 'mat_utility_low', 'mat_lod2_walls'].forEach((mn) => {
      const mm = bundle[mn];
      if (mm) {
        mm.emissiveIntensity = gisWallEmit * (mm.userData.gisEmitMul ?? 1.0);
        mm.emissive.setHex(key === 'day' || key === 'morning' ? 0xffffff : m.winTint);
        if (mm.userData.uLobbyEmit) mm.userData.uLobbyEmit.value = gisWallEmit;
        if (mm.userData.uDuskFactor) mm.userData.uDuskFactor.value = computeDuskFactor(key);
      }
    });
    if (bundle.mat_rooftop_accent) {
      bundle.mat_rooftop_accent.color.setScalar(accentGlow);
    }
    // Step 3C: muted natural park turf & canopy theme curve (prevents glowing neon parks at night)
    const parkTint = ({ day: 0xc8d0b8, morning: 0xb8cfb8, sunset: 0xd9b48a, night: 0x2d3830, emerald: 0x264434, cyberpunk: 0x3a2a4d, rain: 0x6d8568 } as Record<string, number>)[key] ?? 0xc8d0b8;
    if (bundle.mat_park_green) {
      bundle.mat_park_green.color.setHex(parkTint);
      bundle.mat_park_green.roughness = m.rain ? 0.72 : 0.95;
    }
    if (envScatterRefs.canopyMat) envScatterRefs.canopyMat.color.setHex(parkTint);
    if (envScatterRefs.trunkMat) envScatterRefs.trunkMat.color.setHex(key === 'night' || key === 'cyberpunk' || key === 'emerald' ? 0x2f2822 : 0x5c4b3c);
    // Step 3C: golden NH-48 / MG Road / arterial streetlight ribbons & 1km+ DGCA beacon curves
    const bulbMult = ({ day: 0.12, morning: 0.35, sunset: 1.35, rain: 1.65, night: 1.95, emerald: 2.00, cyberpunk: 2.10 } as Record<string, number>)[key] ?? 1.35;
    const poolOp = ({ day: 0.0, morning: 0.14, sunset: 0.42, rain: 0.58, night: 0.65, emerald: 0.62, cyberpunk: 0.68 } as Record<string, number>)[key] ?? 0.42;
    if (envScatterRefs.bulbMat) envScatterRefs.bulbMat.color.setScalar(bulbMult);
    if (envScatterRefs.poolMesh) {
      envScatterRefs.poolMesh.visible = poolOp > 0.01;
      if (envScatterRefs.poolMat) envScatterRefs.poolMat.opacity = poolOp;
    }
    if (envScatterRefs.beaconMesh) {
      envScatterRefs.beaconMesh.visible = key !== 'day';
    }
    if (envScatterRefs.signPanelMat) {
      const signEmit = ({ day: 0.08, morning: 0.28, sunset: 1.05, rain: 1.20, night: 1.55, emerald: 1.65, cyberpunk: 1.75 } as Record<string, number>)[key] ?? 1.05;
      envScatterRefs.signPanelMat.emissiveIntensity = signEmit;
    }
  }
  hemiLight.color.setHex(m.hemiSky);
  hemiLight.groundColor.setHex(m.hemiGround);
  hemiLight.intensity = m.hemiInt;
  sun.color.setHex(m.sunCol);
  sun.intensity = m.sunInt;
  fillLight.intensity = m.fillInt;
  scene.environmentIntensity = m.envInt;
  renderer.toneMappingExposure = m.exposure;
  bloom.strength = m.bloom;
  starMat.opacity = m.stars;
  dustMat.color.setHex(m.dust);
  dustMat.opacity = m.dustOp;
  paintSkyDisc(m.disc);
  skyDisc.visible = !m.rain;
  cloudMat.color.setHex(m.clouds);
  rainDrops.visible = m.rain;
  // Living-World Iteration 1+2 theme curves: wind sway, wet puddles, leaf rim, dark non-glaring sidewalks, car headlight cones & flowing 12km2 traffic!
  livingState.uWindAmp.value = m.rain ? 2.35 : ((key === 'night' || key === 'emerald' || key === 'cyberpunk') ? 0.55 : 1.0);
  livingState.uWetness.value = m.rain ? 1.0 : 0.0;
  livingState.uLeafRimColor.value.setHex(key === 'sunset' ? 0xffb37a : (key === 'day' || key === 'morning' ? 0xd9f99d : 0x38bdf8));
  if (livingState.sidewalkMats.length > 0) {
    const swCol = m.rain ? 0x3c434d : ((key === 'day' || key === 'morning') ? 0x9a968e : (key === 'sunset' ? 0x87766e : 0x444952));
    livingState.sidewalkMats.forEach((sm) => { sm.color.setHex(swCol); sm.roughness = m.rain ? 0.35 : 0.90; });
  }
  // Iteration 3: ground Rapid Metro station/skywalk concrete & steel against Night cyan wash
  if (livingState.stationStructMats.length > 0) {
    const isDark = key === 'night' || key === 'cyberpunk' || key === 'emerald';
    const tr = m.rain ? 0.74 : (isDark ? 0.76 : 1.0);
    const tg = m.rain ? 0.76 : (isDark ? 0.72 : 1.0);
    const tb = m.rain ? 0.78 : (isDark ? 0.66 : 1.0);
    const sr = m.rain ? 0.55 : (isDark ? 0.82 : 0.80);
    livingState.stationStructMats.forEach((entry) => {
      entry.mat.color.setRGB(entry.baseColor.r * tr, entry.baseColor.g * tg, entry.baseColor.b * tb);
      entry.mat.roughness = sr;
    });
  }
  if (livingState.stationGlassMats.length > 0) {
    const sgEmit = ({ day: 0.06, morning: 0.14, sunset: 0.24, rain: 0.30, night: 0.30, cyberpunk: 0.32, emerald: 0.28 } as Record<string, number>)[key] ?? 0.24;
    livingState.stationGlassMats.forEach((gm) => { gm.emissiveIntensity = sgEmit; });
  }
  if (livingState.distTrainMat) {
    livingState.distTrainMat.emissiveIntensity = key === 'day' ? 0.08 : (key === 'morning' ? 0.35 : (key === 'sunset' ? 1.05 : 1.45));
  }
  if (livingState.distTrainLampMesh) livingState.distTrainLampMesh.visible = key !== 'day';
  const coneOp = key === 'day' ? 0.0 : (key === 'morning' ? 0.16 : (key === 'sunset' ? 0.45 : 0.72));
  if (livingState.carConeMat) livingState.carConeMat.opacity = coneOp;
  if (livingState.carConeMesh) livingState.carConeMesh.visible = coneOp > 0.01;
  if (livingState.metroBeamMat) {
    livingState.metroBeamMat.opacity = coneOp * 0.9;
    if (livingState.metroBeamMesh) livingState.metroBeamMesh.visible = coneOp > 0.01;
  }
  if (livingState.distHeadMat) {
    livingState.distHeadMat.color.setHex(key === 'day' ? 0x3a404a : 0xfff0cf);
    livingState.distHeadMat.toneMapped = key === 'day';
  }
  if (livingState.distTailMesh) livingState.distTailMesh.visible = key !== 'day' && key !== 'morning';
  upgradedGlassMats.forEach((gm) => {
    gm.emissiveIntensity = m.winEmit * (gm.userData?.gisEmitMul ?? 1.0);
    gm.emissive.setHex(m.winTint);
  });
  accentLightMats.forEach((am) => { am.emissiveIntensity = m.stripEmit; });
  const b = document.getElementById('btn-time');
  if (b) b.textContent = m.label;
}
