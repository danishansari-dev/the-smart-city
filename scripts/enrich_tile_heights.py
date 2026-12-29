"""Enrich the Cyber City 1km x 1km pilot tile using Overture Buildings (ODbL) + OSM (ODbL).

Conflates cached Overture GeoParquet footprints with data/tiles/cyber-city.json (kept untouched),
applies Gemini's 6-tier height fallback chain (recording height_source on every building),
assigns buildings strictly by centroid to tile E704_N3154 (EPSG:32643), flags hero exclusion mask,
cleans/orients polygons in per-tile local meters, and writes data/tiles/cyber-city.enriched.json.
"""

from __future__ import annotations

import hashlib
import json
import math
from collections import Counter
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq
from pyproj import Transformer
from shapely import make_valid, wkb
from shapely.geometry import MultiPolygon, Polygon, shape
from shapely.geometry.polygon import orient
from shapely.strtree import STRtree

ROOT = Path(__file__).resolve().parent.parent
ORIGIN_PATH = ROOT / "data" / "world_origin.json"
OSM_PATH = ROOT / "data" / "tiles" / "cyber-city.json"
MASK_PATH = ROOT / "data" / "hero_exclusion_mask.geojson"
PARQUET_PATH = ROOT / "data" / "cache" / "overture_cyber_city.parquet"
OVERRIDE_PATH = ROOT / "data" / "overrides" / "cyber_city_heights.json"
OUT_PATH = ROOT / "data" / "tiles" / "cyber-city.enriched.json"

MIN_AREA_M2 = 9.0
SIMPLIFY_TOL_M = 0.15


def det_jitter(bid: str) -> float:
    """Deterministic ±12% jitter derived from building id so default roofs aren't flat slabs."""
    h = int(hashlib.md5(bid.encode("utf-8")).hexdigest()[:8], 16)
    return 0.88 + 0.24 * (h / 0xFFFFFFFF)


def clean_polygons(geom) -> list[Polygon]:
    """Repair invalid geometries, explode MultiPolygons, keep holes, simplify, drop <9 m² slivers."""
    if geom is None or geom.is_empty:
        return []
    g = make_valid(geom)
    polys: list[Polygon] = []
    if isinstance(g, Polygon):
        polys = [g]
    elif isinstance(g, MultiPolygon):
        polys = list(g.geoms)
    elif hasattr(g, "geoms"):
        for sub in g.geoms:
            if isinstance(sub, Polygon):
                polys.append(sub)
            elif isinstance(sub, MultiPolygon):
                polys.extend(list(sub.geoms))

    out: list[Polygon] = []
    for p in polys:
        if p.area < MIN_AREA_M2:
            continue
        ps = p.simplify(SIMPLIFY_TOL_M, preserve_topology=True)
        if isinstance(ps, Polygon) and ps.is_valid and ps.area >= MIN_AREA_M2:
            out.append(orient(ps, sign=1.0))
        elif isinstance(ps, MultiPolygon):
            for sub in ps.geoms:
                if sub.is_valid and sub.area >= MIN_AREA_M2:
                    out.append(orient(sub, sign=1.0))
    return out


def default_height(bclass: str, area_m2: float, bid: str) -> float:
    """Class + area default height with deterministic ±12% jitter."""
    c = (bclass or "").lower()
    if c in ("shed", "kiosk", "garage", "garages", "service", "roof") or area_m2 < 45.0:
        base = 4.0
    elif c in ("commercial", "office"):
        base = 32.0 if area_m2 >= 1500 else (20.0 if area_m2 >= 400 else 12.0)
    elif c in ("apartments", "residential", "house"):
        base = 18.0 if area_m2 >= 400 else 10.0
    elif c in ("retail", "mall"):
        base = 14.0
    elif c in ("industrial", "warehouse"):
        base = 9.0
    else:
        if area_m2 < 60:
            base = 4.5
        elif area_m2 < 300:
            base = 10.0
        elif area_m2 <= 1200:
            base = 16.0
        else:
            base = 24.0
    return max(3.0, min(250.0, round(base * det_jitter(bid), 2)))


