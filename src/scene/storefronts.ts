import * as THREE from 'three';
import { clickableMeshes } from '../state/appState';
import { scene } from './renderer';

// Real illuminated Rapid Metro Station concourse signage + glass facade panels (north & south faces!)
export function addStationSignBoard(x: number, y: number, z: number, rotY: number, width = 28, height = 2.8) {
  const sc = document.createElement('canvas');
  sc.width = 1024; sc.height = 192;
  const sctx = sc.getContext('2d')!;
  sctx.fillStyle = '#0a2540';
  sctx.fillRect(0, 0, 1024, 192);
  // Horizontal glass window band strip beneath header
  sctx.fillStyle = '#0284c7';
  sctx.fillRect(0, 0, 1024, 16);
  sctx.fillStyle = '#38bdf8';
  sctx.fillRect(0, 176, 1024, 16);
  // Metro emblem + title
  sctx.fillStyle = '#38bdf8';
  sctx.beginPath(); sctx.arc(84, 96, 40, 0, Math.PI * 2); sctx.fill();
  sctx.fillStyle = '#05192e';
  sctx.font = 'bold 46px system-ui, sans-serif';
  sctx.textAlign = 'center'; sctx.textBaseline = 'middle';
  sctx.fillText('M', 84, 99);
  sctx.fillStyle = '#f8fafc';
  sctx.font = 'bold 54px system-ui, sans-serif';
  sctx.textAlign = 'left';
  sctx.fillText('RAPID METRO · CYBER CITY', 148, 86);
  sctx.fillStyle = '#7dd3fc';
  sctx.font = '600 24px system-ui, sans-serif';
  sctx.fillText('DLF CYBER HUB SKYWALK  •  PLATFORM 1 & 2', 150, 136);
  const stex = new THREE.CanvasTexture(sc);
  stex.colorSpace = THREE.SRGBColorSpace;
// North face spans X=[24.0..42.3] west of skywalk deck (X=[42.45..47.55]); south face has no skywalk
const smesh = new THREE.Mesh(
  new THREE.PlaneGeometry(width, height),
  new THREE.MeshBasicMaterial({ map: stex, toneMapped: false })
);
smesh.position.set(x, y, z);
smesh.rotation.y = rotY;
smesh.name = 'Station_ConcourseSign';
scene.add(smesh);
}
// Concourse centered at X=45, Z=+52, size=42x3.6x13.5 (north face Z=45.25, south face Z=58.75)
addStationSignBoard(33.2, 7.1, 45.12, Math.PI, 17.0, 2.8);
addStationSignBoard(45.0, 7.1, 58.88, 0, 28.0, 2.8);


// Real glass entrance doors + warm lit window-display storefront bays (exterior-only parallax look — no solid flat boxes!)
export function makeStorefrontDisplayTexture(accentHex: string, isRetail = false) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const ctx = c.getContext('2d')!;
  // Warm deep backlit interior room gradient
  const bg = ctx.createLinearGradient(0, 0, 0, 256);
  bg.addColorStop(0.0, '#1a110a');
  bg.addColorStop(0.45, '#3b2412');
  bg.addColorStop(0.85, '#1f150e');
  bg.addColorStop(1.0, '#0f0c09');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 256);
  // Ceiling warm pendant lights
  [96, 200, 312, 416].forEach((lx) => {
    ctx.fillStyle = '#fde68a';
    ctx.beginPath(); ctx.arc(lx, 42, 10, 0, Math.PI * 2); ctx.fill();
    const glow = ctx.createRadialGradient(lx, 48, 4, lx, 78, 72);
    glow.addColorStop(0, 'rgba(255,210,120,0.62)');
    glow.addColorStop(1, 'rgba(255,180,80,0.0)');
    ctx.fillStyle = glow;
    ctx.fillRect(lx - 72, 20, 144, 150);
  });
  // Back shelves / bar bottles or retail rack displays
  ctx.fillStyle = 'rgba(255, 224, 160, 0.25)';
  if (isRetail) {
    [60, 150, 350, 440].forEach((rx) => {
      ctx.fillRect(rx - 28, 120, 56, 8);
      ctx.fillStyle = accentHex;
      ctx.globalAlpha = 0.65;
      ctx.fillRect(rx - 22, 128, 12, 52);
      ctx.fillRect(rx - 4, 128, 12, 58);
      ctx.fillRect(rx + 12, 128, 12, 48);
      ctx.globalAlpha = 1.0;
      ctx.fillStyle = 'rgba(255, 224, 160, 0.25)';
    });
  } else {
    // Café/bar back shelves + glowing bottles + service counter!
    [100, 140].forEach((sy) => ctx.fillRect(42, sy, 428, 5));
    for (let bx = 56; bx < 460; bx += 22) {
      ctx.fillStyle = bx % 44 === 0 ? accentHex : '#fbbf24';
      ctx.globalAlpha = 0.72;
      ctx.fillRect(bx, 78, 9, 22);
      ctx.fillRect(bx + 4, 118, 8, 22);
    }
    ctx.globalAlpha = 1.0;
    // Reception / pickup counter silhouette
    ctx.fillStyle = '#4a2e19';
    ctx.fillRect(36, 178, 440, 78);
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(36, 176, 440, 4);
  }
  // Subtle diagonal glass reflections & dark steel mullions
  ctx.fillStyle = 'rgba(186,230,253,0.12)';
  ctx.beginPath(); ctx.moveTo(60, 0); ctx.lineTo(135, 0); ctx.lineTo(75, 256); ctx.lineTo(0, 256); ctx.fill();
  ctx.beginPath(); ctx.moveTo(320, 0); ctx.lineTo(380, 0); ctx.lineTo(320, 256); ctx.lineTo(260, 256); ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 8;
  ctx.strokeRect(2, 2, 508, 252);
  // Center double glass entrance door frame + shiny chrome pull handles!
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 6;
  ctx.strokeRect(204, 48, 104, 206);
  ctx.beginPath(); ctx.moveTo(256, 48); ctx.lineTo(256, 254); ctx.stroke();
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(244, 148, 4, 34);
  ctx.fillRect(264, 148, 4, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const matDoorFrame = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.8, roughness: 0.3 });

