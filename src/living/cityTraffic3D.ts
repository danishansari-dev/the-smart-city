import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export type CityTrafficArchetype = 'sedan' | 'auto' | 'bus';

export interface CityTraffic3DFleet {
  sedanMesh: THREE.InstancedMesh;
  autoMesh: THREE.InstancedMesh;
  busMesh: THREE.InstancedMesh;
  archetypes: CityTrafficArchetype[];
  counts: { sedan: number; auto: number; bus: number };
  updateMatrixAt: (globalIdx: number, archetypeIdx: number, x: number, y: number, z: number, yawRad: number) => void;
  commit: () => void;
  dispose: () => void;
}

/**
 * Helper to create a vertex-colored box sub-part (non-indexed for clean mergeGeometries).
 */
function coloredBox(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  hexColor: number,
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  g.translate(x, y, z);
  const c = new THREE.Color(hexColor);
  const count = g.attributes.position.count;
  const cols = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    cols[i * 3] = c.r;
    cols[i * 3 + 1] = c.g;
    cols[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g;
}

/**
 * Builds 3 compact, low-poly vertex-colored Gurugram vehicle prototypes (front = +Z):
 *   - Sedan/SUV (~4.3 m): body uses pure white so instanceColor tints each car uniquely!
 *   - CNG Auto-Rickshaw (~2.7 m): classic green lower + yellow roof/canopy
 *   - AC City Bus (~10.2 m): crisp ivory body + teal lower skirt + tinted panoramic windows
 */
export function buildCityVehicleGeometry(kind: CityTrafficArchetype): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  if (kind === 'sedan') {
    parts.push(coloredBox(1.82, 0.56, 4.30, 0, 0.60, 0, 0xffffff));      // Body (tinted per instance)
    parts.push(coloredBox(1.58, 0.50, 2.15, 0, 1.12, -0.18, 0x263240));  // Tinted cabin glass
    parts.push(coloredBox(1.50, 0.08, 1.85, 0, 1.38, -0.18, 0xffffff));  // Roof
    // 4 dark wheels
    for (const wx of [-0.88, 0.88]) {
      for (const wz of [-1.32, 1.32]) {
        parts.push(coloredBox(0.24, 0.58, 0.58, wx, 0.29, wz, 0x16191f));
      }
    }
  } else if (kind === 'auto') {
    parts.push(coloredBox(1.26, 0.58, 2.48, 0, 0.54, 0, 0x148244));      // Classic green body
    parts.push(coloredBox(1.22, 0.72, 2.18, 0, 1.18, -0.12, 0x1b2430));  // Open dark cab
    parts.push(coloredBox(1.30, 0.26, 2.28, 0, 1.62, -0.10, 0xf2c21a));  // Yellow canopy roof
    parts.push(coloredBox(0.20, 0.44, 0.44, 0, 0.22, 1.04, 0x16191f));   // Front wheel
    parts.push(coloredBox(0.20, 0.44, 0.44, -0.60, 0.22, -0.86, 0x16191f));
    parts.push(coloredBox(0.20, 0.44, 0.44,  0.60, 0.22, -0.86, 0x16191f));
  } else {
    parts.push(coloredBox(2.46, 1.15, 10.2, 0, 0.92, 0, 0x0f766e));      // Teal lower band
    parts.push(coloredBox(2.42, 1.05, 10.0, 0, 2.02, 0, 0x1d2b3b));      // Window strip
    parts.push(coloredBox(2.44, 0.42, 10.1, 0, 2.75, 0, 0xeef2f6));      // Ivory roof
    parts.push(coloredBox(2.38, 0.30, 0.20, 0, 2.45, 5.05, 0xf59e0b));   // Route LED bar
    for (const wx of [-1.22, 1.22]) {
      for (const wz of [-3.3, 3.2]) {
        parts.push(coloredBox(0.32, 0.86, 0.86, wx, 0.43, wz, 0x16191f));
      }
    }
  }
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) throw new Error(`Failed to merge city vehicle geometry for ${kind}`);
  merged.computeBoundingSphere();
  return merged;
}

