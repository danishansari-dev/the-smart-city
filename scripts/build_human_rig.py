"""Headless Blender 5.3.1 generator for assets/human_rig.glb (100% MIT, zero external deps).

Produces a single-draw-call clothed low-poly humanoid (~1.72 m tall, feet flush at Z=0,
facing +Y in Blender -> +Z in Three.js) with:
  - 1 single SkinnedMesh using an 8x1 UV palette strip (Skin, Hair, Top, Bottom, Shoes, Accent)
  - 19-bone humanoid armature with deterministic vertex-group weights (no ARMATURE_AUTO)
  - 7 in-place skeletal clips pushed to NLA tracks (30 fps, zero horizontal root drift):
      Idle, Walk, Jog, Sprint, Jump, Wave, Sit

Usage:
  D:\\Blender\\blender.exe --background --factory-startup --python scripts/build_human_rig.py
"""

from __future__ import annotations

import math
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

ROOT = Path(__file__).resolve().parent.parent
OUT_GLB = ROOT / "assets" / "human_rig.glb"

# Exact texel centers on an 8x1 RGBA palette strip (NearestFilter, ClampToEdgeWrapping)
UV_SKIN   = (0.0625, 0.5)
UV_HAIR   = (0.1875, 0.5)
UV_TOP    = (0.3125, 0.5)
UV_BOTTOM = (0.4375, 0.5)
UV_SHOES  = (0.5625, 0.5)
UV_ACCENT = (0.6875, 0.5)


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_palette_material() -> bpy.types.Material:
    """Create a default 8x1 sRGB palette image wired to Principled BSDF (swapped at runtime)."""
    img = bpy.data.images.new("Wardrobe8x1", width=8, height=1, alpha=True)
    # Default smart-casual Gurugram look (overridden per character via Three.js DataTexture)
    pixels = [
        0.78, 0.58, 0.43, 1.0,  # 0: Skin
        0.10, 0.08, 0.07, 1.0,  # 1: Hair
        0.12, 0.45, 0.65, 1.0,  # 2: Top (teal shirt/kurta)
        0.14, 0.17, 0.23, 1.0,  # 3: Bottom (charcoal trousers)
        0.90, 0.91, 0.93, 1.0,  # 4: Shoes (sneakers)
        0.94, 0.72, 0.22, 1.0,  # 5: Accent (collar/belt/watch)
        0.20, 0.22, 0.26, 1.0,  # 6: Reserved
        0.90, 0.90, 0.90, 1.0,  # 7: Reserved
    ]
    img.pixels.foreach_set(pixels)
    img.pack()

    mat = bpy.data.materials.new("HumanWardrobeMat")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = 0.78
    bsdf.inputs["Metallic"].default_value = 0.02

    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.interpolation = "Closest"
    tex.extension = "EXTEND"
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


def add_cylinder_part(
    bm: bmesh.types.BMesh,
    uv_layer,
    deform_layer,
    bone_idx: int,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    r0: float,
    r1: float,
    uv: tuple[float, float],
    segs: int = 10,
    scale_y: float = 1.0,
    cap_ends: bool = True,
    blend_bone_idx: int | None = None,
) -> None:
    """Add a smooth tapered anatomical limb/torso segment with deterministic bone weights."""
    v0 = Vector(p0)
    v1 = Vector(p1)
    axis = v1 - v0
    length = axis.length
    if length < 1e-4:
        return
    z_dir = axis.normalized()
    up = Vector((0.0, 1.0, 0.0)) if abs(z_dir.z) > 0.9 else Vector((0.0, 0.0, 1.0))
    x_dir = z_dir.cross(up).normalized()
    y_dir = z_dir.cross(x_dir).normalized()

    rings = 3
    ring_verts = []
    for ri in range(rings):
        t = ri / (rings - 1)
        c = v0.lerp(v1, t)
        r = r0 + (r1 - r0) * t
        verts = []
        for si in range(segs):
            ang = (si / segs) * math.tau
            px = math.cos(ang) * r
            py = math.sin(ang) * r * scale_y
            co = c + x_dir * px + y_dir * py
            v = bm.verts.new(co)
            if blend_bone_idx is not None and ri == 0:
                v[deform_layer][bone_idx] = 0.55
                v[deform_layer][blend_bone_idx] = 0.45
            else:
                v[deform_layer][bone_idx] = 1.0
            verts.append(v)
        ring_verts.append(verts)

    for ri in range(rings - 1):
        ra = ring_verts[ri]
        rb = ring_verts[ri + 1]
        for si in range(segs):
            sj = (si + 1) % segs
            f = bm.faces.new((ra[si], ra[sj], rb[sj], rb[si]))
            f.smooth = True
            for lp in f.loops:
                lp[uv_layer].uv = uv

    if cap_ends:
        f_bot = bm.faces.new(list(reversed(ring_verts[0])))
        f_bot.smooth = True
        for lp in f_bot.loops:
            lp[uv_layer].uv = uv
        f_top = bm.faces.new(ring_verts[-1])
        f_top.smooth = True
        for lp in f_top.loops:
            lp[uv_layer].uv = uv


