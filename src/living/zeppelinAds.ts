import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { livingState } from '../state/appState';

export interface ZeppelinAdSpec {
  id: string;
  kicker: string;
  title: string;
  subtitle: string;
  footer: string;
  bgTop: string;
  bgBot: string;
  accent: string;
  ink: string;
  motif?: 'diamond' | 'grid' | 'stripes' | 'frame';
}

export interface ZeppelinInstance {
  root: THREE.Group;
  props: THREE.Object3D[];
  strobeMat: THREE.MeshBasicMaterial | null;
  bannerMat: THREE.MeshStandardMaterial | null;
  baseX: number;
  baseY: number;
  baseZ: number;
  orbitRx: number;
  orbitRz: number;
  orbitSpeed: number;
  phase: number;
}

/**
 * Generates a subtle brushed-aluminum panel texture for the giant Zeppelin envelope
 * so Sunset gold, Day clouds, and Night city glow glint across realistic metallic seams.
 */
export function makeBrushedAluminumTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#c8cdd4';
  ctx.fillRect(0, 0, 512, 512);
  // Subtle horizontal brushed-metal grain
  for (let y = 0; y < 512; y += 2) {
    const shade = 188 + Math.round(Math.sin(y * 0.43) * 14 + Math.cos(y * 1.17) * 8);
    ctx.fillStyle = `rgb(${shade},${shade + 3},${shade + 6})`;
    ctx.fillRect(0, y, 512, 1);
  }
  // Riveted aluminum panel seams
  ctx.strokeStyle = 'rgba(70,78,88,0.42)';
  ctx.lineWidth = 2;
  for (let x = 0; x < 512; x += 64) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 512); ctx.stroke();
  }
  for (let y = 0; y < 512; y += 64) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(512, y); ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Renders a crisp 1024x1792 woven-fabric vertical billboard poster from data/zeppelin_ads.json.
 * Zero external image copyrights — stylized geometric editorial layouts inspired by
 * monumental sky banners suspended from giant silver zeppelins.
 */
