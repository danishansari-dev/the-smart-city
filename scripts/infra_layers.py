"""Process cached OpenStreetMap infrastructure into zero-Z-fighting per-tile layers.

Splits roads into major/minor ground polygons + elevated flyovers, extracts Rapid Metro
viaducts matching hero Metro_Deck Y=[8.15..9.75], extracts green parks, clips cleanly
to each 1 km x 1 km tile box, subtracts hero exclusion mask, unions per class to remove
coplanar T-junction overlap, and computes concrete pier centers spaced every 32 m.
"""

from __future__ import annotations

import json
from pathlib import Path

from pyproj import Transformer
from shapely.geometry import LineString, MultiPolygon, Polygon, box
from shapely.geometry.polygon import orient
from shapely.ops import unary_union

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


def _extract_polys(geom, min_area: float = 12.0) -> list[Polygon]:
    if geom is None or geom.is_empty:
        return []
    out: list[Polygon] = []
    if isinstance(geom, Polygon):
        cands = [geom]
    elif isinstance(geom, MultiPolygon):
        cands = list(geom.geoms)
    elif hasattr(geom, "geoms"):
        cands = []
        for g in geom.geoms:
            if isinstance(g, Polygon):
                cands.append(g)
            elif isinstance(g, MultiPolygon):
                cands.extend(list(g.geoms))
    else:
        return []
    for p in cands:
        if not p.is_valid:
            p = p.buffer(0)
        if isinstance(p, Polygon) and p.area >= min_area:
            out.append(orient(p.simplify(0.25, preserve_topology=True), sign=1.0))
        elif isinstance(p, MultiPolygon):
            for s in p.geoms:
                if s.area >= min_area:
                    out.append(orient(s.simplify(0.25, preserve_topology=True), sign=1.0))
    return out


def _poly_to_local(poly: Polygon, et: float, nt: float) -> dict | None:
    if poly.area < 12.0 or len(poly.exterior.coords) < 4:
        return None
    ext = [[round(x - et, 2), round(y - nt, 2)] for x, y in poly.exterior.coords[:-1]]
    holes = [[[round(x - et, 2), round(y - nt, 2)] for x, y in r.coords[:-1]] for r in poly.interiors if len(r.coords) >= 4]
    return {"exterior_xy": ext, "holes_xy": holes}


def load_infra_geoms(infra_path: Path, to_utm: Transformer) -> dict:
    """Parse cached osm_infra_3x3.json into buffered UTM shapely geometries + centerlines."""
    raw = json.loads(infra_path.read_text(encoding="utf-8"))
    maj_bufs, min_bufs, park_polys = [], [], []
    fly_bufs, fly_lines = [], []
    metro_bufs, metro_lines = [], []

    for el in raw.get("elements", []):
        if el.get("type") != "way":
            continue
        geom = el.get("geometry")
        if not geom or len(geom) < 2:
            continue
        tags = el.get("tags", {})
        pts = [to_utm.transform(p["lon"], p["lat"]) for p in geom]

        hw = tags.get("highway")
        rw = tags.get("railway")
        is_elev = tags.get("bridge") == "yes" or (
            str(tags.get("layer", "0")).lstrip("-").isdigit() and int(tags.get("layer", "0")) >= 1
        )

        if hw in MAJOR_WIDTHS or hw in MINOR_WIDTHS:
            ls = LineString(pts)
            w = MAJOR_WIDTHS.get(hw) or MINOR_WIDTHS.get(hw, 6.0)
            buf = ls.buffer(w / 2.0, cap_style=2, join_style=2)
            if is_elev and hw in MAJOR_WIDTHS:
                fly_bufs.append(buf)
                fly_lines.append(ls)
            elif hw in MAJOR_WIDTHS:
                maj_bufs.append(buf)
            else:
                min_bufs.append(buf)
        elif rw in ("light_rail", "monorail", "subway"):
            ls = LineString(pts)
            metro_bufs.append(ls.buffer(9.5 / 2.0, cap_style=2, join_style=2))
            metro_lines.append(ls)
        elif tags.get("leisure") or tags.get("landuse") or tags.get("natural"):
            if len(pts) >= 4:
                if pts[0] != pts[-1]:
                    pts.append(pts[0])
                p = Polygon(pts)
                if not p.is_valid:
                    p = p.buffer(0)
                if not p.is_empty and p.area >= 40.0:
                    park_polys.append(p)

    return {
        "major_union": unary_union(maj_bufs) if maj_bufs else None,
        "minor_union": unary_union(min_bufs) if min_bufs else None,
        "parks_union": unary_union(park_polys) if park_polys else None,
        "fly_union": unary_union(fly_bufs) if fly_bufs else None,
        "fly_lines": fly_lines,
        "metro_union": unary_union(metro_bufs) if metro_bufs else None,
        "metro_lines": metro_lines,
    }


def _sample_piers(lines: list[LineString], tile_box: Polygon, hero_mask: Polygon, et: float, nt: float, spacing: float = 32.0) -> list[list[float]]:
    piers = []
    for ls in lines:
        clipped = ls.intersection(tile_box)
        if clipped.is_empty:
            continue
        segs = [clipped] if isinstance(clipped, LineString) else [g for g in getattr(clipped, "geoms", []) if isinstance(g, LineString)]
        for seg in segs:
            if seg.length < 6.0:
                continue
            d = 10.0
            while d < seg.length - 4.0:
                pt = seg.interpolate(d)
                if not hero_mask.contains(pt):
                    piers.append([round(pt.x - et, 2), round(pt.y - nt, 2)])
                d += spacing
    return piers


def clip_infra_for_tile(infra: dict, et: float, nt: float, tile_size: float, hero_mask: Polygon) -> dict:
    """Clip, hero-subtract, and hierarchically difference all ground & elevated layers for one tile."""
    tbox = box(et, nt, et + tile_size, nt + tile_size)

    def clip_clean(g):
        if g is None or g.is_empty:
            return None
        c = g.intersection(tbox)
        if c.is_empty:
            return None
        return c.difference(hero_mask)

    maj = clip_clean(infra["major_union"])
    min_r = clip_clean(infra["minor_union"])
    if min_r is not None and maj is not None and not maj.is_empty:
        min_r = min_r.difference(maj)
    parks = clip_clean(infra["parks_union"])
    if parks is not None:
        all_r = unary_union([g for g in (maj, min_r) if g is not None and not g.is_empty])
        if not all_r.is_empty:
            parks = parks.difference(all_r)
    fly = clip_clean(infra["fly_union"])
    metro = clip_clean(infra["metro_union"])

    def pack(g, min_area=12.0):
        out = []
        for p in _extract_polys(g, min_area=min_area):
            d = _poly_to_local(p, et, nt)
            if d:
                out.append(d)
        return out

    return {
        "major_roads": pack(maj, 15.0),
        "minor_roads": pack(min_r, 15.0),
        "parks": pack(parks, 40.0),
        "flyovers": pack(fly, 20.0),
        "flyover_piers": _sample_piers(infra["fly_lines"], tbox, hero_mask, et, nt, 32.0),
        "metro_viaduct": pack(metro, 20.0),
        "metro_piers": _sample_piers(infra["metro_lines"], tbox, hero_mask, et, nt, 32.0),
    }
