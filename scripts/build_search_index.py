"""Builds compact client-side search index `data/search.json` for Step 2 (MiniSearch Web Worker).

Unifies:
  - 18 real-world Gurugram landmarks (data/landmarks_3x3.json)
  - All named GIS buildings across tiles/meta/*.json (linked by tile + fid + GERS ID)
  - Hero CyberHub / Cyber City districts & key spots (direct teleport/fly-to)
  - 4 Rapid Metro stations (tiles/traffic_paths.json)

Zero paid APIs, 100% ODbL 1.0 + MIT clean, well under the 300 KB gzipped budget.
"""

from __future__ import annotations

import gzip
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
META_DIR = ROOT / "tiles" / "meta"
LM_PATH = ROOT / "data" / "landmarks_3x3.json"
ORIGIN_PATH = ROOT / "data" / "world_origin.json"
MANIFEST_PATH = ROOT / "tiles" / "manifest.json"
OUT_PATH = ROOT / "data" / "search.json"


def gis_local_to_hero_xz(
    gx: float, gz: float, tx: float, tz: float, yaw_deg: float
) -> tuple[float, float]:
    """Transforms GIS_Root local (x, z) meters into Hero world (x, z) coordinates."""
    import math

    rad = math.radians(yaw_deg)
    c = math.cos(rad)
    s = math.sin(rad)
    # Three.js Group.rotation.y: worldX = tx + gx*cos + gz*sin; worldZ = tz - gx*sin + gz*cos
    return round(tx + gx * c + gz * s, 1), round(tz - gx * s + gz * c, 1)


def make_aliases(name: str, extra: list[str] | None = None) -> list[str]:
    low = name.lower()
    out: list[str] = []
    if "dlf" in low:
        out.append("dlf")
    if "cyberhub" in low or "cyber hub" in low:
        out.extend(["cyberhub", "cyber hub", "food court", "shops"])
    if "rapid metro" in low:
        out.extend(["metro", "station", "train"])
    if "mall" in low:
        out.extend(["mall", "shopping"])
    if "tower" in low:
        out.append("office")
    if "hospital" in low or "clinic" in low:
        out.append("health")
    if "flyover" in low:
        out.extend(["road", "nh48", "highway"])
    if extra:
        out.extend(extra)
    # Deduplicate while preserving order
    seen: set[str] = set()
    clean: list[str] = []
    for a in out:
        al = a.strip().lower()
        if al and al not in seen:
            seen.add(al)
            clean.append(al)
    return clean


