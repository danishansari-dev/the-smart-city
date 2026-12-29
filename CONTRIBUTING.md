# Contributing to The Smart City

Thank you for helping build **The Smart City** — an open-source, community-driven 3D explorer of **DLF Cyber Hub & Cyber City, Gurugram** (with plans to expand across Gurugram and beyond).

Whether you are a 3D artist, Three.js developer, local Gurugram resident, or first-time open-source contributor, there is a clear way to contribute.

---

## Project Vision & Scope

Please read this before opening a Pull Request so your work stays aligned:

### What We Build
- **Accurate External Architecture:** Real silhouettes, glass tints, cladding, setbacks, crowns, spires, canopies, skywalks, roads, and landscaping.
- **Verified Real-World Signage & Branding:** Authentic exterior tower logos, rooftop signs, and DLF CyberHub restaurant/retail fascia boards placed where they actually sit.
- **Smooth Free-Roam Exploration:** Fluid Walk Mode (`3rd` / `1st` person), Mini-Jet Plane Mode, live mini-map, animated Rapid Metro, smart street traffic, and mobile usability.
- **Atmospheric Realism:** Day/Sunset/Night/Neon/Emerald/Monsoon lighting, reflections, rain, sky elements, and synthesized Web Audio soundscapes.
- **Community Directory Data:** Publicly verified building details, architects, floor counts, and tenant/shop highlights.

### Out of Scope (Non-Goals)
- **No missions, quests, combat, or scoring mechanics** — pure real-world free-roam exploration.
- **No walkable building interiors** — effort goes 100% into high-quality exteriors, storefronts, plazas, streets, and skyline views.

---

## Quick Local Setup

No build step, bundler, or `npm install` is required.

1. **Fork and clone** the repository:
   ```bash
   git clone https://github.com/danishansari-dev/the-smart-city.git
   cd the-smart-city
   ```
2. **Start a local HTTP server** (required for loading `cybercity.glb`):
   ```bash
   python -m http.server 8765 --bind 127.0.0.1
   ```
   *(Or use Node: `npx serve -l 8765 .`)*
