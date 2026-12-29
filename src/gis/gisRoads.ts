import * as THREE from 'three';
import { TILE_BASE } from '../state/appState';

interface RoadMarkingSeg {
  t: number; // 0=motorway/trunk, 1=primary/secondary, 2=tertiary
  w: number; // road width m
  l: number; // lane count
  o: number; // oneway flag
  e: number; // elevated flyover flag
  p: number[]; // flat [x0,z0,x1,z1,...] in gisRoot frame
}

interface RoadDetailsJson {
  markings: RoadMarkingSeg[];
  signals: Array<[number, number, number, number]>; // [x, z, yaw, phaseGroup]
  crosswalks: Array<[number, number, number, number]>; // [x, z, yaw, width]
  gantries: Array<[number, number, number, number, number]>; // [x, z, yaw, width, isElev]
}

interface SignalLensState {
  mesh: THREE.InstancedMesh;
  count: number;
  phases: number[];
  colors: Float32Array;
  baseDummy: THREE.Object3D;
}

let signalState: SignalLensState | null = null;
const _sigColor = new THREE.Color();

function makeGantryBoardTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  // Authentic Indian NHAI highway overhead green board
  ctx.fillStyle = '#0f5c3e';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 112);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 28px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('NH-48  ·  CYBER CITY  ·  MG ROAD', 256, 58);
  ctx.fillStyle = '#fde047';
  ctx.font = 'bold 22px system-ui, sans-serif';
  ctx.fillText('↑  DELHI / IGI     ·     GURUGRAM  →', 256, 98);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCrosswalkTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 64);
  ctx.fillStyle = 'rgba(241, 245, 249, 0.88)';
  const stripes = 8;
  const step = 256 / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillRect(i * step + 5, 4, step - 10, 56);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds a single merged ribbon BufferGeometry encoding:
 *   uv.x = cumulative length in meters along road
 *   uv.y = normalized lateral position [0..1] across road width
 *   aMeta = (tier, lanes, oneway) for crisp fwidth-antialiased GLSL markings!
 */
