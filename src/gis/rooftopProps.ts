import * as THREE from 'three';
import { gisState } from '../state/appState';
import type { BuildingMetaRow } from './buildingMeta';

export interface RooftopPropPlacement {
  kind: 'tank' | 'hvac' | 'solar';
  x: number;
  y: number;
  z: number;
  scale: number;
  yaw: number;
}

const MAX_TANKS = 650;
const MAX_HVAC = 650;
const MAX_SOLAR = 600;
const PROP_RADIUS_M = 680;
const REPACK_MOVE_M = 25;

/**
 * Deterministic lightweight hash in [0, 1) keyed by a building GERS string + integer salt.
 */
export function hashGers(gers: string, salt = 0): number {
  let h = (2166136261 ^ salt) >>> 0;
  for (let i = 0; i < gers.length; i++) {
    h ^= gers.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h >>> 0) / 4294967296;
}

/**
 * Pure zero-DOM helper that computes deterministic rooftop water tank (Sintex) and
 * HVAC chiller/mumty placements from a tile metadata row without needing an extra JSON asset.
 */
export function computeRooftopProp(
  tileDx: number,
  tileDy: number,
  row: BuildingMetaRow,
): RooftopPropPlacement | null {
  if (!row || row.a < 28 || row.h < 4.5) return null;
  const r = hashGers(row.gers, 1);
  // Skip ~30% of roofs naturally so skylines aren't overly uniform
  if (r < 0.28) return null;

  const isTank = row.s === 2 || row.s === 3;
  const ox = (hashGers(row.gers, 2) - 0.5) * Math.max(0.5, row.half[0] * 0.72);
  const oz = (hashGers(row.gers, 3) - 0.5) * Math.max(0.5, row.half[2] * 0.72);
  const x = tileDx + row.c[0] + ox;
  const z = -tileDy + row.c[2] + oz;
  const y = row.h;
  const scale = isTank
    ? 0.78 + hashGers(row.gers, 4) * 0.45
    : 0.90 + hashGers(row.gers, 5) * 1.15;
  const yaw = hashGers(row.gers, 6) * Math.PI * 2;
  return { kind: isTank ? 'tank' : 'hvac', x, y, z, scale, yaw };
}

let tankMesh: THREE.InstancedMesh | null = null;
let hvacMesh: THREE.InstancedMesh | null = null;
let solarMesh: THREE.InstancedMesh | null = null;
let lastCamX = Number.POSITIVE_INFINITY;
let lastCamZ = Number.POSITIVE_INFINITY;
let lastMetaCount = -1;
const _dummy = new THREE.Object3D();
const _localCam = new THREE.Vector3();

/**
 * Computes a deterministic tilted monocrystalline solar PV rack placement strictly inside
 * a flat roof's half-extents minus a 1.5 m safety parapet margin (zero floating panels!).
 */
export function computeSolarRackProp(
  tileDx: number,
  tileDy: number,
  row: BuildingMetaRow,
): RooftopPropPlacement | null {
  if (!row || (row.s !== 0 && row.s !== 1 && row.s !== 4)) return null;
  if (row.a < 90 || row.h < 6.0 || row.half[0] < 3.5 || row.half[2] < 3.5) return null;
  if (hashGers(row.gers, 11) < 0.38) return null;
  const maxOx = Math.max(0, row.half[0] - 2.6);
  const maxOz = Math.max(0, row.half[2] - 2.6);
  const ox = (hashGers(row.gers, 12) - 0.5) * 2.0 * maxOx;
  const oz = (hashGers(row.gers, 13) - 0.5) * 2.0 * maxOz;
  return {
    kind: 'solar',
    x: tileDx + row.c[0] + ox,
    y: row.h + 0.08,
    z: -tileDy + row.c[2] + oz,
    scale: 0.9 + hashGers(row.gers, 14) * 0.55,
    yaw: 0, // South-facing India solar tilt!
  };
}

function ensurePropMeshes(): void {
  if (!gisState.root || (tankMesh && hvacMesh && solarMesh)) return;

  // Classic Indian rooftop ribbed water tank (Sintex cylinder — +1 InstancedMesh call)
  const tankGeo = new THREE.CylinderGeometry(0.62, 0.66, 1.35, 8);
  tankGeo.translate(0, 0.675, 0);
  const tankMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.62,
    metalness: 0.05,
  });
  tankMesh = new THREE.InstancedMesh(tankGeo, tankMat, MAX_TANKS);
  tankMesh.name = 'GIS_RooftopWaterTanks';
  tankMesh.count = 0;
  tankMesh.frustumCulled = false;

  // Metallic rooftop HVAC chiller / stair mumty unit (+1 InstancedMesh call)
  const hvacGeo = new THREE.BoxGeometry(2.4, 1.35, 1.8);
  hvacGeo.translate(0, 0.675, 0);
  const hvacMat = new THREE.MeshStandardMaterial({
    color: 0x9aa4b2,
    roughness: 0.52,
    metalness: 0.45,
  });
  hvacMesh = new THREE.InstancedMesh(hvacGeo, hvacMat, MAX_HVAC);
  hvacMesh.name = 'GIS_RooftopHvacUnits';
  hvacMesh.count = 0;
  hvacMesh.frustumCulled = false;

  // Tilted dark monocrystalline Solar PV rack (+1 InstancedMesh call, South-facing Gurugram pitch ~24°)
  const solarGeo = new THREE.BoxGeometry(3.8, 0.12, 2.2);
  solarGeo.rotateX(0.42);
  solarGeo.translate(0, 0.62, 0);
  const solarMat = new THREE.MeshStandardMaterial({
    color: 0x162238,
    roughness: 0.22,
    metalness: 0.78,
  });
  solarMesh = new THREE.InstancedMesh(solarGeo, solarMat, MAX_SOLAR);
  solarMesh.name = 'GIS_RooftopSolarArrays';
  solarMesh.count = 0;
  solarMesh.frustumCulled = false;

  gisState.root.add(tankMesh, hvacMesh, solarMesh);
}

