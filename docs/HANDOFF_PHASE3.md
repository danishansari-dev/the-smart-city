# Phase 3 Handoff — Hyperreal 9 km² Gurugram Explorer (`feat/phase3-hyperreal`)

> **Safety & Cost Status Banner:** Production `main` (`2dc533a` / `https://thesmartcity.pages.dev`) and live `cybercity.glb` remain **100% untouched**. Zero paid cloud resources, Cloudflare R2 buckets, or repository secrets have been activated. The entire 3×3 multi-tile ring (`3.976 MB` across 22 files) + optimized hero (`4.08 MB`) fit comfortably inside Cloudflare Pages' free tier well under the 25 MiB per-file limit even before R2 streaming is enabled.

## 1. One-PR Preview Matrix & CI Status
Because `feat/phase3-hyperreal` builds directly on top of `feat/phase2-gis-scale`, **only one Pull Request (`feat/phase3-hyperreal` → `main`) needs to be reviewed and merged** to ship Phases 2 and 3 together.

| Mode / Option | Preview URL | Purpose |
|---|---|---|
| **Default Baseline** | `https://feat-phase3-hyperreal.thesmartcity.pages.dev/?debug=1` | Non-breaking hero CyberHub scene (`ENABLE_GIS` off by default) |
| **Hero Opt Only** | `https://feat-phase3-hyperreal.thesmartcity.pages.dev/?hero=opt&debug=1` | Validates `preview/cybercity.opt.glb` (`1,369 → 962` meshes, `4.29 → 4.08 MB`, all `191 Skyline_ / 132 Car_ / 102 CH_Bulb` intact) |
| **Recommended Full 9 km² Preview** | `https://feat-phase3-hyperreal.thesmartcity.pages.dev/?gis=1&hero=opt&debug=1` | Complete 3×3 Gurugram ring (`7,974` real buildings, OSM fabric, instanced trees, golden NH-48 ribbons, pulsing beacons, 12 text-only signs, clickable drawer + `Fly Over`) |

- **CI Gate:** `.github/workflows/validate-tiles.yml` validates all 18 GLBs, `tileset.json` (OGC 3D Tiles 1.1), `env_scatter.json`, `assets/foliage_kit.glb`, `data/landmarks_3x3.json`, and 3 `exclude_tile` restricted zones (`delhi_cantonment`, `igi_afs_palam_airside`, `gurugram_iaf_ammunition_depot`). Latest verified Step 3D run: `52561009945` (GREEN, 19s); Step 3E push run tracked on GitHub Actions.
- **License Separation (`DATA_LICENSE.md`):** Code & original hero assets (**MIT**), OSM / Overture / Google 2.5D footprints & heights (**ODbL 1.0**), future street photos (**CC-BY-SA 4.0**), and **text-only nominative architectural labels** (zero scraped corporate logos or third-party SVGs).

