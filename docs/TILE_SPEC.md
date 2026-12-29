# Multi-Tile Architecture Specification (`docs/TILE_SPEC.md`)

Immutable `1 km × 1 km` grid contract for scaling **The Smart City** across the Delhi–Gurugram (NCR) corridor on **Cloudflare R2** and **`3DTilesRendererJS`** without ever regenerating existing tiles.

| Spec Section | Locked Standard |
|---|---|
| **CRS & Grid** | `EPSG:32643` (UTM Zone 43N), axis-aligned `1000 m × 1000 m` integer grid |
| **Tile ID Format** | `E{floor(Easting/1000)}_N{floor(Northing/1000)}` (e.g., `E704_N3154`, `E704_N3153`) |
| **Polygon Ownership** | Centroid-in-tile `[E_tile, E_tile + 1000) × [N_tile, N_tile + 1000)`; whole footprints only — never clip buildings across tile seams |
| **Local Axes & Foundation Skirt** | Blender Z-up (`+X East, +Y North, +Z Up`, `Z = -0.5 m` foundation skirt, no bottom faces) → glTF/Three.js Y-up (`+X East, +Y Up, -Z North`), strictly True-North (`yaw = 0`). Hero alignment lives solely in [`data/world_origin.json`](../data/world_origin.json). |
| **Height Fallback Chain** | 1. `osm:height` → 2. `osm:levels × 3.2 m` → 3. `overture:height` → 4. `overture:num_floors × 3.2 m` → 5. `google_ob25d:2023` (p80, `presence >= 0.50`, `[3, 100] m`) → 6. `default:class_area` (±12% deterministic jitter). `height_source` is required on every building. |
| **LOD & Draw-Call Caps (v1.4)** | **`lod0`**: future hand-built hero overrides · **`lod1`**: chromatic palette buildings + stepped crowns (`>= 36 m`) + hash-offset penthouses (`>= 24 m` & `>= 400 m²`) + rooftop LED bands / DGCA `>= 45 m` red aviation beacons (`mat_rooftop_accent`) + muted North-Indian turf parks / minor & major roads / flyovers / Rapid Metro viaducts, `<= 10` merged material meshes (draw calls), Meshopt (`<= 1,000 KB`) · **`lod2`**: `>= 6 m` & `>= 40 m²` + parks/major roads, `<= 4` merged meshes, Meshopt (`<= 1,000 KB`) |
| **Instanced Env Scatter (v1.4)** | `tiles/assets/foliage_kit.glb` (`<= 35 KB`, 3 flat-shaded pure-white prototypes: `TreeTrunk`, `CanopyBroadleaf`, `CanopyAvenue`, `POSITION+NORMAL`) + `tiles/env_scatter.json` (`<= 220 KB`, anchor-relative tuples: `<= 2,400` trees, `<= 1,800` tiered lamps, `>= 45 m` DGCA beacons). Rendered ring-wide in `+7` `InstancedMesh` calls inside `gisRoot`. |
| **Required GLB Attributes** | `POSITION`, `NORMAL`, `COLOR_0` (per-building deterministic hash tint), `TEXCOORD_0` (world-meter UVs; preserve via `gltf-transform --keep-attributes`) |
| **R2 / Streaming Layout** | `tiles/{tile_id}/{tile_id}_lod{1,2}.meshopt.glb`, `tiles/manifest.json` (and future `tileset.json` for `3DTilesRendererJS`), with `"restricted": true` manifest flag to skip sensitive/defense zones |

## Runtime Alignment Transform (Three.js)
- Never bake `world_origin.json` yaw or translation into tile GLBs.
- Position each tile inside a single `gisRoot` `THREE.Group` at `(origin_utm[0] - E0, 0, -(origin_utm[1] - N0))` and apply `gisRoot.position.set(tx, 0, tz)` and `gisRoot.rotation.y = degToRad(yaw_deg_ccw)`.
- Pilot values (`data/world_origin.json`): `spine_station_gateway`, `scale = 1.0`, `yaw_deg_ccw = 120.9586°`, `translate_three_xz = [45.0, 52.0]`.

## Build Commands (Zero Paid APIs)
```powershell
# 1. Enrich OSM + Overture + Google 2.5D (2023, ODbL 1.0)
python scripts/enrich_heights_25d.py --tiles E704_N3154 E704_N3153

# 2. Generate headless Blender tile GLBs (zero external Python deps)
D:\Blender\blender.exe --background --factory-startup --python scripts/build_tile_glb.py -- `
  --tiles data/tiles/E704_N3154.enriched.json data/tiles/E704_N3153.enriched.json `
  --out-dir build/tiles
```