/**
 * Updates pooled rooftop prop InstancedMeshes (+2 draw calls total, < 220 m radius).
 * Repacks buffers ONLY when the camera moves > 25 m or new tile metadata finishes loading.
 */
export function updateRooftopProps(cameraWorldPos: THREE.Vector3): void {
  if (!gisState.root || gisState.metaByTile.size === 0) return;
  ensurePropMeshes();
  if (!tankMesh || !hvacMesh || !solarMesh) return;

  gisState.root.worldToLocal(_localCam.copy(cameraWorldPos));
  const moved = Math.hypot(_localCam.x - lastCamX, _localCam.z - lastCamZ);
  if (moved < REPACK_MOVE_M && gisState.metaByTile.size === lastMetaCount) return;

  lastCamX = _localCam.x;
  lastCamZ = _localCam.z;
  lastMetaCount = gisState.metaByTile.size;

  const tankPalette = [0xf1f5f9, 0x1e293b, 0x0284c7, 0xdbeafe];
  const tmpCol = new THREE.Color();
  let tIdx = 0;
  let hIdx = 0;
  let sIdx = 0;

  for (const tile of gisState.tiles as Array<{ id: string; dx: number; dy: number }>) {
    const rows = gisState.metaByTile.get(tile.id);
    if (!rows) continue;
    // Fast tile-level reject before iterating individual roofs
    if (
      _localCam.x < tile.dx - PROP_RADIUS_M ||
      _localCam.x > tile.dx + 1000 + PROP_RADIUS_M ||
      _localCam.z < -tile.dy - 1000 - PROP_RADIUS_M ||
      _localCam.z > -tile.dy + PROP_RADIUS_M
    ) {
      continue;
    }

    for (let i = 0; i < rows.length; i++) {
      if (tIdx >= MAX_TANKS && hIdx >= MAX_HVAC && sIdx >= MAX_SOLAR) break;
      const row = rows[i];
      const wx = tile.dx + row.c[0];
      const wz = -tile.dy + row.c[2];
      if (Math.hypot(wx - _localCam.x, wz - _localCam.z) > PROP_RADIUS_M) continue;

      const prop = computeRooftopProp(tile.dx, tile.dy, row);
      if (prop) {
        _dummy.position.set(prop.x, prop.y, prop.z);
        _dummy.rotation.set(0, prop.yaw, 0);
        _dummy.scale.setScalar(prop.scale);
        _dummy.updateMatrix();

        if (prop.kind === 'tank' && tIdx < MAX_TANKS) {
          tankMesh.setMatrixAt(tIdx, _dummy.matrix);
          tmpCol.setHex(tankPalette[Math.floor(hashGers(row.gers, 9) * tankPalette.length) % tankPalette.length]);
          tankMesh.setColorAt(tIdx, tmpCol);
          tIdx++;
        } else if (prop.kind === 'hvac' && hIdx < MAX_HVAC) {
          hvacMesh.setMatrixAt(hIdx, _dummy.matrix);
          hIdx++;
        }
      }

      if (sIdx < MAX_SOLAR) {
        const sp = computeSolarRackProp(tile.dx, tile.dy, row);
        if (sp) {
          _dummy.position.set(sp.x, sp.y, sp.z);
          _dummy.rotation.set(0, sp.yaw, 0);
          _dummy.scale.setScalar(sp.scale);
          _dummy.updateMatrix();
          solarMesh.setMatrixAt(sIdx, _dummy.matrix);
          sIdx++;
        }
      }
    }
  }

  tankMesh.count = tIdx;
  hvacMesh.count = hIdx;
  solarMesh.count = sIdx;
  tankMesh.instanceMatrix.needsUpdate = true;
  if (tankMesh.instanceColor) tankMesh.instanceColor.needsUpdate = true;
  hvacMesh.instanceMatrix.needsUpdate = true;
  solarMesh.instanceMatrix.needsUpdate = true;
}
