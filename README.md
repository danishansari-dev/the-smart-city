# The Smart City (DLF Cyber Hub, Gurugram)

**Live Demo:** [https://thesmartcity.pages.dev](https://thesmartcity.pages.dev)

An open-source interactive 3D explorer of **DLF Cyber Hub & Cyber City, Gurugram** — built with **Blender** and **Three.js**.

Walk through CyberHub's open-air dining plaza, inspect iconic glass skyscrapers (DLF Gateway Tower, Building 9A/9B, Building 10A/10B/10C, Cyber Greens, Infinity Tower), watch the Rapid Metro and NH-48 traffic move in real time, or take off in a **mini-jet plane** to explore the entire district from the sky — all directly in your browser with zero installs required.

## Features

- **Walk & Explore (`3rd Person` / `1st Person`):** Roam CyberHub's stepped amphitheater, dining wings, Cyber Mall atrium, NH-48 boulevard, and Rapid Metro corridor with `W A S D` / Arrow keys, sprint (`Shift`), jump (`Space`), and camera toggle (`V`).
- **Mini-Jet Plane Mode (`P`):** Hop into a sleek animated jet with banking turns, twin glowing afterburners, and wingtip strobes to fly across the entire skyline.
- **4 Time-of-Day Lighting Modes:** Cycle between **Sunset**, **Morning**, **Day**, and **Night** with real-time environment reflections (`RoomEnvironment`), twilight sky shader, and filmic bloom.
- **Live 2D Mini-Map:** Track your character or plane orientation across CyberHub, NH-48, Rapid Metro, and surrounding towers.
- **Quick Teleports:** Jump directly to CyberHub Gate, Amphitheater, Shops Street, NH-48 Road, Rapid Metro, or Gateway Tower.
- **Live Animated Traffic & Rapid Metro:** Elevated 3-coach Rapid Metro train and NH-48 cars cruise continuously.

## Controls

| Mode | Key / Action | Effect |
|------|--------------|--------|
| Walk | `W A S D` / Arrow Keys | Move character |
| Walk | `Shift` | Run / sprint |
| Walk | `Space` | Jump |
| Walk | `V` | Toggle 3rd-Person / 1st-Person |
| Plane | `P` | Toggle Plane Mode / Walk Mode |
| Plane | `W` / `S` | Throttle / slow down |
| Plane | `A` / `D` | Bank & turn left / right |
| Plane | `E` / `Space` / `Q` | Climb / descend |
| Plane | `Shift` | Turbo boost |
| Both | Mouse Drag / `Lock Mouse` | Look around 360° |
| Both | Scroll Wheel | Zoom camera in / out |

## Run Locally

No build step or `npm install` required — just serve the folder over HTTP:

```bash
python -m http.server 8765 --bind 127.0.0.1
```

Then open [http://127.0.0.1:8765](http://127.0.0.1:8765) in your browser.

## Project Structure

```text
.
├── index.html              # Three.js interactive web explorer (Walk + Plane + Themes + Mini-map)
├── cybercity.glb           # Exported 3D city mesh bundle (loaded by Three.js)
├── DLF_CyberCity.blend     # Editable Blender 5.3 source scene
├── ROADMAP.md              # Project vision, scope, non-goals & phased roadmap
├── CONTRIBUTING.md         # Guide for contributing buildings, signage & improvements
└── LICENSE                 # MIT License
```

## Vision & Contributing

**The Smart City** focuses strictly on **accurate external architecture, real-world signage/branding, and smooth free-roam exploration** — no missions and no building interiors.

See [ROADMAP.md](ROADMAP.md) for upcoming milestones and [CONTRIBUTING.md](CONTRIBUTING.md) to contribute!

## License

## Licenses & Attribution
- **Source Code & Original Hand-Built Assets** (`index.html`, `scripts/`, `DLF_CyberCity.blend`, `cybercity.glb`): [MIT License](LICENSE).
- **Geospatial Building Footprints & Heights** (`data/tiles/*`, `tiles/*`): Open Database License (**ODbL 1.0**) — see [DATA_LICENSE.md](DATA_LICENSE.md) for full Overture Maps, OpenStreetMap, and Google Open Buildings 2.5D attribution.
- **Multi-Tile Architecture Specification:** See [docs/TILE_SPEC.md](docs/TILE_SPEC.md) for the locked `EPSG:32643` 1 km × 1 km grid contract.
