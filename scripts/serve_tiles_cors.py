"""Zero-billing local CORS server mirroring Cloudflare R2 headers from config/r2_cors.json.

Usage:
  python scripts/serve_tiles_cors.py --port 8787 --dir tiles
"""

from __future__ import annotations

import argparse
import functools
import json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CORS_CFG = json.loads((ROOT / "config" / "r2_cors.json").read_text(encoding="utf-8"))[0]
ALLOWED_ORIGINS = set(CORS_CFG["AllowedOrigins"])


class R2MirrorHandler(SimpleHTTPRequestHandler):
    def end_headers(self) -> None:
        origin = self.headers.get("Origin", "")
        if origin in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", ", ".join(CORS_CFG["AllowedMethods"]))
        self.send_header("Access-Control-Allow-Headers", ", ".join(CORS_CFG["AllowedHeaders"]))
        self.send_header("Access-Control-Expose-Headers", ", ".join(CORS_CFG["ExposeHeaders"]))
        self.send_header("Access-Control-Max-Age", str(CORS_CFG["MaxAgeSeconds"]))

        path = self.path.split("?", 1)[0]
        if path.endswith(".glb"):
            self.send_header("Cache-Control", "public, max-age=31536000, immutable")
        elif path.endswith(".json"):
            self.send_header("Cache-Control", "public, max-age=300, stale-while-revalidate=86400")
        super().end_headers()

    def guess_type(self, path: str) -> str:
        if path.endswith(".glb"):
            return "model/gltf-binary"
        if path.endswith(".json"):
            return "application/json"
        return super().guess_type(path)

    def do_OPTIONS(self) -> None:  # noqa: N802
        self.send_response(204)
        self.end_headers()

    def log_message(self, format: str, *args) -> None:  # noqa: A002
        print(f"[R2-CORS] {self.address_string()} - {format % args}")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8787)
    parser.add_argument("--dir", default="tiles")
    args = parser.parse_args()

    serve_dir = str((ROOT / args.dir).resolve())
    handler = functools.partial(R2MirrorHandler, directory=serve_dir)
    httpd = ThreadingHTTPServer(("127.0.0.1", args.port), handler)
    print(f"[R2-CORS] Serving {serve_dir} on http://127.0.0.1:{args.port}/ (mirrors config/r2_cors.json)")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
