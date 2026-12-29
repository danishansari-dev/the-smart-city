"""Compute and verify EPSG:32643 world origin, hero-to-GIS alignment fits, and exclusion mask.

Generates:
  - data/world_origin.json
  - data/hero_exclusion_mask.geojson
  - build/alignment_check.png

Strictly read-only with respect to DLF_CyberCity.blend, cybercity.glb, and index.html.
"""

from __future__ import annotations

import json
import math
import struct
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.patches import Polygon as MplPolygon, Rectangle
from pyproj import Transformer
from shapely.geometry import Polygon, mapping
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parent.parent
GLB_PATH = ROOT / "cybercity.glb"
TILE_PATH = ROOT / "data" / "tiles" / "cyber-city.json"
ORIGIN_OUT = ROOT / "data" / "world_origin.json"
MASK_OUT = ROOT / "data" / "hero_exclusion_mask.geojson"
PLOT_OUT = ROOT / "build" / "alignment_check.png"

HERO_PREFIXES = (
    "Station_Concourse",
    "Skywalk_Deck",
    "Gateway_",
    "Bldg_9A",
    "Bldg_9B",
    "Bldg_10A",
    "Bldg_10B",
    "Bldg_10C",
    "CyberGreen_",
    "Infinity_",
    "CH_North_Mall",
    "CH_West_Dining",
    "CH_East_Dining",
    "Amphi_Canopy",
)


def extract_hero_landmarks(glb_path: Path) -> tuple[dict[str, dict], dict[str, list[float]]]:
    """Read hero landmark bounding boxes and centroids directly from cybercity.glb (Three.js Y-up)."""
    raw = glb_path.read_bytes()
    jlen = struct.unpack("<I", raw[12:16])[0]
    gltf = json.loads(raw[20 : 20 + jlen].decode("utf-8"))

    buckets: dict[str, list[tuple[float, float, float, float]]] = {}
    for node in gltf.get("nodes", []):
        name = node.get("name", "")
        if "mesh" not in node:
            continue
        matched = next((p for p in HERO_PREFIXES if name.startswith(p)), None)
        if not matched:
            continue
        t = node.get("translation") or [0.0, 0.0, 0.0]
        s = node.get("scale") or [1.0, 1.0, 1.0]
        mesh = gltf["meshes"][node["mesh"]]
        acc = gltf["accessors"][mesh["primitives"][0]["attributes"]["POSITION"]]
        mn = acc.get("min", [0.0, 0.0, 0.0])
        mx = acc.get("max", [0.0, 0.0, 0.0])
        x0, x1 = t[0] + mn[0] * s[0], t[0] + mx[0] * s[0]
        z0, z1 = t[2] + mn[2] * s[2], t[2] + mx[2] * s[2]
        buckets.setdefault(matched, []).append((min(x0, x1), max(x0, x1), min(z0, z1), max(z0, z1)))

    landmarks: dict[str, dict] = {}
    for key, boxes in buckets.items():
        xmin = min(b[0] for b in boxes)
        xmax = max(b[1] for b in boxes)
        zmin = min(b[2] for b in boxes)
        zmax = max(b[3] for b in boxes)
        landmarks[key] = {
            "xmin": xmin,
            "xmax": xmax,
            "zmin": zmin,
            "zmax": zmax,
            "cx": (xmin + xmax) / 2.0,
            "cz": (zmin + zmax) / 2.0,
        }

    all_xmin = min(v["xmin"] for v in landmarks.values())
    all_xmax = max(v["xmax"] for v in landmarks.values())
    all_zmin = min(v["zmin"] for v in landmarks.values())
    all_zmax = max(v["zmax"] for v in landmarks.values())
    core_bbox = {"xmin": all_xmin, "xmax": all_xmax, "zmin": all_zmin, "zmax": all_zmax}
    return landmarks, core_bbox


