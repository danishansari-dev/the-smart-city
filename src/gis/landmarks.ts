import * as THREE from 'three';
import {
  clickableMeshes, gisLandmarkProxies, gisState, runtime, state, teleports,
} from '../state/appState';
import { camera, renderer } from '../scene/renderer';
import { player } from '../living/npcs';
import { plane } from '../player/planeController';
import { togglePlaneMode } from '../ui/hud';
import { PLANE_FLIGHT } from '../player/planeFlightMath';
import {
  type BuildingMetaRow,
  GURUGRAM_STYLE_LABELS,
  formatHeightSource,
  normalizeFeatureId,
} from './buildingMeta';

const raycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2();

// Curated real-world DLF Cyber City & CyberHub directory (public highlights!)
export const BUILDING_DIRECTORY: Record<string, any> = {
  Gateway: {
    title: 'DLF Gateway Tower',
    sub: 'Iconic Ship-Bow Landmark · NH-48 Edge',
    meta: ['Architect: Hafeez Contractor', 'Lozenge Glass + Granite'],
    desc: 'Signature curved "Titanic/sail" corporate tower marking the entrance to DLF Cyber City from NH-48.',
    secLabel: 'Profile & Occupants',
    tenants: ['Corporate Headquarters', 'Administrative Offices', 'Global Business Suites', 'Financial & Advisory Firms'],
    visit: { pos: [-38, 0.05, 10.0], yaw: -0.28, pitch: 0.26 },
  },
  Bldg_10A: {
    title: 'DLF Building 10 (Towers A–C)',
    sub: 'Grade-A Integrated Office Complex',
    meta: ['Multi-Block Campus', 'Silver ACP + Blue Glass'],
    desc: 'Expansive multi-tower commercial complex directly behind CyberHub with large contiguous floor plates.',
    secLabel: 'Companies & Workspaces',
    tenants: ['Corporate Edge (Tower A)', 'Multinational Tech Firms', 'Consulting Practices', 'Renewable & Infra Offices'],
    visit: { pos: [12, 0.05, -30.0], yaw: 0, pitch: 0.20 },
  },
  Bldg_10B: {
    title: 'DLF Building 10B',
    sub: 'Cyber City Core Skyline Tower',
    meta: ['IT / ITeS Corporate Hub', 'Teal Curtain Wall + Violet LED'],
    desc: 'High-rise tower in the Building 10 complex overlooking the DLF CyberHub amphitheater plaza.',
    secLabel: 'Companies & Workspaces',
    tenants: ['Global Technology GCCs', 'Enterprise Consulting', 'Managed Workspaces', 'Energy & Infrastructure Firms'],
    visit: { pos: [40, 0.05, -28.0], yaw: 0, pitch: 0.22 },
  },
  Bldg_9: {
    title: 'DLF Building 9 (9A & 9B)',
    sub: 'Twin Mirror-Image Glass Towers',
    meta: ['G + 15/16 Floors', 'Central Reflecting Pool'],
    desc: 'Matched pair of blue-silver reflective glass towers linked by a circular pathway and glowing water body.',
    secLabel: 'Companies & Workspaces',
    tenants: ['Software Services Firms', 'Digital Tech Providers', 'Financial Shared Services', 'Management & Analytics'],
    visit: { pos: [-52, 0.05, -33.0], yaw: Math.PI / 2, pitch: 0.20 },
  },
  CyberGreen: {
    title: 'DLF Cyber Greens (Towers A–E)',
    sub: 'LEED Platinum Campus · Mohit Gujral',
    meta: ['10–18 Storeys', 'Stone Fins + Green Podiums'],
    desc: 'Campus-style IT/ITeS complex combining warm earthy stone facades with landscaped courtyards.',
    secLabel: 'Key Occupants & Sectors',
    tenants: ['Freecharge Payment Tech', 'Samsung C&T', 'Telecom Enterprises', 'Engineering Consultancies'],
    visit: { pos: [52, 0.05, 10.0], yaw: -1.1, pitch: 0.16 },
  },
  Infinity: {
    title: 'Infinity Tower (A, B, C) & DLF Forum',
    sub: 'High-Density Corporate Block · Hafeez Contractor',
    meta: ['10–12 Storeys', 'Light-Blue Ribbon Glazing'],
    desc: 'Interconnected corporate blocks offering massive contiguous floor plates and startup co-working hubs.',
    secLabel: 'Companies & Workspaces',
    tenants: ['WeWork DLF Forum', 'IT & SaaS Companies', 'Digital Agencies', 'Logistics & Sourcing'],
    visit: { pos: [-4, 0.05, -52.0], yaw: 0, pitch: 0.18 },
  },
  CyberHub: {
    title: 'DLF CyberHub',
    sub: 'Open-Air Dining, Retail & Amphitheater',
    meta: ['Brick, Steel & Timber', 'Warm Bistro Lighting'],
    desc: 'Gurugram’s iconic semi-open-air social destination featuring staggered storefronts, live-event amphitheater, and retail.',
    secLabel: 'Popular Restaurants, Cafés & Brands',
    tenants: ['Cyber Hub Social', 'The Drunken Botanist', 'Diablo', 'P.F. Chang’s', 'Viet:Nom', 'Burma Burma', 'SodaBottleOpenerWala', 'Dhaba Estd 1986', 'PAUL', 'Big Chill Cakery', 'Bira 91 Taproom', 'Wagamama', 'Uniqlo', 'Decathlon', 'Marks & Spencer', 'Crossword', 'Smaaash'],
    visit: { pos: [11, 0.24, 15.2], yaw: 0, pitch: -0.04 },
  },
  Metro: {
    title: 'DLF Cyber City Rapid Metro',
    sub: 'Elevated Corridor & Skywalk Station',
    meta: ['Rapid Metro Gurugram', 'Direct CyberHub Skywalk'],
    desc: 'Elevated concrete viaduct and curved glass station connecting NH-48 commuters directly into DLF CyberHub.',
    secLabel: 'Transit Highlights',
    tenants: ['Rapid Metro Line', 'CyberHub Skywalk Bridge', 'Elevator Landing', 'NH-48 Access'],
    visit: { pos: [33.2, 0.20, 16.9], yaw: Math.PI, pitch: 0.16 },
  },
};

