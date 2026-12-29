# Cloudflare R2 & OGC 3D Tiles 1.1 Streaming Architecture (`docs/R2_STREAMING_ARCHITECTURE.md`)

> **Billing Safety Notice:** Zero Cloudflare R2 buckets or paid billing were activated during Phase 2. The entire pipeline, CORS config, manifest generator, and dry-run sync kit are built, verified locally over cross-origin HTTP, and ready for one-command activation by the project owner.

## Architecture Blueprint

| Component | Locked Standard |
|---|---|
| **Measured Byte Budget (Step A)** | `3.58 MB` across `9` tiles (`2.14 MB` LOD1 + `1.44 MB` LOD2) ≈ **`398 KB` per `1 km²`** (`~237 KB` LOD1 + `~160 KB` LOD2). Extrapolated **2,700-tile Delhi–Gurugram NCR corpus ≈ `1.07 GB` (`10.7%` of Cloudflare R2's 10 GB Free Tier, `$0` egress)**. |
| **Object Key Layout & Caching** | `v1/tiles/{tile_id}_lod{1,2}.meshopt.glb` → `model/gltf-binary`, `Cache-Control: public, max-age=31536000, immutable` · `v1/tiles/tileset.json` & `manifest.json` → `application/json`, `Cache-Control: public, max-age=300, stale-while-revalidate=86400`. |
| **Hierarchical Sector Tilesets** | Flat `tileset.json` scales cleanly to `~100` tiles (`10 km × 10 km`). Beyond `100` tiles, emit a root `tileset.json` referencing `10 km × 10 km` sector sub-tilesets (`sectors/S{E10}_N{N10}/tileset.json`) per OGC 3D Tiles 1.1 so initial manifest downloads stay `< 30 KB`. |
| **`3DTilesRendererJS` Switch Criteria** | Keep the zero-dependency streamer in `index.html` through `50–100` tiles; adopt `3DTilesRendererJS` when nested sector sub-tilesets and screen-space error (SSE) frustum prioritization are required for full NCR streaming. |
| **Restricted-Zone Governance** | [`data/restricted_zones.geojson`](../data/restricted_zones.geojson) encodes India 2021 Geospatial Guidelines buffers (`120 m` UTM): `exclude_tile` (`gurugram_iaf_ammunition_depot`, `delhi_cantonment`, `igi_afs_palam_airside`) hard-blocks builds in `scripts/build_ring.py` and `scripts/validate_tiles.py`; `mask_footprints` (`lutyens_high_security`) strips intersecting footprints pending owner review. |

## Owner 5-Step R2 Activation Runbook (When Ready)
```bash
# 1. Create the R2 bucket (requires R2 enabled in Cloudflare dashboard; free up to 10 GB / $0 egress)
npx wrangler r2 bucket create thesmartcity-tiles

# 2. Apply CORS policy from config/r2_cors.json
npx wrangler r2 bucket cors put thesmartcity-tiles --file config/r2_cors.json

# 3. Bind custom domain (e.g., tiles.thesmartcity.dev) in Cloudflare R2 Settings -> Custom Domains

# 4. Set GitHub Actions Secrets:
#    R2_ACCOUNT_ID, R2_BUCKET=thesmartcity-tiles, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY

# 5. Preview dry-run, then execute upload and verify live via ?tileBase=
python scripts/sync_tiles_r2.py --dry-run
python scripts/sync_tiles_r2.py --execute
# Open: https://thesmartcity.pages.dev/?gis=1&tileBase=https://tiles.thesmartcity.dev/v1/tiles/&debug=1
```
