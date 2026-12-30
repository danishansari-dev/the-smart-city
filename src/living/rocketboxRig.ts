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

export interface GtaJumpPose {
  /** Thigh flexion forward/up (+Z in logical math / -X in root space, radians) — both legs rise together! */
  thighFlexL: number;
  thighFlexR: number;
  /** Knee bend backward (-Z in logical math / +X in root space, radians) */
  calfBendL: number;
  calfBendR: number;
  /** Subtle athletic forward torso lean (radians) */
  spineLean: number;
  /** Arm raise outward & upward (radians; symmetric mirror L/R) */
  armRaiseY: number;
  /** Forward arm swing in front of chest for balance (radians, negative = forward) */
  armFwdZ: number;
  /** Natural bent elbow curl (radians, negative = upward/forward curl) */
  elbowBend: number;
  /** Vertical root lift (meters) during mid-air knee tuck */
  pelvisLiftY: number;
}

/**
 * Computes a dramatic, anatomically grounded 3-phase GTA / Vice City forward jump pose
 * from vertical velocity (`velY`), blend weight (`blend` 0..1), and horizontal speed.
 *   - Rise (velY > 1.5): explosive launch leap — knees drive FORWARD & UP, shins tucked back,
 *     arms pump forward/up for balance, slight forward torso lean
 *   - Apex (|velY| <= 1.5): iconic hang-time forward tuck — legs lifted clearly in front of hips
 *   - Fall (velY < -1.5): legs extend forward & down to absorb landing cleanly
 * Applied via root-space quaternion conjugation so every Rocketbox male/female rig matches 1:1.
 * Sign convention in root space (facing -Z, +Y up, +X right) by right-hand rule:
 *   - For hanging limbs (0, -1, 0): +X rotates FORWARD (-Z), -X rotates BACKWARD (+Z).
 *   - For upright spine (0, +1, 0): -X leans FORWARD (-Z).
 *   - For hanging left arm: +Z flares OUTWARD (-X); right arm: -Z flares OUTWARD (+X).
 */
export function computeGtaJumpPose(
  velY: number,
  blend: number,
  horizSpeedMs = 0,
): GtaJumpPose {
  const b = THREE.MathUtils.clamp(blend, 0, 1);
  // Smooth phase parameter: +1 rising, 0 apex, -1 falling
  const phase = THREE.MathUtils.clamp(velY / 5.8, -1, 1);
  const runBias = THREE.MathUtils.clamp(horizSpeedMs / 7.2, 0, 1);
  // Slight natural athletic stagger (lead leg higher forward like GTA V sprint-jump)
  const split = 0.24 * runBias * Math.max(0, 0.45 + phase * 0.55);

  // Legs rise FORWARD & UP during takeoff/apex, reach forward/down to land
  const tuckK = phase >= 0 ? (0.95 + 0.08 * phase) : (0.92 + phase * 0.40);
  const thighBase = 0.96 * tuckK;
  // Bend calves backward (negative around +X) relative to raised thigh so knees lead forward!
  const calfBase = -1.18 * tuckK;

  return {
    thighFlexL: (thighBase + 0.14 + split) * b,
    thighFlexR: (thighBase - 0.10 - split * 0.55) * b,
    calfBendL: (calfBase - 0.08 - split * 0.20) * b,
    calfBendR: (calfBase + 0.12 + split * 0.15) * b,
    spineLean: (0.24 + 0.12 * runBias) * b,
    // Subtle outward flare (~14-24 deg away from hips) — never stiff T-pose or crossing chest!
    armRaiseY: (0.24 + (phase < 0 ? Math.abs(phase) * 0.12 : phase * 0.10)) * b,
    // Positive forward swing (+X rotates hanging arms toward -Z forward!)
    armFwdZ: (0.58 + 0.24 * Math.max(0, phase)) * b,
    // Positive elbow bend (+X bends forearms forward & upward toward chest/horizon!)
    elbowBend: (1.05 + 0.16 * Math.max(0, phase)) * b,
    pelvisLiftY: 0.10 * tuckK * b,
  };
}