// Dedicated shop details map so clicking ANY storefront sign opens that exact brand card!
export const SHOP_DIRECTORY: Record<string, any> = {
  'SOCIAL': { sub: 'Cafe & Bar · West Wing', meta: ['● OPEN', 'Live Music & Work Cafe'], desc: 'Cyber Hub Social — iconic collaborative workspace-cum-bar known for comfort food, cocktails & lively evenings.', tenants: ['Burgers & Bowls', 'Signature Cocktails', 'Work-Friendly Patio', 'West Wing · Ground Floor'], visit: { pos: [-1.8, 0.24, 4.5], yaw: Math.PI / 2, pitch: -0.02 } },
  'DRUNKEN BOTANIST': { sub: 'Microbrewery · West Wing', meta: ['● OPEN', 'Craft Beer & Multi-Cuisine'], desc: 'Garden-themed microbrewery serving botanical cocktails, craft beers & global plates.', tenants: ['Craft Beers', 'Botanical Cocktails', 'Global Kitchen', 'West Wing · Ground Floor'], visit: { pos: [-1.8, 0.24, -2.5], yaw: Math.PI / 2, pitch: -0.02 } },
  'BURMA BURMA': { sub: 'Specialty Dining · West Wing', meta: ['● OPEN', 'Authentic Burmese'], desc: 'Vegetarian Burmese dining famous for Khao Suey, tea leaf salad & artisanal teas.', tenants: ['Khao Suey', 'Tea Room', 'Burmese Desserts', 'West Wing · Ground Floor'], visit: { pos: [-1.8, 0.24, -9.5], yaw: Math.PI / 2, pitch: -0.02 } },
  'PAUL BAKERY': { sub: 'French Bakery & Cafe · West Wing', meta: ['● OPEN · 24×7', 'Artisanal Pastries'], desc: 'Classic French boulangerie offering fresh croissants, breads, coffee & all-day dining.', tenants: ['Croissants', 'Specialty Coffee', 'Fresh Breads', 'West Wing · Corner Bay'], visit: { pos: [-1.8, 0.24, -14.0], yaw: Math.PI / 2 + 0.3, pitch: -0.02 } },
  'DIABLO': { sub: 'Mediterranean Rooftop & Bar · East Wing', meta: ['● OPEN', 'Cocktails & Dining'], desc: 'Upscale Mediterranean restaurant & bar featuring bold decor and signature cocktails.', tenants: ['Mediterranean Grill', 'Craft Cocktails', 'Outdoor Terrace', 'East Wing · Ground Floor'], visit: { pos: [23.8, 0.24, 4.5], yaw: -Math.PI / 2, pitch: -0.02 } },
  "P.F. CHANG'S": { sub: 'Asian Fine Dining · East Wing', meta: ['● OPEN', 'Wok & Sushi'], desc: 'Globally renowned Asian bistro known for Dynamite Shrimp and hand-crafted wok dishes.', tenants: ['Dynamite Shrimp', 'Wok Specials', 'Asian Grill', 'East Wing · Ground Floor'], visit: { pos: [23.8, 0.24, -2.5], yaw: -Math.PI / 2, pitch: -0.02 } },
  'BIRA 91 TAPROOM': { sub: 'Taproom & Brewpub · East Wing', meta: ['● LIVE MUSIC', 'Craft Taproom'], desc: 'Fresh experimental brews on tap paired with global comfort food & live sessions.', tenants: ['Fresh Craft Taps', 'Taproom Kitchen', 'Live Events', 'East Wing · Ground Floor'], visit: { pos: [23.8, 0.24, -9.5], yaw: -Math.PI / 2, pitch: -0.02 } },
  'WAGAMAMA': { sub: 'Japanese-Inspired Diner · East Wing', meta: ['● OPEN', 'Ramen & Curries'], desc: 'Modern Asian diner serving hot ramen bowls, katsu curries & teppanyaki.', tenants: ['Ramen Bowls', 'Katsu Curry', 'Teppanyaki', 'East Wing · Ground Floor'], visit: { pos: [23.8, 0.24, -14.0], yaw: -Math.PI / 2 - 0.3, pitch: -0.02 } },
  'UNIQLO': { sub: 'Apparel Anchor Store · North Mall', meta: ['● OPEN', 'Retail Fashion'], desc: 'Flagship Japanese casualwear store featuring LifeWear essentials across spacious displays.', tenants: ['Men & Women Apparel', 'LifeWear Essentials', 'Seasonal Collections', 'North Mall · Flagship'], visit: { pos: [-4.5, 0.24, -10.5], yaw: 0, pitch: -0.02 } },
  'DECATHLON': { sub: 'Sports & Outdoor Retail · North Mall', meta: ['● OPEN', 'Sports Gear'], desc: 'Sports equipment, running shoes, cycling & outdoor adventure gear.', tenants: ['Running & Fitness', 'Trekking Gear', 'Team Sports', 'North Mall · Flagship'], visit: { pos: [2.8, 0.24, -10.5], yaw: 0, pitch: -0.02 } },
  'BIG CHILL': { sub: 'Bakery & Desserts · North Mall', meta: ['● OPEN', 'Cakes & Pies'], desc: 'Beloved NCR cakery famous for cheesecakes, banoffee pie & decadent brownies.', tenants: ['Cheesecakes', 'Banoffee Pie', 'Brownies & Shakes', 'North Mall · Ground Floor'], visit: { pos: [19.2, 0.24, -10.5], yaw: 0, pitch: -0.02 } },
  'SMAAASH': { sub: 'Gaming & Entertainment · North Mall', meta: ['● OPEN', 'VR & Arcade'], desc: 'High-energy entertainment arena with VR games, bowling, arcades & sports bar.', tenants: ['VR Experiences', 'Bowling Alley', 'Arcade Arena', 'North Mall · Flagship'], visit: { pos: [26.5, 0.24, -10.5], yaw: 0, pitch: -0.02 } },
};

