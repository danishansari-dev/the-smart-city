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

LOD1_MATS = {
    "glass_office":        ((0.14, 0.17, 0.20, 1.0), 0.65, 0.18),
    "concrete_commercial": ((0.68, 0.65, 0.60, 1.0), 0.00, 0.82),
    "residential":         ((0.76, 0.71, 0.64, 1.0), 0.00, 0.88),
    "utility_low":         ((0.45, 0.45, 0.44, 1.0), 0.00, 0.90),
    "roof_cap":            ((0.18, 0.18, 0.19, 1.0), 0.00, 0.92),
    "park_green":          ((0.20, 0.42, 0.19, 1.0), 0.00, 0.94),
    "road_minor":          ((0.22, 0.22, 0.23, 1.0), 0.00, 0.88),
    "road_major":          ((0.13, 0.13, 0.15, 1.0), 0.00, 0.86),
    "infra_elevated":      ((0.62, 0.62, 0.60, 1.0), 0.05, 0.82),
}

LOD2_MATS = {
    "lod2_walls": ((1.0, 1.0, 1.0, 1.0), 0.15, 0.72),  # Base tone driven by COLOR_0
    "lod2_roof":  ((0.18, 0.18, 0.19, 1.0), 0.00, 0.92),
    "park_green": ((0.20, 0.42, 0.19, 1.0), 0.00, 0.94),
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
    return parser.parse_args(argv)


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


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
) -> None:
    """Extrude outward-facing wall quads with world-meter UVs (u=cum_len, v=z)."""
    n = len(ring_xy)
    if n < 3:
        return
    bots = [bm.verts.new((x, y, z_bot)) for x, y in ring_xy]
    tops = [bm.verts.new((x, y, z_top)) for x, y in ring_xy]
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
) -> None:
    """Tessellate concave / holed roof cap with guaranteed +Z upward normals."""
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


def add_penthouse(
    bm: bmesh.types.BMesh,
    uv_layer,
    col_layer,
    ext_xy: list[tuple[float, float]],
    z_base: float,
    vcol: tuple[float, float, float, float],
) -> None:
    """Add compact 2.8m mechanical penthouse box on tall glass office roofs (10 tris)."""
    xs = [p[0] for p in ext_xy]
    ys = [p[1] for p in ext_xy]
    cx = (min(xs) + max(xs)) / 2.0
    cy = (min(ys) + max(ys)) / 2.0
    w = max(3.0, min(14.0, (max(xs) - min(xs)) * 0.25))
    d = max(3.0, min(14.0, (max(ys) - min(ys)) * 0.25))
    hw, hd = w / 2.0, d / 2.0
    ring = [(cx - hw, cy - hd), (cx + hw, cy - hd), (cx + hw, cy + hd), (cx - hw, cy + hd)]
    add_wall_strip(bm, uv_layer, col_layer, ring, z_base, z_base + 2.8, vcol)
    add_roof_cap(bm, uv_layer, col_layer, ring, [], z_base + 2.8, vcol)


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


