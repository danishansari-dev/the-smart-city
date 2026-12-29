"""Single-command batch orchestrator for generating a ring of 1 km x 1 km tiles.

Reuses the exact Step 3b/4 pipeline (zero paid APIs, zero auth):
  1. Single Overture Buildings GeoParquet fetch (cached under data/cache/)
  2. Lightweight OSM heights-only Overpass fetch with graceful fallback (cached)
  3. Single Google Open Buildings 2.5D (2023) windowed GeoTIFF mosaic (cached)
  4. Per-tile conflation + 6-tier height fallback + centroid-in-tile ownership
  5. Single headless Blender 5.3.1 export across all tiles
  6. TEXCOORD_0-safe dedup + meshopt compression (zero prune stripping UVs!)
  7. Updates tiles/manifest.json + tiles/ring_stats.json and runs validate_tiles.py

Usage:
  python scripts/build_ring.py \
    --tiles E703_N3155 E704_N3155 E705_N3155 E703_N3154 E704_N3154 E705_N3154 E703_N3153 E704_N3153 E705_N3153 \
    --blender D:\\Blender\\blender.exe \
    --out-dir tiles
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import shutil
import struct
import subprocess
import sys
import urllib.parse
import urllib.request
from collections import Counter
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq
import rasterio
from pyproj import Transformer
from rasterio.mask import mask as rio_mask
from rasterio.transform import from_origin
from rasterio.windows import from_bounds
from shapely import make_valid, wkb
from shapely.geometry import MultiPolygon, Polygon, mapping, shape
from shapely.geometry.polygon import orient
from shapely.strtree import STRtree

ROOT = Path(__file__).resolve().parent.parent
CACHE_DIR = ROOT / "data" / "cache"
ENRICHED_DIR = ROOT / "build" / "enriched"
RAW_GLB_DIR = ROOT / "build" / "tiles_ring"
MASK_PATH = ROOT / "data" / "hero_exclusion_mask.geojson"
RESTRICTED_PATH = ROOT / "data" / "restricted_zones.geojson"
INFRA_CACHE_PATH = ROOT / "data" / "cache" / "osm_infra_3x3.json"
PILOT_OSM_PATH = ROOT / "data" / "tiles" / "cyber-city.json"
MANIFEST_URL = "https://storage.googleapis.com/open-buildings-temporal-data/v1/manifests/39_EPSG_32643_2023_06_30.json"

TILE_SIZE = 1000
MIN_AREA_M2 = 9.0
SIMPLIFY_TOL_M = 0.15


def parse_tile_id(tid: str) -> tuple[int, int]:
    e_part, n_part = tid.upper().split("_")
    return int(e_part.lstrip("E")) * 1000, int(n_part.lstrip("N")) * 1000


def det_jitter(bid: str) -> float:
    h = int(hashlib.md5(bid.encode("utf-8")).hexdigest()[:8], 16)
    return 0.88 + 0.24 * (h / 0xFFFFFFFF)


def clean_polygons(geom) -> list[Polygon]:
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
        base = 4.5 if area_m2 < 60 else (10.0 if area_m2 < 300 else (16.0 if area_m2 <= 1200 else 24.0))
    return max(3.0, min(250.0, round(base * det_jitter(bid), 2)))


def classify_material(bclass: str, height_m: float, area_m2: float) -> str:
    c = (bclass or "").lower()
    if c in ("industrial", "warehouse", "shed", "kiosk", "garage", "garages") or height_m <= 5.5:
        return "utility_low"
    if c in ("commercial", "office") and (height_m >= 18.0 or (area_m2 >= 1000.0 and height_m >= 14.0)):
        return "glass_office"
    if height_m >= 22.0 and c not in ("residential", "apartments", "house"):
        return "glass_office"
    if c in ("residential", "apartments", "house"):
        return "residential"
    return "concrete_commercial"


def sample_ob25d(src: rasterio.DatasetReader, poly_utm: Polygon) -> float | None:
    try:
        arr, _ = rio_mask(src, [mapping(poly_utm)], crop=True, all_touched=True, nodata=np.nan)
    except ValueError:
        return None
    h = arr[1].astype(np.float32)
    p = arr[2].astype(np.float32)
    finite = np.isfinite(h) & np.isfinite(p)
    vh = h[finite & (p >= 0.50) & (h > 1.5)]
    if vh.size < 4 and poly_utm.area < 80.0:
        vh = h[finite & (p >= 0.35) & (h > 1.5)]
    if vh.size == 0:
        return None
    val = float(np.percentile(vh, 80)) if poly_utm.area >= 100.0 else float(min(np.max(vh), 18.0))
    return round(max(3.0, min(100.0, val)), 2)


def fetch_overture_cached(bbox_wgs: tuple[float, float, float, float], out_path: Path) -> None:
    if out_path.exists() and out_path.stat().st_size > 1000:
        print(f"[cache] reusing {out_path.name}")
        return
    out_path.parent.mkdir(parents=True, exist_ok=True)
    bbox_str = ",".join(f"{v:.6f}" for v in bbox_wgs)
    print(f"[fetch] Overture buildings bbox={bbox_str} -> {out_path.name}")
    subprocess.run(
        ["overturemaps", "download", f"--bbox={bbox_str}", "-f", "geoparquet", "--type=building", "-o", str(out_path)],
        check=True,
    )


def fetch_osm_heights_cached(bbox_wgs: tuple[float, float, float, float], out_path: Path) -> list[dict]:
    """Fetch ONLY OSM buildings carrying explicit height or building:levels tags."""
    if out_path.exists():
        print(f"[cache] reusing {out_path.name}")
        return json.loads(out_path.read_text(encoding="utf-8"))
    w, s, e, n = bbox_wgs
    query = (
        f"[out:json][timeout:30];("
        f'way["building"]["height"]({s},{w},{n},{e});'
        f'way["building"]["building:levels"]({s},{w},{n},{e});'
        f");out body;>;out skel qt;"
    )
    payload = urllib.parse.urlencode({"data": query}).encode("utf-8")
    raw = None
    for ep in ("https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"):
        try:
            req = urllib.request.Request(ep, data=payload, headers={"User-Agent": "TheSmartCityExplorer/1.0"})
            with urllib.request.urlopen(req, timeout=35) as resp:
                raw = json.loads(resp.read().decode("utf-8"))
                print(f"[fetch] OSM heights-only OK from {ep}: {len(raw.get('elements', []))} elements")
                break
        except Exception as exc:
            print(f"[warn] Overpass {ep} failed: {exc}")
    records: list[dict] = []
    if raw:
        nodes = {el["id"]: (el["lat"], el["lon"]) for el in raw.get("elements", []) if el.get("type") == "node"}
        for el in raw.get("elements", []):
            if el.get("type") != "way":
                continue
            tags = el.get("tags", {})
            pts = [nodes[nid] for nid in el.get("nodes", []) if nid in nodes]
            if len(pts) < 4:
                continue
            oh = None
            if "height" in tags:
                try:
                    oh = float(str(tags["height"]).replace("m", "").strip())
                except ValueError:
                    oh = None
            olv = None
            if "building:levels" in tags:
                try:
                    olv = float(tags["building:levels"])
                except ValueError:
                    olv = None
            if oh or olv:
                records.append({
                    "id": el["id"],
                    "name": tags.get("name"),
                    "kind": tags.get("building") or "",
                    "osm_height": oh,
                    "osm_levels": olv,
                    "polygon": pts,
                })
    elif PILOT_OSM_PATH.exists():
        print("[warn] Falling back to existing data/tiles/cyber-city.json for OSM ground truth")
        pd = json.loads(PILOT_OSM_PATH.read_text(encoding="utf-8"))
        for b in pd.get("buildings", []):
            hs = b.get("height_source", "")
            if hs in ("osm:height", "osm:levels"):
                records.append({
                    "id": b["id"],
                    "name": b.get("name"),
                    "kind": b.get("kind") or "",
                    "osm_height": b.get("height_m") if hs == "osm:height" else None,
                    "osm_levels": b.get("levels"),
                    "polygon": b["polygon"],
                })
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(records), encoding="utf-8")
    print(f"[cache] saved {len(records)} OSM height-tagged buildings -> {out_path.name}")
    return records


def fetch_ob25d_window_cached(e0: float, n0: float, e1: float, n1: float, out_path: Path) -> None:
    if out_path.exists() and out_path.stat().st_size > 10000:
        print(f"[cache] reusing {out_path.name}")
        return
    os.environ["GDAL_DISABLE_READDIR_ON_OPEN"] = "EMPTY_DIR"
    os.environ["CPL_VSIL_CURL_ALLOWED_EXTENSIONS"] = ".tif"
    m = json.loads(urllib.request.urlopen(MANIFEST_URL, timeout=25).read().decode("utf-8"))
    prefix = m["uriPrefix"].replace("gs://", "https://storage.googleapis.com/")
    hits = []
    for ts in m.get("tilesets", []):
        for src in ts.get("sources", []):
            tr = src.get("affineTransform", {})
            tx, ty = tr.get("translateX", 0), tr.get("translateY", 0)
            if tx <= e1 and tx + 13500 >= e0 and ty >= n0 and ty - 13500 <= n1:
                hits.append(prefix + src["uris"][0])
    res = 0.5
    W, H = int(round((e1 - e0) / res)), int(round((n1 - n0) / res))
    out = np.full((3, H, W), np.nan, dtype=np.float32)
    print(f"[fetch] Clipping {len(hits)} Google 2.5D GeoTIFFs ({W}x{H}) -> {out_path.name}")
    for u in hits:
        with rasterio.open("/vsicurl/" + u) as src:
            ix0, ix1 = max(e0, src.bounds.left), min(e1, src.bounds.right)
            iy0, iy1 = max(n0, src.bounds.bottom), min(n1, src.bounds.top)
            if ix1 <= ix0 or iy1 <= iy0:
                continue
            win = from_bounds(ix0, iy0, ix1, iy1, src.transform).round_offsets().round_lengths()
            arr = src.read([1, 2, 3], window=win).astype(np.float32)
            if src.nodata is not None:
                arr[arr == src.nodata] = np.nan
            dx = int(round((ix0 - e0) / res))
            dy = int(round((n1 - iy1) / res))
            hh, ww = arr.shape[1], arr.shape[2]
            out[:, dy : dy + hh, dx : dx + ww] = arr
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with rasterio.open(
        out_path, "w", driver="GTiff", height=H, width=W, count=3, dtype="float32",
        crs="EPSG:32643", transform=from_origin(e0, n1, res, res), compress="deflate",
    ) as dst:
        dst.write(out)
        dst.descriptions = ("building_fractional_count", "building_height", "building_presence")
    print(f"[cache] saved {out_path.name} ({out_path.stat().st_size/1048576:.1f} MB)")


def read_glb_tris_bytes(path: Path) -> tuple[int, int]:
    raw = path.read_bytes()
    jlen = struct.unpack("<I", raw[12:16])[0]
    g = json.loads(raw[20 : 20 + jlen].decode("utf-8"))
    tris = 0
    for m in g.get("meshes", []):
        for p in m.get("primitives", []):
            if "indices" in p:
                tris += g["accessors"][p["indices"]]["count"] // 3
            else:
                tris += g["accessors"][p["attributes"]["POSITION"]]["count"] // 3
    return tris, len(raw)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--tiles", nargs="+", required=True)
    parser.add_argument("--blender", default=r"D:\Blender\blender.exe")
    parser.add_argument("--out-dir", default="tiles")
    parser.add_argument("--skip-overpass", action="store_true", help="Skip live Overpass query and use cached/pilot OSM heights only")
    parser.add_argument("--check-restricted-only", action="store_true", help="Only evaluate restricted-zone guard on requested tiles")
    parser.add_argument("--cache-tag", default="3x3_cybercity", help="Cache filename tag inside data/cache/")
    parser.add_argument("--infra-cache", default=None, help="Optional alternate OSM infra JSON path")
    args = parser.parse_args()

    out_dir = ROOT / args.out_dir
    out_dir.mkdir(parents=True, exist_ok=True)
    ENRICHED_DIR.mkdir(parents=True, exist_ok=True)
    RAW_GLB_DIR.mkdir(parents=True, exist_ok=True)

    tile_specs = {tid: parse_tile_id(tid) for tid in args.tiles}
    to_wgs = Transformer.from_crs("EPSG:32643", "EPSG:4326", always_xy=True)
    to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)

    # Enforce Delhi-NCR restricted-zone guard BEFORE downloading or extruding any tile
    excl_zones: list[tuple[str, Polygon]] = []
    mask_zones: list[tuple[str, Polygon]] = []
    if RESTRICTED_PATH.exists():
        rfc = json.loads(RESTRICTED_PATH.read_text(encoding="utf-8"))
        for feat in rfc.get("features", []):
            props = feat.get("properties", {})
            gw = shape(feat["geometry"])
            coords_u = [to_utm.transform(x, y) for x, y in gw.exterior.coords]
            pu = Polygon(coords_u)
            if props.get("policy") == "exclude_tile":
                excl_zones.append((props.get("id", "restricted"), pu))
            elif props.get("policy") == "mask_footprints":
                mask_zones.append((props.get("id", "restricted"), pu))

    blocked_tiles: dict[str, str] = {}
    allowed_tiles: list[str] = []
    for tid in args.tiles:
        et, nt = tile_specs[tid]
        tbox = Polygon([(et, nt), (et + TILE_SIZE, nt), (et + TILE_SIZE, nt + TILE_SIZE), (et, nt + TILE_SIZE)])
        hit = next((zid for zid, zp in excl_zones if tbox.intersects(zp)), None)
        if hit:
            blocked_tiles[tid] = hit
            print(f"[restricted] BLOCKED tile {tid} (intersects exclude_tile zone: {hit})")
        else:
            allowed_tiles.append(tid)

    if args.check_restricted_only:
        print(f"[restricted] Check complete: allowed={len(allowed_tiles)}, blocked={len(blocked_tiles)}")
        return 0 if not blocked_tiles else 2

    if not allowed_tiles:
        print("[restricted] All requested tiles are restricted — nothing to build.")
        return 2

    args.tiles = allowed_tiles
    tile_specs = {tid: tile_specs[tid] for tid in args.tiles}
    e_min = min(v[0] for v in tile_specs.values()) - 100
    n_min = min(v[1] for v in tile_specs.values()) - 100
    e_max = max(v[0] for v in tile_specs.values()) + TILE_SIZE + 100
    n_max = max(v[1] for v in tile_specs.values()) + TILE_SIZE + 100

    corners = [to_wgs.transform(x, y) for x, y in [(e_min, n_min), (e_max, n_min), (e_max, n_max), (e_min, n_max)]]
    bbox_wgs = (min(c[0] for c in corners), min(c[1] for c in corners), max(c[0] for c in corners), max(c[1] for c in corners))

    # 1-3. Cached source fetches
    ov_path = CACHE_DIR / f"overture_{args.cache_tag}.parquet"
    osm_h_path = CACHE_DIR / f"osm_heights_{args.cache_tag}.json"
    tif_path = CACHE_DIR / f"ob25d_2023_{args.cache_tag}.tif"

    fetch_overture_cached(bbox_wgs, ov_path)
    if args.skip_overpass:
        if osm_h_path.exists():
            osm_raw = json.loads(osm_h_path.read_text(encoding="utf-8"))
            print(f"[skip-overpass] reusing cached {osm_h_path.name} ({len(osm_raw)} records)")
        elif PILOT_OSM_PATH.exists():
            pd = json.loads(PILOT_OSM_PATH.read_text(encoding="utf-8"))
            osm_raw = [
                {
                    "id": b["id"], "name": b.get("name"), "kind": b.get("kind") or "",
                    "osm_height": b.get("height_m") if b.get("height_source") == "osm:height" else None,
                    "osm_levels": b.get("levels"), "polygon": b["polygon"],
                }
                for b in pd.get("buildings", [])
                if b.get("height_source") in ("osm:height", "osm:levels")
            ]
            print(f"[skip-overpass] using {len(osm_raw)} pilot OSM height records")
        else:
            osm_raw = []
            print("[skip-overpass] no OSM cache available; proceeding with Overture + Google 2.5D")
    else:
        osm_raw = fetch_osm_heights_cached(bbox_wgs, osm_h_path)
    fetch_ob25d_window_cached(e_min, n_min, e_max, n_max, tif_path)

    # Load exclusion mask
    mask_fc = json.loads(MASK_PATH.read_text(encoding="utf-8"))
    mask_wgs = shape(mask_fc["features"][0]["geometry"])
    mask_utm = Polygon([to_utm.transform(x, y) for x, y in mask_wgs.exterior.coords])

    # Prepare OSM height index
    osm_records, osm_geoms = [], []
    for r in osm_raw:
        pts_u = [to_utm.transform(p[1], p[0]) for p in r["polygon"]]
        cleaned = clean_polygons(Polygon(pts_u)) if len(pts_u) >= 4 else []
        if not cleaned:
            continue
        best = max(cleaned, key=lambda p: p.area)
        osm_geoms.append(best)
        osm_records.append({**r, "geom": best})
    osm_tree = STRtree(osm_geoms) if osm_geoms else None

    # 4. Enrich each tile in-memory from single cached Parquet + GeoTIFF
    tbl = pq.read_table(ov_path)
    cols = tbl.column_names
    ov_n = tbl.num_rows
    py = tbl.to_pydict()
    col = lambda k: py[k] if k in cols else [None] * ov_n
    geoms_col, ids_col, names_col = col("geometry"), col("id"), col("names")
    heights_col, floors_col = col("height"), col("num_floors")
    class_col, subtype_col = col("class"), col("subtype")

    buckets: dict[str, list[dict]] = {tid: [] for tid in args.tiles}
    proj_ring = lambda coords: [to_utm.transform(c[0], c[1]) for c in coords]

    with rasterio.open(tif_path) as src:
        for i in range(ov_n):
            raw_g = geoms_col[i]
            if raw_g is None:
                continue
            gwgs = wkb.loads(raw_g) if isinstance(raw_g, (bytes, bytearray)) else shape(raw_g)
            if isinstance(gwgs, Polygon):
                gutm = Polygon(proj_ring(gwgs.exterior.coords), [proj_ring(r.coords) for r in gwgs.interiors])
            elif isinstance(gwgs, MultiPolygon):
                gutm = MultiPolygon([Polygon(proj_ring(p.exterior.coords), [proj_ring(r.coords) for r in p.interiors]) for p in gwgs.geoms])
            else:
                continue
            polys = clean_polygons(gutm)
            if not polys:
                continue
            nm_obj = names_col[i]
            ov_name = nm_obj.get("primary") if isinstance(nm_obj, dict) else None
            ov_h = valid_pos(heights_col[i])
            ov_f = valid_pos(floors_col[i])
            ov_cls = class_col[i] or subtype_col[i] or ""
            bid_base = str(ids_col[i] or f"ov_{i}")

            for pi, poly in enumerate(polys):
                cx, cy = poly.centroid.x, poly.centroid.y
                tid = next(
                    (t for t, (et, nt) in tile_specs.items() if et <= cx < et + TILE_SIZE and nt <= cy < nt + TILE_SIZE),
                    None,
                )
                if tid is None:
                    continue
                et, nt = tile_specs[tid]

                osm_h = osm_lv = None
                name, bclass = ov_name, ov_cls
                if osm_tree is not None:
                    best_idx, best_inter = None, 0.0
                    for idx in osm_tree.query(poly):
                        og = osm_geoms[idx]
                        if not poly.intersects(og):
                            continue
                        inter = poly.intersection(og).area
                        if inter <= 0:
                            continue
                        union = poly.union(og).area
                        if (inter / union >= 0.30 or inter / min(poly.area, og.area) >= 0.30) and inter > best_inter:
                            best_inter, best_idx = inter, idx
                    if best_idx is not None:
                        orec = osm_records[best_idx]
                        osm_h = valid_pos(orec.get("osm_height"))
                        osm_lv = valid_pos(orec.get("osm_levels"))
                        name = orec.get("name") or name
                        if orec.get("kind") and orec["kind"] != "yes":
                            bclass = orec["kind"]

                bid = bid_base if pi == 0 else f"{bid_base}_{pi}"
                if osm_h is not None:
                    hm, hs = round(max(3.0, min(250.0, osm_h)), 2), "osm:height"
                elif osm_lv is not None:
                    hm, hs = round(max(3.0, min(250.0, osm_lv * 3.2)), 2), "osm:levels"
                elif ov_h is not None:
                    hm, hs = round(max(3.0, min(250.0, ov_h)), 2), "overture:height"
                elif ov_f is not None:
                    hm, hs = round(max(3.0, min(250.0, ov_f * 3.2)), 2), "overture:num_floors"
                else:
                    ob = sample_ob25d(src, poly)
                    if ob is not None:
                        hm, hs = ob, "google_ob25d:2023"
                    else:
                        hm, hs = default_height(bclass, poly.area, bid), "default:class_area"

                ext_xy = [[round(x - et, 3), round(y - nt, 3)] for x, y in poly.exterior.coords[:-1]]
                holes_xy = [[[round(x - et, 3), round(y - nt, 3)] for x, y in r.coords[:-1]] for r in poly.interiors]
                buckets[tid].append({
                    "id": bid,
                    "name": name,
                    "source": "overture",
                    "building_class": bclass or "unknown",
                    "material_class": classify_material(bclass, hm, poly.area),
                    "height_m": hm,
                    "height_source": hs,
                    "area_m2": round(poly.area, 1),
                    "exclude_hero": bool(poly.intersects(mask_utm)),
                    "exclude_restricted": any(poly.intersects(zp) for _, zp in mask_zones),
                    "exterior_xy": ext_xy,
                    "holes_xy": holes_xy,
                })

    # Load cached OSM infrastructure (roads, parks, flyovers, Rapid Metro viaducts)
    infra_path = (ROOT / args.infra_cache) if args.infra_cache else INFRA_CACHE_PATH
    infra_geoms = None
    if infra_path.exists():
        import sys as _sys
        if str(ROOT / "scripts") not in _sys.path:
            _sys.path.insert(0, str(ROOT / "scripts"))
        from infra_layers import clip_infra_for_tile, load_infra_geoms
        infra_geoms = load_infra_geoms(infra_path, to_utm)
        print(f"[infra] Loaded cached {infra_path.name} for road/park/flyover/metro clipping")

    enriched_paths = []
    ring_stats = []
    for tid in args.tiles:
        et, nt = tile_specs[tid]
        recs = buckets[tid]
        epath = ENRICHED_DIR / f"{tid}.enriched.json"
        hs = Counter(r["height_source"] for r in recs)
        mc = Counter(r["material_class"] for r in recs)
        excl = sum(1 for r in recs if r["exclude_hero"])
        kept = len(recs) - excl
        infra_tile = clip_infra_for_tile(infra_geoms, et, nt, TILE_SIZE, mask_utm) if infra_geoms else None
        epath.write_text(
            json.dumps({
                "tile_id": tid,
                "crs": "EPSG:32643",
                "tile_origin_utm": [et, nt],
                "tile_size_m": TILE_SIZE,
                "attribution": "Overture Maps Foundation (ODbL), OpenStreetMap contributors (ODbL), Google Open Buildings 2.5D Temporal 2023 (ODbL 1.0)",
                "buildings": recs,
                "infra": infra_tile,
            }, separators=(",", ":")),
            encoding="utf-8",
        )
        enriched_paths.append(str(epath))
        real_h = sum(v for k, v in hs.items() if k != "default:class_area")
        ring_stats.append({
            "id": tid,
            "origin_utm": [et, nt],
            "total": len(recs),
            "excluded_hero": excl,
            "kept_gis": kept,
            "real_height_pct": round(100.0 * real_h / max(1, len(recs)), 1),
            "glass_office": mc.get("glass_office", 0),
            "height_sources": dict(hs),
        })

    # 5. Single headless Blender process for all 9 tiles
    print(f"[blender] Exporting {len(args.tiles)*2} GLBs in one Blender session...")
    subprocess.run(
        [
            args.blender, "--background", "--factory-startup",
            "--python", str(ROOT / "scripts" / "build_tile_glb.py"),
            "--", "--tiles", *enriched_paths, "--out-dir", str(RAW_GLB_DIR),
        ],
        check=True,
    )

    # 6. TEXCOORD_0-safe dedup + meshopt compression (avoids optimize's prune stripping UVs!)
    npx_cmd = shutil.which("npx") or "npx"
    manifest_tiles = []
    for st in ring_stats:
        tid = st["id"]
        entry = {"id": tid, "origin_utm": st["origin_utm"], "buildings": st["kept_gis"]}
        for lod in (1, 2):
            raw_glb = RAW_GLB_DIR / f"{tid}_lod{lod}.glb"
            dedup_glb = RAW_GLB_DIR / f"{tid}_lod{lod}.dedup.glb"
            final_glb = out_dir / f"{tid}_lod{lod}.meshopt.glb"
            subprocess.run([npx_cmd, "--yes", "@gltf-transform/cli", "dedup", str(raw_glb), str(dedup_glb)], check=True, stdout=subprocess.DEVNULL)
            subprocess.run([npx_cmd, "--yes", "@gltf-transform/cli", "meshopt", str(dedup_glb), str(final_glb)], check=True, stdout=subprocess.DEVNULL)
            tris, nbytes = read_glb_tris_bytes(final_glb)
            entry[f"lod{lod}"] = f"tiles/{final_glb.name}"
            entry[f"tris_lod{lod}"] = tris
            entry[f"bytes_lod{lod}"] = nbytes
            st[f"tris_lod{lod}"] = tris
            st[f"bytes_lod{lod}"] = nbytes
        manifest_tiles.append(entry)

    for btid, zreason in blocked_tiles.items():
        et, nt = parse_tile_id(btid)
        manifest_tiles.append({"id": btid, "origin_utm": [et, nt], "restricted": True, "restricted_reason": zreason})

    # 7. Save manifest & ring_stats, then run validate_tiles.py gate
    manifest_path = out_dir / "manifest.json"
    manifest_path.write_text(
        json.dumps({"crs": "EPSG:32643", "world_origin_path": "data/world_origin.json", "tiles": manifest_tiles}, indent=2),
        encoding="utf-8",
    )
    stats_path = out_dir / "ring_stats.json"
    stats_path.write_text(json.dumps(ring_stats, indent=2), encoding="utf-8")

    print("\n=== 3x3 RING SUMMARY ===")
    for st in ring_stats:
        print(
            f"  {st['id']} | kept={st['kept_gis']:4d} | real_h={st['real_height_pct']:5.1f}% | "
            f"glass={st['glass_office']:3d} | lod1={st['tris_lod1']:5d}t/{st['bytes_lod1']/1024:5.1f}KB | "
            f"lod2={st['tris_lod2']:5d}t/{st['bytes_lod2']/1024:5.1f}KB"
        )
    tot_b = sum(s["kept_gis"] for s in ring_stats)
    tot_l1_kb = sum(s["bytes_lod1"] for s in ring_stats) / 1024
    tot_l2_kb = sum(s["bytes_lod2"] for s in ring_stats) / 1024
    print(f"TOTAL 3x3: buildings={tot_b} | LOD1={tot_l1_kb:.1f} KB | LOD2={tot_l2_kb:.1f} KB")

    print("\n=== RUNNING VALIDATION GATE ===")
    subprocess.run([sys.executable, str(ROOT / "scripts" / "validate_tiles.py"), "--tiles-dir", str(out_dir), "--root", str(ROOT)], check=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