export function resolveBuildingInfo(name: string): any {
  if (!name) return null;
  if (name.startsWith('CH_BrandSign_') || name.startsWith('CH_Storefront_')) {
    const key = name.replace(/^CH_(BrandSign|Storefront)_/, '');
    const s = SHOP_DIRECTORY[key];
    if (s) return { title: key, sub: s.sub, meta: s.meta, desc: s.desc, secLabel: 'Highlights', tenants: s.tenants, visit: s.visit };
  }
  if (name.startsWith('Gateway_')) return BUILDING_DIRECTORY.Gateway;
  if (name.startsWith('Bldg_10A') || name.startsWith('Bldg_10C')) return BUILDING_DIRECTORY.Bldg_10A;
  if (name.startsWith('Bldg_10B')) return BUILDING_DIRECTORY.Bldg_10B;
  if (name.startsWith('Bldg_9') || name.startsWith('Bldg9_')) return BUILDING_DIRECTORY.Bldg_9;
  if (name.startsWith('CyberGreen_')) return BUILDING_DIRECTORY.CyberGreen;
  if (name.startsWith('Infinity_')) return BUILDING_DIRECTORY.Infinity;
  if (name.startsWith('CH_') || name.startsWith('Amphi_')) return BUILDING_DIRECTORY.CyberHub;
  if (name.startsWith('Station_') || name.startsWith('Skywalk_') || name.startsWith('Metro')) return BUILDING_DIRECTORY.Metro;
  return null;
}

