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
 * Builds 3 detailed, low-poly vertex-colored Gurugram vehicle prototypes (front = +Z):
 *   - Sedan/SUV (~4.3 m): sculpted hood/trunk, sloped cabin glass, bumpers, alloy wheel hubs,
 *     headlight & taillight bars (body uses pure white so instanceColor tints Vice City glossy hues!)
 *   - CNG Auto-Rickshaw (~2.7 m): classic green body, sloped windshield, rounded yellow canopy, headlamp
 *   - AC City Bus (~10.2 m): ivory upper + teal skirt, tinted panoramic windows, roof AC pods & LED bar
 * Kept strictly in 3 InstancedMesh draw calls across ALL 320 city-wide vehicles!
 */
export function buildCityVehicleGeometry(kind: CityTrafficArchetype): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  if (kind === 'sedan') {
    // Sculpted lower body + tapered hood & trunk deck (tinted per instance)
    parts.push(coloredBox(1.86, 0.44, 4.32, 0, 0.46, 0, 0xffffff));
    parts.push(coloredBox(1.80, 0.24, 1.38, 0, 0.72, 1.38, 0xffffff));    // Sculpted hood
    parts.push(coloredBox(1.78, 0.22, 0.88, 0, 0.70, -1.62, 0xffffff));   // Rear deck / trunk
    // Sloped dark reflective greenhouse cabin + pillars
    parts.push(coloredBox(1.56, 0.48, 2.10, 0, 1.06, -0.22, 0x1e2c3d));
    parts.push(coloredBox(1.48, 0.08, 1.72, 0, 1.34, -0.24, 0xffffff));   // Roof panel
    // Front/rear dark bumpers, grille, headlights & taillights
    parts.push(coloredBox(1.88, 0.16, 0.18, 0, 0.30, 2.18, 0x1e293b));
    parts.push(coloredBox(1.88, 0.16, 0.18, 0, 0.30, -2.18, 0x1e293b));
    for (const lx of [-0.62, 0.62]) {
      parts.push(coloredBox(0.36, 0.12, 0.08, lx, 0.62, 2.16, 0xfff3c4)); // Headlights
      parts.push(coloredBox(0.38, 0.12, 0.08, lx, 0.64, -2.16, 0xff2a1e)); // Taillights
    }
    // 4 tires + bright metallic alloy rims
    for (const wx of [-0.88, 0.88]) {
      for (const wz of [-1.32, 1.32]) {
        parts.push(coloredBox(0.24, 0.60, 0.60, wx, 0.30, wz, 0x14171d));
        parts.push(coloredBox(0.27, 0.32, 0.32, wx, 0.30, wz, 0x94a3b8));
      }
    }
  } else if (kind === 'auto') {
    parts.push(coloredBox(1.26, 0.54, 2.48, 0, 0.52, 0, 0x148244));       // Classic green body tub
    parts.push(coloredBox(1.18, 0.44, 0.72, 0, 0.82, 0.90, 0x148244));    // Rounded nose cowl
    parts.push(coloredBox(1.20, 0.66, 2.02, 0, 1.18, -0.14, 0x1b2430));   // Open passenger cab
    parts.push(coloredBox(1.12, 0.52, 0.08, 0, 1.30, 0.84, 0x38bdf8));    // Front tinted windshield
    parts.push(coloredBox(1.30, 0.24, 2.26, 0, 1.62, -0.10, 0xf4c41c));   // Yellow curved canopy
    parts.push(coloredBox(0.22, 0.14, 0.10, 0, 0.68, 1.28, 0xfff3c4));    // Signature center headlamp
    for (const lx of [-0.44, 0.44]) {
      parts.push(coloredBox(0.18, 0.12, 0.08, lx, 0.58, -1.25, 0xff2a1e)); // Twin taillights
    }
    parts.push(coloredBox(0.20, 0.46, 0.46, 0, 0.23, 1.04, 0x14171d));
    parts.push(coloredBox(0.20, 0.46, 0.46, -0.60, 0.23, -0.86, 0x14171d));
    parts.push(coloredBox(0.20, 0.46, 0.46,  0.60, 0.23, -0.86, 0x14171d));
  } else {
    parts.push(coloredBox(2.48, 1.12, 10.2, 0, 0.88, 0, 0x0f766e));       // Teal lower band
    parts.push(coloredBox(2.44, 0.98, 10.0, 0, 1.98, 0, 0x1d2b3b));       // Panoramic window strip
    parts.push(coloredBox(2.46, 0.38, 10.1, 0, 2.68, 0, 0xf1f5f9));       // Ivory roof
    for (const az of [-2.3, 2.2]) {
      parts.push(coloredBox(1.55, 0.26, 1.75, 0, 2.98, az, 0xe2e8f0));    // Twin roof AC pods
    }
    parts.push(coloredBox(2.12, 0.28, 0.16, 0, 2.42, 5.06, 0xf59e0b));    // Amber LED route bar
    for (const lx of [-0.90, 0.90]) {
      parts.push(coloredBox(0.36, 0.20, 0.10, lx, 0.72, 5.12, 0xfff3c4));
      parts.push(coloredBox(0.34, 0.26, 0.10, lx, 0.86, -5.12, 0xff2a1e));
    }
    for (const wx of [-1.22, 1.22]) {
      for (const wz of [-3.3, 3.2]) {
        parts.push(coloredBox(0.32, 0.86, 0.86, wx, 0.43, wz, 0x14171d));
        parts.push(coloredBox(0.35, 0.44, 0.44, wx, 0.43, wz, 0x94a3b8));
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

  const lower = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.44, 4.32), paintMat);
  lower.position.set(0, 0.46, 0);
  lower.castShadow = true;
  body.add(lower);

  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.80, 0.24, 1.38), paintMat);
  hood.position.set(0, 0.72, 1.38);
  hood.castShadow = true;
  body.add(hood);

  const trunk = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.22, 0.88), paintMat);
  trunk.position.set(0, 0.70, -1.62);
  trunk.castShadow = true;
  body.add(trunk);

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.48, 2.10), glassMat);
  cabin.position.set(0, 1.06, -0.22);
  cabin.castShadow = true;
  body.add(cabin);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.08, 1.72), paintMat);
  roof.position.set(0, 1.34, -0.24);
  body.add(roof);

  const rimMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.28, metalness: 0.85 });
  for (const bz of [-2.18, 2.18]) {
    const bumper = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.16, 0.18), tireMat);
    bumper.position.set(0, 0.30, bz);
    body.add(bumper);
  }
  for (const wx of [-0.88, 0.88]) {
    for (const wz of [-1.32, 1.32]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.30, 0.24, 14), tireMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(wx, 0.30, wz);
      wheel.castShadow = true;
      body.add(wheel);
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.26, 10), rimMat);
      rim.rotation.z = Math.PI / 2;
      rim.position.set(wx, 0.30, wz);
      body.add(rim);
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
