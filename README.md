# The Smart City (DLF Cyber Hub & Gurugram Corridor)

**Live Demo:** [https://thesmartcity.pages.dev](https://thesmartcity.pages.dev) · **Hero-Only Fallback:** [Hero Plaza (`?gis=0`)](https://thesmartcity.pages.dev/?gis=0)

An open-source interactive 3D digital twin of **DLF Cyber Hub, Cyber City, NH-48, MG Road & Rapid Metro (Gurugram)** — built with **Blender 5.3**, **Three.js (`0.169.0`)**, **Vite + Strict TypeScript**, **Yuka**, **lazy-loaded Rapier3D**, **Python GIS**, and **OGC 3D Tiles 1.1**.

The **12 km² real-world Gurugram corridor** (`11,533` buildings) now loads by default on bare `/`. Walk through CyberHub's open-air dining plaza with rigged animated crowds, hop into an **SUV or Auto-Rickshaw** powered by Rapier3D vehicle physics (`V`), or take off in a **Mini-Jet** (`P`) — directly in your browser with zero installs and zero CDN runtime dependencies.

## Features

- **Walk & Explore (`3rd Person` / `1st Person`):** Roam CyberHub's stepped amphitheater, dining wings, Cyber Mall atrium, NH-48 boulevard, and Rapid Metro corridor with solid building/café-table colliders, Yuka autonomous pedestrians (with `ObstacleAvoidanceBehavior` & `SeparationBehavior`), and an original MIT rigged humanoid (`assets/human_rig.glb`: 19 bones, 7 clips — `Idle`, `Walk`, `Jog`, `Sprint`, `Jump`, `Wave`, `Sit`, 1 draw call per human with diverse 8×1 streetwear palettes).
- **Rapier3D Drive Mode (`V`):** Strictly lazy-loaded `@dimforge/rapier3d-compat` physics (`0` bytes on initial boot) powering both a **4-wheel Compact SUV (`105 km/h`)** and a **3-wheel CNG Auto-Rickshaw (`55 km/h`)** with front-wheel steering pivots, real suspension bounce, pooled drift skidmarks & smoke, headlights, crimson brake/white reverse lights, speed-scaled chase FOV, `Space` drift, `Shift` turbo, `H` horn (startles plaza pigeons), and `R` reset/flip recovery.
- **Mini-Jet Plane Mode (`P`):** Smooth banking flight controls, persistent scroll-wheel cruise throttle, **Hold `Space` air-brake hover stop**, twin glowing afterburners, vapor contrails, and wingtip strobes.
- **Authentic NH-48 & Corridor Road Realism:** Mixed Gurugram traffic (CNG Auto-Rickshaws, AC City Buses, Commuter Motorcycles, Compact SUVs, and hero sedans) with variable headway braking, plus `169` antialiased lane markings, `56` zebra crosswalks, `56` cycling traffic signals, and `22` overhead green highway gantries.
- **7 Atmospheric Themes:** Cycle between **Sunset**, **Morning**, **Day**, **Night**, **Neon**, **Emerald**, and **Monsoon** (diagonal rain streaks, wet-sheen pavers & puddles, golden NH-48 streetlight ribbons, and pulsing DGCA `≥45 m` aviation beacons).
- **Spatial Quadrant Batching & Local Bundle:** Collapses hero draw calls by **53–69%** (`578` CyberHub Gate, `162` aerial sunset) with pinned local `three`, `MeshoptDecoder`, and `yuka` (`0` external CDN requests).
- **Clickable Landmarks, Live 2D Mini-Map & Ambient Synth:** Zero-overhead `Box3` picking across curated towers, malls, and Rapid Metro stations, clickable radar mini-map, and procedural Web Audio SFX/synthwave (MIT-clean, zero external MP3s).

## Controls

| Mode | Key / Action | Effect |
|------|--------------|--------|
| Walk | `W A S D` / Arrow Keys | Move character |
| Walk | `Shift` | Sprint |
| Walk | `Space` | Jump |
| Walk | `C` | Toggle 3rd-Person / 1st-Person |
| Walk | `V` | Enter / Exit Drive Mode (lazy-loads Rapier3D) |
| Drive | `W` / `S` (or `↑` / `↓`) | Accelerate / Brake & Reverse |
| Drive | `A` / `D` (or `←` / `→`) | Steer |
| Drive | `Space` | Handbrake drift |
| Drive | `Shift` | Turbo boost |
| Drive | `H` | Horn (startles pigeons) |
| Drive | `R` | Reset / flip upright on NH-48 |
| Drive | Click HUD pill (`km/h · SUV/Auto`) | Switch SUV ↔ Auto-Rickshaw |
| Plane | `P` | Toggle Plane Mode / Walk Mode |
| Plane | `W` / `↑` · `S` / `↓` | Climb · Dive |
| Plane | `A` / `D` | Turn & bank left / right |
| Plane | `Space` (hold) | Air-brake hover stop (release to resume) |
| Plane | `Shift` | Turbo boost |
| Plane | `Alt` / `Q` | Brake |
| Plane | Scroll Wheel | Persistent cruise throttle |
| All | Mouse Drag / `Lock Mouse` | Look around 360° |

## Run Locally & Test

Requires **Node.js `>= 20`** (and **Python 3** only for rebuilding GIS tiles or validation).

```bash
npm ci
npm run dev
```

For production build, typecheck, and automated tests:

```bash
npx tsc --noEmit
npm test
npm run build
python scripts/validate_tiles.py --tiles-dir tiles
```

To regenerate the original MIT humanoid GLB via headless Blender 5.3.1:

```bash
D:\Blender\blender.exe --background --factory-startup --python scripts/build_human_rig.py
```

## Project Structure

```text
.
├── index.html                 # Lightweight app shell (loading bar, HUD, canvas)
├── src/
│   ├── main.ts                # Animation loop, modes, camera & telemetry
│   ├── living/                # humanRig.ts, npcs.ts, crowdAI.ts (Yuka), vehicleKit.ts, traffic.ts
│   ├── physics/               # rapierLoader.ts (lazy), driveMode.ts (Rapier3D raycast vehicles)
│   ├── gis/                   # tileStreamer.ts, gisRoads.ts, landmarks.ts
│   ├── scene/                 # renderer.ts, heroLoader.ts, quadrantBatcher.ts, shaders.ts, themes.ts
│   ├── player/                # planeController.ts, walkController.ts
│   ├── audio/                 # soundEngine.ts (Web Audio SFX + synthwave + drive audio)
│   ├── ui/                    # hud.ts (controls, minimap, teleports)
│   └── styles/hud.css         # Responsive translucent HUD styles
├── assets/human_rig.glb       # Original MIT 19-bone humanoid (7 clips, 143.5 KB)
├── cybercity.glb              # Optimized DLF Cyber City / CyberHub hero GLB (4.08 MB)
├── DLF_CyberCity.blend        # Editable Blender 5.3 source scene
├── tiles/                     # Meshopt 1 km × 1 km GLBs, tileset.json, road_details.json, env_scatter.json
├── data/                      # world_origin.json, landmarks_3x3.json, restricted_zones.geojson
├── scripts/                   # Headless Blender, GIS tile pipeline, copy-static.mjs & validation gates
├── tests/                     # Vitest unit & headless Rapier3D physics tests
├── docs/                      # TILE_SPEC.md, R2_STREAMING_ARCHITECTURE.md, RELEASE_v1.0.md
└── LICENSE                    # MIT License
```

## Vision & Contributing

**The Smart City** focuses strictly on **accurate external architecture, real-world signage/branding, and smooth free-roam exploration** across the current frozen **12 km² corridor** — no missions and no walkable interiors.

See [ROADMAP.md](ROADMAP.md) for upcoming milestones, [CONTRIBUTING.md](CONTRIBUTING.md) to contribute, and [docs/RELEASE_v1.0.md](docs/RELEASE_v1.0.md) for the `v1.0-gta-polish` release notes and live-pixel checklist.

## Licenses & Attribution

- **Source Code & Original Hand-Built Assets** (`src/`, `scripts/`, `assets/human_rig.glb`, `DLF_CyberCity.blend`, `cybercity.glb`): [MIT License](LICENSE).
- **Third-Party Runtime Libraries:** `three` (`0.169.0`, MIT), `yuka` (`0.7.8`, MIT), `@dimforge/rapier3d-compat` (`0.21.0`, Apache-2.0, lazy-loaded).
- **Geospatial Building Footprints, Roads & Heights** (`data/tiles/*`, `tiles/*`, `data/landmarks_3x3.json`): Open Database License (**ODbL 1.0**) — see [DATA_LICENSE.md](DATA_LICENSE.md) for full Overture Maps, OpenStreetMap, and Google Open Buildings 2.5D attribution.
- **Multi-Tile Architecture Specification:** See [docs/TILE_SPEC.md](docs/TILE_SPEC.md) for the locked `EPSG:32643` 1 km × 1 km grid contract.
