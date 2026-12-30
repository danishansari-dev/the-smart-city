import * as THREE from 'three';
import { livingState, metroGroup } from '../state/appState';
import { scene } from '../scene/renderer';
import { makeHeadlightConeTex, makeSoftDotTex, makeTaperedTrailTex } from '../scene/shaders';
import {
  type HumanRigInstance,
  createHumanRigInstance,
  loadHumanRigTemplate,
  pickWardrobePalette,
} from './humanRig';
import {
  type RocketboxInstance,
  createRocketboxInstance,
  loadRocketboxLibrary,
  resolveRocketboxClip,
} from './rocketboxRig';

// Build stylized animated 3rd-person Explorer Character
function createExplorerCharacter() {
  const root = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: 0xc88e68, roughness: 0.55 });
  const jacket = new THREE.MeshStandardMaterial({ color: 0x0e7490, roughness: 0.42, metalness: 0.1 });
  const pants = new THREE.MeshStandardMaterial({ color: 0x181c28, roughness: 0.72 });
  const shoes = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.38 });
  const hair = new THREE.MeshStandardMaterial({ color: 0x111014, roughness: 0.85 });
  const pack = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.65 });
  const accent = new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x38bdf8, emissiveIntensity: 0.9 });

  const body = new THREE.Group();
  root.add(body);

  // Torso + backpack with subtle glowing accent strip
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.58, 0.24), jacket);
  torso.position.y = 1.16; torso.castShadow = true; body.add(torso);
  const bp = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.40, 0.16), pack);
  bp.position.set(0, 1.18, 0.18); bp.castShadow = true; body.add(bp);
  const bpStrip = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.04, 0.02), accent);
  bpStrip.position.set(0, 1.28, 0.27); body.add(bpStrip);

  // Head + hair
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.12, 12), skin);
  neck.position.y = 1.50; body.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 20, 16), skin);
  head.position.y = 1.66; head.castShadow = true; body.add(head);
  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.158, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.56), hair);
  hairCap.position.set(0, 1.68, 0.01); body.add(hairCap);

  // Pivoting legs & arms for crisp walking/running cycle
  const makeLimb = (x: number, y: number, geo: THREE.BufferGeometry, mat: THREE.Material, footGeo?: THREE.BufferGeometry, footMat?: THREE.Material) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, 0);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = -0.32; mesh.castShadow = true;
    pivot.add(mesh);
    if (footGeo) {
      const foot = new THREE.Mesh(footGeo, footMat);
      foot.position.set(0, -0.68, -0.05); foot.castShadow = true;
      pivot.add(foot);
    }
    body.add(pivot);
    return pivot;
  };

  const legGeo = new THREE.CylinderGeometry(0.072, 0.06, 0.68, 12);
  const shoeGeo = new THREE.BoxGeometry(0.14, 0.10, 0.26);
  const armGeo = new THREE.CylinderGeometry(0.052, 0.046, 0.56, 12);

  const legL = makeLimb(-0.11, 0.86, legGeo, pants, shoeGeo, shoes);
  const legR = makeLimb(0.11, 0.86, legGeo, pants, shoeGeo, shoes);
  const armL = makeLimb(-0.27, 1.40, armGeo, jacket);
  const armR = makeLimb(0.27, 1.40, armGeo, jacket);

  // Subtle grounded contact shadow disc so the player never looks floating on sidewalks!
  const shadowDisc = new THREE.Mesh(
    new THREE.CircleGeometry(0.46, 20),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.34, depthWrite: false })
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.02;
  root.add(shadowDisc);

  return { root, body, legL, legR, armL, armR, rig: null as HumanRigInstance | null, rbRig: null as RocketboxInstance | null };
}

export const player = createExplorerCharacter();
scene.add(player.root);

