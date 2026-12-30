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
 * Converts any BufferGeometry to non-indexed with uniform vertex colors and strips UVs
 * so Box, Cylinder, and Extrude silhouettes merge cleanly into one InstancedMesh draw call.
 */
function paintPart(raw: THREE.BufferGeometry, hexColor: number): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (g.attributes.uv) g.deleteAttribute('uv');
  if (!g.attributes.normal) g.computeVertexNormals();
  const c = new THREE.Color(hexColor);
  const count = g.attributes.position.count;
  const cols = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    cols[i * 3] = c.r;
    cols[i * 3 + 1] = c.g;
    cols[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  raw.dispose();
  return g;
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
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return paintPart(g, hexColor);
}

/**
 * Helper to create a vertex-colored cylindrical wheel aligned along the X axle.
 */
function coloredWheel(radius: number, width: number, x: number, y: number, z: number, hexColor: number, segs = 12): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(radius, radius, width, segs);
  g.rotateZ(Math.PI / 2);
  g.translate(x, y, z);
  return paintPart(g, hexColor);
}

/**
 * Creates a sleek sculpted GTA fastback sedan body profile extruded along X (front = +Z).
 */
function buildFastbackLowerShape(): THREE.Shape {
  const s = new THREE.Shape();
  // Coordinates in (z, y) before rotating +90 deg? Extrude runs along +Z; map shape (x=z, y=y) then rotateY(-PI/2) so shape +X -> world +Z!
  s.moveTo(-2.14, 0.24);
  s.lineTo(2.08, 0.24);
  s.lineTo(2.20, 0.42);   // Low sporty front splitter / bumper lip
  s.lineTo(2.12, 0.68);   // Tapered nose cone
  s.lineTo(1.24, 0.80);   // Sweeping sculpted hood up to cowl
  s.lineTo(0.84, 0.84);   // Windshield base
  s.lineTo(-1.38, 0.86);  // High shoulder beltline
  s.lineTo(-2.08, 0.80);  // Rear ducktail lip
  s.lineTo(-2.20, 0.56);  // Rear bumper bevel
  s.closePath();
  return s;
}

/**
 * Creates a sleek sloped greenhouse cabin profile (A-pillar, arched roof, fastback C-pillar).
 */
function buildFastbackCabinShape(): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-1.54, 0.80);
  s.lineTo(0.94, 0.80);
  s.lineTo(0.28, 1.32);   // Sloped sports windshield
  s.lineTo(-0.74, 1.34);  // Sleek low coupe roofline
  s.lineTo(-1.54, 0.80);  // Fastback rear glass slope
  s.closePath();
  return s;
}

function extrudeAlongX(shape: THREE.Shape, width: number, bevel = 0.05): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel * 0.7,
    bevelSegments: 1,
    curveSegments: 4,
  });
  g.translate(0, 0, -width / 2);
  // Rotate -90 deg Y so shape +X points along world +Z (vehicle front), extrude depth aligns with X axle
  g.rotateY(-Math.PI / 2);
  g.computeVertexNormals();
  return g;
}

/**
 * Builds 3 sleek, sculpted low-poly vertex-colored Gurugram vehicle prototypes (front = +Z):
 *   - Sedan/Coupe (~4.4 m): ExtrudeGeometry fastback silhouette, sloped windshield & rear glass,
 *     cylindrical tires + alloy rims, side mirrors, diffuser, LED headlamps & crimson tailbar
 *     (body uses pure white so instanceColor tints glossy Vice City hues!)
 *   - CNG Auto-Rickshaw (~2.7 m): classic green body, sloped windshield, rounded yellow canopy, headlamp
 *   - AC City Bus (~10.2 m): ivory upper + teal skirt, tinted panoramic windows, roof AC pods & LED bar
 * Kept strictly in 3 InstancedMesh draw calls across ALL 320 city-wide vehicles!
 */