export interface RocketboxInstance {
  root: THREE.Group;
  gender: RocketboxGender;
  mixer: THREE.AnimationMixer;
  headBone: THREE.Bone | null;
  currentClip: RocketboxClip;
  getNativeSpeed: (clip: RocketboxClip) => number;
  setClip: (name: RocketboxClip, fadeSec?: number) => void;
  setHeadLookYaw: (yawRad: number) => void;
  setAirborneState: (onGround: boolean, velY: number, horizSpeedMs?: number) => void;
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
const _LOCAL_X = new THREE.Vector3(1, 0, 0);
const _LOCAL_Y = new THREE.Vector3(0, 1, 0);
const _LOCAL_Z = new THREE.Vector3(0, 0, 1);
const _tmpQuat = new THREE.Quaternion();
const _tmpQuat2 = new THREE.Quaternion();
const _tmpWorldQ = new THREE.Quaternion();
const _tmpParentQ = new THREE.Quaternion();
const _tmpRootQ = new THREE.Quaternion();
const _tmpDeltaQ = new THREE.Quaternion();

/**
 * Applies a rotation defined in `root` space (facing -Z, +Y up, +X right) directly to any bone
 * regardless of 3ds Max Biped local axis twist. Guarantees thighs lift UP forward, knees bend
 * BACK, spine leans FORWARD, and arms flare OUT & UP identically on every Rocketbox avatar.
 */
function rotateBoneInRootSpace(
  bone: THREE.Bone,
  root: THREE.Object3D,
  rootAxis: THREE.Vector3,
  angleRad: number,
): void {
  if (Math.abs(angleRad) < 1e-4 || !bone.parent) return;
  root.getWorldQuaternion(_tmpRootQ);
  // Convert the desired delta rotation from root-local coordinates into world space
  _tmpDeltaQ.setFromAxisAngle(rootAxis, angleRad);
  _tmpQuat.copy(_tmpRootQ).multiply(_tmpDeltaQ).multiply(_tmpQuat2.copy(_tmpRootQ).invert());
  bone.parent.getWorldQuaternion(_tmpParentQ);
  bone.getWorldQuaternion(_tmpWorldQ);
  // newLocal = inv(parentWorld) * worldDelta * boneWorld
  _tmpQuat.multiply(_tmpWorldQ);
  bone.quaternion.copy(_tmpParentQ.invert().multiply(_tmpQuat));
  bone.updateMatrixWorld(true);
}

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
  const limbBones: Record<string, THREE.Bone | null> = {
    spine: null,
    lThigh: null,
    rThigh: null,
    lCalf: null,
    rCalf: null,
    lUpperArm: null,
    rUpperArm: null,
    lForearm: null,
    rForearm: null,
  };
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
    // GLTFLoader sanitizes spaces to underscores in bone names (e.g. "Bip01_L_Thigh") — match both!
    const bn = obj.name.replace(/[\s_]+/g, ' ').trim();
    if (bn === 'Bip01 Head') headBone = obj as THREE.Bone;
    else if (bn === 'Bip01 Pelvis') {
      pelvisBone = obj as THREE.Bone;
      pelvisRestX = obj.position.x;
      pelvisRestZ = obj.position.z;
    } else if (bn === 'Bip01 Spine') limbBones.spine = obj as THREE.Bone;
    else if (bn === 'Bip01 L Thigh') limbBones.lThigh = obj as THREE.Bone;
    else if (bn === 'Bip01 R Thigh') limbBones.rThigh = obj as THREE.Bone;
    else if (bn === 'Bip01 L Calf') limbBones.lCalf = obj as THREE.Bone;
    else if (bn === 'Bip01 R Calf') limbBones.rCalf = obj as THREE.Bone;
    else if (bn === 'Bip01 L UpperArm') limbBones.lUpperArm = obj as THREE.Bone;
    else if (bn === 'Bip01 R UpperArm') limbBones.rUpperArm = obj as THREE.Bone;
    else if (bn === 'Bip01 L Forearm') limbBones.lForearm = obj as THREE.Bone;
    else if (bn === 'Bip01 R Forearm') limbBones.rForearm = obj as THREE.Bone;
  });
  if (opts.castShadow) {
    const bound = Object.values(limbBones).filter(Boolean).length;
    console.info(`[Rocketbox] Hero jump bones bound: ${bound}/9 (head=${Boolean(headBone)})`);
  }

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
  let airOnGround = true;
  let airVelY = 0;
  let airHorizSpeed = 0;
  let airBlend = 0;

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
    setAirborneState(onGround: boolean, velY: number, horizSpeedMs = 0) {
      airOnGround = onGround;
      airVelY = velY;
      airHorizSpeed = horizSpeedMs;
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
        // Smooth GTA / Vice City procedural airborne jump pose applied in root space (100% Biped-axis safe!)
        const targetAirBlend = airOnGround ? 0 : 1;
        const blendRate = airOnGround ? 14.0 : 28.0; // instant crisp tuck on takeoff, smooth landing settle
        airBlend += (targetAirBlend - airBlend) * (1 - Math.exp(-blendRate * stepDt));
        if (airBlend > 0.005) {
          const jp = computeGtaJumpPose(airVelY, airBlend, airHorizSpeed);
          // Lift cloned avatar directly in root +Y (guaranteed world UP) instead of twisted Pelvis local Y
          cloned.position.y = jp.pelvisLiftY;
          root.updateMatrixWorld(true);
          // Right-hand rule in root space (facing -Z, +Y up, +X right):
          //   Rx(+theta)(0,-1,0) = (0, -cos, -sin) => +X swings hanging thighs/arms/forearms FORWARD (-Z) & UP!
          //   Rx(-theta)(0,-1,0) = (0, -cos, +sin) => -X bends calves BACKWARD (+Z) under raised knees!
          //   Rx(-theta)(0,+1,0) = (0, +cos, -sin) => -X leans upright spine FORWARD (-Z)!
          //   Rz(+theta)(0,-1,0) = (-sin, -cos, 0) => +Z flares Left arm OUTWARD (-X)!
          //   Rz(-theta)(0,-1,0) = (+sin, -cos, 0) => -Z flares Right arm OUTWARD (+X)!
          if (limbBones.spine) {
            rotateBoneInRootSpace(limbBones.spine, root, _LOCAL_X, -jp.spineLean);
          }
          if (limbBones.lThigh) {
            rotateBoneInRootSpace(limbBones.lThigh, root, _LOCAL_X, jp.thighFlexL);
          }
          if (limbBones.rThigh) {
            rotateBoneInRootSpace(limbBones.rThigh, root, _LOCAL_X, jp.thighFlexR);
          }
          if (limbBones.lCalf) {
            // calfBend is negative -> rotates around -X so shins tuck BACK (+Z) beneath forward knees!
            rotateBoneInRootSpace(limbBones.lCalf, root, _LOCAL_X, jp.calfBendL);
          }
          if (limbBones.rCalf) {
            rotateBoneInRootSpace(limbBones.rCalf, root, _LOCAL_X, jp.calfBendR);
          }
          if (limbBones.lUpperArm) {
            rotateBoneInRootSpace(limbBones.lUpperArm, root, _LOCAL_Z, jp.armRaiseY);
            rotateBoneInRootSpace(limbBones.lUpperArm, root, _LOCAL_X, jp.armFwdZ);
          }
          if (limbBones.rUpperArm) {
            rotateBoneInRootSpace(limbBones.rUpperArm, root, _LOCAL_Z, -jp.armRaiseY);
            rotateBoneInRootSpace(limbBones.rUpperArm, root, _LOCAL_X, jp.armFwdZ);
          }
          if (limbBones.lForearm) {
            rotateBoneInRootSpace(limbBones.lForearm, root, _LOCAL_X, jp.elbowBend);
          }
          if (limbBones.rForearm) {
            rotateBoneInRootSpace(limbBones.rForearm, root, _LOCAL_X, jp.elbowBend);
          }
        } else if (cloned.position.y !== 0) {
          cloned.position.y = 0;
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