def extract_osm_anchors(tile: dict) -> dict[str, tuple[float, float]]:
    """Extract matched real-world (lat, lon) anchors from data/tiles/cyber-city.json."""
    anchors: dict[str, tuple[float, float]] = {}
    for st in tile["stations"]:
        if st["name"] == "Cyber City":
            anchors["Station_Concourse"] = (st["lat"], st["lon"])

    cyber_greens_pts: list[tuple[float, float]] = []
    for b in tile["buildings"]:
        nm = (b.get("name") or "").strip()
        pts = b["polygon"]
        lat = sum(p[0] for p in pts) / len(pts)
        lon = sum(p[1] for p in pts) / len(pts)
        if nm == "DLF Gateway Tower":
            anchors["Gateway_"] = (lat, lon)
        elif nm == "Building 9A":
            anchors["Bldg_9A"] = (lat, lon)
        elif nm == "Building 9B":
            anchors["Bldg_9B"] = (lat, lon)
        elif nm == "Infinity Tower":
            anchors["Infinity_"] = (lat, lon)
        elif nm == "Cyber Greens":
            cyber_greens_pts.append((lat, lon))

    if cyber_greens_pts:
        anchors["CyberGreen_"] = (
            sum(p[0] for p in cyber_greens_pts) / len(cyber_greens_pts),
            sum(p[1] for p in cyber_greens_pts) / len(cyber_greens_pts),
        )
    return anchors


def apply_transform(e: np.ndarray, n: np.ndarray, e0: float, n0: float, theta: float, tx: float, tz: float) -> tuple[np.ndarray, np.ndarray]:
    """Transform UTM (E, N) relative to (E0, N0) into Three.js hero (X, Z) with scale=1.0."""
    de = e - e0
    dn = n - n0
    ct, st = math.cos(theta), math.sin(theta)
    xh = de * ct - dn * st + tx
    zh = -de * st - dn * ct + tz
    return xh, zh


def solve_spine_fit(
    gis_pts: np.ndarray, hero_pts: np.ndarray, e0: float, n0: float
) -> tuple[float, float, float]:
    """Lock Station->Gateway Tower heading vector with Station mapped directly to its hero centroid."""
    # GIS base vector in Three.js Y-up coords: (dE, -dN)
    gx0, gz0 = gis_pts[0, 0] - e0, -(gis_pts[0, 1] - n0)
    gx1, gz1 = gis_pts[1, 0] - e0, -(gis_pts[1, 1] - n0)
    ang_gis = math.atan2(-(gz1 - gz0), gx1 - gx0)  # CCW angle in XZ viewed from +Y
    ang_hero = math.atan2(-(hero_pts[1, 1] - hero_pts[0, 1]), hero_pts[1, 0] - hero_pts[0, 0])
    theta = ang_hero - ang_gis
    tx = float(hero_pts[0, 0])
    tz = float(hero_pts[0, 1])
    return theta, tx, tz


def solve_rigid_lsq(gis_pts: np.ndarray, hero_pts: np.ndarray, e0: float, n0: float) -> tuple[float, float, float]:
    """Solve 2D rigid Procrustes fit (scale=1.0, det=+1, no reflection) in Three.js XZ."""
    g_xz = np.column_stack([gis_pts[:, 0] - e0, -(gis_pts[:, 1] - n0)])
    # Map g_xz -> hero_pts using CCW rotation around +Y: R(theta) * [x, z] = [x cos + z sin, -x sin + z cos]
    gc = g_xz.mean(axis=0)
    hc = hero_pts.mean(axis=0)
    G = g_xz - gc
    H = hero_pts - hc
    a = np.sum(G[:, 0] * H[:, 0] + G[:, 1] * H[:, 1])
    b = np.sum(G[:, 1] * H[:, 0] - G[:, 0] * H[:, 1])
    theta = math.atan2(b, a)
    ct, st = math.cos(theta), math.sin(theta)
    rot_gc = np.array([gc[0] * ct + gc[1] * st, -gc[0] * st + gc[1] * ct])
    tx, tz = hc - rot_gc
    return theta, float(tx), float(tz)


