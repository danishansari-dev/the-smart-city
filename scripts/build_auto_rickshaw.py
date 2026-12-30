"""Headless Blender 5.3.1 procedural builder for an authentic Gurugram green-and-yellow CNG Auto-Rickshaw.

100% original MIT-licensed geometry (no third-party models).
Exports `assets/vehicles/auto_rickshaw.glb` normalized to:
  - Nose pointing along glTF +Z (Blender -Y before export_yup=True)
  - Ground flush at glTF Y = 0
  - 3 separate wheel nodes: wheel_f, wheel_rl, wheel_rr (matches vehicleModels.ts!)
  - Distinct named PBR materials: Body_Green, Canopy_Yellow, Chassis_Dark, Glass_Tint,
    Seat_Vinyl, Tire_Rubber, Rim_Silver, Chrome_Trim, Headlight_Lens, Taillight_Red, Blinker_Amber

Usage:
  D:\\Blender\\blender.exe --background --factory-startup --python scripts/build_auto_rickshaw.py -- ^
    --out build/auto_rickshaw_raw.glb
"""

from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path

import bmesh
import bpy


def parse_args() -> argparse.Namespace:
    argv = sys.argv
    argv = argv[argv.index("--") + 1 :] if "--" in argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--out", default="build/auto_rickshaw_raw.glb")
    return p.parse_args(argv)


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name: str, rgba: tuple, metallic=0.0, roughness=0.5, emission=None, emit_strength=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if emission is not None and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = emission
        bsdf.inputs["Emission Strength"].default_value = emit_strength
    return m


def assign_smooth(obj: bpy.types.Object, angle_deg: float = 38.0) -> None:
    for p in obj.data.polygons:
        p.use_smooth = True


def add_box(name: str, loc: tuple, scale: tuple, rot: tuple, mat, bevel_w: float = 0.0) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel_w > 0:
        mod = o.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel_w
        mod.segments = 2
        mod.limit_method = "ANGLE"
        bpy.ops.object.modifier_apply(modifier="Bevel")
    assign_smooth(o)
    o.data.materials.append(mat)
    return o


def add_cyl(name: str, loc: tuple, radius: float, depth: float, rot: tuple, mat, verts: int = 16) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    assign_smooth(o)
    o.data.materials.append(mat)
    return o


def make_wheel(name: str, x: float, y: float, z: float, mat_tire, mat_rim) -> None:
    """Creates a tire+hub wheel object centered on its axle so Three.js can spin it cleanly."""
    bpy.ops.mesh.primitive_torus_add(
        major_radius=0.175,
        minor_radius=0.065,
        major_segments=18,
        minor_segments=10,
        location=(0, 0, 0),
        rotation=(0, math.pi / 2, 0),
    )
    tire = bpy.context.active_object
    tire.name = f"{name}_tire"
    tire.data.materials.append(mat_tire)
    assign_smooth(tire)

    rim = add_cyl(f"{name}_rim", (0, 0, 0), 0.125, 0.085, (0, math.pi / 2, 0), mat_rim, verts=14)
    hub = add_cyl(f"{name}_hub", (0, 0, 0), 0.045, 0.115, (0, math.pi / 2, 0), mat_rim, verts=10)

    bpy.ops.object.select_all(action="DESELECT")
    tire.select_set(True)
    rim.select_set(True)
    hub.select_set(True)
    bpy.context.view_layer.objects.active = tire
    bpy.ops.object.join()
    tire.name = name
    tire.location = (x, y, z)


