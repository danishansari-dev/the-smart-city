"""Deterministic 3x3 Gurugram landmark matcher (`data/landmarks_3x3.json`).

Reads ONLY already-cached local ODbL/MIT files (`build/enriched/*.enriched.json`,
`data/cache/osm_infra_3x3.json`, `data/world_origin.json`) with zero network calls.
Never fabricates coordinates: out-of-ring candidates report `"in_ring": false`,
unmatched candidates report `"matched": false`, and hero-scene echoes are flagged
`"hero_echo": true, "show_sign": false` so duplicate signs never appear.

Usage:
  python scripts/match_landmarks_3x3.py
"""

from __future__ import annotations

import json
import math
from pathlib import Path

from pyproj import Transformer
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import nearest_points

ROOT = Path(__file__).resolve().parent.parent
WORLD_ORIGIN = ROOT / "data" / "world_origin.json"
ENRICHED_DIR = ROOT / "build" / "enriched"
INFRA_CACHE = ROOT / "data" / "cache" / "osm_infra_3x3.json"
OUT_JSON = ROOT / "data" / "landmarks_3x3.json"

RING_BOUNDS_UTM = (703000.0, 3153000.0, 706000.0, 3156000.0)  # E703..E705 x N3153..N3155

# Curated real-world Gurugram / DLF Cyber City landmark specifications
# Corporate Rapid Metro naming prefixes ended in 2019 — use clean official station names only!
CANDIDATES = [
    {
        "id": "dlf_epitome",
        "name": "DLF Epitome",
        "sign_text": "DLF EPITOME",
        "sign_subtext": "CYBER CITY · PHASE 3",
        "category": "office_tower",
        "match_type": "building_name_or_seed",
        "name_tokens": ["dlf epitome"],
        "seed_ll": (28.489863, 77.092469),
        "max_dist_m": 200.0,
        "min_area": 1000.0,
        "show_sign": True,
        "hero_echo": False,
        "accent_hex": "#e8c47a",
        "sign_size": [26.0, 3.8],
        "context_note": "Signature southern tower · DLF Cyber City Phase 2/3 corridor",
    },
    {
        "id": "building_14",
        "name": "Building 14",
        "sign_text": "BUILDING 14",
        "sign_subtext": "DLF CYBER CITY",
        "category": "office_tower",
        "match_type": "building_name_or_seed",
        "name_tokens": ["building 14"],
        "seed_ll": (28.4970, 77.0888),
        "max_dist_m": 400.0,
        "min_area": 2000.0,
        "show_sign": True,
        "hero_echo": False,
        "accent_hex": "#7dd3fc",
        "sign_size": [22.0, 3.6],
        "context_note": "Major glass office block overlooking NH-48 corridor",
    },
    {
        "id": "building_7a",
        "name": "Building 7A",
        "sign_text": "BUILDING 7A",
        "sign_subtext": "DLF CYBER CITY",
        "category": "office_tower",
        "match_type": "building_name_or_seed",
        "name_tokens": ["building 7a"],
        "seed_ll": (28.4945, 77.0880),
        "max_dist_m": 500.0,
        "min_area": 1000.0,
        "show_sign": True,
        "hero_echo": False,
        "accent_hex": "#93c5fd",
        "sign_size": [19.0, 3.2],
        "context_note": "Mid-rise corporate office building · DLF Cyber City",
    },
    {
        "id": "enkay_center",
        "name": "Enkay Center",
        "sign_text": "ENKAY CENTER",
        "sign_subtext": "UDYOG VIHAR · NH-48",
        "category": "office_tower",
        "match_type": "building_name_or_seed",
        "name_tokens": ["enkay center"],
        "seed_ll": (28.4985, 77.0870),
        "max_dist_m": 500.0,
        "min_area": 1000.0,
        "show_sign": True,
        "hero_echo": False,
        "accent_hex": "#cbd5e1",
        "sign_size": [20.0, 3.2],
        "context_note": "Corporate frontage office block along Udyog Vihar / NH-48",
    },
    {
        "id": "hsiidc_office",
        "name": "HSIIDC Office Gurgaon",
        "sign_text": "HSIIDC",
        "sign_subtext": "UDYOG VIHAR",
        "category": "civic_tower",
        "match_type": "building_name_or_seed",
        "name_tokens": ["hsiidc"],
        "seed_ll": (28.5005, 77.0865),
        "max_dist_m": 600.0,
        "min_area": 800.0,
        "show_sign": True,
        "hero_echo": False,
        "accent_hex": "#fbbf24",
        "sign_size": [18.0, 3.4],
        "context_note": "Civic & industrial development headquarters tower",
    },
    {
        "id": "ambience_mall",
        "name": "Ambience Mall",
        "sign_text": "AMBIENCE MALL",
        "sign_subtext": "NH-48 · GURUGRAM",
        "category": "retail_mall",
        "match_type": "building_name_or_seed",
        "name_tokens": ["ambience mall"],
        "seed_ll": (28.5043, 77.0965),
        "max_dist_m": 250.0,
        "min_area": 10000.0,
        "show_sign": True,
        "hero_echo": False,
        "accent_hex": "#f59e0b",
        "sign_size": [30.0, 4.4],
        "context_note": "6-floor destination mall beside Delhi–Gurugram Expressway (NH-48)",
    },
    {
        "id": "the_leela_ambience",
        "name": "The Leela Ambience",
        "sign_text": "THE LEELA AMBIENCE",
        "sign_subtext": "HOTEL & RESIDENCES",
        "category": "hospitality",
        "match_type": "building_name_only",
        "name_tokens": ["leela ambience", "the leela"],
        "seed_ll": (28.5042, 77.0970),
        "max_dist_m": 220.0,
        "min_area": 1500.0,
        "min_height": 18.0,
        "exclude_ids": ["ambience_mall"],
        "show_sign": False,
        "hero_echo": False,
        "accent_hex": "#f0d08a",
        "sign_size": [26.0, 3.8],
        "context_note": "Adjacent to Ambience Mall on NH-48 (footprint merged in cache — not mislabeled onto MLCP)",
    },
    {
        "id": "dlf_downtown_b2",
        "name": "DLF Downtown · Block 2",
        "sign_text": "DLF DOWNTOWN",
        "sign_subtext": "BLOCK 2 · NH-48",
        "category": "office_tower",
        "match_type": "building_name_only",
        "name_tokens": ["block 2 dlf downtwon", "block 2 dlf downtown"],
        "seed_ll": (28.5028, 77.0968),
        "max_dist_m": 400.0,
        "min_area": 2000.0,
        "show_sign": True,
        "hero_echo": False,
        "accent_hex": "#93c5fd",
        "sign_size": [22.0, 3.4],
        "context_note": "Grade-A commercial campus adjacent to Ambience Mall & NH-48",
    },
    {
        "id": "the_oberoi_gurgaon",
        "name": "The Oberoi, Gurgaon",
        "sign_text": "THE OBEROI",
        "sign_subtext": "GURUGRAM",
        "category": "hospitality",
        "match_type": "building_name_or_seed",
        "name_tokens": ["oberoi"],
        "seed_ll": (28.502203, 77.088190),
        "max_dist_m": 150.0,
        "min_area": 800.0,
        "min_height": 8.0,
        "show_sign": True,
        "hero_echo": False,
        "accent_hex": "#fcd34d",
        "sign_size": [20.0, 3.2],
        "context_note": "Hospitality landmark along Shankar Chowk Road",
    },
    {
        "id": "dlf_cyber_park",
        "name": "DLF Cyber Park",
        "sign_text": "DLF CYBER PARK",
        "sign_subtext": "SECTOR 20 · UDYOG VIHAR",
        "category": "office_tower",
        "match_type": "building_name_only",
        "name_tokens": ["dlf cyber park", "cyber park"],
        "seed_ll": (28.5008, 77.0899),
        "max_dist_m": 400.0,
        "min_area": 5000.0,
        "show_sign": True,
        "hero_echo": False,
        "accent_hex": "#34d399",
        "sign_size": [24.0, 3.6],
        "context_note": "Contemporary Grade-A office campus facing NH-48",
    },
    {
        "id": "metro_moulsari_avenue",
        "name": "Rapid Metro · Moulsari Avenue",
        "sign_text": "MOULSARI AVENUE",
        "sign_subtext": "RAPID METRO",
        "category": "transit_station",
        "match_type": "metro_snap",
        "seed_ll": (28.500697, 77.094600),
        "max_dist_m": 180.0,
        "show_sign": True,
        "hero_echo": False,
        "accent_hex": "#38bdf8",
        "sign_size": [14.5, 2.4],
        "context_note": "Rapid Metro Line 1 loop station · Ambience / Cyber City link",
    },
    {
        "id": "metro_belvedere_towers",
        "name": "Rapid Metro · Belvedere Towers",
        "sign_text": "BELVEDERE TOWERS",
        "sign_subtext": "RAPID METRO",
        "category": "transit_station",
        "match_type": "metro_snap",
        "seed_ll": (28.491664, 77.088139),
        "max_dist_m": 180.0,
        "show_sign": True,
        "hero_echo": False,
        "accent_hex": "#38bdf8",
        "sign_size": [14.5, 2.4],
        "context_note": "Rapid Metro Line 1 loop station · DLF Phase 2/3 corridor",
    },
    {
        "id": "metro_phase_3",
        "name": "Rapid Metro · Phase 3",
        "sign_text": "PHASE 3",
        "sign_subtext": "RAPID METRO",
        "category": "transit_station",
        "match_type": "metro_snap",
        "seed_ll": (28.493512, 77.093676),
        "max_dist_m": 180.0,
        "show_sign": True,
        "hero_echo": False,
        "accent_hex": "#38bdf8",
        "sign_size": [14.5, 2.4],
        "context_note": "Rapid Metro Line 1 loop station · DLF Phase 3",
    },
    {
        "id": "shankar_chowk_flyover",
        "name": "Shankar Chowk Flyover",
        "sign_text": "SHANKAR CHOWK",
        "sign_subtext": "NH-48 INTERCHANGE",
        "category": "flyover",
        "match_type": "flyover_snap",
        "seed_ll": (28.5035, 77.0890),
        "max_dist_m": 420.0,
        "show_sign": False,
        "hero_echo": False,
        "accent_hex": "#fb923c",
        "sign_size": [0.0, 0.0],
        "context_note": "Key NH-48 / MG Road / Cyber City elevated traffic interchange",
    },
    {
        "id": "metro_phase_2",
        "name": "Rapid Metro · Phase 2",
        "sign_text": "PHASE 2",
        "sign_subtext": "RAPID METRO",
        "category": "transit_station",
        "match_type": "metro_snap",
        "seed_ll": (28.487534, 77.092947),
        "max_dist_m": 180.0,
        "show_sign": True,
        "hero_echo": False,
        "accent_hex": "#38bdf8",
        "sign_size": [14.5, 2.4],
        "context_note": "Rapid Metro Line 1 loop station · DLF Phase 2 / MG Road link",
    },
    # Hero echoes — kept in registry for honest deduplication, NEVER double-signed!
    {
        "id": "echo_gateway_tower",
        "name": "DLF Gateway Tower (OSM echo)",
        "sign_text": "DLF GATEWAY TOWER",
        "sign_subtext": "",
        "category": "office_tower",
        "match_type": "building_name_only",
        "name_tokens": ["dlf gateway tower"],
        "seed_ll": (28.4960, 77.0885),
        "max_dist_m": 600.0,
        "min_area": 100.0,
        "show_sign": False,
        "hero_echo": True,
        "accent_hex": "#7dd3fc",
        "sign_size": [0.0, 0.0],
        "context_note": "Hand-built hero tower in cybercity.glb (no duplicate GIS sign)",
    },
    {
        "id": "echo_building_9b",
        "name": "Building 9B (OSM echo)",
        "sign_text": "BUILDING 9B",
        "sign_subtext": "",
        "category": "office_tower",
        "match_type": "building_name_only",
        "name_tokens": ["building 9b"],
        "seed_ll": (28.4930, 77.0910),
        "max_dist_m": 600.0,
        "min_area": 500.0,
        "show_sign": False,
        "hero_echo": True,
        "accent_hex": "#7dd3fc",
        "sign_size": [0.0, 0.0],
        "context_note": "Represented in hero Cyber City skyline (no duplicate GIS sign)",
    },
    {
        "id": "echo_infinity_tower",
        "name": "Infinity Tower (OSM echo)",
        "sign_text": "INFINITY TOWER",
        "sign_subtext": "",
        "category": "office_tower",
        "match_type": "building_name_only",
        "name_tokens": ["infinity tower"],
        "seed_ll": (28.4930, 77.0910),
        "max_dist_m": 800.0,
        "min_area": 500.0,
        "show_sign": False,
        "hero_echo": True,
        "accent_hex": "#7dd3fc",
        "sign_size": [0.0, 0.0],
        "context_note": "Represented in hero Cyber City skyline (no duplicate GIS sign)",
    },
]