def add_sphere_part(
    bm: bmesh.types.BMesh,
    uv_layer,
    deform_layer,
    bone_idx: int,
    center: tuple[float, float, float],
    scale: tuple[float, float, float],
    uv: tuple[float, float],
    u_segs: int = 12,
    v_segs: int = 8,
    min_local_z: float = -2.0,
) -> None:
    """Add a sculpted low-poly ellipsoid (head, hair cap, hands)."""
    tmp = bmesh.new()
    bmesh.ops.create_uvsphere(tmp, u_segments=u_segs, v_segments=v_segs, radius=1.0)
    cx, cy, cz = center
    sx, sy, sz = scale
    vmap = {}
    for v in tmp.verts:
        if v.co.z < min_local_z:
            continue
        nv = bm.verts.new((cx + v.co.x * sx, cy + v.co.y * sy, cz + v.co.z * sz))
        nv[deform_layer][bone_idx] = 1.0
        vmap[v] = nv
    for f in tmp.faces:
        if all(v in vmap for v in f.verts):
            nf = bm.faces.new([vmap[v] for v in f.verts])
            nf.smooth = True
            for lp in nf.loops:
                lp[uv_layer].uv = uv
    tmp.free()


def add_shoe_part(
    bm: bmesh.types.BMesh,
    uv_layer,
    deform_layer,
    bone_idx: int,
    cx: float,
    uv: tuple[float, float],
) -> None:
    """Grounded sneaker resting strictly flush at Z = 0.0, toe pointing forward (+Y)."""
    # Heel-to-toe tapered low-poly shoe box with beveled feel
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    vmap = {}
    for v in tmp.verts:
        x = cx + v.co.x * 0.095
        y = 0.045 + v.co.y * 0.23
        z = max(0.0, (v.co.z + 0.5) * 0.095)
        if v.co.y > 0 and v.co.z > 0:
            z *= 0.72
            x = cx + v.co.x * 0.082
        nv = bm.verts.new((x, y, z))
        nv[deform_layer][bone_idx] = 1.0
        vmap[v] = nv
    for f in tmp.faces:
        nf = bm.faces.new([vmap[v] for v in f.verts])
        nf.smooth = True
        for lp in nf.loops:
            lp[uv_layer].uv = uv
    tmp.free()