// Living CyberHub Street Life: realistic NPCs (hair, arms, bags, phones, eating gestures!),
// wooden café chairs, plates of food & coffee cups on every umbrella table, OPEN shop counters & queues!
export const npcGroup = new THREE.Group();
scene.add(npcGroup);
export const npcs: Array<any> = [];
export const diners: Array<any> = [];
const npcPalette = [0xf43f5e, 0x38bdf8, 0xfbbf24, 0xa855f7, 0x10b981, 0xf97316, 0xe2e8f0, 0x6366f1];
const skinTone = [0xd4a373, 0xc68642, 0x8d5524, 0xe0b694];
const hairTones = [0x111014, 0x2b1e16, 0x3f2a1d, 0x1c1917];
const matChairWood = new THREE.MeshStandardMaterial({ color: 0x7a4e2d, roughness: 0.62 });
const matChairSteel = new THREE.MeshStandardMaterial({ color: 0x1e2430, metalness: 0.75, roughness: 0.35 });
const matPlate = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.28 });
const matPizza = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.65 });
const matBurger = new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.72 });
const matSalad = new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.6 });
const matMug = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.25 });
const matCoffee = new THREE.MeshStandardMaterial({ color: 0x3b1f0e, roughness: 0.18 });
const matCandle = new THREE.MeshBasicMaterial({ color: 0xffd27a });
const matPhone = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.8, roughness: 0.2, emissive: 0x38bdf8, emissiveIntensity: 0.9 });
const matBag = new THREE.MeshStandardMaterial({ color: 0x27272a, roughness: 0.65 });
const matShoe = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.45 });

// Soft contact shadow disc shared across all NPCs (1 cheap geometry!)
const npcShadowGeo = new THREE.CircleGeometry(0.38, 12);
const npcShadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false });
function makeNPC(shirtHex: number, skinHex: number, hairHex: number, opts: any = {}) {
  const { seated = false, pose = 'walk', hasBag = false } = opts;
  const g = new THREE.Group();
  if (!seated) {
    const sh = new THREE.Mesh(npcShadowGeo, npcShadowMat);
    sh.rotation.x = -Math.PI / 2;
    sh.position.y = 0.02;
    g.add(sh);
  }
  const shirt = new THREE.MeshStandardMaterial({ color: shirtHex, roughness: 0.55 });
  const pant = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.72 });
  const skin = new THREE.MeshStandardMaterial({ color: skinHex, roughness: 0.55 });
  const hair = new THREE.MeshStandardMaterial({ color: hairHex, roughness: 0.85 });

  const hipY = seated ? 0.56 : 0.80;
  // Torso & neck
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.52, 0.21), shirt);
  torso.position.y = hipY + 0.28;
  g.add(torso);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.10, 10), skin);
  neck.position.y = hipY + 0.58;
  g.add(neck);
  // Head + hair cap
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.135, 14, 12), skin);
  head.position.y = hipY + 0.73;
  g.add(head);
  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.142, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56), hair);
  hairCap.position.set(0, hipY + 0.75, 0.01);
  g.add(hairCap);

  // Optional office backpack / tote bag
  if (hasBag && !seated) {
    const bp = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.34, 0.13), matBag);
    bp.position.set(0, hipY + 0.29, 0.15);
    g.add(bp);
  }

  // Articulated legs + shoes touching local y=0 cleanly
  const makeLeg = (lx: number) => {
    const p = new THREE.Group();
    p.position.set(lx, hipY, 0);
    if (seated) {
      const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.11, 0.34), pant);
      thigh.position.set(0, -0.02, -0.17);
      const shin = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.38, 0.11), pant);
      shin.position.set(0, -0.22, -0.32);
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.20), matShoe);
      shoe.position.set(0, -0.43, -0.38);
      p.add(thigh, shin, shoe);
    } else {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.054, 0.70, 10), pant);
      leg.position.y = -0.35;
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.09, 0.22), matShoe);
      shoe.position.set(0, -0.75, -0.04);
      p.add(leg, shoe);
    }
    g.add(p);
    return p;
  };
  const legL = makeLeg(-0.095);
  const legR = makeLeg(0.095);

  // Articulated arms + hands
  const makeArm = (ax: number) => {
    const p = new THREE.Group();
    p.position.set(ax, hipY + 0.49, 0);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.042, 0.48, 10), shirt);
    arm.position.y = -0.24;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.046, 8, 8), skin);
    hand.position.y = -0.49;
    p.add(arm, hand);
    g.add(p);
    return p;
  };
  const armL = makeArm(-0.23);
  const armR = makeArm(0.23);

  // Positive X rotation moves downward -Y arms FORWARD toward -Z (table/face/phone)!
  if (pose === 'call') {
    armR.rotation.set(2.35, 0, -0.34);
    const phone = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.11, 0.015), matPhone);
    phone.position.set(0.03, -0.49, -0.02);
    armR.add(phone);
  } else if (pose === 'text') {
    armL.rotation.set(0.95, 0, 0.22);
    armR.rotation.set(0.95, 0, -0.22);
    const phone = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.016), matPhone);
    phone.position.set(0, -0.47, -0.04);
    armR.add(phone);
  } else if (pose === 'eat') {
    armL.rotation.set(0.92, 0, 0.14);
    armR.rotation.set(1.18, 0, -0.16);
  }

  return { g, legL, legR, armL, armR, pose };
}

