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
  ctx.font = '900 92px system-ui, -apple-system, sans-serif';
  const startY = H / 2 - ((lines.length - 1) * 102) / 2 - 18;
  lines.forEach((ln, idx) => {
    ctx.fillText(ln, W / 2, startY + idx * 102);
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
  // Critical for glTF UVs: GLTFLoader exports v=0 at the TOP edge (spreader bar)
  map.flipY = false;
  map.anisotropy = 4;
  map.needsUpdate = true;

  // Use the poster's own rich artwork as emissiveMap so dark navy/charcoal stays crisp
  // while glowing typography pops like a floodlit monumental sky billboard!
  return { map, emissiveMap: map };
}

/**
 * Attaches the pinned cloth wind-wave vertex shader to Banner_Cloth:
 *   - Top edge (glTF uv.y == 0.0) rigidly pinned to the dark-steel spreader bar
 *   - Gravity + billowing sine waves grow naturally toward the bottom hem (glTF uv.y == 1.0)
 *   - Scaled live by livingState.uWindAmp (boosted dramatically in Monsoon!)
 */
function attachClothWindShader(mat: THREE.MeshStandardMaterial): void {
  mat.customProgramCacheKey = () => 'tsc-zeppelin-cloth-v2';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = livingState.uTime;
    shader.uniforms.uWindAmp = livingState.uWindAmp;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uWindAmp;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float drop = uv.y;
        float pin = pow(max(0.0, drop), 1.45);
        float billow = sin(uTime * 1.25 - drop * 4.2 + uv.x * 1.8) * 1.45;
        float ripple = cos(uTime * 2.40 - drop * 8.2 - uv.x * 3.1) * 0.35;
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
      // Elevated clear of DLF towers & CyberHub atrium roof (banner bottom hangs ~48 m below hull!)
      { x: 10, y: 208, z: -78, rx: 165, rz: 62, speed: 0.030, phase: 0.4, adIdx: 0, scale: 1.0 },
      { x: 205, y: 224, z: 120, rx: 175, rz: 70, speed: -0.024, phase: 2.8, adIdx: 1, scale: 0.92 },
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
  const bannerEmit = isDay ? 0.12 : (isMorning ? 0.26 : (timeModeKey === 'sunset' ? 0.52 : 0.95));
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