def main() -> None:
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("--infra-cache", default=None, help="Optional OSM infra JSON path")
    args = ap.parse_args()
    infra_path = (ROOT / args.infra_cache) if args.infra_cache else INFRA_CACHE

    to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)
    to_ll = Transformer.from_crs("EPSG:32643", "EPSG:4326", always_xy=True)
    origin = json.loads(WORLD_ORIGIN.read_text(encoding="utf-8"))
    e0 = float(origin["primary_anchor"]["easting"])
    n0 = float(origin["primary_anchor"]["northing"])

    # Compute active ring bounds dynamically from enriched tiles so corridor expansions work cleanly
    es_b, ns_b = [], []
    # Load all enriched buildings with UTM centroids and footprints
    buildings = []
    for fp in sorted(ENRICHED_DIR.glob("*.enriched.json")):
        d = json.loads(fp.read_text(encoding="utf-8"))
        tid = d["tile_id"]
        et, nt = float(d["tile_origin_utm"][0]), float(d["tile_origin_utm"][1])
        ts = float(d.get("tile_size_m", 1000.0))
        es_b.extend([et, et + ts])
        ns_b.extend([nt, nt + ts])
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
            c = poly.centroid
            xs = [p[0] for p in pts]
            ys = [p[1] for p in pts]
            buildings.append({
                "tile_id": tid,
                "id": b["id"],
                "name": (b.get("name") or "").strip(),
                "height_m": float(b.get("height_m", 0.0)),
                "height_source": b.get("height_source", "unknown"),
                "area_m2": float(b.get("area_m2", poly.area)),
                "material_class": b.get("material_class", "concrete_commercial"),
                "exclude_hero": bool(b.get("exclude_hero", False)),
                "cx": c.x,
                "cy": c.y,
                "sx": max(xs) - min(xs),
                "sz": max(ys) - min(ys),
            })

    # Load major roads, flyovers, and metro viaduct polylines from OSM cache
    ring_bounds = (min(es_b), min(ns_b), max(es_b), max(ns_b)) if es_b else RING_BOUNDS_UTM
    infra_raw = json.loads(infra_path.read_text(encoding="utf-8"))
    major_lines: list[LineString] = []
    flyover_lines: list[LineString] = []
    metro_lines: list[LineString] = []
    for el in infra_raw.get("elements", []):
        if el.get("type") != "way":
            continue
        geom = el.get("geometry")
        if not geom or len(geom) < 2:
            continue
        tags = el.get("tags", {})
        pts = [to_utm.transform(p["lon"], p["lat"]) for p in geom]
        ls = LineString(pts)
        hw = tags.get("highway")
        rw = tags.get("railway")
        is_elev = tags.get("bridge") == "yes" or (
            str(tags.get("layer", "0")).lstrip("-").isdigit() and int(tags.get("layer", "0")) >= 1
        )
        if hw in ("motorway", "trunk", "primary", "secondary"):
            major_lines.append(ls)
            if is_elev:
                flyover_lines.append(ls)
        elif rw in ("light_rail", "monorail", "subway"):
            metro_lines.append(ls)

    def road_facing_yaw_deg(cx: float, cy: float) -> float:
        """Compute Y-rotation (deg) in Three.js frame (X=E, Z=-N) facing nearest major road."""
        pt = Point(cx, cy)
        best_d = math.inf
        best_vec = (0.0, -1.0)
        for ls in major_lines:
            d = ls.distance(pt)
            if d < best_d and d > 0.5:
                best_d = d
                _, p2 = nearest_points(pt, ls)
                best_vec = (p2.x - cx, -(p2.y - cy))  # Three.js (dx, dz)
        return round(math.degrees(math.atan2(best_vec[0], best_vec[1])), 1)

    def in_ring_utm(e: float, n: float) -> bool:
        return ring_bounds[0] <= e <= ring_bounds[2] and ring_bounds[1] <= n <= ring_bounds[3]

    def tile_id_for(e: float, n: float) -> str:
        return f"E{int(math.floor(e / 1000.0))}_N{int(math.floor(n / 1000.0))}"

    used_building_ids: dict[str, str] = {}
    results = []

    for c in CANDIDATES:
        se, sn = to_utm.transform(c["seed_ll"][1], c["seed_ll"][0])
        seed_in_ring = in_ring_utm(se, sn)
        mt = c["match_type"]

        rec = {
            "id": c["id"],
            "name": c["name"],
            "sign_text": c["sign_text"],
            "sign_subtext": c["sign_subtext"],
            "category": c["category"],
            "tile_id": tile_id_for(se, sn),
            "in_ring": seed_in_ring,
            "matched": False,
            "show_sign": False,
            "hero_echo": bool(c["hero_echo"]),
            "lat": round(c["seed_ll"][0], 6),
            "lon": round(c["seed_ll"][1], 6),
            "dx": round(se - e0, 1),
            "dz": round(-(sn - n0), 1),
            "footprint_size_xz": [20.0, 20.0],
            "height_m": 0.0,
            "height_source": "unmatched",
            "area_m2": 0.0,
            "sign_yaw_deg": 0.0,
            "sign_width_m": c["sign_size"][0],
            "sign_height_m": c["sign_size"][1],
            "accent_hex": c["accent_hex"],
            "context_note": c["context_note"],
            "fly_offset_m": [140, 72, 140],
        }

        if not seed_in_ring and mt != "building_name_only":
            rec["match_note"] = f"Outside 3x3 ring (N={sn:.1f} vs min {RING_BOUNDS_UTM[1]:.0f})"
            results.append(rec)
            continue

        if mt in ("building_name_or_seed", "building_name_only"):
            tokens = [t.lower() for t in c.get("name_tokens", [])]
            excl = {used_building_ids[k] for k in c.get("exclude_ids", []) if k in used_building_ids}
            # 1. Exact/substring name match first
            name_hits = [
                b for b in buildings
                if b["name"] and b["id"] not in excl
                and any(tok in b["name"].lower() for tok in tokens)
                and b["area_m2"] >= c.get("min_area", 0.0)
                and b["height_m"] >= c.get("min_height", 0.0)
            ]
            chosen = None
            if name_hits:
                name_hits.sort(key=lambda b: -b["area_m2"])
                chosen = name_hits[0]
                rec["match_note"] = f"exact_osm_name='{chosen['name']}'"
            elif mt == "building_name_or_seed":
                # 2. Seed proximity fallback strictly within max_dist_m
                prox = []
                for b in buildings:
                    if b["id"] in excl or b["exclude_hero"]:
                        continue
                    if b["area_m2"] < c.get("min_area", 0.0) or b["height_m"] < c.get("min_height", 0.0):
                        continue
                    dist = math.hypot(b["cx"] - se, b["cy"] - sn)
                    if dist <= c["max_dist_m"]:
                        prox.append((dist, b))
                if prox:
                    prox.sort(key=lambda x: x[0])
                    chosen = prox[0][1]
                    rec["match_note"] = f"seed_proximity={prox[0][0]:.1f}m (unnamed={chosen['name'] or 'yes'})"

            if chosen:
                used_building_ids[c["id"]] = chosen["id"]
                lon, lat = to_ll.transform(chosen["cx"], chosen["cy"])
                rec["matched"] = True
                rec["in_ring"] = in_ring_utm(chosen["cx"], chosen["cy"])
                rec["tile_id"] = chosen["tile_id"]
                rec["lat"] = round(lat, 6)
                rec["lon"] = round(lon, 6)
                rec["dx"] = round(chosen["cx"] - e0, 1)
                rec["dz"] = round(-(chosen["cy"] - n0), 1)
                rec["footprint_size_xz"] = [round(chosen["sx"], 1), round(chosen["sz"], 1)]
                rec["height_m"] = round(chosen["height_m"], 1)
                rec["height_source"] = chosen["height_source"]
                rec["area_m2"] = round(chosen["area_m2"], 1)
                # Mirror build_tile_glb.py stepped crown (+3.2m) & penthouse (+2.8m) heights so rooftop signs clear both!
                mcls = chosen.get("material_class", "concrete_commercial")
                crown_h = 3.2 if (mcls == "glass_office" and chosen["height_m"] >= 36.0 and chosen["area_m2"] >= 500.0) else 0.0
                ph_h = 2.8 if (mcls == "glass_office" or (chosen["height_m"] >= 24.0 and chosen["area_m2"] >= 400.0)) else 0.0
                rec["sign_base_y"] = round(chosen["height_m"] + crown_h + ph_h + 0.4, 1)
                rec["strut_base_y"] = round(chosen["height_m"] + crown_h, 1)
                rec["sign_yaw_deg"] = road_facing_yaw_deg(chosen["cx"], chosen["cy"])
                rec["show_sign"] = bool(c["show_sign"]) and not bool(c["hero_echo"])
                h_fly = max(55.0, chosen["height_m"] + 42.0)
                yaw_r = math.radians(rec["sign_yaw_deg"])
                rec["fly_offset_m"] = [round(math.sin(yaw_r) * 145, 1), round(h_fly, 1), round(math.cos(yaw_r) * 145, 1)]

        elif mt == "metro_snap":
            pt = Point(se, sn)
            best_d = math.inf
            best_p = None
            for ls in metro_lines:
                d = ls.distance(pt)
                if d < best_d:
                    best_d = d
                    _, p2 = nearest_points(pt, ls)
                    best_p = p2
            if best_p is not None and best_d <= c["max_dist_m"] and in_ring_utm(best_p.x, best_p.y):
                lon, lat = to_ll.transform(best_p.x, best_p.y)
                rec["matched"] = True
                rec["in_ring"] = True
                rec["tile_id"] = tile_id_for(best_p.x, best_p.y)
                rec["lat"] = round(lat, 6)
                rec["lon"] = round(lon, 6)
                rec["dx"] = round(best_p.x - e0, 1)
                rec["dz"] = round(-(best_p.y - n0), 1)
                rec["footprint_size_xz"] = [28.0, 14.0]
                rec["height_m"] = 10.6
                rec["height_source"] = "viaduct:matched"
                rec["sign_base_y"] = 10.6
                rec["strut_base_y"] = 9.75
                rec["area_m2"] = 392.0
                rec["sign_yaw_deg"] = road_facing_yaw_deg(best_p.x, best_p.y)
                rec["show_sign"] = bool(c["show_sign"])
                # Approach perpendicular to the station signboard so 'M <STATION>' always faces the player!
                yr = math.radians(rec["sign_yaw_deg"])
                rec["fly_offset_m"] = [round(math.sin(yr) * 78.0, 1), 36.0, round(math.cos(yr) * 78.0, 1)]
                rec["match_note"] = f"metro_viaduct_snap={best_d:.1f}m"

        elif mt == "flyover_snap":
            pt = Point(se, sn)
            best_d = math.inf
            best_p = None
            for ls in flyover_lines:
                d = ls.distance(pt)
                if d < best_d:
                    best_d = d
                    _, p2 = nearest_points(pt, ls)
                    best_p = p2
            if best_p is not None and best_d <= c["max_dist_m"] and in_ring_utm(best_p.x, best_p.y):
                lon, lat = to_ll.transform(best_p.x, best_p.y)
                rec["matched"] = True
                rec["in_ring"] = True
                rec["tile_id"] = tile_id_for(best_p.x, best_p.y)
                rec["lat"] = round(lat, 6)
                rec["lon"] = round(lon, 6)
                rec["dx"] = round(best_p.x - e0, 1)
                rec["dz"] = round(-(best_p.y - n0), 1)
                rec["footprint_size_xz"] = [55.0, 32.0]
                rec["height_m"] = 6.5
                rec["height_source"] = "osm:flyover"
                rec["area_m2"] = 0.0
                rec["sign_yaw_deg"] = road_facing_yaw_deg(best_p.x, best_p.y)
                rec["show_sign"] = False
                rec["fly_offset_m"] = [130.0, 68.0, 130.0]
                rec["match_note"] = f"flyover_snap={best_d:.1f}m"
        if not rec["matched"] and mt == "building_name_only":
            rec["match_note"] = "no_distinct_named_footprint_in_cache"

        results.append(rec)

    payload = {
        "version": "1.0",
        "anchor_utm": [round(e0, 2), round(n0, 2)],
        "attribution": "ODbL 1.0: OpenStreetMap contributors · Overture Maps Foundation · Google Open Buildings 2.5D (2023)",
        "landmarks": results,
    }
    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    OUT_JSON.write_text(json.dumps(payload, indent=2), encoding="utf-8")

    print("=== 3x3 LANDMARK MATCH SUMMARY ===")
    print(f"{'ID':24s} {'Tile':10s} {'InRing':6s} {'Match':5s} {'Sign':5s} {'H(m)':6s} {'Source':18s} Note")
    for r in results:
        print(
            f"{r['id']:24s} {r['tile_id']:10s} {str(r['in_ring']):6s} {str(r['matched']):5s} "
            f"{str(r['show_sign']):5s} {r['height_m']:6.1f} {r['height_source']:18s} {r.get('match_note','')}"
        )
    signed = sum(1 for r in results if r["show_sign"])
    matched = sum(1 for r in results if r["matched"] and not r["hero_echo"])
    print(f"\nSaved {OUT_JSON} | active_matched={matched} | rooftop_signs={signed}")


if __name__ == "__main__":
    main()
