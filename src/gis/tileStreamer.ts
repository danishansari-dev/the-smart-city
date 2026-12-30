import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  ENABLE_GIS, GIS_MODE, TILE_BASE, envScatterRefs, gisLandmarkProxies, gisState,
  livingState, runtime, timeOrder,
} from '../state/appState';
import { camera, scene } from '../scene/renderer';
import { TIME_MODES, applyTimeMode } from '../scene/themes';
import {
  attachFoliageWindShader, makeRapidMetroLiveryAtlas, makeSoftDotTex, makeTaperedTrailTex, remapBoxGeoToAtlas,
} from '../scene/shaders';
import {
  appendBoxToArrays, buildLandmarkSignAtlas, getGisMatBundle, makeRadialGlowTex,
} from './gisMaterials';
import { flyToLandmark, openInfoCard } from './landmarks';
import { initGisTrafficStreams } from './gisTraffic';
import { initGisRoadDetails } from './gisRoads';
import { isGisBuildingMaterial } from './buildingMeta';
import { registerCullSet } from './instanceCull';

const gisTmpCam = new THREE.Vector3();
const metaInFlight = new Set<string>();

/**
 * Lazy-loads compact per-tile building metadata (`meta/{tileId}.json`) once per tile
 * so raycasting `_feature_id_0` reveals real GERS ID, name, style zone, floors, and height provenance.
 */
function ensureTileMeta(tileId: string): void {
  if (gisState.metaByTile.has(tileId) || metaInFlight.has(tileId)) return;
  metaInFlight.add(tileId);
  fetch(`${TILE_BASE}meta/${tileId}.json`)
    .then((r) => (r.ok ? r.json() : null))
    .then((rows) => {
      if (Array.isArray(rows)) gisState.metaByTile.set(tileId, rows);
    })
    .catch((err) => {
      console.warn('[GIS] Meta load skipped:', tileId, err);
    })
    .finally(() => {
      metaInFlight.delete(tileId);
    });
}

export function disposeTileGroup(grp: THREE.Object3D) {
  if (!grp) return;
  grp.traverse((obj: any) => {
    if (obj.isMesh) {
      if (obj.userData?.isGisBuilding) {
        const idx = gisState.buildingMeshes.indexOf(obj);
        if (idx !== -1) gisState.buildingMeshes.splice(idx, 1);
      }
      obj.geometry?.dispose?.();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((m: any) => { if (m && !m.userData?.sharedGis) m.dispose?.(); });
    }
  });
  grp.parent?.remove(grp);
}

