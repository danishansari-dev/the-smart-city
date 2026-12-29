"""Generate compact 12 km^2 moving-traffic & distant Rapid Metro polyline manifest (`tiles/traffic_paths.json`).

Reads ONLY cached local ODbL files (`data/cache/osm_infra_3x4.json`, `data/hero_exclusion_mask.geojson`,
`data/world_origin.json`, `data/landmarks_3x3.json`) with zero network calls. Keeps the file <= 65 KB
minified so Three.js can animate ~220 flowing highway vehicles and 3 illuminated 3-car Rapid Metro
trains across the 12 km^2 corridor in just +3 InstancedMesh draw calls.

Usage:
  python scripts/generate_traffic_paths.py
"""

from __future__ import annotations

import json
import math
from pathlib import Path

from pyproj import Transformer
from shapely.geometry import LineString, MultiLineString, Polygon, box, shape
from shapely.ops import linemerge, unary_union

ROOT = Path(__file__).resolve().parent.parent
INFRA_3X4 = ROOT / "data" / "cache" / "osm_infra_3x4.json"
INFRA_3X3 = ROOT / "data" / "cache" / "osm_infra_3x3.json"
WORLD_ORIGIN = ROOT / "data" / "world_origin.json"
HERO_MASK = ROOT / "data" / "hero_exclusion_mask.geojson"
LANDMARKS = ROOT / "data" / "landmarks_3x3.json"
ENRICHED_DIR = ROOT / "build" / "enriched"
OUT_JSON = ROOT / "tiles" / "traffic_paths.json"


def _detect_bounds() -> tuple[float, float, float, float]:
    fps = sorted(ENRICHED_DIR.glob("*.enriched.json"))
    if not fps:
        return (703000.0, 3152000.0, 706000.0, 3156000.0)
    es, ns = [], []
    for fp in fps:
        d = json.loads(fp.read_text(encoding="utf-8"))
        et, nt = float(d["tile_origin_utm"][0]), float(d["tile_origin_utm"][1])
        ts = float(d.get("tile_size_m", 1000.0))
        es.extend([et, et + ts])
        ns.extend([nt, nt + ts])
    return (min(es), min(ns), max(es), max(ns))


def _extract_lines(geom, min_len: float = 110.0) -> list[LineString]:
    if geom is None or geom.is_empty:
        return []
    merged = linemerge(geom) if isinstance(geom, MultiLineString) else geom
    cands = [merged] if isinstance(merged, LineString) else [g for g in getattr(merged, "geoms", []) if isinstance(g, LineString)]
    out: list[LineString] = []
    for ls in cands:
        simp = ls.simplify(2.5, preserve_topology=True)
        if simp.length >= min_len and len(simp.coords) >= 2:
            out.append(simp)
    return out


def _to_local_flat(ls: LineString, e0: float, n0: float) -> list[float]:
    arr: list[float] = []
    for e, n in ls.coords:
        arr.append(round(e - e0, 1))
        arr.append(round(-(n - n0), 1))
    return arr


