# The Smart City (DLF Cyber Hub & Gurugram Corridor)

**Live Demo:** [https://thesmartcity.pages.dev](https://thesmartcity.pages.dev) · **Expanded Corridor (`?gis=1`):** [Explore 12 km² Gurugram](https://thesmartcity.pages.dev/?gis=1&hero=opt)

An open-source interactive 3D digital twin of **DLF Cyber Hub, Cyber City, NH-48, MG Road & Rapid Metro (Gurugram)** — built with **Blender 5.3**, **Three.js**, **Python GIS**, and **OGC 3D Tiles 1.1**.

Walk through CyberHub's open-air dining plaza, click iconic towers (`DLF Gateway Tower`, `DLF Epitome`, `Ambience Mall`, `Building 14`, `DLF Cyber Park`, Rapid Metro stations) for verified metadata, or take off in a **Mini-Jet** to explore the full multi-tile Gurugram corridor — directly in your browser with zero installs required.

## Features

- **Walk & Explore (`3rd Person` / `1st Person`):** Roam CyberHub's stepped amphitheater, dining wings, Cyber Mall atrium, NH-48 boulevard, and Rapid Metro corridor with solid building/café-table colliders and pedestrian-aware traffic AI.
- **Mini-Jet Plane Mode (`P`):** Responsive flight controls with banking turns, persistent scroll-wheel cruise throttle, **Hold `Space` air-brake hover stop**, twin glowing afterburners, and wingtip strobes.
- **7 Atmospheric Themes:** Cycle between **Sunset**, **Morning**, **Day**, **Night**, **Neon**, **Emerald**, and **Monsoon** (with high-altitude diagonal rain streaks, wet-sheen asphalt, golden NH-48 streetlight ribbons, and pulsing DGCA `≥45 m` aviation beacons).
- **Multi-Tile Real GIS Corridor (`Explore` Toggle / `?gis=1`):** Streamed `1 km × 1 km` Meshopt GLB tiles built from **Overture Maps**, **OpenStreetMap**, and **Google Open Buildings 2.5D Temporal (2023)** — real footprints, heights, roads, parks, flyovers, Rapid Metro viaducts, instanced urban trees, and MIT-clean text-only architectural signage.
- **Clickable Landmarks & `Fly Over`:** Quick-jump `Landmarks` menu and zero-overhead `Box3` canvas picking across curated towers, malls, flyovers, and Rapid Metro stations with verified height sources and ODbL attribution.
- **Live 2D Mini-Map & Ambient Synth:** Real-time orientation map and procedural Web Audio synthwave soundtrack (MIT-clean, zero external MP3s).

## Controls

| Mode | Key / Action | Effect |
|------|--------------|--------|
| Walk | `W A S D` / Arrow Keys | Move character |
| Walk | `Shift` | Run / sprint |
| Walk | `Space` | Jump |
| Walk | `V` | Toggle 3rd-Person / 1st-Person |
| Plane | `P` | Toggle Plane Mode / Walk Mode |
| Plane | `W` / `↑` · `S` / `↓` | Climb · dive |
| Plane | `A` / `D` | Turn & bank left / right |
| Plane | `Space` (hold) | Air-brake hover stop (release to resume) |
| Plane | `Shift` | Turbo boost |
| Plane | `Alt` / `Q` | Brake |
| Plane | Scroll Wheel | Persistent cruise throttle |
| Both | Mouse Drag / `Lock Mouse` | Look around 360° |

## Run Locally

No build step or `npm install` required — just serve the folder over HTTP:

```bash
python -m http.server 8765 --bind 127.0.0.1
```

Then open [http://127.0.0.1:8765/?gis=1&hero=opt](http://127.0.0.1:8765/?gis=1&hero=opt) in your browser.

## Project Structure

```text
.
├── index.html                 # Three.js interactive web explorer (Hero + GIS LOD streamer + UI)
├── cybercity.glb              # Hand-built DLF Cyber City / CyberHub hero GLB
├── DLF_CyberCity.blend        # Editable Blender 5.3 source scene
├── tiles/                     # Meshopt 1 km × 1 km GLBs, tileset.json, env_scatter.json & foliage_kit.glb
├── data/                      # world_origin.json, landmarks_3x3.json, restricted_zones.geojson, masks
├── scripts/                   # Headless Blender & Python GIS build/validate/R2 dry-run pipeline
├── docs/                      # TILE_SPEC.md, R2_STREAMING_ARCHITECTURE.md, phase handoff memos
├── ROADMAP.md                 # Project vision, scope, non-goals & phased roadmap
├── CONTRIBUTING.md            # Guide for contributing buildings, signage & improvements
└── LICENSE                    # MIT License
```

## Vision & Contributing

**The Smart City** focuses strictly on **accurate external architecture, real-world signage/branding, and smooth free-roam exploration** — no missions and no building interiors.

See [ROADMAP.md](ROADMAP.md) for upcoming milestones, [CONTRIBUTING.md](CONTRIBUTING.md) to contribute, and [docs/R2_STREAMING_ARCHITECTURE.md](docs/R2_STREAMING_ARCHITECTURE.md) for corridor scaling!

## Licenses & Attribution
- **Source Code & Original Hand-Built Assets** (`index.html`, `scripts/`, `DLF_CyberCity.blend`, `cybercity.glb`): [MIT License](LICENSE).
- **Geospatial Building Footprints, Roads & Heights** (`data/tiles/*`, `tiles/*`, `data/landmarks_3x3.json`): Open Database License (**ODbL 1.0**) — see [DATA_LICENSE.md](DATA_LICENSE.md) for full Overture Maps, OpenStreetMap, and Google Open Buildings 2.5D attribution.
- **Multi-Tile Architecture Specification:** See [docs/TILE_SPEC.md](docs/TILE_SPEC.md) for the locked `EPSG:32643` 1 km × 1 km grid contract.
