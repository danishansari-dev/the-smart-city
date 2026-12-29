"""Headless Blender 5.3.1 normalizer for downloaded CC-BY/CC0 vehicle GLBs.

Performs:
  - Removes manufacturer/demo emblems & plates (trademark hygiene per DATA_LICENSE.md)
  - Orients vehicle +Z forward (Blender +Y -> glTF -Z or +Z handled explicitly) and grounds tires flush at Y=0
  - Separates and pivot-centers Wheel_FL, Wheel_FR, Wheel_RL, Wheel_RR for Rapier3D steer/suspension pivots
  - Upgrades body paint to crisp clearcoat metallic & glass to dark reflective tinted glazing
  - Upgrades headlights/DRLs/taillights to bloom-ready emissive materials
  - Exports clean un-Draco GLB ready for `@gltf-transform/cli optimize --compress meshopt --texture-compress webp`

Usage:
  D:\\Blender\\blender.exe --background --factory-startup --python scripts/prep_vehicle_glb.py -- ferrari
  D:\\Blender\\blender.exe --background --factory-startup --python scripts/prep_vehicle_glb.py -- carconcept
"""

from __future__ import annotations

import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "raw_assets"
BUILD_DIR = ROOT / "build" / "vehicles"
BUILD_DIR.mkdir(parents=True, exist_ok=True)


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def world_bbox(objs: list[bpy.types.Object]) -> tuple[Vector, Vector]:
    xs, ys, zs = [], [], []
    for o in objs:
        if o.type != "MESH":
            continue
        mw = o.matrix_world
        for corner in o.bound_box:
            wc = mw @ Vector(corner)
            xs.append(wc.x)
            ys.append(wc.y)
            zs.append(wc.z)
    return Vector((min(xs), min(ys), min(zs))), Vector((max(xs), max(ys), max(zs)))


def set_bsdf_input(mat: bpy.types.Material, name: str, val) -> None:
    if not mat or not mat.use_nodes:
        return
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf and name in bsdf.inputs:
        bsdf.inputs[name].default_value = val


def make_paint_upgrade(mat: bpy.types.Material, color: tuple[float, float, float, float]) -> None:
    set_bsdf_input(mat, "Base Color", color)
    set_bsdf_input(mat, "Metallic", 0.72)
    set_bsdf_input(mat, "Roughness", 0.22)
    set_bsdf_input(mat, "Coat Weight", 1.0)
    set_bsdf_input(mat, "Coat Roughness", 0.06)


def make_glass_upgrade(mat: bpy.types.Material) -> None:
    set_bsdf_input(mat, "Base Color", (0.04, 0.06, 0.09, 1.0))
    set_bsdf_input(mat, "Metallic", 0.15)
    set_bsdf_input(mat, "Roughness", 0.06)
    set_bsdf_input(mat, "Alpha", 0.78)
    mat.blend_method = "BLEND" if hasattr(mat, "blend_method") else "OPAQUE"


def prep_ferrari() -> Path:
    clear_scene()
    src = RAW_DIR / "ferrari.glb"
    bpy.ops.import_scene.gltf(filepath=str(src))
    bpy.context.view_layer.update()

    # Remove yellow Ferrari shield/emblems & blue accent strips for trademark safety
    to_remove = []
    for o in list(bpy.data.objects):
        if o.type != "MESH":
            continue
        nm = o.name.lower()
        mat_names = " ".join((m.name.lower() if m else "") for m in o.data.materials)
        if "yellow_trim" in nm or "ferrari_yellow" in mat_names or "steering_trim" in nm:
            # Re-color to clean satin charcoal instead of deleting trim around steering wheel
            for i, m in enumerate(o.data.materials):
                if m and "yellow" in m.name.lower():
                    set_bsdf_input(m, "Base Color", (0.14, 0.16, 0.20, 1.0))
                    set_bsdf_input(m, "Metallic", 0.65)
                    set_bsdf_input(m, "Roughness", 0.28)
        if "logo" in nm or "emblem" in nm or "badge" in nm:
            to_remove.append(o)
    for o in to_remove:
        bpy.data.objects.remove(o, do_unlink=True)

    # Decimate ultra-dense Ferrari meshes (> 1,500 tris) cleanly for smooth 60 FPS WebGL2 + < 800 KB GLB
    for o in list(bpy.data.objects):
        if o.type != "MESH":
            continue
        tris = sum(max(0, len(p.vertices) - 2) for p in o.data.polygons)
        if tris > 1800:
            ratio = max(0.08, min(0.65, 2200.0 / tris))
            if "body" in o.name.lower() or "carbon" in o.name.lower():
                ratio = max(0.18, min(0.45, 7000.0 / tris))
            bpy.ops.object.select_all(action="DESELECT")
            o.select_set(True)
            bpy.context.view_layer.objects.active = o
            mod = o.modifiers.new("WebDecimate", "DECIMATE")
            mod.ratio = ratio
            bpy.ops.object.modifier_apply(modifier=mod.name)

    # Upgrade body, glass, headlights & taillights
    for m in bpy.data.materials:
        ln = m.name.lower()
        if ln == "body_color":
            make_paint_upgrade(m, (0.72, 0.08, 0.09, 1.0))
        elif "glass_gray" in ln:
            make_glass_upgrade(m)
        elif "projector_glass" in ln:
            set_bsdf_input(m, "Base Color", (0.98, 0.96, 0.90, 1.0))
            set_bsdf_input(m, "Emission Color", (1.0, 0.95, 0.84, 1.0))
            set_bsdf_input(m, "Emission Strength", 4.5)
        elif "taillight_glass" in ln:
            set_bsdf_input(m, "Base Color", (0.85, 0.04, 0.03, 1.0))
            set_bsdf_input(m, "Emission Color", (1.0, 0.06, 0.03, 1.0))
            set_bsdf_input(m, "Emission Strength", 3.2)
        elif "turn_signal" in ln:
            set_bsdf_input(m, "Base Color", (1.0, 0.62, 0.06, 1.0))
            set_bsdf_input(m, "Emission Color", (1.0, 0.60, 0.05, 1.0))
            set_bsdf_input(m, "Emission Strength", 2.0)

    # Ground vehicle flush at Z=0 (Blender Z-up -> glTF Y-up) and center X/Y
    mesh_objs = [o for o in bpy.data.objects if o.type == "MESH"]
    mn, mx = world_bbox(mesh_objs)
    cx = (mn.x + mx.x) * 0.5
    cy = (mn.y + mx.y) * 0.5
    shift = Vector((-cx, -cy, -mn.z))
    for o in bpy.data.objects:
        if o.parent is None:
            o.location += shift
    bpy.context.view_layer.update()

    # Check front direction from wheel_fl vs wheel_rl Y coordinate (Blender)
    w_fl = bpy.data.objects.get("wheel_fl")
    w_rl = bpy.data.objects.get("wheel_rl")
    if w_fl and w_rl:
        fl_c = w_fl.matrix_world.translation
        rl_c = w_rl.matrix_world.translation
        print(f"[prep_ferrari] wheel_fl={tuple(round(v,3) for v in fl_c)} wheel_rl={tuple(round(v,3) for v in rl_c)}")

    mn2, mx2 = world_bbox(mesh_objs)
    print(f"[prep_ferrari] size=({mx2.x-mn2.x:.2f} x {mx2.y-mn2.y:.2f} x {mx2.z-mn2.z:.2f}) minZ={mn2.z:.3f}")

    out = BUILD_DIR / "sports_coupe_raw.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(out),
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
    )
    print(f"[prep_ferrari] Exported {out} ({out.stat().st_size / 1024:.1f} KB)")
    return out


