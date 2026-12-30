"""Headless Blender 5.3.1 generator for assets/zeppelin_blimp.glb (100% MIT).

Inspired by monumental brushed-silver sky zeppelins suspending giant vertical
cloth billboards from a rigid steel spreader bar:
  - Hull_Envelope: 72 m long x 19 m diameter ribbed brushed-silver cigar hull
  - Tail fins (4 cruciform) + nose mooring cone + underslung glazed gondola cabin
  - Prop_L, Prop_R: side engine nacelles with separate propeller blade meshes
  - Steel spreader bar (22 m wide) + 4 angled rigging cables
  - Banner_Cloth: 20 m wide x 34 m tall subdivided double-sided vertical fabric poster
    (front +X / back -X separated 0.10 m with mirrored U so headlines read left-to-right
     from BOTH sides; top edge pinned cleanly at v=1.0 for Three.js GLSL cloth-wave shader!)

Usage:
  D:\\Blender\\blender.exe --background --factory-startup --python scripts/build_zeppelin.py
"""

from __future__ import annotations

import math
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parent.parent
OUT_GLB = ROOT / "assets" / "zeppelin_blimp.glb"


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name: str, rgba, metallic: float = 0.0, roughness: float = 0.5, emit=None, emit_s: float = 0.0) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if emit is not None and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = emit
        bsdf.inputs["Emission Strength"].default_value = emit_s
    return mat


def build_hull(mat_silver: bpy.types.Material, mat_rib: bpy.types.Material) -> bpy.types.Object:
    """Sleek 72 m long x 19 m diameter ribbed cigar envelope along Blender X axis."""
    bm = bmesh.new()
    segs_u = 28  # lengthwise
    segs_v = 24  # radial
    length = 72.0
    max_r = 9.5

    rings = []
    for iu in range(segs_u + 1):
        t = iu / segs_u  # 0 (tail) -> 1 (nose)
        x = (t - 0.5) * length
        # Slightly fuller nose, tapered aerodynamic tail (true Zeppelin profile!)
        s = math.sin(t * math.pi)
        taper = 0.88 + 0.24 * t if t > 0.5 else 0.72 + 0.56 * t
        r = max(0.35, max_r * (s ** 0.62) * taper)
        # Subtle structural rib bulge every 3 rings
        if iu % 3 == 0 and 2 <= iu <= segs_u - 2:
            r += 0.14
        ring = []
        for iv in range(segs_v):
            ang = (iv / segs_v) * math.tau
            y = math.cos(ang) * r
            z = math.sin(ang) * r
            ring.append(bm.verts.new((x, y, z)))
        rings.append(ring)

    uv_layer = bm.loops.layers.uv.new("UVMap")
    for iu in range(segs_u):
        for iv in range(segs_v):
            jn = (iv + 1) % segs_v
            f = bm.faces.new((rings[iu][iv], rings[iu + 1][iv], rings[iu + 1][jn], rings[iu][jn]))
            f.smooth = True
            for lp in f.loops:
                lp[uv_layer].uv = (iu / segs_u, iv / segs_v)

    # Cap nose & tail cleanly
    f_tail = bm.faces.new(list(reversed(rings[0])))
    f_nose = bm.faces.new(rings[-1])
    f_tail.smooth = True
    f_nose.smooth = True

    mesh = bpy.data.meshes.new("Hull_Envelope_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("Hull_Envelope", mesh)
    obj.data.materials.append(mat_silver)
    bpy.context.collection.objects.link(obj)
    return obj


def add_box(name: str, loc, size, mat: bpy.types.Material, rot=(0.0, 0.0, 0.0)) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.data.materials.append(mat)
    return o


def build_tail_fins_and_gondola(mat_silver, mat_dark, mat_glass, mat_red, mat_green) -> None:
    # 4 cruciform aerodynamic tail fins embedded solidly into the tapered hull (zero floating gap!)
    add_box("Fin_Top", (-25.5, 0.0, 6.2), (12.0, 0.55, 9.6), mat_silver)
    add_box("Fin_Bot", (-25.5, 0.0, -6.2), (12.0, 0.55, 8.8), mat_silver)
    add_box("Fin_Left", (-25.5, 6.2, 0.0), (12.0, 9.6, 0.55), mat_silver)
    add_box("Fin_Right", (-25.5, -6.2, 0.0), (12.0, 9.6, 0.55), mat_silver)

    # Aviation nav beacons (red port, green starboard, red dorsal)
    for nm, pos, mat in (
        ("Nav_Port", (-29.5, 10.9, 0.0), mat_red),
        ("Nav_Starboard", (-29.5, -10.9, 0.0), mat_green),
        ("Strobe_Top", (-2.0, 0.0, 10.2), mat_red),
    ):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=8, radius=0.55, location=pos)
        o = bpy.context.active_object
        o.name = nm
        o.data.materials.append(mat)

    # Underslung glazed passenger gondola cabin
    add_box("Gondola_Body", (12.0, 0.0, -10.8), (11.5, 3.2, 2.8), mat_dark)
    add_box("Gondola_Windows", (12.0, 0.0, -10.5), (9.8, 3.32, 1.05), mat_glass)

    # Twin side engine nacelles + separate Prop_L / Prop_R rotating blades
    for side, sgn in (("L", 1.0), ("R", -1.0)):
        add_box(f"Nacelle_{side}", (-6.0, sgn * 8.6, -5.8), (4.2, 1.6, 1.6), mat_dark)
        bm = bmesh.new()
        for ang in (0.0, math.pi * 0.5):
            v1 = Vector((0, math.cos(ang) * 2.1, math.sin(ang) * 2.1))
            v2 = Vector((0, -math.cos(ang) * 2.1, -math.sin(ang) * 2.1))
            p = Vector((0, -math.sin(ang) * 0.22, math.cos(ang) * 0.22))
            bm.faces.new((
                bm.verts.new(v1 + p),
                bm.verts.new(v1 - p),
                bm.verts.new(v2 - p),
                bm.verts.new(v2 + p),
            ))
        pm = bpy.data.meshes.new(f"Prop_{side}_Mesh")
        bm.to_mesh(pm)
        bm.free()
        po = bpy.data.objects.new(f"Prop_{side}", pm)
        po.location = (-8.25, sgn * 8.6, -5.8)
        po.data.materials.append(mat_silver)
        bpy.context.collection.objects.link(po)