export function renderZeppelinBannerTexture(ad: ZeppelinAdSpec): { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture } {
  const W = 512;
  const H = 896;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, ad.bgTop);
  grad.addColorStop(1, ad.bgBot);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Subtle decorative border frame (echoes monumental playing-card-style hanging poster!)
  ctx.strokeStyle = ad.accent;
  ctx.lineWidth = 10;
  ctx.strokeRect(24, 24, W - 48, H - 48);
  ctx.lineWidth = 2;
  ctx.globalAlpha = 0.55;
  ctx.strokeRect(42, 42, W - 84, H - 84);
  ctx.globalAlpha = 1.0;

  // Editorial background motif
  ctx.save();
  ctx.globalAlpha = 0.14;
  ctx.strokeStyle = ad.accent;
  ctx.fillStyle = ad.accent;
  if (ad.motif === 'diamond') {
    ctx.beginPath();
    ctx.moveTo(W / 2, 160);
    ctx.lineTo(W - 84, H / 2);
    ctx.lineTo(W / 2, H - 160);
    ctx.lineTo(84, H / 2);
    ctx.closePath();
    ctx.lineWidth = 8;
    ctx.stroke();
  } else if (ad.motif === 'grid') {
    for (let x = 60; x < W - 60; x += 48) { ctx.beginPath(); ctx.moveTo(x, 60); ctx.lineTo(x, H - 60); ctx.stroke(); }
    for (let y = 60; y < H - 60; y += 48) { ctx.beginPath(); ctx.moveTo(60, y); ctx.lineTo(W - 60, y); ctx.stroke(); }
  } else if (ad.motif === 'stripes') {
    for (let i = -H; i < W + H; i += 64) {
      ctx.beginPath(); ctx.moveTo(i, 60); ctx.lineTo(i - 220, H - 60); ctx.lineWidth = 12; ctx.stroke();
    }
  } else {
    ctx.strokeRect(86, 150, W - 172, H - 300);
  }
  ctx.restore();

  // Top & corner badge marks
  ctx.fillStyle = ad.accent;
  ctx.font = '700 22px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(ad.kicker, W / 2, 108);

  // Corner pins for authentic monumental placard look
  ctx.beginPath(); ctx.arc(62, 62, 7, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(W - 62, 62, 7, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(62, H - 62, 7, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(W - 62, H - 62, 7, 0, Math.PI * 2); ctx.fill();

  // Monumental stacked headline
  const lines = ad.title.split('\n');
  ctx.fillStyle = ad.ink;
  ctx.font = '900 104px system-ui, -apple-system, sans-serif';
  const startY = H / 2 - ((lines.length - 1) * 112) / 2 - 20;
  lines.forEach((ln, idx) => {
    ctx.fillText(ln, W / 2, startY + idx * 112);
  });

  // Accent divider + subtitle + footer
  ctx.fillStyle = ad.accent;
  ctx.fillRect(W / 2 - 80, H - 244, 160, 6);
  ctx.fillStyle = ad.accent;
  ctx.font = '800 26px system-ui, -apple-system, sans-serif';
  ctx.fillText(ad.subtitle, W / 2, H - 190);
  ctx.fillStyle = ad.ink;
  ctx.globalAlpha = 0.85;
  ctx.font = '600 20px ui-monospace, monospace';
  ctx.fillText(ad.footer, W / 2, H - 116);
  ctx.globalAlpha = 1.0;

  // Subtle woven-fabric cloth grain across entire banner
  ctx.fillStyle = 'rgba(255,255,255,0.035)';
  for (let y = 0; y < H; y += 6) ctx.fillRect(0, y, W, 2);
  for (let x = 0; x < W; x += 6) ctx.fillRect(x, 0, 1, H);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  map.needsUpdate = true;

  // Warm floodlight uplight emissive mask (brightest near top spreader bar & gentle hem wash!)
  const ec = document.createElement('canvas');
  ec.width = 128;
  ec.height = 256;
  const ectx = ec.getContext('2d')!;
  const eg = ectx.createLinearGradient(0, 0, 0, 256);
  eg.addColorStop(0.0, 'rgba(255,244,220,1.0)');
  eg.addColorStop(0.45, 'rgba(255,236,204,0.68)');
  eg.addColorStop(0.85, 'rgba(255,226,184,0.42)');
  eg.addColorStop(1.0, 'rgba(255,214,160,0.58)');
  ectx.fillStyle = eg;
  ectx.fillRect(0, 0, 128, 256);
  const emissiveMap = new THREE.CanvasTexture(ec);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.needsUpdate = true;

  return { map, emissiveMap };
}

/**
 * Attaches the pinned cloth wind-wave vertex shader to Banner_Cloth:
 *   - Top edge (vUv.y == 1.0) rigidly pinned to the dark-steel spreader bar
 *   - Gravity + billowing sine waves grow naturally toward the bottom hem (vUv.y == 0.0)
 *   - Scaled live by livingState.uWindAmp (boosted dramatically in Monsoon!)
 */
function attachClothWindShader(mat: THREE.MeshStandardMaterial): void {
  mat.customProgramCacheKey = () => 'tsc-zeppelin-cloth-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = livingState.uTime;
    shader.uniforms.uWindAmp = livingState.uWindAmp;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uWindAmp;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float drop = 1.0 - uv.y;
        float pin = pow(max(0.0, drop), 1.45);
        float billow = sin(uTime * 1.25 - drop * 4.2 + uv.x * 1.8) * 1.55;
        float ripple = cos(uTime * 2.40 - drop * 8.2 - uv.x * 3.1) * 0.38;
        float gust = 0.72 + 0.28 * sin(uTime * 0.42);
        float disp = (billow + ripple) * gust * pin * max(0.65, uWindAmp);
        transformed.z += disp;
        transformed.y += abs(disp) * 0.07;`,
      );
  };
}

export const activeZeppelins: ZeppelinInstance[] = [];

/**
 * Loads assets/zeppelin_blimp.glb (187.6 KB MIT) + data/zeppelin_ads.json and spawns
 * 2 monumental brushed-silver sky Zeppelins patrolling above the 12 km² Gurugram skyline.
 */
export async function initSilverZeppelins(scene: THREE.Scene, oldBlimp: THREE.Object3D): Promise<void> {
  try {
    const loader = new GLTFLoader();
    const [gltf, adsJson] = await Promise.all([
      new Promise<any>((resolve, reject) => loader.load('./assets/zeppelin_blimp.glb', resolve, undefined, reject)),
      fetch('./data/zeppelin_ads.json').then((r) => r.json()).catch(() => ({ banners: [] })),
    ]);

    const banners: ZeppelinAdSpec[] = (adsJson.banners?.length ? adsJson.banners : [
      {
        id: 'cyberhub_skyline', kicker: 'GURUGRAM · HARYANA', title: 'DLF\nCYBER\nHUB',
        subtitle: 'DINING · PLAZA · CULTURE', footer: 'OPEN AIR · SECTOR 24',
        bgTop: '#0f172a', bgBot: '#1e293b', accent: '#f59e0b', ink: '#f8fafc', motif: 'diamond',
      },
      {
        id: 'smart_city_open', kicker: 'OPEN SOURCE · MIT', title: 'THE\nSMART\nCITY',
        subtitle: '12 KM² DIGITAL TWIN', footer: 'CONTRIBUTE ON GITHUB',
        bgTop: '#0b2239', bgBot: '#082f49', accent: '#38bdf8', ink: '#f8fafc', motif: 'grid',
      },
    ]);

    const alumTex = makeBrushedAluminumTexture();
    const specs = [
      { x: 0, y: 158, z: -38, rx: 145, rz: 48, speed: 0.032, phase: 0.2, adIdx: 0, scale: 1.0 },
      { x: 185, y: 174, z: 120, rx: 165, rz: 65, speed: -0.025, phase: 2.8, adIdx: 1, scale: 0.92 },
    ];

    // Hide the older basic sphere blimp once the giant metallic Zeppelins mount cleanly!
    oldBlimp.visible = false;

    for (const s of specs) {
      const root = new THREE.Group();
      const cloned = gltf.scene.clone(true);
      cloned.scale.setScalar(s.scale);
      root.add(cloned);

      const ad = banners[s.adIdx % banners.length];
      const { map: adMap, emissiveMap: adEmit } = renderZeppelinBannerTexture(ad);
      const props: THREE.Object3D[] = [];
      let bannerMat: THREE.MeshStandardMaterial | null = null;

      cloned.traverse((raw: THREE.Object3D) => {
        if (raw.name.startsWith('Prop_')) props.push(raw);
        const m = raw as THREE.Mesh;
        if (!m.isMesh) return;
        if (m.name.includes('Hull_Envelope') || m.name.startsWith('Fin_')) {
          m.material = new THREE.MeshPhysicalMaterial({
            map: alumTex,
            color: 0xd8dee6,
            metalness: 0.88,
            roughness: 0.26,
            clearcoat: 0.42,
            clearcoatRoughness: 0.16,
            envMapIntensity: 1.45,
          });
        } else if (m.name.includes('Banner_Cloth')) {
          bannerMat = new THREE.MeshStandardMaterial({
            map: adMap,
            emissive: new THREE.Color(0xffffff),
            emissiveMap: adEmit,
            emissiveIntensity: 0.65,
            roughness: 0.78,
            metalness: 0.04,
            side: THREE.DoubleSide,
          });
          attachClothWindShader(bannerMat);
          m.material = bannerMat;
          m.frustumCulled = false;
        }
      });

      root.position.set(s.x, s.y, s.z);
      scene.add(root);
      activeZeppelins.push({
        root, props, strobeMat: null, bannerMat,
        baseX: s.x, baseY: s.y, baseZ: s.z,
        orbitRx: s.rx, orbitRz: s.rz, orbitSpeed: s.speed, phase: s.phase,
      });
    }
    console.info(`[Zeppelin] Mounted ${activeZeppelins.length} brushed-silver Zeppelins with hanging cloth ad banners`);
  } catch (err) {
    console.warn('[Zeppelin] Failed to load zeppelin_blimp.glb; keeping fallback blimp.', err);
  }
}

export function updateSilverZeppelins(dt: number, elapsedSec: number, timeModeKey: string): void {
  const isDay = timeModeKey === 'day';
  const isMorning = timeModeKey === 'morning';
  const bannerEmit = isDay ? 0.08 : (isMorning ? 0.22 : (timeModeKey === 'sunset' ? 0.58 : 1.15));
  for (const z of activeZeppelins) {
    const t = elapsedSec * z.orbitSpeed + z.phase;
    const nx = z.baseX + Math.cos(t) * z.orbitRx;
    const nz = z.baseZ + Math.sin(t) * z.orbitRz;
    const tx = -Math.sin(t) * z.orbitRx * z.orbitSpeed;
    const tz = Math.cos(t) * z.orbitRz * z.orbitSpeed;
    z.root.position.set(nx, z.baseY + Math.sin(t * 2.1) * 3.2, nz);
    // Align Blender +X nose along tangent velocity
    z.root.rotation.y = Math.atan2(-tz, tx);
    for (const p of z.props) p.rotation.x += dt * 16.0;
    if (z.bannerMat) z.bannerMat.emissiveIntensity = bannerEmit;
  }
}
