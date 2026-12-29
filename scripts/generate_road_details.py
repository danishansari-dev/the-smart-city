"""Generate compact ring-wide road markings, intersections & gantry manifest (`tiles/road_details.json`).

Uses ONLY cached real OpenStreetMap ways (`data/cache/osm_infra_3x4.json`) + `data/world_origin.json`
+ `data/hero_exclusion_mask.geojson` with zero external calls or billing:
  - `markings`: simplified road-aligned lane polylines (tier 0=motorway/trunk, 1=primary/secondary,
    2=tertiary) with real OSM `lanes` count and width so WebGL2 renders crisp fwidth-antialiased
    dashed lane dividers, solid edge lines, and center medians across ALL 12 km² (+1 draw call!).
  - `signals`: real road intersection nodes shared by >=2 major/arterial ways (cap 140) for
    animated red/amber/green InstancedMesh traffic lights (+3 draw calls!).
  - `crosswalks`: zebra crossings placed at signalized approaches (cap 220, +1 draw call!).
  - `gantries`: green NH-48 / MG Road overhead sign gantries spaced along motorway/trunk (cap 28, +2 calls!).

All coordinates are anchor-relative Three.js frame (`gisRoot` local: dx = E - E0, dz = -(N - N0)).
"""

from __future__ import annotations

import json
import math
from collections import defaultdict
from pathlib import Path

from pyproj import Transformer
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box, shape

ROOT = Path(__file__).resolve().parent.parent
WORLD_ORIGIN = ROOT / "data" / "world_origin.json"
HERO_MASK = ROOT / "data" / "hero_exclusion_mask.geojson"
INFRA_CACHE = ROOT / "data" / "cache" / "osm_infra_3x4.json"
OUT_JSON = ROOT / "tiles" / "road_details.json"

RING_BOUNDS_UTM = (703000.0, 3152000.0, 706000.0, 3156000.0)  # E703..E705 x N3152..N3155 (12 km²)

TIER_WIDTHS = {
    "motorway": (0, 22.0, 4),
    "trunk": (0, 18.0, 3),
    "primary": (1, 14.0, 3),
    "secondary": (1, 10.0, 2),
    "tertiary": (2, 7.5, 2),
}


def load_hero_mask(to_utm: Transformer) -> list[Polygon]:
    fc = json.loads(HERO_MASK.read_text(encoding="utf-8"))
    polys: list[Polygon] = []
    for feat in fc.get("features", []):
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


def parse_lanes(tag_val: str | None, default_lanes: int) -> int:
    if not tag_val:
        return default_lanes
    digits = "".join(ch for ch in str(tag_val).split(";")[0] if ch.isdigit())
    if not digits:
        return default_lanes
    return max(1, min(6, int(digits)))


