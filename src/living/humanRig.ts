import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';

export type HumanClipName = 'Idle' | 'Walk' | 'Jog' | 'Sprint' | 'Jump' | 'Wave' | 'Sit';

export const REQUIRED_HUMAN_CLIPS: readonly HumanClipName[] = [
  'Idle', 'Walk', 'Jog', 'Sprint', 'Jump', 'Wave', 'Sit',
];

export interface WardrobePalette {
  skin: number;
  hair: number;
  top: number;
  bottom: number;
  shoes: number;
  accent: number;
}

export interface HumanRigTemplate {
  scene: THREE.Object3D;
  clips: Map<HumanClipName, THREE.AnimationClip>;
}

export interface HumanRigInstance {
  root: THREE.Group;
  mesh: THREE.SkinnedMesh | null;
  mixer: THREE.AnimationMixer;
  headBone: THREE.Bone | null;
  currentClip: HumanClipName;
  setClip: (name: HumanClipName, fadeSec?: number) => void;
  setHeadLookYaw: (yawRad: number) => void;
  update: (dt: number, distMeters?: number, timeScale?: number) => void;
  dispose: () => void;
}

export const CURATED_WARDROBE_TOPS: readonly number[] = [
  0x0e7490, // Cyber teal jacket
  0xd97706, // Marigold kurta/shirt
  0xbe123c, // Crimson streetwear
  0x1d4ed8, // Cobalt denim/tee
  0x047857, // Emerald casual
  0x6d28d9, // Indigo smart-casual
  0xe2e8f0, // Ivory linen
  0x334155, // Charcoal office shirt
  0xea580c, // Terracotta top
  0x0f766e, // Deep sea green
];

export const CURATED_BOTTOMS: readonly number[] = [
  0x1e293b, // Charcoal trousers
  0x1f2937, // Dark slate jeans
  0x334155, // Indigo-grey chinos
  0x3f3a34, // Olive khaki
  0x18181b, // Jet black
];

export const CURATED_SKINS: readonly number[] = [
  0xd4a373, 0xc68642, 0xb07246, 0x8d5524, 0xe0b694,
];

export const CURATED_HAIRS: readonly number[] = [
  0x111014, 0x241914, 0x332218, 0x1c1917,
];

export const CURATED_SHOES: readonly number[] = [
  0xe2e8f0, 0x1e293b, 0x7c2d12, 0x475569,
];

export const CURATED_ACCENTS: readonly number[] = [
  0x38bdf8, 0xfbbf24, 0xf43f5e, 0x22c55e, 0xe2e8f0,
];

let _templatePromise: Promise<HumanRigTemplate | null> | null = null;

/**
 * Pure locomotion/action state selector for both the player avatar and Yuka pedestrians.
 * Keeps animation transitions deterministic and directly testable in Node.
 */
export function resolveHumanClip(params: {
  speedMs: number;
  onGround: boolean;
  waving?: boolean;
  seated?: boolean;
}): HumanClipName {
  if (params.seated) return 'Sit';
  if (!params.onGround) return 'Jump';
  if (params.waving) return 'Wave';
  if (params.speedMs >= 5.8) return 'Sprint';
  if (params.speedMs >= 3.4) return 'Jog';
  if (params.speedMs >= 0.18) return 'Walk';
  return 'Idle';
}

/**
 * Distance-aware AnimationMixer throttling (~60 Hz within 35 m, ~15 Hz beyond 35 m).
 * Returns the delta to advance right now (0 when accumulating between distant ticks).
 */
export function computeThrottledDelta(
  dt: number,
  accum: number,
  distMeters: number,
): { stepDt: number; nextAccum: number } {
  const safeDt = Math.min(Math.max(dt, 0), 0.1);
  if (distMeters <= 35) {
    return { stepDt: safeDt + accum, nextAccum: 0 };
  }
  const total = accum + safeDt;
  const interval = 1 / 15;
  if (total >= interval) {
    return { stepDt: total, nextAccum: 0 };
  }
  return { stepDt: 0, nextAccum: total };
}

function packHexToRgba(hex: number, out: Uint8Array, offset: number): void {
  out[offset] = (hex >> 16) & 0xff;
  out[offset + 1] = (hex >> 8) & 0xff;
  out[offset + 2] = hex & 0xff;
  out[offset + 3] = 255;
}

