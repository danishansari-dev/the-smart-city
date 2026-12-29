"""Generate compact ring-wide instanced scatter manifest (`tiles/env_scatter.json`).

Reuses cached OSM infrastructure (`data/cache/osm_infra_3x3.json`) and enriched tile
footprints (`build/enriched/*.enriched.json`) with zero network calls or billing:
  - Urban trees (`trees`): organic park groves + boulevard/arterial avenues (cap 2,400)
  - Streetlights (`lamps`): tiered NH-48 / MG Road / secondary collectors (cap 1,800)
  - Aviation beacons (`beacons`): towers >= 45m peaks for pulsing red 1km+ halos

All coordinates are stored in anchor-relative Three.js frame (`gisRoot` local):
  dx = round(E - E0, 1)
  dz = round(-(N - N0), 1)
where `(E0, N0)` is `primary_anchor` from `data/world_origin.json`.

Usage:
  python scripts/generate_env_scatter.py
"""

from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path

from pyproj import Transformer
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box, shape
from shapely.ops import unary_union
from shapely.strtree import STRtree

ROOT = Path(__file__).resolve().parent.parent
WORLD_ORIGIN = ROOT / "data" / "world_origin.json"
HERO_MASK = ROOT / "data" / "hero_exclusion_mask.geojson"
RESTRICTED = ROOT / "data" / "restricted_zones.geojson"
INFRA_CACHE = ROOT / "data" / "cache" / "osm_infra_3x3.json"
ENRICHED_DIR = ROOT / "build" / "enriched"
OUT_JSON = ROOT / "tiles" / "env_scatter.json"

RING_BOUNDS_UTM = (703000.0, 3153000.0, 706000.0, 3156000.0)  # E703..E705 x N3153..N3155

MAJOR_WIDTHS = {
    "motorway": 22.0,
    "motorway_link": 10.0,
    "trunk": 18.0,
    "trunk_link": 9.0,
    "primary": 14.0,
    "primary_link": 8.0,
    "secondary": 10.0,
}
MINOR_WIDTHS = {
    "tertiary": 7.5,
    "residential": 5.5,
    "unclassified": 5.5,
    "service": 4.2,
}

MAX_PARK_TREES = 1800
MAX_BLVD_TREES = 600
MAX_TIER0_LAMPS = 650
MAX_TIER1_LAMPS = 650
MAX_TIER2_LAMPS = 500


def det_u(seed: str, idx: int = 0) -> float:
    """Deterministic uniform [0, 1) hash so rebuilds are 100% reproducible."""
    h = hashlib.md5(f"{seed}:{idx}".encode("utf-8")).digest()
    return int.from_bytes(h[:4], "little") / 4294967296.0


def load_utm_polygon(geojson_path: Path, to_utm: Transformer, policy_filter: str | None = None) -> list[Polygon]:
    fc = json.loads(geojson_path.read_text(encoding="utf-8"))
    polys: list[Polygon] = []
    for feat in fc.get("features", []):
        if policy_filter is not None and feat.get("properties", {}).get("policy") != policy_filter:
            continue
        geom = shape(feat["geometry"])
        cands = [geom] if isinstance(geom, Polygon) else list(geom.geoms) if isinstance(geom, MultiPolygon) else []
        for g in cands:
            ext = [to_utm.transform(x, y) for x, y in g.exterior.coords]
            holes = [[to_utm.transform(x, y) for x, y in r.coords] for r in g.interiors]
            p = Polygon(ext, holes)
            if not p.is_valid:
                p = p.buffer(0)
            if isinstance(p, Polygon):
                polys.append(p)
            elif isinstance(p, MultiPolygon):
                polys.extend(list(p.geoms))
    return polys


def detect_ring_bounds() -> tuple[float, float, float, float]:
    """Compute active UTM ring bounds directly from built enriched tile JSONs."""
    fps = sorted(ENRICHED_DIR.glob("*.enriched.json"))
    if not fps:
        return RING_BOUNDS_UTM
    es, ns = [], []
    for fp in fps:
        d = json.loads(fp.read_text(encoding="utf-8"))
        et, nt = float(d["tile_origin_utm"][0]), float(d["tile_origin_utm"][1])
        ts = float(d.get("tile_size_m", 1000.0))
        es.extend([et, et + ts])
        ns.extend([nt, nt + ts])
    return (min(es), min(ns), max(es), max(ns))


