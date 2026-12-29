"""Fetch real OpenStreetMap building, road, and metro footprints for any Delhi-Gurugram district tile.

Usage:
    python scripts/fetch_osm_tile.py cyber-city
    python scripts/fetch_osm_tile.py connaught-place
    python scripts/fetch_osm_tile.py --bbox 28.4905,77.0840,28.4995,77.0965 --out data/tiles/custom.json

Outputs clean, lightweight JSON ready for Blender footprint extrusion or Three.js tile streaming.
"""

from __future__ import annotations

import argparse
import json
import sys
import urllib.parse
import urllib.request
from pathlib import Path

PRESETS: dict[str, tuple[float, float, float, float]] = {
    "cyber-city": (28.4905, 77.0840, 28.4995, 77.0965),
    "ambience-island": (28.5005, 77.0910, 28.5090, 77.1030),
    "cyber-park": (28.4980, 77.0755, 28.5070, 77.0875),
    "horizon-center": (28.4545, 77.0900, 28.4650, 77.1030),
    "sector-29": (28.4625, 77.0580, 28.4725, 77.0710),
    "aerocity": (28.5455, 77.1135, 28.5565, 77.1275),
    "india-gate": (28.6075, 77.2225, 28.6185, 77.2365),
    "connaught-place": (28.6260, 77.2100, 28.6370, 77.2235),
}

OVERPASS_ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]


def fetch_osm(bbox: tuple[float, float, float, float]) -> dict:
    """Query Overpass API with fallback endpoint and explicit User-Agent."""
    s, w, n, e = bbox
    query = (
        f"[out:json][timeout:35];("
        f'way["building"]({s},{w},{n},{e});'
        f'way["highway"]({s},{w},{n},{e});'
        f'way["railway"]({s},{w},{n},{e});'
        f'node["railway"="station"]({s},{w},{n},{e});'
        f");out body;>;out skel qt;"
    )
    payload = urllib.parse.urlencode({"data": query}).encode("utf-8")
    last_err: Exception | None = None
    for url in OVERPASS_ENDPOINTS:
        try:
            req = urllib.request.Request(
                url,
                data=payload,
                headers={"User-Agent": "TheSmartCityExplorer/1.0 (+https://github.com/danishansari-dev/the-smart-city)"},
            )
            with urllib.request.urlopen(req, timeout=40) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except Exception as exc:  # pragma: no cover - network fallback
            last_err = exc
    raise RuntimeError(f"All Overpass endpoints failed: {last_err}")


def normalize_tile(raw: dict, name: str, bbox: tuple[float, float, float, float]) -> dict:
    """Convert raw Overpass nodes/ways into compact footprints with height estimates."""
    nodes = {el["id"]: (el["lat"], el["lon"]) for el in raw.get("elements", []) if el.get("type") == "node"}
    buildings, roads, stations = [], [], []

    for el in raw.get("elements", []):
        tags = el.get("tags", {})
        if el.get("type") == "node" and tags.get("railway") == "station":
            stations.append({"name": tags.get("name", "Station"), "lat": el["lat"], "lon": el["lon"]})
        elif el.get("type") == "way":
            pts = [nodes[nid] for nid in el.get("nodes", []) if nid in nodes]
            if len(pts) < 2:
                continue
            if "building" in tags and len(pts) >= 4:
                levels = None
                try:
                    levels = int(float(tags["building:levels"])) if "building:levels" in tags else None
                except ValueError:
                    levels = None
                height = None
                if "height" in tags:
                    try:
                        height = float(str(tags["height"]).replace("m", "").strip())
                    except ValueError:
                        height = None
                # Follow height fallback order: surveyed OSM height -> levels * 3.2m -> type default
                height_source = "default"
                if height is not None:
                    height_m = height
                    height_source = "osm:height"
                elif levels is not None:
                    height_m = round(levels * 3.2, 2)
                    height_source = "osm:levels"
                else:
                    height_m = 12.0
                buildings.append({
                    "id": el["id"],
                    "name": tags.get("name"),
                    "kind": tags.get("building"),
                    "levels": levels,
                    "height_m": height_m,
                    "height_source": height_source,
                    "polygon": pts,
                })
            elif "highway" in tags:
                roads.append({
                    "id": el["id"],
                    "name": tags.get("name"),
                    "kind": tags.get("highway"),
                    "layer": tags.get("layer"),
                    "bridge": tags.get("bridge"),
                    "points": pts,
                })

    return {
        "tile": name,
        "bbox": {"south": bbox[0], "west": bbox[1], "north": bbox[2], "east": bbox[3]},
        "attribution": "© OpenStreetMap contributors (ODbL)",
        "counts": {"buildings": len(buildings), "roads": len(roads), "stations": len(stations)},
        "buildings": buildings,
        "roads": roads,
        "stations": stations,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Fetch real OSM footprints for Delhi-Gurugram 3D tiles.")
    parser.add_argument("preset", nargs="?", choices=sorted(PRESETS.keys()), help="Named district preset")
    parser.add_argument("--bbox", help="Custom south,west,north,east bounding box")
    parser.add_argument("--out", help="Output JSON file path")
    args = parser.parse_args()

    if args.bbox:
        parts = [float(x.strip()) for x in args.bbox.split(",")]
        if len(parts) != 4:
            parser.error("--bbox must have 4 comma-separated floats: south,west,north,east")
        bbox = (parts[0], parts[1], parts[2], parts[3])
        name = "custom"
    elif args.preset:
        bbox = PRESETS[args.preset]
        name = args.preset
    else:
        parser.error("Provide either a preset name or --bbox")

    out_path = Path(args.out) if args.out else Path("data/tiles") / f"{name}.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    print(f"Fetching OpenStreetMap data for '{name}' {bbox}...")
    raw = fetch_osm(bbox)
    tile = normalize_tile(raw, name, bbox)
    out_path.write_text(json.dumps(tile, indent=2), encoding="utf-8")
    print(
        f"Saved {out_path} -> buildings={tile['counts']['buildings']}, "
        f"roads={tile['counts']['roads']}, stations={tile['counts']['stations']}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
