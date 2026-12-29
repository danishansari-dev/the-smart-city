"""Step 3b: Enrich E704_N3154 and E704_N3153 tiles with Google Open Buildings 2.5D (2023, ODbL).

Conflates:
  - data/cache/overture_e704_n3153_3154.parquet (Overture Buildings, ODbL)
  - data/tiles/cyber-city.json (OSM, ODbL — kept untouched)
  - data/cache/ob25d_2023_e704_n3153_3154.tif (Google Open Buildings 2.5D Temporal 2023, ODbL)

Outputs:
  - data/tiles/E704_N3154.enriched.json
  - data/tiles/E704_N3153.enriched.json

Also prints a ground-truth comparison table comparing raw 2.5D sampled heights against
known OSM ground-truth towers (DLF Gateway Tower, DLF Epitome, and any osm:height/levels buildings).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
from collections import Counter
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq
import rasterio
from pyproj import Transformer
from rasterio.mask import mask as rio_mask
from shapely import make_valid, wkb
from shapely.geometry import MultiPolygon, Polygon, mapping, shape
from shapely.geometry.polygon import orient
from shapely.strtree import STRtree

ROOT = Path(__file__).resolve().parent.parent
ORIGIN_PATH = ROOT / "data" / "world_origin.json"
OSM_PATH = ROOT / "data" / "tiles" / "cyber-city.json"
MASK_PATH = ROOT / "data" / "hero_exclusion_mask.geojson"
PARQUET_PATH = ROOT / "data" / "cache" / "overture_e704_n3153_3154.parquet"
RASTER_PATH = ROOT / "data" / "cache" / "ob25d_2023_e704_n3153_3154.tif"
OUT_DIR = ROOT / "data" / "tiles"

TILE_SIZE = 1000
MIN_AREA_M2 = 9.0
SIMPLIFY_TOL_M = 0.15


def det_jitter(bid: str) -> float:
    """Deterministic ±12% jitter on building id so remaining defaults vary naturally."""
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


def valid_pos(val) -> float | None:
    if val is None:
        return None
    try:
        f = float(val)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) and f > 0.0 else None


def default_height(bclass: str, area_m2: float, bid: str) -> float:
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
    # Treat tall unlabelled towers (>=22m) inside Cyber City as modern glass office towers
    if height_m >= 22.0 and c not in ("residential", "apartments", "house"):
        return "glass_office"
    if c in ("residential", "apartments", "house"):
        return "residential"
    return "concrete_commercial"


def sample_ob25d(src: rasterio.DatasetReader, poly_utm: Polygon) -> float | None:
    """Sample Google Open Buildings 2.5D height avoiding off-building mean-drag."""
    try:
        arr, _ = rio_mask(src, [mapping(poly_utm)], crop=True, all_touched=True, nodata=np.nan)
    except ValueError:
        return None
    # Manifest band order: 0=building_fractional_count, 1=building_height, 2=building_presence
    h = arr[1].astype(np.float32)
    p = arr[2].astype(np.float32)
    finite = np.isfinite(h) & np.isfinite(p)
    valid = finite & (p >= 0.50) & (h > 1.5)
    valid_h = h[valid]
    if valid_h.size < 4 and poly_utm.area < 80.0:
        valid_h = h[finite & (p >= 0.35) & (h > 1.5)]
    if valid_h.size == 0:
        return None
    if poly_utm.area >= 100.0:
        val = float(np.percentile(valid_h, 80))
    else:
        val = float(min(np.max(valid_h), 18.0))
    return round(max(3.0, min(100.0, val)), 2)


def parse_tile_id(tid: str) -> tuple[int, int]:
    parts = tid.upper().split("_")
    e = int(parts[0].lstrip("E")) * 1000
    n = int(parts[1].lstrip("N")) * 1000
    return e, n


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--tiles", nargs="+", default=["E704_N3154", "E704_N3153"])
    args = parser.parse_args()

    tile_specs = {tid: parse_tile_id(tid) for tid in args.tiles}
    to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)

    # Load exclusion mask
    mask_fc = json.loads(MASK_PATH.read_text(encoding="utf-8"))
    mask_wgs = shape(mask_fc["features"][0]["geometry"])
    mask_utm = Polygon([to_utm.transform(x, y) for x, y in mask_wgs.exterior.coords])

    # Load OSM records
    osm_data = json.loads(OSM_PATH.read_text(encoding="utf-8"))
    osm_records = []
    osm_geoms = []
    for b in osm_data["buildings"]:
        pts_u = [to_utm.transform(p[1], p[0]) for p in b["polygon"]]
        if len(pts_u) < 4:
            continue
        cleaned = clean_polygons(Polygon(pts_u))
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
    osm_matched = [False] * len(osm_records)

    # Load Overture Parquet
    tbl = pq.read_table(PARQUET_PATH)
    cols = tbl.column_names
    ov_n = tbl.num_rows
    py = tbl.to_pydict()
    col = lambda k: py[k] if k in cols else [None] * ov_n

    geoms_col, ids_col, names_col = col("geometry"), col("id"), col("names")
    heights_col, floors_col = col("height"), col("num_floors")
    class_col, subtype_col = col("class"), col("subtype")

    buckets: dict[str, list[dict]] = {tid: [] for tid in args.tiles}
    gt_rows: list[tuple[str, str, float, float | None, str]] = []
    ov_dropped = 0
    ov_outside = 0

    with rasterio.open(RASTER_PATH) as src:
        print(f"Loaded raster: {RASTER_PATH.name} | CRS={src.crs} | shape={src.shape} | bands={src.descriptions}")

        def assign_tile(poly: Polygon) -> str | None:
            cx, cy = poly.centroid.x, poly.centroid.y
            for tid, (et, nt) in tile_specs.items():
                if et <= cx < et + TILE_SIZE and nt <= cy < nt + TILE_SIZE:
                    return tid
            return None

        def proj_ring(coords):
            return [to_utm.transform(c[0], c[1]) for c in coords]

        def build_record(bid, name, source, bclass, poly: Polygon, osm_h, osm_lv, ov_h, ov_f, tid: str) -> dict:
            et, nt = tile_specs[tid]
            ob25d_h = sample_ob25d(src, poly)
            # Ground-truth check whenever OSM ground truth exists
            if osm_h is not None:
                gt_rows.append((tid, name or bid, round(osm_h, 1), ob25d_h, "osm:height"))
            elif osm_lv is not None:
                gt_rows.append((tid, name or bid, round(osm_lv * 3.2, 1), ob25d_h, "osm:levels"))

            # Strict 6-tier fallback chain
            if osm_h is not None:
                height_m, hs = round(max(3.0, min(250.0, osm_h)), 2), "osm:height"
            elif osm_lv is not None:
                height_m, hs = round(max(3.0, min(250.0, osm_lv * 3.2)), 2), "osm:levels"
            elif ov_h is not None:
                height_m, hs = round(max(3.0, min(250.0, ov_h)), 2), "overture:height"
            elif ov_f is not None:
                height_m, hs = round(max(3.0, min(250.0, ov_f * 3.2)), 2), "overture:num_floors"
            elif ob25d_h is not None:
                height_m, hs = ob25d_h, "google_ob25d:2023"
            else:
                height_m, hs = default_height(bclass, poly.area, bid), "default:class_area"

            ext_xy = [[round(x - et, 3), round(y - nt, 3)] for x, y in poly.exterior.coords[:-1]]
            holes_xy = [[[round(x - et, 3), round(y - nt, 3)] for x, y in r.coords[:-1]] for r in poly.interiors]
            return {
                "id": bid,
                "name": name,
                "source": source,
                "building_class": bclass or "unknown",
                "material_class": classify_material(bclass, height_m, poly.area),
                "height_m": height_m,
                "height_source": hs,
                "area_m2": round(poly.area, 1),
                "exclude_hero": bool(poly.intersects(mask_utm)),
                "exterior_xy": ext_xy,
                "holes_xy": holes_xy,
            }

        for i in range(ov_n):
            raw_g = geoms_col[i]
            if raw_g is None:
                ov_dropped += 1
                continue
            gwgs = wkb.loads(raw_g) if isinstance(raw_g, (bytes, bytearray)) else shape(raw_g)
            if isinstance(gwgs, Polygon):
                gutm = Polygon(proj_ring(gwgs.exterior.coords), [proj_ring(r.coords) for r in gwgs.interiors])
            elif isinstance(gwgs, MultiPolygon):
                gutm = MultiPolygon([Polygon(proj_ring(p.exterior.coords), [proj_ring(r.coords) for r in p.interiors]) for p in gwgs.geoms])
            else:
                ov_dropped += 1
                continue
            polys = clean_polygons(gutm)
            if not polys:
                ov_dropped += 1
                continue

            nm_obj = names_col[i]
            ov_name = nm_obj.get("primary") if isinstance(nm_obj, dict) else None
            ov_h = valid_pos(heights_col[i])
            ov_f = valid_pos(floors_col[i])
            ov_cls = class_col[i] or subtype_col[i] or ""
            bid_base = str(ids_col[i] or f"ov_{i}")

            for pi, poly in enumerate(polys):
                tid = assign_tile(poly)
                if tid is None:
                    ov_outside += 1
                    continue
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
                    osm_matched[best_osm] = True
                    osm_h = rec["osm_height"]
                    osm_lv = rec["osm_levels"]
                    name = rec["name"] or name
                    if rec["kind"] and rec["kind"] != "yes":
                        bclass = rec["kind"]

                bid = bid_base if pi == 0 else f"{bid_base}_{pi}"
                buckets[tid].append(build_record(bid, name, "overture", bclass, poly, osm_h, osm_lv, ov_h, ov_f, tid))

        # Preserve unmatched OSM buildings inside target tiles
        unmatched_added = {tid: 0 for tid in args.tiles}
        for idx, rec in enumerate(osm_records):
            if osm_matched[idx]:
                continue
            tid = assign_tile(rec["geom"])
            if tid is None:
                continue
            unmatched_added[tid] += 1
            bclass = rec["kind"] if rec["kind"] and rec["kind"] != "yes" else ""
            buckets[tid].append(build_record(rec["id"], rec["name"], "osm", bclass, rec["geom"], rec["osm_height"], rec["osm_levels"], None, None, tid))

    print(f"\nOverture raw={ov_n} | dropped={ov_dropped} | outside={ov_outside} | OSM raw={len(osm_records)} | OSM matched={sum(osm_matched)}")
    for tid in args.tiles:
        et, nt = tile_specs[tid]
        recs = buckets[tid]
        hs = Counter(r["height_source"] for r in recs)
        mc = Counter(r["material_class"] for r in recs)
        excl = sum(1 for r in recs if r["exclude_hero"])
        kept = len(recs) - excl
        verts = sum(len(r["exterior_xy"]) + sum(len(h) for h in r["holes_xy"]) for r in recs if not r["exclude_hero"])
        heights = np.array([r["height_m"] for r in recs], dtype=float)
        out_path = OUT_DIR / f"{tid}.enriched.json"
        doc = {
            "tile_id": tid,
            "crs": "EPSG:32643",
            "tile_origin_utm": [et, nt],
            "tile_size_m": TILE_SIZE,
            "attribution": "Overture Maps Foundation (ODbL), OpenStreetMap contributors (ODbL), Google Open Buildings 2.5D Temporal 2023 (ODbL 1.0)",
            "stats": {
                "total": len(recs),
                "excluded_hero": excl,
                "kept_gis": kept,
                "osm_unmatched_added": unmatched_added[tid],
                "height_sources": dict(hs),
                "material_classes": dict(mc),
                "total_kept_footprint_vertices": verts,
            },
            "buildings": recs,
        }
        out_path.write_text(json.dumps(doc, separators=(",", ":")), encoding="utf-8")
        print(f"\n=== TILE {tid} -> {out_path.name} ({out_path.stat().st_size/1024:.1f} KB) ===")
        print(f"  total={len(recs)} | excluded_hero={excl} | kept_gis={kept} | unmatched_osm={unmatched_added[tid]} | kept_verts={verts}")
        for k, v in hs.most_common():
            print(f"    {k:22s}: {v:5d} ({100.0 * v / max(1, len(recs)):.1f}%)")
        if len(heights):
            print(f"  Heights (m): min={heights.min():.1f} | median={np.median(heights):.1f} | p95={np.percentile(heights,95):.1f} | max={heights.max():.1f}")
        print(f"  Materials: {dict(mc)}")

    print("\n=== GROUND-TRUTH CHECK (OSM vs RAW GOOGLE 2.5D) ===")
    gt_rows.sort(key=lambda r: -r[2])
    for tid, nm, osm_v, g_v, src_tag in gt_rows[:12]:
        diff = f"{(g_v - osm_v):+.1f}m ({100*(g_v - osm_v)/osm_v:+.0f}%)" if g_v is not None else "NO_DATA"
        print(f"  {tid} | {nm[:26]:26s} | {src_tag:10s}={osm_v:5.1f}m | 2.5D={str(g_v):>6s}m | {diff}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