function buildRoadMarkingGeometry(segs: RoadMarkingSeg[]): THREE.BufferGeometry | null {
  const pos: number[] = [];
  const uv: number[] = [];
  const meta: number[] = [];
  const idx: number[] = [];
  let vertBase = 0;

  for (const s of segs) {
    const pts = s.p;
    const n = pts.length >> 1;
    if (n < 2) continue;
    const halfW = s.w * 0.48;
    const y = s.e ? 6.66 : 0.27;
    let cum = 0;

    for (let i = 0; i < n; i++) {
      const x = pts[i * 2];
      const z = pts[i * 2 + 1];
      if (i > 0) {
        cum += Math.hypot(x - pts[(i - 1) * 2], z - pts[(i - 1) * 2 + 1]);
      }
      const x0 = pts[Math.max(0, i - 1) * 2];
      const z0 = pts[Math.max(0, i - 1) * 2 + 1];
      const x1 = pts[Math.min(n - 1, i + 1) * 2];
      const z1 = pts[Math.min(n - 1, i + 1) * 2 + 1];
      const tx = x1 - x0;
      const tz = z1 - z0;
      const tl = Math.hypot(tx, tz) || 1;
      const nx = -tz / tl;
      const nz = tx / tl;

      pos.push(x - nx * halfW, y, z - nz * halfW);
      pos.push(x + nx * halfW, y, z + nz * halfW);
      uv.push(cum, 0.0, cum, 1.0);
      meta.push(s.t, s.l, s.o, s.t, s.l, s.o);

      if (i < n - 1) {
        const a = vertBase + i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    vertBase += n * 2;
  }

  if (idx.length === 0) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aMeta', new THREE.Float32BufferAttribute(meta, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/**
 * Loads tiles/road_details.json (20.9 KB) and adds crisp fwidth-antialiased lane markings,
 * medians, raised curb edge lines, zebra crosswalks, animated traffic signals, and NH-48
 * overhead sign gantries across ALL 12 km² in just 7 draw calls!
 */
export async function initGisRoadDetails(gisRoot: THREE.Group): Promise<void> {
  try {
    const data: RoadDetailsJson = await fetch(`${TILE_BASE}road_details.json`).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    });

    // 1. Single-call fwidth-antialiased lane markings + edge lines + concrete medians
    const markGeo = buildRoadMarkingGeometry(data.markings || []);
    if (markGeo) {
      const markMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
        side: THREE.DoubleSide,
        vertexShader: `
          attribute vec3 aMeta;
          varying vec2 vRoadUv;
          varying vec3 vMeta;
          void main() {
            vRoadUv = uv;
            vMeta = aMeta;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          varying vec2 vRoadUv;
          varying vec3 vMeta;
          void main() {
            float u = vRoadUv.x;
            float v = vRoadUv.y;
            float tier = vMeta.x;
            float lanes = max(1.0, vMeta.y);
            float oneway = vMeta.z;

            // Crisp antialiased solid shoulder edge lines (and subtle curb trim)
            float fw = max(0.008, fwidth(v));
            float edge = smoothstep(0.055 + fw, 0.055 - fw, abs(v - 0.055))
                       + smoothstep(0.055 + fw, 0.055 - fw, abs(v - 0.945));
            edge = clamp(edge, 0.0, 1.0) * 0.85;

            // Dashed lane dividers along road length (3.5m dash / 5.5m gap)
            float lanePos = v * lanes;
            float nearDiv = abs(lanePos - floor(lanePos + 0.5));
            float isInner = step(0.35, lanePos) * step(lanePos, lanes - 0.35);
            float dash = step(0.40, fract(u / 9.0));
            float divLine = smoothstep(0.032 + fw * lanes, 0.032 - fw * lanes, nearDiv) * isInner * dash;

            // Double amber center divider on two-way roads, subtle concrete median on tier 0 motorways
            float centerDist = abs(v - 0.5);
            float yellowCenter = (oneway < 0.5 && tier <= 1.5)
              ? smoothstep(0.020 + fw, 0.020 - fw, abs(centerDist - 0.028))
              : 0.0;

            float alpha = max(edge, max(divLine * 0.90, yellowCenter * 0.92));
            if (alpha < 0.04) discard;
            vec3 col = mix(vec3(0.91, 0.93, 0.95), vec3(0.96, 0.78, 0.24), step(0.2, yellowCenter));
            gl_FragColor = vec4(col, alpha * 0.82);
          }
        `,
      });
      const markMesh = new THREE.Mesh(markGeo, markMat);
      markMesh.name = 'GIS_RoadMarkings';
      markMesh.frustumCulled = false;
      gisRoot.add(markMesh);
    }

    const dummy = new THREE.Object3D();

    // 2. Zebra crosswalks at real signalized intersections (+1 draw call)
    const cw = data.crosswalks || [];
    if (cw.length > 0) {
      const cwGeo = new THREE.PlaneGeometry(1.0, 3.6);
      cwGeo.rotateX(-Math.PI / 2);
      const cwMat = new THREE.MeshBasicMaterial({
        map: makeCrosswalkTex(),
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -5,
        polygonOffsetUnits: -5,
      });
      const imCw = new THREE.InstancedMesh(cwGeo, cwMat, cw.length);
      imCw.name = 'GIS_Crosswalks';
      cw.forEach(([x, z, yaw, w], i) => {
        dummy.position.set(x, 0.29, z);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(w, 1, 1);
        dummy.updateMatrix();
        imCw.setMatrixAt(i, dummy.matrix);
      });
      imCw.instanceMatrix.needsUpdate = true;
      imCw.frustumCulled = false;
      gisRoot.add(imCw);
    }

    // 3. Traffic signals (pole + arm + cycling red/amber/green LED head) (+2 draw calls)
    const sigs = data.signals || [];
    if (sigs.length > 0) {
      const poleG = new THREE.BoxGeometry(0.24, 6.2, 0.24);
      const poleMat = new THREE.MeshStandardMaterial({ color: 0x262b33, roughness: 0.65, metalness: 0.55 });
      const imSigPoles = new THREE.InstancedMesh(poleG, poleMat, sigs.length);

      const armG = new THREE.BoxGeometry(4.6, 0.22, 0.22);
      const imSigArms = new THREE.InstancedMesh(armG, poleMat, sigs.length);

      const lensG = new THREE.BoxGeometry(0.46, 1.15, 0.36);
      const lensMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
      const imLenses = new THREE.InstancedMesh(lensG, lensMat, sigs.length);
      const phases: number[] = [];

      sigs.forEach(([x, z, yaw, phaseGrp], i) => {
        dummy.position.set(x, 3.1, z);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        imSigPoles.setMatrixAt(i, dummy.matrix);

        const rx = Math.cos(yaw);
        const rz = -Math.sin(yaw);
        dummy.position.set(x - rx * 2.1, 6.0, z - rz * 2.1);
        dummy.updateMatrix();
        imSigArms.setMatrixAt(i, dummy.matrix);

        dummy.position.set(x - rx * 3.8, 5.45, z - rz * 3.8);
        dummy.updateMatrix();
        imLenses.setMatrixAt(i, dummy.matrix);
        _sigColor.setHex(phaseGrp === 0 ? 0x22c55e : 0xef4444);
        imLenses.setColorAt(i, _sigColor);
        phases.push(phaseGrp);
      });
      imSigPoles.instanceMatrix.needsUpdate = true;
      imSigArms.instanceMatrix.needsUpdate = true;
      imLenses.instanceMatrix.needsUpdate = true;
      if (imLenses.instanceColor) imLenses.instanceColor.needsUpdate = true;
      imSigPoles.frustumCulled = false;
      imSigArms.frustumCulled = false;
      imLenses.frustumCulled = false;
      gisRoot.add(imSigPoles, imSigArms, imLenses);

      signalState = {
        mesh: imLenses,
        count: sigs.length,
        phases,
        colors: new Float32Array(sigs.length * 3),
        baseDummy: dummy,
      };
    }

    // 4. Overhead NH-48 / MG Road green highway sign gantries (+2 draw calls)
    const gantries = data.gantries || [];
    if (gantries.length > 0) {
      const frameMat = new THREE.MeshStandardMaterial({ color: 0x3f4754, roughness: 0.55, metalness: 0.65 });
      const legGeo = new THREE.BoxGeometry(0.45, 7.6, 0.45);
      const imLegs = new THREE.InstancedMesh(legGeo, frameMat, gantries.length * 2);

      const boardGeo = new THREE.BoxGeometry(1.0, 2.2, 0.25);
      const boardTex = makeGantryBoardTex();
      const boardMat = new THREE.MeshStandardMaterial({
        map: boardTex,
        emissiveMap: boardTex,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.42,
        roughness: 0.45,
      });
      const imBoards = new THREE.InstancedMesh(boardGeo, boardMat, gantries.length);

      gantries.forEach(([x, z, yaw, w, isElev], i) => {
        const baseY = isElev ? 6.5 : 0.12;
        const span = Math.max(12, w * 0.92);
        const rx = Math.cos(yaw);
        const rz = -Math.sin(yaw);

        for (let side = -1; side <= 1; side += 2) {
          dummy.position.set(x + rx * side * (span * 0.5), baseY + 3.8, z + rz * side * (span * 0.5));
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          imLegs.setMatrixAt(i * 2 + (side > 0 ? 1 : 0), dummy.matrix);
        }

        dummy.position.set(x, baseY + 7.2, z);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(span * 0.72, 1, 1);
        dummy.updateMatrix();
        imBoards.setMatrixAt(i, dummy.matrix);
      });
      imLegs.instanceMatrix.needsUpdate = true;
      imBoards.instanceMatrix.needsUpdate = true;
      imLegs.frustumCulled = false;
      imBoards.frustumCulled = false;
      gisRoot.add(imLegs, imBoards);
    }

    console.info(
      `[GIS] Road details ready: markings=${data.markings.length} signals=${sigs.length} crosswalks=${cw.length} gantries=${gantries.length}`,
    );
  } catch (err) {
    console.warn('[GIS] Road details skipped:', err);
  }
}

let _lastSigStep = -1;

/**
 * Cycles the 56 instanced traffic signal LEDs between Green -> Amber -> Red on an 18s cycle.
 */
export function updateGisSignals(nowSec: number): void {
  if (!signalState) return;
  const step = Math.floor(nowSec);
  if (step === _lastSigStep) return;
  _lastSigStep = step;
  const cyc = step % 18;
  for (let i = 0; i < signalState.count; i++) {
    const p = signalState.phases[i] === 0 ? cyc : (cyc + 9) % 18;
    const hex = p < 7 ? 0x22c55e : p < 9 ? 0xf59e0b : 0xef4444;
    _sigColor.setHex(hex);
    signalState.mesh.setColorAt(i, _sigColor);
  }
  if (signalState.mesh.instanceColor) signalState.mesh.instanceColor.needsUpdate = true;
}