def eval_fit(
    names: list[str], gis_pts: np.ndarray, hero_pts: np.ndarray, e0: float, n0: float, theta: float, tx: float, tz: float
) -> tuple[list[dict], float, float]:
    """Compute per-landmark transformed coords and residuals."""
    xh, zh = apply_transform(gis_pts[:, 0], gis_pts[:, 1], e0, n0, theta, tx, tz)
    rows = []
    errs = []
    for i, nm in enumerate(names):
        err = float(math.hypot(xh[i] - hero_pts[i, 0], zh[i] - hero_pts[i, 1]))
        errs.append(err)
        rows.append({
            "name": nm,
            "hero": (float(hero_pts[i, 0]), float(hero_pts[i, 1])),
            "trans": (float(xh[i]), float(zh[i])),
            "err": err,
        })
    rmse = float(np.sqrt(np.mean(np.square(errs))))
    return rows, rmse, max(errs)


def inverse_hero_to_utm(x_h: float, z_h: float, e0: float, n0: float, theta: float, tx: float, tz: float) -> tuple[float, float]:
    """Inverse rigid transform from Three.js hero (X, Z) back to UTM 43N (E, N)."""
    dx, dz = x_h - tx, z_h - tz
    ct, st = math.cos(theta), math.sin(theta)
    de = dx * ct - dz * st
    dn = -dx * st - dz * ct
    return e0 + de, n0 + dn