def parse_infra(to_utm: Transformer, infra_path: Path, ring_bounds: tuple[float, float, float, float]) -> dict:
    raw = json.loads(infra_path.read_text(encoding="utf-8"))
    parks: list[Polygon] = []
    road_bufs_all: list[Polygon] = []
    tier_roads: dict[int, list[tuple[LineString, float, bool]]] = {0: [], 1: [], 2: []}
    ring_box = box(*ring_bounds)

    for el in raw.get("elements", []):
        if el.get("type") != "way":
            continue
        geom = el.get("geometry")
        if not geom or len(geom) < 2:
            continue
        tags = el.get("tags", {})
        pts = [to_utm.transform(p["lon"], p["lat"]) for p in geom]
        hw = tags.get("highway")
        is_elev = tags.get("bridge") == "yes" or (
            str(tags.get("layer", "0")).lstrip("-").isdigit() and int(tags.get("layer", "0")) >= 1
        )

        if hw in MAJOR_WIDTHS or hw in MINOR_WIDTHS:
            ls = LineString(pts)
            if not ls.intersects(ring_box):
                continue
            w = MAJOR_WIDTHS.get(hw) or MINOR_WIDTHS.get(hw, 6.0)
            road_bufs_all.append(ls.buffer(w / 2.0 + 0.4, cap_style=2, join_style=2))
            if hw in ("motorway", "trunk", "motorway_link"):
                tier_roads[0].append((ls, w, is_elev))
            elif hw in ("primary", "primary_link", "secondary"):
                tier_roads[1].append((ls, w, is_elev))
            elif hw == "tertiary":
                tier_roads[2].append((ls, w, is_elev))
        elif tags.get("leisure") or tags.get("landuse") or tags.get("natural"):
            if len(pts) >= 4:
                if pts[0] != pts[-1]:
                    pts.append(pts[0])
                p = Polygon(pts)
                if not p.is_valid:
                    p = p.buffer(0)
                if p.intersects(ring_box):
                    c = p.intersection(ring_box)
                    cands = [c] if isinstance(c, Polygon) else [g for g in getattr(c, "geoms", []) if isinstance(g, Polygon)]
                    for sp in cands:
                        if sp.area >= 180.0:
                            parks.append(sp)

    return {
        "parks": parks,
        "roads_union": unary_union(road_bufs_all) if road_bufs_all else None,
        "tier_roads": tier_roads,
    }


def load_buildings_and_beacons(e0: float, n0: float) -> tuple[list[Polygon], list[list[float]]]:
    bld_polys: list[Polygon] = []
    beacons: list[list[float]] = []

    for fp in sorted(ENRICHED_DIR.glob("*.enriched.json")):
        d = json.loads(fp.read_text(encoding="utf-8"))
        et, nt = float(d["tile_origin_utm"][0]), float(d["tile_origin_utm"][1])
        for b in d.get("buildings", []):
            ext = b.get("exterior_xy") or []
            if len(ext) < 3:
                continue
            pts = [(et + p[0], nt + p[1]) for p in ext]
            poly = Polygon(pts)
            if not poly.is_valid:
                poly = poly.buffer(0)
            if poly.is_empty:
                continue
            if not b.get("exclude_hero", False):
                # Buffer 1.5m clearance so crowns never clip building facades
                bld_polys.append(poly.buffer(1.5))

                h_top = float(b.get("height_m", 0.0))
                if h_top >= 45.0:
                    mcls = b.get("material_class", "concrete_commercial")
                    area = float(b.get("area_m2", 0.0))
                    top_z = h_top
                    # Match build_tile_glb.py stepped crown (+3.2m) + penthouse (+2.8m) heights
                    if mcls == "glass_office" and h_top >= 36.0 and area >= 500.0:
                        top_z += 3.2
                    if mcls == "glass_office" or (h_top >= 24.0 and area >= 400.0):
                        top_z += 2.8
                    c = poly.centroid
                    dx = round(c.x - e0, 1)
                    dz = round(-(c.y - n0), 1)
                    phase = round(det_u(b["id"] + ":bcn") * 6.28318, 2)
                    beacons.append([dx, round(top_z + 1.4, 1), dz, phase])
    return bld_polys, beacons