def main() -> None:
    infra_path = INFRA_3X4 if INFRA_3X4.exists() else INFRA_3X3
    to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)
    origin = json.loads(WORLD_ORIGIN.read_text(encoding="utf-8"))
    e0 = float(origin["primary_anchor"]["easting"])
    n0 = float(origin["primary_anchor"]["northing"])
    ring_bounds = _detect_bounds()
    ring_box = box(*ring_bounds).buffer(-4.0)

    hero_fc = json.loads(HERO_MASK.read_text(encoding="utf-8"))
    hero_polys = []
    for f in hero_fc.get("features", []):
        g = shape(f["geometry"])
        pts = [to_utm.transform(x, y) for x, y in g.exterior.coords]
        p = Polygon(pts)
        hero_polys.append(p if p.is_valid else p.buffer(0))
    hero_union = unary_union(hero_polys) if hero_polys else Polygon()

    raw = json.loads(infra_path.read_text(encoding="utf-8"))
    t0_lines, t1_lines, metro_lines = [], [], []
    for el in raw.get("elements", []):
        if el.get("type") != "way":
            continue
        geom = el.get("geometry")
        if not geom or len(geom) < 2:
            continue
        tags = el.get("tags", {})
        pts = [to_utm.transform(p["lon"], p["lat"]) for p in geom]
        ls = LineString(pts).intersection(ring_box)
        if ls.is_empty:
            continue
        # Subtract hero mask so distant moving cars/trains never collide visually with hero ones
        clipped = ls.difference(hero_union)
        if clipped.is_empty:
            continue
        hw = tags.get("highway")
        rw = tags.get("railway")
        is_elev = tags.get("bridge") == "yes" or (
            str(tags.get("layer", "0")).lstrip("-").isdigit() and int(tags.get("layer", "0")) >= 1
        )
        if hw in ("motorway", "trunk"):
            if not is_elev:
                t0_lines.append((clipped, 0))
            else:
                t0_lines.append((clipped, 1))
        elif hw in ("primary", "secondary", "primary_link"):
            t1_lines.append((clipped, 1 if is_elev else 0))
        elif rw in ("light_rail", "monorail", "subway"):
            metro_lines.append(clipped)

    def pack_tier(items, min_len: float, max_segs: int) -> list[dict]:
        packed = []
        for g, elev in items:
            for ls in _extract_lines(g, min_len=min_len):
                packed.append((ls.length, elev, ls))
        packed.sort(key=lambda x: -x[0])
        out = []
        for length, elev, ls in packed[:max_segs]:
            out.append({"l": round(length, 1), "e": elev, "p": _to_local_flat(ls, e0, n0)})
        return out

    nh48 = pack_tier(t0_lines, min_len=140.0, max_segs=26)
    arterials = pack_tier(t1_lines, min_len=140.0, max_segs=38)

    metro_merged = []
    if metro_lines:
        flat_geoms = []
        for g in metro_lines:
            if isinstance(g, LineString):
                flat_geoms.append(g)
            elif hasattr(g, "geoms"):
                flat_geoms.extend([s for s in g.geoms if isinstance(s, LineString)])
        if flat_geoms:
            merged = linemerge(MultiLineString(flat_geoms))
            cands = [merged] if isinstance(merged, LineString) else [s for s in getattr(merged, "geoms", []) if isinstance(s, LineString)]
            cands.sort(key=lambda s: -s.length)
            for ls in cands[:10]:
                simp = ls.simplify(2.5, preserve_topology=True)
                if simp.length >= 160.0:
                    metro_merged.append({"l": round(simp.length, 1), "p": _to_local_flat(simp, e0, n0)})

    stations = []
    if LANDMARKS.exists():
        lm_d = json.loads(LANDMARKS.read_text(encoding="utf-8"))
        for lm in lm_d.get("landmarks", []):
            if lm.get("category") == "transit_station" and lm.get("matched") and lm.get("in_ring"):
                stations.append([round(lm["dx"], 1), round(lm["dz"], 1)])

    payload = {
        "version": "1.0",
        "anchor_utm": [round(e0, 2), round(n0, 2)],
        "nh48": nh48,
        "arterials": arterials,
        "metro": metro_merged,
        "stations": stations,
    }
    raw_out = json.dumps(payload, separators=(",", ":"))
    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    OUT_JSON.write_text(raw_out, encoding="utf-8")

    # Sanity check: ensure file size strictly <= 65 KB
    if len(raw_out) > 65 * 1024:
        raise RuntimeError(f"traffic_paths.json exceeded 65 KB cap: {len(raw_out)/1024:.1f} KB")

    print(
        f"[traffic_paths] {OUT_JSON} ({len(raw_out):,} bytes / {len(raw_out)/1024:.1f} KB) | "
        f"nh48={len(nh48)} ({sum(x['l'] for x in nh48):.0f}m) | "
        f"arterials={len(arterials)} ({sum(x['l'] for x in arterials):.0f}m) | "
        f"metro={len(metro_merged)} ({sum(x['l'] for x in metro_merged):.0f}m) | "
        f"stations={len(stations)}"
    )


if __name__ == "__main__":
    main()