def main() -> int:
    tile = json.loads(TILE_PATH.read_text(encoding="utf-8"))
    landmarks, core_bbox = extract_hero_landmarks(GLB_PATH)
    osm_anchors = extract_osm_anchors(tile)

    to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)
    to_wgs = Transformer.from_crs("EPSG:32643", "EPSG:4326", always_xy=True)

    # Order puts primary spine pair first
    matched_names = [
        "Station_Concourse",
        "Gateway_",
        "Infinity_",
        "Bldg_9A",
        "Bldg_9B",
        "CyberGreen_",
    ]
    matched_names = [n for n in matched_names if n in landmarks and n in osm_anchors]

    e_list, n_list, hx_list, hz_list = [], [], [], []
    for nm in matched_names:
        lat, lon = osm_anchors[nm]
        e, n = to_utm.transform(lon, lat)
        e_list.append(e)
        n_list.append(n)
        hx_list.append(landmarks[nm]["cx"])
        hz_list.append(landmarks[nm]["cz"])

    gis_pts = np.column_stack([e_list, n_list])
    hero_pts = np.column_stack([hx_list, hz_list])
    e0, n0 = float(gis_pts[0, 0]), float(gis_pts[0, 1])

    grid_e0 = math.floor(e0 / 1000.0) * 1000
    grid_n0 = math.floor(n0 / 1000.0) * 1000

    # Real vs hero distance ratio relative to Rapid Metro anchor
    print("=== CORE HERO BBOX (excluding Ground_Outer & distant Skyline_ ring) ===")
    print(
        f"  X=[{core_bbox['xmin']:.1f}, {core_bbox['xmax']:.1f}] "
        f"(span {core_bbox['xmax'] - core_bbox['xmin']:.1f}m), "
        f"Z=[{core_bbox['zmin']:.1f}, {core_bbox['zmax']:.1f}] "
        f"(span {core_bbox['zmax'] - core_bbox['zmin']:.1f}m)"
    )

    print("\n=== REAL vs HERO DISTANCES FROM CYBER CITY STATION ===")
    ratios = []
    for i, nm in enumerate(matched_names[1:], start=1):
        d_gis = math.hypot(gis_pts[i, 0] - e0, gis_pts[i, 1] - n0)
        d_hero = math.hypot(hero_pts[i, 0] - hero_pts[0, 0], hero_pts[i, 1] - hero_pts[0, 1])
        ratio = d_gis / d_hero if d_hero > 0 else 0
        ratios.append(ratio)
        print(f"  {nm:14s}: OSM={d_gis:6.1f}m | Hero={d_hero:5.1f}m | Real/Hero ratio={ratio:.2f}x")

    spine_theta, spine_tx, spine_tz = solve_spine_fit(gis_pts, hero_pts, e0, n0)
    spine_rows, spine_rmse, spine_max = eval_fit(
        matched_names, gis_pts, hero_pts, e0, n0, spine_theta, spine_tx, spine_tz
    )

    lsq_theta, lsq_tx, lsq_tz = solve_rigid_lsq(gis_pts, hero_pts, e0, n0)
    lsq_rows, lsq_rmse, lsq_max = eval_fit(
        matched_names, gis_pts, hero_pts, e0, n0, lsq_theta, lsq_tx, lsq_tz
    )

    print(f"\n=== SPINE FIT (Station -> Gateway) === yaw_deg_ccw={math.degrees(spine_theta):.2f}°, RMSE={spine_rmse:.1f}m, max={spine_max:.1f}m")
    for r in spine_rows:
        print(f"  {r['name']:18s} | Hero=({r['hero'][0]:6.1f},{r['hero'][1]:6.1f}) | OSM->Hero=({r['trans'][0]:6.1f},{r['trans'][1]:6.1f}) | err={r['err']:6.1f}m")

    print(f"\n=== 2D RIGID LSQ FIT (Procrustes, scale=1.0) === yaw_deg_ccw={math.degrees(lsq_theta):.2f}°, RMSE={lsq_rmse:.1f}m, max={lsq_max:.1f}m")
    for r in lsq_rows:
        print(f"  {r['name']:18s} | Hero=({r['hero'][0]:6.1f},{r['hero'][1]:6.1f}) | OSM->Hero=({r['trans'][0]:6.1f},{r['trans'][1]:6.1f}) | err={r['err']:6.1f}m")

    # Select fit per Gemini guardrail: >25m residuals indicate artistic compression -> lock spine
    use_spine = lsq_max > 25.0
    chosen_name = "spine_station_gateway" if use_spine else "rigid_procrustes_lsq"
    theta, tx, tz = (spine_theta, spine_tx, spine_tz) if use_spine else (lsq_theta, lsq_tx, lsq_tz)
    chosen_rmse, chosen_max = (spine_rmse, spine_max) if use_spine else (lsq_rmse, lsq_max)
    print(f"\n>>> Selected fit: {chosen_name} (max_res={chosen_max:.1f}m)")

    # Build exclusion mask in UTM around actual core hero footprint + 12m buffer (excluding Ground_Outer & Skyline_ ring)
    hero_polys = []
    for key, box in landmarks.items():
        pad = 12.0
        corners_h = [
            (box["xmin"] - pad, box["zmin"] - pad),
            (box["xmax"] + pad, box["zmin"] - pad),
            (box["xmax"] + pad, box["zmax"] + pad),
            (box["xmin"] - pad, box["zmax"] + pad),
        ]
        corners_u = [inverse_hero_to_utm(x, z, e0, n0, theta, tx, tz) for x, z in corners_h]
        hero_polys.append(Polygon(corners_u))
    # Also include NH-48 / viaduct hand-built span X=[-140, 140], Z=[15.6, 56.3] with 6m buffer
    span_h = [(-146, 10), (146, 10), (146, 62), (-146, 62)]
    hero_polys.append(Polygon([inverse_hero_to_utm(x, z, e0, n0, theta, tx, tz) for x, z in span_h]))

    mask_utm = unary_union(hero_polys).convex_hull.simplify(2.0, preserve_topology=True)
    assert mask_utm.is_valid and not mask_utm.is_empty, "Exclusion mask polygon is invalid!"
    mask_wgs = Polygon([to_wgs.transform(x, y) for x, y in mask_utm.exterior.coords])

    # Evaluate all 785 buildings against the exclusion mask
    excluded_cnt, kept_cnt = 0, 0
    bldg_patches = []
    for b in tile["buildings"]:
        pts_u = [to_utm.transform(p[1], p[0]) for p in b["polygon"]]
        if len(pts_u) < 4:
            kept_cnt += 1
            continue
        poly_u = Polygon(pts_u)
        if not poly_u.is_valid:
            poly_u = poly_u.buffer(0)
        is_excl = poly_u.intersects(mask_utm)
        if is_excl:
            excluded_cnt += 1
        else:
            kept_cnt += 1
        bldg_patches.append((pts_u, is_excl))

    print(f"\n=== EXCLUSION MASK CHECK (out of {len(tile['buildings'])} buildings) ===")
    print(f"  excluded_hero={excluded_cnt} | kept_gis={kept_cnt} | mask_valid={mask_utm.is_valid} | mask_area_m2={mask_utm.area:.0f}")

    # Save data/world_origin.json
    station_lat, station_lon = osm_anchors["Station_Concourse"]
    world_origin = {
        "crs": "EPSG:32643",
        "tile_size_m": 1000,
        "utm_grid_origin": {
            "description": "SW corner of pilot 1km tile (floor(E/1000)*1000, floor(N/1000)*1000)",
            "easting": int(grid_e0),
            "northing": int(grid_n0),
        },
        "primary_anchor": {
            "name": "Rapid Metro Cyber City",
            "lat": round(station_lat, 6),
            "lon": round(station_lon, 6),
            "easting": round(e0, 2),
            "northing": round(n0, 2),
            "hero_local_three_xz": [round(float(hero_pts[0, 0]), 2), round(float(hero_pts[0, 1]), 2)],
        },
        "gis_to_hero_transform": {
            "scale": 1.0,
            "yaw_deg_ccw": round(math.degrees(theta), 4),
            "translate_three_xz": [round(tx, 3), round(tz, 3)],
            "fit_method": chosen_name,
            "rmse_m": round(chosen_rmse, 2),
            "max_residual_m": round(chosen_max, 2),
            "note_compression": "Hero scene is ~3x artistically compressed vs real Cyber City; GIS tiles remain strictly scale=1.0, yaw=0.",
        },
        "axes": {
            "gis_blender": "+X East, +Y North, +Z Up",
            "gis_three": "+X East, +Y Up, -Z North",
            "runtime_note": "Keep GIS tiles yaw=0; apply gis_to_hero_transform to gisRoot in Three.js.",
        },
    }
    ORIGIN_OUT.write_text(json.dumps(world_origin, indent=2), encoding="utf-8")

    # Save data/hero_exclusion_mask.geojson (WGS 84)
    mask_geojson = {
        "type": "FeatureCollection",
        "name": "hero_exclusion_mask",
        "crs": {"type": "name", "properties": {"name": "urn:ogc:def:crs:OGC:1.3:CRS84"}},
        "features": [
            {
                "type": "Feature",
                "properties": {
                    "name": "cybercity_glb_hero_mask",
                    "buffer_m": 12.0,
                    "fit_method": chosen_name,
                    "excludes_skyline_ring": True,
                    "excluded_buildings_pilot": excluded_cnt,
                    "kept_buildings_pilot": kept_cnt,
                },
                "geometry": mapping(mask_wgs),
            }
        ],
    }
    MASK_OUT.write_text(json.dumps(mask_geojson, indent=2), encoding="utf-8")

    # Plot build/alignment_check.png in Hero Three.js (X, Z) space (North-ish up = -Z plotted up)
    PLOT_OUT.parent.mkdir(parents=True, exist_ok=True)
    fig, ax = plt.subplots(figsize=(11, 10), dpi=140)
    fig.patch.set_facecolor("#0f172a")
    ax.set_facecolor("#111827")

    # Roads
    for r in tile["roads"]:
        pts_u = np.array([to_utm.transform(p[1], p[0]) for p in r["points"]])
        xh, zh = apply_transform(pts_u[:, 0], pts_u[:, 1], e0, n0, theta, tx, tz)
        ax.plot(xh, -zh, color="#334155", linewidth=0.7, alpha=0.85, zorder=1)

    # Buildings
    for pts_u, is_excl in bldg_patches:
        arr = np.array(pts_u)
        xh, zh = apply_transform(arr[:, 0], arr[:, 1], e0, n0, theta, tx, tz)
        fc = "#ef4444" if is_excl else "#64748b"
        ec = "#fca5a5" if is_excl else "#94a3b8"
        ax.add_patch(MplPolygon(np.column_stack([xh, -zh]), closed=True, facecolor=fc, edgecolor=ec, alpha=0.45 if is_excl else 0.55, linewidth=0.4, zorder=2))

    # Exclusion mask boundary
    mx, my = zip(*mask_utm.exterior.coords)
    mxh, mzh = apply_transform(np.array(mx), np.array(my), e0, n0, theta, tx, tz)
    ax.plot(mxh, -mzh, color="#f59e0b", linewidth=2.0, linestyle="--", label=f"Exclusion Mask ({excluded_cnt} excl / {kept_cnt} kept)", zorder=4)

    # Hero landmark boxes
    for nm, box in landmarks.items():
        rect = Rectangle(
            (box["xmin"], -box["zmax"]),
            box["xmax"] - box["xmin"],
            box["zmax"] - box["zmin"],
            facecolor="#0ea5e9", edgecolor="#38bdf8", alpha=0.45, linewidth=1.2, zorder=5,
        )
        ax.add_patch(rect)
        if nm in matched_names or nm.startswith("CH_North"):
            ax.text(box["cx"], -box["cz"], nm.rstrip("_"), color="#e0f2fe", fontsize=6.5, ha="center", va="center", weight="bold", zorder=6)

    # Rapid Metro stations
    for st in tile["stations"]:
        su = to_utm.transform(st["lon"], st["lat"])
        sxh, szh = apply_transform(np.array([su[0]]), np.array([su[1]]), e0, n0, theta, tx, tz)
        ax.scatter(sxh, -szh, s=60, color="#22d3ee", edgecolors="#083344", zorder=7)
        ax.text(sxh[0] + 10, -szh[0] + 10, f"M {st['name']}", color="#67e8f9", fontsize=7.5, weight="bold", zorder=8)

    ax.set_aspect("equal")
    ax.set_xlim(-550, 650)
    ax.set_ylim(-600, 650)
    ax.grid(color="#1e293b", linewidth=0.5)
    ax.set_title(
        f"The Smart City — Hero vs OSM Alignment ({chosen_name}, yaw={math.degrees(theta):.1f}°, scale=1.0)\n"
        f"Red = Excluded ({excluded_cnt}) | Gray = Kept GIS ({kept_cnt}) | Cyan = Hero GLB & Metro Stations",
        color="#f8fafc", fontsize=11, pad=12,
    )
    ax.set_xlabel("Hero X (meters, East-ish)", color="#cbd5e1")
    ax.set_ylabel("Hero -Z (meters, North-ish)", color="#cbd5e1")
    ax.tick_params(colors="#94a3b8")
    ax.legend(loc="upper right", facecolor="#0f172a", edgecolor="#334155", labelcolor="#f8fafc")
    plt.tight_layout()
    plt.savefig(PLOT_OUT, dpi=140)
    plt.close(fig)

    print(f"\nSaved: {ORIGIN_OUT}")
    print(f"Saved: {MASK_OUT}")
    print(f"Saved: {PLOT_OUT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