export function tickGisStreaming() {
  if (!ENABLE_GIS || !gisState.root || !gisState.loader || gisState.tiles.length === 0) return;
  gisState.root.worldToLocal(gisTmpCam.copy(camera.position));

  const PROMOTE_L1 = 650;
  const DEMOTE_L2 = 850;
  const UNLOAD_DIST = 2800;
  const MAX_CONCURRENT = 3;
  const now = performance.now();

  const pending = [];
  let l1 = 0, l2 = 0;

  for (const t of gisState.tiles) {
    const cx = Math.max(t.minX, Math.min(gisTmpCam.x, t.maxX));
    const cz = Math.max(t.minZ, Math.min(gisTmpCam.z, t.maxZ));
    const dist = Math.hypot(gisTmpCam.x - cx, gisTmpCam.z - cz);
    t.edgeDist = dist;

    // Unload far tiles & release GPU memory cleanly
    if (dist >= UNLOAD_DIST) {
      if (t.lod1Group) { disposeTileGroup(t.lod1Group); t.lod1Group = null; }
      if (t.lod2Group) { disposeTileGroup(t.lod2Group); t.lod2Group = null; }
      t.activeLod = 0;
      continue;
    }

    let desired = t.activeLod || 2;
    if (GIS_MODE === 'lod1') desired = 1;
    else if (GIS_MODE === 'lod2') desired = 2;
    else {
      if (dist <= PROMOTE_L1) desired = 1;
      else if (dist >= DEMOTE_L2) desired = 2;
    }

    // Atomic visibility switch if requested LOD is already loaded
    if (desired === 1 && t.lod1Group) {
      t.lod1Group.visible = true;
      if (t.lod2Group) t.lod2Group.visible = false;
      t.activeLod = 1;
    } else if (desired === 2 && t.lod2Group) {
      t.lod2Group.visible = true;
      if (t.lod1Group) t.lod1Group.visible = false;
      t.activeLod = 2;
    } else if (!t.loading && now >= (t.retryAfter || 0)) {
      pending.push({ tile: t, targetLod: desired, dist });
    }

    if (t.activeLod === 1) l1++;
    else if (t.activeLod === 2) l2++;
  }

  // Nearest-first concurrent fetch queue
  pending.sort((a, b) => a.dist - b.dist);
  gisState.pendingCount = pending.length + gisState.inFlight;
  gisState.l1Count = l1;
  gisState.l2Count = l2;

  for (const job of pending) {
    if (gisState.inFlight >= MAX_CONCURRENT) break;
    const { tile, targetLod } = job;
    const uri = targetLod === 1 ? tile.lod1Uri : tile.lod2Uri;
    if (!uri) continue;
    tile.loading = true;
    gisState.inFlight++;
    gisState.loader.load(
      uri,
      (gltf: any) => {
        gisState.inFlight--;
        tile.loading = false;
        const grp = gltf.scene;
        grp.name = `GIS_${tile.id}_L${targetLod}`;
        grp.position.set(tile.dx, 0, -tile.dy);
        const gisMats = getGisMatBundle();
        grp.traverse((obj: any) => {
          if (obj.isMesh) {
            const origName = obj.material?.name || '';
            if (gisMats[origName]) {
              obj.material = gisMats[origName];
            }
            if (isGisBuildingMaterial(origName)) {
              obj.userData.tileId = tile.id;
              obj.userData.isGisBuilding = true;
              gisState.buildingMeshes.push(obj);
            }
            obj.castShadow = false;
            obj.receiveShadow = false;
            obj.frustumCulled = true;
            // GIS tile geometry is static; freeze local matrix recomputation per frame
            obj.matrixAutoUpdate = false;
            obj.updateMatrix();
          }
        });
        ensureTileMeta(tile.id);
        gisState.root!.add(grp);
        if (targetLod === 1) {
          if (tile.lod1Group) disposeTileGroup(tile.lod1Group);
          tile.lod1Group = grp;
          // Zero-blink atomic swap: hide LOD2 only after LOD1 is mounted!
          grp.visible = true;
          if (tile.lod2Group) tile.lod2Group.visible = false;
          tile.activeLod = 1;
        } else {
          if (tile.lod2Group) disposeTileGroup(tile.lod2Group);
          tile.lod2Group = grp;
          grp.visible = tile.activeLod !== 1;
          if (tile.activeLod !== 1) tile.activeLod = 2;
        }
      },
      undefined,
      (err: any) => {
        gisState.inFlight--;
        tile.loading = false;
        tile.retryAfter = performance.now() + 8000;
        console.warn('[GIS] Tile load failed (will retry):', tile.id, targetLod, err);
      }
    );
  }
}

