import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CarGroupEntry, WheelRef } from '../state/types';

/**
 * Merges static body panels of a procedural vehicle by material UUID while leaving
 * spinning wheels, headlights, and taillights untouched so each vehicle takes ~5 draw calls instead of ~20.
 */
function mergeStaticVehicleBody(body: THREE.Group, skip: Set<THREE.Object3D>): void {
  body.updateMatrixWorld(true);
  const inv = body.matrixWorld.clone().invert();
  const buckets = new Map<string, { mat: THREE.Material; castShadow: boolean; geos: THREE.BufferGeometry[]; srcs: THREE.Mesh[] }>();
  const matTmp = new THREE.Matrix4();
  for (const child of [...body.children]) {
    const m = child as THREE.Mesh;
    if (!m.isMesh || skip.has(m) || Array.isArray(m.material) || !m.material) continue;
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    for (const k of Object.keys(g.attributes)) {
      if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    }
    matTmp.multiplyMatrices(inv, m.matrixWorld);
    g.applyMatrix4(matTmp);
    const key = `${m.material.uuid}|${m.castShadow ? 1 : 0}|${g.attributes.uv ? 1 : 0}`;
    let b = buckets.get(key);
    if (!b) {
      b = { mat: m.material, castShadow: m.castShadow, geos: [], srcs: [] };
      buckets.set(key, b);
    }
    b.geos.push(g);
    b.srcs.push(m);
  }
  for (const b of buckets.values()) {
    if (b.srcs.length < 2) {
      b.geos.forEach((g) => g.dispose());
      continue;
    }
    const merged = mergeGeometries(b.geos, false);
    b.geos.forEach((g) => g.dispose());
    if (!merged) continue;
    const bm = new THREE.Mesh(merged, b.mat);
    bm.castShadow = b.castShadow;
    body.add(bm);
    for (const s of b.srcs) {
      body.remove(s);
      s.geometry.dispose();
    }
  }
}

function makeBusDestTex(label: string): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 48;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#090b10';
  ctx.fillRect(0, 0, 256, 48);
  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 20px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 128, 25);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const matTire = new THREE.MeshStandardMaterial({ color: 0x16191f, roughness: 0.9, metalness: 0.05 });
const matRim = new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.28, metalness: 0.85 });
const matGlass = new THREE.MeshStandardMaterial({ color: 0x20354a, roughness: 0.08, metalness: 0.18, envMapIntensity: 1.5 });
const matAutoBlack = new THREE.MeshStandardMaterial({ color: 0x181b20, roughness: 0.78, metalness: 0.1 });
const matAutoGreen = new THREE.MeshStandardMaterial({ color: 0x0b7a3b, roughness: 0.32, metalness: 0.35 });
const matAutoYellow = new THREE.MeshStandardMaterial({ color: 0xf4c41c, roughness: 0.36, metalness: 0.22 });
const matBusTeal = new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.30, metalness: 0.42 });
const matBusCream = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.32, metalness: 0.28 });
const matBusOrange = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.34, metalness: 0.35 });

function makeWheel(radius: number, width: number, x: number, y: number, z: number, parent: THREE.Group): WheelRef {
  // Cylinder rotated +90 deg X so axle is local Y (exact match to Blender Car_N_Wheel convention!)
  const wg = new THREE.CylinderGeometry(radius, radius, width, 14);
  const wm = new THREE.Mesh(wg, matTire);
  wm.rotation.x = Math.PI / 2;
  wm.position.set(x, y, z);
  wm.castShadow = true;

  const hg = new THREE.CylinderGeometry(radius * 0.52, radius * 0.52, width + 0.02, 10);
  const hm = new THREE.Mesh(hg, matRim);
  wm.add(hm);

  parent.add(wm);
  return { mesh: wm, radius };
}

function makeLightMat(hex: number, initEmit: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: hex,
    emissive: new THREE.Color(hex),
    emissiveIntensity: initEmit,
    roughness: 0.25,
    toneMapped: false,
  });
}

export type IndianVehicleKind = 'auto' | 'bus' | 'bike' | 'suv';

/**
 * Builds an authentic MIT-licensed procedural Gurugram / NCR vehicle oriented along +X
 * (when dir = 1) or -X (when dir = -1), with upright spinning wheels, glowing headlights,
 * taillights, and exact bounding metadata compatible with `carGroups`.
 */