const SEDAN_PALETTE = [
  0xfb4f78, // Miami Coral
  0x06d6d6, // Electric Aqua
  0xfacc15, // Canary Yellow
  0xff6b2b, // Sunset Orange
  0x2ee6a6, // Vice Mint
  0x2563eb, // Cobalt Blue
  0xe11d48, // Candy Crimson
  0x7c3aed, // Midnight Violet
  0xec4899, // Flamingo Pink
  0xf8fafc, // Pearl White
  0x10b981, // Emerald Coast
  0xeab308, // Champagne Gold
];

/**
 * Returns the exact palette hex color applied to an instanced city sedan slot so entering
 * it with [F] spawns a drivable sedan with the exact same paint color.
 * @param archetypeIdx - Local sedan instance index
 * @returns 24-bit RGB paint hex integer
 */
export function getSedanPaintHex(archetypeIdx: number): number {
  const safe = Math.abs(Math.floor(archetypeIdx)) % SEDAN_PALETTE.length;
  return SEDAN_PALETTE[safe];
}

/**
 * Builds a single drivable city sedan mesh matching the instanced 320-car city traffic
 * proportions and paint color, with separate headlight/taillight meshes for brake bloom.
 * @param paintHex - Body and roof paint color matching the approached city sedan
 * @returns Group oriented along +X (to match vehicleKit / driveMode -90 deg Y rotation) plus light refs
 */
export function buildCitySedanEntry(paintHex: number): {
  group: THREE.Group;
  headMeshes: THREE.Mesh[];
  tailMeshes: THREE.Mesh[];
} {
  const group = new THREE.Group();
  const body = new THREE.Group();
  // Rotate +90 deg so the +Z cityTraffic3D sedan faces +X to match createIndianVehicle convention
  body.rotation.y = Math.PI / 2;
  group.add(body);

  const paintMat = new THREE.MeshStandardMaterial({
    color: paintHex,
    roughness: 0.30,
    metalness: 0.48,
    envMapIntensity: 1.15,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x263240,
    roughness: 0.08,
    metalness: 0.18,
    envMapIntensity: 1.45,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x16191f, roughness: 0.9, metalness: 0.05 });
  const hlMat = new THREE.MeshStandardMaterial({
    color: 0xfff4d6,
    emissive: new THREE.Color(0xfff4d6),
    emissiveIntensity: 1.9,
    roughness: 0.25,
    toneMapped: false,
  });
  const tlMat = new THREE.MeshStandardMaterial({
    color: 0xff2a1e,
    emissive: new THREE.Color(0xff2a1e),
    emissiveIntensity: 1.85,
    roughness: 0.25,
    toneMapped: false,
  });

  const lower = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.56, 4.30), paintMat);
  lower.position.set(0, 0.60, 0);
  lower.castShadow = true;
  body.add(lower);

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.50, 2.15), glassMat);
  cabin.position.set(0, 1.12, -0.18);
  cabin.castShadow = true;
  body.add(cabin);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.50, 0.08, 1.85), paintMat);
  roof.position.set(0, 1.38, -0.18);
  body.add(roof);

  for (const wx of [-0.88, 0.88]) {
    for (const wz of [-1.32, 1.32]) {
      const wheel = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.58, 0.58), tireMat);
      wheel.position.set(wx, 0.29, wz);
      wheel.castShadow = true;
      body.add(wheel);
    }
  }

  const headMeshes: THREE.Mesh[] = [];
  const tailMeshes: THREE.Mesh[] = [];
  for (const lx of [-0.62, 0.62]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.08), hlMat);
    hl.position.set(lx, 0.64, 2.16);
    body.add(hl);
    headMeshes.push(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.14, 0.08), tlMat);
    tl.position.set(lx, 0.66, -2.16);
    body.add(tl);
    tailMeshes.push(tl);
  }

  return { group, headMeshes, tailMeshes };
}

/**
 * Creates a 3-draw-call InstancedMesh 3D traffic fleet across ALL 62 city road segments
 * in tiles/traffic_paths.json (replacing dot-only distant lights with real 3D vehicles!).
 */
