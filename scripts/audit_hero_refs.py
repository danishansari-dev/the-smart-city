"""Read-only audit of Three.js version, active loaders, and all GLB node/material refs in index.html."""

from __future__ import annotations

import json
import re
import struct
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HTML_PATH = ROOT / "index.html"
GLB_PATH = ROOT / "cybercity.glb"


def main() -> int:
    sources = [HTML_PATH]
    src_dir = ROOT / "src"
    if src_dir.exists():
        sources.extend(sorted(src_dir.rglob("*.ts")))
    html = "\n".join(p.read_text(encoding="utf-8") for p in sources if p.exists())

    print("=== THREE.JS & LOADERS ===")
    imports = re.findall(r'["\'](https?://[^"\']*three[^"\']*)["\']', html)
    for u in sorted(set(imports)):
        print(" ", u)
    for loader in ("GLTFLoader", "DRACOLoader", "MeshoptDecoder", "KTX2Loader", "RoomEnvironment", "UnrealBloomPass"):
        print(f"  {loader:18s}: {'YES' if loader in html else 'NO'}")

    print("\n=== NODE / PREFIX / MATERIAL REFERENCES IN index.html ===")
    patterns = {
        "startsWith": r"startsWith\(\s*'([^']+)'\s*\)",
        "exact_eq": r"obj\.name\s*===\s*'([^']+)'",
        "includes": r"obj\.name\.includes\(\s*'([^']+)'\s*\)",
        "material_eq": r"mname\s*===\s*'([^']+)'",
        "material_startsWith": r"mname\.startsWith\(\s*'([^']+)'\s*\)",
    }
    found: dict[str, list[str]] = {}
    for k, pat in patterns.items():
        vals = sorted(set(re.findall(pat, html)))
        found[k] = vals
        print(f"  {k}: {vals}")

    # Inspect Ground_Outer & Skyline_ nodes inside cybercity.glb
    raw = GLB_PATH.read_bytes()
    jlen = struct.unpack("<I", raw[12:16])[0]
    gltf = json.loads(raw[20 : 20 + jlen].decode("utf-8"))
    print("\n=== Ground_Outer & Skyline_ IN cybercity.glb ===")
    skyline_names = []
    for n in gltf.get("nodes", []):
        nm = n.get("name", "")
        if "Ground" in nm:
            print(f"  {nm}: translation={n.get('translation')} scale={n.get('scale')}")
        if nm.startswith("Skyline_"):
            skyline_names.append(nm)
    print(f"  Skyline_ node count: {len(skyline_names)}, sample: {skyline_names[:8]}")

    # Compute exact protected node allowlist (every node matched by any index.html rule)
    prefixes = tuple(found["startsWith"])
    exact = set(found["exact_eq"])
    inc = tuple(found["includes"])
    protected = []
    for n in gltf.get("nodes", []):
        nm = n.get("name", "")
        if nm in exact or (prefixes and nm.startswith(prefixes)) or any(sub in nm for sub in inc) or "Ground" in nm or "Road" in nm or "Sidewalk" in nm:
            protected.append(nm)
    print(f"\n=== PROTECTED NODES COUNT: {len(protected)} / {len(gltf.get('nodes', []))} ===")

    # Save audit JSON for safe non-destructive optimize script
    out = ROOT / "build" / "hero_audit.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(
        json.dumps(
            {
                "imports": sorted(set(imports)),
                "loaders": {k: (k in html) for k in ("GLTFLoader", "DRACOLoader", "MeshoptDecoder", "KTX2Loader")},
                "patterns": found,
                "protected_nodes": sorted(set(protected)),
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    print(f"Saved: {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
