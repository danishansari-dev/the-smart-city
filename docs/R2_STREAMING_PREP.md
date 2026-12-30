# Step 4 — Cloudflare R2 Streaming & Regional Unfreeze Checklist

> **Current status:** 12 km² Gurugram core (`E703..E705 × N3152..N3155`, `11,533` buildings) remains **strictly frozen** on Cloudflare Pages until R2 custom-domain streaming is explicitly enabled by the repository owner. No paid R2 resources are created automatically.

## 1. Why Cloudflare R2 Before Expanding Beyond 12 km²
- **Delhi + Gurugram + Noida** exceeds **2,700 km²** (~2,700 tiles × 2 LODs + metadata JSONs).
- Cloudflare Pages Free limits deployments to **20,000 files** and **25 MiB per file**.
- Keeping the web app (`index.html`, Vite JS/CSS, Web Worker, `data/search.json`) on **Cloudflare Pages** and moving versioned 3D tiles (`tiles/v1/*.meshopt.glb`, `tiles/v1/meta/*.json`) to **Cloudflare R2** removes both limits cleanly.

## 2. Bucket & Custom Domain Setup (Manual Owner Step)
1. Create an R2 bucket (e.g., `thesmartcity-tiles`) in the Cloudflare Dashboard (free tier: **10 GB storage**, **10M Class B reads/month**).
2. Attach a **custom domain** (e.g., `tiles.thesmartcity.example` — do **NOT** use `r2.dev`, which bypasses Cloudflare edge caching).
3. Add a **Cloudflare Cache Rule** for the custom domain:
   - Match: URI Path starts with `/v1/`
   - Cache Eligibility: **Eligible for cache** (important because Cloudflare skips `.json` by default!)
   - Edge TTL: `1 year` for immutable versioned paths (`/v1/E*_lod*.meshopt.glb`, `/v1/meta/*.json`)
   - CORS Header: `Access-Control-Allow-Origin: https://thesmartcity.pages.dev` (plus `http://localhost:5173` for dev)

## 3. Publishing Tiles (`scripts/sync_tiles_r2.py`)
1. Bake new tiles with `_FEATURE_ID_0` and `_STYLE_ID`: `python scripts/build_ring.py ...`
2. Pass the validation gate: `python scripts/validate_tiles.py --tiles-dir tiles`
3. Upload immutable versioned assets via `scripts/sync_tiles_r2.py` (with explicit dry-run first).
4. Point the web app with zero code edits using `?tileBase=https://<custom-domain>/v1/`.

## 4. Floating Origin Gate (Required Before Delhi / Noida)
- Rapier3D's JS build stores rigid-body transforms in **32-bit floats** (~`0.001 m` jitter begins beyond ~`8–16 km` from `(0, 0, 0)`).
- `src/gis/floatingOrigin.ts` provides pure rebasing math (`shouldRebaseOrigin`, `rebasePoint`, `WORLD_REBASE_THRESHOLD_M = 2000`) ready to wire into `tileStreamer.ts` & `driveMode.ts` before unlocking tiles past `12 km²`.

## 5. Regulatory & Licensing Gate
- **India 2021 Geospatial Guidelines:** Flag defense/sensitive zones (e.g., Delhi Cantt) in `data/restricted_zones.geojson` before tile generation; never add restricted attributes or scrape Google Street View / Google 3D Tiles.
- **License separation:** Code & procedural assets (`MIT`), building/road/height data (`ODbL 1.0`), vehicles (`CC-BY 4.0`), Rocketbox avatars (`MIT`).