// Build modern CyberHub café chair (seat top at y=0.45m, flush on plaza floor!)
function makeCafeChair(x: number, z: number, rotY: number) {
  const ch = new THREE.Group();
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.05, 0.44), matChairWood);
  seat.position.y = 0.44;
  ch.add(seat);
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.36, 0.045), matChairWood);
  back.position.set(0, 0.64, 0.20);
  back.rotation.x = -0.10;
  ch.add(back);
  [[-0.19, -0.18], [0.19, -0.18], [-0.19, 0.18], [0.19, 0.18]].forEach(([lx, lz]) => {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.016, 0.44, 6), matChairSteel);
    leg.position.set(lx, 0.22, lz);
    ch.add(leg);
  });
  // Backrest support posts
  [-0.18, 0.18].forEach((bx) => {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.24, 6), matChairSteel);
    post.position.set(bx, 0.56, 0.20);
    ch.add(post);
  });
  ch.position.set(x, 0.24, z);
  ch.rotation.y = rotY;
  npcGroup.add(ch);
}

// Place real food plates, pizza/burgers/salads, coffee mugs & candle on umbrella tabletop (y=0.76m!)
function populateTableFood(tx: number, tz: number, idx: number) {
  const ty = 0.76;
  const g = new THREE.Group();
  g.position.set(tx, ty, tz);
  // Warm glowing center candle lantern
  const cBase = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.09, 10), matCandle);
  cBase.position.y = 0.045;
  g.add(cBase);
  // 2 ceramic plates with food items
  [-0.24, 0.24].forEach((px, side) => {
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.11, 0.024, 14), matPlate);
    plate.position.set(px, 0.012, (side === 0 ? 0.14 : -0.14));
    g.add(plate);
    const mealType = (idx + side) % 3;
    if (mealType === 0) {
      const pizza = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.022, 3), matPizza);
      pizza.position.set(px, 0.032, (side === 0 ? 0.14 : -0.14));
      g.add(pizza);
    } else if (mealType === 1) {
      const burger = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), matBurger);
      burger.scale.set(1.0, 0.65, 1.0);
      burger.position.set(px, 0.048, (side === 0 ? 0.14 : -0.14));
      g.add(burger);
    } else {
      const salad = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), matSalad);
      salad.scale.set(1.15, 0.48, 1.15);
      salad.position.set(px, 0.036, (side === 0 ? 0.14 : -0.14));
      g.add(salad);
    }
    // Coffee mug beside plate
    const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.032, 0.08, 10), matMug);
    mug.position.set(px + (side === 0 ? 0.14 : -0.14), 0.04, (side === 0 ? -0.10 : 0.10));
    g.add(mug);
    const drink = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.030, 0.012, 10), matCoffee);
    drink.position.set(mug.position.x, 0.076, mug.position.z);
    g.add(drink);
  });
  npcGroup.add(g);
}

