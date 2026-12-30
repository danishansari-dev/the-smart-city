import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/**
 * Generates crisp vertical yellow "CYBERHUB" entrance monolith CanvasTexture
 * (nominative text-only label matching the real Gurugram landmark, zero scraped logos).
 */
function makeCyberHubTotemTex(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 1024;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 0, 256, 1024);
  // Subtle geometric accent stripes echoing CyberHub's lively dining totem
  ctx.fillStyle = '#0284c7';
  ctx.fillRect(0, 0, 256, 70);
  ctx.fillStyle = '#fb7185';
  ctx.fillRect(0, 954, 256, 70);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 70, 32, 160);
  ctx.fillRect(224, 790, 32, 164);

  ctx.save();
  ctx.translate(128, 512);
  ctx.rotate(-Math.PI / 2);
  ctx.font = '900 108px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 12;
  ctx.fillStyle = '#ffffff';
  ctx.fillText('CYBERHUB', 0, 4);
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates backlit architectural signboard CanvasTexture (`DLF · CYBER CITY`, `DLF · DOWNTOWN`, etc.).
 */
function makeLandmarkSignTex(title: string, subtitle: string, accentHex: string): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#0b1220';
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, 512, 12);
  ctx.fillRect(0, 116, 512, 12);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 48px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 256, 52);
  ctx.fillStyle = accentHex;
  ctx.font = '700 20px system-ui, sans-serif';
  ctx.fillText(subtitle, 256, 94);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates a tall vertical backlit NH-48 Gateway Pylon banner panel.
 */
