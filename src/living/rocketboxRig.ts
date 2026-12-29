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
  setClip: (name: RocketboxClip, fadeSec?: number) => void;
  setHeadLookYaw: (yawRad: number) => void;
  update: (dt: number, distMeters?: number, timeScale?: number) => void;
  dispose: () => void;
}

const _loader = new GLTFLoader();
_loader.setMeshoptDecoder(MeshoptDecoder);

const _animCache = new Map<RocketboxGender, Promise<Map<string, THREE.AnimationClip> | null>>();
const _avatarCache = new Map<string, Promise<THREE.Object3D | null>>();
const _LOCAL_Y = new THREE.Vector3(0, 1, 0);
const _tmpQuat = new THREE.Quaternion();

/**
 * Maps locomotion speeds & social actions onto the 25 shared Rocketbox motion-captured clips.
 * Note: Rocketbox v0.3.0 ships idle/walk/stroll/wave/sit/phone/talk/drink (Sprint scales walk playback cleanly).
 */
export function resolveRocketboxClip(params: {
  speedMs: number;
  waving?: boolean;
  seated?: boolean;
  pose?: 'walk' | 'call' | 'text' | 'eat';
}): { clip: RocketboxClip; timeScale: number } {
  if (params.seated) {
    if (params.pose === 'call') return { clip: 'phone_talk', timeScale: 1.0 };
    if (params.pose === 'eat') return { clip: 'sit_table_idle', timeScale: 1.0 };
    return { clip: 'sit_chair_idle', timeScale: 1.0 };
  }
  if (params.waving) return { clip: 'wave', timeScale: 1.0 };
  if (params.speedMs >= 5.5) return { clip: 'walk', timeScale: Math.min(2.1, params.speedMs / 3.2) };
  if (params.speedMs >= 2.2) return { clip: 'walk', timeScale: Math.min(1.6, Math.max(0.75, params.speedMs / 2.2)) };
  if (params.speedMs >= 0.20) return { clip: 'stroll', timeScale: Math.min(1.3, Math.max(0.7, params.speedMs / 1.35)) };
  if (params.pose === 'call') return { clip: 'phone_talk', timeScale: 1.0 };
  if (params.pose === 'text') return { clip: 'phone_text', timeScale: 1.0 };
  return { clip: 'idle_breathe', timeScale: 1.0 };
}

function loadAnims(gender: RocketboxGender): Promise<Map<string, THREE.AnimationClip> | null> {
  const existing = _animCache.get(gender);
  if (existing) return existing;
  const url = gender === 'male'
    ? './assets/avatars/rocketbox-anims-male.glb'
    : './assets/avatars/rocketbox-anims-female.glb';
  const p = new Promise<Map<string, THREE.AnimationClip> | null>((resolve) => {
    _loader.load(
      url,
      (gltf) => {
        const map = new Map<string, THREE.AnimationClip>();
        for (const clip of gltf.animations) {
          map.set(clip.name, clip);
        }
        console.info(`[Rocketbox] Loaded ${map.size} ${gender} animation clips`);
        resolve(map);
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
}

let _libPromise: Promise<RocketboxLibrary | null> | null = null;

/**
 * Streams the curated MIT Rocketbox avatars & shared animation GLBs asynchronously
 * after first render so initial cold-start stays fast using human_rig.glb fallback.
 */
export function loadRocketboxLibrary(): Promise<RocketboxLibrary | null> {
  if (_libPromise) return _libPromise;
  _libPromise = (async () => {
    const [maleClips, femaleClips, loaded] = await Promise.all([
      loadAnims('male'),
      loadAnims('female'),
      Promise.all(ROCKETBOX_CAST.map(async (spec) => {
        const scene = await loadAvatar(spec);
        return scene ? { spec, scene } : null;
      })),
    ]);
    const avatars = loaded.filter((x): x is { spec: RocketboxAvatarSpec; scene: THREE.Object3D } => x !== null);
    if (!maleClips || !femaleClips || avatars.length === 0) return null;
    return { avatars, maleClips, femaleClips };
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
  opts: { castShadow?: boolean; phaseSeed?: number } = {},
): RocketboxInstance {
  const root = new THREE.Group();
  const cloned = cloneSkeleton(templateScene);
  // Rocketbox avatars face +Z; rotate 180 deg around Y to match The Smart City's -Z forward convention
  cloned.rotation.y = Math.PI;
  root.add(cloned);

  let headBone: THREE.Bone | null = null;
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
    if ((obj as THREE.Bone).isBone && obj.name === 'Bip01 Head') {
      headBone = obj as THREE.Bone;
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