// Crisp Authentic DLF CyberHub Backlit Exterior Storefront Signs WITH OPEN badges + illuminated window-display door below!
export function addBrandSign(text: string, x: number, y: number, z: number, rotY: number, bgHex: string, accentHex: string, w = 6.2, h = 1.15, status = 'OPEN', isRetail = false) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 112;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 512, 112);
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 504, 104);
  ctx.fillStyle = '#f8fafc';
  ctx.font = text.length > 13 ? 'bold 34px system-ui, sans-serif' : 'bold 42px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 46);
  const isOpen = status !== 'CLOSED';
  ctx.fillStyle = isOpen ? '#10b981' : '#ef4444';
  ctx.fillRect(184, 76, 144, 24);
  ctx.fillStyle = isOpen ? '#052e16' : '#ffffff';
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.fillText(isOpen ? `● ${status}` : '● CLOSED', 256, 89);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  sign.position.set(x, y, z);
  sign.rotation.y = rotY;
  sign.name = 'CH_BrandSign_' + text;
  clickableMeshes.push(sign);
  scene.add(sign);

  // Warm lit see-through glass entrance door + interior counter/shelves display right beneath the sign!
  const dispTex = makeStorefrontDisplayTexture(accentHex, isRetail);
  const dispMat = new THREE.MeshBasicMaterial({ map: dispTex });
  const dispW = Math.min(w, 5.8), dispH = 3.25;
  const disp = new THREE.Mesh(new THREE.PlaneGeometry(dispW, dispH), dispMat);
  // Offset slightly inward to sit flush right on the ground-floor facade below the sign
  const nx = Math.sin(rotY), nz = Math.cos(rotY);
  disp.position.set(x - nx * 0.96, 1.88, z - nz * 0.96);
  disp.rotation.y = rotY;
  disp.name = 'CH_Storefront_' + text;
  clickableMeshes.push(disp);
  scene.add(disp);
  // Sleek awning bar / rain canopy light strip right above entrance door
  const lightStrip = new THREE.Mesh(new THREE.BoxGeometry(dispW + 0.2, 0.08, 0.14), new THREE.MeshBasicMaterial({ color: 0xffd27a }));
  lightStrip.position.set(x - nx * 0.72, 3.55, z - nz * 0.72);
  lightStrip.rotation.y = rotY;
  scene.add(lightStrip);
}

// West wing storefronts (facing East into amphitheater)
addBrandSign('SOCIAL', -7.25, 4.75, 4.5, Math.PI / 2, '#0f172a', '#f59e0b', 5.8, 1.25, 'OPEN', false);
addBrandSign('DRUNKEN BOTANIST', -7.25, 4.75, -2.5, Math.PI / 2, '#052e16', '#4ade80', 6.2, 1.25, 'OPEN', false);
addBrandSign('BURMA BURMA', -7.25, 4.75, -9.5, Math.PI / 2, '#3b0764', '#f472b6', 5.8, 1.25, 'OPEN', false);
addBrandSign('PAUL BAKERY', -7.25, 4.75, -16.0, Math.PI / 2, '#1c1917', '#fcd34d', 5.6, 1.25, 'OPEN · 24×7', false);

// East wing storefronts (facing West into amphitheater)
addBrandSign('DIABLO', 29.25, 4.75, 4.5, -Math.PI / 2, '#2d0a1a', '#fb7185', 5.6, 1.25, 'OPEN', false);
addBrandSign("P.F. CHANG'S", 29.25, 4.75, -2.5, -Math.PI / 2, '#111827', '#ef4444', 5.8, 1.25, 'OPEN', false);
addBrandSign('BIRA 91 TAPROOM', 29.25, 4.75, -9.5, -Math.PI / 2, '#082f49', '#38bdf8', 6.2, 1.25, 'LIVE MUSIC', false);
addBrandSign('WAGAMAMA', 29.25, 4.75, -16.0, -Math.PI / 2, '#171717', '#f97316', 5.6, 1.25, 'OPEN', false);

// North Mall flagship exterior signs (facing South toward CyberHub Gate)
addBrandSign('UNIQLO', -4.5, 5.1, -15.5, 0, '#991b1b', '#ffffff', 5.2, 1.25, 'OPEN', true);
addBrandSign('DECATHLON', 2.8, 5.1, -15.5, 0, '#0369a1', '#38bdf8', 5.6, 1.25, 'OPEN', true);
addBrandSign('BIG CHILL', 19.2, 5.1, -15.5, 0, '#1e1b4b', '#facc15', 5.2, 1.25, 'OPEN', false);
addBrandSign('SMAAASH', 26.5, 5.1, -15.5, 0, '#020617', '#a855f7', 5.4, 1.25, 'OPEN', true);