// Keep walking paths in open promenade lanes completely clear of umbrella tables & chairs!
export const walkPaths: Array<any> = [
  { ax: -0.2, az: 12.6, bx: 22.2, bz: 12.6, y: 0.24 },
  { ax: 0.4, az: -12.8, bx: 21.6, bz: -12.8, y: 0.24 },
  { ax: 0.2, az: -10.5, bx: 0.2, bz: 10.5, y: 0.24 },
  { ax: 21.8, az: -10.5, bx: 21.8, bz: 10.5, y: 0.24 },
  { ax: -55, az: 16.8, bx: 55, bz: 16.8, y: 0.12 },
  { ax: -45, az: 45.2, bx: 45, bz: 45.2, y: 0.12 },
];
for (let i = 0; i < 18; i++) {
  const path = walkPaths[i % walkPaths.length];
  const pose = i % 5 === 0 ? 'call' : (i % 7 === 0 ? 'text' : 'walk');
  const npc = makeNPC(
    npcPalette[i % npcPalette.length],
    skinTone[i % skinTone.length],
    hairTones[i % hairTones.length],
    { seated: false, pose, hasBag: i % 2 === 0 }
  );
  // Stagger evenly along each walkway so zero trios spawn clumped on frame 1!
  const slot = Math.floor(i / walkPaths.length);
  const countOnPath = Math.ceil(18 / walkPaths.length);
  const t0 = THREE.MathUtils.clamp((slot + 0.5) / countOnPath + (i % 2 === 0 ? -0.06 : 0.06), 0.06, 0.94);
  npc.g.position.set(
    THREE.MathUtils.lerp(path.ax, path.bx, t0),
    path.y,
    THREE.MathUtils.lerp(path.az, path.bz, t0)
  );
  npcGroup.add(npc.g);
  npcs.push({ ...npc, path, t: t0, dir: i % 2 === 0 ? 1 : -1, speed: 0.04 + Math.random() * 0.03, phase: Math.random() * 6.28, curYaw: 0, waveTimer: 0, waveCooldown: Math.random() * 5, hx: npc.g.position.x, hz: npc.g.position.z, speedM: 1.55 + Math.random() * 0.85, sidestepSign: i % 2 === 0 ? 1 : -1 });
}

// Spaced outdoor café umbrella tables WITH wooden chairs, food plates, coffee mugs & seated eating guests!
const tableCoords = [
  [-5.2, 6.2], [-5.2, 0.2], [-5.2, -5.8], [-5.2, -11.6],
  [27.2, 6.2], [27.2, 0.2], [27.2, -5.8], [27.2, -11.6],
];
export const tableColliders = tableCoords.map(([tx, tz]) => ({ x: tx, z: tz, r: 1.25 }));
tableCoords.forEach(([tx, tz], idx) => {
  populateTableFood(tx, tz, idx);
  // Place 2 real chairs facing the table (+X and -X sides)
  makeCafeChair(tx - 0.80, tz, -Math.PI / 2);
  makeCafeChair(tx + 0.80, tz, Math.PI / 2);
  // Primary diner seated directly on chair 1 (or both chairs at busy tables!)
  const g1 = makeNPC(
    npcPalette[(idx + 3) % npcPalette.length],
    skinTone[idx % skinTone.length],
    hairTones[idx % hairTones.length],
    { seated: true, pose: idx % 3 === 0 ? 'call' : 'eat' }
  );
  g1.g.position.set(tx - 0.80, 0.24, tz);
  g1.g.rotation.y = -Math.PI / 2;
  npcGroup.add(g1.g);
  diners.push({ ...g1, phase: idx * 1.3 });
  if (idx % 2 === 0) {
    const g2 = makeNPC(
      npcPalette[(idx + 6) % npcPalette.length],
      skinTone[(idx + 1) % skinTone.length],
      hairTones[(idx + 2) % hairTones.length],
      { seated: true, pose: 'eat' }
    );
    g2.g.position.set(tx + 0.80, 0.24, tz);
    g2.g.rotation.y = Math.PI / 2;
    npcGroup.add(g2.g);
    diners.push({ ...g2, phase: idx * 2.1 + 0.7 });
  }
});

// Ordering customers standing at open shop service counters!
const shopQueues = [
  [-8.0, 4.5, Math.PI / 2], [-8.0, -2.5, Math.PI / 2], [30.0, 4.5, -Math.PI / 2],
  [30.0, -9.5, -Math.PI / 2], [-4.5, -14.7, 0], [2.8, -14.7, 0],
];
shopQueues.forEach(([qx, qz, qr], idx) => {
  const cust = makeNPC(npcPalette[(idx + 1) % npcPalette.length], skinTone[idx % skinTone.length], hairTones[idx % hairTones.length], { seated: false, pose: idx % 2 === 0 ? 'text' : 'walk', hasBag: true });
  cust.g.position.set(qx, 0.24, qz);
  cust.g.rotation.y = qr + Math.PI;
  npcGroup.add(cust.g);
});