def build_curved_canopy(mat_yellow) -> bpy.types.Object:
    """Sculpts the signature arched soft-top canopy over the auto-rickshaw cabin."""
    bm = bmesh.new()
    y_stations = [-0.50, -0.25, 0.15, 0.55, 0.90, 1.18]
    widths = [0.56, 0.62, 0.64, 0.64, 0.62, 0.56]
    z_bases = [1.50, 1.56, 1.58, 1.58, 1.56, 1.44]
    rings = []
    segs = 10
    for yi, w, zb in zip(y_stations, widths, z_bases):
        ring = []
        for s in range(segs + 1):
            t = s / segs
            ang = math.pi * (1.0 - t)
            x = math.cos(ang) * w
            z = zb + math.sin(ang) * (0.20 if -0.25 <= yi <= 0.90 else 0.14)
            ring.append(bm.verts.new((x, yi, z)))
        rings.append(ring)
    for r0, r1 in zip(rings[:-1], rings[1:]):
        for i in range(segs):
            bm.faces.new((r0[i], r0[i + 1], r1[i + 1], r1[i]))
    # Solidify slightly for real canvas thickness
    mesh = bpy.data.meshes.new("Canopy_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("Canopy_Yellow", mesh)
    bpy.context.collection.objects.link(obj)
    sol = obj.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.04
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier="Solidify")
    assign_smooth(obj)
    obj.data.materials.append(mat_yellow)
    return obj