def main() -> int:
    wo = json.loads(WORLD_ORIGIN.read_text(encoding="utf-8"))
    e0 = float(wo["primary_anchor"]["easting"])
    n0 = float(wo["primary_anchor"]["northing"])
    epsg = int(wo.get("epsg", 32643))
    to_utm = Transformer.from_crs("EPSG:4326", f"EPSG:{epsg}", always_xy=True)

    hero_polys = load_hero_mask(to_utm)
    in_hero = lambda x, y: any(hp.contains(Point(x, y)) for hp in hero_polys)
    ring_box = box(*RING_BOUNDS_UTM)

    raw = json.loads(INFRA_CACHE.read_text(encoding="utf-8"))
    elements = raw.get("elements", [])

    # Track OSM node -> list of (way_idx, tier, is_elev, utm_xy, tangent_xy)
    node_uses: dict[int, list[tuple[int, int, bool, float, float, float, float]]] = defaultdict(list)
    markings: list[dict] = []
    gantries: list[list[float]] = []

    way_counter = 0
    for el in elements:
        if el.get("type") != "way":
            continue
        tags = el.get("tags", {})
        hw = tags.get("highway")
        if hw not in TIER_WIDTHS:
            continue
        geom = el.get("geometry")
        nodes = el.get("nodes")
        if not geom or len(geom) < 2:
            continue
        tier, width_m, def_lanes = TIER_WIDTHS[hw]
        lanes = parse_lanes(tags.get("lanes"), def_lanes)
        is_elev = tags.get("bridge") == "yes" or (
            str(tags.get("layer", "0")).lstrip("-").isdigit() and int(tags.get("layer", "0")) >= 1
        )
        oneway = tags.get("oneway") in ("yes", "1", "true")
        pts_utm = [to_utm.transform(p["lon"], p["lat"]) for p in geom]
        ls = LineString(pts_utm)
        if not ls.intersects(ring_box):
            continue

        # Record node sharing for real intersection detection (ground-level only)
        if nodes and len(nodes) == len(pts_utm) and not is_elev:
            for ni, nid in enumerate(nodes):
                x, y = pts_utm[ni]
                if not ring_box.contains(Point(x, y)) or in_hero(x, y):
                    continue
                x_prev, y_prev = pts_utm[max(0, ni - 1)]
                x_next, y_next = pts_utm[min(len(pts_utm) - 1, ni + 1)]
                tx, ty = x_next - x_prev, y_next - y_prev
                tl = math.hypot(tx, ty)
                if tl > 0.1:
                    node_uses[nid].append((way_counter, tier, is_elev, x, y, tx / tl, ty / tl))

        # Clip polyline cleanly to 12 km² ring & simplify slightly for tiny JSON
        clipped = ls.intersection(ring_box)
        segs = (
            [clipped]
            if isinstance(clipped, LineString)
            else [g for g in getattr(clipped, "geoms", []) if isinstance(g, LineString)]
        )
        for seg in segs:
            if seg.length < 18.0:
                continue
            s_seg = seg.simplify(0.8, preserve_topology=True)
            coords = list(s_seg.coords)
            if len(coords) < 2:
                continue
            # Split out hero exclusion box interior so hero NH-48 markings aren't double-drawn
            run: list[tuple[float, float]] = []
            def flush_run(rpts: list[tuple[float, float]]) -> None:
                if len(rpts) < 2:
                    return
                rlen = LineString(rpts).length
                if rlen < 16.0:
                    return
                flat: list[float] = []
                for rx, ry in rpts:
                    flat.append(round(rx - e0, 1))
                    flat.append(round(-(ry - n0), 1))
                markings.append({
                    "t": tier,
                    "w": width_m,
                    "l": lanes,
                    "o": 1 if oneway else 0,
                    "e": 1 if is_elev else 0,
                    "p": flat,
                })

            for rx, ry in coords:
                if in_hero(rx, ry):
                    flush_run(run)
                    run = []
                else:
                    run.append((rx, ry))
            flush_run(run)

            # Place NH-48 / MG Road overhead sign gantries every ~380 m (oneway >= 2 lanes, ground or elev)
            if tier == 0 and seg.length >= 160.0 and len(gantries) < 28:
                d = 120.0
                while d < seg.length - 80.0 and len(gantries) < 28:
                    pt = seg.interpolate(d)
                    if not in_hero(pt.x, pt.y):
                        p2 = seg.interpolate(min(seg.length, d + 4.0))
                        dx = p2.x - pt.x
                        dz = -(p2.y - pt.y)
                        yaw = math.atan2(dx, dz)
                        # Enforce min 190m spacing between gantries
                        lx, lz = pt.x - e0, -(pt.y - n0)
                        if all(math.hypot(lx - g[0], lz - g[1]) > 190.0 for g in gantries):
                            gantries.append([round(lx, 1), round(lz, 1), round(yaw, 3), round(width_m, 1), 1 if is_elev else 0])
                    d += 380.0

        way_counter += 1

    # Detect real signalized intersections (shared node across >= 2 distinct ways, with at least one tier <= 1)
    signals: list[list[float]] = []
    crosswalks: list[list[float]] = []
    for nid, uses in node_uses.items():
        distinct_ways = {u[0] for u in uses}
        if len(distinct_ways) < 2:
            continue
        min_tier = min(u[1] for u in uses)
        if min_tier > 1:
            continue
        _, _, _, x, y, tx, ty = uses[0]
        lx, lz = x - e0, -(y - n0)
        # Keep intersections comfortably separated (>= 65m) to avoid signal clutter
        if any(math.hypot(lx - s[0], lz - s[1]) < 65.0 for s in signals):
            continue
        # Convert tangent into Three.js XZ frame
        t3x, t3z = tx, -ty
        yaw = math.atan2(t3x, t3z)
        # Offset signal pole onto roadside curb (+6.5m perpendicular)
        nx, nz = -t3z, t3x
        signals.append([round(lx + nx * 6.8, 1), round(lz + nz * 6.8, 1), round(yaw, 3), len(signals) % 2])
        # Place paired zebra crosswalk strips slightly ahead & behind the intersection center
        if len(crosswalks) < 220:
            crosswalks.append([round(lx + t3x * 7.2, 1), round(lz + t3z * 7.2, 1), round(yaw, 3), round(12.0 if min_tier == 0 else 9.0, 1)])
        if len(signals) >= 140:
            break

    out = {
        "schema": "road_details_v1",
        "bounds_utm": list(RING_BOUNDS_UTM),
        "counts": {
            "markings": len(markings),
            "signals": len(signals),
            "crosswalks": len(crosswalks),
            "gantries": len(gantries),
        },
        "markings": markings,
        "signals": signals,
        "crosswalks": crosswalks,
        "gantries": gantries,
    }
    OUT_JSON.write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
    size_kb = OUT_JSON.stat().st_size / 1024.0
    print(f"[road_details] Wrote {OUT_JSON} ({size_kb:.1f} KB) | {out['counts']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
