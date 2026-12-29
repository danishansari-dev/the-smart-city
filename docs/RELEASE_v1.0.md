# Release Notes — `v1.0-gta-polish`

**Tag:** `v1.0-gta-polish`  
**Live URL:** [https://thesmartcity.pages.dev](https://thesmartcity.pages.dev)  
**Scope:** Strictly frozen **`12 km²` Gurugram corridor** (`E703..E705 × N3152..N3155`, `11,533` buildings) — zero map expansion.

## 5-Point Live-Pixel Owner Checklist (First Real-GPU Visit)

> Automated browser QA was unavailable during PR #11–#13 due to HTTP 429 browser-subagent quota. Please verify these 5 items on [https://thesmartcity.pages.dev](https://thesmartcity.pages.dev):

1. **Default Landing:** Bare `/` boots directly into the full `12 km²` ring (`~10.4 MB` total) with loading bar, auto-fading mode hint, and zero console errors.
2. **CyberHub Crowds & Diners:** Walkers and seated café diners stand/sit cleanly on pavers and wooden chairs (`Sit` clip), show varied pooled outfits, desynced animation phases, natural limb bends, and smooth `±35°` head look-at + `Wave`.
3. **Player Avatar Modes:** Transitions cleanly across `Idle → Walk → Jog → Sprint → Jump` and hides cleanly in `1st Person`, `Drive [V]`, and `Plane [P]`.
4. **Drive Mode (`V`):** Lazy-loads Rapier3D on demand; SUV (`105 km/h`) and Auto-Rickshaw (`55 km/h`) show front steer pivots, suspension bounce, drift skidmarks & smoke, crimson brake/white reverse lights, and clean hood-cam framing.
5. **Landmarks & Toggle:** `Landmarks → Fly Over` lands with level pitch (`0°`), and `Hero Only` (`?gis=0`) ↔ `Explore 12 km²` toggles cleanly.

## Highlights (`v0.4` → `v1.0`)

1. **`v0.4-living-world` (PR #5):** Foliage wind shaders + FBM canopies, world-space granite pavers & Monsoon puddles, Rapid Metro livery atlas, grounded plaza pigeons, night car sheen, responsive HUD, Web Audio ambient SFX bus.
2. **`v0.5-modular-ts` (PR #6):** Migrated 5,040-line `index.html` into an 80-line shell + Vite + strict TypeScript (`src/**/*.ts`) with locally pinned `three@0.169.0` and `MeshoptDecoder` (`0` CDN fetches) + `build-web` CI gate.
3. **`v0.6-quadrant-batching` (PR #7):** Spatial quadrant batching (`NE/NW/SE/SW`) and merged tower `Box3` click proxies cutting draw calls by **53–69%** (`1,415 → 578` at CyberHub Gate, `525 → 162` aerial sunset).
4. **`v0.7-road-realism` (PR #8):** Ring-wide `tiles/road_details.json` (`169` antialiased lane markings, `56` zebra crosswalks, `56` cycling red/amber/green signals, `22` green overhead NH-48 / MG Road gantries).
5. **`v0.8-yuka-vehicles` (PR #9):** `yuka` (`0.7.8`, MIT) autonomous crowd steering & obstacle avoidance, plus MIT Gurugram vehicle kit (**Auto-Rickshaw**, **AC City Bus**, **Commuter Motorcycle**, **Compact SUV**) with variable headway braking and 4 horn profiles.
6. **`v0.9-rapier-drive-mode` (PR #10):** Strictly lazy-loaded `@dimforge/rapier3d-compat` (`0.21.0`, Apache-2.0, `0` bytes on initial boot) powering **4-wheel SUV (`105 km/h`)** and **3-wheel Auto-Rickshaw (`55 km/h`)** Drive Mode (`V`) with real Node physics tests.
7. **`v0.9.5-default-landing` (PR #11):** Promoted `cybercity.opt.glb` (`4.08 MB`) to root `cybercity.glb`, flipped `ENABLE_GIS` default to `true` on bare `/` (`?gis=0` hero fallback), added loading progress bar & auto-fading mode hint.
8. **`v0.9.8-drive-polish` (PR #12):** Front-wheel `steerPivot` + suspension sync, pooled `120` drift skidmark decals, drift smoke puffs, headlights/brake/reverse lights, speed-scaled FOV (`60° → 72°`), drift lag, and flip recovery prompt.
9. **`v1.0-gta-polish` (PR #13):** Original MIT **19-bone rigged humanoid** (`assets/human_rig.glb`, `143.5 KB`, `1,256` tris, `1` draw call/human, `7` clips: `Idle`, `Walk`, `Jog`, `Sprint`, `Jump`, `Wave`, `Sit`, zero horizontal `Hips` drift) wired into Player, 18 Yuka walkers (with `±35°` head glance + `15 Hz` distance throttle beyond `35 m`), and seated café diners — plus full `v1.0` docs & automated GLB validation.

## Automated Verification Summary

- `npx tsc --noEmit` — strict TypeScript compile check.
- `npm test` — Vitest unit tests (`tests/step4.test.ts`, headless Node Rapier3D `tests/step5.test.ts`, human rig contract `tests/step6_human_rig.test.ts`).
- `npm run build` — Vite production bundle + `scripts/copy-static.mjs` (`assets/`, `cybercity.glb`, `tiles/`, `data/`).
- `python scripts/validate_tiles.py --tiles-dir tiles` — GLB bounds, NaNs, draw-call caps, restricted zones, `road_details.json`, and `assets/human_rig.glb` binary invariants.
- **Note on visual browser QA:** Automated browser inspection was unavailable during PR #11–#13 due to HTTP 429 browser-subagent quota; please run the 5-point live-pixel checklist at the top of this file after deployment.