export function buildCityVehicleGeometry(kind: CityTrafficArchetype): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  if (kind === 'sedan') {
    // Sleek sculpted fastback body shell + painted roof cap (tinted per instance!)
    parts.push(paintPart(extrudeAlongX(buildFastbackLowerShape(), 1.78, 0.055), 0xffffff));
    parts.push(paintPart(extrudeAlongX(buildFastbackCabinShape(), 1.48, 0.03), 0x162231));
    parts.push(coloredBox(1.42, 0.06, 1.04, 0, 1.35, -0.23, 0xffffff)); // Roof panel
    // Side wing mirrors & dark lower skirt/diffuser + front grille
    for (const mx of [-0.90, 0.90]) {
      parts.push(coloredBox(0.18, 0.09, 0.14, mx, 0.90, 0.62, 0xffffff));
    }
    parts.push(coloredBox(1.80, 0.12, 0.16, 0, 0.28, 2.16, 0x111827)); // Front grille lip
    parts.push(coloredBox(1.76, 0.14, 0.18, 0, 0.32, -2.16, 0x111827)); // Rear diffuser
    parts.push(coloredBox(1.18, 0.15, 0.08, 0, 0.44, 2.19, 0x0f172a));  // Intake grille
    // Sleek wrap-around xenon LED headlamp bar & crimson rear lightbar
    for (const lx of [-0.62, 0.62]) {
      parts.push(coloredBox(0.42, 0.09, 0.08, lx, 0.61, 2.14, 0xeef6ff));
      parts.push(coloredBox(0.44, 0.09, 0.08, lx, 0.69, -2.14, 0xff2218));
    }
    parts.push(coloredBox(0.92, 0.04, 0.06, 0, 0.69, -2.15, 0xcc1812)); // Center tailbar
    // 4 real cylindrical tires + bright metallic alloy rims
    for (const wx of [-0.88, 0.88]) {
      for (const wz of [-1.32, 1.32]) {
        parts.push(coloredWheel(0.31, 0.24, wx, 0.31, wz, 0x11151b, 12));
        parts.push(coloredWheel(0.19, 0.26, wx, 0.31, wz, 0xcbd5e1, 10));
      }
    }
  } else if (kind === 'auto') {
    parts.push(coloredBox(1.26, 0.54, 2.48, 0, 0.52, 0, 0x148244));       // Classic green body tub
    parts.push(coloredBox(1.18, 0.44, 0.72, 0, 0.82, 0.90, 0x148244));    // Rounded nose cowl
    parts.push(coloredBox(1.20, 0.66, 2.02, 0, 1.18, -0.14, 0x1b2430));   // Open passenger cab
    parts.push(coloredBox(1.12, 0.52, 0.08, 0, 1.30, 0.84, 0x38bdf8));    // Front tinted windshield
    parts.push(coloredBox(1.30, 0.24, 2.26, 0, 1.62, -0.10, 0xf4c41c));   // Yellow curved canopy
    parts.push(coloredBox(0.22, 0.14, 0.10, 0, 0.68, 1.28, 0xeef6ff));    // Signature center headlamp
    for (const lx of [-0.44, 0.44]) {
      parts.push(coloredBox(0.18, 0.12, 0.08, lx, 0.58, -1.25, 0xff2218)); // Twin taillights
    }
    parts.push(coloredWheel(0.23, 0.18, 0, 0.23, 1.04, 0x11151b, 10));
    parts.push(coloredWheel(0.23, 0.18, -0.60, 0.23, -0.86, 0x11151b, 10));
    parts.push(coloredWheel(0.23, 0.18, 0.60, 0.23, -0.86, 0x11151b, 10));
  } else {
    parts.push(coloredBox(2.48, 1.12, 10.2, 0, 0.88, 0, 0x0f766e));       // Teal lower band
    parts.push(coloredBox(2.44, 0.98, 10.0, 0, 1.98, 0, 0x1d2b3b));       // Panoramic window strip
    parts.push(coloredBox(2.46, 0.38, 10.1, 0, 2.68, 0, 0xf1f5f9));       // Ivory roof
    for (const az of [-2.3, 2.2]) {
      parts.push(coloredBox(1.55, 0.26, 1.75, 0, 2.98, az, 0xe2e8f0));    // Twin roof AC pods
    }
    parts.push(coloredBox(2.12, 0.28, 0.16, 0, 2.42, 5.06, 0xf59e0b));    // Amber LED route bar
    for (const lx of [-0.90, 0.90]) {
      parts.push(coloredBox(0.36, 0.20, 0.10, lx, 0.72, 5.12, 0xeef6ff));
      parts.push(coloredBox(0.34, 0.26, 0.10, lx, 0.86, -5.12, 0xff2218));
    }
    for (const wx of [-1.22, 1.22]) {
      for (const wz of [-3.3, 3.2]) {
        parts.push(coloredWheel(0.43, 0.32, wx, 0.43, wz, 0x11151b, 12));
        parts.push(coloredWheel(0.22, 0.35, wx, 0.43, wz, 0xcbd5e1, 10));
      }
    }
  }
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) throw new Error(`Failed to merge city vehicle geometry for ${kind}`);
  merged.computeBoundingSphere();
  return merged;
}

