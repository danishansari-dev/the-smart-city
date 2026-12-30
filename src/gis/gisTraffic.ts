import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { TILE_BASE, livingState, runtime, timeOrder } from '../state/appState';
import { makeRapidMetroLiveryAtlas, makeSoftDotTex, makeTaperedTrailTex, remapBoxGeoToAtlas } from '../scene/shaders';
import { assignCityTrafficSlots, createCityTraffic3DFleet } from '../living/cityTraffic3D';
import { buildMetroNetwork, classifyMetroLine } from './gisMetroNetwork';

/**
 * Instantiates a sculpted Blender Metro coach cloned from `metro_cab.glb` or `metro_mid.glb`,
 * color-coded with **DMRC Yellow (`#facc15`)** or **Rapid Metro Blue (`#0284c7`)** line stripe,
 * stainless brushed-steel shell, glowing cabin interior windows, and LED headlamps/taillights.
 */
function instantiateMetroCoach(
  template: THREE.Object3D,
  accentHex: number,
  isNight: boolean,
  flipRear = false,
): THREE.Group {
  const wrap = new THREE.Group();
  const clone = template.clone(true);
  if (flipRear) clone.rotation.y = Math.PI;
  clone.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(clone);
  const center = box.getCenter(new THREE.Vector3());
  clone.position.set(-center.x, -box.min.y, -center.z);

  const steelMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.84, roughness: 0.22, envMapIntensity: 1.4 });
  const accentMat = new THREE.MeshStandardMaterial({ color: accentHex, metalness: 0.35, roughness: 0.22, emissive: new THREE.Color(accentHex), emissiveIntensity: isNight ? 0.32 : 0.08 });
  const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x0b1626, metalness: 0.2, roughness: 0.06, clearcoat: 1.0, transparent: true, opacity: 0.78 });
  const interiorMat = new THREE.MeshBasicMaterial({ color: isNight ? 0xffe8b0 : 0xe2e8f0, toneMapped: !isNight });
  const destMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24, toneMapped: false });
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff8dc, toneMapped: false });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2214, toneMapped: false });

  clone.traverse((raw) => {
    const m = raw as THREE.Mesh;
    if (!m.isMesh || !m.material) return;
    const mn = ((m.material as THREE.Material).name || '').toLowerCase();
    if (mn.includes('body_steel')) m.material = steelMat;
    else if (mn.includes('line_accent')) m.material = accentMat;
    else if (mn.includes('window_glass')) m.material = glassMat;
    else if (mn.includes('interior_glow')) m.material = interiorMat;
    else if (mn.includes('dest_led')) m.material = destMat;
    else if (mn.includes('headlight_led')) m.material = flipRear ? tailMat : headMat;
    else if (mn.includes('taillight_led')) m.material = flipRear ? headMat : tailMat;
  });

  wrap.add(clone);
  return wrap;
}

/**
 * Loads traffic_paths.json and creates instanced 12 km² highway light ribbons
 * plus 3 illuminated 3-car Rapid Metro corridor trains.
 */