// Optional OGC 3D Tiles 1.1 distance-LOD streamer (?gis=1 | ?gis=lod1 | ?gis=lod2 | ?tileBase=...)
export function initGisStreamer(onLandmarksLoaded: (lmJson: any) => void): void {
  if (!ENABLE_GIS) return;
  (async () => {
    try {
      const [{ MeshoptDecoder }, origin, tileset] = await Promise.all([
        import('three/addons/libs/meshopt_decoder.module.js'),
        fetch('data/world_origin.json').then((r) => r.json()),
        fetch(`${TILE_BASE}tileset.json`).then((r) => r.json()),
      ]);
      await MeshoptDecoder.ready;
      const gisLoader = new GLTFLoader();
      gisLoader.setMeshoptDecoder(MeshoptDecoder);

      const [tx, tz] = origin.gis_to_hero_transform.translate_three_xz;
      const yawRad = THREE.MathUtils.degToRad(origin.gis_to_hero_transform.yaw_deg_ccw);
      const gisRoot = new THREE.Group();
      gisRoot.name = 'GIS_Root';
      gisRoot.position.set(tx, 0, tz);
      gisRoot.rotation.y = yawRad;
      scene.add(gisRoot);

      gisState.root = gisRoot;
      gisState.loader = gisLoader;
      gisState.tiles = (tileset.root?.children || []).map((node: any) => {
        const dx = node.transform?.[12] ?? 0;
        const dy = node.transform?.[13] ?? 0;
        const tid = node.extras?.tile_id || 'tile';
        return {
          id: tid,
          dx,
          dy,
          minX: dx,
          maxX: dx + 1000,
          minZ: -dy - 1000,
          maxZ: -dy,
          lod2Uri: node.content?.uri ? `${TILE_BASE}${node.content.uri}` : null,
          lod1Uri: node.children?.[0]?.content?.uri ? `${TILE_BASE}${node.children[0].content.uri}` : null,
          lod1Group: null,
          lod2Group: null,
          activeLod: 0,
          loading: false,
          retryAfter: 0,
          edgeDist: Infinity,
        };
      });
      tickGisStreaming();
      // Step 3C: Load ring-wide InstancedMesh trees, golden NH-48/arterial streetlights & 1km+ DGCA beacons (+7 calls total!)
      (async () => {
        try {
          const [scatter, fGltf] = await Promise.all([
            fetch(`${TILE_BASE}env_scatter.json`).then((r) => r.json()),
            new Promise((resolve, reject) => gisLoader.load(`${TILE_BASE}assets/foliage_kit.glb`, resolve, undefined, reject)),
          ]);
          const proto: Record<string, THREE.BufferGeometry> = {};
          (fGltf as any).scene.traverse((o: any) => { if (o.isMesh && o.geometry) proto[o.name] = o.geometry; });
          const curKey = timeOrder[runtime.timeIdx];
          const parkTint = { day: 0xc8d0b8, morning: 0xb8cfb8, sunset: 0xd9b48a, night: 0x2d3830, emerald: 0x264434, cyberpunk: 0x3a2a4d, rain: 0x6d8568 }[curKey] ?? 0xc8d0b8;
          const bulbMult = { day: 0.12, morning: 0.35, sunset: 1.35, rain: 1.65, night: 1.95, emerald: 2.00, cyberpunk: 2.10 }[curKey] ?? 1.35;
          const poolOp = { day: 0.0, morning: 0.14, sunset: 0.42, rain: 0.58, night: 0.65, emerald: 0.62, cyberpunk: 0.68 }[curKey] ?? 0.42;

          const trees = scatter.trees || [];
          const broadTrees = trees.filter((t: any) => t[5] === 0);
          const aveTrees = trees.filter((t: any) => t[5] === 1);
          const treePalette = [0x2e4f28, 0x4a6b34, 0x5b7340, 0x233c20, 0xb84a39, 0xc96a2b];
          const dummy = new THREE.Object3D();
          const tmpCol = new THREE.Color();

          // IMPORTANT: Never set vertexColors:true on InstancedMesh unless geometry has 'color' attr!
          const trunkMat = new THREE.MeshStandardMaterial({ color: curKey === 'night' ? 0x2f2822 : 0x5c4b3c, roughness: 0.92, metalness: 0.0 });
          const canopyMat = new THREE.MeshStandardMaterial({ color: parkTint, roughness: 0.86, metalness: 0.0 });
          attachFoliageWindShader(canopyMat, true);
          envScatterRefs.trunkMat = trunkMat;
          envScatterRefs.canopyMat = canopyMat;

          if (proto.TreeTrunk && trees.length > 0) {
            const imTrunk = new THREE.InstancedMesh(proto.TreeTrunk, trunkMat, trees.length);
            const trunkSrc = new Float32Array(trees.length * 16);
            const trunkPos = new Float32Array(trees.length * 2);
            trees.forEach((t: any, i: number) => {
              dummy.position.set(t[0], 0, t[1]);
              dummy.rotation.set(0, t[3], 0);
              dummy.scale.setScalar(t[2]);
              dummy.updateMatrix();
              imTrunk.setMatrixAt(i, dummy.matrix);
              trunkSrc.set(dummy.matrix.elements, i * 16);
              trunkPos[i * 2] = t[0];
              trunkPos[i * 2 + 1] = t[1];
            });
            imTrunk.instanceMatrix.needsUpdate = true;
            imTrunk.frustumCulled = false;
            gisRoot.add(imTrunk);
            registerCullSet({ src: trunkSrc, pos: trunkPos, mesh: imTrunk, maxDistance: 1700, nearRadius: 320, groundY: 4 });
          }
          const addCanopyBatch = (geo: THREE.BufferGeometry | undefined, list: any[]) => {
            if (!geo || list.length === 0) return;
            const im = new THREE.InstancedMesh(geo, canopyMat, list.length);
            const cSrc = new Float32Array(list.length * 16);
            const cCols = new Float32Array(list.length * 3);
            const cPos = new Float32Array(list.length * 2);
            list.forEach((t: any, i: number) => {
              dummy.position.set(t[0], 0, t[1]);
              dummy.rotation.set(0, t[3], 0);
              dummy.scale.setScalar(t[2]);
              dummy.updateMatrix();
              im.setMatrixAt(i, dummy.matrix);
              cSrc.set(dummy.matrix.elements, i * 16);
              cPos[i * 2] = t[0];
              cPos[i * 2 + 1] = t[1];
              tmpCol.setHex(treePalette[t[4] % treePalette.length]);
              im.setColorAt(i, tmpCol);
              cCols[i * 3] = tmpCol.r;
              cCols[i * 3 + 1] = tmpCol.g;
              cCols[i * 3 + 2] = tmpCol.b;
            });
            im.instanceMatrix.needsUpdate = true;
            if (im.instanceColor) im.instanceColor.needsUpdate = true;
            im.frustumCulled = false;
            gisRoot.add(im);
            registerCullSet({ src: cSrc, colors: cCols, pos: cPos, mesh: im, maxDistance: 1700, nearRadius: 320, groundY: 7 });
          };
          addCanopyBatch(proto.CanopyBroadleaf, broadTrees);
          addCanopyBatch(proto.CanopyAvenue, aveTrees);

          // Streetlights: 3 InstancedMesh calls (poles + glowing bulbs + additive asphalt light pools on tier 0-1!)
          const lamps = scatter.lamps || [];
          if (lamps.length > 0) {
            const tierCols = [0xffaa36, 0xffd285, 0xfff0d6];
            const tierH = [9.5, 8.2, 7.2];
            const poleGeo = new THREE.CylinderGeometry(0.07, 0.11, 1.0, 4);
            const poleMat = new THREE.MeshStandardMaterial({ color: 0x32353a, roughness: 0.72, metalness: 0.35 });
            const imPoles = new THREE.InstancedMesh(poleGeo, poleMat, lamps.length);

            const bulbGeo = new THREE.OctahedronGeometry(0.55, 0);
            bulbGeo.scale(1.1, 0.55, 1.6);
            const bulbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color().setScalar(bulbMult), toneMapped: false });
            envScatterRefs.bulbMat = bulbMat;
            const imBulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, lamps.length);

            const poleSrc = new Float32Array(lamps.length * 16);
            const bulbSrc = new Float32Array(lamps.length * 16);
            const bulbCols = new Float32Array(lamps.length * 3);
            const lampPos = new Float32Array(lamps.length * 2);

            lamps.forEach((l: any, i: number) => {
              const [dx, dz, rotY, tier, isElev] = l;
              const h = tierH[tier] ?? 8.2;
              const baseY = isElev ? 6.5 : 0.12;
              dummy.position.set(dx, baseY + h * 0.5, dz);
              dummy.rotation.set(0, rotY, 0);
              dummy.scale.set(1, h, 1);
              dummy.updateMatrix();
              imPoles.setMatrixAt(i, dummy.matrix);
              poleSrc.set(dummy.matrix.elements, i * 16);

              dummy.position.set(dx, baseY + h, dz);
              dummy.scale.setScalar(tier === 0 ? 1.25 : 1.0);
              dummy.updateMatrix();
              imBulbs.setMatrixAt(i, dummy.matrix);
              bulbSrc.set(dummy.matrix.elements, i * 16);
              tmpCol.setHex(tierCols[tier] ?? 0xffd285);
              imBulbs.setColorAt(i, tmpCol);
              bulbCols[i * 3] = tmpCol.r;
              bulbCols[i * 3 + 1] = tmpCol.g;
              bulbCols[i * 3 + 2] = tmpCol.b;
              lampPos[i * 2] = dx;
              lampPos[i * 2 + 1] = dz;
            });
            imPoles.instanceMatrix.needsUpdate = true;
            imBulbs.instanceMatrix.needsUpdate = true;
            if (imBulbs.instanceColor) imBulbs.instanceColor.needsUpdate = true;
            imPoles.frustumCulled = false;
            imBulbs.frustumCulled = false;
            gisRoot.add(imPoles);
            gisRoot.add(imBulbs);
            registerCullSet({ src: poleSrc, pos: lampPos, mesh: imPoles, maxDistance: 1200, nearRadius: 280, groundY: 4 });
            registerCullSet({ src: bulbSrc, colors: bulbCols, pos: lampPos, mesh: imBulbs, maxDistance: 1900, nearRadius: 340, groundY: 9 });

            const poolLamps = lamps.filter((l: any) => l[3] <= 1);
            if (poolLamps.length > 0) {
              const poolGeo = new THREE.PlaneGeometry(1, 1);
              poolGeo.rotateX(-Math.PI / 2);
              const poolMat = new THREE.MeshBasicMaterial({
                map: makeRadialGlowTex('rgba(255,214,132,0.92)', 'rgba(255,168,54,0.48)'),
                transparent: true,
                opacity: poolOp,
                blending: THREE.AdditiveBlending,
                depthWrite: false,
                polygonOffset: true,
                polygonOffsetFactor: -4,
                polygonOffsetUnits: -4,
                toneMapped: false,
              });
              envScatterRefs.poolMat = poolMat;
              const imPools = new THREE.InstancedMesh(poolGeo, poolMat, poolLamps.length);
              const poolSrc = new Float32Array(poolLamps.length * 16);
              const poolCols = new Float32Array(poolLamps.length * 3);
              const poolPos = new Float32Array(poolLamps.length * 2);
              poolLamps.forEach((l: any, i: number) => {
                const [dx, dz, rotY, tier, isElev] = l;
                const py = isElev ? 6.62 : 0.24;
                dummy.position.set(dx, py, dz);
                dummy.rotation.set(0, rotY, 0);
                // Elongated golden asphalt light pools overlap smoothly into continuous highway ribbons
                dummy.scale.set(tier === 0 ? 15 : 14, 1, tier === 0 ? 28 : 19);
                dummy.updateMatrix();
                imPools.setMatrixAt(i, dummy.matrix);
                poolSrc.set(dummy.matrix.elements, i * 16);
                tmpCol.setHex(tier === 0 ? 0xffaa36 : 0xffd285);
                imPools.setColorAt(i, tmpCol);
                poolCols[i * 3] = tmpCol.r;
                poolCols[i * 3 + 1] = tmpCol.g;
                poolCols[i * 3 + 2] = tmpCol.b;
                poolPos[i * 2] = dx;
                poolPos[i * 2 + 1] = dz;
              });
              imPools.instanceMatrix.needsUpdate = true;
              if (imPools.instanceColor) imPools.instanceColor.needsUpdate = true;
              imPools.visible = poolOp > 0.01;
              imPools.frustumCulled = false;
              envScatterRefs.poolMesh = imPools;
              gisRoot.add(imPools);
              registerCullSet({ src: poolSrc, colors: poolCols, pos: poolPos, mesh: imPools, maxDistance: 1600, nearRadius: 320, groundY: 1 });
            }
          }

          // DGCA red aviation beacons readable at 1km+ (1 InstancedMesh crossed-quad glow call!)
          const beacons = scatter.beacons || [];
          if (beacons.length > 0) {
            const q1 = new THREE.PlaneGeometry(1, 1);
            const q2 = new THREE.PlaneGeometry(1, 1);
            q2.rotateY(Math.PI / 2);
            const bGeo = new THREE.BufferGeometry();
            const posArr = new Float32Array([...q1.attributes.position.array, ...q2.attributes.position.array]);
            const uvArr = new Float32Array([...q1.attributes.uv.array, ...q2.attributes.uv.array]);
            const i1 = Array.from(q1.index!.array);
            const i2 = Array.from(q2.index!.array).map((v) => v + 4);
            bGeo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
            bGeo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
            bGeo.setIndex([...i1, ...i2]);
            q1.dispose(); q2.dispose();
            const bMat = new THREE.MeshBasicMaterial({
              map: makeRadialGlowTex('rgba(255,60,40,1.0)', 'rgba(255,18,12,0.58)', 'rgba(220,10,10,0.18)'),
              side: THREE.DoubleSide,
              transparent: true,
              opacity: 0.95,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
              toneMapped: false,
            });
            const imBcn = new THREE.InstancedMesh(bGeo, bMat, beacons.length);
            beacons.forEach((b: any, i: number) => {
              dummy.position.set(b[0], b[1], b[2]);
              dummy.rotation.set(0, 0, 0);
              dummy.scale.setScalar(10.5);
              dummy.updateMatrix();
              imBcn.setMatrixAt(i, dummy.matrix);
            });
            imBcn.instanceMatrix.needsUpdate = true;
            imBcn.visible = curKey !== 'day';
            imBcn.frustumCulled = false;
            envScatterRefs.beaconMesh = imBcn;
            envScatterRefs.beaconMat = bMat;
            envScatterRefs.beacons = beacons;
            gisRoot.add(imBcn);
          }
          console.info(`[GIS] Env scatter ready: trees=${trees.length} lamps=${lamps.length} beacons=${beacons.length}`);
        } catch (err) {
          console.warn('[GIS] Env scatter load skipped:', err);
        }
      })();

      // Step 3D: Curated 3x3 Gurugram landmarks — MIT-clean text-only signage (+2 calls) & zero-overhead Box3 picking!
      (async () => {
        try {
          const lmJson = await fetch('data/landmarks_3x3.json').then((r) => r.json());
          gisRoot.updateMatrixWorld(true);
          const catLabels = {
            office_tower: 'Office Tower', civic_tower: 'Civic Tower', retail_mall: 'Retail Mall',
            hospitality: 'Hospitality', transit_station: 'Rapid Metro Station', flyover: 'Elevated Interchange',
          };
          const activeLms = (lmJson.landmarks || []).filter((l: any) => l.matched && l.in_ring && !l.hero_echo);
          const signedLms = activeLms.filter((l: any) => l.show_sign && l.sign_width_m > 0);
          const curKey = timeOrder[runtime.timeIdx];
          const initSignEmit = { day: 0.08, morning: 0.28, sunset: 1.05, rain: 1.20, night: 1.55, emerald: 1.65, cyberpunk: 1.75 }[curKey] ?? 1.05;

          if (signedLms.length > 0) {
            const atlasTex = buildLandmarkSignAtlas(signedLms);
            const pPos: number[] = [], pNorm: number[] = [], pUv: number[] = [], pIdx: number[] = [];
            const fPos: number[] = [], fNorm: number[] = [], fUv: number[] = [], fIdx: number[] = [];
            const m4 = new THREE.Matrix4();
            const q = new THREE.Quaternion();
            const yAxis = new THREE.Vector3(0, 1, 0);
            const posV = new THREE.Vector3();
            const scV = new THREE.Vector3(1, 1, 1);

            signedLms.forEach((lm: any, idx: number) => {
              const col = idx % 4, row = Math.floor(idx / 4);
              const uvRect = { u0: (col + 0.01) / 4, v0: (row + 0.02) / 4, u1: (col + 0.99) / 4, v1: (row + 0.98) / 4 };
              const yawR = THREE.MathUtils.degToRad(lm.sign_yaw_deg || 0);
              q.setFromAxisAngle(yAxis, yawR);
              const w = lm.sign_width_m, h = lm.sign_height_m;
              const isMetro = lm.category === 'transit_station';
              const signBaseY = Number.isFinite(lm.sign_base_y) ? lm.sign_base_y : (isMetro ? 10.6 : lm.height_m + 0.6);
              const strutBaseY = Number.isFinite(lm.strut_base_y) ? lm.strut_base_y : (isMetro ? 9.75 : lm.height_m);
              const mountY = signBaseY + (isMetro ? 1.0 : h * 0.5 + 0.4);
              const strutH = Math.max(1.0, (mountY - h * 0.5) - strutBaseY + 1.0);
              const strutY = strutBaseY + strutH * 0.5 - 0.5;
              const fwdOff = isMetro ? 7.2 : 0.35;
              const sx = lm.dx + Math.sin(yawR) * fwdOff;
              const sz = lm.dz + Math.cos(yawR) * fwdOff;

              // Double-sided signboard box (+1 draw call for all 12 signs!)
              posV.set(sx, mountY, sz);
              m4.compose(posV, q, scV);
              appendBoxToArrays(pPos, pNorm, pUv, pIdx, m4, w, h, 0.22, uvRect);

              // slim bezel frame + 2 vertical standoff struts anchoring cleanly to roof/viaduct (+1 draw call total!)
              appendBoxToArrays(fPos, fNorm, fUv, fIdx, m4, w + 0.5, h + 0.45, 0.14, null);
              [-w * 0.32, w * 0.32].forEach((ox) => {
                const stx = sx + Math.cos(yawR) * ox;
                const stz = sz - Math.sin(yawR) * ox;
                posV.set(stx, strutY, stz);
                m4.compose(posV, q, scV);
                appendBoxToArrays(fPos, fNorm, fUv, fIdx, m4, 0.38, strutH, 0.38, null);
              });
            });

            const panelGeo = new THREE.BufferGeometry();
            panelGeo.setAttribute('position', new THREE.Float32BufferAttribute(pPos, 3));
            panelGeo.setAttribute('normal', new THREE.Float32BufferAttribute(pNorm, 3));
            panelGeo.setAttribute('uv', new THREE.Float32BufferAttribute(pUv, 2));
            panelGeo.setIndex(pIdx);
            const panelMat = new THREE.MeshStandardMaterial({
              name: 'mat_landmark_signs',
              map: atlasTex,
              emissiveMap: atlasTex,
              emissive: new THREE.Color(0xffffff),
              emissiveIntensity: initSignEmit,
              roughness: 0.36,
              metalness: 0.20,
            });
            envScatterRefs.signPanelMat = panelMat;
            const panelsMesh = new THREE.Mesh(panelGeo, panelMat);
            panelsMesh.name = 'GIS_LandmarkSignPanels';
            panelsMesh.frustumCulled = false;
            gisRoot.add(panelsMesh);

            const frameGeo = new THREE.BufferGeometry();
            frameGeo.setAttribute('position', new THREE.Float32BufferAttribute(fPos, 3));
            frameGeo.setAttribute('normal', new THREE.Float32BufferAttribute(fNorm, 3));
            frameGeo.setAttribute('uv', new THREE.Float32BufferAttribute(fUv, 2));
            frameGeo.setIndex(fIdx);
            const frameMat = new THREE.MeshStandardMaterial({
              name: 'mat_landmark_frames',
              color: 0x23272e,
              roughness: 0.65,
              metalness: 0.72,
            });
            const framesMesh = new THREE.Mesh(frameGeo, frameMat);
            framesMesh.name = 'GIS_LandmarkSignFrames';
            framesMesh.frustumCulled = false;
            gisRoot.add(framesMesh);
          }

          // Build zero-draw-call world Box3 picking proxies + Landmarks quick-jump menu
          const lmMenu = document.getElementById('lm-menu');
          const lmWrap = document.getElementById('lm-wrap');
          const lmBtn = document.getElementById('btn-landmarks');
          if (lmMenu) lmMenu.innerHTML = '';
          activeLms.forEach((lm: any) => {
            const [fx, fz] = lm.footprint_size_xz || [28, 28];
            const pad = (lm.category === 'transit_station' || lm.category === 'flyover') ? 14 : 6;
            const localMin = new THREE.Vector3(lm.dx - fx * 0.5 - pad, 0, lm.dz - fz * 0.5 - pad);
            const localMax = new THREE.Vector3(lm.dx + fx * 0.5 + pad, Math.max(18, lm.height_m + 10), lm.dz + fz * 0.5 + pad);
            const worldBox = new THREE.Box3(localMin, localMax).applyMatrix4(gisRoot.matrixWorld);
            const lookLocal = new THREE.Vector3(lm.dx, Math.max(8, lm.height_m * 0.58), lm.dz).applyMatrix4(gisRoot.matrixWorld);
            const [ox, oy, oz] = lm.fly_offset_m || [140, 72, 140];
            const camLocal = new THREE.Vector3(lm.dx + ox, oy, lm.dz + oz).applyMatrix4(gisRoot.matrixWorld);
            const isMetroLm = lm.category === 'transit_station';
            const yawR = THREE.MathUtils.degToRad(lm.sign_yaw_deg || 0);
            const signPosLocal = new THREE.Vector3(
              lm.dx + Math.sin(yawR) * (isMetroLm ? 7.2 : 0.35),
              (Number.isFinite(lm.sign_base_y) ? lm.sign_base_y : (isMetroLm ? 10.6 : lm.height_m + 0.6)) + (lm.sign_height_m || 2.8) * 0.5,
              lm.dz + Math.cos(yawR) * (isMetroLm ? 7.2 : 0.35)
            ).applyMatrix4(gisRoot.matrixWorld);
            const signFwdWorld = new THREE.Vector3(Math.sin(yawR), 0, Math.cos(yawR))
              .applyQuaternion(gisRoot.quaternion).normalize();
            const viewDist = isMetroLm ? Math.max((lm.sign_width_m || 14.5) * 3.1, 48) : Math.max(Math.max(fx, fz) * 1.9, 108);
            const info = {
              title: lm.name,
              sub: `${(catLabels as Record<string, string>)[lm.category] || 'Landmark'} · ${lm.tile_id}`,
              meta: [
                `${lm.height_m.toFixed(1)} m (${lm.height_source})`,
                ...(lm.area_m2 > 0 ? [`${Math.round(lm.area_m2).toLocaleString()} m²`] : []),
                `${lm.lat.toFixed(4)}°N, ${lm.lon.toFixed(4)}°E`,
              ],
              desc: lm.context_note || 'Verified real-world Gurugram landmark inside the 3×3 multi-tile ring.',
              secLabel: 'Source & Coordinates',
              tenants: [lm.tile_id, lm.height_source, lm.show_sign ? 'Text-Only Architectural Sign' : 'Map Marker', `${lm.lat.toFixed(5)}, ${lm.lon.toFixed(5)}`],
              note: lmJson.attribution || 'ODbL 1.0: OpenStreetMap · Overture Maps · Google Open Buildings 2.5D (2023)',
              fly: { camPos: camLocal, lookAt: lookLocal, signPos: lm.show_sign ? signPosLocal : null, signFwd: signFwdWorld, viewDist },
            };
            (gisLandmarkProxies as any[]).push({ id: lm.id, worldBox, info });
            if (lmMenu) {
              const rowBtn = document.createElement('button');
              rowBtn.className = 'lm-item';
              rowBtn.innerHTML = `<span>${lm.name}</span><span class="lm-cat">${lm.height_m > 0 ? Math.round(lm.height_m) + 'm' : ''}</span>`;
              rowBtn.addEventListener('click', () => {
                lmMenu!.classList.remove('open');
                openInfoCard(info);
                flyToLandmark(info.fly);
              });
              lmMenu.appendChild(rowBtn);
            }
          });
          if (lmWrap && lmBtn && activeLms.length > 0) {
            lmBtn.textContent = `Landmarks (${activeLms.length})`;
            lmWrap.style.display = 'block';
            lmBtn.addEventListener('click', (e) => {
              e.stopPropagation();
              lmMenu!.classList.toggle('open');
              (e.currentTarget as HTMLElement | null)?.blur();
            });
            document.addEventListener('click', (e) => {
              if (!lmWrap.contains(e.target as Node | null)) lmMenu!.classList.remove('open');
            });
          }
          console.info(`[GIS] Landmarks ready: active=${activeLms.length} signs=${signedLms.length}`);
        } catch (err) {
          console.warn('[GIS] Landmarks load skipped:', err);
        }
      })();

      initGisTrafficStreams(gisRoot);
      initGisRoadDetails(gisRoot);
    } catch (err) {
      console.error('[GIS] Tileset streamer init error:', err);
    }
  })();
}
