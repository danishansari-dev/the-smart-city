import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { computeThrottledDelta } from './humanRig';

export type RocketboxGender = 'male' | 'female';
export type RocketboxClip =
  | 'idle'
  | 'idle_breathe'
  | 'walk'
  | 'stroll'
  | 'wave'
  | 'phone_talk'
  | 'phone_text'
  | 'sit_chair_idle'
  | 'sit_table_idle'
  | 'drink'
  | 'talk';

export interface RocketboxAvatarSpec {
  id: string;
  gender: RocketboxGender;
  file: string;
}

export const ROCKETBOX_CAST: readonly RocketboxAvatarSpec[] = [
  { id: 'Male_Adult_01', gender: 'male', file: './assets/avatars/Male_Adult_01.low.glb' },
  { id: 'Business_Male_02', gender: 'male', file: './assets/avatars/Business_Male_02.low.glb' },
  { id: 'Male_Adult_02', gender: 'male', file: './assets/avatars/Male_Adult_02.low.glb' },
  { id: 'Business_Female_03', gender: 'female', file: './assets/avatars/Business_Female_03.low.glb' },
  { id: 'Female_Adult_02', gender: 'female', file: './assets/avatars/Female_Adult_02.low.glb' },
];

export interface RocketboxInstance {
  root: THREE.Group;
  gender: RocketboxGender;
  mixer: THREE.AnimationMixer;
  headBone: THREE.Bone | null;
  currentClip: RocketboxClip;
  getNativeSpeed: (clip: RocketboxClip) => number;
  setClip: (name: RocketboxClip, fadeSec?: number) => void;
  setHeadLookYaw: (yawRad: number) => void;
  update: (dt: number, distMeters?: number, timeScale?: number) => void;
  dispose: () => void;
}

/**
 * Strips horizontal (X, Z) root motion from Rocketbox Bip01 / Bip01 Pelvis position
 * tracks so LoopRepeat clips NEVER drift forward and snap/teleport back to origin!
 * Preserves natural vertical (Y) hip bounce and returns measured nativeSpeedMs.
 */
export function stripRocketboxRootMotion(
  clip: THREE.AnimationClip,
): { clip: THREE.AnimationClip; nativeSpeedMs: number } {
  const cloned = clip.clone();
  let maxHorizDist = 0;

  for (const track of cloned.tracks) {
    if (!(track instanceof THREE.VectorKeyframeTrack)) continue;
    const isPos = track.name.endsWith('.position');
    const isRoot = /bip01([^.]*pelvis)?\.position$/i.test(track.name) || /pelvis\.position$/i.test(track.name);
    if (!isPos || !isRoot) continue;

    const vals = track.values;
    if (vals.length < 3) continue;
    const x0 = vals[0];
    const z0 = vals[2];
    let minX = x0, maxX = x0, minZ = z0, maxZ = z0;
    for (let i = 0; i < vals.length; i += 3) {
      const vx = vals[i];
      const vz = vals[i + 2];
      if (vx < minX) minX = vx;
      if (vx > maxX) maxX = vx;
      if (vz < minZ) minZ = vz;
      if (vz > maxZ) maxZ = vz;
      // Lock horizontal root to frame-0 anchor while keeping Y hip bounce intact
      vals[i] = x0;
      vals[i + 2] = z0;
    }
    const span = Math.hypot(maxX - minX, maxZ - minZ);
    if (span > maxHorizDist) maxHorizDist = span;
  }

  const nativeSpeedMs = cloned.duration > 0.05 ? maxHorizDist / cloned.duration : 0;
  return { clip: cloned, nativeSpeedMs };
}

const _loader = new GLTFLoader();
_loader.setMeshoptDecoder(MeshoptDecoder);

const _animCache = new Map<RocketboxGender, Promise<{ clips: Map<string, THREE.AnimationClip>; nativeSpeeds: Map<string, number> } | null>>();
const _avatarCache = new Map<string, Promise<THREE.Object3D | null>>();
const _LOCAL_Y = new THREE.Vector3(0, 1, 0);
const _tmpQuat = new THREE.Quaternion();

/**
 * Maps calm GTA locomotion speeds & social actions onto Rocketbox motion-captured clips.
 * Note: seated diners ALWAYS use sit_table_idle / sit_chair_idle (never standing phone_talk!)
 * so nobody stands through cafe chairs.
 */