## 2. Final Metrics Summary (Phases 1 → 3)
| Layer | Verified Metric |
|---|---|
| **3×3 Multi-Tile Ring (`E703..E705 × N3153..N3155`)** | `7,974` real Gurugram buildings (`~86%` real heights via OSM / Overture / Google 2.5D 2023, `165` `glass_office` towers), `18` Meshopt GLBs (`LOD1 = 2.41 MB`, `LOD2 = 1.45 MB`, root `3000×3000×104.5 m`) |
| **OSM Urban Fabric (Step 3A)** | `79` major roads, `1,540` minor streets, `11` elevated flyovers, `12` Rapid Metro viaduct segments (`Y=[8.15..9.75] m` flush with hero `Metro_Deck`), `55` green parks (`unary_union` zero-Z-fighting) |
| **Architectural Realism (Step 3B)** | Chromatic Gurugram palettes, stepped crowns (`≥36 m`), hash-offset penthouses, paired day/night `map`+`emissiveMap` 3-zone facades (`0–4.8 m` lit lobbies, `16×12 m` suite occupancy breakup, `0.0` Day glow), rooftop LED crowns, high-alt Monsoon rain |
| **Instanced Foliage, Lighting & Beacons (Step 3C)** | `tiles/assets/foliage_kit.glb` (`10.0 KB`, 3 flat-shaded pure-white prototypes) + `tiles/env_scatter.json` (`92.1 KB`): **`2,095` trees** (`1,495` park + `600` boulevard), **`1,274` tiered lamps** (`tier0=332`, `tier1=565`, `tier2=377`), **`29` pulsing `≥45 m` DGCA crimson beacons** (`+7` draw calls across 9 km²) |
| **Curated 3×3 Landmarks & Signage (Step 3D/3E)** | `data/landmarks_3x3.json`: **`13` active matched** (`12` MIT-clean text-only double-sided signs in one `2048×1024` Canvas atlas, `+2` draw calls, zero-draw-call `Box3` proxy picking, `Landmarks (13)` menu + `Fly Over`). Honest exclusions: `the_leela_ambience` (`matched: false`, avoids MLCP mislabel), `metro_phase_2` (`in_ring: false`, `N=3152996.2` — `3.8 m` south of ring), hero echoes (`hero_echo: true, show_sign: false`) |
| **Cloudflare R2 Dry-Run (`scripts/sync_tiles_r2.py`)** | **`3.976 MB`** (`22` files: `19` GLBs + `3` manifests, **`0.0388%`** of 10 GB free tier), avg `440.2 KB / km²`, projected **2,700 NCR tiles = `1.134 GB` (`11.3%`, `$0` egress)** |

### `#debug-hud` Telemetry Snapshot (`0` Console / `0` Network Errors)
| View / Theme | Calls | Tris | FPS (Headless Software WebGL) |
|---|---|---|---|
| **Aerial Day (`Alt 190m · Stopped`)** | `505` | `281,690` | `24` |
| **Aerial Sunset (`Alt 190m · Stopped`)** | `507` | `283,716` | `25` |
| **Aerial Night (`Alt 190m · Stopped`)** | `508` | `283,716` | `23` |
| **Aerial Monsoon (`Alt 190m · Stopped`)** | `508` | `283,992` | `26` |
| **Street NH-48 (Night)** | `1,546` | `358,088` | `24` |

> *Telemetry Footnote:* Automated browser QA runs under headless/software WebGL (`~23–26 FPS`). Hardware-GPU sessions observed **`64–67+ FPS`** in Step 3A; street-level NH-48 draw calls (`~1,546`) are driven primarily by hero `cybercity.opt.glb` meshes plus animated traffic/NPCs rather than the 9 km² GIS ring (`+5–7` calls via `InstancedMesh`).

## 3. Ordered Owner Sign-Off Decisions
1. **Merge PR `feat/phase3-hyperreal` → `main`:** Non-breaking merge (`?gis=1` / `?hero=opt` remain opt-in, plus one-click **`Explore 9 km²` / `Hero Only`** URL-reload toggle button).
2. **Promote `preview/cybercity.opt.glb` → `cybercity.glb`:** Saves `407` draw calls (`1,369 → 962` meshes) and `210 KB` (`4.29 → 4.08 MB`) with all hero animations/signs/skylines intact; delete `preview/cybercity.opt.glb` after promotion.
3. **Choose default landing mode:** Keep `Explore 9 km²` opt-in on `/` initially, or flip `ENABLE_GIS` default-on after testing on hardware GPUs.
4. **Activate Phase 4 NCR Corridor Scaling (when ready):** Follow `docs/R2_STREAMING_ARCHITECTURE.md` to create Cloudflare R2 bucket + add 4 `R2_*` GitHub Secrets, expand south to add `E704_N3152` (bringing `Rapid Metro · Phase 2` online), and dispatch `.github/workflows/build-tiles.yml` northward (hard-blocked automatically over Delhi Cantonment, IGI/Palam airside, and IAF Depot).

## 4. Recommended Post-Merge Phase 4 Engineering Order
1. **Sector sub-tilesets (`10 km × 10 km`)** for `tileset.json` (keeps initial manifests tiny beyond 50–100 tiles) + adopt `3DTilesRendererJS` once nested hierarchy is live.
2. **Quadrant-batched hero optimization** (`NE/NW/SE/SW` spatial splits in `preview/cybercity.opt.glb`) if street-level draw calls need further reduction on mobile GPUs.