def build_lod(tile_data: dict, lod: int, out_path: Path) -> None:
    clear_scene()
    tile_id = tile_data["tile_id"]
    buildings = [b for b in tile_data["buildings"] if not b.get("exclude_hero", False)]
    if lod == 2:
        buildings = [b for b in buildings if b["height_m"] >= 6.0 and b["area_m2"] >= 40.0]

    mat_specs = LOD1_MATS if lod == 1 else LOD2_MATS
    mats = {k: make_pbr_mat(f"mat_{k}", *spec, use_vcol=True) for k, spec in mat_specs.items()}
    buckets: dict[str, tuple[bmesh.types.BMesh, object, object]] = {}
    for k in mat_specs:
        bm = bmesh.new()
        uv = bm.loops.layers.uv.new("UVMap")
        col = bm.loops.layers.color.new("Color")
        buckets[k] = (bm, uv, col)

    penthouses = 0
    for b in buildings:
        ext = strip_closing(b["exterior_xy"])
        if len(ext) < 3:
            continue
        holes = [strip_closing(h) for h in b.get("holes_xy", [])]
        holes = [h for h in holes if len(h) >= 3]
        h_top = float(b["height_m"])
        mcls = b.get("material_class", "concrete_commercial")
        if mcls not in LOD1_MATS:
            mcls = "concrete_commercial"

        if lod == 1:
            wall_key, roof_key = mcls, "roof_cap"
            wall_col = building_vcol(b["id"], (1.0, 1.0, 1.0))
            roof_col = building_vcol(b["id"] + ":roof", (1.0, 1.0, 1.0))
        else:
            wall_key, roof_key = "lod2_walls", "lod2_roof"
            base = LOD2_CLASS_BASE.get(mcls, (0.68, 0.65, 0.60))
            wall_col = building_vcol(b["id"], base)
            roof_col = building_vcol(b["id"] + ":roof", (1.0, 1.0, 1.0))

        bm_w, uv_w, col_w = buckets[wall_key]
        add_wall_strip(bm_w, uv_w, col_w, ext, -0.5, h_top, wall_col)
        for h in holes:
            add_wall_strip(bm_w, uv_w, col_w, h, -0.5, h_top, wall_col)

        bm_r, uv_r, col_r = buckets[roof_key]
        add_roof_cap(bm_r, uv_r, col_r, ext, holes, h_top, roof_col)

        if lod == 1 and (mcls == "glass_office" or (h_top >= 24.0 and b["area_m2"] >= 400.0)):
            add_penthouse(bm_r, uv_r, col_r, ext, h_top, roof_col)
            penthouses += 1

    # Add zero-Z-fighting urban ground fabric (parks, minor/major roads, flyovers & Rapid Metro viaduct)
    infra = tile_data.get("infra") or {}
    def add_flat_layer(key: str, polys: list[dict], z_level: float, col_fn) -> None:
        if key not in buckets:
            return
        bm_i, uv_i, col_i = buckets[key]
        for idx, p in enumerate(polys):
            ext = strip_closing(p["exterior_xy"])
            if len(ext) < 3:
                continue
            holes = [strip_closing(h) for h in p.get("holes_xy", [])]
            holes = [h for h in holes if len(h) >= 3]
            add_roof_cap(bm_i, uv_i, col_i, ext, holes, z_level, col_fn(idx))

    def add_slab_layer(key: str, polys: list[dict], z_bot: float, z_top: float, wall_col, top_col) -> None:
        if key not in buckets:
            return
        bm_i, uv_i, col_i = buckets[key]
        for p in polys:
            ext = strip_closing(p["exterior_xy"])
            if len(ext) < 3:
                continue
            holes = [strip_closing(h) for h in p.get("holes_xy", [])]
            holes = [h for h in holes if len(h) >= 3]
            add_wall_strip(bm_i, uv_i, col_i, ext, z_bot, z_top, wall_col)
            for h in holes:
                add_wall_strip(bm_i, uv_i, col_i, h, z_bot, z_top, wall_col)
            add_roof_cap(bm_i, uv_i, col_i, ext, holes, z_top, top_col)

    def add_piers(key: str, pts: list[list[float]], z_top: float, vcol) -> None:
        if key not in buckets:
            return
        bm_i, uv_i, col_i = buckets[key]
        hp = 0.8  # 1.6m x 1.6m square concrete pier
        for x, y in pts:
            ring = [(x - hp, y - hp), (x + hp, y - hp), (x + hp, y + hp), (x - hp, y + hp)]
            add_wall_strip(bm_i, uv_i, col_i, ring, -0.5, z_top, vcol)

    add_flat_layer("park_green", infra.get("parks", []), 0.03, lambda i: building_vcol(f"{tile_id}:pk:{i}", (0.95, 1.0, 0.90)))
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
    for k, (bm, _, _) in buckets.items():
        total_faces += len(bm.faces)
        obj = finalize_bucket(f"{tile_id}_lod{lod}_{k}", bm, mats[k])
        if obj is not None:
            created += 1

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
    print(f"[build_tile_glb] {out_path.name}: buildings={len(buildings)} penthouses={penthouses} meshes={created} faces={total_faces} bytes={out_path.stat().st_size}")


def main() -> int:
    args = parse_args()
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    for tpath in args.tiles:
        data = json.loads(Path(tpath).read_text(encoding="utf-8"))
        tid = data["tile_id"]
        build_lod(data, 1, out_dir / f"{tid}_lod1.glb")
        build_lod(data, 2, out_dir / f"{tid}_lod2.glb")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