export function resolveRocketboxClip(params: {
  speedMs: number;
  waving?: boolean;
  seated?: boolean;
  pose?: 'walk' | 'call' | 'text' | 'eat';
}): { clip: RocketboxClip; timeScale: number } {
  if (params.seated) {
    if (params.pose === 'eat') return { clip: 'sit_table_idle', timeScale: 1.0 };
    return { clip: 'sit_chair_idle', timeScale: 1.0 };
  }
  if (params.waving) return { clip: 'wave', timeScale: 1.0 };
  // Calm GTA walk = 1.65 m/s (walk clip @ ~1.18x), Sprint = 5.55 m/s (brisk walk @ 2.0x)
  if (params.speedMs >= 4.0) return { clip: 'walk', timeScale: Math.min(2.05, Math.max(1.25, params.speedMs / 2.7)) };
  if (params.speedMs >= 1.9) return { clip: 'walk', timeScale: Math.min(1.55, Math.max(0.95, params.speedMs / 1.9)) };
  if (params.speedMs >= 0.18) return { clip: 'stroll', timeScale: Math.min(1.35, Math.max(0.80, params.speedMs / 1.25)) };
  if (params.pose === 'call') return { clip: 'phone_talk', timeScale: 1.0 };
  if (params.pose === 'text') return { clip: 'phone_text', timeScale: 1.0 };
  return { clip: 'idle_breathe', timeScale: 1.0 };
}

function loadAnims(gender: RocketboxGender): Promise<{ clips: Map<string, THREE.AnimationClip>; nativeSpeeds: Map<string, number> } | null> {
  const existing = _animCache.get(gender);
  if (existing) return existing;
  const url = gender === 'male'
    ? './assets/avatars/rocketbox-anims-male.glb'
    : './assets/avatars/rocketbox-anims-female.glb';
  const p = new Promise<{ clips: Map<string, THREE.AnimationClip>; nativeSpeeds: Map<string, number> } | null>((resolve) => {
    _loader.load(
      url,
      (gltf) => {
        const clips = new Map<string, THREE.AnimationClip>();
        const nativeSpeeds = new Map<string, number>();
        for (const rawClip of gltf.animations) {
          // Strip horizontal root motion once on load so loops NEVER teleport back to origin!
          const { clip, nativeSpeedMs } = stripRocketboxRootMotion(rawClip);
          clips.set(clip.name, clip);
          if (nativeSpeedMs > 0.2) nativeSpeeds.set(clip.name, nativeSpeedMs);
        }
        console.info(`[Rocketbox] Loaded ${clips.size} in-place ${gender} clips (root motion stripped)`);
        resolve({ clips, nativeSpeeds });
      },
      undefined,
      (err) => {
        console.warn(`[Rocketbox] Failed to load ${gender} animations.`, err);
        resolve(null);
      },
    );
  });
  _animCache.set(gender, p);
  return p;
}

function loadAvatar(spec: RocketboxAvatarSpec): Promise<THREE.Object3D | null> {
  const existing = _avatarCache.get(spec.id);
  if (existing) return existing;
  const p = new Promise<THREE.Object3D | null>((resolve) => {
    _loader.load(
      spec.file,
      (gltf) => {
        console.info(`[Rocketbox] Loaded avatar ${spec.id}`);
        resolve(gltf.scene);
      },
      undefined,
      (err) => {
        console.warn(`[Rocketbox] Failed to load avatar ${spec.id}.`, err);
        resolve(null);
      },
    );
  });
  _avatarCache.set(spec.id, p);
  return p;
}

export interface RocketboxLibrary {
  avatars: Array<{ spec: RocketboxAvatarSpec; scene: THREE.Object3D }>;
  maleClips: Map<string, THREE.AnimationClip>;
  femaleClips: Map<string, THREE.AnimationClip>;
  maleNativeSpeeds: Map<string, number>;
  femaleNativeSpeeds: Map<string, number>;
}

let _libPromise: Promise<RocketboxLibrary | null> | null = null;

/**
 * Streams the curated MIT Rocketbox avatars & shared animation GLBs asynchronously
 * after first render so initial cold-start stays fast using human_rig.glb fallback.
 */
export function loadRocketboxLibrary(): Promise<RocketboxLibrary | null> {
  if (_libPromise) return _libPromise;
  _libPromise = (async () => {
    const [maleAnim, femaleAnim, loaded] = await Promise.all([
      loadAnims('male'),
      loadAnims('female'),
      Promise.all(ROCKETBOX_CAST.map(async (spec) => {
        const scene = await loadAvatar(spec);
        return scene ? { spec, scene } : null;
      })),
    ]);
    const avatars = loaded.filter((x): x is { spec: RocketboxAvatarSpec; scene: THREE.Object3D } => x !== null);
    if (!maleAnim || !femaleAnim || avatars.length === 0) return null;
    return {
      avatars,
      maleClips: maleAnim.clips,
      femaleClips: femaleAnim.clips,
      maleNativeSpeeds: maleAnim.nativeSpeeds,
      femaleNativeSpeeds: femaleAnim.nativeSpeeds,
    };
  })();
  return _libPromise;
}

/**
 * Creates a cloned photoreal MIT Rocketbox character facing -Z (matching The Smart City),
 * feet flush at Y=0, with desynced animation phases, non-looping wave, and ±35° head look-at.
 */