export function createCityTraffic3DFleet(
  parent: THREE.Object3D,
  totalVehicles: number,
  isArterialFn: (idx: number) => boolean,
): CityTraffic3DFleet {
  const archetypes: CityTrafficArchetype[] = [];
  const localIndices: number[] = [];
  let sedanCount = 0;
  let autoCount = 0;
  let busCount = 0;

  for (let i = 0; i < totalVehicles; i++) {
    const isArt = isArterialFn(i);
    let kind: CityTrafficArchetype;
    if (isArt && i % 4 === 0) {
      kind = 'auto';
      localIndices.push(autoCount++);
    } else if (i % 13 === 0) {
      kind = 'bus';
      localIndices.push(busCount++);
    } else {
      kind = 'sedan';
      localIndices.push(sedanCount++);
    }
    archetypes.push(kind);
  }

  const sedanGeo = buildCityVehicleGeometry('sedan');
  const autoGeo = buildCityVehicleGeometry('auto');
  const busGeo = buildCityVehicleGeometry('bus');

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.22,
    metalness: 0.58,
    envMapIntensity: 1.35,
  });

  const sedanMesh = new THREE.InstancedMesh(sedanGeo, mat, Math.max(1, sedanCount));
  const autoMesh = new THREE.InstancedMesh(autoGeo, mat, Math.max(1, autoCount));
  const busMesh = new THREE.InstancedMesh(busGeo, mat, Math.max(1, busCount));

  sedanMesh.count = sedanCount;
  autoMesh.count = autoCount;
  busMesh.count = busCount;
  sedanMesh.frustumCulled = false;
  autoMesh.frustumCulled = false;
  busMesh.frustumCulled = false;

  const col = new THREE.Color();
  for (let si = 0; si < sedanCount; si++) {
    col.setHex(SEDAN_PALETTE[si % SEDAN_PALETTE.length]);
    sedanMesh.setColorAt(si, col);
  }
  if (sedanMesh.instanceColor) sedanMesh.instanceColor.needsUpdate = true;

  parent.add(sedanMesh, autoMesh, busMesh);

  const dummy = new THREE.Object3D();

  return {
    sedanMesh,
    autoMesh,
    busMesh,
    archetypes,
    counts: { sedan: sedanCount, auto: autoCount, bus: busCount },
    updateMatrixAt(globalIdx: number, archetypeIdx: number, x: number, y: number, z: number, yawRad: number) {
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, yawRad, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      const kind = archetypes[globalIdx];
      if (kind === 'sedan') sedanMesh.setMatrixAt(archetypeIdx, dummy.matrix);
      else if (kind === 'auto') autoMesh.setMatrixAt(archetypeIdx, dummy.matrix);
      else busMesh.setMatrixAt(archetypeIdx, dummy.matrix);
    },
    commit() {
      sedanMesh.instanceMatrix.needsUpdate = true;
      autoMesh.instanceMatrix.needsUpdate = true;
      busMesh.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      sedanGeo.dispose();
      autoGeo.dispose();
      busGeo.dispose();
      mat.dispose();
      parent.remove(sedanMesh, autoMesh, busMesh);
    },
  };
}

/**
 * Helper to fetch local index array matching a created fleet (exported for tests & gisTraffic).
 */
export function assignCityTrafficSlots(totalVehicles: number, isArterialFn: (idx: number) => boolean): {
  archetypes: CityTrafficArchetype[];
  localIndices: number[];
} {
  const archetypes: CityTrafficArchetype[] = [];
  const localIndices: number[] = [];
  let s = 0, a = 0, b = 0;
  for (let i = 0; i < totalVehicles; i++) {
    const isArt = isArterialFn(i);
    if (isArt && i % 4 === 0) { archetypes.push('auto'); localIndices.push(a++); }
    else if (i % 13 === 0) { archetypes.push('bus'); localIndices.push(b++); }
    else { archetypes.push('sedan'); localIndices.push(s++); }
  }
  return { archetypes, localIndices };
}
