"""Safe Cloudflare R2 tile sync script (defaults to --dry-run, zero billing/creds needed).

Always executes scripts/validate_tiles.py as a mandatory pre-flight gate before
planning or executing uploads.

Usage:
  python scripts/sync_tiles_r2.py               # safe dry-run (writes build/r2_sync_plan.json)
  python scripts/sync_tiles_r2.py --dry-run     # explicit dry-run
  python scripts/sync_tiles_r2.py --execute     # requires R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TILES_DIR = ROOT / "tiles"
PLAN_OUT = ROOT / "build" / "r2_sync_plan.json"
KEY_PREFIX = "v1/tiles"
R2_FREE_TIER_BYTES = 10 * 1024**3  # 10 GB


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def collect_uploads(tiles_dir: Path) -> list[dict]:
    items = []
    glbs = sorted(tiles_dir.glob("*_lod*.meshopt.glb"))
    for p in glbs:
        items.append({
            "local_path": str(p.relative_to(ROOT)).replace("\\", "/"),
            "r2_key": f"{KEY_PREFIX}/{p.name}",
            "content_type": "model/gltf-binary",
            "cache_control": "public, max-age=31536000, immutable",
            "bytes": p.stat().st_size,
            "sha256": sha256_file(p),
        })
    for mname in ("tileset.json", "manifest.json", "env_scatter.json", "traffic_paths.json", "road_details.json"):
        p = tiles_dir / mname
        if p.exists():
            items.append({
                "local_path": str(p.relative_to(ROOT)).replace("\\", "/"),
                "r2_key": f"{KEY_PREFIX}/{p.name}",
                "content_type": "application/json",
                "cache_control": "public, max-age=300, stale-while-revalidate=86400",
                "bytes": p.stat().st_size,
                "sha256": sha256_file(p),
            })
    fk = tiles_dir / "assets" / "foliage_kit.glb"
    if fk.exists():
        items.append({
            "local_path": str(fk.relative_to(ROOT)).replace("\\", "/"),
            "r2_key": f"{KEY_PREFIX}/assets/{fk.name}",
            "content_type": "model/gltf-binary",
            "cache_control": "public, max-age=31536000, immutable",
            "bytes": fk.stat().st_size,
            "sha256": sha256_file(fk),
        })
    return items


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--tiles-dir", default="tiles", help="Directory containing GLBs, manifest.json, and tileset.json")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true", default=True, help="Plan only (default, zero network calls)")
    mode.add_argument("--execute", action="store_true", help="Upload to Cloudflare R2 (requires env credentials)")
    args = parser.parse_args()
    do_execute = bool(args.execute)
    tiles_dir = (ROOT / args.tiles_dir).resolve()

    # Mandatory pre-flight validation gate (including restricted-zone checks)
    print("[sync_r2] Running mandatory validate_tiles.py pre-flight gate...")
    res = subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "validate_tiles.py"), "--tiles-dir", str(tiles_dir), "--root", str(ROOT)],
    )
    if res.returncode != 0:
        print("[sync_r2] ABORTED: validate_tiles.py failed.")
        return res.returncode

    items = collect_uploads(tiles_dir)
    total_bytes = sum(it["bytes"] for it in items)
    glb_items = [it for it in items if it["r2_key"].endswith(".glb")]
    glb_bytes = sum(it["bytes"] for it in glb_items)
    num_tiles = max(1, len(glb_items) // 2)
    avg_per_tile = glb_bytes / num_tiles
    projected_2700_gb = (avg_per_tile * 2700) / (1024**3)
    free_pct = 100.0 * total_bytes / R2_FREE_TIER_BYTES

    plan = {
        "mode": "execute" if do_execute else "dry-run",
        "key_prefix": KEY_PREFIX,
        "file_count": len(items),
        "glb_tile_count": num_tiles,
        "total_bytes": total_bytes,
        "total_mb": round(total_bytes / (1024**2), 3),
        "avg_kb_per_tile_lod1_lod2": round(avg_per_tile / 1024, 1),
        "r2_free_tier_pct": round(free_pct, 4),
        "projected_2700_ncr_gb": round(projected_2700_gb, 3),
        "projected_2700_free_tier_pct": round(100.0 * projected_2700_gb / 10.0, 1),
        "items": items,
    }
    PLAN_OUT.parent.mkdir(parents=True, exist_ok=True)
    PLAN_OUT.write_text(json.dumps(plan, indent=2), encoding="utf-8")

    print("\n=== CLOUDFLARE R2 SYNC PLAN ===")
    print(f"  Mode:                      {plan['mode']}")
    print(f"  Files queued:              {plan['file_count']} ({len(glb_items)} GLBs + {len(items)-len(glb_items)} manifests)")
    print(f"  Total size:                {plan['total_mb']:.3f} MB ({total_bytes:,} bytes)")
    print(f"  R2 Free Tier (10 GB) used: {plan['r2_free_tier_pct']:.4f}%")
    print(f"  Avg per 1 km² (L1+L2):     {plan['avg_kb_per_tile_lod1_lod2']:.1f} KB")
    print(f"  Projected 2,700 NCR tiles: {plan['projected_2700_ncr_gb']:.3f} GB ({plan['projected_2700_free_tier_pct']:.1f}% of 10 GB free tier, $0 egress)")
    print(f"  Plan saved:                {PLAN_OUT}")

    if not do_execute:
        print("\n[sync_r2] DRY-RUN COMPLETE — zero network calls made, zero credentials read.")
        return 0

    required_env = ["R2_ACCOUNT_ID", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"]
    missing = [k for k in required_env if not os.environ.get(k)]
    if missing:
        print(f"[sync_r2] ABORTED: Missing required env vars for --execute: {', '.join(missing)}")
        return 2

    import boto3  # lazy import only on explicit --execute

    s3 = boto3.client(
        "s3",
        endpoint_url=f"https://{os.environ['R2_ACCOUNT_ID']}.r2.cloudflarestorage.com",
        aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"],
        aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"],
        region_name="auto",
    )
    bucket = os.environ["R2_BUCKET"]
    for it in items:
        local_file = ROOT / it["local_path"]
        s3.upload_file(
            str(local_file),
            bucket,
            it["r2_key"],
            ExtraArgs={"ContentType": it["content_type"], "CacheControl": it["cache_control"]},
        )
        print(f"  uploaded {it['r2_key']} ({it['bytes']/1024:.1f} KB)")
    print(f"\n[sync_r2] UPLOAD COMPLETE: {len(items)} files synced to r2://{bucket}/{KEY_PREFIX}/")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
