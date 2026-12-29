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

### Phase 4 — Scaling Across Delhi–Gurugram (NCR) *(Hybrid OpenStreetMap Architecture)*
- [x] Regional corridor blueprint: [`data/delhi_gurugram_corridor.json`](data/delhi_gurugram_corridor.json) (11 core districts from DLF Cyber City to Connaught Place & India Gate)
- [x] Open-source Overpass tile fetcher: [`scripts/fetch_osm_tile.py`](scripts/fetch_osm_tile.py) (`python scripts/fetch_osm_tile.py cyber-city`)
- [ ] Generate real **road & building footprint base tiles** (`1km × 1km` chunks) across NH-48, Golf Course Road, Yellow Line & Central Delhi
- [ ] Stream `.glb` district tiles dynamically so the browser stays smooth at 60 FPS
- [ ] Community-contributed hero districts: **Ambience Mall**, **DLF Cyber Park**, **MG Road**, **Horizon Center**, **Sector 29**, **Aerocity / IGI T3**, **Qutub Minar**, **India Gate**, and **Connaught Place**

---

Want to help build Phase 2? Check [CONTRIBUTING.md](CONTRIBUTING.md) and open a Pull Request with a building upgrade, verified exterior signage, or texture improvement!