const infoCard = document.getElementById('info-card')!;
const infoVisitBtn = document.getElementById('info-visit')!;
const infoNoteEl = document.getElementById('info-note')!;
let activeVisitTarget: any = null;
let activeFlyTarget: any = null;
export function openInfoCard(info: any) {
  if (!info) return;
  document.getElementById('info-title')!.textContent = info.title;
  document.getElementById('info-sub')!.textContent = info.sub;
  document.getElementById('info-desc')!.textContent = info.desc;
  document.getElementById('info-sec-label')!.textContent = info.secLabel;
  document.getElementById('info-meta')!.replaceChildren(...info.meta.map((m: any) => {
    const s = document.createElement('span'); s.className = 'info-chip'; s.textContent = m; return s;
  }));
  document.getElementById('info-list')!.replaceChildren(...info.tenants.map((t: any) => {
    const s = document.createElement('span'); s.className = 'tenant-tag'; s.textContent = t; return s;
  }));
  infoNoteEl.textContent = info.note || 'Community directory highlights — open a PR on GitHub to keep adding verified offices & shops.';
  activeVisitTarget = info.visit || null;
  activeFlyTarget = info.fly || null;
  infoVisitBtn.textContent = activeFlyTarget ? 'Fly Over' : 'Visit Spot';
  // Dynamic offset cleanly in top-right since top teleport buttons were removed for a distraction-free skyline view
  const hudTopEl = document.querySelector('.hud-top .teleports');
  infoCard.style.top = hudTopEl && hudTopEl.getBoundingClientRect().height > 0
    ? `${Math.max(64, Math.ceil(hudTopEl.getBoundingClientRect().bottom + 10))}px`
    : '14px';
  infoCard.classList.add('open');
}
export function flyToLandmark(fly: any) {
  if (!fly) return;
  if (!state.planeMode) togglePlaneMode();
  // Rule-of-thirds cinematic drone/chase offset: sign stays 100% clear in center-left frame!
  if (fly.signPos && fly.signFwd) {
    const signRight = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), fly.signFwd).normalize();
    const vd = fly.viewDist || 56;
    const jetPos = fly.signPos.clone()
      .addScaledVector(fly.signFwd, Math.max(vd - 12.0, 28.0))
      .addScaledVector(signRight, 16.5)
      .add(new THREE.Vector3(0, 5.8, 0));
    jetPos.y = Math.max(20, jetPos.y);
    state.pos.copy(jetPos);
    const target = fly.signPos.clone().addScaledVector(signRight, 2.5);
    const vx = target.x - state.pos.x;
    const vz = target.z - state.pos.z;
    const vy = target.y - state.pos.y;
    state.yaw = Math.atan2(-vx, -vz);
    state.charYaw = state.yaw + 0.24;
    state.pitch = THREE.MathUtils.clamp(Math.atan2(vy, Math.hypot(vx, vz)), -0.45, 0.30);
  } else {
    const dxL = fly.camPos.x - fly.lookAt.x;
    const dzL = fly.camPos.z - fly.lookAt.z;
    const lenL = Math.hypot(dxL, dzL) || 1;
    const sideX = -dzL / lenL, sideZ = dxL / lenL;
    state.pos.set(fly.camPos.x + sideX * 14.0, Math.max(24, fly.camPos.y + 7.5), fly.camPos.z + sideZ * 14.0);
    const vx = fly.lookAt.x - state.pos.x;
    const vz = fly.lookAt.z - state.pos.z;
    const vy = fly.lookAt.y - state.pos.y;
    state.yaw = Math.atan2(-vx, -vz);
    state.charYaw = state.yaw + 0.18;
    state.pitch = THREE.MathUtils.clamp(Math.atan2(vy, Math.hypot(vx, vz)), -0.55, 0.35);
  }
  state.planeThrottle = 0;
  state.planeSpeed = 0;
  state.planePitch = 0;
  state.planeBank = 0;
  state.planeYawRate = 0;
  state.planeClimbRate = 0;
  state.targetYaw = state.yaw;
  state.targetPitch = state.pitch;
  state.velX = 0;
  state.velY = 0;
  state.velZ = 0;
  runtime.snapCamNextFrame = true;
}
let highlightBox: THREE.LineSegments | null = null;

