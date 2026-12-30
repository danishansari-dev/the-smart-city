"""Headless Blender 5.3.1 procedural builder for Delhi–Gurugram Metro rolling stock.

100% original MIT-licensed geometry inspired by real DMRC Yellow Line & Rapid Metro
stainless-steel trains (no copyrighted branding or third-party meshes).

Exports:
  - `build/metro_cab_raw.glb`: Aerodynamic end cab coach (nose along glTF +Z)
  - `build/metro_mid_raw.glb`: Intermediate coach with roof pantograph & twin gangways

Both coaches share exact named PBR materials so Three.js swaps `Line_Accent`
between **Rapid Metro Blue (#0284c7)** and **DMRC Yellow Line (#facc15)** cleanly:
  - `Body_Steel` (brushed stainless silver)
  - `Line_Accent` (color-coded stripe band along doors, nose chevron & side skirt)
  - `Window_Glass` (dark reflective panoramic tinted glass)
  - `Interior_Glow` (warm LED cabin glow visible through recessed windows at dusk/night)
  - `Door_Frame` (darker brushed aluminum sliding door seams)
  - `Roof_AC` (matte light-grey HVAC roof pods)
  - `Headlight_LED` / `Taillight_LED` / `Dest_LED`
  - `Bogie_Dark` / `Coupler_Rubber` / `Pantograph_Metal`

Usage:
  D:\\Blender\\blender.exe --background --factory-startup --python scripts/build_metro_train.py -- ^
    --out-dir build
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
    p.add_argument("--out-dir", default="build")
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
    smooth(o)
    o.data.materials.append(mat)
    return o


def add_cyl(name: str, loc: tuple, radius: float, depth: float, rot: tuple, mat, verts: int = 14) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    smooth(o)
    o.data.materials.append(mat)
    return o


def build_materials() -> dict:
    return {
        "steel": make_mat("Body_Steel", (0.78, 0.81, 0.85, 1.0), metallic=0.82, roughness=0.22),
        "accent": make_mat("Line_Accent", (0.98, 0.78, 0.08, 1.0), metallic=0.35, roughness=0.22),
        "glass": make_mat("Window_Glass", (0.04, 0.08, 0.14, 1.0), metallic=0.18, roughness=0.06),
        "interior": make_mat("Interior_Glow", (1.0, 0.94, 0.80, 1.0), metallic=0.0, roughness=0.5, emission=(1.0, 0.90, 0.68, 1.0), emit_strength=1.8),
        "door": make_mat("Door_Frame", (0.44, 0.48, 0.54, 1.0), metallic=0.72, roughness=0.30),
        "roof_ac": make_mat("Roof_AC", (0.58, 0.62, 0.66, 1.0), metallic=0.30, roughness=0.52),
        "head": make_mat("Headlight_LED", (1.0, 0.97, 0.88, 1.0), metallic=0.05, roughness=0.08, emission=(1.0, 0.96, 0.84, 1.0), emit_strength=4.5),
        "tail": make_mat("Taillight_LED", (0.95, 0.06, 0.04, 1.0), metallic=0.05, roughness=0.12, emission=(1.0, 0.08, 0.04, 1.0), emit_strength=3.2),
        "dest": make_mat("Dest_LED", (1.0, 0.66, 0.06, 1.0), metallic=0.0, roughness=0.25, emission=(1.0, 0.66, 0.06, 1.0), emit_strength=2.6),
        "bogie": make_mat("Bogie_Dark", (0.09, 0.10, 0.12, 1.0), metallic=0.65, roughness=0.55),
        "rubber": make_mat("Coupler_Rubber", (0.05, 0.05, 0.06, 1.0), metallic=0.0, roughness=0.88),
        "panto": make_mat("Pantograph_Metal", (0.30, 0.34, 0.40, 1.0), metallic=0.90, roughness=0.24),
    }


def loft_body(name: str, y_stations: list, mat) -> bpy.types.Object:
    """Lofts a rounded stainless-steel metro carbody shell (Blender -Y = forward glTF +Z)."""
    bm = bmesh.new()
    # Cross-section rounded rectangle (half_w, z_bot, z_top, bulge)
    segs = 16
    rings = []
    for y, hw, zb, zt, crown in y_stations:
        ring = []
        zc = (zb + zt) * 0.5
        hh = (zt - zb) * 0.5
        for i in range(segs):
            ang = (i / segs) * math.tau
            ca = math.cos(ang)
            sa = math.sin(ang)
            # Superellipse exponent gives crisp metro walls with gently arched roof
            px = math.copysign(abs(ca) ** 0.34, ca) * hw
            pz = zc + math.copysign(abs(sa) ** (0.48 if sa > 0 else 0.28), sa) * (hh + (crown if sa > 0.3 else 0.0))
            ring.append(bm.verts.new((px, y, pz)))
        rings.append(ring)

    for r0, r1 in zip(rings[:-1], rings[1:]):
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])

    mesh = bpy.data.meshes.new(f"{name}_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    smooth(obj)
    obj.data.materials.append(mat)
    return obj


def add_bogie(name: str, y_pos: float, mats: dict) -> None:
    """Adds twin-axle steel undercarriage bogie sitting flush at rail top Z = 0."""
    add_box(f"{name}_Frame", (0, y_pos, 0.44), (2.06, 2.35, 0.28), (0, 0, 0), mats["bogie"], 0.03)
    for dy in (-0.82, 0.82):
        add_cyl(f"{name}_Axle_{dy}", (0, y_pos + dy, 0.38), 0.09, 2.0, (0, math.pi / 2, 0), mats["bogie"], 10)
        for sx in (-0.78, 0.78):
            add_cyl(f"{name}_Wheel_{dy}_{sx}", (sx, y_pos + dy, 0.38), 0.38, 0.14, (0, math.pi / 2, 0), mats["panto"], 14)


def add_side_details(y_min: float, y_max: float, mats: dict, is_cab: bool) -> None:
    """Adds iconic DMRC / Rapid Metro color stripe, sliding pocket doors, tinted windows & interior glow."""
    length = y_max - y_min
    ym = (y_min + y_max) * 0.5
    # Bold color-coded horizontal line stripe along both lower & upper window bands
    for sx in (-1, 1):
        x_surf = sx * 1.445
        add_box(f"Stripe_Mid_{sx}", (x_surf, ym, 1.56), (0.04, length - 0.1, 0.34), (0, 0, 0), mats["accent"], 0.008)
        add_box(f"Stripe_Top_{sx}", (x_surf * 0.99, ym, 3.30), (0.04, length - 0.2, 0.16), (0, 0, 0), mats["accent"], 0.005)
        add_box(f"Skirt_{sx}", (sx * 1.38, ym, 0.72), (0.12, length - 0.3, 0.34), (0, 0, 0), mats["door"], 0.02)

        # 3 pairs of wide metro sliding pocket doors per side
        door_ys = (-3.6, 0.4, 4.4) if is_cab else (-4.2, 0.0, 4.2)
        for di, dy in enumerate(door_ys):
            add_box(f"Door_{sx}_{di}", (sx * 1.438, dy, 1.88), (0.05, 1.36, 2.08), (0, 0, 0), mats["door"], 0.01)
            add_box(f"Door_Seam_{sx}_{di}", (sx * 1.468, dy, 1.88), (0.015, 0.05, 2.04), (0, 0, 0), mats["bogie"], 0.0)
            for ws in (-0.33, 0.33):
                add_box(f"Door_Win_{sx}_{di}_{ws}", (sx * 1.462, dy + ws, 2.30), (0.03, 0.44, 0.92), (0, 0, 0), mats["glass"], 0.005)

        # Wide panoramic passenger windows with subtle warm LED interior backing strip
        win_ys = (-1.6, 2.4, 5.85) if is_cab else (-6.15, -2.1, 2.1, 6.15)
        for wi, wy in enumerate(win_ys):
            w_len = 1.65 if (is_cab and wy == 5.85) or (not is_cab and abs(wy) > 5) else 2.25
            add_box(f"Win_Glow_{sx}_{wi}", (sx * 1.425, wy, 2.32), (0.03, w_len, 0.98), (0, 0, 0), mats["interior"], 0.0)
            add_box(f"Win_Glass_{sx}_{wi}", (sx * 1.455, wy, 2.32), (0.025, w_len + 0.12, 1.04), (0, 0, 0), mats["glass"], 0.01)

    # Rooftop HVAC pods (dual brushed-grey low-profile units)
    for ay in (-3.2, 3.2):
        add_box(f"Roof_AC_{ay}", (0, ay, 3.82), (1.88, 2.85, 0.34), (0, 0, 0), mats["roof_ac"], 0.06)


def add_pantograph(mats: dict) -> None:
    """Builds the iconic single-arm diamond roof pantograph collecting 25 kV OHE power."""
    add_box("Panto_Base", (0, 0.0, 3.80), (1.15, 1.45, 0.12), (0, 0, 0), mats["panto"], 0.02)
    add_box("Panto_Arm_Lo", (0, -0.35, 4.18), (0.09, 1.25, 0.07), (0.58, 0, 0), mats["panto"], 0.01)
    add_box("Panto_Arm_Hi", (0, 0.10, 4.62), (0.09, 1.35, 0.07), (-0.42, 0, 0), mats["panto"], 0.01)
    add_box("Panto_Bow", (0, 0.62, 4.86), (1.68, 0.14, 0.06), (0, 0, 0), mats["bogie"], 0.01)


def build_coach(out_path: Path, is_cab: bool) -> None:
    clear_scene()
    mats = build_materials()

    # Exact 14.0 m coach length (y = -7.0 .. +7.0; cab tapers aerodynamically toward -Y / glTF +Z!)
    if is_cab:
        stations = [
            (-7.35, 0.88, 0.86, 2.25, 0.06),  # Sleek rounded nose bumper
            (-7.05, 1.24, 0.78, 3.12, 0.16),  # Sloped driver cab
            (-6.35, 1.42, 0.72, 3.56, 0.22),  # Cab shoulder
            (6.92, 1.42, 0.72, 3.56, 0.22),   # Rear gangway face
        ]
        loft_body("Cab_Shell", stations, mats["steel"])
        add_side_details(-5.6, 6.85, mats, is_cab=True)

        # Bold aerodynamic cab front mask, sloped windshield, LED route board & twin headlamps
        add_box("Cab_Mask", (0, -7.12, 2.18), (2.36, 0.28, 1.56), (0.34, 0, 0), mats["bogie"], 0.08)
        add_box("Cab_Windshield", (0, -7.05, 2.50), (2.14, 0.14, 1.06), (0.34, 0, 0), mats["glass"], 0.03)
        add_box("Cab_Dest_LED", (0, -6.82, 3.22), (1.58, 0.12, 0.24), (0.28, 0, 0), mats["dest"], 0.01)
        add_box("Cab_Accent_Lip", (0, -7.28, 1.38), (2.46, 0.24, 0.28), (0.14, 0, 0), mats["accent"], 0.04)
        for sx in (-0.86, 0.86):
            add_box(f"Cab_HL_{sx}", (sx, -7.36, 1.24), (0.42, 0.12, 0.20), (0.18, 0, 0), mats["head"], 0.02)
            add_box(f"Cab_TL_{sx}", (sx, -7.37, 1.48), (0.28, 0.10, 0.12), (0.18, 0, 0), mats["tail"], 0.01)
        # Rear rubber accordion gangway bellows
        add_box("Gangway_Rear", (0, 7.05, 2.12), (1.88, 0.36, 2.68), (0, 0, 0), mats["rubber"], 0.06)
        add_bogie("Bogie_F", -4.4, mats)
        add_bogie("Bogie_R", 4.4, mats)
    else:
        stations = [
            (-6.92, 1.42, 0.72, 3.56, 0.22),
            (6.92, 1.42, 0.72, 3.56, 0.22),
        ]
        loft_body("Mid_Shell", stations, mats["steel"])
        add_side_details(-6.85, 6.85, mats, is_cab=False)
        add_pantograph(mats)
        for gy in (-7.05, 7.05):
            add_box(f"Gangway_{gy}", (0, gy, 2.12), (1.88, 0.36, 2.68), (0, 0, 0), mats["rubber"], 0.06)
        add_bogie("Bogie_F", -4.4, mats)
        add_bogie("Bogie_R", 4.4, mats)

    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    print(f"[build_metro_train] Exported {out_path} ({out_path.stat().st_size:,} bytes)")


def main() -> int:
    args = parse_args()
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    build_coach(out_dir / "metro_cab_raw.glb", is_cab=True)
    build_coach(out_dir / "metro_mid_raw.glb", is_cab=False)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