def build_rigging_and_cloth_banner(mat_dark, mat_banner) -> None:
    """Rigid horizontal spreader bar + 4 angled steel cables + double-sided 20x34m vertical banner."""
    # Rigid dark-steel spreader bar suspended cleanly beneath the belly
    bar_z = -14.2
    add_box("Spreader_Bar", (0.0, 0.0, bar_z), (22.0, 0.55, 0.55), mat_dark)
    add_box("Hem_Weight_Bar", (0.0, 0.0, bar_z - 34.0), (20.4, 0.28, 0.28), mat_dark)

    # 4 vertical/angled tension cables connecting hull belly to spreader bar
    for cx_hull, cx_bar in ((-14.0, -9.8), (-6.0, -3.5), (6.0, 3.5), (14.0, 9.8)):
        p0 = Vector((cx_hull, 0.0, -8.8))
        p1 = Vector((cx_bar, 0.0, bar_z))
        mid = (p0 + p1) * 0.5
        diff = p1 - p0
        length = diff.length
        bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=0.09, depth=length, location=mid)
        c = bpy.context.active_object
        c.name = f"Cable_{int(cx_bar)}"
        c.rotation_mode = "QUATERNION"
        c.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(diff.normalized())
        c.data.materials.append(mat_dark)

    # Double-sided 20 m wide x 34 m tall cloth banner (16 x 24 subdivided grid for silky GLSL waves!)
    # UV orientation verified against Three.js glTF export (flipY=false):
    #   Blender +Y (Three -Z) viewer sees +X on LEFT -> flip_u=True puts u=0 on viewer's LEFT.
    #   Blender -Y (Three +Z) viewer sees -X on LEFT -> flip_u=False puts u=0 on viewer's LEFT.
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    nx, nz = 16, 24
    w, h = 20.0, 34.0
    for side_idx, (y_off, flip_u) in enumerate(((0.08, True), (-0.08, False))):
        grid = []
        for iz in range(nz + 1):
            v = iz / nz  # 0 (bottom hem) -> 1 (top pinned spreader bar)
            z = bar_z - (1.0 - v) * h
            row = []
            for ix in range(nx + 1):
                u = ix / nx
                x = (u - 0.5) * w
                row.append(bm.verts.new((x, y_off, z)))
            grid.append(row)
        for iz in range(nz):
            for ix in range(nx):
                a, b = grid[iz][ix], grid[iz][ix + 1]
                c, d = grid[iz + 1][ix + 1], grid[iz + 1][ix]
                f = bm.faces.new((a, b, c, d) if not flip_u else (b, a, d, c))
                f.smooth = True
                for lp in f.loops:
                    co = lp.vert.co
                    uu = (co.x / w) + 0.5
                    if flip_u:
                        uu = 1.0 - uu
                    vv = (co.z - (bar_z - h)) / h
                    lp[uv_layer].uv = (uu, vv)

    mesh = bpy.data.meshes.new("Banner_Cloth_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    bo = bpy.data.objects.new("Banner_Cloth", mesh)
    bo.data.materials.append(mat_banner)
    bpy.context.collection.objects.link(bo)


def main() -> int:
    clear_scene()
    mat_silver = make_mat("ZeppelinSilver", (0.78, 0.81, 0.85, 1.0), metallic=0.88, roughness=0.26)
    mat_dark = make_mat("ZeppelinDarkSteel", (0.12, 0.14, 0.18, 1.0), metallic=0.72, roughness=0.42)
    mat_glass = make_mat("GondolaWarmGlass", (1.0, 0.84, 0.56, 1.0), metallic=0.2, roughness=0.14, emit=(1.0, 0.78, 0.42, 1.0), emit_s=2.4)
    mat_red = make_mat("ZeppelinStrobeRed", (1.0, 0.12, 0.08, 1.0), emit=(1.0, 0.10, 0.06, 1.0), emit_s=4.5)
    mat_green = make_mat("ZeppelinNavGreen", (0.10, 1.0, 0.35, 1.0), emit=(0.10, 1.0, 0.35, 1.0), emit_s=4.0)
    mat_banner = make_mat("BannerClothMat", (0.94, 0.92, 0.88, 1.0), metallic=0.0, roughness=0.78)

    build_hull(mat_silver, mat_dark)
    build_tail_fins_and_gondola(mat_silver, mat_dark, mat_glass, mat_red, mat_green)
    build_rigging_and_cloth_banner(mat_dark, mat_banner)

    OUT_GLB.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT_GLB),
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
    )
    print(f"[build_zeppelin] Exported {OUT_GLB} ({OUT_GLB.stat().st_size / 1024:.1f} KB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