/**
 * Displays a crisp glowing cyan wireframe box around the inspected/searched GIS building
 * so users immediately spot the exact selected structure from street or sky view.
 */
export function highlightGisBuilding(
  tileId: string,
  row: BuildingMetaRow,
): { centerWorld: THREE.Vector3; lookLocal: THREE.Vector3 } | null {
  if (!gisState.root) return null;
  const tile = gisState.tiles.find((t: any) => t.id === tileId);
  if (!tile) return null;

  if (!highlightBox) {
    const geo = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
    const mat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.95,
      depthTest: true,
      toneMapped: false,
    });
    highlightBox = new THREE.LineSegments(geo, mat);
    highlightBox.name = 'GIS_BuildingHighlight';
    highlightBox.renderOrder = 10;
    gisState.root.add(highlightBox);
  }

  const lx = tile.dx + row.c[0];
  const ly = row.c[1];
  const lz = -tile.dy + row.c[2];
  highlightBox.position.set(lx, ly, lz);
  highlightBox.scale.set(
    Math.max(2, row.half[0] * 2 + 1.4),
    Math.max(2, row.half[1] * 2 + 1.4),
    Math.max(2, row.half[2] * 2 + 1.4),
  );
  highlightBox.visible = true;

  const lookLocal = new THREE.Vector3(lx, Math.max(6, row.h * 0.55), lz);
  const centerWorld = lookLocal.clone().applyMatrix4(gisState.root.matrixWorld);
  return { centerWorld, lookLocal };
}

/**
 * Clears any active 3D building selection wireframe highlight.
 */
export function clearBuildingHighlight(): void {
  if (highlightBox) highlightBox.visible = false;
}

