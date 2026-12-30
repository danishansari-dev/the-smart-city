import * as THREE from 'three';
import { TILE_BASE, livingState, runtime, timeOrder } from '../state/appState';
import { makeRapidMetroLiveryAtlas, makeSoftDotTex, makeTaperedTrailTex, remapBoxGeoToAtlas } from '../scene/shaders';
import { assignCityTrafficSlots, createCityTraffic3DFleet } from '../living/cityTraffic3D';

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

          const mPolys = (tp.metro || []).map((s: any) => parsePoly(s.p)).filter((p: any) => p.total > 260);
          const stations = tp.stations || [];
          if (mPolys.length > 0) {
            const trains = [];
            for (let ti = 0; ti < 3; ti++) {
              const pl = mPolys[ti % mPolys.length];
              trains.push({ poly: pl, d: (ti * pl.total / 3) % pl.total, dir: ti % 2 === 0 ? 1 : -1, speed: 14, vel: 14, dwell: 0, lastStIdx: -1, stations });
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
            const dtm = new THREE.InstancedMesh(cg, cm, trains.length * 3);
            dtm.frustumCulled = false;
            livingState.distTrainMesh = dtm;
            livingState.distTrainMat = cm;
            gisRoot.add(dtm);

            // Tiny front headlamp + rear crimson taillight quads (6 quads total -> +1 bloom call!)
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