/**
 * Builds a zero-bleed 8x1 sRGB DataTexture matching UV slots in scripts/build_human_rig.py:
 *   0=Skin, 1=Hair, 2=Top, 3=Bottom, 4=Shoes, 5=Accent, 6..7=Reserved.
 */
export function createWardrobeTexture(palette: WardrobePalette): THREE.DataTexture {
  const data = new Uint8Array(8 * 4);
  packHexToRgba(palette.skin, data, 0);
  packHexToRgba(palette.hair, data, 4);
  packHexToRgba(palette.top, data, 8);
  packHexToRgba(palette.bottom, data, 12);
  packHexToRgba(palette.shoes, data, 16);
  packHexToRgba(palette.accent, data, 20);
  packHexToRgba(0x334155, data, 24);
  packHexToRgba(0xe2e8f0, data, 28);

  const tex = new THREE.DataTexture(data, 8, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function pickWardrobePalette(seed: number, topOverride?: number): WardrobePalette {
  const idx = Math.abs(Math.floor(seed));
  return {
    skin: CURATED_SKINS[idx % CURATED_SKINS.length],
    hair: CURATED_HAIRS[(idx * 3) % CURATED_HAIRS.length],
    top: topOverride ?? CURATED_WARDROBE_TOPS[idx % CURATED_WARDROBE_TOPS.length],
    bottom: CURATED_BOTTOMS[(idx * 7) % CURATED_BOTTOMS.length],
    shoes: CURATED_SHOES[(idx * 5) % CURATED_SHOES.length],
    accent: CURATED_ACCENTS[(idx * 11) % CURATED_ACCENTS.length],
  };
}

/**
 * Loads assets/human_rig.glb once and caches the parsed template.
 * Returns null gracefully if the asset is missing or fails to decode.
 */
export function loadHumanRigTemplate(url = './assets/human_rig.glb'): Promise<HumanRigTemplate | null> {
  if (_templatePromise) return _templatePromise;
  _templatePromise = new Promise((resolve) => {
    const loader = new GLTFLoader();
    loader.load(
      url,
      (gltf) => {
        const clips = new Map<HumanClipName, THREE.AnimationClip>();
        for (const clip of gltf.animations) {
          if (REQUIRED_HUMAN_CLIPS.includes(clip.name as HumanClipName)) {
            clips.set(clip.name as HumanClipName, clip);
          }
        }
        if (clips.size === 0) {
          console.warn('[HumanRig] Loaded GLB has no recognized animation clips; keeping procedural fallback.');
          resolve(null);
          return;
        }
        console.info(`[HumanRig] Ready: ${clips.size} clips (${Array.from(clips.keys()).join(', ')})`);
        resolve({ scene: gltf.scene, clips });
      },
      undefined,
      (err) => {
        console.warn('[HumanRig] Could not load human_rig.glb; keeping procedural fallback.', err);
        resolve(null);
      },
    );
  });
  return _templatePromise;
}

const _LOCAL_Y = new THREE.Vector3(0, 1, 0);
const _tmpLookQuat = new THREE.Quaternion();
const _materialPool: THREE.MeshStandardMaterial[] = [];

/**
 * Lazily builds a deterministic pool of 12 cloned wardrobe MeshStandardMaterials
 * (zero bleed 8x1 DataTextures) so 30+ crowds share materials cleanly without
 * cross-mutating textures or allocating one shader/material per character.
 */
function getPooledWardrobeMaterial(poolIdx: number): THREE.MeshStandardMaterial {
  if (_materialPool.length === 0) {
    for (let i = 0; i < 12; i++) {
      const tex = createWardrobeTexture(pickWardrobePalette(i));
      _materialPool.push(new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.80,
        metalness: 0.02,
        envMapIntensity: 0.42,
      }));
    }
  }
  return _materialPool[Math.abs(Math.floor(poolIdx)) % _materialPool.length];
}

/**
 * Clones the rigged humanoid with an independent skeleton, pooled 8x1 palette
 * material (or explicit override for the player), crossfade AnimationMixer,
 * desynced starting phase, and distance-throttled stepping.
 */