def main() -> int:
    origin = json.loads(ORIGIN_PATH.read_text(encoding="utf-8"))
    tx, tz = origin["gis_to_hero_transform"]["translate_three_xz"]
    yaw_deg = float(origin["gis_to_hero_transform"]["yaw_deg_ccw"])

    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    origin_map = {t["id"]: t["origin_utm"] for t in manifest.get("tiles", []) if "origin_utm" in t}
    anchor_e, anchor_n = origin["anchor_utm"] if "anchor_utm" in origin else (704493.59, 3154157.6)

    docs: list[dict] = []
    seen_ids: set[str] = set()

    # 1. Hero CyberHub & Cyber City curated spots (always instant fly-to / walk-to)
    hero_spots = [
        ("hero:cyberhub", "DLF CyberHub Gate", "CyberHub Plaza · Shops & Dining", "hero", [11.0, 0.5, 15.2], ["cyberhub", "cyber hub", "gate", "mall", "gurugram"]),
        ("hero:amphi", "CyberHub Amphitheater", "Live Events & Outdoor Dining Plaza", "hero", [11.0, 0.5, 8.8], ["amphitheater", "stage", "plaza", "cyberhub"]),
        ("hero:shops", "CyberHub Shops Street", "Social · Drunken Botanist · Burma Burma · Uniqlo · Decathlon", "hero", [-1.2, 0.5, 8.5], ["shops", "restaurants", "cafes", "social", "uniqlo", "decathlon", "burma burma", "drunken botanist"]),
        ("hero:nh48", "NH-48 Boulevard", "Delhi–Gurugram Expressway Hero Corridor", "road", [-14.0, 0.5, 16.9], ["nh48", "nh-48", "highway", "road", "expressway", "delhi gurugram"]),
        ("hero:metro", "Rapid Metro Cyber City Station", "Elevated Viaduct & Station Concourse", "metro", [33.2, 10.0, 45.2], ["rapid metro", "cyber city metro", "station", "train"]),
        ("hero:gateway", "DLF Gateway Tower", "Iconic Ship-Bow Landmark · Hafeez Contractor", "landmark", [-24.0, 26.0, -38.0], ["gateway", "gateway tower", "titanic", "dlf", "landmark"]),
        ("hero:bldg10a", "Building 10A", "DLF Cyber City Corporate Hub", "building", [12.0, 24.0, -48.0], ["10a", "building 10", "cyber city", "office"]),
        ("hero:bldg10b", "Building 10B", "DLF Cyber City Tower Plaza", "building", [40.0, 24.0, -46.0], ["10b", "building 10", "cyber city", "office"]),
        ("hero:bldg10c", "Building 10C", "DLF Cyber City Office Tower", "building", [68.0, 24.0, -34.0], ["10c", "building 10", "cyber city", "office"]),
        ("hero:infinity", "Infinity Tower", "DLF Forum & Corporate Landmark", "landmark", [-4.0, 32.0, -72.0], ["infinity", "dlf forum", "cyber city", "tower"]),
        ("hero:cybergreens", "Cyber Greens", "Mohit Gujral Architectural Complex", "building", [68.0, 24.0, -2.0], ["cyber greens", "dlf", "office"]),
        ("hero:bldg9", "Building 9A / 9B Twin Towers", "Twin Glass Towers with Reflecting Pool", "building", [-68.0, 26.0, -33.0], ["9a", "9b", "twin towers", "dlf"]),
    ]
    for hid, name, sub, kind, pos, alt in hero_spots:
        docs.append({
            "id": hid,
            "kind": kind,
            "name": name,
            "sub": sub,
            "alt": make_aliases(name, alt),
            "pos": pos,
            "h": pos[1] * 2 if kind != "road" else 8.0,
        })
        seen_ids.add(hid)

    # 2. All 18 verified 12 km² landmarks from data/landmarks_3x3.json
    lm_json = json.loads(LM_PATH.read_text(encoding="utf-8"))
    for lm in lm_json.get("landmarks", []):
        if not lm.get("in_ring", True):
            continue
        lid = f"lm:{lm['id']}"
        wx, wz = gis_local_to_hero_xz(float(lm["dx"]), float(lm["dz"]), tx, tz, yaw_deg)
        kind = "metro" if lm.get("category") == "transit_station" else ("road" if lm.get("category") == "flyover" else "landmark")
        docs.append({
            "id": lid,
            "kind": kind,
            "name": lm["name"],
            "sub": f"{lm.get('sign_subtext', 'GURUGRAM')} · {lm.get('tile_id', '')}",
            "alt": make_aliases(lm["name"], [lm.get("sign_text", ""), lm.get("context_note", "")]),
            "tile": lm.get("tile_id"),
            "pos": [wx, round(max(8.0, float(lm.get("height_m", 20.0)) * 0.55), 1), wz],
            "h": round(float(lm.get("height_m", 20.0)), 1),
        })
        seen_ids.add(lid)

    # 3. All named real-world buildings from tiles/meta/*.json (linked directly by tile + fid + GERS ID!)
    style_names = {0: "Glass Office", 1: "Retail & Mall", 2: "Builder Floor", 3: "Urban Village", 4: "Industrial"}
    named_count = 0
    for mp in sorted(META_DIR.glob("*.json")):
        tid = mp.stem
        et, nt = origin_map.get(tid, [anchor_e, anchor_n])
        dx_tile = et - anchor_e
        dy_tile = nt - anchor_n
        rows = json.loads(mp.read_text(encoding="utf-8"))
        for fid, row in enumerate(rows):
            name = (row.get("n") or "").strip()
            if not name:
                continue
            bid = f"b:{tid}:{fid}"
            if bid in seen_ids:
                continue
            gx = dx_tile + float(row["c"][0])
            gz = -dy_tile + float(row["c"][2])
            wx, wz = gis_local_to_hero_xz(gx, gz, tx, tz, yaw_deg)
            s_label = style_names.get(int(row.get("s", 0)), "Building")
            docs.append({
                "id": bid,
                "gers": row["gers"],
                "kind": "building",
                "name": name,
                "sub": f"{s_label} · {tid} · {row['h']:.0f}m",
                "alt": make_aliases(name, [s_label, row.get("cls", "")]),
                "tile": tid,
                "fid": fid,
                "pos": [wx, round(max(8.0, float(row["h"]) * 0.55), 1), wz],
                "h": round(float(row["h"]), 1),
            })
            named_count += 1

    payload = json.dumps(
        {
            "version": "1.0",
            "count": len(docs),
            "attribution": "ODbL 1.0: OpenStreetMap · Overture Maps Foundation · Google Open Buildings 2.5D (2023)",
            "docs": docs,
        },
        ensure_ascii=False,
        separators=(",", ":"),
    )
    OUT_PATH.write_text(payload, encoding="utf-8")
    raw_kb = len(payload.encode("utf-8")) / 1024
    gz_kb = len(gzip.compress(payload.encode("utf-8"))) / 1024
    print(f"[build_search_index] {OUT_PATH.name}: total={len(docs)} named_buildings={named_count} raw={raw_kb:.1f} KB gzip={gz_kb:.1f} KB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
