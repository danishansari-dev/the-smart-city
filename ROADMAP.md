# The Smart City — Open Source Roadmap

Our goal is to build the most **visually faithful, open-source 3D street & sky explorer of DLF Cyber Hub & Cyber City, Gurugram** — accessible straight in the browser with smooth open-world navigation.

## Design Philosophy (Scope & Non-Goals)

### ✅ Core Focus
- **Accurate External Architecture:** Buildings should look like their real-world counterparts — silhouettes, glass tints, stone/metal cladding, setbacks, crowns, spires, canopies, and landscaping.
- **Real-World Signage & Branding:** Accurate exterior logos, tower names, rooftop illuminated signs, and CyberHub restaurant/retail storefront signs where they actually sit in Gurugram.
- **Seamless Free-Roam Exploration:** Fluid walking (`3rd` / `1st` person), smooth mini-jet flying, future drivable cars, live mini-map, animated Rapid Metro, and street traffic.
- **Immersive Atmosphere:** Dynamic themes (`Sunset`, `Morning`, `Day`, `Night`, `Neon`, `Emerald`, `Monsoon`), sky effects, reflections, and ambient audio.

### 🚫 Out of Scope (Non-Goals)
- **No missions, quests, scores, or combat** — this is a pure real-world exploration experience.
- **No building interiors** — effort goes 100% into hyper-realistic exteriors, plazas, streets, signage, and skyline views.

---

## Roadmap Phases

### Phase 1 — CyberHub & Core Skyline Foundation *(Done)*
- [x] Real-inspired **DLF Gateway Tower** (ship-bow plan, fluted granite base, ziggurat glass tiers, halo rings, spire)
- [x] **DLF CyberHub** plaza, stepped amphitheater, dining/mall wings, timber pergolas, warm string lights
- [x] **Building 9A/9B** twin towers with central circular reflecting pool
- [x] **Building 10A/10B/10C**, **Cyber Greens**, **Infinity Tower**, and **Rapid Metro** viaduct + station + animated train
- [x] Walk Mode (`3rd`/`1st` person), **Mini-Jet Plane Mode** (`↑`/`↓` climb/descend, `A`/`D` bank turn, `Shift` turbo FOV)
- [x] 7 atmospheric themes, celestial sky disc, drifting clouds, shooting stars, monsoon rain, ambient Web Audio synth music, live 2D mini-map
- [x] Public MIT GitHub repo & live deployment on Cloudflare Pages

### Phase 2 — Real-World Facade & Signage Accuracy *(Next — Community Welcome!)*
- [x] **Clickable Building Info Drawer:** Click any building, CyberHub wing, or Rapid Metro station (in Walk or Plane Mode) to view architecture details & companies/brands highlights
- [ ] Replace generic shop labels (`CAFE`, `PIZZA`, `BAR`, etc.) with verified real **DLF CyberHub** storefront layouts, colors, awnings & exterior signage
- [ ] **Community Directory & Verified Ownership Submissions:** Allow viewers, contributors, and verified business/building owners to submit updated logos, exterior signage, and tenant lists (via moderated form or GitHub PR)
- [ ] Add accurate exterior logos & facade bands on **Gateway Tower**, **Building 8**, **Building 9A/9B**, **Building 10**, **Cyber Greens**, and **Infinity Towers**
- [ ] Upgrade street-level realism: real entrance gates, bollards, planters, directional signboards, footbridges, and Rapid Metro station branding
- [ ] Add crisp high-res PBR facade & pavement textures (keeping total `.glb` optimized for fast web load)

### Phase 3 — Living Streets & Drivable Vehicles
- [ ] **Drivable cars** along NH-48 and internal Cyber City roads (GTA-style seamless hop-in/out between Walk, Drive & Plane modes)
- [ ] Ambient **pedestrian crowds** strolling CyberHub walkways and plaza seating
- [ ] Better **third-person camera smoothing** & mobile touch joystick support
- [ ] Subtle environmental audio (distant traffic hum, metro swoosh, breeze at high altitude)

