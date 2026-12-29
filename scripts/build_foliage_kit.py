"""Headless Blender 5.3.1 foliage prototype kit generator (zero external dependencies).

Exports one ultra-lean reusable GLB (`tiles/assets/foliage_kit.glb`) with 3 pure-white
flat-shaded prototype meshes (POSITION + NORMAL only, no textures) so Three.js can
render up to 2,400 ring-wide trees across 9 km^2 via InstancedMesh.setColorAt():
  - TreeTrunk        : tapered 5-sided cylinder (radius 0.26 -> 0.15m, height 3.0m)
  - CanopyBroadleaf  : Neem/Peepal/Banyan cluster of 3 offset squashed icospheres
  - CanopyAvenue     : Ashoka tall slim 2-tier rounded cone (Y=2.2..7.8m)

Usage:
  D:\\Blender\\blender.exe --background --factory-startup --python scripts/build_foliage_kit.py -- \
    --out tiles/assets/foliage_kit.glb
"""

from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector


def parse_args() -> argparse.Namespace:
    argv = sys.argv
    argv = argv[argv.index("--") + 1 :] if "--" in argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default="tiles/assets/foliage_kit.glb")
    return parser.parse_args(argv)


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_white_mat(name: str, roughness: float = 0.90) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = roughness
    return mat


def finalize_mesh(name: str, bm: bmesh.types.BMesh, mat: bpy.types.Material) -> bpy.types.Object:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        f.smooth = False
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    bpy.context.collection.objects.link(obj)
    return obj


def build_trunk(mat: bpy.types.Material) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=5,
        radius1=0.26,
        radius2=0.15,
        depth=3.0,
        matrix=Matrix.Translation((0.0, 0.0, 1.5)),
    )
    return finalize_mesh("TreeTrunk", bm, mat)


def _add_squashed_ico(bm: bmesh.types.BMesh, center: tuple[float, float, float], scale: tuple[float, float, float], rot_z: float = 0.0) -> None:
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=1, radius=1.0)
    # Keep silhouette organic & slightly faceted like crisp stylized-realistic urban foliage
    mat_t = (
        Matrix.Translation(center)
        @ Matrix.Rotation(rot_z, 4, "Z")
        @ Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
    )
    bmesh.ops.transform(tmp, matrix=mat_t, verts=tmp.verts)
    vmap = {}
    for v in tmp.verts:
        vmap[v] = bm.verts.new(v.co)
    for f in tmp.faces:
        try:
            bm.faces.new([vmap[v] for v in f.verts])
        except ValueError:
            pass
    tmp.free()


def build_broadleaf(mat: bpy.types.Material) -> bpy.types.Object:
    # Blender Z-up -> glTF Y-up: keep base around Z=2.6m, diameter ~5.8..6.4m
    bm = bmesh.new()
    _add_squashed_ico(bm, (0.0, 0.0, 4.35), (2.75, 2.55, 1.75), 0.15)
    _add_squashed_ico(bm, (1.45, 0.85, 3.85), (1.85, 1.70, 1.25), 0.90)
    _add_squashed_ico(bm, (-1.25, -0.95, 4.05), (1.95, 1.75, 1.35), 2.10)
    # Trim ultra-low vertices cleanly above 2.35m so trunk always shows beneath crown
    for v in bm.verts:
        if v.co.z < 2.35:
            v.co.z = 2.35
    return finalize_mesh("CanopyBroadleaf", bm, mat)


def build_avenue(mat: bpy.types.Material) -> bpy.types.Object:
    # Tall slim 2-tier rounded cone (Ashoka / ornamental boulevard profile, Z=2.2..7.8m)
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=7,
        radius1=1.55,
        radius2=0.85,
        depth=3.3,
        matrix=Matrix.Translation((0.0, 0.0, 3.85)),
    )
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=7,
        radius1=1.18,
        radius2=0.14,
        depth=3.0,
        matrix=Matrix.Translation((0.0, 0.0, 6.35)),
    )
    # Subtle organic twist on upper tier silhouette
    for v in bm.verts:
        if v.co.z > 5.0:
            ang = 0.25
            ca, sa = math.cos(ang), math.sin(ang)
            v.co = Vector((v.co.x * ca - v.co.y * sa, v.co.x * sa + v.co.y * ca, v.co.z))
    return finalize_mesh("CanopyAvenue", bm, mat)


def main() -> None:
    args = parse_args()
    out_path = Path(args.out).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    clear_scene()

    mat_trunk = make_white_mat("mat_foliage_trunk", roughness=0.92)
    mat_leaf = make_white_mat("mat_foliage_leaf", roughness=0.86)
    t_obj = build_trunk(mat_trunk)
    b_obj = build_broadleaf(mat_leaf)
    a_obj = build_avenue(mat_leaf)

    tri_counts = {}
    for obj in (t_obj, b_obj, a_obj):
        tri_counts[obj.name] = sum(len(p.vertices) - 2 for p in obj.data.polygons)

    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        export_yup=True,
        export_texcoords=False,
        export_normals=True,
        export_materials="EXPORT",
        export_apply=True,
    )
    print(f"[build_foliage_kit] {out_path} ({out_path.stat().st_size:,} bytes) tris={tri_counts}")


if __name__ == "__main__":
    main()
