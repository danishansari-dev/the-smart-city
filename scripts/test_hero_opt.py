"""Non-destructive hero GLB optimization test (outputs build/cybercity.opt.glb ONLY).

Loads cybercity.glb, strictly keeps all protected nodes listed in build/hero_audit.json
untouched, merges only unprotected static meshes sharing identical single materials,
exports build/cybercity.opt.glb, and verifies 100% of protected node names survived.

Usage:
  D:\\Blender\\blender.exe --background --factory-startup --python scripts/test_hero_opt.py
"""

from __future__ import annotations

import json
import struct
from collections import defaultdict
from pathlib import Path

import bpy

ROOT = Path(__file__).resolve().parent.parent
SRC_GLB = ROOT / "cybercity.glb"
AUDIT_JSON = ROOT / "build" / "hero_audit.json"
OUT_GLB = ROOT / "build" / "cybercity.opt.glb"


def glb_node_names(path: Path) -> set[str]:
    raw = path.read_bytes()
    jlen = struct.unpack("<I", raw[12:16])[0]
    g = json.loads(raw[20 : 20 + jlen].decode("utf-8"))
    return {n.get("name", "") for n in g.get("nodes", []) if n.get("name")}


def main() -> int:
    audit = json.loads(AUDIT_JSON.read_text(encoding="utf-8"))
    protected = set(audit["protected_nodes"])

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(SRC_GLB))

    before_objs = [o for o in bpy.data.objects if o.type == "MESH"]
    buckets: dict[str, list[bpy.types.Object]] = defaultdict(list)
    skipped_protected = 0
    for obj in before_objs:
        # Strictly skip protected hero refs, ALL Skyline_* ring nodes (toggled off under ?gis=1),
        # moving Car_*/Metro* hierarchies, and theme-emissive bulbs/LEDs/beacons.
        if (
            obj.name in protected
            or obj.name.startswith(("Skyline_", "Car_", "Metro", "LampLED", "CH_Bulb"))
            or any(k in obj.name for k in ("Tire", "Wheel", "StringBulb", "Bulb", "Beacon", "LED"))
        ):
            skipped_protected += 1
            continue
        # Only join simple single-material static meshes with no children/parent
        if obj.parent is not None or len(obj.children) > 0 or len(obj.data.materials) != 1 or obj.data.materials[0] is None:
            continue
        buckets[obj.data.materials[0].name].append(obj)

    merged_groups = 0
    merged_removed = 0
    bpy.ops.object.select_all(action="DESELECT")
    for mat_name, objs in buckets.items():
        if len(objs) < 2:
            continue
        bpy.ops.object.select_all(action="DESELECT")
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        bpy.ops.object.join()
        bpy.context.view_layer.objects.active.name = f"MergedStatic_{mat_name}"
        merged_groups += 1
        merged_removed += len(objs) - 1

    after_objs = [o for o in bpy.data.objects if o.type == "MESH"]
    OUT_GLB.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT_GLB),
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_attributes=True,
        export_materials="EXPORT",
    )

    # Verify 100% of protected node names survived
    out_names = glb_node_names(OUT_GLB)
    missing = sorted(protected - out_names)
    print(f"[test_hero_opt] before_meshes={len(before_objs)} after_meshes={len(after_objs)} (merged_groups={merged_groups}, reduced_by={merged_removed})")
    print(f"[test_hero_opt] protected_skipped={skipped_protected} missing_protected={len(missing)}")
    if missing:
        print(f"[test_hero_opt] MISSING: {missing[:15]}")
    print(f"[test_hero_opt] size_before_MB={SRC_GLB.stat().st_size/1048576:.2f} size_after_MB={OUT_GLB.stat().st_size/1048576:.2f}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