export function createRocketboxInstance(
  templateScene: THREE.Object3D,
  gender: RocketboxGender,
  clips: Map<string, THREE.AnimationClip>,
  initialClip: RocketboxClip = 'idle_breathe',
  opts: { castShadow?: boolean; phaseSeed?: number; nativeSpeeds?: Map<string, number> } = {},
): RocketboxInstance {
  const root = new THREE.Group();
  const cloned = cloneSkeleton(templateScene);
  // Rocketbox avatars face +Z; rotate 180 deg around Y to match The Smart City's -Z forward convention
  cloned.rotation.y = Math.PI;
  root.add(cloned);

  let headBone: THREE.Bone | null = null;
  let pelvisBone: THREE.Bone | null = null;
  let pelvisRestX = 0;
  let pelvisRestZ = 0;
  cloned.traverse((obj) => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      const sm = obj as THREE.SkinnedMesh;
      sm.frustumCulled = false;
      sm.castShadow = Boolean(opts.castShadow);
      sm.receiveShadow = true;
      const mat = sm.material as THREE.MeshStandardMaterial | undefined;
      if (mat && 'roughness' in mat) {
        mat.envMapIntensity = 0.55;
      }
    }
    if ((obj as THREE.Bone).isBone) {
      if (obj.name === 'Bip01 Head') headBone = obj as THREE.Bone;
      if (obj.name === 'Bip01 Pelvis') {
        pelvisBone = obj as THREE.Bone;
        pelvisRestX = obj.position.x;
        pelvisRestZ = obj.position.z;
      }
    }
  });

  const mixer = new THREE.AnimationMixer(cloned);
  const actions = new Map<string, THREE.AnimationAction>();
  clips.forEach((clip, name) => {
    const act = mixer.clipAction(clip);
    if (name === 'wave') {
      act.setLoop(THREE.LoopOnce, 1);
    } else {
      act.setLoop(THREE.LoopRepeat, Infinity);
    }
    actions.set(name, act);
  });

  let currentClip: RocketboxClip = actions.has(initialClip) ? initialClip : 'idle';
  const startAct = actions.get(currentClip) ?? actions.values().next().value;
  if (startAct) {
    startAct.play();
    const dur = startAct.getClip().duration;
    if (opts.phaseSeed !== undefined && dur > 0.05) {
      startAct.time = (Math.abs(opts.phaseSeed) * 0.43) % dur;
    }
  }

  let accumDt = 0;
  let headYawTarget = 0;
  let headYawCurrent = 0;

  const onFinished = (ev: { action: THREE.AnimationAction }) => {
    if (ev.action === actions.get('wave') && currentClip === 'wave') {
      instance.setClip('idle_breathe', 0.25);
    }
  };
  mixer.addEventListener('finished', onFinished);

  const instance: RocketboxInstance = {
    root,
    gender,
    mixer,
    headBone,
    get currentClip() { return currentClip; },
    getNativeSpeed(clip: RocketboxClip) {
      return opts.nativeSpeeds?.get(clip) ?? (clip === 'stroll' ? 0.72 : 1.02);
    },
    setClip(name: RocketboxClip, fadeSec = 0.24) {
      if (name === currentClip) return;
      const next = actions.get(name) ?? actions.get('idle');
      if (!next) return;
      const prev = actions.get(currentClip);
      next.reset();
      next.enabled = true;
      next.setEffectiveWeight(1);
      next.fadeIn(fadeSec).play();
      if (prev && prev !== next) prev.fadeOut(fadeSec);
      currentClip = name;
    },
    setHeadLookYaw(yawRad: number) {
      headYawTarget = THREE.MathUtils.clamp(yawRad, -0.61, 0.61);
    },
    update(dt: number, distMeters = 0, timeScale = 1) {
      const { stepDt, nextAccum } = computeThrottledDelta(dt, accumDt, distMeters);
      accumDt = nextAccum;
      if (stepDt > 0) {
        mixer.timeScale = THREE.MathUtils.clamp(timeScale, 0.5, 2.2);
        mixer.update(stepDt);
        // Belt-and-suspenders: pin Bip01 Pelvis XZ to rest anchor after every mixer tick
        if (pelvisBone) {
          pelvisBone.position.x = pelvisRestX;
          pelvisBone.position.z = pelvisRestZ;
        }
        if (headBone) {
          headYawCurrent += (headYawTarget - headYawCurrent) * Math.min(1, stepDt * 7.0);
          if (Math.abs(headYawCurrent) > 0.001) {
            _tmpQuat.setFromAxisAngle(_LOCAL_Y, headYawCurrent);
            headBone.quaternion.multiply(_tmpQuat);
          }
        }
      }
    },
    dispose() {
      mixer.removeEventListener('finished', onFinished);
      mixer.stopAllAction();
      mixer.uncacheRoot(cloned);
    },
  };

  return instance;
}
