# Data & Asset Licensing (`The Smart City`)

To keep open-source contributions clean and legally safe, **The Smart City** separates licensing across three domains:

## 1. Source Code & Original Hand-Built 3D Assets — **MIT License**
- Applies to: `index.html`, `src/`, `scripts/`, `assets/human_rig.glb`, `assets/zeppelin_blimp.glb`, `assets/vehicles/auto_rickshaw.glb`, `assets/vehicles/sport_bike.glb`, `assets/vehicles/metro_cab.glb`, `assets/vehicles/metro_mid.glb`, `assets/landmarks/ship_tower.glb`, `assets/landmarks/downtown_tower.glb`, `assets/landmarks/cyberhub_pylon.glb`, `assets/landmarks/gateway_pylon.glb`, `data/zeppelin_ads.json`, `DLF_CyberCity.blend`, `cybercity.glb`, documentation, and original procedural Web Audio synthesis.
- Note: `assets/human_rig.glb` is 100% original procedural geometry & keyframes generated cleanly via headless Blender (`scripts/build_human_rig.py`) — zero Mixamo, `AGPL-3.0`, or third-party rigged assets are used.
- License: [MIT License](LICENSE).
- Third-party runtime libraries:
  - `three` (`0.169.0`) — **MIT License**
  - `yuka` (`0.7.8`) — **MIT License** (autonomous pedestrian steering & obstacle avoidance)
  - `@dimforge/rapier3d-compat` (`0.21.0`, lazy-loaded) — **Apache-2.0 License** (when Drive Mode is enabled)

## 2. Geospatial Building Footprints, Roads & Heights — **ODbL 1.0**
- Applies to: `data/tiles/*`, `tiles/*`, `data/hero_exclusion_mask.geojson`, `data/world_origin.json`.
- License: **Open Database License (ODbL 1.0)**. Any redistribution or derived dataset built from these tiles must retain attribution and remain share-alike under ODbL 1.0.
- Required Attribution:
  - **Overture Maps Foundation** (ODbL 1.0) — [docs.overturemaps.org](https://docs.overturemaps.org/guides/buildings/)
  - **OpenStreetMap contributors** (ODbL 1.0) — [openstreetmap.org/copyright](https://www.openstreetmap.org/copyright)
  - **Google Open Buildings 2.5D Temporal Dataset (2023)** — selected under **ODbL 1.0** from Google's dual CC-BY-4.0 / ODbL-1.0 terms.

## 3. Future Street-Level & Facade Photo Textures — **CC-BY-SA 4.0**
- Applies to any future photographic facade textures contributed by community members or sourced from [Mapillary](https://help.mapillary.com/hc/en-us/articles/115001770409-CC-BY-SA-license-for-open-data).
- Mandatory contributor hygiene rules:
  - **Blur faces and vehicle license plates** before committing reference images or derived textures.
  - **Never trace, scrape, or extract** imagery, footprints, or geometry from Google Street View, Google Earth, or Google 3D Tiles.
  - Keep CC-BY-SA textures cleanly attributed and share-alike.

## 4. Third-Party CC-BY 4.0 Realistic Vehicle Models
- **`assets/vehicles/sports_coupe.glb`:** Derived from Three.js `ferrari.glb` (458 Italia model) by **vicent091036**, licensed under **CC-BY 4.0** — source: [mrdoob/three.js](https://github.com/mrdoob/three.js/tree/dev/examples/models/gltf/ferrari.glb) ([license record #23089](https://github.com/mrdoob/three.js/issues/23089)). *Modifications:* brand badges/yellow trim recolored/stripped for trademark hygiene, decimated in Blender 5.3.1, re-encoded with Meshopt compression, headlight/taillight emissives upgraded.
- **`assets/vehicles/concept_coupe.glb`:** Derived from **Khronos `CarConcept`** by **Darmstadt Graphics Group GmbH**, licensed under **CC-BY 4.0** — source: [KhronosGroup/glTF-Sample-Assets](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept). *Modifications:* license plate & steering emblem stripped for trademark hygiene, textures resized to 512px WebP, simplified & Meshopt-compressed.

## 5. Third-Party MIT Photoreal Human Avatars & Animations
- **`assets/avatars/*.glb`:** From the **Microsoft Rocketbox Avatar Library** (`Copyright (c) 2020 Microsoft`, **MIT License** — see [`assets/avatars/LICENSE-ROCKETBOX.md`](assets/avatars/LICENSE-ROCKETBOX.md) and [`assets/avatars/CREDITS.md`](assets/avatars/CREDITS.md)), pre-converted to Meshopt + WebP glTF via [`ch-bas/rocketbox-threejs`](https://github.com/ch-bas/rocketbox-threejs) (`v0.3.0`, **MIT License**).
- Upstream source: [microsoft/Microsoft-Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) (commit `0943055db6ec570bcef9f2c8b41c9e5467c808f9`).
- Research citation: Gonzalez-Franco M, et al. (2020). *The Rocketbox Library and the Utility of Freely Available Rigged Avatars.* Frontiers in Virtual Reality 1:561558. doi:10.3389/frvir.2020.561558.

## Regulatory & Brand Notice
- Expansion across Delhi–NCR follows **India's 2021 Geospatial Guidelines** ([Survey of India](https://onlinemaps.surveyofindia.gov.in/GeospatialGuidelines.aspx)): street-view surveys are restricted to Indian entities, drone flights require airspace checks (much of Delhi is restricted), and sensitive/defense zones (e.g., Delhi Cantonment) are flagged `"restricted": true` in tile manifests before generation.
- Real-world building names and exterior commercial signage are included solely for accurate architectural/editorial representation of public spaces; verified owners may submit corrections via Pull Request or GitHub Issue.
- Across the 3×3 multi-tile ring (`data/landmarks_3x3.json`), only **text-only nominative architectural labels** drawn procedurally on runtime Canvas textures are used for geographic orientation — no scraped corporate logo images or third-party SVGs are stored in this repository.
