"""Headless Blender 5.3.1 tile generator for The Smart City (zero external dependencies).

Builds strictly tile-local GLB meshes (x,y in [0..1000]m, Blender Z-up -> glTF Y-up)
with <=5 draw calls (LOD1) and <=2 draw calls (LOD2), flat architectural normals,
courtyard hole tessellation, -0.5m foundation skirts, world-meter wall UVs, rooftop
mechanical penthouses on tall office towers, and deterministic COLOR_0 variation.

Usage:
  D:\\Blender\\blender.exe --background --factory-startup --python scripts/build_tile_glb.py -- ^
    --tiles data/tiles/E704_N3154.enriched.json data/tiles/E704_N3153.enriched.json ^
    --out-dir build/tiles

Note: When compressing with @gltf-transform/cli, pass --keep-attributes so world-meter
TEXCOORD_0 UVs are preserved for future procedural window shaders / facade textures.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector
from mathutils.geometry import tessellate_polygon

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))
from style_classifier import classify_gurugram_style, estimate_floors

LOD1_MATS = {
    "glass_office":        ((0.92, 0.94, 0.96, 1.0), 0.70, 0.18),
    "concrete_commercial": ((0.92, 0.91, 0.89, 1.0), 0.04, 0.76),
    "residential":         ((0.94, 0.92, 0.90, 1.0), 0.02, 0.84),
    "utility_low":         ((0.84, 0.84, 0.82, 1.0), 0.00, 0.90),
    "roof_cap":            ((0.20, 0.21, 0.23, 1.0), 0.00, 0.92),
    "park_green":          ((0.92, 0.94, 0.90, 1.0), 0.00, 0.95),
    "road_minor":          ((0.24, 0.24, 0.26, 1.0), 0.00, 0.88),
    "road_major":          ((0.14, 0.14, 0.17, 1.0), 0.00, 0.86),
    "infra_elevated":      ((0.68, 0.68, 0.66, 1.0), 0.05, 0.82),
    "rooftop_accent":      ((1.00, 1.00, 1.00, 1.0), 0.00, 0.20),
}

# Curated chromatic Gurugram / DLF Cyber City architectural swatch palettes (sRGB-like bright multipliers so COLOR_0 stays vibrant!)
ARCH_PALETTES = {
    "glass_office": [
        (0.56, 0.64, 0.74),  # Smoked sapphire-slate
        (0.46, 0.72, 0.70),  # Emerald-teal curtain wall
        (0.76, 0.63, 0.48),  # Warm bronze-amber glass
        (0.78, 0.76, 0.70),  # Champagne-silver glass
        (0.52, 0.56, 0.62),  # Graphite-charcoal glass
        (0.74, 0.56, 0.56),  # Copper-rose smoked glass
    ],
    "concrete_commercial": [
        (0.90, 0.84, 0.73),  # Warm travertine
        (0.88, 0.76, 0.58),  # Sandstone-ochre
        (0.92, 0.89, 0.82),  # Ivory limestone
        (0.82, 0.58, 0.48),  # Muted terracotta
        (0.76, 0.75, 0.73),  # Warm dove-grey
        (0.88, 0.83, 0.74),  # Champagne precast
    ],
    "residential": [
        (0.95, 0.90, 0.80),  # Warm cream
        (0.92, 0.74, 0.62),  # Soft peach-terracotta
        (0.88, 0.80, 0.60),  # Muted ochre
        (0.76, 0.82, 0.74),  # Warm stone-sage
        (0.88, 0.68, 0.64),  # Dusty coral-sand
        (0.92, 0.91, 0.88),  # Crisp off-white
    ],
    "utility_low": [
        (0.66, 0.65, 0.62),
        (0.70, 0.64, 0.54),
        (0.58, 0.60, 0.62),
    ],
}

CROWN_LED_PALETTE = [
    (1.00, 0.82, 0.44),  # Champagne-gold
    (1.00, 0.95, 0.82),  # Warm white
    (1.00, 0.58, 0.24),  # Sunset amber
    (0.32, 0.96, 0.74),  # Emerald-mint
    (1.00, 0.62, 0.74),  # Soft rose-gold
]

LOD2_MATS = {
    "lod2_walls": ((1.0, 1.0, 1.0, 1.0), 0.15, 0.72),  # Base tone driven by COLOR_0
    "lod2_roof":  ((0.18, 0.18, 0.19, 1.0), 0.00, 0.92),
    "park_green": ((0.90, 0.92, 0.88, 1.0), 0.00, 0.95),
    "road_major": ((0.13, 0.13, 0.15, 1.0), 0.00, 0.86),
}

LOD2_CLASS_BASE = {
    "glass_office":        (0.16, 0.20, 0.24),
    "concrete_commercial": (0.68, 0.65, 0.60),
    "residential":         (0.76, 0.71, 0.64),
    "utility_low":         (0.45, 0.45, 0.44),
}


def parse_args() -> argparse.Namespace:
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    parser = argparse.ArgumentParser()
    parser.add_argument("--tiles", nargs="+", required=True)
    parser.add_argument("--out-dir", required=True)
    parser.add_argument("--meta-dir", default=None, help="Optional directory to emit per-tile meta/{tile_id}.json indexed by _FEATURE_ID_0")
    return parser.parse_args(argv)


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


# Varied muted North-Indian ground turf palette (avoids neon flat-green sheets)
PARK_PALETTE = [
    (0.21, 0.34, 0.18),  # Deep shaded olive
    (0.26, 0.40, 0.21),  # Monsoon grass
    (0.36, 0.41, 0.24),  # Warm winter sage
    (0.40, 0.42, 0.29),  # Subtle dusty lawn
]


def park_vcol(seed: str) -> tuple[float, float, float, float]:
    h = hashlib.md5(seed.encode("utf-8")).digest()
    base = PARK_PALETTE[h[0] % len(PARK_PALETTE)]
    return building_vcol(seed + ":v", base)


def make_pbr_mat(name: str, rgba: tuple, metallic: float, roughness: float, use_vcol: bool = True) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if use_vcol:
        attr = nt.nodes.new("ShaderNodeAttribute")
        attr.attribute_name = "Color"
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        mix.inputs["A"].default_value = rgba
        nt.links.new(attr.outputs["Color"], mix.inputs["B"])
        nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
    else:
        bsdf.inputs["Base Color"].default_value = rgba
    return mat


def building_vcol(bid: str, base_rgb: tuple[float, float, float] = (1.0, 1.0, 1.0)) -> tuple[float, float, float, float]:
    """Deterministic per-building luminance (0.86..1.12) with subtle warm/cool shift."""
    h = hashlib.md5(bid.encode("utf-8")).digest()
    lum = 0.86 + 0.26 * (h[0] / 255.0)
    warm = (h[1] / 255.0 - 0.5) * 0.06
    r = max(0.0, min(1.0, base_rgb[0] * (lum + warm)))
    g = max(0.0, min(1.0, base_rgb[1] * lum))
    b = max(0.0, min(1.0, base_rgb[2] * (lum - warm)))
    return (r, g, b, 1.0)


def strip_closing(ring: list[list[float]]) -> list[tuple[float, float]]:
    pts = [(float(p[0]), float(p[1])) for p in ring]
    if len(pts) >= 2 and abs(pts[0][0] - pts[-1][0]) < 1e-6 and abs(pts[0][1] - pts[-1][1]) < 1e-6:
        pts = pts[:-1]
    return pts


def add_wall_strip(
    bm: bmesh.types.BMesh,
    uv_layer,
    col_layer,
    ring_xy: list[tuple[float, float]],
    z_bot: float,
    z_top: float,
    vcol: tuple[float, float, float, float],
    fid_layer=None,
    fid: float = -1.0,
    style_layer=None,
    style_val: float = -1.0,
) -> None:
    """Extrude outward-facing wall quads with world-meter UVs, _FEATURE_ID_0, and _STYLE_ID."""
    n = len(ring_xy)
    if n < 3:
        return
    bots = [bm.verts.new((x, y, z_bot)) for x, y in ring_xy]
    tops = [bm.verts.new((x, y, z_top)) for x, y in ring_xy]
    if fid_layer is not None:
        for v in bots:
            v[fid_layer] = fid
        for v in tops:
            v[fid_layer] = fid
    if style_layer is not None:
        for v in bots:
            v[style_layer] = style_val
        for v in tops:
            v[style_layer] = style_val
    u = 0.0
    for i in range(n):
        j = (i + 1) % n
        x0, y0 = ring_xy[i]
        x1, y1 = ring_xy[j]
        seg_len = ((x1 - x0) ** 2 + (y1 - y0) ** 2) ** 0.5
        if seg_len < 1e-4:
            continue
        try:
            f = bm.faces.new((bots[i], bots[j], tops[j], tops[i]))
        except ValueError:
            continue
        f.smooth = False
        uvs = [(u, z_bot), (u + seg_len, z_bot), (u + seg_len, z_top), (u, z_top)]
        for loop, uv in zip(f.loops, uvs):
            loop[uv_layer].uv = uv
            loop[col_layer] = vcol
        u += seg_len


def add_roof_cap(
    bm: bmesh.types.BMesh,
    uv_layer,
    col_layer,
    ext_xy: list[tuple[float, float]],
    holes_xy: list[list[tuple[float, float]]],
    z_top: float,
    vcol: tuple[float, float, float, float],
    fid_layer=None,
    fid: float = -1.0,
    style_layer=None,
    style_val: float = -1.0,
) -> None:
    """Tessellate concave / holed roof cap with guaranteed +Z upward normals, _FEATURE_ID_0, and _STYLE_ID."""
    if len(ext_xy) < 3:
        return
    loops_2d = [[Vector((x, y, 0.0)) for x, y in ext_xy]]
    flat_pts = list(ext_xy)
    for h in holes_xy:
        if len(h) >= 3:
            loops_2d.append([Vector((x, y, 0.0)) for x, y in h])
            flat_pts.extend(h)

    tris = tessellate_polygon(loops_2d)
    if not tris:
        return
    verts = [bm.verts.new((x, y, z_top)) for x, y in flat_pts]
    if fid_layer is not None:
        for v in verts:
            v[fid_layer] = fid
    if style_layer is not None:
        for v in verts:
            v[style_layer] = style_val
    for i0, i1, i2 in tris:
        if i0 == i1 or i1 == i2 or i2 == i0:
            continue
        v0, v1, v2 = verts[i0], verts[i1], verts[i2]
        nz = (v1.co - v0.co).cross(v2.co - v0.co).z
        if abs(nz) < 1e-6:
            continue
        if nz < 0:
            v1, v2 = v2, v1
        try:
            f = bm.faces.new((v0, v1, v2))
        except ValueError:
            continue
        f.smooth = False
        for loop in f.loops:
            loop[uv_layer].uv = (loop.vert.co.x, loop.vert.co.y)
            loop[col_layer] = vcol


def class_vcol(bid: str, mcls: str) -> tuple[float, float, float, float]:
    """Deterministic chromatic Gurugram palette swatch + gentle luminance variation."""
    pal = ARCH_PALETTES.get(mcls, ARCH_PALETTES["concrete_commercial"])
    h = hashlib.md5(bid.encode("utf-8")).digest()
    base = pal[h[0] % len(pal)]
    lum = 0.92 + 0.16 * (h[1] / 255.0)
    return (
        max(0.0, min(1.0, base[0] * lum)),
        max(0.0, min(1.0, base[1] * lum)),
        max(0.0, min(1.0, base[2] * lum)),
        1.0,
    )


def add_beacon(
    bm: bmesh.types.BMesh,
    uv_layer,
    col_layer,
    cx: float,
    cy: float,
    z_base: float,
    vcol: tuple[float, float, float, float] = (1.0, 0.10, 0.06, 1.0),
) -> None:
    """Compact 8-triangle DGCA crimson aviation beacon atop +1.8m mast."""
    zc = z_base + 1.8
    r = 0.65
    top = bm.verts.new((cx, cy, zc + r))
    bot = bm.verts.new((cx, cy, zc - r))
    ring = [
        bm.verts.new((cx + r, cy, zc)),
        bm.verts.new((cx, cy + r, zc)),
        bm.verts.new((cx - r, cy, zc)),
        bm.verts.new((cx, cy - r, zc)),
    ]
    tris = []
    for i in range(4):
        j = (i + 1) % 4
        tris.append((ring[i], ring[j], top))
        tris.append((ring[j], ring[i], bot))
    for tri in tris:
        try:
            f = bm.faces.new(tri)
        except ValueError:
            continue
        f.smooth = False
        for loop in f.loops:
            loop[uv_layer].uv = (0.0, 0.0)
            loop[col_layer] = vcol


def add_crown_band(
    bm: bmesh.types.BMesh,
    uv_layer,
    col_layer,
    ext_xy: list[tuple[float, float]],
    z_top: float,
    vcol: tuple[float, float, float, float],
) -> None:
    """Slim 0.50m LED perimeter cornice band offset 0.08m outward from wall face."""
    n = len(ext_xy)
    if n < 3:
        return
    cx = sum(p[0] for p in ext_xy) / n
    cy = sum(p[1] for p in ext_xy) / n
    out_ring = []
    for x, y in ext_xy:
        dx, dy = x - cx, y - cy
        d = (dx * dx + dy * dy) ** 0.5
        if d > 1e-4:
            out_ring.append((x + dx / d * 0.14, y + dy / d * 0.14))
        else:
            out_ring.append((x, y))
    add_wall_strip(bm, uv_layer, col_layer, out_ring, z_top - 0.62, z_top - 0.08, vcol)


def add_penthouse(
    bm: bmesh.types.BMesh,
    uv_layer,
    col_layer,
    ext_xy: list[tuple[float, float]],
    z_base: float,
    vcol: tuple[float, float, float, float],
    bid: str = "",
    fid_layer=None,
    fid: float = -1.0,
    style_layer=None,
    style_val: float = -1.0,
) -> tuple[float, float, float]:
    """Add compact hash-offset 2.8m mechanical penthouse box and return beacon anchor (cx, cy, z_top)."""
    xs = [p[0] for p in ext_xy]
    ys = [p[1] for p in ext_xy]
    span_x = max(xs) - min(xs)
    span_y = max(ys) - min(ys)
    h = hashlib.md5(bid.encode("utf-8")).digest() if bid else b"\x80\x80"
    off_x = ((h[0] / 255.0) - 0.5) * 0.30 * span_x
    off_y = ((h[1] / 255.0) - 0.5) * 0.30 * span_y
    cx = (min(xs) + max(xs)) / 2.0 + off_x
    cy = (min(ys) + max(ys)) / 2.0 + off_y
    w = max(3.0, min(14.0, span_x * 0.25))
    d = max(3.0, min(14.0, span_y * 0.25))
    hw, hd = w / 2.0, d / 2.0
    ring = [(cx - hw, cy - hd), (cx + hw, cy - hd), (cx + hw, cy + hd), (cx - hw, cy + hd)]
    add_wall_strip(bm, uv_layer, col_layer, ring, z_base, z_base + 2.8, vcol, fid_layer, fid, style_layer, style_val)
    add_roof_cap(bm, uv_layer, col_layer, ring, [], z_base + 2.8, vcol, fid_layer, fid, style_layer, style_val)
    return cx, cy, z_base + 2.8


def finalize_bucket(name: str, bm: bmesh.types.BMesh, mat: bpy.types.Material) -> bpy.types.Object | None:
    if len(bm.faces) == 0:
        bm.free()
        return None
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    # Ensure Color attribute is active so glTF exports COLOR_0
    if "Color" in mesh.color_attributes:
        mesh.color_attributes.active_color = mesh.color_attributes["Color"]
        mesh.color_attributes.render_color_index = 0
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    bpy.context.collection.objects.link(obj)
    return obj


def build_lod(tile_data: dict, lod: int, out_path: Path, meta_dir: Path | None = None) -> None:
    clear_scene()
    tile_id = tile_data["tile_id"]
    all_buildings = [b for b in tile_data["buildings"] if not b.get("exclude_hero", False)]

    mat_specs = LOD1_MATS if lod == 1 else LOD2_MATS
    mats = {k: make_pbr_mat(f"mat_{k}", *spec, use_vcol=True) for k, spec in mat_specs.items()}
    buckets: dict[str, tuple[bmesh.types.BMesh, object, object, object, object]] = {}
    for k in mat_specs:
        bm = bmesh.new()
        uv = bm.loops.layers.uv.new("UVMap")
        col = bm.loops.layers.color.new("Color")
        fid_layer = bm.verts.layers.float.new("_FEATURE_ID_0")
        style_layer = bm.verts.layers.float.new("_STYLE_ID")
        buckets[k] = (bm, uv, col, fid_layer, style_layer)

    meta_rows: list[dict] = []
    penthouses = 0
    for b in all_buildings:
        ext = strip_closing(b["exterior_xy"])
        if len(ext) < 3:
            continue
        holes = [strip_closing(h) for h in b.get("holes_xy", [])]
        holes = [h for h in holes if len(h) >= 3]
        h_top = float(b["height_m"])
        mcls = b.get("material_class", "concrete_commercial")
        if mcls not in LOD1_MATS:
            mcls = "concrete_commercial"

        xs_b = [p[0] for p in ext]
        ys_b = [p[1] for p in ext]
        min_x, max_x = min(xs_b), max(xs_b)
        min_y, max_y = min(ys_b), max(ys_b)
        cx_b = (min_x + max_x) * 0.5
        cy_b = (min_y + max_y) * 0.5
        # Always index _FEATURE_ID_0 from the full LOD1 building list so LOD1 and LOD2 share identical meta/{tile}.json IDs
        fid = float(len(meta_rows))
        style_id = classify_gurugram_style(
            tile_id,
            b.get("building_class", "unknown"),
            mcls,
            h_top,
            float(b.get("area_m2", 0.0)),
            b.get("name"),
            cx_b,
            cy_b,
        )
        floors = estimate_floors(h_top, style_id)
        top_z = h_top

        emit_geom = not (lod == 2 and (h_top < 6.0 or float(b.get("area_m2", 0.0)) < 40.0))
        if emit_geom:
            if lod == 1:
                wall_key, roof_key = mcls, "roof_cap"
                wall_col = class_vcol(b["id"], mcls)
                roof_col = building_vcol(b["id"] + ":roof", (0.95, 0.96, 0.98))
            else:
                wall_key, roof_key = "lod2_walls", "lod2_roof"
                wall_col = class_vcol(b["id"], mcls)
                roof_col = building_vcol(b["id"] + ":roof", (0.95, 0.96, 0.98))

            bm_w, uv_w, col_w, fid_w, sty_w = buckets[wall_key]
            style_f = float(style_id)
            add_wall_strip(bm_w, uv_w, col_w, ext, -0.5, h_top, wall_col, fid_w, fid, sty_w, style_f)
            for h in holes:
                add_wall_strip(bm_w, uv_w, col_w, h, -0.5, h_top, wall_col, fid_w, fid, sty_w, style_f)

            bm_r, uv_r, col_r, fid_r, sty_r = buckets[roof_key]
            add_roof_cap(bm_r, uv_r, col_r, ext, holes, h_top, roof_col, fid_r, fid, sty_r, style_f)

            crown_ring = ext
            # Stepped upper crown tier on tall glass office skyscrapers (>= 36m & >= 500 m²)
            if lod == 1 and mcls == "glass_office" and h_top >= 36.0 and b["area_m2"] >= 500.0:
                inset_ext = [(cx_b + (x - cx_b) * 0.72, cy_b + (y - cy_b) * 0.72) for x, y in ext]
                add_wall_strip(bm_w, uv_w, col_w, inset_ext, h_top, h_top + 3.2, wall_col, fid_w, fid, sty_w, style_f)
                add_roof_cap(bm_r, uv_r, col_r, inset_ext, [], h_top + 3.2, roof_col, fid_r, fid, sty_r, style_f)
                top_z = h_top + 3.2
                crown_ring = inset_ext

            if lod == 1 and (mcls == "glass_office" or (h_top >= 24.0 and b["area_m2"] >= 400.0)):
                _, _, top_z = add_penthouse(bm_r, uv_r, col_r, crown_ring, top_z, roof_col, b["id"], fid_r, fid, sty_r, style_f)
                penthouses += 1

            # Glowing rooftop LED crown band (~45% of glass_office towers >= 26m)
            if lod == 1 and "rooftop_accent" in buckets:
                bm_a, uv_a, col_a, fid_a, sty_a = buckets["rooftop_accent"]
                hd = hashlib.md5((b["id"] + ":led").encode("utf-8")).digest()
                if mcls == "glass_office" and h_top >= 26.0 and hd[0] < 115:
                    lc = CROWN_LED_PALETTE[hd[1] % len(CROWN_LED_PALETTE)]
                    add_crown_band(bm_a, uv_a, col_a, ext, h_top, (lc[0], lc[1], lc[2], 1.0))
                    # Mark crown accent vertices as -1 so clicking an LED band never collides with fid 0
                    for v in bm_a.verts:
                        v[fid_a] = -1.0
                        v[sty_a] = -1.0

        # Store compact tile-local metadata (glTF Y-up: x_gltf=x_utm, y_gltf=z_utm, z_gltf=-y_utm)
        rec: dict = {
            "gers": b["id"],
            "s": style_id,
            "h": round(h_top, 1),
            "hs": b.get("height_source", "default:class_area"),
            "f": floors,
            "a": round(float(b.get("area_m2", 0.0)), 1),
            "c": [round(cx_b, 1), round(top_z * 0.5, 1), round(-cy_b, 1)],
            "half": [round((max_x - min_x) * 0.5, 1), round(top_z * 0.5, 1), round((max_y - min_y) * 0.5, 1)],
        }
        if b.get("name"):
            rec["n"] = b["name"]
        bcls = b.get("building_class")
        if bcls and bcls != "unknown":
            rec["cls"] = bcls
        meta_rows.append(rec)

    # Add zero-Z-fighting urban ground fabric (parks, minor/major roads, flyovers & Rapid Metro viaduct)
    infra = tile_data.get("infra") or {}
    def add_flat_layer(key: str, polys: list[dict], z_level: float, col_fn) -> None:
        if key not in buckets:
            return
        bm_i, uv_i, col_i, fid_i, sty_i = buckets[key]
        for idx, p in enumerate(polys):
            ext = strip_closing(p["exterior_xy"])
            if len(ext) < 3:
                continue
            holes = [strip_closing(h) for h in p.get("holes_xy", [])]
            holes = [h for h in holes if len(h) >= 3]
            add_roof_cap(bm_i, uv_i, col_i, ext, holes, z_level, col_fn(idx), fid_i, -1.0, sty_i, -1.0)

    def add_slab_layer(key: str, polys: list[dict], z_bot: float, z_top: float, wall_col, top_col) -> None:
        if key not in buckets:
            return
        bm_i, uv_i, col_i, fid_i, sty_i = buckets[key]
        for p in polys:
            ext = strip_closing(p["exterior_xy"])
            if len(ext) < 3:
                continue
            holes = [strip_closing(h) for h in p.get("holes_xy", [])]
            holes = [h for h in holes if len(h) >= 3]
            add_wall_strip(bm_i, uv_i, col_i, ext, z_bot, z_top, wall_col, fid_i, -1.0, sty_i, -1.0)
            for h in holes:
                add_wall_strip(bm_i, uv_i, col_i, h, z_bot, z_top, wall_col, fid_i, -1.0, sty_i, -1.0)
            add_roof_cap(bm_i, uv_i, col_i, ext, holes, z_top, top_col, fid_i, -1.0, sty_i, -1.0)

    def add_piers(key: str, pts: list[list[float]], z_top: float, vcol) -> None:
        if key not in buckets:
            return
        bm_i, uv_i, col_i, fid_i, sty_i = buckets[key]
        hp = 0.8  # 1.6m x 1.6m square concrete pier
        for x, y in pts:
            ring = [(x - hp, y - hp), (x + hp, y - hp), (x + hp, y + hp), (x - hp, y + hp)]
            add_wall_strip(bm_i, uv_i, col_i, ring, -0.5, z_top, vcol, fid_i, -1.0, sty_i, -1.0)

    add_flat_layer("park_green", infra.get("parks", []), 0.03, lambda i: park_vcol(f"{tile_id}:pk:{i}"))
    if lod == 1:
        add_flat_layer("road_minor", infra.get("minor_roads", []), 0.09, lambda _: (0.95, 0.95, 0.97, 1.0))
    add_flat_layer("road_major", infra.get("major_roads", []), 0.16, lambda _: (0.92, 0.92, 0.95, 1.0))
    if lod == 1:
        # Flyovers at Z=5.3..6.5m, Rapid Metro box girder matched flush to hero Metro_Deck Y=[8.15..9.75]m!
        add_slab_layer("infra_elevated", infra.get("flyovers", []), 5.3, 6.5, (0.85, 0.85, 0.83, 1.0), (0.34, 0.34, 0.38, 1.0))
        add_piers("infra_elevated", infra.get("flyover_piers", []), 5.3, (0.80, 0.80, 0.78, 1.0))
        add_slab_layer("infra_elevated", infra.get("metro_viaduct", []), 8.15, 9.75, (0.90, 0.92, 0.94, 1.0), (0.76, 0.82, 0.86, 1.0))
        add_piers("infra_elevated", infra.get("metro_piers", []), 8.15, (0.84, 0.86, 0.88, 1.0))

    created = 0
    total_faces = 0
    for k, (bm, _, _, _, _) in buckets.items():
        total_faces += len(bm.faces)
        obj = finalize_bucket(f"{tile_id}_lod{lod}_{k}", bm, mats[k])
        if obj is not None:
            created += 1

    if lod == 1 and meta_dir is not None:
        meta_dir.mkdir(parents=True, exist_ok=True)
        (meta_dir / f"{tile_id}.json").write_text(
            json.dumps(meta_rows, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )

    out_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_attributes=True,
        export_materials="EXPORT",
    )
    print(f"[build_tile_glb] {out_path.name}: buildings={len(meta_rows)} penthouses={penthouses} meshes={created} faces={total_faces} bytes={out_path.stat().st_size}")


def main() -> int:
    args = parse_args()
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    meta_dir = Path(args.meta_dir) if args.meta_dir else None
    for tpath in args.tiles:
        data = json.loads(Path(tpath).read_text(encoding="utf-8"))
        tid = data["tile_id"]
        build_lod(data, 1, out_dir / f"{tid}_lod1.glb", meta_dir)
        build_lod(data, 2, out_dir / f"{tid}_lod2.glb", None)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