def classify_material(bclass: str, height_m: float, area_m2: float) -> str:
    """Assign one of 4 shared material buckets so each 1km tile renders in <=5 draw calls."""
    c = (bclass or "").lower()
    if c in ("industrial", "warehouse", "shed", "kiosk", "garage", "garages") or height_m <= 5.5:
        return "utility_low"
    if c in ("commercial", "office") and (height_m >= 18.0 or (area_m2 >= 1000.0 and height_m >= 14.0)):
        return "glass_office"
    if c in ("residential", "apartments", "house"):
        return "residential"
    return "concrete_commercial"


def valid_pos(val) -> float | None:
    """Return finite positive float or None."""
    if val is None:
        return None
    try:
        f = float(val)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) and f > 0.0 else None


def resolve_height(
    bid: str,
    bclass: str,
    area_m2: float,
    osm_height: float | None,
    osm_levels: float | None,
    ov_height: float | None,
    ov_floors: float | None,
    name: str | None,
    overrides: dict[str, float],
) -> tuple[float, str]:
    """Strict 6-tier fallback chain storing height_source on every building."""
    if osm_height is not None:
        return round(max(3.0, min(250.0, osm_height)), 2), "osm:height"
    if osm_levels is not None:
        return round(max(3.0, min(250.0, osm_levels * 3.2)), 2), "osm:levels"
    if ov_height is not None:
        return round(max(3.0, min(250.0, ov_height)), 2), "overture:height"
    if ov_floors is not None:
        return round(max(3.0, min(250.0, ov_floors * 3.2)), 2), "overture:num_floors"
    if name and name in overrides:
        return round(max(3.0, min(250.0, float(overrides[name]))), 2), "curated:override"
    return default_height(bclass, area_m2, bid), "default:class_area"