export function createHumanRigInstance(
  template: HumanRigTemplate,
  palette: WardrobePalette,
  initialClip: HumanClipName = 'Idle',
  opts: { castShadow?: boolean; phaseSeed?: number; poolIndex?: number } = {},
): HumanRigInstance {
  const root = new THREE.Group();
  const cloned = cloneSkeleton(template.scene);
  root.add(cloned);

  // Use dedicated material only for explicit hero player; pool 12 materials for crowds
  const ownsMat = opts.poolIndex === undefined;
  const tex = ownsMat ? createWardrobeTexture(palette) : null;
  const mat = ownsMat
    ? new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.80,
        metalness: 0.02,
        envMapIntensity: 0.42,
      })
    : getPooledWardrobeMaterial(opts.poolIndex!);

  let skinnedMesh: THREE.SkinnedMesh | null = null;
  let headBone: THREE.Bone | null = null;
  cloned.traverse((obj) => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      const sm = obj as THREE.SkinnedMesh;
      sm.material = mat;
      sm.frustumCulled = false;
      sm.castShadow = Boolean(opts.castShadow);
      sm.receiveShadow = true;
      skinnedMesh = sm;
    }
    if ((obj as THREE.Bone).isBone && obj.name === 'Head') {
      headBone = obj as THREE.Bone;
    }
  });

  const mixer = new THREE.AnimationMixer(cloned);
  const actions = new Map<HumanClipName, THREE.AnimationAction>();
  template.clips.forEach((clip, name) => {
    const act = mixer.clipAction(clip);
    if (name === 'Jump' || name === 'Wave') {
      act.setLoop(THREE.LoopOnce, 1);
      act.clampWhenFinished = name === 'Jump';
    } else {
      act.setLoop(THREE.LoopRepeat, Infinity);
    }
    actions.set(name, act);
  });

  let currentClip: HumanClipName = actions.has(initialClip) ? initialClip : 'Idle';
  const startAct = actions.get(currentClip) ?? actions.values().next().value;
  if (startAct) {
    startAct.play();
    const dur = startAct.getClip().duration;
    if (opts.phaseSeed !== undefined && dur > 0.05 && currentClip !== 'Jump') {
      startAct.time = (Math.abs(opts.phaseSeed) * 0.37) % dur;
    }
  }

  let accumDt = 0;
  let headYawTarget = 0;
  let headYawCurrent = 0;

  // Gracefully return to Idle/Walk if a non-looping Wave finishes before caller switches state
  const onFinished = (ev: { action: THREE.AnimationAction }) => {
    if (ev.action === actions.get('Wave') && currentClip === 'Wave') {
      instance.setClip('Idle', 0.22);
    }
  };
  mixer.addEventListener('finished', onFinished);

  const instance: HumanRigInstance = {
    root,
    mesh: skinnedMesh,
    mixer,
    headBone,
    get currentClip() { return currentClip; },
    setClip(name: HumanClipName, fadeSec = 0.22) {
      if (name === currentClip) return;
      const next = actions.get(name);
      if (!next) return;
      const prev = actions.get(currentClip);
      next.reset();
      next.enabled = true;
      next.setEffectiveTimeScale(1);
      next.setEffectiveWeight(1);
      next.fadeIn(fadeSec).play();
      if (prev && prev !== next) {
        prev.fadeOut(fadeSec);
      }
      currentClip = name;
    },
    setHeadLookYaw(yawRad: number) {
      headYawTarget = THREE.MathUtils.clamp(yawRad, -0.61, 0.61); // +-35 deg
    },
    update(dt: number, distMeters = 0, timeScale = 1) {
      const { stepDt, nextAccum } = computeThrottledDelta(dt, accumDt, distMeters);
      accumDt = nextAccum;
      if (stepDt > 0) {
        mixer.timeScale = THREE.MathUtils.clamp(timeScale, 0.25, 1.85);
        mixer.update(stepDt);
        if (headBone) {
          headYawCurrent += (headYawTarget - headYawCurrent) * Math.min(1, stepDt * 7.5);
          if (Math.abs(headYawCurrent) > 0.001) {
            // Vertical Blender Head bone twists left/right around bone-local +Y
            _tmpLookQuat.setFromAxisAngle(_LOCAL_Y, headYawCurrent);
            headBone.quaternion.multiply(_tmpLookQuat);
          }
        }
      }
    },
    dispose() {
      mixer.removeEventListener('finished', onFinished);
      mixer.stopAllAction();
      mixer.uncacheRoot(cloned);
      if (ownsMat) {
        tex?.dispose();
        mat.dispose();
      }
    },
  };

  return instance;
}