def main() -> int:
    args = parse_args()
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    clear_scene()

    # In Blender Z-up: -Y is FORWARD (maps to +Z in glTF Y-up!)
    mat_green = make_mat("Body_Green", (0.04, 0.42, 0.19, 1.0), metallic=0.22, roughness=0.28)
    mat_yellow = make_mat("Canopy_Yellow", (0.95, 0.72, 0.04, 1.0), metallic=0.05, roughness=0.45)
    mat_dark = make_mat("Chassis_Dark", (0.08, 0.09, 0.11, 1.0), metallic=0.45, roughness=0.58)
    mat_glass = make_mat("Glass_Tint", (0.08, 0.14, 0.22, 0.72), metallic=0.1, roughness=0.06)
    mat_seat = make_mat("Seat_Vinyl", (0.14, 0.12, 0.11, 1.0), metallic=0.0, roughness=0.72)
    mat_tire = make_mat("Tire_Rubber", (0.05, 0.05, 0.06, 1.0), metallic=0.0, roughness=0.88)
    mat_rim = make_mat("Rim_Silver", (0.68, 0.71, 0.75, 1.0), metallic=0.85, roughness=0.25)
    mat_chrome = make_mat("Chrome_Trim", (0.86, 0.88, 0.90, 1.0), metallic=0.95, roughness=0.12)
    mat_head = make_mat("Headlight_Lens", (1.0, 0.96, 0.84, 1.0), metallic=0.1, roughness=0.08, emission=(1.0, 0.94, 0.80, 1.0), emit_strength=3.0)
    mat_tail = make_mat("Taillight_Red", (0.9, 0.06, 0.04, 1.0), metallic=0.1, roughness=0.15, emission=(1.0, 0.08, 0.04, 1.0), emit_strength=2.2)
    mat_amber = make_mat("Blinker_Amber", (1.0, 0.56, 0.04, 1.0), metallic=0.05, roughness=0.20, emission=(1.0, 0.55, 0.04, 1.0), emit_strength=1.2)

    # Chassis floorboard & lower green rear engine bay
    add_box("Floor_Pan", (0.0, 0.10, 0.26), (1.16, 2.02, 0.09), (0, 0, 0), mat_dark, 0.02)
    add_box("Body_Rear", (0.0, 0.76, 0.62), (1.26, 0.96, 0.68), (0, 0, 0), mat_green, 0.07)
    add_box("Body_Rear_Upper", (0.0, 0.92, 0.98), (1.22, 0.60, 0.26), (0, 0, 0), mat_yellow, 0.05)

    # Green side skirt sills & rear wheel arches
    for sx in (-0.56, 0.56):
        add_box(f"Side_Sill_{sx}", (sx, 0.05, 0.42), (0.14, 1.15, 0.30), (0, 0, 0), mat_green, 0.03)
        add_cyl(f"Side_Post_Front_{sx}", (sx * 0.97, -0.44, 1.18), 0.022, 0.76, (0.18, 0, 0), mat_dark, 8)
        add_cyl(f"Side_Post_Mid_{sx}", (sx * 1.01, 0.26, 1.24), 0.022, 0.78, (0, 0, 0), mat_dark, 8)
        add_cyl(f"Side_Post_Rear_{sx}", (sx * 1.01, 1.02, 1.24), 0.022, 0.66, (0, 0, 0), mat_dark, 8)
        add_box(f"Guard_Rail_{sx}", (sx * 1.01, 0.42, 0.74), (0.03, 0.88, 0.035), (0, 0, 0), mat_chrome, 0.008)

    # Signature rounded front nose cowl & curved mudguard fender
    add_box("Front_Cowl", (0.0, -0.78, 0.64), (1.06, 0.56, 0.72), (0.16, 0, 0), mat_green, 0.14)
    add_box("Front_Stripe", (0.0, -0.82, 0.86), (1.02, 0.44, 0.16), (0.16, 0, 0), mat_yellow, 0.04)
    add_box("Front_Fender", (0.0, -1.00, 0.39), (0.30, 0.48, 0.16), (-0.12, 0, 0), mat_green, 0.06)
    add_cyl("Front_Fork", (0.0, -0.96, 0.44), 0.035, 0.44, (0.14, 0, 0), mat_chrome, 10)
    add_box("Front_Bumper", (0.0, -1.11, 0.32), (0.98, 0.07, 0.09), (0, 0, 0), mat_chrome, 0.02)

    # Angled windshield glass + yellow upper brow + frame
    add_box("Windshield_Frame", (0.0, -0.58, 1.20), (1.10, 0.06, 0.60), (0.24, 0, 0), mat_yellow, 0.02)
    add_box("Windshield_Glass", (0.0, -0.60, 1.20), (0.98, 0.05, 0.48), (0.24, 0, 0), mat_glass, 0.01)

    # Signature arched yellow canopy roof
    build_curved_canopy(mat_yellow)

    # Driver seat, rear passenger bench & handlebar
    add_box("Driver_Seat", (0.0, -0.22, 0.56), (0.44, 0.36, 0.14), (0, 0, 0), mat_seat, 0.03)
    add_box("Rear_Bench_Cushion", (0.0, 0.62, 0.60), (1.12, 0.46, 0.16), (0, 0, 0), mat_seat, 0.04)
    add_box("Rear_Bench_Back", (0.0, 0.88, 0.90), (1.12, 0.14, 0.46), (-0.10, 0, 0), mat_seat, 0.04)
    add_cyl("Handlebar", (0.0, -0.54, 0.90), 0.022, 0.62, (0, math.pi / 2, 0), mat_chrome, 10)

    # Round central headlight + twin amber front blinkers + crimson taillights + rear bumper
    add_cyl("Headlight_Bezel", (0.0, -1.07, 0.69), 0.115, 0.07, (math.pi / 2, 0, 0), mat_chrome, 16)
    add_cyl("Headlight_Lens", (0.0, -1.10, 0.69), 0.095, 0.04, (math.pi / 2, 0, 0), mat_head, 16)
    for sx in (-0.42, 0.42):
        add_box(f"Blinker_{sx}", (sx, -1.04, 0.72), (0.12, 0.06, 0.07), (0, 0, 0), mat_amber, 0.015)
        add_box(f"Taillight_{sx}", (sx, 1.24, 0.62), (0.16, 0.06, 0.09), (0, 0, 0), mat_tail, 0.015)
    add_box("Rear_Bumper", (0.0, 1.26, 0.34), (1.24, 0.08, 0.09), (0, 0, 0), mat_chrome, 0.02)

    # Rear-mounted spare tire (authentic Indian auto-rickshaw detail!)
    add_cyl("Spare_Tire", (0.0, 1.26, 0.76), 0.21, 0.11, (math.pi / 2, 0, 0), mat_tire, 16)
    add_cyl("Spare_Rim", (0.0, 1.29, 0.76), 0.11, 0.08, (math.pi / 2, 0, 0), mat_rim, 12)

    # 3 real wheels (separate named nodes matching vehicleModels.ts!)
    make_wheel("wheel_f", 0.0, -1.00, 0.24, mat_tire, mat_rim)
    make_wheel("wheel_rl", -0.58, 0.84, 0.24, mat_tire, mat_rim)
    make_wheel("wheel_rr", 0.58, 0.84, 0.24, mat_tire, mat_rim)

    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=False,
        export_normals=True,
        export_materials="EXPORT",
    )
    print(f"[build_auto_rickshaw] Exported {out_path.name}: {out_path.stat().st_size} bytes")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