3. Open **[http://127.0.0.1:8765](http://127.0.0.1:8765)** in your browser.
4. Confirm the loading overlay finishes cleanly and there are **zero console or network errors**.

---

## Project Structure

```text
.
├── index.html                  # Standalone Three.js web explorer (UI, controls, NPCs, audio, shaders)
├── cybercity.glb               # Exported glTF 2.0 binary 3D city bundle loaded by Three.js
├── DLF_CyberCity.blend         # Editable Blender 5.x master source scene
├── data/
│   └── gurugram_directory.md   # Verified public directory of CyberHub, towers, Rapid Metro & districts
├── ROADMAP.md                  # Phased expansion roadmap
├── CONTRIBUTING.md             # This guide
├── wrangler.jsonc              # Cloudflare Pages / Workers deployment config
└── LICENSE                     # MIT License
```

---

## Ways to Contribute

### 1. Add or Verify Real-World Building & Shop Data *(No Coding Required!)*
Help replace generic placeholders with accurate public information:
- Update [`data/gurugram_directory.md`](data/gurugram_directory.md) with verified tower names, architects, floor counts, exterior facade descriptions, or CyberHub restaurant/retail outlets.
- Update `BUILDING_DIRECTORY` inside `index.html` so clicking a building displays accurate highlights.
- **Always cite public sources** (official DLF pages, Google Maps, architect portfolios, press releases) and keep notes honest if tenancy is district-level or changes frequently.

### 2. Upgrade Exterior Signage & Storefronts (`index.html`)
- Add or correct storefront signs via `addBrandSign(text, x, y, z, rotY, bgHex, accentHex, w, h, status, isRetail)`.
- Keep sign positions aligned with building bays and columns so signs never clip into pillars or overlap older meshes.
- Include realistic `OPEN`, `OPEN · 24×7`, or `CLOSED` status badges only where publicly accurate.

### 3. Model Buildings & Landmarks (`DLF_CyberCity.blend`)
If you work in **Blender 5.x**:
1. Open `DLF_CyberCity.blend`.
2. Organize every new object into the matching collection:
   - `Environment` — ground planes, distant skyline context
   - `Roads` — NH-48, sidewalks, medians, crosswalks, lane markings
   - `CyberHub` — plaza steps, amphitheater, canopies, retail wings, portal
   - `Towers` — corporate skyscrapers, crowns, spires, fins, logos
   - `RapidMetro` — viaducts, piers, stations, skywalks, trains
   - `Props` — trees, palms, streetlamps, bollards, planters, vehicles
   - `Lighting` — Blender preview lights and cameras (not exported to `.glb`)
3. **Reuse existing material names** so `index.html` automatically enhances them at runtime with window textures, reflections, and lighting themes:
   - Glass facades: `Glass_CyberBlue`, `Glass_CyberTeal`, `Glass_SilverBlue`, `Glass_BronzeDark`
   - Architectural finishes: `GraniteFluted`, `CyberGreenStone`, `CyberHubBrick`, `SilverAlu`, `ChampagneAlu`, `DarkSteel`, `Asphalt`, `PlazaStone`, `WhiteCanopy`
   - Emissive accents: `LED_Cyan`, `LED_RoyalBlue`, `LED_WarmGold`, `LED_Violet`, `DLF_LogoGlow`, `AviationRed`
4. Keep geometry lightweight — aim to keep `cybercity.glb` well under **15 MB** (Cloudflare Pages max single-file size is **25 MB**).
5. **Re-export `cybercity.glb`:**
   - Select all city `MESH` objects (exclude `Explorer_*`, cameras, lights, and fonts — duplicate/convert `FONT` objects to temporary meshes before exporting if you change 3D text).
   - `File → Export → glTF 2.0 (.glb)` with:
     - Format: `glTF Binary (.glb)`
     - Include: `Selected Objects`
     - Transform: `+Y Up` enabled
     - Data → Mesh: `Apply Modifiers` enabled
     - Materials: `Export`
     - Save directly as `cybercity.glb` at the repository root.

### 4. Improve Web Explorer Features (`index.html`)
High-impact contributions welcome:
- Mobile touch joystick / responsive controls
- 3rd-person camera occlusion & smoother framing near umbrellas/walls
- Clickable mini-map teleports & moving train markers
- Instanced street furniture & distant skyline horizon layers
- Web Audio soundscape enhancements (ambient traffic hum, metro swoosh, rain patter)
- Modularizing data into standalone JSON manifests (`data/*.json`)

---

## Asset & License Rules (Important!)

Because this project is **MIT Licensed**, every contribution **must be MIT-compatible**:
- Only submit **original** work, **CC0 / Public Domain** assets, or **MIT / Apache-2.0** compatible code.
- **Do NOT copy** code, audio, or 3D models from `GPL`/`AGPL` repositories (such as `git-city`) or proprietary sources (ripped game assets, paid packs, copyrighted music).
- Do not include API keys, tokens, secrets, or personal data in commits.

---

## Pull Request Workflow & Checklist

1. Create a focused branch from `main` (e.g., `feat/building-8-facade`, `fix/shop-sign-alignment`, `docs/cyber-park-data`).
2. Keep each PR focused on **one building, one district, or one feature/fix**.
3. Follow Conventional Commits for commit messages:
   - `feat(...)` — new building, landmark, sign, or feature
   - `fix(...)` — bug, clipping, spawn, camera, or collision fix
   - `perf(...)` — mesh optimization, draw-call reduction, loading speed
   - `docs(...)` — directory data, roadmap, README, or contributing updates
4. Before submitting, verify:
   - [ ] Tested locally at `http://127.0.0.1:8765` with **zero console errors** and **zero failed network requests**
   - [ ] Checked **Walk Mode** (collisions stop player from entering buildings/tables)
   - [ ] Checked **Plane Mode** (`W/S`, `A/D`, `↑/↓`, hover stop, building avoidance)
   - [ ] Checked at least **Sunset**, **Day**, and **Night** themes (no blown-out white glare)
   - [ ] Attached **before/after screenshots** in the PR description
   - [ ] Confirmed all assets/code are MIT-compatible (no proprietary or AGPL copies)

---

## Need Ideas or Help?

- Check [`ROADMAP.md`](ROADMAP.md) for prioritized Phase 2–4 milestones.
- Open a GitHub Issue with the label `enhancement` or `building-request` to coordinate on a specific building or Gurugram district before starting heavy 3D work.

Happy building!
