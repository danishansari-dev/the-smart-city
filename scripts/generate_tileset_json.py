"""Generate OGC 3D Tiles 1.1 tileset.json for the 3x3 Cyber City tile ring.

Reads data/world_origin.json, tiles/manifest.json, and each LOD1 GLB's actual
dequantized max height (KHR_mesh_quantization aware) to emit tiles/tileset.json
with relative content.uri paths so the exact same file works locally, on
Cloudflare Pages, or on Cloudflare R2 with 3DTilesRendererJS.
"""

from __future__ import annotations

import argparse
import json
import struct
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ORIGIN_PATH = ROOT / "data" / "world_origin.json"


def glb_max_y(path: Path) -> float:
    raw = path.read_bytes()
    jlen = struct.unpack("<I", raw[12:16])[0]
    g = json.loads(raw[20 : 20 + jlen].decode("utf-8"))
    nodes = g.get("nodes", [])
    xforms = {}
    for n in nodes:
        if "mesh" in n:
            xforms[n["mesh"]] = (n.get("translation") or [0, 0, 0], n.get("scale") or [1, 1, 1])
    max_y = 20.0
    for mi, m in enumerate(g.get("meshes", [])):
        t, s = xforms.get(mi, ([0, 0, 0], [1, 1, 1]))
        for p in m.get("primitives", []):
            acc = g["accessors"][p["attributes"]["POSITION"]]
            denom = 1.0
            if acc.get("normalized"):
                denom = {5120: 127.0, 5121: 255.0, 5122: 32767.0, 5123: 65535.0}.get(acc.get("componentType"), 1.0)
            for v in (acc["min"][1], acc["max"][1]):
                max_y = max(max_y, t[1] + (v / denom) * s[1])
    return round(max_y, 2)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--tiles-dir", default="tiles")
    args = parser.parse_args()
    tiles_dir = (ROOT / args.tiles_dir).resolve()
    manifest_path = tiles_dir / "manifest.json"
    out_path = tiles_dir / "tileset.json"

    origin = json.loads(ORIGIN_PATH.read_text(encoding="utf-8"))
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    e0 = float(origin["primary_anchor"]["easting"])
    n0 = float(origin["primary_anchor"]["northing"])
    tile_size = float(origin["tile_size_m"])

    children = []
    min_x, max_x = float("inf"), float("-inf")
    min_y, max_y = float("inf"), float("-inf")
    max_z = 20.0

    for t in manifest["tiles"]:
        if t.get("restricted"):
            continue
        tid = t["id"]
        et, nt = float(t["origin_utm"][0]), float(t["origin_utm"][1])
        dx = round(et - e0, 3)
        dy = round(nt - n0, 3)
        lod1_name = Path(t["lod1"]).name
        lod2_name = Path(t["lod2"]).name
        h_max = glb_max_y(tiles_dir / lod1_name)
        h_half = round(max(h_max, 20.0) / 2.0, 2)

        min_x = min(min_x, dx)
        max_x = max(max_x, dx + tile_size)
        min_y = min(min_y, dy)
        max_y = max(max_y, dy + tile_size)
        max_z = max(max_z, h_max)

        box = [500.0, 500.0, h_half, 500.0, 0.0, 0.0, 0.0, 500.0, 0.0, 0.0, 0.0, h_half]
        children.append({
            "extras": {
                "tile_id": tid,
                "origin_utm": [int(et), int(nt)],
                "buildings": t.get("buildings", 0),
                "max_height_m": h_max,
            },
            "transform": [
                1.0, 0.0, 0.0, 0.0,
                0.0, 1.0, 0.0, 0.0,
                0.0, 0.0, 1.0, 0.0,
                dx, dy, 0.0, 1.0,
            ],
            "boundingVolume": {"box": box},
            "refine": "REPLACE",
            "geometricError": 45.0,
            "content": {"uri": lod2_name},
            "children": [
                {
                    "boundingVolume": {"box": box},
                    "geometricError": 0.0,
                    "content": {"uri": lod1_name},
                }
            ],
        })

    cx, hx = round((min_x + max_x) / 2.0, 2), round((max_x - min_x) / 2.0, 2)
    cy, hy = round((min_y + max_y) / 2.0, 2), round((max_y - min_y) / 2.0, 2)
    cz = round(max_z / 2.0, 2)

    tileset = {
        "asset": {
            "version": "1.1",
            "tilesetVersion": "0.2.0-3x3-cybercity",
            "gltfUpAxis": "Y",
        },
        "geometricError": 1200.0,
        "root": {
            "boundingVolume": {
                "box": [cx, cy, cz, hx, 0.0, 0.0, 0.0, hy, 0.0, 0.0, 0.0, cz]
            },
            "refine": "ADD",
            "geometricError": 500.0,
            "extras": {
                "crs": "EPSG:32643",
                "anchor_utm": [round(e0, 2), round(n0, 2)],
                "tile_size_m": int(tile_size),
            },
            "children": children,
        },
    }
    out_path.write_text(json.dumps(tileset, indent=2), encoding="utf-8")
    print(f"Generated {out_path} ({len(children)} tiles, root span {hx*2:.0f}x{hy*2:.0f}x{max_z:.1f} m)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
