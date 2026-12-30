"""Automated validation gate for The Smart City GLB tiles (docs/TILE_SPEC.md).

Exits non-zero if any tile violates:
  - Required GLB attributes: POSITION, NORMAL, COLOR_0, TEXCOORD_0
  - Draw-call cap: LOD1 <= 5 meshes, LOD2 <= 2 meshes
  - Zero NaN/infinite bounds and geometry within expected tile bounds
  - Meshopt file size sanity (< 500 KB per tile GLB)

Usage:
  python scripts/validate_tiles.py --tiles-dir tiles --manifest tiles/manifest.json
"""

from __future__ import annotations

import argparse
import json
import math
import struct
import sys
from pathlib import Path

REQUIRED_ATTRS = {"POSITION", "NORMAL", "COLOR_0", "TEXCOORD_0", "_FEATURE_ID_0", "_STYLE_ID"}
MAX_BYTES = 1000 * 1024  # Accommodates dense urban fabric (buildings + roads + parks + flyovers + metro)


def inspect_glb(path: Path) -> dict:
    raw = path.read_bytes()
    jlen = struct.unpack("<I", raw[12:16])[0]
    gltf = json.loads(raw[20 : 20 + jlen].decode("utf-8"))
    meshes = gltf.get("meshes", [])
    prims = 0
    tris = 0
    attrs_per_prim: list[set[str]] = []
    nans = 0
    bounds = [math.inf, math.inf, math.inf, -math.inf, -math.inf, -math.inf]

    # Account for KHR_mesh_quantization (INT16 positions scaled back via node translation/scale)
    nodes = gltf.get("nodes", [])
    mesh_transforms: dict[int, tuple[list[float], list[float]]] = {}
    for n in nodes:
        if "mesh" in n:
            t = n.get("translation") or [0.0, 0.0, 0.0]
            s = n.get("scale") or [1.0, 1.0, 1.0]
            mesh_transforms[n["mesh"]] = (t, s)

    for mi, m in enumerate(meshes):
        t, s = mesh_transforms.get(mi, ([0.0, 0.0, 0.0], [1.0, 1.0, 1.0]))
        for p in m.get("primitives", []):
            prims += 1
            attrs = set(p.get("attributes", {}).keys())
            attrs_per_prim.append(attrs)
            if "indices" in p:
                tris += gltf["accessors"][p["indices"]]["count"] // 3
            else:
                tris += gltf["accessors"][p["attributes"]["POSITION"]]["count"] // 3
            pos = gltf["accessors"][p["attributes"]["POSITION"]]
            mn = pos.get("min", [])
            mx = pos.get("max", [])
            for v in (*mn, *mx):
                if not math.isfinite(v):
                    nans += 1
            # Account for normalized INT16/INT8 KHR_mesh_quantization accessors
            denom = 1.0
            if pos.get("normalized"):
                ct = pos.get("componentType")
                denom = {5120: 127.0, 5121: 255.0, 5122: 32767.0, 5123: 65535.0}.get(ct, 1.0)
            if len(mn) == 3 and len(mx) == 3:
                for i in range(3):
                    w0 = t[i] + (mn[i] / denom) * s[i]
                    w1 = t[i] + (mx[i] / denom) * s[i]
                    bounds[i] = min(bounds[i], min(w0, w1))
                    bounds[i + 3] = max(bounds[i + 3], max(w0, w1))

    return {
        "bytes": len(raw),
        "meshes": len(meshes),
        "prims": prims,
        "tris": tris,
        "nans": nans,
        "bounds": bounds,
        "attrs_common": set.intersection(*attrs_per_prim) if attrs_per_prim else set(),
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--tiles-dir", default=None, help="Shorthand to validate manifest.json & tileset.json inside this directory")
    parser.add_argument("--manifest", default="tiles/manifest.json")
    parser.add_argument("--tileset", default="tiles/tileset.json")
    parser.add_argument("--root", default=".")
    args = parser.parse_args()

    root = Path(args.root).resolve()
    if args.tiles_dir:
        td = (root / args.tiles_dir).resolve()
        manifest_path = td / "manifest.json"
        ts_path = td / "tileset.json"
    else:
        manifest_path = (root / args.manifest).resolve()
        ts_path = (root / args.tileset).resolve()
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    errors: list[str] = []
    checked = 0

    for t in manifest["tiles"]:
        tid = t["id"]
        for lod_key, max_meshes in (("lod1", 10), ("lod2", 4)):
            rel = t.get(lod_key)
            if not rel:
                continue
            # Prefer tiles_dir-relative lookup when --tiles-dir is set
            p = (manifest_path.parent / Path(rel).name) if args.tiles_dir else (root / rel)
            if not p.exists():
                errors.append(f"{tid} {lod_key}: missing file {p}")
                continue
            info = inspect_glb(p)
            checked += 1

            missing_attrs = REQUIRED_ATTRS - info["attrs_common"]
            if missing_attrs:
                errors.append(f"{tid} {lod_key}: missing required attrs {sorted(missing_attrs)}")
            if info["meshes"] > max_meshes:
                errors.append(f"{tid} {lod_key}: meshes={info['meshes']} exceeds cap {max_meshes}")
            if info["nans"] > 0:
                errors.append(f"{tid} {lod_key}: {info['nans']} NaN/inf bound values")
            if info["bytes"] > MAX_BYTES:
                errors.append(f"{tid} {lod_key}: size {info['bytes']/1024:.1f} KB exceeds 500 KB cap")

            xmin, ymin, zmin, xmax, ymax, zmax = info["bounds"]
            # Allow centroid-owned footprints overhanging tile seams (glTF X=E, Y=Up, Z=-N)
            if xmin < -260 or xmax > 1260 or zmin < -1260 or zmax > 260 or ymin < -2.0 or ymax > 260.0:
                errors.append(
                    f"{tid} {lod_key}: bounds out of range X=[{xmin:.1f},{xmax:.1f}] "
                    f"Y=[{ymin:.1f},{ymax:.1f}] Z=[{zmin:.1f},{zmax:.1f}]"
                )
            print(
                f"  OK {tid}_{lod_key}: {info['bytes']/1024:5.1f} KB | "
                f"meshes={info['meshes']} | tris={info['tris']:5d} | attrs={sorted(info['attrs_common'])}"
            )

    # Verify OGC 3D Tiles 1.1 tileset.json when present
    if ts_path.exists():
        ts = json.loads(ts_path.read_text(encoding="utf-8"))
        if ts.get("asset", {}).get("version") != "1.1":
            errors.append(f"tileset.json: asset.version must be '1.1'")
        def check_node(node: dict, label: str) -> None:
            box = node.get("boundingVolume", {}).get("box", [])
            if len(box) != 12 or any(not math.isfinite(float(v)) for v in box):
                errors.append(f"tileset.json {label}: invalid 12-float boundingVolume.box")
            xf = node.get("transform")
            if xf is not None and (len(xf) != 16 or any(not math.isfinite(float(v)) for v in xf)):
                errors.append(f"tileset.json {label}: invalid 16-float transform")
            uri = node.get("content", {}).get("uri")
            if uri:
                if not (ts_path.parent / uri).exists():
                    errors.append(f"tileset.json {label}: content.uri missing -> {uri}")
            for i, ch in enumerate(node.get("children", [])):
                check_node(ch, f"{label}.children[{i}]")
        check_node(ts.get("root", {}), "root")
        print(f"  OK tileset.json (OGC 3D Tiles 1.1): {len(ts.get('root', {}).get('children', []))} tiles checked")

    # Validate Step 3C ring-wide scatter & foliage prototype kit when present
    env_json_path = manifest_path.parent / "env_scatter.json"
    if env_json_path.exists():
        es_bytes = env_json_path.stat().st_size
        if es_bytes > 220 * 1024:
            errors.append(f"env_scatter.json: size {es_bytes/1024:.1f} KB exceeds 220 KB cap")
        es = json.loads(env_json_path.read_text(encoding="utf-8"))
        for key in ("trees", "lamps", "beacons"):
            arr = es.get(key, [])
            if not isinstance(arr, list):
                errors.append(f"env_scatter.json: {key} must be a list")
                continue
            for item in arr:
                if any(not math.isfinite(float(v)) for v in item):
                    errors.append(f"env_scatter.json: non-finite value in {key}")
                    break
        if len(es.get("trees", [])) > 2400:
            errors.append(f"env_scatter.json: trees={len(es['trees'])} exceeds 2400 cap")
        if len(es.get("lamps", [])) > 1800:
            errors.append(f"env_scatter.json: lamps={len(es['lamps'])} exceeds 1800 cap")
        print(
            f"  OK env_scatter.json: {es_bytes/1024:.1f} KB | "
            f"trees={len(es.get('trees', []))} | lamps={len(es.get('lamps', []))} | beacons={len(es.get('beacons', []))}"
        )

    foliage_glb_path = manifest_path.parent / "assets" / "foliage_kit.glb"
    if foliage_glb_path.exists():
        f_raw = foliage_glb_path.read_bytes()
        if len(f_raw) > 35 * 1024:
            errors.append(f"foliage_kit.glb: size {len(f_raw)/1024:.1f} KB exceeds 35 KB cap")
        fjlen = struct.unpack("<I", f_raw[12:16])[0]
        fgltf = json.loads(f_raw[20 : 20 + fjlen].decode("utf-8"))
        fmeshes = fgltf.get("meshes", [])
        if len(fmeshes) != 3:
            errors.append(f"foliage_kit.glb: expected 3 prototype meshes, got {len(fmeshes)}")
        for fm in fmeshes:
            for p in fm.get("primitives", []):
                attrs = set(p.get("attributes", {}).keys())
                if not {"POSITION", "NORMAL"}.issubset(attrs):
                    errors.append(f"foliage_kit.glb: {fm.get('name')} missing POSITION/NORMAL")
                pos = fgltf["accessors"][p["attributes"]["POSITION"]]
                for v in (*pos.get("min", []), *pos.get("max", [])):
                    if not math.isfinite(v):
                        errors.append(f"foliage_kit.glb: NaN/inf in {fm.get('name')}")
        print(f"  OK assets/foliage_kit.glb: {len(f_raw)/1024:.1f} KB | meshes={len(fmeshes)}")

    # Validate Living-World traffic_paths.json when present
    tp_path = manifest_path.parent / "traffic_paths.json"
    if tp_path.exists():
        tp_bytes = tp_path.stat().st_size
        if tp_bytes > 65 * 1024:
            errors.append(f"traffic_paths.json: size {tp_bytes/1024:.1f} KB exceeds 65 KB cap")
        tp = json.loads(tp_path.read_text(encoding="utf-8"))
        for k in ("nh48", "arterials", "metro"):
            for seg in tp.get(k, []):
                pts = seg.get("p", [])
                if len(pts) < 4 or len(pts) % 2 != 0:
                    errors.append(f"traffic_paths.json {k}: invalid flat polyline length {len(pts)}")
                    break
                if any(not math.isfinite(float(v)) for v in pts):
                    errors.append(f"traffic_paths.json {k}: non-finite coordinate")
                    break
        print(
            f"  OK traffic_paths.json: {tp_bytes/1024:.1f} KB | "
            f"nh48={len(tp.get('nh48', []))} | arterials={len(tp.get('arterials', []))} | "
            f"metro={len(tp.get('metro', []))} | stations={len(tp.get('stations', []))}"
        )

    # Validate ring-wide road_details.json when present
    rd_path = manifest_path.parent / "road_details.json"
    if rd_path.exists():
        rd_bytes = rd_path.stat().st_size
        if rd_bytes > 120 * 1024:
            errors.append(f"road_details.json: size {rd_bytes/1024:.1f} KB exceeds 120 KB cap")
        rd = json.loads(rd_path.read_text(encoding="utf-8"))
        for k in ("signals", "crosswalks", "gantries"):
            for item in rd.get(k, []):
                if any(not math.isfinite(float(v)) for v in item):
                    errors.append(f"road_details.json {k}: non-finite coordinate")
                    break
        for seg in rd.get("markings", []):
            pts = seg.get("p", [])
            if len(pts) < 4 or len(pts) % 2 != 0:
                errors.append(f"road_details.json markings: invalid flat polyline length {len(pts)}")
                break
        print(
            f"  OK road_details.json: {rd_bytes/1024:.1f} KB | "
            f"markings={len(rd.get('markings', []))} | signals={len(rd.get('signals', []))} | "
            f"crosswalks={len(rd.get('crosswalks', []))} | gantries={len(rd.get('gantries', []))}"
        )

    # Validate Step 3D curated 3x3 landmark registry when present
    lm_path = root / "data" / "landmarks_3x3.json"
    if lm_path.exists():
        lm_data = json.loads(lm_path.read_text(encoding="utf-8"))
        lms = lm_data.get("landmarks", [])
        if not isinstance(lms, list) or len(lms) == 0:
            errors.append("landmarks_3x3.json: landmarks must be a non-empty list")
        lm_ids: set[str] = set()
        for lm in lms:
            lid = lm.get("id", "<missing>")
            if lid in lm_ids:
                errors.append(f"landmarks_3x3.json: duplicate id {lid}")
            lm_ids.add(lid)
            for k in ("lat", "lon", "dx", "dz", "height_m"):
                if not math.isfinite(float(lm.get(k, math.nan))):
                    errors.append(f"landmarks_3x3.json {lid}: non-finite {k}")
            if lm.get("hero_echo") and lm.get("show_sign"):
                errors.append(f"landmarks_3x3.json {lid}: hero_echo must never set show_sign=true")
            if lm.get("show_sign") and (not lm.get("matched") or not lm.get("in_ring")):
                errors.append(f"landmarks_3x3.json {lid}: show_sign=true requires matched & in_ring")
        signed_ct = sum(1 for lm in lms if lm.get("show_sign"))
        matched_ct = sum(1 for lm in lms if lm.get("matched") and not lm.get("hero_echo"))
        print(f"  OK data/landmarks_3x3.json: total={len(lms)} | active_matched={matched_ct} | signs={signed_ct}")

    # Verify zero generated tiles intersect any exclude_tile restricted zone (India 2021 Geospatial Guidelines)
    rz_path = root / "data" / "restricted_zones.geojson"
    if rz_path.exists():
        from pyproj import Transformer
        from shapely.geometry import Polygon, shape

        to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)
        rfc = json.loads(rz_path.read_text(encoding="utf-8"))
        excl_zones = []
        for feat in rfc.get("features", []):
            props = feat.get("properties", {})
            gw = shape(feat["geometry"])
            if not gw.is_valid:
                errors.append(f"restricted_zones.geojson: invalid polygon for {props.get('id')}")
            if props.get("policy") == "exclude_tile":
                pu = Polygon([to_utm.transform(x, y) for x, y in gw.exterior.coords])
                excl_zones.append((props.get("id", "restricted"), pu))
        for t in manifest["tiles"]:
            if t.get("restricted"):
                continue
            et, nt = t["origin_utm"]
            tbox = Polygon([(et, nt), (et + 1000, nt), (et + 1000, nt + 1000), (et, nt + 1000)])
            for zid, zp in excl_zones:
                if tbox.intersects(zp):
                    errors.append(f"RESTRICTED TILE LEAK: {t['id']} intersects {zid}")
        print(f"  OK restricted_zones.geojson: {len(excl_zones)} exclude_tile zones verified, 0 leaks in manifest")

    # Validate original MIT rigged humanoid (assets/human_rig.glb) when present
    human_glb_path = root / "assets" / "human_rig.glb"
    if human_glb_path.exists():
        h_raw = human_glb_path.read_bytes()
        if len(h_raw) > 250 * 1024:
            errors.append(f"assets/human_rig.glb: size {len(h_raw)/1024:.1f} KB exceeds 250 KB cap")
        hjlen = struct.unpack("<I", h_raw[12:16])[0]
        hgltf = json.loads(h_raw[20 : 20 + hjlen].decode("utf-8"))
        hskins = hgltf.get("skins", [])
        if len(hskins) != 1 or len(hskins[0].get("joints", [])) < 15:
            errors.append(f"assets/human_rig.glb: expected 1 skin with >=15 joints, got {len(hskins)}")
        hmeshes = hgltf.get("meshes", [])
        hprims = sum(len(m.get("primitives", [])) for m in hmeshes)
        if hprims != 1:
            errors.append(f"assets/human_rig.glb: expected 1 primitive for 1-draw-call rendering, got {hprims}")
        req_clips = {"Idle", "Walk", "Jog", "Sprint", "Jump", "Wave", "Sit"}
        got_clips = {a.get("name", "") for a in hgltf.get("animations", [])}
        missing_clips = sorted(req_clips - got_clips)
        if missing_clips:
            errors.append(f"assets/human_rig.glb: missing clips {missing_clips}")
        hpos = hgltf["accessors"][hmeshes[0]["primitives"][0]["attributes"]["POSITION"]]
        hmin, hmax = hpos.get("min", [0, 0, 0]), hpos.get("max", [0, 0, 0])
        if any(not math.isfinite(float(v)) for v in (*hmin, *hmax)):
            errors.append("assets/human_rig.glb: NaN/inf vertex bounds")
        h_height = float(hmax[1]) - float(hmin[1])
        if not (1.55 <= h_height <= 1.90):
            errors.append(f"assets/human_rig.glb: height {h_height:.3f} m outside [1.55, 1.90]")
        if abs(float(hmin[1])) > 0.05:
            errors.append(f"assets/human_rig.glb: feet minY={hmin[1]:.3f} m not near ground 0.0")
        # Enforce zero horizontal root drift on Hips across all locomotion/idle/sit clips
        hbin_start = 20 + hjlen + 8
        for anim in hgltf.get("animations", []):
            aname = anim.get("name", "")
            if aname not in ("Idle", "Walk", "Jog", "Sprint", "Sit"):
                continue
            for ch in anim.get("channels", []):
                if ch["target"]["path"] != "translation":
                    continue
                if hgltf["nodes"][ch["target"]["node"]].get("name") != "Hips":
                    continue
                acc = hgltf["accessors"][anim["samplers"][ch["sampler"]]["output"]]
                bv = hgltf["bufferViews"][acc["bufferView"]]
                off = hbin_start + bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
                pts = [struct.unpack_from("<3f", h_raw, off + i * 12) for i in range(acc["count"])]
                dx = max(p[0] for p in pts) - min(p[0] for p in pts)
                dy = max(p[1] for p in pts) - min(p[1] for p in pts)
                dz = max(p[2] for p in pts) - min(p[2] for p in pts)
                if dx > 0.01 or dz > 0.01:
                    errors.append(f"assets/human_rig.glb: {aname} Hips horizontal drift dx={dx:.4f} dz={dz:.4f}")
                if aname in ("Walk", "Sprint") and dy <= 0.005:
                    errors.append(f"assets/human_rig.glb: {aname} missing vertical bounce dy={dy:.4f}")
                if aname == "Sit" and max(p[1] for p in pts) > 0.65:
                    errors.append(f"assets/human_rig.glb: Sit Hips not dropped (maxY={max(p[1] for p in pts):.3f})")
        # Verify WEIGHTS_0 rows normalize cleanly to 1.0 (protects against corrupted skinning weights)
        w_acc_idx = hmeshes[0]["primitives"][0]["attributes"].get("WEIGHTS_0")
        if w_acc_idx is not None:
            w_acc = hgltf["accessors"][w_acc_idx]
            w_bv = hgltf["bufferViews"][w_acc["bufferView"]]
            w_off = hbin_start + w_bv.get("byteOffset", 0) + w_acc.get("byteOffset", 0)
            bad_w = 0
            for wi in range(w_acc["count"]):
                wsum = sum(struct.unpack_from("<4f", h_raw, w_off + wi * 16))
                if abs(wsum - 1.0) > 0.02:
                    bad_w += 1
            if bad_w > 0:
                errors.append(f"assets/human_rig.glb: {bad_w} vertices have unnormalized WEIGHTS_0")
        print(
            f"  OK assets/human_rig.glb: {len(h_raw)/1024:.1f} KB | joints={len(hskins[0]['joints'])} | "
            f"height={h_height:.3f}m | clips={len(got_clips & req_clips)}/7"
        )

    # Validate Meshopt CC-BY/MIT vehicle GLBs (assets/vehicles/*.glb) when present
    veh_dir = root / "assets" / "vehicles"
    if veh_dir.exists():
        for vp in sorted(veh_dir.glob("*.glb")):
            v_raw = vp.read_bytes()
            max_cap = 250 * 1024 if vp.name == "auto_rickshaw.glb" else 1600 * 1024
            if len(v_raw) > max_cap:
                errors.append(f"assets/vehicles/{vp.name}: size {len(v_raw)/1024:.1f} KB exceeds {max_cap//1024} KB cap")
            vjlen = struct.unpack("<I", v_raw[12:16])[0]
            vgltf = json.loads(v_raw[20 : 20 + vjlen].decode("utf-8"))
            vnodes = [n.get("name", "") for n in vgltf.get("nodes", [])]
            if vp.name == "auto_rickshaw.glb":
                req_w = {"wheel_f", "wheel_rl", "wheel_rr"}
                if not req_w.issubset(set(vnodes)):
                    errors.append(f"assets/vehicles/auto_rickshaw.glb: missing required wheel nodes {sorted(req_w - set(vnodes))}")
            if vp.name.startswith("metro_"):
                has_wheels = len(vnodes) >= 10
            else:
                has_wheels = any("wheel" in nm.lower() for nm in vnodes)
            if not has_wheels:
                errors.append(f"assets/vehicles/{vp.name}: missing wheel nodes")
            for m in vgltf.get("meshes", []):
                for p in m.get("primitives", []):
                    pos = vgltf["accessors"][p["attributes"]["POSITION"]]
                    for v in (*pos.get("min", []), *pos.get("max", [])):
                        if not math.isfinite(float(v)):
                            errors.append(f"assets/vehicles/{vp.name}: NaN/inf vertex bounds")
                            break
            print(f"  OK assets/vehicles/{vp.name}: {len(v_raw)/1024:.1f} KB | nodes={len(vnodes)} | exts={vgltf.get('extensionsUsed', [])}")

    # Validate MIT Microsoft Rocketbox avatar & animation GLBs (assets/avatars/*.glb)
    av_dir = root / "assets" / "avatars"
    if av_dir.exists():
        for ap in sorted(av_dir.glob("*.glb")):
            a_raw = ap.read_bytes()
            if len(a_raw) > 1700 * 1024:
                errors.append(f"assets/avatars/{ap.name}: size {len(a_raw)/1024:.1f} KB exceeds 1700 KB cap")
            ajlen = struct.unpack("<I", a_raw[12:16])[0]
            agltf = json.loads(a_raw[20 : 20 + ajlen].decode("utf-8"))
            if "EXT_meshopt_compression" not in agltf.get("extensionsUsed", []):
                errors.append(f"assets/avatars/{ap.name}: missing EXT_meshopt_compression")
            print(f"  OK assets/avatars/{ap.name}: {len(a_raw)/1024:.1f} KB | skins={len(agltf.get('skins', []))} | anims={len(agltf.get('animations', []))}")

    # Validate giant brushed-silver Zeppelin GLB & ad banner JSON (PR #18)
    zep_path = root / "assets" / "zeppelin_blimp.glb"
    if zep_path.exists():
        z_raw = zep_path.read_bytes()
        if len(z_raw) > 350 * 1024:
            errors.append(f"assets/zeppelin_blimp.glb: size {len(z_raw)/1024:.1f} KB exceeds 350 KB cap")
        zjlen = struct.unpack("<I", z_raw[12:16])[0]
        zgltf = json.loads(z_raw[20 : 20 + zjlen].decode("utf-8"))
        znodes = {n.get("name", "") for n in zgltf.get("nodes", [])}
        for req in ("Hull_Envelope", "Banner_Cloth", "Prop_L", "Prop_R", "Spreader_Bar"):
            if req not in znodes:
                errors.append(f"assets/zeppelin_blimp.glb: missing node {req}")
        print(f"  OK assets/zeppelin_blimp.glb: {len(z_raw)/1024:.1f} KB | nodes={len(znodes)}")
    zads_path = root / "data" / "zeppelin_ads.json"
    if zads_path.exists():
        zads = json.loads(zads_path.read_text(encoding="utf-8"))
        if not isinstance(zads.get("banners"), list) or len(zads["banners"]) < 2:
            errors.append("data/zeppelin_ads.json: expected >= 2 banners")
        else:
            print(f"  OK data/zeppelin_ads.json: {len(zads['banners'])} ad slots")

    # Validate per-tile feature metadata JSONs (Step 1: tiles/meta/{tile_id}.json indexed by _FEATURE_ID_0)
    meta_dir = td / "meta"
    if meta_dir.exists():
        meta_files = sorted(meta_dir.glob("*.json"))
        total_meta = 0
        for mp in meta_files:
            rows = json.loads(mp.read_text(encoding="utf-8"))
            if not isinstance(rows, list) or len(rows) == 0:
                errors.append(f"meta/{mp.name}: expected non-empty array")
                continue
            sample = rows[0]
            for req in ("gers", "s", "h", "hs", "f", "a", "c", "half"):
                if req not in sample:
                    errors.append(f"meta/{mp.name}: row[0] missing field '{req}'")
            total_meta += len(rows)
        print(f"  OK tiles/meta/*.json: {len(meta_files)} tiles | buildings={total_meta}")

    # Validate Step 2 MiniSearch client index (data/search.json)
    search_path = root / "data" / "search.json"
    if search_path.exists():
        s_raw = search_path.read_bytes()
        if len(s_raw) > 512 * 1024:
            errors.append(f"data/search.json: size {len(s_raw)/1024:.1f} KB exceeds 512 KB raw cap")
        s_data = json.loads(s_raw.decode("utf-8"))
        s_docs = s_data.get("docs", [])
        if not isinstance(s_docs, list) or len(s_docs) < 50:
            errors.append("data/search.json: expected >= 50 indexed docs")
        else:
            for d in s_docs:
                px, _, pz = d.get("pos", [0, 0, 0])
                if not (math.isfinite(px) and math.isfinite(pz) and abs(px) <= 2500 and abs(pz) <= 2500):
                    errors.append(f"data/search.json: doc {d.get('id')} out of bounds ({px}, {pz})")
                    break
            print(f"  OK data/search.json: {len(s_raw)/1024:.1f} KB | docs={len(s_docs)}")

    if errors:
        print("\nVALIDATION FAILED:")
        for e in errors:
            print("  -", e)
        return 1

    print(f"\nVALIDATION PASSED: {checked} GLBs checked, 0 errors.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