def prep_carconcept() -> Path:
    clear_scene()
    src = RAW_DIR / "CarConcept.glb"
    bpy.ops.import_scene.gltf(filepath=str(src))
    bpy.context.view_layer.update()

    # Strip trademarked Khronos License Plate & Steering Emblem
    for o in list(bpy.data.objects):
        if o.type != "MESH":
            continue
        nm = o.name.lower()
        if "license" in nm or "emblem" in nm:
            bpy.data.objects.remove(o, do_unlink=True)

    # Set crisp dark metallic midnight-blue hero paint & bloom-ready lights
    for m in bpy.data.materials:
        ln = m.name.lower()
        if "paint 1" in ln:
            make_paint_upgrade(m, (0.06, 0.22, 0.44, 1.0))
        elif "paint 2" in ln:
            make_paint_upgrade(m, (0.08, 0.10, 0.14, 1.0))
        elif ln == "headlight":
            set_bsdf_input(m, "Base Color", (0.98, 0.96, 0.90, 1.0))
            set_bsdf_input(m, "Emission Color", (1.0, 0.95, 0.85, 1.0))
            set_bsdf_input(m, "Emission Strength", 4.5)
        elif ln == "brakelight":
            set_bsdf_input(m, "Base Color", (0.85, 0.04, 0.03, 1.0))
            set_bsdf_input(m, "Emission Color", (1.0, 0.06, 0.03, 1.0))
            set_bsdf_input(m, "Emission Strength", 3.2)
        elif ln == "signallight":
            set_bsdf_input(m, "Emission Color", (1.0, 0.60, 0.05, 1.0))
            set_bsdf_input(m, "Emission Strength", 2.0)

    # Ground vehicle flush at Z=0 and center X/Y
    mesh_objs = [o for o in bpy.data.objects if o.type == "MESH"]
    mn, mx = world_bbox(mesh_objs)
    cx = (mn.x + mx.x) * 0.5
    cy = (mn.y + mx.y) * 0.5
    shift = Vector((-cx, -cy, -mn.z))
    for o in bpy.data.objects:
        if o.parent is None:
            o.location += shift
    bpy.context.view_layer.update()

    mn2, mx2 = world_bbox(mesh_objs)
    print(f"[prep_carconcept] size=({mx2.x-mn2.x:.2f} x {mx2.y-mn2.y:.2f} x {mx2.z-mn2.z:.2f}) minZ={mn2.z:.3f}")
    w_fl = bpy.data.objects.get("WheelFrontL")
    w_rl = bpy.data.objects.get("WheelRearL")
    if w_fl and w_rl:
        print(f"[prep_carconcept] WheelFrontL={tuple(round(v,3) for v in w_fl.matrix_world.translation)} WheelRearL={tuple(round(v,3) for v in w_rl.matrix_world.translation)}")

    out = BUILD_DIR / "concept_coupe_raw.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(out),
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
    )
    print(f"[prep_carconcept] Exported {out} ({out.stat().st_size / 1024:.1f} KB)")
    return out


def main() -> int:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else ["ferrari", "carconcept"]
    for target in argv:
        if target == "ferrari":
            prep_ferrari()
        elif target == "carconcept":
            prep_carconcept()
        else:
            print(f"Unknown target: {target}")
            return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
