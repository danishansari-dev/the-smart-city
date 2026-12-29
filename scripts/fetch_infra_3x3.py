"""Single cached Overpass fetch of roads, parks, flyovers, and Rapid Metro viaducts for the 3x3 ring.

Caches to data/cache/osm_infra_3x3.json (ODbL, gitignored) with 3 fallback Overpass mirrors.
"""

from __future__ import annotations

import json
import urllib.parse
import urllib.request
from pathlib import Path

from pyproj import Transformer

ROOT = Path(__file__).resolve().parent.parent
OUT_PATH = ROOT / "data" / "cache" / "osm_infra_3x3.json"

MIRRORS = (
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
)

# Full 3x3 Cyber City bbox (E=[702900, 706100], N=[3152900, 3156100] in EPSG:32643)
E_MIN, N_MIN, E_MAX, N_MAX = 702900.0, 3152900.0, 706100.0, 3156100.0


def main() -> int:
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("--bbox-utm", nargs=4, type=float, default=[E_MIN, N_MIN, E_MAX, N_MAX], metavar=("EMIN", "NMIN", "EMAX", "NMAX"))
    parser.add_argument("--out", default=str(OUT_PATH.relative_to(ROOT)))
    args = parser.parse_args()
    out_path = ROOT / args.out
    e_min, n_min, e_max, n_max = args.bbox_utm

    if out_path.exists() and out_path.stat().st_size > 10000:
        d = json.loads(out_path.read_text(encoding="utf-8"))
        print(f"[cache] reusing {out_path.name}: {len(d.get('elements', []))} elements")
        return 0

    to_wgs = Transformer.from_crs("EPSG:32643", "EPSG:4326", always_xy=True)
    pts = [to_wgs.transform(x, y) for x, y in [(e_min, n_min), (e_max, n_min), (e_max, n_max), (e_min, n_max)]]
    w = min(p[0] for p in pts)
    s = min(p[1] for p in pts)
    e = max(p[0] for p in pts)
    n = max(p[1] for p in pts)

    query = (
        f"[out:json][timeout:60];("
        f'way["highway"~"^(motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|tertiary|residential|unclassified|service)$"]({s:.6f},{w:.6f},{n:.6f},{e:.6f});'
        f'way["railway"~"^(light_rail|monorail|subway)$"]({s:.6f},{w:.6f},{n:.6f},{e:.6f});'
        f'way["leisure"~"^(park|garden|pitch|golf_course|playground)$"]({s:.6f},{w:.6f},{n:.6f},{e:.6f});'
        f'way["landuse"~"^(grass|forest|recreation_ground|meadow|village_green)$"]({s:.6f},{w:.6f},{n:.6f},{e:.6f});'
        f'way["natural"~"^(wood|scrub|grassland)$"]({s:.6f},{w:.6f},{n:.6f},{e:.6f});'
        f");out geom;"
    )
    payload = urllib.parse.urlencode({"data": query}).encode("utf-8")
    last_err = None
    for url in MIRRORS:
        try:
            print(f"[fetch] Querying {url} ({s:.4f},{w:.4f},{n:.4f},{e:.4f})...")
            req = urllib.request.Request(url, data=payload, headers={"User-Agent": "TheSmartCityExplorer/1.0"})
            raw_bytes = urllib.request.urlopen(req, timeout=65).read()
            data = json.loads(raw_bytes.decode("utf-8"))
            elems = data.get("elements", [])
            out_path.parent.mkdir(parents=True, exist_ok=True)
            out_path.write_bytes(raw_bytes)
            hw_maj = sum(1 for el in elems if el.get("tags", {}).get("highway") in ("motorway","motorway_link","trunk","trunk_link","primary","primary_link","secondary"))
            hw_min = sum(1 for el in elems if el.get("tags", {}).get("highway") in ("tertiary","residential","unclassified","service"))
            rail = sum(1 for el in elems if el.get("tags", {}).get("railway") in ("light_rail","monorail","subway"))
            parks = sum(1 for el in elems if el.get("tags", {}).get("leisure") or el.get("tags", {}).get("landuse") or el.get("tags", {}).get("natural"))
            fly = sum(1 for el in elems if el.get("tags", {}).get("highway") and (el.get("tags", {}).get("bridge") == "yes" or str(el.get("tags", {}).get("layer", "0")).lstrip("-").isdigit() and int(el.get("tags", {}).get("layer", "0")) >= 1))
            print(f"[saved] {out_path.name} ({len(raw_bytes)/1024:.1f} KB) | major_roads={hw_maj} | minor_roads={hw_min} | flyovers={fly} | rapid_metro={rail} | parks={parks}")
            return 0
        except Exception as exc:
            last_err = exc
            print(f"[warn] {url} failed: {exc}")
    raise RuntimeError(f"All Overpass mirrors failed: {last_err}")


if __name__ == "__main__":
    raise SystemExit(main())