def main() -> int:
    origin = json.loads(ORIGIN_PATH.read_text(encoding="utf-8"))
    e_tile = int(origin["utm_grid_origin"]["easting"])
    n_tile = int(origin["utm_grid_origin"]["northing"])
    tile_size = int(origin["tile_size_m"])
    tile_id = f"E{e_tile // 1000}_N{n_tile // 1000}"

    to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)

    # Load exclusion mask and reproject to EPSG:32643
    mask_fc = json.loads(MASK_PATH.read_text(encoding="utf-8"))
    mask_wgs = shape(mask_fc["features"][0]["geometry"])
    mask_utm = Polygon([to_utm.transform(x, y) for x, y in mask_wgs.exterior.coords])

    # Load optional curated overrides
    overrides: dict[str, float] = {}
    if OVERRIDE_PATH.exists():
        overrides = json.loads(OVERRIDE_PATH.read_text(encoding="utf-8"))

    # Load OSM pilot buildings into UTM
    osm_data = json.loads(OSM_PATH.read_text(encoding="utf-8"))
    osm_records = []
    osm_geoms = []
    for b in osm_data["buildings"]:
        pts_u = [to_utm.transform(p[1], p[0]) for p in b["polygon"]]
        if len(pts_u) < 4:
            continue
        poly = Polygon(pts_u)
        cleaned = clean_polygons(poly)
        if not cleaned:
            continue
        best = max(cleaned, key=lambda p: p.area)
        hs = b.get("height_source", "")
        osm_h = valid_pos(b.get("height_m")) if hs == "osm:height" else None
        osm_lv = valid_pos(b.get("levels"))
        osm_geoms.append(best)
        osm_records.append({
            "id": f"osm:{b['id']}",
            "name": b.get("name"),
            "kind": b.get("kind") or "",
            "osm_height": osm_h,
            "osm_levels": osm_lv,
            "geom": best,
        })

    osm_tree = STRtree(osm_geoms) if osm_geoms else None
    osm_matched_flags = [False] * len(osm_records)

    # Load Overture Parquet buildings and transform to UTM
    tbl = pq.read_table(PARQUET_PATH)
    cols = tbl.column_names
    ov_raw_count = tbl.num_rows
    py_rows = tbl.to_pydict()

    def get_col(name: str):
        return py_rows[name] if name in cols else [None] * ov_raw_count

    geoms_col = get_col("geometry")
    ids_col = get_col("id")
    names_col = get_col("names")
    heights_col = get_col("height")
    floors_col = get_col("num_floors")
    class_col = get_col("class")
    subtype_col = get_col("subtype")

    records_out = []
    dropped_slivers = 0
    outside_tile = 0
    ov_matched_osm = 0

    for i in range(ov_raw_count):
        raw_g = geoms_col[i]
        if raw_g is None:
            dropped_slivers += 1
            continue
        gwgs = wkb.loads(raw_g) if isinstance(raw_g, (bytes, bytearray)) else shape(raw_g)
        # Reproject WGS84 geometry to UTM 43N
        def proj_ring(coords):
            return [to_utm.transform(c[0], c[1]) for c in coords]

        if isinstance(gwgs, Polygon):
            gutm = Polygon(proj_ring(gwgs.exterior.coords), [proj_ring(r.coords) for r in gwgs.interiors])
        elif isinstance(gwgs, MultiPolygon):
            gutm = MultiPolygon([Polygon(proj_ring(p.exterior.coords), [proj_ring(r.coords) for r in p.interiors]) for p in gwgs.geoms])
        else:
            dropped_slivers += 1
            continue

        polys = clean_polygons(gutm)
        if not polys:
            dropped_slivers += 1
            continue

        # Parse Overture name safely
        nm_obj = names_col[i]
        ov_name = nm_obj.get("primary") if isinstance(nm_obj, dict) else None
        ov_h = valid_pos(heights_col[i])
        ov_f = valid_pos(floors_col[i])
        ov_cls = class_col[i] or subtype_col[i] or ""
        bid_base = str(ids_col[i] or f"ov_{i}")

        for pi, poly in enumerate(polys):
            cx, cy = poly.centroid.x, poly.centroid.y
            # Centroid-ownership rule: never clip polygons at tile edges
            if not (e_tile <= cx < e_tile + tile_size and n_tile <= cy < n_tile + tile_size):
                outside_tile += 1
                continue

            # Spatial join OSM by max intersection area (IoU >= 0.30 or overlap >= 0.30 of smaller)
            best_osm = None
            best_inter = 0.0
            if osm_tree is not None:
                for idx in osm_tree.query(poly):
                    og = osm_geoms[idx]
                    if not poly.intersects(og):
                        continue
                    inter = poly.intersection(og).area
                    if inter <= 0:
                        continue
                    union = poly.union(og).area
                    min_a = min(poly.area, og.area)
                    if (inter / union >= 0.30 or inter / min_a >= 0.30) and inter > best_inter:
                        best_inter = inter
                        best_osm = idx

            osm_h = osm_lv = None
            name = ov_name
            bclass = ov_cls
            if best_osm is not None:
                rec = osm_records[best_osm]
                osm_matched_flags[best_osm] = True
                ov_matched_osm += 1
                osm_h = rec["osm_height"]
                osm_lv = rec["osm_levels"]
                name = rec["name"] or name
                if rec["kind"] and rec["kind"] != "yes":
                    bclass = rec["kind"]

            bid = bid_base if pi == 0 else f"{bid_base}_{pi}"
            height_m, height_source = resolve_height(
                bid, bclass, poly.area, osm_h, osm_lv, ov_h, ov_f, name, overrides
            )
            excl = bool(poly.intersects(mask_utm))
            ext_xy = [[round(x - e_tile, 3), round(y - n_tile, 3)] for x, y in poly.exterior.coords[:-1]]
            holes_xy = [[[round(x - e_tile, 3), round(y - n_tile, 3)] for x, y in r.coords[:-1]] for r in poly.interiors]
            records_out.append({
                "id": bid,
                "name": name,
                "source": "overture",
                "building_class": bclass or "unknown",
                "material_class": classify_material(bclass, height_m, poly.area),
                "height_m": height_m,
                "height_source": height_source,
                "area_m2": round(poly.area, 1),
                "exclude_hero": excl,
                "exterior_xy": ext_xy,
                "holes_xy": holes_xy,
            })

    # Preserve unmatched OSM buildings whose centroid lies in this tile
    osm_unmatched_kept = 0
    for idx, rec in enumerate(osm_records):
        if osm_matched_flags[idx]:
            continue
        poly = rec["geom"]
        cx, cy = poly.centroid.x, poly.centroid.y
        if not (e_tile <= cx < e_tile + tile_size and n_tile <= cy < n_tile + tile_size):
            continue
        osm_unmatched_kept += 1
        bclass = rec["kind"] if rec["kind"] and rec["kind"] != "yes" else ""
        height_m, height_source = resolve_height(
            rec["id"], bclass, poly.area, rec["osm_height"], rec["osm_levels"], None, None, rec["name"], overrides
        )
        excl = bool(poly.intersects(mask_utm))
        ext_xy = [[round(x - e_tile, 3), round(y - n_tile, 3)] for x, y in poly.exterior.coords[:-1]]
        holes_xy = [[[round(x - e_tile, 3), round(y - n_tile, 3)] for x, y in r.coords[:-1]] for r in poly.interiors]
        records_out.append({
            "id": rec["id"],
            "name": rec["name"],
            "source": "osm",
            "building_class": bclass or "unknown",
            "material_class": classify_material(bclass, height_m, poly.area),
            "height_m": height_m,
            "height_source": height_source,
            "area_m2": round(poly.area, 1),
            "exclude_hero": excl,
            "exterior_xy": ext_xy,
            "holes_xy": holes_xy,
        })

    hs_counts = Counter(r["height_source"] for r in records_out)
    mat_counts = Counter(r["material_class"] for r in records_out)
    excl_cnt = sum(1 for r in records_out if r["exclude_hero"])
    kept_cnt = len(records_out) - excl_cnt
    heights = np.array([r["height_m"] for r in records_out], dtype=float)
    total_verts = sum(
        len(r["exterior_xy"]) + sum(len(h) for h in r["holes_xy"])
        for r in records_out if not r["exclude_hero"]
    )

    out_doc = {
        "tile_id": tile_id,
        "crs": "EPSG:32643",
        "tile_origin_utm": [e_tile, n_tile],
        "tile_size_m": tile_size,
        "attribution": "Overture Maps Foundation (ODbL) & OpenStreetMap contributors (ODbL)",
        "stats": {
            "overture_raw": ov_raw_count,
            "osm_raw": len(osm_records),
            "osm_matched": sum(osm_matched_flags),
            "osm_unmatched_kept": osm_unmatched_kept,
            "dropped_slivers_or_invalid": dropped_slivers,
            "outside_tile_centroid": outside_tile,
            "total": len(records_out),
            "excluded_hero": excl_cnt,
            "kept_gis": kept_cnt,
            "height_sources": dict(hs_counts),
            "material_classes": dict(mat_counts),
            "total_kept_footprint_vertices": total_verts,
        },
        "buildings": records_out,
    }
    OUT_PATH.write_text(json.dumps(out_doc, separators=(",", ":")), encoding="utf-8")

    print(f"=== TILE {tile_id} ENRICHED ({OUT_PATH}) ===")
    print(f"  Overture raw: {ov_raw_count} | dropped slivers/invalid: {dropped_slivers} | outside tile centroid: {outside_tile}")
    print(f"  OSM raw: {len(osm_records)} | matched to Overture: {sum(osm_matched_flags)} (ov overlaps: {ov_matched_osm}) | unmatched OSM kept in tile: {osm_unmatched_kept}")
    print(f"  Final total: {len(records_out)} | excluded_hero: {excl_cnt} | kept_gis: {kept_cnt}")
    print("  Height sources:")
    for k, v in hs_counts.most_common():
        print(f"    {k:22s}: {v:5d} ({100.0 * v / len(records_out):.1f}%)")
    if len(heights):
        print(f"  Heights (m): min={heights.min():.1f} | median={np.median(heights):.1f} | p95={np.percentile(heights, 95):.1f} | max={heights.max():.1f}")
    print(f"  Material classes: {dict(mat_counts)}")
    print(f"  Total kept footprint vertices: {total_verts}")
    print(f"  Output size: {OUT_PATH.stat().st_size / 1024:.1f} KB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