def build_armature() -> bpy.types.Object:
    """Create clean 19-bone humanoid armature (facing +Y, Z-up, feet at Z=0)."""
    arm_data = bpy.data.armatures.new("HumanArmatureData")
    arm_obj = bpy.data.objects.new("HumanArmature", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    eb = arm_data.edit_bones

    def add_bone(name: str, head, tail, parent: str | None = None):
        b = eb.new(name)
        b.head = Vector(head)
        b.tail = Vector(tail)
        b.roll = 0.0
        if parent:
            b.parent = eb[parent]
        return b

    # Spine chain (5)
    add_bone("Hips",  (0.0, 0.0, 0.90), (0.0, 0.0, 1.04))
    add_bone("Spine", (0.0, 0.0, 1.04), (0.0, 0.0, 1.24), "Hips")
    add_bone("Chest", (0.0, 0.0, 1.24), (0.0, 0.0, 1.44), "Spine")
    add_bone("Neck",  (0.0, 0.0, 1.44), (0.0, 0.0, 1.52), "Chest")
    add_bone("Head",  (0.0, 0.0, 1.52), (0.0, 0.0, 1.72), "Neck")

    # Left & Right arms (8)
    for side, sgn in (("L", -1.0), ("R", 1.0)):
        add_bone(f"Shoulder_{side}", (sgn * 0.05, 0.0, 1.40), (sgn * 0.19, 0.0, 1.39), "Chest")
        add_bone(f"UpperArm_{side}", (sgn * 0.19, 0.0, 1.39), (sgn * 0.23, 0.0, 1.12), f"Shoulder_{side}")
        add_bone(f"Forearm_{side}",  (sgn * 0.23, 0.0, 1.12), (sgn * 0.25, 0.0, 0.88), f"UpperArm_{side}")
        add_bone(f"Hand_{side}",     (sgn * 0.25, 0.0, 0.88), (sgn * 0.26, 0.0, 0.78), f"Forearm_{side}")

    # Left & Right legs (6)
    for side, sgn in (("L", -1.0), ("R", 1.0)):
        add_bone(f"Thigh_{side}", (sgn * 0.10, 0.0, 0.90), (sgn * 0.10, 0.0, 0.49), "Hips")
        add_bone(f"Shin_{side}",  (sgn * 0.10, 0.0, 0.49), (sgn * 0.10, 0.0, 0.095), f"Thigh_{side}")
        add_bone(f"Foot_{side}",  (sgn * 0.10, 0.0, 0.095), (sgn * 0.10, 0.14, 0.045), f"Shin_{side}")

    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


def build_human_mesh(arm_obj: bpy.types.Object, mat: bpy.types.Material) -> bpy.types.Object:
    """Create 1 smooth single-material SkinnedMesh mapped to the 8x1 UV palette strip."""
    bone_names = [b.name for b in arm_obj.data.bones]
    bidx = {name: i for i, name in enumerate(bone_names)}

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    deform_layer = bm.verts.layers.deform.verify()

    # Pelvis / hips & belt accent
    add_cylinder_part(bm, uv_layer, deform_layer, bidx["Hips"], (0, 0, 0.85), (0, 0, 0.98), 0.145, 0.14, UV_BOTTOM, segs=12, scale_y=0.68)
    add_cylinder_part(bm, uv_layer, deform_layer, bidx["Hips"], (0, 0, 0.98), (0, 0, 1.025), 0.142, 0.142, UV_ACCENT, segs=12, scale_y=0.69)

    # Tapered shirt/kurta torso + collar accent
    add_cylinder_part(bm, uv_layer, deform_layer, bidx["Spine"], (0, 0, 1.02), (0, 0, 1.24), 0.138, 0.158, UV_TOP, segs=12, scale_y=0.68, blend_bone_idx=bidx["Hips"])
    add_cylinder_part(bm, uv_layer, deform_layer, bidx["Chest"], (0, 0, 1.23), (0, 0, 1.43), 0.158, 0.188, UV_TOP, segs=12, scale_y=0.64, blend_bone_idx=bidx["Spine"])
    add_cylinder_part(bm, uv_layer, deform_layer, bidx["Neck"],  (0, 0, 1.41), (0, 0, 1.455), 0.088, 0.072, UV_ACCENT, segs=10, scale_y=0.86)
    add_cylinder_part(bm, uv_layer, deform_layer, bidx["Neck"],  (0, 0, 1.45), (0, 0, 1.54), 0.056, 0.052, UV_SKIN, segs=10, scale_y=0.92)

    # Sculpted head + hair cap
    add_sphere_part(bm, uv_layer, deform_layer, bidx["Head"], (0.0, 0.01, 1.62), (0.095, 0.105, 0.115), UV_SKIN, u_segs=12, v_segs=9)
    add_sphere_part(bm, uv_layer, deform_layer, bidx["Head"], (0.0, -0.004, 1.645), (0.103, 0.112, 0.098), UV_HAIR, u_segs=12, v_segs=8, min_local_z=-0.22)

    # Arms + hands
    for side, sgn in (("L", -1.0), ("R", 1.0)):
        add_cylinder_part(bm, uv_layer, deform_layer, bidx[f"UpperArm_{side}"],
                          (sgn * 0.19, 0.0, 1.40), (sgn * 0.23, 0.0, 1.12),
                          0.056, 0.044, UV_TOP, segs=9, blend_bone_idx=bidx[f"Shoulder_{side}"])
        add_cylinder_part(bm, uv_layer, deform_layer, bidx[f"Forearm_{side}"],
                          (sgn * 0.23, 0.0, 1.12), (sgn * 0.25, 0.0, 0.89),
                          0.042, 0.034, UV_SKIN, segs=8, blend_bone_idx=bidx[f"UpperArm_{side}"])
        add_sphere_part(bm, uv_layer, deform_layer, bidx[f"Hand_{side}"],
                        (sgn * 0.252, 0.0, 0.84), (0.034, 0.028, 0.052), UV_SKIN, u_segs=8, v_segs=6)

    # Legs + grounded shoes (flush at Z = 0.0!)
    for side, sgn in (("L", -1.0), ("R", 1.0)):
        add_cylinder_part(bm, uv_layer, deform_layer, bidx[f"Thigh_{side}"],
                          (sgn * 0.10, 0.0, 0.90), (sgn * 0.10, 0.0, 0.49),
                          0.078, 0.062, UV_BOTTOM, segs=10, blend_bone_idx=bidx["Hips"])
        add_cylinder_part(bm, uv_layer, deform_layer, bidx[f"Shin_{side}"],
                          (sgn * 0.10, 0.0, 0.49), (sgn * 0.10, 0.0, 0.095),
                          0.060, 0.045, UV_BOTTOM, segs=10, blend_bone_idx=bidx[f"Thigh_{side}"])
        add_shoe_part(bm, uv_layer, deform_layer, bidx[f"Foot_{side}"], sgn * 0.10, UV_SHOES)

    mesh = bpy.data.meshes.new("HumanBodyMesh")
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new("HumanBody", mesh)
    obj.data.materials.append(mat)
    bpy.context.collection.objects.link(obj)

    for bn in bone_names:
        obj.vertex_groups.new(name=bn)

    # Transfer mesh deform weights were already assigned by index matching bone_names!
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm_obj
    obj.parent = arm_obj
    return obj


def set_pose_rot(pb: bpy.types.PoseBone, rx: float, ry: float, rz: float, frame: int) -> None:
    pb.rotation_mode = "XYZ"
    pb.rotation_euler = Euler((rx, ry, rz), "XYZ")
    pb.keyframe_insert(data_path="rotation_euler", frame=frame)


def set_pose_loc_up(pb: bpy.types.PoseBone, dy: float, frame: int) -> None:
    # For vertical Hips bone (local +Y = world +Z up), vertical offset lives on local Y.
    pb.location = Vector((0.0, dy, 0.0))
    pb.keyframe_insert(data_path="location", frame=frame)


def reset_pose(arm_obj: bpy.types.Object) -> None:
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = Euler((0.0, 0.0, 0.0), "XYZ")
        pb.location = Vector((0.0, 0.0, 0.0))


def bake_clip(arm_obj: bpy.types.Object, name: str, frames: int, pose_fn) -> None:
    """Create a Blender 5.3.1-safe action via keyframe_insert and push onto an NLA track."""
    action = bpy.data.actions.new(name=name)
    arm_obj.animation_data_create()
    arm_obj.animation_data.action = action
    pb = arm_obj.pose.bones

    for f in range(frames + 1):
        t = f / frames  # normalized [0..1]
        reset_pose(arm_obj)
        pose_fn(pb, t, f)

    # Push action to its own named NLA track so glTF exports all 7 clips cleanly
    track = arm_obj.animation_data.nla_tracks.new()
    track.name = name
    strip = track.strips.new(name, 0, action)
    strip.name = name
    arm_obj.animation_data.action = None


def build_animations(arm_obj: bpy.types.Object) -> None:
    def anim_idle(pb, t, f):
        a = t * math.tau
        set_pose_loc_up(pb["Hips"], math.sin(a) * 0.012, f)
        set_pose_rot(pb["Chest"], math.sin(a) * 0.025, math.sin(a * 0.5) * 0.02, 0.0, f)
        set_pose_rot(pb["Head"], -math.sin(a) * 0.02, math.sin(a) * 0.05, 0.0, f)
        set_pose_rot(pb["UpperArm_L"], 0.04, 0.0, 0.06, f)
        set_pose_rot(pb["UpperArm_R"], 0.04, 0.0, -0.06, f)
        set_pose_rot(pb["Forearm_L"], 0.14 + math.sin(a) * 0.03, 0.0, 0.0, f)
        set_pose_rot(pb["Forearm_R"], 0.14 + math.sin(a) * 0.03, 0.0, 0.0, f)

    def anim_locomotion(pb, t, f, leg_amp: float, arm_amp: float, lean: float, bob: float, knee_lift: float):
        a = t * math.tau
        s = math.sin(a)
        set_pose_loc_up(pb["Hips"], abs(math.cos(a)) * bob - bob * 0.4, f)
        set_pose_rot(pb["Spine"], -lean, 0.0, s * 0.04, f)
        set_pose_rot(pb["Chest"], -lean * 0.4, -s * 0.08, 0.0, f)
        set_pose_rot(pb["Head"], lean * 0.6, s * 0.04, 0.0, f)
        # Legs contra-lateral
        set_pose_rot(pb["Thigh_L"],  s * leg_amp, 0.0, 0.0, f)
        set_pose_rot(pb["Thigh_R"], -s * leg_amp, 0.0, 0.0, f)
        set_pose_rot(pb["Shin_L"], -max(0.0, -s) * knee_lift - 0.06, 0.0, 0.0, f)
        set_pose_rot(pb["Shin_R"], -max(0.0,  s) * knee_lift - 0.06, 0.0, 0.0, f)
        set_pose_rot(pb["Foot_L"],  s * leg_amp * 0.25, 0.0, 0.0, f)
        set_pose_rot(pb["Foot_R"], -s * leg_amp * 0.25, 0.0, 0.0, f)
        # Arms swing opposite legs (local +Z moves arm L outward, -Z moves arm R outward)
        set_pose_rot(pb["UpperArm_L"], -s * arm_amp, 0.0,  0.07, f)
        set_pose_rot(pb["UpperArm_R"],  s * arm_amp, 0.0, -0.07, f)
        set_pose_rot(pb["Forearm_L"], max(0.12, -s * arm_amp * 0.55 + 0.35), 0.0, 0.0, f)
        set_pose_rot(pb["Forearm_R"], max(0.12,  s * arm_amp * 0.55 + 0.35), 0.0, 0.0, f)

    def anim_jump(pb, t, f):
        lift = math.sin(t * math.pi)
        set_pose_loc_up(pb["Hips"], lift * 0.14, f)
        set_pose_rot(pb["Chest"], -0.10 * lift, 0.0, 0.0, f)
        set_pose_rot(pb["Thigh_L"], 0.45 * lift, 0.0, 0.0, f)
        set_pose_rot(pb["Thigh_R"], 0.30 * lift, 0.0, 0.0, f)
        set_pose_rot(pb["Shin_L"], -0.75 * lift, 0.0, 0.0, f)
        set_pose_rot(pb["Shin_R"], -0.55 * lift, 0.0, 0.0, f)
        set_pose_rot(pb["UpperArm_L"], 1.3 * lift, 0.0,  0.22 * lift, f)
        set_pose_rot(pb["UpperArm_R"], 1.3 * lift, 0.0, -0.22 * lift, f)

    def anim_wave(pb, t, f):
        a = t * math.tau
        set_pose_loc_up(pb["Hips"], math.sin(a) * 0.01, f)
        set_pose_rot(pb["UpperArm_R"], 2.35, 0.0, -0.32, f)
        set_pose_rot(pb["Forearm_R"], 0.18, 0.0, math.sin(a * 2.0) * 0.42, f)
        set_pose_rot(pb["Hand_R"], 0.0, 0.0, math.sin(a * 2.0) * 0.25, f)
        set_pose_rot(pb["Head"], -0.05, -0.10, 0.0, f)
        set_pose_rot(pb["UpperArm_L"], 0.06, 0.0, 0.07, f)

    def anim_sit(pb, t, f):
        a = t * math.tau
        # Lower Hips straight down to 0.54 m so thighs rest cleanly on 0.46 m cafe chairs
        set_pose_loc_up(pb["Hips"], -0.36, f)
        set_pose_rot(pb["Thigh_L"], 1.52, 0.0, 0.0, f)
        set_pose_rot(pb["Thigh_R"], 1.52, 0.0, 0.0, f)
        set_pose_rot(pb["Shin_L"], -1.52, 0.0, 0.0, f)
        set_pose_rot(pb["Shin_R"], -1.52, 0.0, 0.0, f)
        set_pose_rot(pb["Spine"], -0.05 + math.sin(a) * 0.02, 0.0, 0.0, f)
        set_pose_rot(pb["Head"], 0.04, math.sin(a) * 0.08, 0.0, f)
        set_pose_rot(pb["UpperArm_L"], 0.65, 0.0,  0.08, f)
        set_pose_rot(pb["UpperArm_R"], 0.65, 0.0, -0.08, f)
        set_pose_rot(pb["Forearm_L"], 0.55, 0.0, 0.0, f)
        set_pose_rot(pb["Forearm_R"], 0.55, 0.0, 0.0, f)

    bpy.context.scene.render.fps = 30
    bake_clip(arm_obj, "Idle",   60, anim_idle)
    bake_clip(arm_obj, "Walk",   30, lambda pb, t, f: anim_locomotion(pb, t, f, 0.50, 0.42, 0.04, 0.040, 0.45))
    bake_clip(arm_obj, "Jog",    22, lambda pb, t, f: anim_locomotion(pb, t, f, 0.72, 0.68, 0.11, 0.065, 0.75))
    bake_clip(arm_obj, "Sprint", 17, lambda pb, t, f: anim_locomotion(pb, t, f, 0.94, 0.92, 0.19, 0.088, 1.05))
    bake_clip(arm_obj, "Jump",   24, anim_jump)
    bake_clip(arm_obj, "Wave",   33, anim_wave)
    bake_clip(arm_obj, "Sit",    60, anim_sit)


def main() -> int:
    clear_scene()
    mat = make_palette_material()
    arm_obj = build_armature()
    body_obj = build_human_mesh(arm_obj, mat)
    build_animations(arm_obj)

    tris = sum(max(0, len(p.vertices) - 2) for p in body_obj.data.polygons)
    print(f"[build_human_rig] bones={len(arm_obj.data.bones)} tris={tris} tracks={len(arm_obj.animation_data.nla_tracks)}")

    OUT_GLB.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    body_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj

    bpy.ops.export_scene.gltf(
        filepath=str(OUT_GLB),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_skins=True,
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_nla_strips=True,
        export_nla_strips_merged_animation_name="",
        export_materials="EXPORT",
    )
    print(f"[build_human_rig] Exported {OUT_GLB} ({OUT_GLB.stat().st_size / 1024:.1f} KB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