// Declare clickableMeshes before registering storefront signs or GLB meshes


export const BIRD_COUNT = 24;
export const birdGeo = new THREE.BufferGeometry();
// Low-poly dart body + swept wings (|x| > 0.08 flaps smoothly in vertex shader!)
const bv = new Float32Array([
  // Tapered plump body (top ridge + two angled sides) for a true 3D bird silhouette
  0, 0.04, -0.34,   -0.08, -0.02, 0.08,   0.08, -0.02, 0.08,
  -0.08, -0.02, 0.08,  0, 0.02, 0.28,     0.08, -0.02, 0.08,
  // Fan tail
  -0.05, 0.01, 0.22,  -0.12, 0.00, 0.36,   0.12, 0.00, 0.36,
  -0.05, 0.01, 0.22,   0.12, 0.00, 0.36,   0.05, 0.01, 0.22,
  // Swept left & right flapping wings (|x| > 0.08 flaps smoothly in vertex shader!)
  -0.07, 0.02, -0.10, -0.56, 0.04, 0.08,  -0.07, 0.01, 0.16,
  0.07, 0.02, -0.10,   0.07, 0.01, 0.16,   0.56, 0.04, 0.08,
]);
birdGeo.setAttribute('position', new THREE.BufferAttribute(bv, 3));
export const birdWingData = new Float32Array(BIRD_COUNT * 2);
birdGeo.setAttribute('aWing', new THREE.InstancedBufferAttribute(birdWingData, 2));
birdGeo.computeVertexNormals();
const birdMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.72, side: THREE.DoubleSide });
birdMat.customProgramCacheKey = () => 'tsc-birds-flap-v1';
birdMat.onBeforeCompile = (shader) => {
  shader.uniforms.uTime = livingState.uTime;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec2 aWing;\nuniform float uTime;')
    .replace('#include <begin_vertex>', `#include <begin_vertex>\nfloat wMask = smoothstep(0.08, 0.50, abs(transformed.x));\ntransformed.y += sin(uTime * aWing.x) * aWing.y * wMask;`);
};
export const birdMesh = new THREE.InstancedMesh(birdGeo, birdMat, BIRD_COUNT);
export const birds: Array<any> = [];
export const birdDummy = new THREE.Object3D();
export const birdCol = new THREE.Color();
for (let i = 0; i < BIRD_COUNT; i++) {
  const isPigeon = i < 10;
  const angle = (i / 10) * Math.PI * 2;
  // Keep plaza birds soaring in a calm ring above the CyberHub canopy instead of hovering flat on the stage floor
  const homeX = isPigeon ? (11 + Math.cos(angle) * (10 + (i % 3) * 4)) : ((i - 17) * 14);
  const homeZ = isPigeon ? (-2 + Math.sin(angle) * (8 + (i % 2) * 4)) : ((i % 2 === 0 ? -1 : 1) * 28);
  const baseY = isPigeon ? (11.5 + (i % 4) * 2.2) : (28 + (i % 5) * 9);
  birds.push({
    isPigeon, homeX, homeZ, baseY,
    x: homeX, y: baseY, z: homeZ,
    yaw: Math.random() * Math.PI * 2,
    scared: 0, phase: Math.random() * 6.28,
    orbitR: isPigeon ? (16 + Math.random() * 10) : (26 + Math.random() * 34),
    orbitSpeed: (isPigeon ? 0.34 : 0.16) * (i % 2 === 0 ? 1 : -1),
  });
  birdCol.setHex(isPigeon ? (i % 3 === 0 ? 0xa3b1c2 : (i % 4 === 1 ? 0x6b7280 : 0x526575)) : 0x334155);
  birdMesh.setColorAt(i, birdCol);
}
if (birdMesh.instanceColor) birdMesh.instanceColor.needsUpdate = true;
birdMesh.frustumCulled = false;
scene.add(birdMesh);