// Grounded Gurugram/NH-48 paint distribution (leading with Vice Coral & Aqua hero slots!)
const SEDAN_PALETTE = [
  0xfb4f78, // Miami Coral accent
  0x06d6d6, // Electric Aqua accent
  0xeaecef, // Pearl White (25%+ NCR weight)
  0xeaecef,
  0xeaecef,
  0xb6bdc6, // Metallic Silver
  0xb6bdc6,
  0x3b424b, // Gunmetal Slate
  0x3b424b,
  0x1b2a41, // Deep Navy
  0x6e1e2a, // Burgundy
  0xfacc15, // Canary Yellow accent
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

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: paintHex,
    roughness: 0.20,
    metalness: 0.56,
    clearcoat: 0.92,
    clearcoatRoughness: 0.10,
    envMapIntensity: 1.35,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x162231,
    roughness: 0.06,
    metalness: 0.25,
    envMapIntensity: 1.65,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x11151b, roughness: 0.9, metalness: 0.05 });
  const hlMat = new THREE.MeshStandardMaterial({
    color: 0xeef6ff,
    emissive: new THREE.Color(0xdbeafe),
    emissiveIntensity: 3.4,
    roughness: 0.18,
    toneMapped: false,
  });
  const tlMat = new THREE.MeshStandardMaterial({
    color: 0xff2218,
    emissive: new THREE.Color(0xff2218),
    emissiveIntensity: 2.6,
    roughness: 0.18,
    toneMapped: false,
  });

  const lower = new THREE.Mesh(extrudeAlongX(buildFastbackLowerShape(), 1.78, 0.055), paintMat);
  lower.castShadow = true;
  body.add(lower);

  const cabin = new THREE.Mesh(extrudeAlongX(buildFastbackCabinShape(), 1.48, 0.03), glassMat);
  cabin.castShadow = true;
  body.add(cabin);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.06, 1.04), paintMat);
  roof.position.set(0, 1.35, -0.23);
  body.add(roof);

  for (const mx of [-0.90, 0.90]) {
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.09, 0.14), paintMat);
    mirror.position.set(mx, 0.90, 0.62);
    body.add(mirror);
  }

  const rimMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.22, metalness: 0.88 });
  const frontLip = new THREE.Mesh(new THREE.BoxGeometry(1.80, 0.12, 0.16), tireMat);
  frontLip.position.set(0, 0.28, 2.16);
  body.add(frontLip);
  const rearDiff = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.14, 0.18), tireMat);
  rearDiff.position.set(0, 0.32, -2.16);
  body.add(rearDiff);
  for (const wx of [-0.88, 0.88]) {
    for (const wz of [-1.32, 1.32]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.24, 16), tireMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(wx, 0.31, wz);
      wheel.castShadow = true;
      body.add(wheel);
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.26, 10), rimMat);
      rim.rotation.z = Math.PI / 2;
      rim.position.set(wx, 0.31, wz);
      body.add(rim);
    }
  }

  const headMeshes: THREE.Mesh[] = [];
  const tailMeshes: THREE.Mesh[] = [];
  for (const lx of [-0.62, 0.62]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.09, 0.08), hlMat);
    hl.position.set(lx, 0.61, 2.14);
    body.add(hl);
    headMeshes.push(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.09, 0.08), tlMat);
    tl.position.set(lx, 0.69, -2.14);
    body.add(tl);
    tailMeshes.push(tl);
  }
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.04, 0.06), tlMat);
  tailBar.position.set(0, 0.69, -2.15);
  body.add(tailBar);
  tailMeshes.push(tailBar);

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
