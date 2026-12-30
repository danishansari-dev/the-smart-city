import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  ENABLE_GIS, HERO_GLB_URL, accentLightMats, carGroups, clickableMeshes, colliders,
  gisLandmarkProxies, livingState, metroGroup, runtime, timeOrder, upgradedGlassMats,
} from '../state/appState';
import { loadStatus, loadingEl, scene, showError } from './renderer';
import { TIME_MODES } from './themes';
import {
  attachFoliageWindShader, attachPoolRippleShader, attachWorldSidewalkShader,
  glassTextures, makeCarShadowTex, makeHeadlightConeTex, makeSoftDotTex,
} from './shaders';
import { birds, metroBeamMat, metroBeamMesh, npcGroup, npcs, diners } from '../living/npcs';
import { resolveBuildingInfo } from '../gis/landmarks';
import { batchStaticMeshesByQuadrant } from './quadrantBatcher';
import { createIndianVehicle } from '../living/vehicleKit';
import { VEHICLE_SKINS, getPooledPaintMaterial } from '../living/vehicleSkins';
import { initGurugramLandmarks } from './gurugramLandmarks';

export function initHeroLoader(): void {
// Load exported DLF Cyber City .glb
const loader = new GLTFLoader();
loader.load(
  HERO_GLB_URL,
  (gltf) => {
    const root = gltf.scene;
    const metroParts: THREE.Mesh[] = [];
    const carBuckets: Record<string, THREE.Mesh[]> = {};

    root.traverse((rawObj: THREE.Object3D) => { const obj = rawObj as THREE.Mesh & { material: any };
      if (!obj.isMesh) return;
      // Hide old generic Blender shop category signs so authentic brand signs have zero overlap behind them!
      if (
        obj.name.startsWith('CH_West_Dining_Shop_') ||
        obj.name.startsWith('CH_East_Dining_Shop_') ||
        obj.name.startsWith('CH_North_Mall_Shop_') ||
        obj.name.includes('_SignBg_')
      ) {
        obj.visible = false;
        return;
      }
      if (resolveBuildingInfo(obj.name)) clickableMeshes.push(obj);
      obj.castShadow = obj.name.includes('Bldg_') || obj.name.includes('Gateway_') || obj.name.includes('CH_');
      obj.receiveShadow = true;

      // Upgrade glass tower & shopfront materials with sharp emissive window maps
      if (obj.material && obj.material.name && glassTextures[obj.material.name]) {
        const spec = glassTextures[obj.material.name];
        const cloneMat = new THREE.MeshStandardMaterial({
          color: spec.tint,
          metalness: 0.88,
          roughness: 0.09,
          envMapIntensity: 1.35,
          map: spec.map,
          emissiveMap: spec.map,
          emissive: new THREE.Color(0xfff4df),
          emissiveIntensity: TIME_MODES[timeOrder[runtime.timeIdx]].winEmit,
        });
        upgradedGlassMats.push(cloneMat);
        obj.material = cloneMat;
      } else if (obj.material) {
        const mname = obj.material.name || '';
        if (obj.name === 'Sidewalk_North' || obj.name === 'Sidewalk_South') {
          // Fix bright white night glare AND UV stretching with world-space running-bond granite pavers + Monsoon puddles!
          obj.material = obj.material.clone();
          attachWorldSidewalkShader(obj.material);
          const curK = timeOrder[runtime.timeIdx];
          obj.material.color.setHex((curK === 'day' || curK === 'morning') ? 0x9a968e : (curK === 'sunset' ? 0x87766e : 0x444952));
          livingState.sidewalkMats.push(obj.material);
        } else if (mname === 'LeafDeep' || mname === 'LeafLush') {
          // Hero tree breeze sway + mottled leaf cluster breakup (kills smooth plastic blob look!)
          obj.material = obj.material.clone();
          obj.material.roughness = 0.86;
          obj.material.envMapIntensity = 0.45;
          attachFoliageWindShader(obj.material, false);
        } else if (mname === 'Asphalt') {
          obj.material.roughness = 0.58;
          obj.material.metalness = 0.05;
        } else if (mname === 'SilverAlu' || mname === 'ChampagneAlu' || mname === 'DarkSteel') {
          obj.material.metalness = 0.88;
          obj.material.roughness = 0.19;
          obj.material.envMapIntensity = 1.2;
        } else if (mname === 'WhiteCanopy') {
          // Satin architectural fabric — prevents blown-out white blob at night!
          obj.material.color.setHex(0xcbd5e1);
          obj.material.emissiveIntensity = 0.05;
          obj.material.roughness = 0.72;
        } else if (mname === 'LaneWhite' || mname === 'Curb') {
          obj.material.emissiveIntensity = 0.0;
          obj.material.roughness = 0.78;
        } else if (mname === 'PlazaStone' || mname === 'PlazaBorder') {
          obj.material.color.setHex(mname === 'PlazaStone' ? 0x52483d : 0x2a282c);
          obj.material.emissiveIntensity = 0.0;
          obj.material.roughness = 0.64;
        } else if (mname === 'AtriumWarm' || mname === 'TowerLobby' || mname === 'MetroWin') {
          obj.material.emissiveIntensity = mname === 'TowerLobby' ? 0.34 : 0.55;
          obj.material.color.setHex(mname === 'MetroWin' ? 0x264864 : 0x48321e);
          // Keep lobbies softly lit — don't push into bright LED strip array!
        } else if (mname === 'PoolWater') {
          obj.material = obj.material.clone();
          obj.material.roughness = 0.06;
          obj.material.metalness = 0.55;
          obj.material.emissiveIntensity = 0.65;
          attachPoolRippleShader(obj.material);
          accentLightMats.push(obj.material);
        } else if (mname === 'GraniteFluted') {
          obj.material.color.setHex(0x2d2a28);
          obj.material.roughness = 0.48;
        } else if (mname === 'CyberGreenStone') {
          obj.material.color.setHex(0xa89a84);
          obj.material.roughness = 0.64;
        } else if (mname === 'CyberHubBrick') {
          obj.material.color.setHex(0x6d3222);
          obj.material.roughness = 0.78;
        } else if (
          mname === 'WarmStrip' || mname === 'TealStrip' || mname === 'CoralStrip' ||
          mname === 'MagentaStrip' || mname === 'GreenStrip' || mname === 'DLF_LogoGlow' ||
          mname === 'SignWhiteGold' || mname === 'AviationRed' || mname === 'HeadlightGlow' ||
          mname === 'TaillightGlow' || mname === 'LampLED' || mname === 'StringBulb' ||
          mname.startsWith('LED_')
        ) {
          if (mname === 'StringBulb') {
            // Share ONE gently breathing material across all 102 string bulbs so quadrant batching collapses them to <=4 draw calls!
            let sharedBulb = livingState.stringBulbMats[0]?.mat;
            if (!sharedBulb) {
              sharedBulb = obj.material.clone();
              livingState.stringBulbMats.push({ mat: sharedBulb, phase: 0 });
            }
            obj.material = sharedBulb;
          }
          obj.material.emissiveIntensity = TIME_MODES[timeOrder[runtime.timeIdx]].stripEmit;
          accentLightMats.push(obj.material);
        } else if (obj.material.emissiveIntensity > 1.25) {
          obj.material.emissiveIntensity = 1.25;
        }
      }

      // Runtime-only skywalk glass depth fix (eliminates translucent square overlap in center)
      if (obj.name === 'Skywalk_GlassE' || obj.name === 'Skywalk_GlassW') {
        obj.material = obj.material.clone();
        obj.material.depthWrite = false;
        obj.material.polygonOffset = true;
        obj.material.polygonOffsetFactor = -2;
        obj.material.polygonOffsetUnits = -2;
        obj.renderOrder = 2;
      }

      // Iteration 3: ground Rapid Metro station/skywalk structure & dial down chalky pale-cyan StationGlass glow
      if (obj.isMesh && obj.material && (obj.name.startsWith('Station_') || obj.name.startsWith('Skywalk_'))) {
        const smName = obj.material.name || '';
        if (smName === 'StationGlass') {
          if (!obj.name.startsWith('Skywalk_Glass')) obj.material = obj.material.clone();
          obj.material.color.setHex(0x183548);
          obj.material.emissive.setHex(0x1e5c78);
          obj.material.roughness = 0.14;
          obj.material.metalness = 0.42;
          obj.material.envMapIntensity = 0.65;
          const curK = timeOrder[runtime.timeIdx];
          obj.material.emissiveIntensity = { day: 0.06, morning: 0.14, sunset: 0.24, rain: 0.30, night: 0.30, cyberpunk: 0.32, emerald: 0.28 }[curK] ?? 0.24;
          livingState.stationGlassMats.push(obj.material);
        } else if (
          !obj.name.includes('Sign') && !obj.name.includes('LightCore') &&
          !obj.name.includes('Strip') && !obj.name.includes('Glow') &&
          !smName.includes('Strip') && !smName.includes('Sign') && !smName.includes('LED')
        ) {
          // Clone so unrelated towers sharing SilverAlu/DarkSteel/Concrete keep their original look
          const stMat = obj.material.clone();
          if (obj.name === 'Station_RoofArch') stMat.metalness = 0.25;
          stMat.roughness = Math.max(stMat.roughness ?? 0.6, 0.80);
          stMat.envMapIntensity = 0.35;
          const baseColor = stMat.color.clone();
          const curK = timeOrder[runtime.timeIdx];
          const isDark = curK === 'night' || curK === 'cyberpunk' || curK === 'emerald';
          const isRain = TIME_MODES[curK].rain;
          if (isRain) {
            stMat.color.setRGB(baseColor.r * 0.74, baseColor.g * 0.76, baseColor.b * 0.78);
            stMat.roughness = 0.55;
          } else if (isDark) {
            stMat.color.setRGB(baseColor.r * 0.76, baseColor.g * 0.72, baseColor.b * 0.66);
            stMat.roughness = 0.82;
          }
          obj.material = stMat;
          livingState.stationStructMats.push({ mat: stMat, baseColor });
        }
      }

      // Shift the single NH-48 median lamp at X=34 east beside the skywalk so the Rapid Metro sign is 100% clear
      if (obj.name === 'LampPole_34' || obj.name === 'LampArm_34' || obj.name === 'LampLED_N_34' || obj.name === 'LampLED_S_34') {
        obj.position.x += 9.0;
      }

      // Hide fake distant Skyline_ ring nodes strictly when ?gis=1 pilot tiles replace them
      if (ENABLE_GIS && obj.name.startsWith('Skyline_')) {
        obj.visible = false;
        runtime.skylineHiddenCount++;
      }

      // Tag moving Rapid Metro train meshes
      if (obj.name.startsWith('MetroCar_') || obj.name.startsWith('MetroBellow_') || obj.name.startsWith('Metro_Head') || obj.name.startsWith('Metro_Tail')) {
        metroParts.push(obj);
      }

      // Tag moving NH-48 car meshes
      if (obj.name.startsWith('Car_')) {
        const match = obj.name.match(/^(Car_\d+)_/);
        if (match) {
          const id = match[1];
          if (!carBuckets[id]) carBuckets[id] = [];
          carBuckets[id].push(obj);
        }
      }
    });

    scene.add(root);
    // Mount 4 real-world Gurugram landmark GLBs modeled from owner's photos (Ship Tower, Downtown, CyberHub Pylon, NH-48 Gateway)
    initGurugramLandmarks(scene);

    // Reparent train parts so we can animate them smoothly
    metroParts.forEach((m) => metroGroup.attach(m));

    // Reparent each car into a movable group with world center & lane metadata for smart AI braking!
    Object.entries(carBuckets).forEach(([id, parts], carIdx) => {
      const g = new THREE.Group();
      scene.add(g);
      parts.forEach((p) => g.attach(p));
      const box = new THREE.Box3().setFromObject(g);
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      // Blender Y = -22.5/-26.2 -> Three.js Z = +22.5/+26.2 (Westbound, -X)
      // Blender Y = -35.8/-39.5 -> Three.js Z = +35.8/+39.5 (Eastbound, +X)
      const dir = center.z < 31 ? -1 : 1;
      const baseSpeed = 11 + Math.random() * 6;
      const headMeshes = parts.filter((p) => p.name.includes('_HL_'));
      headMeshes.forEach((hm) => { if (hm.material) hm.material = (hm.material as THREE.Material).clone(); });
      const tailMeshes = parts.filter((p) => p.name.includes('_TL_'));
      tailMeshes.forEach((tm) => { if (tm.material) tm.material = (tm.material as THREE.Material).clone(); });
      // Iteration 3: Night metallic paint & reflective cabin glass sheen so dark sedans catch rim highlights (0 extra calls)
      parts.forEach((p: THREE.Mesh & { material: any }) => {
        if (!p.isMesh || !p.material) return;
        const pn = p.name;
        if (pn.includes('_Wheel') || pn.includes('_HL_') || pn.includes('_TL_')) return;
        const pm = p.material;
        if (pn.includes('_Cabin') || pm.name === 'CarGlass') {
          pm.roughness = 0.08;
          pm.metalness = 0.12;
          pm.envMapIntensity = 1.55;
          pm.color.setHex(0x24384e);
        } else if (pn.includes('_Lower') || pn.includes('_Roof')) {
          // Replace flat monochrome Blender car paints with vibrant glossy Vice City clearcoat finishes!
          const skin = VEHICLE_SKINS[carIdx % VEHICLE_SKINS.length];
          p.material = getPooledPaintMaterial(skin, { useLiveryMap: false });
        }
      });
      // Pivot-safe wheel spin setup: re-center each wheel geometry to its true hub origin once!
      const wheelMeshes: Array<{ mesh: THREE.Mesh; radius: number }> = [];
      parts.filter((p) => p.name.includes('_Wheel')).forEach((wm: THREE.Mesh) => {
        if (!wm.geometry) return;
        wm.geometry = wm.geometry.clone();
        wm.geometry.computeBoundingBox();
        const wb = wm.geometry.boundingBox!;
        const wc = wb.getCenter(new THREE.Vector3());
        if (wc.length() > 0.05) {
          wm.geometry.translate(-wc.x, -wc.y, -wc.z);
          wm.position.add(wc);
        }
        const radius = Math.max(0.28, (wb.max.z - wb.min.z) * 0.5);
        wheelMeshes.push({ mesh: wm, radius });
      });
      // Extract the hero car's actual body paint hex so [F] entry spawns the exact same car color
      const bodyPart = parts.find((p) => p.name.includes('_Lower')) ?? parts.find((p) => p.name.includes('_Roof'));
      const bodyMat = bodyPart?.material as THREE.MeshStandardMaterial | undefined;
      const paintHex = bodyMat?.color ? bodyMat.color.getHex() : undefined;
      // Car_N_Wheel cylinder axle is local Y (rotated +90 deg X in Blender) -> rotateY spins upright with ZERO tilt!
      carGroups.push({
        group: g, dir, baseSpeed, speed: baseSpeed,
        laneZ: center.z, homeX: center.x, halfLen: size.x / 2, halfWid: size.z / 2,
        headMeshes, tailMeshes, wheelMeshes, blockedTimer: 0, hornCooldown: 0, blockedByPlayer: false,
        vehicleKind: 'hero_blender',
        paintHex,
      });
    });

    // Spawn authentic MIT Gurugram mixed NH-48 traffic (CNG Auto-Rickshaws, AC City Buses, Motorcycles & SUVs)
    // right into carGroups so they automatically share braking, horns, headlight cones, hazards & contact shadows!
    const indianMix: Array<[Parameters<typeof createIndianVehicle>[0], number, number, number, number]> = [
      ['auto', -72, 22.5, -1, 0x0b7a3b],
      ['auto',  56, 39.5,  1, 0x0b7a3b],
      ['bus',   18, 26.2, -1, 0x0f766e],
      ['bus',  -42, 35.8,  1, 0xea580c],
      ['suv',  -98, 26.2, -1, 0x06d6d6],
      ['suv',   28, 39.5,  1, 0xfb4f78],
    ];
    for (const [kind, sx, lz, dir, col] of indianMix) {
      // Avoid spawning directly on top of an existing Blender car in the same lane
      const clash = carGroups.some(
        (ex) => Math.abs(ex.laneZ - lz) < 1.5 && Math.abs((ex.homeX + ex.group.position.x) - sx) < 12.5,
      );
      if (clash) continue;
      const v = createIndianVehicle(kind, sx, lz, dir, col);
      v.localFwd = true;
      scene.add(v.group);
      carGroups.push(v);
    }

    // (C1) Shared InstancedMesh asphalt headlight cones, front+rear amber hazard blinkers & ground contact shadows (+3 small calls)
    if (carGroups.length > 0) {
      const curK = timeOrder[runtime.timeIdx];
      const initConeOp = curK === 'day' ? 0.0 : (curK === 'morning' ? 0.16 : (curK === 'sunset' ? 0.45 : 0.72));
      const coneGeo = new THREE.PlaneGeometry(4.8, 11.2);
      coneGeo.rotateX(-Math.PI / 2);
      const coneMat = new THREE.MeshBasicMaterial({
        map: makeHeadlightConeTex(),
        transparent: true, opacity: initConeOp, blending: THREE.AdditiveBlending,
        depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, toneMapped: false,
      });
      const coneMesh = new THREE.InstancedMesh(coneGeo, coneMat, carGroups.length);
      coneMesh.visible = initConeOp > 0.01;
      coneMesh.frustumCulled = false;
      scene.add(coneMesh);
      livingState.carConeMat = coneMat;
      livingState.carConeMesh = coneMesh;

      const hazGeo = new THREE.PlaneGeometry(0.55, 0.55);
      const hazMat = new THREE.MeshBasicMaterial({
        map: makeSoftDotTex('rgba(255,200,60,1.0)', 'rgba(255,140,12,0.75)'),
        transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending,
        depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
      });
      const hazMesh = new THREE.InstancedMesh(hazGeo, hazMat, carGroups.length * 4);
      hazMesh.frustumCulled = false;
      scene.add(hazMesh);
      livingState.carHazardMesh = hazMesh;

      const shGeo = new THREE.PlaneGeometry(1, 1);
      shGeo.rotateX(-Math.PI / 2);
      const shMat = new THREE.MeshBasicMaterial({
        map: makeCarShadowTex(), transparent: true, opacity: 0.72,
        depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3,
      });
      const shMesh = new THREE.InstancedMesh(shGeo, shMat, carGroups.length);
      shMesh.frustumCulled = false;
      scene.add(shMesh);
      livingState.carShadowMesh = shMesh;
    }

    // One-time raycast grounds all 10 CyberHub plaza pigeons cleanly ON TOP of the Amphitheater stage/pavers!
    root.updateMatrixWorld(true);
    const pigeonFloors: THREE.Object3D[] = [];
    root.traverse((rawObj) => {
      const o = rawObj as THREE.Mesh;
      if (o.isMesh && o.name && (o.name.startsWith('Amphi_') || o.name.startsWith('CH_') || o.name.startsWith('Plaza') || o.name.startsWith('Ground'))) {
        if (!o.name.includes('Sign') && !o.name.includes('Bulb') && !o.name.includes('Canopy') && !o.name.includes('Umbrella') && !o.name.includes('Pillar')) {
          pigeonFloors.push(o);
        }
      }
    });
    if (pigeonFloors.length > 0) {
      const pRay = new THREE.Raycaster();
      const downV = new THREE.Vector3(0, -1, 0);
      birds.forEach((b) => {
        if (!b.isPigeon) return;
        pRay.set(new THREE.Vector3(b.homeX, 18.0, b.homeZ), downV);
        const hits = pRay.intersectObjects(pigeonFloors, false);
        if (hits.length > 0 && hits[0].point.y < 3.5) {
          b.baseY = hits[0].point.y + 0.08;
          b.y = b.baseY;
        }
      });
    }

    // Auto-generate EXACT physical Box3 colliders from EVERY building, tower, pillar & pavilion mesh!
    root.updateMatrixWorld(true);
    const SOLID_PREFIXES = [
      'Gateway_Base', 'Gateway_Granite', 'Gateway_Hull',
      'Bldg_', 'CyberGreen_', 'Infinity_', 'Skyline_',
      'CH_West_Dining_Core', 'CH_East_Dining_Core', 'CH_North_Mall_Core',
      'CH_Mall_Atrium', 'CH_Portal_Pillar', 'Skywalk_Elevator',
    ];
    const tmpBox = new THREE.Box3();
    root.traverse((rawObj) => {
      const obj = rawObj as THREE.Mesh;
      if (!obj.isMesh || !obj.name) return;
      if (!SOLID_PREFIXES.some((p) => obj.name.startsWith(p))) return;
      if (obj.name.includes('LED') || obj.name.includes('Halo') || obj.name.includes('Band') || obj.name.includes('Glow') || obj.name.includes('Sign') || obj.name.includes('Spire') || obj.name.includes('Beacon') || obj.name.includes('Pool')) return;
      tmpBox.setFromObject(obj);
      if (tmpBox.isEmpty()) return;
      colliders.push({
        minX: tmpBox.min.x - 0.55,
        maxX: tmpBox.max.x + 0.55,
        minZ: tmpBox.min.z - 0.55,
        maxZ: tmpBox.max.z + 0.55,
        maxY: tmpBox.max.y + 0.4,
        minY: tmpBox.min.y,
      });
    });

    // Convert discrete standalone hero tower click targets into merged Box3 proxies
    // (unlocks full quadrant batching across Bldg_*, Gateway_*, CyberGreen_*, Infinity_*!).
    // Keep shop signs, station/skywalk meshes & courtyard parts exact so no giant AABB swallows clicks.
    const TOWER_PROXY_PREFIXES = ['Gateway_', 'Bldg_10A', 'Bldg_10B', 'Bldg_10C', 'Bldg_9', 'Bldg9_', 'CyberGreen_', 'Infinity_'];
    const signKeep = new Set<THREE.Object3D>();
    const heroProxyBoxes = new Map<string, { box: THREE.Box3; info: any }>();
    const pBox = new THREE.Box3();
    for (const cm of clickableMeshes) {
      if (cm.name.startsWith('CH_BrandSign_') || cm.name.startsWith('CH_Storefront_')) {
        signKeep.add(cm);
        continue;
      }
      if (!TOWER_PROXY_PREFIXES.some((p) => cm.name.startsWith(p))) {
        // Keep exact Station_*, Skywalk_*, Amphi_* pick targets; skip CH_* decorative clutter from raycast list
        if (cm.name.startsWith('Station_') || cm.name.startsWith('Skywalk_') || cm.name.startsWith('Amphi_')) {
          signKeep.add(cm);
        }
        continue;
      }
      const info = resolveBuildingInfo(cm.name);
      if (!info) { signKeep.add(cm); continue; }
      pBox.setFromObject(cm);
      if (pBox.isEmpty()) continue;
      let grp = heroProxyBoxes.get(info.title);
      if (!grp) {
        grp = { box: pBox.clone(), info };
        heroProxyBoxes.set(info.title, grp);
      } else {
        grp.box.union(pBox);
      }
    }
    for (const [title, grp] of heroProxyBoxes.entries()) {
      (gisLandmarkProxies as any[]).push({ id: `hero_${title}`, worldBox: grp.box, info: grp.info });
    }
    // Keep only storefront/sign & small exact meshes in direct raycast array
    clickableMeshes.length = 0;
    signKeep.forEach((m) => clickableMeshes.push(m));

    // Spatial Quadrant Batching (NE/NW/SE/SW): collapse static hero meshes sharing material+shadow state
    // while leaving colliders, shop signs, cars, metro, skywalk glass, sidewalks & Skyline_* untouched!
    const heroStats = batchStaticMeshesByQuadrant(root, {
      skipSet: signKeep,
      useQuadrants: true,
      pivotX: 11,
      pivotZ: 0,
      groupName: 'HeroBatch',
    });

    // Batch static cafe chairs, tabletop food, plates, candles & contact shadows inside npcGroup (skip animated NPC/diner rigs!)
    const animSkip = new Set<THREE.Object3D>();
    for (const n of npcs) { n.g?.traverse((o: THREE.Object3D) => animSkip.add(o)); }
    for (const d of diners) { d.g?.traverse((o: THREE.Object3D) => animSkip.add(o)); }
    const cafeStats = batchStaticMeshesByQuadrant(npcGroup, {
      skipSet: animSkip,
      useQuadrants: false,
      groupName: 'CafeStaticBatch',
      skipPrefixes: [],
    });
    console.info(
      `[Batcher] Hero: ${heroStats.beforeMeshes} meshes -> -${heroStats.removedMeshes} (${heroStats.batchesCreated} quad batches) | Cafe: -${cafeStats.removedMeshes} (${cafeStats.batchesCreated} batches) | Proxies: ${heroProxyBoxes.size}`,
    );

    const loadBar = document.getElementById('load-bar') as HTMLElement | null;
    if (loadBar) loadBar.style.width = '100%';
    loadingEl.classList.add('hidden');
    const modeHint = document.getElementById('mode-hint');
    if (modeHint) {
      modeHint.classList.add('show');
      setTimeout(() => modeHint.classList.remove('show'), 5200);
    }
  },
  (xhr) => {
    if (xhr.total) {
      const pct = Math.min(95, Math.round((xhr.loaded / xhr.total) * 95));
      loadStatus.textContent = `Loading Cyber City… ${pct}%`;
      const loadBar = document.getElementById('load-bar') as HTMLElement | null;
      if (loadBar) loadBar.style.width = `${Math.max(12, pct)}%`;
    }
  },
  (err) => {
    console.error(err);
    loadingEl.classList.add('hidden');
    showError('Could not load cybercity.glb — make sure the local server is running.');
  }
);


}