// (D2) Pooled Ground Dust Puffs (+1 InstancedMesh, 32 soft radial puffs, 0 per-frame allocations!)
export const DUST_COUNT = 32;
function makeSoftDustTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0.0, 'rgba(214,207,194,0.85)');
  g.addColorStop(0.45, 'rgba(214,207,194,0.38)');
  g.addColorStop(1.0, 'rgba(214,207,194,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
const dustPuffGeo = new THREE.PlaneGeometry(0.75, 0.75);
const dustPuffMat = new THREE.MeshBasicMaterial({
  map: makeSoftDustTexture(), color: 0xffffff, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide,
});
export const dustPuffMesh = new THREE.InstancedMesh(dustPuffGeo, dustPuffMat, DUST_COUNT);
export const dustPool = Array.from({ length: DUST_COUNT }, () => ({ x: 0, y: -99, z: 0, vx: 0, vy: 0, vz: 0, age: 9, life: 0.55, scale: 0.3 }));
dustPuffMesh.frustumCulled = false;
scene.add(dustPuffMesh);
export const fxDummy = new THREE.Object3D();
export function spawnDustBurst(wx: number, wy: number, wz: number, count = 4, power = 1.0) {
  for (let k = 0; k < count; k++) {
    const p = dustPool[livingState.dustIdx % DUST_COUNT];
    livingState.dustIdx++;
    const a = Math.random() * Math.PI * 2;
    p.x = wx + Math.cos(a) * 0.25; p.y = wy + 0.12; p.z = wz + Math.sin(a) * 0.25;
    p.vx = Math.cos(a) * (0.9 + Math.random() * 1.1) * power;
    p.vy = (0.7 + Math.random() * 0.9) * power;
    p.vz = Math.sin(a) * (0.9 + Math.random() * 1.1) * power;
    p.age = 0; p.life = 0.45 + Math.random() * 0.25;
    p.scale = 0.45 + Math.random() * 0.5;
  }
}

// (D2) Pooled Wingtip Contrail Ribbon (+1 InstancedMesh, 48 vapor segments!)
export const TRAIL_COUNT = 48;
const trailGeo = new THREE.PlaneGeometry(0.45, 2.2);
trailGeo.rotateX(-Math.PI / 2);
const trailMat = new THREE.MeshBasicMaterial({
  color: 0xf1f5f9, transparent: true, opacity: 0.46, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
});
export const trailMesh = new THREE.InstancedMesh(trailGeo, trailMat, TRAIL_COUNT);
export const trailPool = Array.from({ length: TRAIL_COUNT }, () => ({ x: 0, y: -999, z: 0, yaw: 0, age: 9, life: 0.9, w: 0.5 }));
trailMesh.frustumCulled = false;
scene.add(trailMesh);

// (C3) Hero Rapid Metro headlight projection beam (+1 flat additive quad attached to metroGroup!)
export const metroBeamGeo = new THREE.PlaneGeometry(8.5, 20.0);
metroBeamGeo.rotateX(-Math.PI / 2);
export const metroBeamMat = new THREE.MeshBasicMaterial({
  map: makeHeadlightConeTex(),
  transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending,
  depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, toneMapped: false,
});
export const metroBeamMesh = new THREE.Mesh(metroBeamGeo, metroBeamMat);
metroBeamMesh.position.set(22, 9.88, 45.2);
metroBeamMesh.rotation.y = Math.PI / 2;
metroGroup.add(metroBeamMesh);
livingState.metroBeamMat = metroBeamMat;
livingState.metroBeamMesh = metroBeamMesh;

let _humanRigsStarted = false;

/**
 * Progressively upgrades the player avatar, 18 Yuka walkers, and seated cafe diners
 * from procedural box primitives to the single-draw-call MIT rigged humanoid GLB.
 * Falls back silently to the existing procedural meshes if the GLB cannot load.
 */
export async function initHumanRigs(): Promise<void> {
  if (_humanRigsStarted) return;
  _humanRigsStarted = true;
  const template = await loadHumanRigTemplate('./assets/human_rig.glb');
  if (!template) return;

  // Player avatar (cyber-teal streetwear + ground shadow casting)
  const playerRig = createHumanRigInstance(
    template,
    pickWardrobePalette(0, 0x0e7490),
    'Idle',
    { castShadow: true },
  );
  player.root.add(playerRig.root);
  player.body.visible = false;
  player.rig = playerRig;

  const hideFallbackLimbs = (group: THREE.Group) => {
    for (const child of group.children) {
      // Preserve the flat contact shadow disc directly on the ground
      if (child instanceof THREE.Mesh && child.geometry === npcShadowGeo) continue;
      child.visible = false;
    }
  };

  // Walking CyberHub pedestrians (pooled 12 Gurugram streetwear materials + desynced phases)
  for (let i = 0; i < npcs.length; i++) {
    const n = npcs[i];
    const rig = createHumanRigInstance(
      template,
      pickWardrobePalette(i + 1, npcPalette[i % npcPalette.length]),
      'Walk',
      { poolIndex: i, phaseSeed: i + 1 },
    );
    hideFallbackLimbs(n.g);
    n.g.add(rig.root);
    n.rig = rig;
  }

  // Seated cafe diners playing the grounded Sit clip (pooled materials + desynced phases)
  for (let i = 0; i < diners.length; i++) {
    const d = diners[i];
    const rig = createHumanRigInstance(
      template,
      pickWardrobePalette(i + 20, npcPalette[(i + 3) % npcPalette.length]),
      'Sit',
      { poolIndex: i + 5, phaseSeed: i + 21 },
    );
    hideFallbackLimbs(d.g);
    d.g.add(rig.root);
    d.rig = rig;
  }
}

let _rocketboxStarted = false;

/**
 * Progressively upgrades player, 18 Yuka walkers, and seated cafe diners to photoreal
 * MIT Microsoft Rocketbox PBR humans (with 25 motion-captured shared clips) once streamed.
 * Keeps human_rig.glb visible until Rocketbox resolves so cold boot stays instant.
 */
export async function initRocketboxHumans(): Promise<void> {
  if (_rocketboxStarted) return;
  _rocketboxStarted = true;
  const lib = await loadRocketboxLibrary();
  if (!lib) return;

  const pickByIdx = (idx: number) => lib.avatars[Math.abs(idx) % lib.avatars.length];
  const clipsFor = (gender: 'male' | 'female') => (gender === 'male' ? lib.maleClips : lib.femaleClips);
  const speedsFor = (gender: 'male' | 'female') => (gender === 'male' ? lib.maleNativeSpeeds : lib.femaleNativeSpeeds);

  // Player avatar -> Male_Adult_01 (or first loaded avatar)
  const pEntry = lib.avatars.find((a) => a.spec.id === 'Male_Adult_01') ?? lib.avatars[0];
  const pRb = createRocketboxInstance(
    pEntry.scene,
    pEntry.spec.gender,
    clipsFor(pEntry.spec.gender),
    'idle_breathe',
    { castShadow: true, nativeSpeeds: speedsFor(pEntry.spec.gender) },
  );
  player.root.add(pRb.root);
  player.body.visible = false;
  if (player.rig) player.rig.root.visible = false;
  player.rbRig = pRb;

  const hideFallback = (group: THREE.Group) => {
    for (const child of group.children) {
      if (child instanceof THREE.Mesh && child.geometry === npcShadowGeo) continue;
      child.visible = false;
    }
  };

  // Walking CyberHub pedestrians across all 5 diverse male/female corporate & casual avatars
  for (let i = 0; i < npcs.length; i++) {
    const n = npcs[i];
    const entry = pickByIdx(i + 1);
    const rb = createRocketboxInstance(
      entry.scene,
      entry.spec.gender,
      clipsFor(entry.spec.gender),
      'walk',
      { phaseSeed: i + 3, nativeSpeeds: speedsFor(entry.spec.gender) },
    );
    hideFallback(n.g);
    if (n.rig) n.rig.root.visible = false;
    n.g.add(rb.root);
    n.rbRig = rb;
  }

  // Seated cafe diners playing real motion-captured sit_table_idle / sit_chair_idle clips
  for (let i = 0; i < diners.length; i++) {
    const d = diners[i];
    const entry = pickByIdx(i + 2);
    const init = resolveRocketboxClip({ speedMs: 0, seated: true, pose: d.pose });
    const rb = createRocketboxInstance(
      entry.scene,
      entry.spec.gender,
      clipsFor(entry.spec.gender),
      init.clip,
      { phaseSeed: i + 17, nativeSpeeds: speedsFor(entry.spec.gender) },
    );
    hideFallback(d.g);
    if (d.rig) d.rig.root.visible = false;
    d.g.add(rb.root);
    d.rbRig = rb;
  }
}
