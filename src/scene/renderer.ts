import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ENABLE_GIS, metroGroup } from '../state/appState';

export const loadingEl = document.getElementById('loading') as HTMLElement;
export const loadStatus = document.getElementById('load-status') as HTMLElement;
export const zoneEl = document.getElementById('zone-name') as HTMLElement;
export const errEl = document.getElementById('error-banner') as HTMLElement;

/**
 * Displays a top-level error banner for asset or initialization failures.
 */
export function showError(msg: string): void {
  errEl.textContent = msg;
  errEl.style.display = 'block';
}

// Scene & renderer (default: bright, balanced Golden-Hour / Sunset!)
export const scene = new THREE.Scene();
scene.background = new THREE.Color(0x4b6a9b);
scene.fog = new THREE.FogExp2(0x7c7482, 0.0020);
scene.add(metroGroup);

export type PerfMode = 'low' | 'high';

/**
 * Resolves the rendering tier using `?perf=low|high` URL override or a lightweight hardware heuristic
 * (inspired by `git-city`'s `perfMode.ts`). Low tier skips post-processing bloom and caps DPR at 1.0.
 */
function detectPerfMode(): PerfMode {
  if (typeof window === 'undefined') return 'high';
  const param = new URLSearchParams(window.location.search).get('perf');
  if (param === 'low' || param === 'high') return param;
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  if (mem !== undefined && mem < 4) return 'low';
  if (navigator.hardwareConcurrency && navigator.hardwareConcurrency < 4) return 'low';
  if (/Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) return 'low';
  return 'high';
}

export const PERF_MODE: PerfMode = detectPerfMode();
const bloomParam = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('bloom') : null;
export const USE_BLOOM = bloomParam === '1' ? true : (bloomParam === '0' ? false : PERF_MODE === 'high');

export const renderer = new THREE.WebGLRenderer({ antialias: PERF_MODE === 'high', powerPreference: 'high-performance' });
// Low tier caps DPR at 1.0; high tier caps at 1.5x to cut HiDPI fillrate by ~44% vs 2x
renderer.setPixelRatio(PERF_MODE === 'low' ? 1 : Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.02;
(document.getElementById('canvas-wrap') as HTMLElement).appendChild(renderer.domElement);

export const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.12, ENABLE_GIS ? 6500 : 950);

// Real-time IBL environment reflections so every glass tower, chrome fin & car truly sparkles!
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.72;

// Subtle filmic bloom (keeps glowing neon crowns crisp without blowing out lobbies or canopy!)
export const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
// Half-res bloom cuts soft-blur GPU fillrate by ~75% with virtually identical glow quality
export const bloom = new UnrealBloomPass(
  new THREE.Vector2(Math.max(1, Math.floor(window.innerWidth * 0.5)), Math.max(1, Math.floor(window.innerHeight * 0.5))),
  0.12,
  0.30,
  0.94,
);
composer.addPass(bloom);

// Dynamic sky dome shader supporting Day / Sunset / Night
const skyGeo = new THREE.SphereGeometry(520, 32, 20);
export const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  uniforms: {
    topColor: { value: new THREE.Color(0x2d5fa1) },
    midColor: { value: new THREE.Color(0x7a8db5) },
    horizonColor: { value: new THREE.Color(0xf4b082) },
  },
  vertexShader: `
    varying vec3 vWorldPos;
    void main() {
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorldPos = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  fragmentShader: `
    uniform vec3 topColor;
    uniform vec3 midColor;
    uniform vec3 horizonColor;
    varying vec3 vWorldPos;
    void main() {
      float h = normalize(vWorldPos).y;
      // Smooth atmospheric mist band (0..14 deg) blends distant silhouettes into the sky dome
      vec3 col = mix(horizonColor, midColor, smoothstep(-0.08, 0.24, h));
      col = mix(col, topColor, smoothstep(0.20, 0.72, h));
      gl_FragColor = vec4(col, 1.0);
    }
  `,
});
const skyDomeMesh = new THREE.Mesh(skyGeo, skyMat);
if (ENABLE_GIS) skyDomeMesh.scale.setScalar(6.5);
scene.add(skyDomeMesh);

// Balanced lighting rigs with Day / Sunset / Night presets
export const hemiLight = new THREE.HemisphereLight(0xbcd4ff, 0x5c4f44, 1.15);
scene.add(hemiLight);
export const sun = new THREE.DirectionalLight(0xffe0b2, 1.65);
sun.position.set(-90, 68, 85);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 10;
sun.shadow.camera.far = 320;
const d = 115;
sun.shadow.camera.left = -d;
sun.shadow.camera.right = d;
sun.shadow.camera.top = d;
sun.shadow.camera.bottom = -d;
scene.add(sun);

export const fillLight = new THREE.DirectionalLight(0x9bc0ff, 0.55);
fillLight.position.set(85, 45, -70);
scene.add(fillLight);

export const amphiLight = new THREE.PointLight(0xffb860, 42, 46, 1.45);
amphiLight.position.set(11, 8.5, -1.5);
scene.add(amphiLight);

export const portalGlow = new THREE.PointLight(0x38bdf8, 22, 34, 1.45);
portalGlow.position.set(11, 7.8, 16.5);
scene.add(portalGlow);

export const stationLight = new THREE.PointLight(0x38bdf8, 28, 48, 1.45);
stationLight.position.set(45, 13.5, 52);
scene.add(stationLight);

// Reused dynamic headlight spill PointLight (intensity 0 by default -> zero shader recompilation!)
export const dynHeadlight = new THREE.PointLight(0xffe7b8, 0, 16, 1.8);
dynHeadlight.position.set(0, 1.2, 24);
scene.add(dynHeadlight);