### Phase 4 — Scaling Across Delhi–Gurugram (NCR) *(Hybrid OpenStreetMap & Overture Architecture)*
- [x] Regional corridor blueprint: [`data/delhi_gurugram_corridor.json`](data/delhi_gurugram_corridor.json) (11 core districts from DLF Cyber City to Connaught Place & India Gate)
- [x] Open-source Overpass tile fetcher: [`scripts/fetch_osm_tile.py`](scripts/fetch_osm_tile.py) (`python scripts/fetch_osm_tile.py cyber-city`)
- [x] Run and validate pilot `1km × 1km` tile (`cyber-city`) — saved [`data/tiles/cyber-city.json`](data/tiles/cyber-city.json) (**785 buildings, 467 roads, 3 stations**; height tags: 2 `osm:height`, 15 `osm:levels`, 768 `default` — confirming Overture/Google 2.5D height fallback is essential)
- [ ] Generate real **road & building footprint base tiles** (`1km × 1km` chunks) across NH-48, Golf Course Road, Yellow Line & Central Delhi
- [ ] Stream `.glb` / 3D Tiles dynamically (evaluate [`3DTilesRendererJS`](https://github.com/NASA-AMMOS/3DTilesRendererJS) first) so the browser stays smooth at 60 FPS
- [ ] Community-contributed hero districts: **Ambience Mall**, **DLF Cyber Park**, **MG Road**, **Horizon Center**, **Sector 29**, **Aerocity / IGI T3**, **Qutub Minar**, **India Gate**, and **Connaught Place**

#### Delhi–Gurugram GIS Data Sources
| Need | Primary Open Source | Key Caveats |
|---|---|---|
| **Building Footprints** | [Overture Buildings](https://docs.overturemaps.org/guides/buildings/) | ODbL share-alike; ML-derived outlines may need manual cleanup on hero buildings |
| **Building Heights** | OSM `height` / `building:levels`, Overture, then [Google Open Buildings 2.5D](https://developers.google.com/earth-engine/datasets/catalog/GOOGLE_Research_open-buildings-temporal_v1) | Expect missing tags; 2.5D raster has ~4m effective resolution, stops at 2023, and caps at 100m |
| **Roads, Metro & Landmarks** | OSM (Geofabrik extract or Overpass API) | Manually review elevated viaducts/flyovers (`layer` and `bridge` tags) |
| **Metro Stops & Routes** | [Delhi Open Transit Data (GTFS)](https://otd.delhi.gov.in/) | Verify coverage for Gurugram Rapid Metro |
| **Terrain** | Copernicus DEM GLO-30 | 30m surface model (DSM) — buildings and tree canopy leak into elevations |
| **Facades & Signage** | Original contributor photos first, then [Mapillary](https://help.mapillary.com/hc/en-us/articles/115001770409-CC-BY-SA-license-for-open-data) | Mapillary imagery is CC-BY-SA (attribution required; derived textures stay share-alike) |

> **Source restriction:** Do **not** trace or extract data from Google Street View, Google Earth, or Google 3D Tiles — their terms prohibit creating an open dataset from them.

#### Prioritized 5-Step Architecture Blueprint (Claude Sonnet 5.6 Max · 12 km² Frozen)
1. **[x] Step 1 — Stable Per-Building Feature IDs & Perf HUD (`v1.5.0-feature-ids`):**
   - Baked float vertex attribute `_FEATURE_ID_0` (`0..N-1` per tile; `-1` for roads/parks/viaducts/LED accents) into both LOD1 & LOD2 GLBs via headless Blender 5.3.1 (preserved through `gltf-transform dedup` + `meshopt`, loaded as `_feature_id_0` in Three.js `0.169`).
   - Emitted compact `tiles/meta/{tile}.json` (12 tiles, 11,533 buildings exact match) keyed by `fid` with `gers`, `s`, `h`, `hs`, `f`, `a`, `c`, `half`, `n`, `cls`.
   - Click any GIS building to highlight its reusable 3D wireframe box and inspect real metadata + `"Fly Over"`.
2. **[x] Step 2 — Instant Client-Side Search & Fly-To (`v1.6.0-minisearch`):**
   - Generated compact `data/search.json` (113 destinations, 27.6 KB raw / 7.6 KB gzipped) indexing 83 named buildings, 18 landmarks, 12 hero spots, and 4 Rapid Metro stations.
   - Off-main-thread `MiniSearch` Web Worker (`searchWorker-*.js`), minimal `Search [/]` pill, fuzzy typo tolerance, 3D highlight box, and level-pitch `"Fly Over"`.
3. **[x] Step 3 — Gurugram 5-Style Facade Shader, Props & Lighting (`v1.7.0-gurugram-5styles`):**
   - Baked separate `_STYLE_ID` float attribute (`0..4`, keeping `COLOR_0` strictly RGB) across all 24 GLBs.
   - Procedural 5-style shader (tangent-free glass interior mapping, retail fascia, builder floor stilt+balconies, urban village shutters, `fwidth`-damped corrugated industrial) with `uDuskFactor == 0.0` in `day`.
   - Instanced rooftop Sintex water tanks & HVAC chillers (`+2` draw calls total, `< 220 m`, repacked on `> 25 m` move).
4. **[x] Step 4 Prep — Cloudflare R2 Streaming Checklist & Floating Origin:**
   - Added [`docs/R2_STREAMING_PREP.md`](docs/R2_STREAMING_PREP.md), `public/_headers` (no-cache HTML + immutable assets), `data/overrides.yaml` (GERS-keyed), and `src/gis/floatingOrigin.ts` — ready when owner authorizes Delhi/Noida expansion beyond 12 km².
5. **[x] Step 5A & 5B — Curved CNG Auto-Rickshaw, Contact-AO, Shadow Snapping & Solar PV (`v1.8.0` / `v1.8.1`):**
   - Original MIT curved Blender 5.3.1 CNG Auto-Rickshaw (`assets/vehicles/auto_rickshaw.glb`, `42.6 KB`, 3 wheels) wired into Drive Mode & NH-48 traffic.
   - Base Contact-AO (`0–3.2 m`) + gravel terrace roof noise (`+0` calls), texel-snapped directional shadows (`src/scene/shadowSnap.ts`), and rooftop monocrystalline Solar PV arrays (`+1` call, `< 220 m`).
   - Remaining ongoing community work: additional hand-modeled hero landmarks (`hero_exclusion_mask.geojson`), curved City Bus / Bike GLBs, and regional Delhi/Noida expansion after R2 setup.

#### Recommended 6-Step Tile Pipeline
1. **Ingest:** Download building footprints via Overture (`overturemaps download --bbox=76.65,28.20,77.35,28.89 -f geoparquet --type=building -o buildings.parquet`).
2. **Clean & Tile:** Use GeoPandas or DuckDB, reproject to UTM 43N (`EPSG:32643`), cut into `1km × 1km` tiles, and assign each building to one tile by centroid.
3. **Height Fallback Chain:** Surveyed OSM `height` → `building:levels × 3.2m` → Overture height → Google 2.5D raster → building-type default. Record `height_source` on every building.
4. **Generate (Headless Blender `bpy`):** Build 3 LOD tiers — plain footprint extrusions, procedural facades using a shared texture atlas, and hand-modelled hero landmarks.
5. **Compress:** Export `.glb` and optimize with `gltf-transform` using **Meshopt** + **KTX2** texture compression.
6. **Render & Stream:** Test [`3DTilesRendererJS`](https://github.com/NASA-AMMOS/3DTilesRendererJS) before building a custom tile loader; keep coordinates local to each tile to prevent jitter and instance repeated windows, poles, and trees.

#### Hosting, Licensing & Compliance
- **Cloudflare Pages + R2 Split:** Delhi + Gurugram alone covers ~2,700 km² (~2,700 tiles), and full NCR is much larger. Because Cloudflare Pages Free caps deployments at **20,000 files / 25 MiB per file** ([Cloudflare Pages limits](https://developers.cloudflare.com/pages/platform/limits/index.md)), keep the web app on **Cloudflare Pages** and serve generated 3D tiles from **Cloudflare R2**.
- **License Separation:** Keep code (**MIT**), map geometry/data (**ODbL**), and street-level photo textures (**CC-BY-SA**) clearly separated in the repository with proper attribution.
- **India Geospatial Guidelines:** Follow [Survey of India Geospatial Guidelines](https://onlinemaps.surveyofindia.gov.in/GeospatialGuidelines.aspx) — street-view surveys are restricted to Indian entities, drone flights require airspace checks (much of Delhi is restricted), blur faces and license plates in reference photos, and verify trademark considerations for real-world brand signage as the project grows.

---

Want to help build Phase 2? Check [CONTRIBUTING.md](CONTRIBUTING.md) and open a Pull Request with a building upgrade, verified exterior signage, or texture improvement!
