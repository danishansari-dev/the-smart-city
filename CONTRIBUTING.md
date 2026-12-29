# Contributing to The Smart City

Thank you for helping turn DLF Cyber City & CyberHub into a rich, community-built open-source 3D experience!

## Scope Guidelines

- **Focus on exteriors & real-world signage:** Match real building shapes, facade materials, rooftop/facade logos, and CyberHub storefront boards accurately.
- **Keep it free-roam:** No missions, quests, combat, or indoor shop interiors.
- See [ROADMAP.md](ROADMAP.md) for priority areas.

## Ways to Contribute

1. **Buildings & Landmarks:** Refine existing towers (`Gateway Tower`, `Building 9A/9B`, `Building 10A/10B/10C`, `Cyber Greens`, `Infinity Tower`) or add nearby Gurugram landmarks.
2. **Shops & CyberHub Details:** Add authentic storefront signs, outdoor seating, logos, signage arches, interiors, or street furniture.
3. **Web Explorer Features:** Improve mobile/touch controls, add sound ambience, add NPC crowds, expand the mini-map, or improve performance.
4. **Realism & Lighting:** Upgrade procedural textures, sky shaders, rain/wet-road reflections, or optimize meshes/draw calls.

## Editing the 3D Scene (Blender)

1. Open `DLF_CyberCity.blend` in **Blender 5.x**.
2. Keep objects organized inside existing collections (`Environment`, `Roads`, `CyberHub`, `Towers`, `RapidMetro`, `Props`, `Lighting`).
3. Keep material names consistent (`Glass_CyberBlue`, `Glass_CyberTeal`, `Glass_SilverBlue`, `Glass_BronzeDark`, `LED_*`, `PoolWater`, etc.) so `index.html` automatically upgrades them with emissive window maps and reflections.
4. Export selected city meshes (excluding `Explorer_*`) to `cybercity.glb` (`glTF 2.0 Binary`, `+Y Up`, `Apply Modifiers`).
5. Run locally (`python -m http.server 8765 --bind 127.0.0.1`) and verify zero console errors before opening a Pull Request.

## Submitting a Pull Request

- Keep PRs focused on one building, area, or feature.
- Include a screenshot from `http://127.0.0.1:8765` showing your change clearly.
- Briefly describe what you added or changed and any new material names or collider updates.