/**
 * Opens the building inspector drawer for a specific tile feature row and highlights it in 3D.
 */
export function openGisBuildingCard(tileId: string, fid: number, row: BuildingMetaRow): void {
  const styleLabel = GURUGRAM_STYLE_LABELS[row.s] || 'Building';
  const pos = highlightGisBuilding(tileId, row);
  let flyTarget: any = null;
  if (pos && gisState.root) {
    const dist = Math.max(58, Math.max(row.half[0], row.half[2]) * 2.4 + 34);
    const camLocal = pos.lookLocal.clone().add(new THREE.Vector3(dist * 0.72, Math.max(28, row.h * 0.75), dist * 0.72));
    flyTarget = {
      camPos: camLocal.applyMatrix4(gisState.root.matrixWorld),
      lookAt: pos.centerWorld,
      signPos: null,
      signFwd: null,
      viewDist: dist,
    };
  }
  openInfoCard({
    title: row.n || `${styleLabel} · #${fid}`,
    sub: `${styleLabel} · ${tileId}`,
    meta: [
      `${row.h.toFixed(1)} m (${formatHeightSource(row.hs)})`,
      `${row.f} ${row.f === 1 ? 'floor' : 'floors'}`,
      `${Math.round(row.a).toLocaleString()} m²`,
    ],
    desc: row.n
      ? `Real-world building in the 12 km² Gurugram digital twin corridor (style zone: ${styleLabel}).`
      : `Extruded Overture/OSM building footprint classified under Gurugram's ${styleLabel} architectural zone.`,
    secLabel: 'Feature Identity (Step 1)',
    tenants: [
      `GERS: ${row.gers.slice(0, 18)}…`,
      `FID: ${fid}`,
      `Tile: ${tileId}`,
      ...(row.cls ? [`Class: ${row.cls}`] : []),
      `Height: ${row.hs}`,
    ],
    note: 'ODbL 1.0 · OpenStreetMap · Overture Maps Foundation · Google Open Buildings 2.5D (2023)',
    fly: flyTarget,
  });
}

document.getElementById('info-close')!.addEventListener('click', (e) => {
  infoCard.classList.remove('open');
  clearBuildingHighlight();
  (e.currentTarget as HTMLElement | null)?.blur();
});
infoVisitBtn.addEventListener('click', (e) => {
  (e.currentTarget as HTMLElement | null)?.blur();
  if (activeFlyTarget) { flyToLandmark(activeFlyTarget); return; }
  if (!activeVisitTarget) return;
  if (state.planeMode) togglePlaneMode();
  state.pos.set(activeVisitTarget.pos[0], activeVisitTarget.pos[1], activeVisitTarget.pos[2]);
  state.yaw = activeVisitTarget.yaw;
  state.targetYaw = activeVisitTarget.yaw;
  state.charYaw = activeVisitTarget.yaw;
  state.pitch = activeVisitTarget.pitch;
  state.targetPitch = activeVisitTarget.pitch;
  state.velX = 0;
  state.velY = 0;
  state.velZ = 0;
  runtime.snapCamNextFrame = true;
});
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape') {
    infoCard.classList.remove('open');
    const lmMenu = document.getElementById('lm-menu');
    if (lmMenu) lmMenu.classList.remove('open');
  }
});

renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
renderer.domElement.addEventListener('mousedown', (e) => {
  if (e.button !== 0 && e.button !== 2) return;
  runtime.dragging = true;
  runtime.dragButton = e.button;
  runtime.downX = e.clientX;
  runtime.downY = e.clientY;
  runtime.lastX = e.clientX;
  runtime.lastY = e.clientY;
});
renderer.domElement.addEventListener('dblclick', () => {
  if (document.pointerLockElement === renderer.domElement) {
    document.exitPointerLock?.();
  } else {
    renderer.domElement.requestPointerLock?.();
  }
});
const lmHitTmp = new THREE.Vector3();
window.addEventListener('mouseup', (e) => {
  if (runtime.dragging && runtime.dragButton === 0 && Math.hypot(e.clientX - runtime.downX, e.clientY - runtime.downY) < 6 && document.pointerLockElement !== renderer.domElement) {
    pointerNDC.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointerNDC.y = -(e.clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(pointerNDC, camera);
    let bestDist = Infinity;
    let bestInfo = null;
    const hits = raycaster.intersectObjects(clickableMeshes, false);
    for (const h of hits) {
      const info = resolveBuildingInfo(h.object.name);
      if (info) { bestDist = h.distance; bestInfo = info; break; }
    }
    // Zero-overhead Box3 proxy picking across 3x3 ring & standalone hero towers
    for (const px of gisLandmarkProxies as any[]) {
      if (px.worldBox.containsPoint(camera.position)) continue;
      if (raycaster.ray.intersectBox(px.worldBox, lmHitTmp)) {
        const d = camera.position.distanceTo(lmHitTmp);
        if (d < bestDist) { bestDist = d; bestInfo = px.info; }
      }
    }
    if (bestInfo) {
      clearBuildingHighlight();
      openInfoCard(bestInfo);
    } else if (gisState.buildingMeshes.length > 0) {
      // Step 1: Raycast any of the 11,533 streamed GIS buildings via _feature_id_0!
      const bHits = raycaster.intersectObjects(gisState.buildingMeshes, false);
      for (const bh of bHits) {
        if (!bh.face) continue;
        const mesh = bh.object as THREE.Mesh;
        const tileId = mesh.userData?.tileId as string | undefined;
        if (!tileId) continue;
        const attr = mesh.geometry.getAttribute('_feature_id_0') || mesh.geometry.getAttribute('_FEATURE_ID_0');
        if (!attr) continue;
        const fid = normalizeFeatureId(attr.getX(bh.face.a));
        if (fid < 0) continue;
        const row = gisState.metaByTile.get(tileId)?.[fid];
        if (row) {
          openGisBuildingCard(tileId, fid, row);
          break;
        }
      }
    }
  }
  runtime.dragging = false;
});
const applyLookDelta = (dx: number, dy: number, sensYaw: number, sensPitch: number) => {
  if (state.driveMode) {
    state.driveYawOffset -= dx * sensYaw;
    state.drivePitchOffset = THREE.MathUtils.clamp(state.drivePitchOffset + dy * sensPitch, -0.35, 0.55);
    state.driveCamIdleSec = 0;
  } else {
    state.targetYaw -= dx * sensYaw;
    state.targetPitch = THREE.MathUtils.clamp(state.targetPitch - dy * sensPitch, -0.88, 0.68);
    state.mouseIdleSec = 0;
  }
};
window.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement === renderer.domElement) {
    applyLookDelta(e.movementX, e.movementY, 0.0024, 0.0020);
  } else if (runtime.dragging) {
    const dx = e.clientX - runtime.lastX;
    const dy = e.clientY - runtime.lastY;
    runtime.lastX = e.clientX;
    runtime.lastY = e.clientY;
    applyLookDelta(dx, dy, 0.0046, 0.0038);
  }
});
renderer.domElement.addEventListener('wheel', (e) => {
  if (state.planeMode) {
    // Persistent cruise throttle capped calmly at PLANE_FLIGHT.maxThrottle (36 m/s ≈ 130 km/h)
    state.planeThrottle = THREE.MathUtils.clamp((state.planeThrottle || 0) * Math.exp(-e.deltaY * 0.0020), 0, PLANE_FLIGHT.maxThrottle);
    if (state.planeThrottle < 3 && e.deltaY > 0) state.planeThrottle = 0;
    if (state.planeThrottle === 0 && e.deltaY < 0) state.planeThrottle = 8;
  } else {
    state.camDist = THREE.MathUtils.clamp(state.camDist + e.deltaY * 0.006, 2.2, 14.0);
  }
}, { passive: true });
