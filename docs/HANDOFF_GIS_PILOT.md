# Owner Handoff Memo — Delhi–Gurugram GIS Pilot (`feat/gis-pilot`)

> **Production Safety Guarantee:** Production `main` (`https://thesmartcity.pages.dev`) and `DLF_CyberCity.blend` / `cybercity.glb` remain **100% untouched**. All GIS pilot features live strictly behind opt-in query parameters (`?gis=1`, `?gis=lod2`, `?debug=1`) on the isolated Cloudflare Pages preview branch.

## Live Preview URLs
- **Baseline (default hero only, debug HUD):** [`https://feat-gis-pilot.thesmartcity.pages.dev/?debug=1`](https://feat-gis-pilot.thesmartcity.pages.dev/?debug=1)
- **GIS Pilot LOD1 (1,486 real Gurugram buildings, 2 km²):** [`https://feat-gis-pilot.thesmartcity.pages.dev/?gis=1&debug=1`](https://feat-gis-pilot.thesmartcity.pages.dev/?gis=1&debug=1)
- **GIS Pilot LOD2 (lightweight far-massing comparison):** [`https://feat-gis-pilot.thesmartcity.pages.dev/?gis=lod2&debug=1`](https://feat-gis-pilot.thesmartcity.pages.dev/?gis=lod2&debug=1)
- **Production (`main`, untouched):** [`https://thesmartcity.pages.dev`](https://thesmartcity.pages.dev)

---

## Verified Engineering Metrics (Steps 1 → 6)

### 1. Live WebGL Telemetry (True Full-Frame `autoReset = false`)
| Mode / URL | FPS | True `Calls` | True `Tris` | Delta vs Baseline | Errors |
|---|---:|---:|---:|---|---|
| **Baseline** (`/?debug=1`) | `69–72` | `1,292–1,303` | `89,462–90,806` | — | `0` console / `0` network |
| **GIS LOD1 Street** (`/?gis=1&debug=1`) | `67–71` | **`1,217`** | `105,891` | **`-75 calls (-5.8%)`**, `+16,429 tris` | `0` console / `0` network |
| **GIS LOD1 Aerial (180m)** (`/?gis=1&debug=1`) | `24` (sw GPU) | **`720`** | `66,441` | `-572 calls`, `-23,021 tris` | `0` console / `0` network |
| **GIS LOD2 Street** (`/?gis=lod2&debug=1`) | `26–27` | **`1,242–1,256`** | `104,228–105,286` | **`-50 calls (-3.9%)`**, `+14,766 tris` | `0` console / `0` network |

> Replacing the `191` fake `Skyline_` nodes and `40` `horizonGroup` silhouettes with the two merged real GIS tiles actually **reduced total draw calls by 75** while adding **1,486 real Gurugram buildings**!

### 2. Data Pipeline & Height Coverage (Zero Paid APIs, Zero Auth)
- **Tile 1 (`E704_N3154`, North — Gateway Tower / CyberHub):** `583` total (`9 excluded_hero`, `574 kept_gis`), **80.1%** Google Open Buildings 2.5D (2023) heights (`max = 60.0 m`). `default` dropped from `98.3%` → **`18.2%`**.
- **Tile 2 (`E704_N3153`, South — 9A/9B / 8A–C / Infinity / Cyber Greens / DLF Epitome):** `912` total (`0 excluded_hero`, `912 kept_gis`), **86.3%** Google 2.5D heights (`max = 96.0 m`). `default` only **`12.7%`**.
- **Ground-Truth Accuracy:** `DLF Gateway Tower` OSM `60.0 m` vs 2.5D **`62.5 m` (`+4%`)**; `Building 14` `54.4 m` vs `46.5 m` (`-15%`); `DLF Epitome` `osm:levels` `70.4 m` vs 2.5D **`91.5 m`** (captures real crown).
- **Compression (`gltf-transform` Meshopt):**
  - `E704_N3154_lod1`: `521.6 KB` → **`91.0 KB` (`-82.6%`)**, `4` draw calls
  - `E704_N3153_lod1`: `761.5 KB` → **`136.3 KB` (`-82.1%`)**, `5` draw calls
  - Combined `2 km²` = **`227.3 KB` total** (`~114 KB` / km² → ~`300 MB` for all `2,700` Delhi–Gurugram tiles on Cloudflare R2!).

### 3. Hero Optimization Test (Non-Destructive)
- `build/cybercity.opt.glb` (`scripts/test_hero_opt.py`): **`1,369 → 845` meshes (`-524` draw calls, `-38%`)**, `4.29 MB → 4.00 MB`, **`0` missing protected nodes** (`828 / 828` intact).

### 4. Governance & Documentation Added
- [`DATA_LICENSE.md`](../DATA_LICENSE.md) — separates Code (**MIT**), Map Data (**ODbL 1.0**), and Future Facade Photos (**CC-BY-SA 4.0**), plus India 2021 Geospatial Guidelines.
- [`docs/TILE_SPEC.md`](TILE_SPEC.md) — immutable `EPSG:32643` 1 km × 1 km contract for Cloudflare R2 & `3DTilesRendererJS`.
- [`data/world_origin.json`](../data/world_origin.json) & [`data/hero_exclusion_mask.geojson`](../data/hero_exclusion_mask.geojson) — locked `spine_station_gateway` transform (`yaw_deg_ccw = 120.9586°`, `scale = 1.0`).

---

## 3 Decisions Queued for Owner Sign-Off
1. **Merge `feat/gis-pilot` into `main`?** (Remains safely opt-in behind `?gis=1` with zero default production impact.)
2. **Promote `build/cybercity.opt.glb` to live `cybercity.glb`?** (After visual regression check — saves `-524` draw calls.)
3. **Generate the 3×3 Cyber City / DLF Phase 2–3 / MG Road ring (`7` extra 1 km tiles, `~800 KB` Meshopt, 100% free) and create the Cloudflare R2 bucket** for corridor-scale streaming toward Delhi?