export function initGisTrafficStreams(gisRoot: THREE.Group): void {
      // (C2) Flowing 12 km^2 NH-48/MG Road traffic streams + 3 illuminated Rapid Metro light-trains (+3 InstancedMesh calls!)
      (async () => {
        try {
          const tp = await fetch(`${TILE_BASE}traffic_paths.json`).then((r) => r.json());
          const parsePoly = (flat: number[]) => {
            const pts = [];
            let cum = [0];
            for (let i = 0; i < flat.length; i += 2) {
              pts.push([flat[i], flat[i + 1]]);
              if (i >= 2) cum.push(cum[cum.length - 1] + Math.hypot(flat[i] - flat[i - 2], flat[i + 1] - flat[i - 1]));
            }
            return { pts, cum, total: cum[cum.length - 1] };
          };
          const curK = timeOrder[runtime.timeIdx];
          const hCars: Array<any> = [];
          const addRoadCars = (segs: any[], count: number, speedMin: number, speedMax: number, laneOff: number) => {
            const polys = (segs || []).map((s: any) => ({ ...parsePoly(s.p), elev: s.e || 0 })).filter((p: any) => p.total > 80);
            if (!polys.length) return;
            const totLen = polys.reduce((a: number, b: any) => a + b.total, 0);
            for (let i = 0; i < count; i++) {
              let r = (i / count) * totLen;
              let chosen = polys[0];
              for (const pl of polys) { if (r <= pl.total) { chosen = pl; break; } r -= pl.total; }
              const dir = i % 2 === 0 ? 1 : -1;
              hCars.push({ poly: chosen, d: r, dir, speed: speedMin + (i % 7) / 6 * (speedMax - speedMin), laneOff: dir * laneOff, y: chosen.elev ? 6.95 : 0.78 });
            }
          };
          addRoadCars(tp.nh48, 175, 22, 28, 3.6);
          addRoadCars(tp.arterials, 145, 12, 17, 2.8);
          // Attach 3-draw-call InstancedMesh 3D sedans/autos/buses across ALL 62 city road segments!
          const nhCount = 175;
          const isArtFn = (idx: number) => idx >= nhCount;
          const { archetypes, localIndices } = assignCityTrafficSlots(hCars.length, isArtFn);
          for (let i = 0; i < hCars.length; i++) {
            hCars[i].kind = archetypes[i];
            hCars[i].archIdx = localIndices[i];
            hCars[i].halfLen = archetypes[i] === 'bus' ? 5.1 : (archetypes[i] === 'auto' ? 1.24 : 2.15);
          }
          const fleet = createCityTraffic3DFleet(gisRoot, hCars.length, isArtFn);
          (livingState as any).cityFleet = fleet;
          livingState.distCars = hCars;

          if (hCars.length > 0) {
            const trailTex = makeTaperedTrailTex();
            const mkRibbonGeo = () => {
              const p1 = new THREE.PlaneGeometry(1.0, 1.0); p1.rotateY(-Math.PI / 2); p1.rotateX(-Math.PI / 2);
              const p2 = new THREE.PlaneGeometry(1.0, 0.55); p2.rotateY(-Math.PI / 2);
              const g = new THREE.BufferGeometry();
              g.setAttribute('position', new THREE.Float32BufferAttribute([...p1.attributes.position.array, ...p2.attributes.position.array], 3));
              g.setAttribute('uv', new THREE.Float32BufferAttribute([...p1.attributes.uv.array, ...p2.attributes.uv.array], 2));
              g.setIndex([...Array.from(p1.index!.array), ...Array.from(p2.index!.array).map((v) => v + 4)]);
              p1.dispose(); p2.dispose();
              return g;
            };
            const hg = mkRibbonGeo();
            const tg = mkRibbonGeo();
            const hm = new THREE.MeshBasicMaterial({ map: trailTex, color: curK === 'day' ? 0x3a404a : 0xfff1cf, transparent: true, opacity: curK === 'day' ? 0.92 : 0.95, blending: curK === 'day' ? THREE.NormalBlending : THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: curK === 'day' });
            const tm = new THREE.MeshBasicMaterial({ map: trailTex, color: 0xff2214, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
            const hMesh = new THREE.InstancedMesh(hg, hm, hCars.length);
            const tMesh = new THREE.InstancedMesh(tg, tm, hCars.length);
            tMesh.visible = curK !== 'day' && curK !== 'morning';
            hMesh.frustumCulled = false; tMesh.frustumCulled = false;
            livingState.distHeadMat = hm; livingState.distHeadMesh = hMesh; livingState.distTailMesh = tMesh;
            gisRoot.add(hMesh); gisRoot.add(tMesh);
          }

          const rawMetroLines = (tp.metro || []).filter((s: any) => s && Array.isArray(s.p) && s.p.length >= 4);
          const isDark = curK !== 'day' && curK !== 'morning';
          const netRes = buildMetroNetwork(gisRoot, rawMetroLines, tp.stations || [], isDark);
          console.info(`[GIS] Metro network ready: piers=${netRes.pierCount} masts=${netRes.mastCount} stations=${netRes.stationCount} calls=+${netRes.drawCallsAdded}`);

          const mPolys = rawMetroLines
            .map((s: any, idx: number) => ({ ...parsePoly(s.p), lineSpec: classifyMetroLine(idx) }))
            .filter((p: any) => p.total > 260);
          const stations = tp.stations || [];
          if (mPolys.length > 0) {
            // Spawn 6 articulated trains across both DMRC Yellow Line (MG Rd) & Rapid Metro Blue Loop!
            const trains: Array<any> = [];
            for (let ti = 0; ti < Math.min(6, mPolys.length * 2); ti++) {
              const pl = mPolys[ti % mPolys.length];
              const offsetFrac = Math.floor(ti / mPolys.length) * 0.5;
              trains.push({
                poly: pl,
                lineSpec: pl.lineSpec,
                d: (offsetFrac * pl.total + (ti * 130)) % pl.total,
                dir: ti % 2 === 0 ? 1 : -1,
                speed: pl.lineSpec.kind === 'yellow' ? 16.5 : 14.0,
                vel: pl.lineSpec.kind === 'yellow' ? 16.5 : 14.0,
                dwell: 0,
                lastStIdx: -1,
                stations,
                coaches: [] as THREE.Group[],
              });
            }
            livingState.distTrains = trains;
            const liv = makeRapidMetroLiveryAtlas();
            const cg = new THREE.BoxGeometry(2.8, 3.4, 14.0);
            remapBoxGeoToAtlas(cg);
            const cm = new THREE.MeshStandardMaterial({
              map: liv.map, emissiveMap: liv.emap, emissive: new THREE.Color(0xffffff),
              emissiveIntensity: curK === 'day' ? 0.08 : (curK === 'morning' ? 0.35 : (curK === 'sunset' ? 1.05 : 1.45)),
              metalness: 0.45, roughness: 0.36,
            });
            const dtm = new THREE.InstancedMesh(cg, cm, trains.length * 4);
            dtm.frustumCulled = false;
            livingState.distTrainMesh = dtm;
            livingState.distTrainMat = cm;
            gisRoot.add(dtm);

            // Asynchronously upgrade box trains to sculpted 4-coach Blender GLBs (cab + mid + mid + rear cab)
            const gltfLoader = new GLTFLoader();
            gltfLoader.setMeshoptDecoder(MeshoptDecoder);
            Promise.all([
              gltfLoader.loadAsync('./assets/vehicles/metro_cab.glb'),
              gltfLoader.loadAsync('./assets/vehicles/metro_mid.glb'),
            ])
              .then(([cabGltf, midGltf]) => {
                for (const tr of trains) {
                  const accent = tr.lineSpec.accentHex;
                  const c0 = instantiateMetroCoach(cabGltf.scene, accent, isDark, false);
                  const c1 = instantiateMetroCoach(midGltf.scene, accent, isDark, false);
                  const c2 = instantiateMetroCoach(midGltf.scene, accent, isDark, false);
                  const c3 = instantiateMetroCoach(cabGltf.scene, accent, isDark, true);
                  tr.coaches = [c0, c1, c2, c3];
                  gisRoot.add(c0, c1, c2, c3);
                }
                dtm.visible = false;
                console.info(`[GIS] Upgraded ${trains.length} metro trains to sculpted 4-coach GLBs (DMRC Yellow + Rapid Blue)`);
              })
              .catch((err) => {
                console.warn('[GIS] Sculpted metro GLBs unavailable; keeping box fallback.', err);
              });

            // Subtle front headlamp + rear crimson taillight quads
            const lg = new THREE.PlaneGeometry(2.2, 2.2);
            const lm = new THREE.MeshBasicMaterial({
              map: makeSoftDotTex('rgba(255,255,255,1.0)', 'rgba(255,220,160,0.55)'),
              transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
            });
            const lampMesh = new THREE.InstancedMesh(lg, lm, trains.length * 2);
            const lc = new THREE.Color();
            for (let ti = 0; ti < trains.length; ti++) {
              lc.setHex(0xfff2d6); lampMesh.setColorAt(ti * 2, lc);
              lc.setHex(0xff281e); lampMesh.setColorAt(ti * 2 + 1, lc);
            }
            if (lampMesh.instanceColor) lampMesh.instanceColor.needsUpdate = true;
            lampMesh.visible = curK !== 'day';
            lampMesh.frustumCulled = false;
            livingState.distTrainLampMesh = lampMesh;
            gisRoot.add(lampMesh);
          }
          console.info(`[GIS] Traffic streams ready: cars3D=${hCars.length} (sedans=${fleet.counts.sedan}, autos=${fleet.counts.auto}, buses=${fleet.counts.bus}) metro_trains=${livingState.distTrains.length}`);
        } catch (err) {
          console.warn('[GIS] Traffic paths skipped:', err);
        }
      })();
}
