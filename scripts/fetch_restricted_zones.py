"""Build data/restricted_zones.geojson from public OpenStreetMap military/airside boundaries.

Buffers boundaries cleanly by 120 m in EPSG:32643 (UTM 43N) to guard India's
2021 Geospatial Guidelines across the Delhi-Gurugram (NCR) corridor.
"""

from __future__ import annotations

import json
import urllib.parse
import urllib.request
from pathlib import Path

from pyproj import Transformer
from shapely.geometry import Polygon, mapping
from shapely.ops import transform, unary_union

ROOT = Path(__file__).resolve().parent.parent
OUT_PATH = ROOT / "data" / "restricted_zones.geojson"

to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True).transform
to_wgs = Transformer.from_crs("EPSG:32643", "EPSG:4326", always_xy=True).transform


def fetch_osm(query: str) -> list[dict]:
    payload = urllib.parse.urlencode({"data": query}).encode("utf-8")
    for ep in ("https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"):
        try:
            req = urllib.request.Request(ep, data=payload, headers={"User-Agent": "TheSmartCityExplorer/1.0"})
            data = json.loads(urllib.request.urlopen(req, timeout=35).read().decode("utf-8"))
            return data.get("elements", [])
        except Exception as exc:
            print(f"[warn] Overpass {ep} failed: {exc}")
    return []


def geom_from_elements(elems: list[dict], keywords: tuple[str, ...]) -> Polygon | None:
    polys = []
    for el in elems:
        nm = (el.get("tags", {}).get("name") or "").lower()
        if keywords and not any(k in nm for k in keywords):
            continue
        geom = el.get("geometry")
        if geom and len(geom) >= 4:
            coords = [(p["lon"], p["lat"]) for p in geom]
            if coords[0] != coords[-1]:
                coords.append(coords[0])
            p = Polygon(coords)
            if not p.is_valid:
                p = p.buffer(0)
            if not p.is_empty and p.area > 0:
                polys.append(p)
        elif el.get("type") == "relation" and "members" in el:
            for mem in el["members"]:
                if mem.get("role") == "outer" and mem.get("geometry") and len(mem["geometry"]) >= 4:
                    coords = [(p["lon"], p["lat"]) for p in mem["geometry"]]
                    if coords[0] != coords[-1]:
                        coords.append(coords[0])
                    p = Polygon(coords)
                    if not p.is_valid:
                        p = p.buffer(0)
                    if not p.is_empty and p.area > 0:
                        polys.append(p)
    if not polys:
        return None
    merged = unary_union(polys)
    return merged.convex_hull if merged.geom_type != "Polygon" else merged


def buffer_wgs(poly_wgs: Polygon, buffer_m: float = 120.0) -> Polygon:
    u = transform(to_utm, poly_wgs).buffer(buffer_m).simplify(15.0, preserve_topology=True)
    if u.geom_type != "Polygon":
        u = u.convex_hull
    return transform(to_wgs, u)


def rect_wgs(w: float, s: float, e: float, n: float) -> Polygon:
    return Polygon([(w, s), (e, s), (e, n), (w, n), (w, s)])


def main() -> int:
    q = (
        '[out:json][timeout:30];('
        'way["landuse"="military"](28.45,76.98,28.64,77.26);'
        'relation["landuse"="military"](28.45,76.98,28.64,77.26);'
        'way["aeroway"="aerodrome"](28.53,77.06,28.59,77.15);'
        'relation["aeroway"="aerodrome"](28.53,77.06,28.59,77.15);'
        ');out geom;'
    )
    elems = fetch_osm(q)
    print(f"Fetched {len(elems)} OSM military/aerodrome elements")
    for el in elems:
        nm = el.get("tags", {}).get("name")
        if nm:
            print("  OSM:", el.get("type"), el.get("tags", {}).get("landuse") or el.get("tags", {}).get("aeroway"), "|", nm)

    # Known public fallback envelopes strictly used if OSM misses named relation
    specs = [
        (
            "gurugram_iaf_ammunition_depot",
            "Indian Air Force Ammunition Depot (Gurugram)",
            "military",
            "exclude_tile",
            ("ammunition depot",),
            (77.022, 28.478, 77.052, 28.498),
            "OSM landuse=military + 120m buffer (fallback envelope)",
        ),
        (
            "delhi_cantonment",
            "Delhi Cantonment Military Zone",
            "military",
            "exclude_tile",
            ("cantonment", "delhi cantt", "cantt"),
            (77.095, 28.562, 77.158, 28.615),
            "OSM landuse=military + 120m buffer (fallback envelope)",
        ),
        (
            "igi_afs_palam_airside",
            "Air Force Station Palam & IGI Airside Perimeter",
            "aviation_military",
            "exclude_tile",
            ("palam afs", "indira gandhi international airport"),
            (77.072, 28.545, 77.125, 28.578),
            "OSM aeroway=aerodrome/military + 120m buffer (fallback envelope)",
        ),
        (
            "lutyens_high_security",
            "Lutyens High-Security Core (Rashtrapati Bhavan / Parliament)",
            "government_security",
            "mask_footprints",
            ("president's bodyguard", "parliament"),
            (77.194, 28.609, 77.213, 28.622),
            "Public security perimeter + 120m buffer (review required)",
        ),
    ]

    features = []
    for zid, name, cat, policy, kws, fallback_bbox, src_note in specs:
        matched = geom_from_elements(elems, kws) if elems else None
        # Only trust OSM match if it falls near the expected bbox (avoid unrelated namesake hits)
        fb = rect_wgs(*fallback_bbox)
        if matched is not None and matched.intersects(fb.buffer(0.03)):
            poly = buffer_wgs(matched, 120.0)
            used_source = "OpenStreetMap (ODbL) + 120m UTM buffer"
        else:
            poly = buffer_wgs(fb, 120.0)
            used_source = src_note
        assert poly.is_valid and not poly.is_empty, f"Invalid polygon for {zid}"
        u_area_km2 = transform(to_utm, poly).area / 1e6
        features.append({
            "type": "Feature",
            "properties": {
                "id": zid,
                "name": name,
                "category": cat,
                "policy": policy,
                "buffer_m": 120,
                "area_km2": round(u_area_km2, 2),
                "source": used_source,
            },
            "geometry": mapping(poly),
        })
        print(f"  ZONE {zid:32s} | policy={policy:15s} | valid={poly.is_valid} | area={u_area_km2:5.2f} km² | {used_source}")

    fc = {
        "type": "FeatureCollection",
        "name": "delhi_ncr_restricted_zones",
        "crs": {"type": "name", "properties": {"name": "urn:ogc:def:crs:OGC:1.3:CRS84"}},
        "features": features,
    }
    OUT_PATH.write_text(json.dumps(fc, indent=2), encoding="utf-8")
    print(f"Saved {OUT_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