def main() -> None:
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("--infra-cache", default=None, help="Optional OSM infra JSON path")
    args = ap.parse_args()
    infra_path = (ROOT / args.infra_cache) if args.infra_cache else INFRA_CACHE
    ring_bounds = detect_ring_bounds()

    to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)
    origin = json.loads(WORLD_ORIGIN.read_text(encoding="utf-8"))
    e0 = float(origin["primary_anchor"]["easting"])
    n0 = float(origin["primary_anchor"]["northing"])
    print(f"[env_scatter] anchor_utm=({e0:.2f}, {n0:.2f}) bounds={ring_bounds} infra={infra_path.name}")

    hero_polys = load_utm_polygon(HERO_MASK, to_utm)
    hero_union = unary_union(hero_polys) if hero_polys else Polygon()
    restr_polys = load_utm_polygon(RESTRICTED, to_utm, policy_filter="exclude_tile")
    restr_union = unary_union(restr_polys) if restr_polys else Polygon()

    infra = parse_infra(to_utm, infra_path, ring_bounds)
    bld_polys, beacons = load_buildings_and_beacons(e0, n0)
    bld_tree = STRtree(bld_polys) if bld_polys else None
    roads_union = infra["roads_union"]
    ring_box = box(*ring_bounds).buffer(-2.0)

    rejected = {"hero": 0, "building": 0, "road": 0, "restricted": 0, "bounds": 0}

    def hits_building(pt: Point) -> bool:
        if bld_tree is None:
            return False
        for idx in bld_tree.query(pt):
            if bld_polys[idx].contains(pt):
                return True
        return False

    def is_blocked(pt: Point, check_road: bool = True) -> bool:
        if not ring_box.contains(pt):
            rejected["bounds"] += 1
            return True
        if hero_union.contains(pt):
            rejected["hero"] += 1
            return True
        if not restr_union.is_empty and restr_union.contains(pt):
            rejected["restricted"] += 1
            return True
        if hits_building(pt):
            rejected["building"] += 1
            return True
        if check_road and roads_union is not None and roads_union.contains(pt):
            rejected["road"] += 1
            return True
        return False

    def pick_palette_idx(seed: str, allow_accent: bool) -> int:
        r = det_u(seed, 3)
        if allow_accent and r < 0.08:
            # Gulmohar crimson or bougainvillea orange-coral accent (~8% of park trees)
            return 4 if det_u(seed, 4) < 0.55 else 5
        return int(det_u(seed, 5) * 4) % 4

    # 1. Park groves: organic jittered Poisson-like clusters leaving ~25-30% open sunlit meadow
    park_trees: list[list] = []
    parks_sorted = sorted(infra["parks"], key=lambda p: -p.area)
    total_park_area = sum(p.area for p in parks_sorted) or 1.0
    # Compute adaptive spacing so large parks fill richly without blowing the 1,800 park-tree cap
    base_spacing = max(13.0, math.sqrt(total_park_area / (MAX_PARK_TREES * 1.45)))

    for p_idx, raw_p in enumerate(parks_sorted):
        inset = raw_p.buffer(-3.0)
        if inset.is_empty:
            continue
        cands = [inset] if isinstance(inset, Polygon) else [g for g in getattr(inset, "geoms", []) if isinstance(g, Polygon)]
        for sp_idx, sp in enumerate(cands):
            minx, miny, maxx, maxy = sp.bounds
            step = base_spacing if sp.area > 4000.0 else max(11.5, base_spacing * 0.85)
            y = miny + step * 0.5
            while y < maxy:
                x = minx + step * 0.5
                while x < maxx:
                    sid = f"pk:{p_idx}:{sp_idx}:{int(x)}:{int(y)}"
                    jx = (det_u(sid, 0) - 0.5) * step * 0.78
                    jy = (det_u(sid, 1) - 0.5) * step * 0.78
                    px, py = x + jx, y + jy
                    pt = Point(px, py)
                    if sp.contains(pt):
                        # Sinusoidal + hash organic grove clearing filter (~28% open meadows)
                        wave = 0.5 + 0.5 * math.sin(px * 0.032 + py * 0.019) * math.cos(py * 0.027 - px * 0.015)
                        keep_prob = 0.35 + 0.58 * wave
                        if det_u(sid, 2) <= keep_prob and not is_blocked(pt, check_road=True):
                            sc = round(0.78 + 0.64 * det_u(sid, 6), 2)
                            ry = round(det_u(sid, 7) * 6.28318, 2)
                            pidx = pick_palette_idx(sid, allow_accent=sp.area >= 3500.0)
                            kind = 0 if det_u(sid, 8) < 0.84 else 1
                            park_trees.append([round(px - e0, 1), round(-(py - n0), 1), sc, ry, pidx, kind])
                    x += step
                y += step

    # Deterministically trim if slightly over cap
    if len(park_trees) > MAX_PARK_TREES:
        step_keep = len(park_trees) / MAX_PARK_TREES
        park_trees = [park_trees[int(i * step_keep)] for i in range(MAX_PARK_TREES)]

    # 2. Boulevard & arterial tree lines along primary/secondary roads (+ trunk shoulders)
    blvd_trees: list[list] = []
    seen_tree_grid: set[tuple[int, int]] = set()
    for t_entry in park_trees:
        seen_tree_grid.add((int(round(t_entry[0] / 8.0)), int(round(t_entry[1] / 8.0))))

    for tier in (1, 2, 0):
        spacing = 26.0 if tier == 1 else (30.0 if tier == 2 else 34.0)
        for r_idx, (ls, w, is_elev) in enumerate(infra["tier_roads"][tier]):
            if is_elev or ls.length < 18.0:
                continue
            clipped = ls.intersection(ring_box)
            segs = [clipped] if isinstance(clipped, LineString) else [g for g in getattr(clipped, "geoms", []) if isinstance(g, LineString)]
            for s_idx, seg in enumerate(segs):
                d = 12.0
                side_i = 0
                while d < seg.length - 8.0:
                    pt0 = seg.interpolate(d)
                    pt1 = seg.interpolate(min(seg.length, d + 1.5))
                    tx, ty = pt1.x - pt0.x, pt1.y - pt0.y
                    tlen = math.hypot(tx, ty) or 1.0
                    nx, ny = -ty / tlen, tx / tlen
                    sides = (-1.0, 1.0) if tier == 1 else ((-1.0,) if side_i % 2 == 0 else (1.0,))
                    for sgn in sides:
                        off = (w / 2.0) + 2.4
                        px, py = pt0.x + nx * sgn * off, pt0.y + ny * sgn * off
                        gx, gz = int(round((px - e0) / 8.0)), int(round(-(py - n0) / 8.0))
                        if (gx, gz) in seen_tree_grid:
                            continue
                        pt = Point(px, py)
                        if not is_blocked(pt, check_road=True):
                            sid = f"bt:{tier}:{r_idx}:{s_idx}:{int(d)}:{int(sgn)}"
                            sc = round(0.78 + 0.44 * det_u(sid, 0), 2)
                            ry = round(det_u(sid, 1) * 6.28318, 2)
                            pidx = pick_palette_idx(sid, allow_accent=False)
                            kind = 1 if (tier == 1 or det_u(sid, 2) < 0.65) else 0
                            blvd_trees.append([round(px - e0, 1), round(-(py - n0), 1), sc, ry, pidx, kind])
                            seen_tree_grid.add((gx, gz))
                    side_i += 1
                    d += spacing

    if len(blvd_trees) > MAX_BLVD_TREES:
        step_keep = len(blvd_trees) / MAX_BLVD_TREES
        blvd_trees = [blvd_trees[int(i * step_keep)] for i in range(MAX_BLVD_TREES)]

    # 3. Tiered streetlight ribbons (0 = NH-48/motorway/trunk/links, 1 = primary/secondary arterials, 2 = tertiary collectors)
    lamp_caps = {0: MAX_TIER0_LAMPS, 1: MAX_TIER1_LAMPS, 2: MAX_TIER2_LAMPS}
    lamp_spacings = {0: 24.0, 1: 28.0, 2: 36.0}
    lamps_by_tier: dict[int, list[list]] = {0: [], 1: [], 2: []}
    seen_lamp_grid: dict[int, set[tuple[int, int]]] = {0: set(), 1: set(), 2: set()}

    for tier in (0, 1, 2):
        spacing = lamp_spacings[tier]
        for r_idx, (ls, w, is_elev) in enumerate(infra["tier_roads"][tier]):
            if ls.length < 16.0:
                continue
            clipped = ls.intersection(ring_box)
            segs = [clipped] if isinstance(clipped, LineString) else [g for g in getattr(clipped, "geoms", []) if isinstance(g, LineString)]
            for s_idx, seg in enumerate(segs):
                d = 8.0
                alt = 0
                while d < seg.length - 6.0:
                    pt0 = seg.interpolate(d)
                    pt1 = seg.interpolate(min(seg.length, d + 1.5))
                    tx, ty = pt1.x - pt0.x, pt1.y - pt0.y
                    tlen = math.hypot(tx, ty) or 1.0
                    # Three.js orientation along road tangent (X=E, Z=-N)
                    rot_y = round(math.atan2(tx, -ty), 2)
                    nx, ny = -ty / tlen, tx / tlen

                    if tier == 0:
                        # Opposing median/shoulder lamps for strong dual-carriageway NH-48 golden ribbon
                        off = 0.8 if not is_elev else (w / 2.0 - 0.6)
                        offsets = [off, -off] if not is_elev else [off]
                    elif tier == 1:
                        sgn = 1.0 if alt % 2 == 0 else -1.0
                        offsets = [sgn * (w / 2.0 + 0.85)]
                    else:
                        sgn = 1.0 if alt % 2 == 0 else -1.0
                        offsets = [sgn * (w / 2.0 + 0.65)]

                    for off in offsets:
                        px, py = pt0.x + nx * off, pt0.y + ny * off
                        dx, dz = px - e0, -(py - n0)
                        cell = (int(round(dx / 10.0)), int(round(dz / 10.0)))
                        if cell in seen_lamp_grid[tier]:
                            continue
                        pt = Point(px, py)
                        # Lamps sit on medians/shoulders: forbid hero, restricted & building interiors
                        if is_blocked(pt, check_road=False):
                            continue
                        elev_flag = 1 if is_elev else 0
                        # [dx, dz, rotY, roadTier, isElevated]
                        lamps_by_tier[tier].append([round(dx, 1), round(dz, 1), rot_y, tier, elev_flag])
                        seen_lamp_grid[tier].add(cell)
                    alt += 1
                    d += spacing

        cap = lamp_caps[tier]
        if len(lamps_by_tier[tier]) > cap:
            step_keep = len(lamps_by_tier[tier]) / cap
            lamps_by_tier[tier] = [lamps_by_tier[tier][int(i * step_keep)] for i in range(cap)]

    all_trees = park_trees + blvd_trees
    all_lamps = lamps_by_tier[0] + lamps_by_tier[1] + lamps_by_tier[2]

    payload = {
        "version": "1.0",
        "anchor_utm": [round(e0, 2), round(n0, 2)],
        "trees": all_trees,
        "lamps": all_lamps,
        "beacons": beacons,
    }
    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    raw_out = json.dumps(payload, separators=(",", ":"))
    OUT_JSON.write_text(raw_out, encoding="utf-8")

    print("=== ENV SCATTER SUMMARY ===")
    print(f"  Parks processed: {len(parks_sorted)} (total {total_park_area/1e4:.1f} ha, base_spacing={base_spacing:.1f}m)")
    print(f"  Trees:           {len(all_trees)} (park={len(park_trees)}, boulevard={len(blvd_trees)})")
    print(f"  Lamps:           {len(all_lamps)} (tier0={len(lamps_by_tier[0])}, tier1={len(lamps_by_tier[1])}, tier2={len(lamps_by_tier[2])})")
    print(f"  Beacons (>=45m): {len(beacons)}")
    print(f"  Rejections:      {rejected}")
    print(f"  Output:          {OUT_JSON} ({len(raw_out):,} bytes / {len(raw_out)/1024:.1f} KB)")


if __name__ == "__main__":
    main()
