"""Automated validation gate for The Smart City GLB tiles (docs/TILE_SPEC.md).

Exits non-zero if any tile violates:
  - Required GLB attributes: POSITION, NORMAL, COLOR_0, TEXCOORD_0
  - Draw-call cap: LOD1 <= 5 meshes, LOD2 <= 2 meshes
  - Zero NaN/infinite bounds and geometry within expected tile bounds
  - Meshopt file size sanity (< 500 KB per tile GLB)

Usage:
  python scripts/validate_tiles.py --tiles-dir tiles --manifest tiles/manifest.json
"""

from __future__ import annotations

import argparse
import json
import math
import struct
import sys
from pathlib import Path

REQUIRED_ATTRS = {"POSITION", "NORMAL", "COLOR_0", "TEXCOORD_0"}
MAX_BYTES = 500 * 1024


def inspect_glb(path: Path) -> dict:
    raw = path.read_bytes()
    jlen = struct.unpack("<I", raw[12:16])[0]
    gltf = json.loads(raw[20 : 20 + jlen].decode("utf-8"))
    meshes = gltf.get("meshes", [])
    prims = 0
    tris = 0
    attrs_per_prim: list[set[str]] = []
    nans = 0
    bounds = [math.inf, math.inf, math.inf, -math.inf, -math.inf, -math.inf]

    for m in meshes:
        for p in m.get("primitives", []):
            prims += 1
            attrs = set(p.get("attributes", {}).keys())
            attrs_per_prim.append(attrs)
            if "indices" in p:
                tris += gltf["accessors"][p["indices"]]["count"] // 3
            else:
                tris += gltf["accessors"][p["attributes"]["POSITION"]]["count"] // 3
            pos = gltf["accessors"][p["attributes"]["POSITION"]]
            mn = pos.get("min", [])
            mx = pos.get("max", [])
            for v in (*mn, *mx):
                if not math.isfinite(v):
                    nans += 1
            if len(mn) == 3 and len(mx) == 3:
                for i in range(3):
                    bounds[i] = min(bounds[i], mn[i])
                    bounds[i + 3] = max(bounds[i + 3], mx[i])

    return {
        "bytes": len(raw),
        "meshes": len(meshes),
        "prims": prims,
        "tris": tris,
        "nans": nans,
        "bounds": bounds,
        "attrs_common": set.intersection(*attrs_per_prim) if attrs_per_prim else set(),
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--manifest", default="tiles/manifest.json")
    parser.add_argument("--root", default=".")
    args = parser.parse_args()

    root = Path(args.root).resolve()
    manifest = json.loads((root / args.manifest).read_text(encoding="utf-8"))
    errors: list[str] = []
    checked = 0

    for t in manifest["tiles"]:
        tid = t["id"]
        for lod_key, max_meshes in (("lod1", 5), ("lod2", 2)):
            rel = t.get(lod_key)
            if not rel:
                continue
            p = root / rel
            if not p.exists():
                errors.append(f"{tid} {lod_key}: missing file {p}")
                continue
            info = inspect_glb(p)
            checked += 1

            missing_attrs = REQUIRED_ATTRS - info["attrs_common"]
            if missing_attrs:
                errors.append(f"{tid} {lod_key}: missing required attrs {sorted(missing_attrs)}")
            if info["meshes"] > max_meshes:
                errors.append(f"{tid} {lod_key}: meshes={info['meshes']} exceeds cap {max_meshes}")
            if info["nans"] > 0:
                errors.append(f"{tid} {lod_key}: {info['nans']} NaN/inf bound values")
            if info["bytes"] > MAX_BYTES:
                errors.append(f"{tid} {lod_key}: size {info['bytes']/1024:.1f} KB exceeds 500 KB cap")

            xmin, ymin, zmin, xmax, ymax, zmax = info["bounds"]
            # Allow centroid-owned footprints overhanging tile seams (glTF X=E, Y=Up, Z=-N)
            if xmin < -260 or xmax > 1260 or zmin < -1260 or zmax > 260 or ymin < -2.0 or ymax > 260.0:
                errors.append(
                    f"{tid} {lod_key}: bounds out of range X=[{xmin:.1f},{xmax:.1f}] "
                    f"Y=[{ymin:.1f},{ymax:.1f}] Z=[{zmin:.1f},{zmax:.1f}]"
                )
            print(
                f"  OK {tid}_{lod_key}: {info['bytes']/1024:5.1f} KB | "
                f"meshes={info['meshes']} | tris={info['tris']:5d} | attrs={sorted(info['attrs_common'])}"
            )

    if errors:
        print("\nVALIDATION FAILED:")
        for e in errors:
            print("  -", e)
        return 1

    print(f"\nVALIDATION PASSED: {checked} GLBs checked, 0 errors.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
