"""Headless Blender 5.3.1 procedural builder for an original sculpted Sport Motorcycle.

100% original MIT-licensed geometry (no third-party models, no brand logos).
Exports `build/sport_bike_raw.glb` normalized to:
  - Nose pointing along glTF +Z (Blender -Y before export_yup=True)
  - Ground flush at glTF Y = 0
  - 2 separate wheel nodes: `wheel_f`, `wheel_r` (matches vehicleModels.ts spin/steer hooks!)
  - Distinct named PBR materials including `Body_Color` (clearcoat-recolorable for Vice City skins!),
    `Frame_Dark`, `Engine_Metal`, `Chrome_Exhaust`, `Fork_Gold`, `Tire_Rubber`, `Rim_Alloy`,
    `Brake_Steel`, `Glass_Tint`, `Seat_Leather`, `Headlight_Lens`, `Taillight_Red`, `Blinker_Amber`,
    `Dash_Glow`, `Rider_Jacket`, `Rider_Jeans`, `Rider_Helmet`.

Usage:
  D:\\Blender\\blender.exe --background --factory-startup --python scripts/build_sport_bike.py -- ^
    --out build/sport_bike_raw.glb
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
    p.add_argument("--out", default="build/sport_bike_raw.glb")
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


def smooth(obj: bpy.types.Object) -> None:
    for p in obj.data.polygons:
        p.use_smooth = True


def join_objects(name: str, objs: list, origin: tuple = (0.0, 0.0, 0.0)) -> bpy.types.Object:
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    joined = objs[0]
    joined.name = name
    if origin != (0.0, 0.0, 0.0):
        bpy.context.scene.cursor.location = origin
        bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
    return joined


def add_box(name: str, loc: tuple, scale: tuple, rot: tuple, mat, bevel_w: float = 0.01) -> bpy.types.Object:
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
    smooth(o)
    o.data.materials.append(mat)
    return o


def add_cyl(name: str, loc: tuple, radius: float, depth: float, rot: tuple, mat, verts: int = 16) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    smooth(o)
    o.data.materials.append(mat)
    return o


def add_tube_between(name: str, p0: tuple, p1: tuple, radius: float, mat, verts: int = 12) -> bpy.types.Object:
    """Places a cylinder spanning cleanly from p0 to p1 so frame struts & forks meet exactly."""
    dx, dy, dz = p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]
    length = math.sqrt(dx * dx + dy * dy + dz * dz)
    mid = ((p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5, (p0[2] + p1[2]) * 0.5)
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=max(0.01, length), location=mid)
    o = bpy.context.active_object
    o.name = name
    from mathutils import Vector
    direction = Vector((dx, dy, dz)).normalized()
    o.rotation_mode = "QUATERNION"
    o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(direction)
    o.rotation_mode = "XYZ"
    smooth(o)
    o.data.materials.append(mat)
    return o


def loft_profile(name: str, stations: list, mat, cap: bool = True, smooth_shade: bool = True) -> bpy.types.Object:
    """Builds a smooth sculpted body shell by lofting superellipse cross-sections along Blender Y."""
    bm = bmesh.new()
    segs = 14
    rings = []
    for y, z_center, half_w, half_h, power in stations:
        ring = []
        for i in range(segs):
            ang = (i / segs) * math.tau
            ca = math.cos(ang)
            sa = math.sin(ang)
            sx = math.copysign(abs(ca) ** power, ca) * half_w
            sz = z_center + math.copysign(abs(sa) ** power, sa) * half_h
            ring.append(bm.verts.new((sx, y, sz)))
        rings.append(ring)

    for r0, r1 in zip(rings[:-1], rings[1:]):
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
    if cap:
        bm.faces.new(rings[0][::-1])
        bm.faces.new(rings[-1])

    mesh = bpy.data.meshes.new(f"{name}_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if smooth_shade:
        smooth(obj)
    obj.data.materials.append(mat)
    return obj


def build_wheel(name: str, y_pos: float, radius: float, width: float, mats: dict) -> bpy.types.Object:
    """Creates a detailed sportbike wheel centered at its axle (X=0, Y=y_pos, Z=radius)."""
    parts = []
    minor = width * 0.48
    major = radius - minor * 0.88
    bpy.ops.mesh.primitive_torus_add(
        major_radius=major,
        minor_radius=minor,
        major_segments=26,
        minor_segments=12,
        location=(0, 0, 0),
        rotation=(0, math.pi / 2, 0),
    )
    tire = bpy.context.active_object
    tire.data.materials.append(mats["tire"])
    smooth(tire)
    parts.append(tire)

    # Outer rim barrel + central hub
    rim_r = major - minor * 0.72
    parts.append(add_cyl(f"{name}_hub", (0, 0, 0), 0.068, width * 0.88, (0, math.pi / 2, 0), mats["rim"], 14))
    bpy.ops.mesh.primitive_torus_add(
        major_radius=rim_r,
        minor_radius=0.020,
        major_segments=22,
        minor_segments=8,
        location=(0, 0, 0),
        rotation=(0, math.pi / 2, 0),
    )
    rim_lip = bpy.context.active_object
    rim_lip.data.materials.append(mats["rim"])
    smooth(rim_lip)
    parts.append(rim_lip)

    # 5 dynamic Y-style alloy spokes
    for si in range(5):
        ang = (si / 5) * math.tau
        for split in (-0.11, 0.11):
            a2 = ang + split
            sy = math.cos(a2) * rim_r
            sz = math.sin(a2) * rim_r
            parts.append(add_tube_between(f"{name}_sp_{si}_{split}", (0, 0, 0), (0, sy, sz), 0.011, mats["rim"], 8))

    # Brushed steel brake rotor disc(s) + gold caliper
    disc_sides = (-1, 1) if name == "wheel_f" else (1,)
    for ds in disc_sides:
        dx = ds * (width * 0.44 + 0.018)
        parts.append(add_cyl(f"{name}_disc_{ds}", (dx, 0, 0), rim_r * 0.76, 0.012, (0, math.pi / 2, 0), mats["brake"], 20))
        parts.append(add_cyl(f"{name}_disc_in_{ds}", (dx, 0, 0), rim_r * 0.44, 0.016, (0, math.pi / 2, 0), mats["frame"], 14))

    w = join_objects(name, parts, origin=(0, 0, 0))
    # Bake child torus/cylinder rotations so wheel_f/wheel_r have identity rotation and axle = local X!
    bpy.ops.object.select_all(action="DESELECT")
    w.select_set(True)
    bpy.context.view_layer.objects.active = w
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    w.location = (0.0, y_pos, radius)
    return w


def build_sport_fender(name: str, y_pos: float, radius: float, width: float, start_deg: float, end_deg: float, mat) -> bpy.types.Object:
    bm = bmesh.new()
    segs = 10
    r_arc = radius + 0.032
    rings = []
    for i in range(segs + 1):
        t = i / segs
        ang = math.radians(start_deg + (end_deg - start_deg) * t)
        cy = y_pos - math.cos(ang) * r_arc
        cz = radius + math.sin(ang) * r_arc
        hw = width * (0.58 - 0.10 * abs(t - 0.5))
        ring = [
            bm.verts.new((-hw, cy, cz - 0.018)),
            bm.verts.new((-hw * 0.65, cy, cz + 0.016)),
            bm.verts.new((hw * 0.65, cy, cz + 0.016)),
            bm.verts.new((hw, cy, cz - 0.018)),
        ]
        rings.append(ring)
    for r0, r1 in zip(rings[:-1], rings[1:]):
        for j in range(3):
            bm.faces.new((r0[j], r0[j + 1], r1[j + 1], r1[j]))
    mesh = bpy.data.meshes.new(f"{name}_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    sol = obj.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.016
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier="Solidify")
    smooth(obj)
    obj.data.materials.append(mat)
    return obj


def build_rider(mats: dict) -> bpy.types.Object:
    """Adds a realistic leaning sport-bike rider (smooth capsule limbs, glossy full-face helmet, visor)."""
    parts = []
    # Leaning torso over the sculpted fuel tank
    torso = loft_profile(
        "Rider_Torso",
        [
            (0.28, 0.90, 0.13, 0.11, 0.72),
            (0.14, 1.06, 0.16, 0.12, 0.70),
            (-0.08, 1.24, 0.21, 0.14, 0.68),
            (-0.20, 1.32, 0.15, 0.11, 0.75),
        ],
        mats["jacket"],
    )
    parts.append(torso)
    # Full-face aero helmet + dark tinted visor
    bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=12, radius=0.145, location=(0, -0.26, 1.48))
    helmet = bpy.context.active_object
    helmet.scale = (0.94, 1.15, 0.96)
    bpy.ops.object.transform_apply(scale=True)
    smooth(helmet)
    helmet.data.materials.append(mats["helmet"])
    parts.append(helmet)

    bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=8, radius=0.148, location=(0, -0.32, 1.47))
    visor = bpy.context.active_object
    visor.scale = (0.86, 0.72, 0.42)
    bpy.ops.object.transform_apply(scale=True)
    smooth(visor)
    visor.data.materials.append(mats["glass"])
    parts.append(visor)

    # Neck
    parts.append(add_tube_between("Rider_Neck", (0, -0.18, 1.31), (0, -0.23, 1.40), 0.055, mats["jacket"], 10))

    # Left & Right Arms reaching forward to clip-on grips (-0.31, -0.45, 0.95)
    for sx in (-1, 1):
        shoulder = (sx * 0.21, -0.10, 1.26)
        elbow = (sx * 0.30, -0.26, 1.08)
        hand = (sx * 0.32, -0.46, 0.94)
        parts.append(add_tube_between(f"Arm_U_{sx}", shoulder, elbow, 0.052, mats["jacket"], 10))
        parts.append(add_tube_between(f"Arm_L_{sx}", elbow, hand, 0.044, mats["jacket"], 10))
        parts.append(add_box(f"Glove_{sx}", hand, (0.07, 0.09, 0.06), (0.2, 0, 0), mats["seat"], 0.02))

        # Bent legs hugging the tank, boots resting squarely on rearset pegs
        hip = (sx * 0.12, 0.28, 0.85)
        knee = (sx * 0.23, -0.02, 0.68)
        foot = (sx * 0.21, 0.26, 0.36)
        parts.append(add_tube_between(f"Thigh_{sx}", hip, knee, 0.074, mats["jeans"], 10))
        parts.append(add_tube_between(f"Shin_{sx}", knee, foot, 0.056, mats["jeans"], 10))
        parts.append(add_box(f"Boot_{sx}", (sx * 0.21, 0.20, 0.33), (0.09, 0.22, 0.085), (0.12, 0, 0), mats["seat"], 0.02))

    return join_objects("Rider_Group", parts)


def main() -> int:
    args = parse_args()
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    clear_scene()

    # In Blender Z-up: -Y is FORWARD (maps cleanly to +Z in glTF Y-up!)
    mats = {
        "body": make_mat("Body_Color", (0.86, 0.12, 0.22, 1.0), metallic=0.80, roughness=0.16),
        "frame": make_mat("Frame_Dark", (0.10, 0.11, 0.13, 1.0), metallic=0.65, roughness=0.40),
        "engine": make_mat("Engine_Metal", (0.24, 0.26, 0.30, 1.0), metallic=0.86, roughness=0.32),
        "chrome": make_mat("Chrome_Exhaust", (0.86, 0.88, 0.92, 1.0), metallic=0.96, roughness=0.12),
        "fork": make_mat("Fork_Gold", (0.86, 0.66, 0.18, 1.0), metallic=0.92, roughness=0.18),
        "tire": make_mat("Tire_Rubber", (0.04, 0.04, 0.05, 1.0), metallic=0.0, roughness=0.90),
        "rim": make_mat("Rim_Alloy", (0.18, 0.20, 0.24, 1.0), metallic=0.88, roughness=0.22),
        "brake": make_mat("Brake_Steel", (0.76, 0.78, 0.82, 1.0), metallic=0.94, roughness=0.26),
        "glass": make_mat("Glass_Tint", (0.05, 0.09, 0.16, 0.62), metallic=0.12, roughness=0.05),
        "seat": make_mat("Seat_Leather", (0.08, 0.08, 0.09, 1.0), metallic=0.0, roughness=0.72),
        "head": make_mat("Headlight_Lens", (1.0, 0.96, 0.86, 1.0), metallic=0.1, roughness=0.06, emission=(1.0, 0.96, 0.86, 1.0), emit_strength=4.5),
        "tail": make_mat("Taillight_Red", (0.95, 0.05, 0.04, 1.0), metallic=0.1, roughness=0.12, emission=(1.0, 0.08, 0.04, 1.0), emit_strength=3.6),
        "amber": make_mat("Blinker_Amber", (1.0, 0.56, 0.04, 1.0), metallic=0.05, roughness=0.18, emission=(1.0, 0.55, 0.04, 1.0), emit_strength=1.8),
        "dash": make_mat("Dash_Glow", (0.12, 0.86, 1.0, 1.0), metallic=0.05, roughness=0.18, emission=(0.12, 0.86, 1.0, 1.0), emit_strength=2.4),
        "jacket": make_mat("Rider_Jacket", (0.09, 0.10, 0.14, 1.0), metallic=0.12, roughness=0.52),
        "jeans": make_mat("Rider_Jeans", (0.12, 0.18, 0.28, 1.0), metallic=0.0, roughness=0.80),
        "helmet": make_mat("Rider_Helmet", (0.94, 0.96, 0.99, 1.0), metallic=0.65, roughness=0.14),
    }

    # 1. Exact sportbike wheel geometry (front y=-0.76, rear y=+0.72, radius=0.31m)
    wheel_f_y, wheel_f_r = -0.76, 0.305
    wheel_r_y, wheel_r_r = 0.72, 0.315
    build_wheel("wheel_f", wheel_f_y, wheel_f_r, 0.135, mats)
    build_wheel("wheel_r", wheel_r_y, wheel_r_r, 0.195, mats)

    # 2. Inverted gold USD front forks + triple clamps + front mudguard fender
    for sx in (-0.115, 0.115):
        add_tube_between(f"Fork_Lo_{sx}", (sx, wheel_f_y, wheel_f_r), (sx, -0.58, 0.68), 0.024, mats["chrome"], 10)
        add_tube_between(f"Fork_Hi_{sx}", (sx, -0.60, 0.62), (sx, -0.49, 0.94), 0.030, mats["fork"], 12)
        add_box(f"Caliper_F_{sx}", (sx * 0.96, wheel_f_y + 0.10, wheel_f_r + 0.06), (0.036, 0.075, 0.085), (-0.4, 0, 0), mats["fork"], 0.008)
    add_box("Triple_Clamp", (0, -0.50, 0.91), (0.28, 0.10, 0.045), (0.35, 0, 0), mats["frame"], 0.008)
    build_sport_fender("Front_Fender", wheel_f_y, wheel_f_r, 0.155, 25, 130, mats["body"])

    # 3. Sculpted aerodynamic sportbike fairing, nose cone, side gills & belly pan
    loft_profile(
        "Front_Fairing",
        [
            (-0.84, 0.74, 0.05, 0.05, 0.65),
            (-0.74, 0.79, 0.16, 0.10, 0.62),
            (-0.56, 0.80, 0.24, 0.17, 0.60),
            (-0.32, 0.71, 0.26, 0.22, 0.62),
            (-0.08, 0.63, 0.22, 0.18, 0.66),
        ],
        mats["body"],
    )
    # Tinted double-bubble racing windscreen
    loft_profile(
        "Windscreen",
        [
            (-0.70, 0.89, 0.10, 0.025, 0.75),
            (-0.56, 1.00, 0.16, 0.032, 0.72),
            (-0.42, 1.06, 0.17, 0.024, 0.72),
        ],
        mats["glass"],
    )
    # Muscular sculpted fuel tank (recolorable via Body_Color!)
    loft_profile(
        "Fuel_Tank",
        [
            (-0.34, 0.86, 0.16, 0.11, 0.72),
            (-0.18, 0.95, 0.24, 0.15, 0.66),
            (0.02, 0.92, 0.22, 0.14, 0.68),
            (0.18, 0.82, 0.14, 0.09, 0.75),
        ],
        mats["body"],
    )
    # Lower aerodynamic belly pan cowl
    loft_profile(
        "Belly_Pan",
        [
            (-0.48, 0.34, 0.14, 0.09, 0.68),
            (-0.16, 0.28, 0.19, 0.11, 0.68),
            (0.24, 0.30, 0.15, 0.09, 0.68),
        ],
        mats["frame"],
    )
    # Sharp upswept superbike tail cowl & rear hugger
    loft_profile(
        "Tail_Cowl",
        [
            (0.36, 0.80, 0.16, 0.08, 0.72),
            (0.58, 0.90, 0.15, 0.075, 0.66),
            (0.84, 0.98, 0.10, 0.055, 0.60),
            (0.98, 1.01, 0.04, 0.030, 0.60),
        ],
        mats["body"],
    )
    # Two-tier black leather saddle
    add_box("Rider_Seat", (0, 0.28, 0.78), (0.28, 0.38, 0.085), (0.08, 0, 0), mats["seat"], 0.03)
    add_box("Pillion_Seat", (0, 0.64, 0.93), (0.22, 0.26, 0.065), (0.26, 0, 0), mats["seat"], 0.025)

    # 4. Exposed trellis frame, dark engine block, swingarm & rear monoshock
    add_box("Engine_Block", (0, -0.02, 0.48), (0.34, 0.46, 0.34), (0, 0, 0), mats["engine"], 0.03)
    add_box("Radiator", (0, -0.34, 0.46), (0.32, 0.05, 0.26), (0.22, 0, 0), mats["frame"], 0.01)
    for sx in (-0.165, 0.165):
        # Trellis beams
        add_tube_between(f"Trellis_Hi_{sx}", (sx * 0.7, -0.44, 0.85), (sx, 0.16, 0.62), 0.020, mats["frame"], 8)
        add_tube_between(f"Trellis_Lo_{sx}", (sx * 0.7, -0.40, 0.68), (sx, 0.16, 0.48), 0.018, mats["frame"], 8)
        # Rear aluminum swingarm spanning axle
        add_box(f"Swingarm_{sx}", (sx * 0.86, 0.44, 0.34), (0.045, 0.62, 0.085), (-0.08, 0, 0), mats["engine"], 0.01)
        # Side frame slider / intake vent accent
        add_box(f"Side_Vent_{sx}", (sx * 1.44, -0.26, 0.67), (0.04, 0.28, 0.12), (-0.18, 0, 0), mats["frame"], 0.01)
        # Rearset footpeg
        add_cyl(f"Peg_{sx}", (sx * 1.35, 0.26, 0.34), 0.014, 0.10, (0, math.pi / 2, 0), mats["chrome"], 8)
    # Central rear shock coil
    add_tube_between("Rear_Shock", (0, 0.22, 0.56), (0, 0.38, 0.42), 0.036, mats["fork"], 10)

    # 5. Swept chrome exhaust header + angled titanium sport muffler
    add_tube_between("Exhaust_Hdr", (0.14, -0.18, 0.31), (0.20, 0.30, 0.28), 0.028, mats["chrome"], 10)
    add_tube_between("Exhaust_Mid", (0.20, 0.30, 0.28), (0.23, 0.58, 0.44), 0.030, mats["chrome"], 10)
    add_tube_between("Exhaust_Can", (0.23, 0.56, 0.44), (0.24, 0.96, 0.62), 0.056, mats["frame"], 14)
    add_cyl("Exhaust_Tip", (0.24, 0.97, 0.625), 0.046, 0.04, (1.16, 0, 0), mats["chrome"], 14)

    # 6. Clip-on handlebars, grips, side mirrors, digital TFT dash
    for sx in (-1, 1):
        add_tube_between(f"ClipOn_{sx}", (sx * 0.13, -0.49, 0.93), (sx * 0.34, -0.44, 0.92), 0.018, mats["frame"], 8)
        add_tube_between(f"Grip_{sx}", (sx * 0.26, -0.46, 0.925), (sx * 0.36, -0.43, 0.918), 0.022, mats["seat"], 8)
        add_tube_between(f"Mirror_Stalk_{sx}", (sx * 0.18, -0.58, 0.92), (sx * 0.31, -0.55, 1.07), 0.011, mats["frame"], 8)
        add_box(f"Mirror_{sx}", (sx * 0.33, -0.54, 1.08), (0.11, 0.032, 0.065), (0.05, 0, sx * -0.22), mats["frame"], 0.012)
        # Blinker pods
        add_box(f"Blinker_F_{sx}", (sx * 0.24, -0.60, 0.78), (0.055, 0.035, 0.025), (0, 0, 0), mats["amber"], 0.006)
    add_box("Dash_TFT", (0, -0.56, 0.96), (0.15, 0.025, 0.08), (-0.75, 0, 0), mats["dash"], 0.005)

    # 7. Signature twin angled LED projector headlights + slim rear LED tail bar + tail tidy
    for sx in (-0.09, 0.09):
        add_box(f"Headlight_{sx}", (sx, -0.80, 0.78), (0.11, 0.06, 0.055), (0.28, 0, sx * 0.32), mats["head"], 0.012)
    add_box("Taillight_Bar", (0, 0.96, 0.97), (0.18, 0.05, 0.045), (-0.28, 0, 0), mats["tail"], 0.008)
    add_box("Rear_Fender", (0, 0.96, 0.80), (0.08, 0.06, 0.26), (0.58, 0, 0), mats["frame"], 0.008)
    add_box("Rear_Plate", (0, 1.05, 0.72), (0.17, 0.02, 0.11), (0.48, 0, 0), mats["helmet"], 0.004)

    # 8. Sculpted sporty rider (helmet, visor, leaning torso, bent limbs on bars & pegs)
    build_rider(mats)

    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    print(f"[build_sport_bike] Exported {out_path} ({out_path.stat().st_size:,} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