export function createIndianVehicle(
  kind: IndianVehicleKind,
  homeX: number,
  laneZ: number,
  dir: number,
  accentHex = 0xe11d48,
): CarGroupEntry {
  const root = new THREE.Group();
  const body = new THREE.Group();
  // Build facing +X locally, rotate 180 deg when westbound (dir = -1)
  if (dir < 0) body.rotation.y = Math.PI;
  root.position.set(homeX, 0, laneZ);
  root.add(body);

  const headMeshes: THREE.Mesh[] = [];
  const tailMeshes: THREE.Mesh[] = [];
  const wheelMeshes: WheelRef[] = [];
  let halfLen = 2.0;
  let halfWid = 0.9;
  let baseSpeed = 12;

  const hlMat = makeLightMat(0xfff4d6, 1.9);
  const tlMat = makeLightMat(0xff2a1e, 1.85);

  if (kind === 'auto') {
    halfLen = 1.42;
    halfWid = 0.68;
    baseSpeed = 8.5 + Math.random() * 2.5;
    // Lower green body tub
    const tub = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.56, 1.24), matAutoGreen);
    tub.position.set(-0.08, 0.52, 0); tub.castShadow = true; body.add(tub);
    // Yellow passenger cabin belt & rounded roof canopy
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.86, 1.18), matAutoGreen);
    nose.position.set(0.95, 0.68, 0); nose.castShadow = true; body.add(nose);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.24, 1.28), matAutoYellow);
    roof.position.set(-0.12, 1.62, 0); roof.castShadow = true; body.add(roof);
    const canopyBack = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.82, 1.22), matAutoYellow);
    canopyBack.position.set(-0.88, 1.16, 0); body.add(canopyBack);
    const ws = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.56, 1.06), matGlass);
    ws.position.set(1.24, 1.32, 0); ws.rotation.z = -0.18; body.add(ws);
    // Side roll-frame posts
    for (const sz of [-0.56, 0.56]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.78, 0.07), matAutoBlack);
      post.position.set(0.95, 1.28, sz); body.add(post);
    }
    // Single iconic center headlight + rear twin taillights
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 0.22), hlMat);
    hl.position.set(1.30, 0.68, 0); body.add(hl); headMeshes.push(hl);
    for (const tz of [-0.46, 0.46]) {
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.14, 0.18), tlMat);
      tl.position.set(-1.36, 0.58, tz); body.add(tl); tailMeshes.push(tl);
    }
    // True 3-wheeler layout: 1 front + 2 rear spinning wheels
    wheelMeshes.push(makeWheel(0.24, 0.14, 1.05, 0.24, 0, body));
    wheelMeshes.push(makeWheel(0.24, 0.15, -0.88, 0.24, -0.58, body));
    wheelMeshes.push(makeWheel(0.24, 0.15, -0.88, 0.24, 0.58, body));
  } else if (kind === 'bus') {
    halfLen = 4.9;
    halfWid = 1.24;
    baseSpeed = 9.0 + Math.random() * 2.0;
    const isOrange = (accentHex & 1) === 1;
    const busMain = isOrange ? matBusOrange : matBusTeal;
    const lower = new THREE.Mesh(new THREE.BoxGeometry(9.6, 1.25, 2.38), busMain);
    lower.position.set(0, 1.02, 0); lower.castShadow = true; body.add(lower);
    const upper = new THREE.Mesh(new THREE.BoxGeometry(9.55, 1.15, 2.36), matBusCream);
    upper.position.set(0, 2.22, 0); upper.castShadow = true; body.add(upper);
    // Dark tinted passenger window band
    const winBand = new THREE.Mesh(new THREE.BoxGeometry(8.9, 0.92, 2.40), matGlass);
    winBand.position.set(-0.08, 2.08, 0); body.add(winBand);
    const frontWs = new THREE.Mesh(new THREE.BoxGeometry(0.10, 1.35, 2.22), matGlass);
    frontWs.position.set(4.80, 1.88, 0); body.add(frontWs);
    // Roof AC pods
    for (const ax of [-2.4, 2.1]) {
      const ac = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.30, 1.45), matBusCream);
      ac.position.set(ax, 2.94, 0); body.add(ac);
    }
    // Glowing amber LED NCR destination header
    const destTex = makeBusDestTex('CYBER HUB · MG RD');
    const destMat = destTex
      ? new THREE.MeshBasicMaterial({ map: destTex, toneMapped: false })
      : new THREE.MeshBasicMaterial({ color: 0xfbbf24, toneMapped: false });
    const dest = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.36), destMat);
    dest.position.set(4.82, 2.52, 0); dest.rotation.y = Math.PI / 2; body.add(dest);

    for (const tz of [-0.88, 0.88]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.22, 0.34), hlMat);
      hl.position.set(4.81, 0.72, tz); body.add(hl); headMeshes.push(hl);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.28, 0.30), tlMat);
      tl.position.set(-4.81, 0.84, tz); body.add(tl); tailMeshes.push(tl);
    }
    for (const wx of [-3.1, 2.95]) {
      wheelMeshes.push(makeWheel(0.46, 0.26, wx, 0.46, -1.12, body));
      wheelMeshes.push(makeWheel(0.46, 0.26, wx, 0.46, 1.12, body));
    }
  } else if (kind === 'bike') {
    halfLen = 1.05;
    halfWid = 0.38;
    baseSpeed = 14.5 + Math.random() * 4.5;
    const paintMat = new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.28, metalness: 0.65 });
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.34, 0.30), paintMat);
    frame.position.set(0, 0.66, 0); frame.castShadow = true; body.add(frame);
    const fairing = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.48, 0.34), paintMat);
    fairing.position.set(0.55, 0.88, 0); body.add(fairing);
    // Rider silhouette + helmet
    const riderMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.78 });
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.56, 0.38), riderMat);
    torso.position.set(-0.08, 1.16, 0); torso.rotation.z = -0.22; body.add(torso);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), paintMat);
    helmet.position.set(0.04, 1.56, 0); body.add(helmet);

    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.18), hlMat);
    hl.position.set(0.79, 0.90, 0); body.add(hl); headMeshes.push(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.10, 0.16), tlMat);
    tl.position.set(-0.66, 0.74, 0); body.add(tl); tailMeshes.push(tl);
    wheelMeshes.push(makeWheel(0.30, 0.12, 0.68, 0.30, 0, body));
    wheelMeshes.push(makeWheel(0.30, 0.12, -0.68, 0.30, 0, body));
  } else {
    // Compact SUV / Crossover
    halfLen = 2.22;
    halfWid = 0.96;
    baseSpeed = 12.5 + Math.random() * 4.5;
    const paintMat = new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.24, metalness: 0.62, envMapIntensity: 1.4 });
    const lower = new THREE.Mesh(new THREE.BoxGeometry(4.36, 0.72, 1.88), paintMat);
    lower.position.set(0, 0.72, 0); lower.castShadow = true; body.add(lower);
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.64, 1.66), matGlass);
    cabin.position.set(-0.22, 1.38, 0); cabin.castShadow = true; body.add(cabin);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(2.58, 0.12, 1.62), paintMat);
    roof.position.set(-0.24, 1.72, 0); body.add(roof);
    for (const rz of [-0.66, 0.66]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.06, 0.06), matRim);
      rail.position.set(-0.28, 1.81, rz); body.add(rail);
    }
    for (const lz of [-0.66, 0.66]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 0.34), hlMat);
      hl.position.set(2.19, 0.78, lz); body.add(hl); headMeshes.push(hl);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.18, 0.36), tlMat);
      tl.position.set(-2.19, 0.84, lz); body.add(tl); tailMeshes.push(tl);
    }
    for (const wx of [-1.34, 1.36]) {
      wheelMeshes.push(makeWheel(0.36, 0.22, wx, 0.36, -0.88, body));
      wheelMeshes.push(makeWheel(0.36, 0.22, wx, 0.36, 0.88, body));
    }
  }

  // Collapse static chassis/trim/glass panels per material while keeping spinning wheels & lights separate
  const skipBody = new Set<THREE.Object3D>([
    ...headMeshes,
    ...tailMeshes,
    ...wheelMeshes.map((w) => w.mesh),
  ]);
  mergeStaticVehicleBody(body, skipBody);

  return {
    group: root,
    dir,
    baseSpeed,
    speed: baseSpeed,
    laneZ,
    homeX: 0, // root.position.x already starts at homeX
    halfLen,
    halfWid,
    headMeshes,
    tailMeshes,
    wheelMeshes,
    blockedTimer: 0,
    hornCooldown: 0,
    blockedByPlayer: false,
    hornProfile: kind === 'suv' ? 'car' : kind,
    vehicleKind: kind,
    paintHex: kind === 'auto' ? 0x0b7a3b : (kind === 'bus' ? ((accentHex & 1) === 1 ? 0xea580c : 0x0f766e) : accentHex),
  };
}
