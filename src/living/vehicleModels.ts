import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export type LoadedVehicleKind = 'sports_coupe' | 'concept_coupe' | 'auto_rickshaw';

export interface PreparedVehicleModel {
  kind: LoadedVehicleKind;
  root: THREE.Group;
  wheelNodes: Array<{ node: THREE.Object3D; isFront: boolean; radius: number }>;
  headMeshes: THREE.Mesh[];
  tailMeshes: THREE.Mesh[];
  halfLen: number;
  halfWid: number;
  /** True when GLB front points along -Z (rotated to +Z inside root wrapper) */
  alignedForwardZ: boolean;
}

const _modelCache = new Map<LoadedVehicleKind, Promise<THREE.Object3D | null>>();

const VEHICLE_URLS: Record<LoadedVehicleKind, string> = {
  sports_coupe: './assets/vehicles/sports_coupe.glb',
  concept_coupe: './assets/vehicles/concept_coupe.glb',
  auto_rickshaw: './assets/vehicles/auto_rickshaw.glb',
};

/**
 * Loads a Meshopt-compressed CC-BY/MIT vehicle GLB once and caches its parsed scene.
 * Fails gracefully to null so procedural vehicleKit.ts stays intact as instant fallback.
 */
export function loadVehicleGlb(kind: LoadedVehicleKind): Promise<THREE.Object3D | null> {
  const existing = _modelCache.get(kind);
  if (existing) return existing;
  const p = new Promise<THREE.Object3D | null>((resolve) => {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    loader.load(
      VEHICLE_URLS[kind],
      (gltf) => {
        console.info(`[VehicleGLB] Loaded ${kind} (${VEHICLE_URLS[kind]})`);
        resolve(gltf.scene);
      },
      undefined,
      (err) => {
        console.warn(`[VehicleGLB] Could not load ${kind}; using procedural fallback.`, err);
        resolve(null);
      },
    );
  });
  _modelCache.set(kind, p);
  return p;
}

/**
 * Instantiates a loaded vehicle GLB normalized to +Z forward, Y=0 ground plane,
 * with crisp clearcoat paint, dark reflective glass, emissive headlights/taillights,
 * and identified wheel pivot nodes ready for spinning/steering.
 */
export function instantiateVehicleModel(
  kind: LoadedVehicleKind,
  template: THREE.Object3D,
  paintHex?: number,
): PreparedVehicleModel {
  const root = new THREE.Group();
  const clone = template.clone(true);
  root.add(clone);

  // Measure raw bounds & detect front direction from front vs rear wheel nodes
  clone.updateMatrixWorld(true);
  let frontZ = 0;
  let rearZ = 0;
  let foundFront = false;
  let foundRear = false;
  const wheelCandidates: THREE.Object3D[] = [];

  clone.traverse((obj) => {
    const nm = obj.name;
    if (
      nm === 'wheel_f' || nm === 'wheel_fl' || nm === 'wheel_fr' || nm === 'wheel_rl' || nm === 'wheel_rr' ||
      nm === 'WheelFrontL' || nm === 'WheelFrontR' || nm === 'WheelRearL' || nm === 'WheelRearR'
    ) {
      wheelCandidates.push(obj);
      const wp = new THREE.Vector3();
      obj.getWorldPosition(wp);
      if (nm === 'wheel_f' || nm.includes('_f') || nm.includes('Front')) { frontZ += wp.z; foundFront = true; }
      if (nm.includes('_r') || nm.includes('Rear')) { rearZ += wp.z; foundRear = true; }
    }
  });

  // Ensure vehicle nose faces local +Z consistently
  if (foundFront && foundRear && frontZ < rearZ) {
    clone.rotation.y = Math.PI;
    clone.updateMatrixWorld(true);
  }

  // Center XZ & sit tires strictly flush at Y = 0
  const box = new THREE.Box3().setFromObject(clone);
  const center = box.getCenter(new THREE.Vector3());
  clone.position.set(-center.x, -box.min.y, -center.z);
  clone.updateMatrixWorld(true);

  const headMeshes: THREE.Mesh[] = [];
  const tailMeshes: THREE.Mesh[] = [];
  const finalBox = new THREE.Box3().setFromObject(root);
  const size = finalBox.getSize(new THREE.Vector3());

  clone.traverse((raw) => {
    const m = raw as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = true;
    m.receiveShadow = true;
    const mat = m.material as THREE.MeshStandardMaterial & { clearcoat?: number; clearcoatRoughness?: number };
    if (!mat) return;
    const mn = (mat.name || '').toLowerCase();
    const on = (m.name || '').toLowerCase();

    if (mn.includes('body_color') || mn.includes('paint 1')) {
      const clonedMat = new THREE.MeshPhysicalMaterial({
        color: paintHex ?? mat.color.getHex(),
        metalness: 0.78,
        roughness: 0.20,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
        envMapIntensity: 1.45,
      });
      m.material = clonedMat;
    } else if (mn.includes('body_green')) {
      m.material = new THREE.MeshPhysicalMaterial({
        color: mat.color.getHex(),
        metalness: 0.25,
        roughness: 0.24,
        clearcoat: 0.85,
        clearcoatRoughness: 0.12,
        envMapIntensity: 1.25,
      });
    } else if (mn.includes('glass') || on.includes('windshield') || on.includes('window')) {
      m.material = new THREE.MeshPhysicalMaterial({
        color: 0x0b1220,
        metalness: 0.15,
        roughness: 0.06,
        transparent: true,
        opacity: 0.72,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        envMapIntensity: 1.65,
      });
    } else if (mn.includes('headlight') || mn.includes('projector') || on.includes('headlight') || on === 'leds') {
      const hl = mat.clone();
      hl.emissive = new THREE.Color(0xfff3db);
      hl.emissiveIntensity = 4.2;
      hl.toneMapped = false;
      m.material = hl;
      headMeshes.push(m);
    } else if (mn.includes('taillight') || mn.includes('brakelight') || on.includes('taillight') || on === 'lights_red') {
      const tl = mat.clone();
      tl.emissive = new THREE.Color(0xff180c);
      tl.emissiveIntensity = 2.6;
      tl.toneMapped = false;
      m.material = tl;
      tailMeshes.push(m);
    }
  });

  const wheelNodes = wheelCandidates.map((node) => {
    const wb = new THREE.Box3().setFromObject(node);
    const wSize = wb.getSize(new THREE.Vector3());
    const radius = Math.max(0.28, Math.min(0.45, wSize.y * 0.5));
    const nm = node.name;
    const isFront = nm.includes('_f') || nm.includes('Front');
    return { node, isFront, radius };
  });

  return {
    kind,
    root,
    wheelNodes,
    headMeshes,
    tailMeshes,
    halfLen: Math.max(1.8, size.z * 0.5),
    halfWid: Math.max(0.85, size.x * 0.5),
    alignedForwardZ: true,
  };
}