function makeGatewayBannerTex(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 768;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createLinearGradient(0, 0, 0, 768);
  g.addColorStop(0, '#0f172a');
  g.addColorStop(0.35, '#1e3a8a');
  g.addColorStop(0.7, '#0284c7');
  g.addColorStop(1, '#0f172a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 768);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 54px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('DLF', 128, 120);
  ctx.fillStyle = '#38bdf8';
  ctx.font = '700 24px system-ui, sans-serif';
  ctx.fillText('CYBER CITY', 128, 168);
  ctx.fillStyle = '#fde047';
  ctx.fillRect(36, 210, 184, 6);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 30px system-ui, sans-serif';
  ctx.fillText('GURUGRAM', 128, 390);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '600 18px system-ui, sans-serif';
  ctx.fillText('NH-48 EXPRESSWAY', 128, 430);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Loads and mounts the 4 iconic Blender 5.3.1 Gurugram landmark GLBs modeled from real
 * Gurugram architecture (`ship_tower.glb`, `downtown_tower.glb`, `cyberhub_pylon.glb`,
 * and twin `gateway_pylon.glb` flanking NH-48). Fails silently if unavailable.
 */
export function initGurugramLandmarks(scene: THREE.Scene): void {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);

  const groundAt = (obj: THREE.Object3D, x: number, z: number, yawRad = 0, scale = 1.0) => {
    const wrap = new THREE.Group();
    const clone = obj.clone(true);
    clone.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(clone);
    const center = box.getCenter(new THREE.Vector3());
    clone.position.set(-center.x, -box.min.y, -center.z);
    wrap.add(clone);
    wrap.scale.setScalar(scale);
    wrap.position.set(x, 0, z);
    wrap.rotation.y = yawRad;
    scene.add(wrap);
    return wrap;
  };

  // 1. CyberHub Iconic Vertical Yellow Totem Monolith right at the NH-48 entrance
  void loader.loadAsync('./assets/landmarks/cyberhub_pylon.glb')
    .then((gltf) => {
      const grp = groundAt(gltf.scene, -30.0, 15.2, 0, 1.0);
      const tex = makeCyberHubTotemTex();
      if (tex) {
        const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
        for (const sz of [-0.38, 0.38]) {
          const face = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 13.6), mat);
          face.position.set(0, 7.2, sz);
          if (sz < 0) face.rotation.y = Math.PI;
          grp.add(face);
        }
      }
      console.info('[Landmarks] Mounted CyberHub vertical yellow totem pylon');
    })
    .catch((err) => console.warn('[Landmarks] cyberhub_pylon skipped:', err));

  // 2. Twin NH-48 Sloped Gateway Pylons framing the Cyber City expressway corridor
  void loader.loadAsync('./assets/landmarks/gateway_pylon.glb')
    .then((gltf) => {
      const bTex = makeGatewayBannerTex();
      const bMat = bTex ? new THREE.MeshBasicMaterial({ map: bTex, toneMapped: false }) : null;
      const placements: Array<[number, number, number]> = [
        [-84, 15.0, 0],
        [-96, 62.0, Math.PI],
      ];
      for (const [px, pz, pyaw] of placements) {
        const grp = groundAt(gltf.scene, px, pz, pyaw, 1.0);
        if (bMat) {
          // Mount flush banner panel on the sloped GW_BannerFace (+X side of wedge)
          // AND twin side banners on +Z / -Z faces so NH-48 drivers & aerial views read it clearly
          const clone = grp.children[0];
          const bFace = clone?.getObjectByName('GW_BannerFace');
          const panel = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 26.0), bMat);
          panel.rotation.order = 'ZYX';
          panel.rotation.set(0, Math.PI / 2, -0.24);
          if (bFace) {
            // Update grp.matrixWorld BEFORE worldToLocal so the banner stays on the NH-48 pylon instead of mirroring into CyberHub!
            grp.updateMatrixWorld(true);
            const fBox = new THREE.Box3().setFromObject(bFace);
            const fCenter = fBox.getCenter(new THREE.Vector3());
            grp.worldToLocal(fCenter);
            panel.position.set(
              fCenter.x + Math.cos(0.24) * 0.28,
              fCenter.y + Math.sin(0.24) * 0.28,
              fCenter.z,
            );
          } else {
            panel.position.set(5.45, 17.8, 0);
          }
          grp.add(panel);
        }
      }
      console.info('[Landmarks] Mounted twin NH-48 Cyber City gateway pylons');
    })
    .catch((err) => console.warn('[Landmarks] gateway_pylon skipped:', err));

  // 3. DLF Gateway Tower ("Ship Building") + distant corridor landmark reuses (0 extra GLB downloads!)
  void loader.loadAsync('./assets/landmarks/ship_tower.glb')
    .then((gltf) => {
      const shipInstances: Array<{ x: number; z: number; yaw: number; scale: number; title: string; sub: string; accent: string }> = [
        { x: -124, z: -42, yaw: -0.22, scale: 1.0, title: 'DLF', sub: 'GATEWAY TOWER · CYBER CITY', accent: '#2dd4bf' },
        { x: 310, z: 420, yaw: -0.52, scale: 1.12, title: 'DLF EPITOME', sub: 'CYBER CITY · PHASE 3', accent: '#38bdf8' },
        { x: -420, z: -340, yaw: 0.35, scale: 1.06, title: 'AMBIENCE', sub: 'NH-48 · GURUGRAM GATEWAY', accent: '#f472b6' },
      ];
      for (const spec of shipInstances) {
        const grp = groundAt(gltf.scene, spec.x, spec.z, spec.yaw, spec.scale);
        const tex = makeLandmarkSignTex(spec.title, spec.sub, spec.accent);
        if (tex) {
          const sMat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
          const s1 = new THREE.Mesh(new THREE.PlaneGeometry(18, 4.5), sMat);
          s1.position.set(0, 49.0, 12.8);
          grp.add(s1);
          const s2 = new THREE.Mesh(new THREE.PlaneGeometry(18, 4.5), sMat);
          s2.position.set(0, 49.0, -12.8);
          s2.rotation.y = Math.PI;
          grp.add(s2);
        }
      }
      console.info('[Landmarks] Mounted DLF Gateway Ship Tower + 2 Gurugram corridor landmark towers');
    })
    .catch((err) => console.warn('[Landmarks] ship_tower skipped:', err));

  // 4. DLF Downtown Twin-Fin Tower + distant corridor amber LED towers (0 extra GLB downloads!)
  void loader.loadAsync('./assets/landmarks/downtown_tower.glb')
    .then((gltf) => {
      const downtownInstances: Array<{ x: number; z: number; yaw: number; scale: number; title: string; sub: string; accent: string }> = [
        { x: 118, z: -32, yaw: 0.22, scale: 1.0, title: 'DLF DOWNTOWN', sub: 'CYBER CITY · GURUGRAM', accent: '#fbbf24' },
        { x: 460, z: -260, yaw: -0.35, scale: 1.15, title: 'ONE HORIZON', sub: 'GOLF COURSE RD · GURUGRAM', accent: '#f59e0b' },
        { x: -340, z: 380, yaw: 0.65, scale: 1.05, title: 'MG ROAD', sub: 'METRO CORRIDOR · GURUGRAM', accent: '#a78bfa' },
      ];
      for (const spec of downtownInstances) {
        const grp = groundAt(gltf.scene, spec.x, spec.z, spec.yaw, spec.scale);
        const tex = makeLandmarkSignTex(spec.title, spec.sub, spec.accent);
        if (tex) {
          const sMat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
          const s1 = new THREE.Mesh(new THREE.PlaneGeometry(18, 4.5), sMat);
          s1.position.set(0, 36.2, 11.95);
          grp.add(s1);
          const s2 = new THREE.Mesh(new THREE.PlaneGeometry(18, 4.5), sMat);
          s2.position.set(0, 36.2, -11.95);
          s2.rotation.y = Math.PI;
          grp.add(s2);
        }
      }
      console.info('[Landmarks] Mounted DLF Downtown tower + 2 corridor LED towers');
    })
    .catch((err) => console.warn('[Landmarks] downtown_tower skipped:', err));
}
