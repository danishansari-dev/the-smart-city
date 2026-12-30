/**
 * Copies static runtime GLBs, OGC 3D Tiles, and GIS JSON configs into dist/
 * without altering repository paths used by the 19 Python scripts or R2 sync.
 */
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
mkdirSync(dist, { recursive: true });

// Keep exact URLs (/cybercity.glb, /tiles/..., /data/...) identical to v0.9-rapier-drive-mode
// preview/cybercity.opt.glb has been promoted to root cybercity.glb so dist/ avoids duplicate uploads.
const entries = [
  { src: 'cybercity.glb', dest: 'cybercity.glb' },
  { src: 'assets', dest: 'assets' },
  { src: 'tiles', dest: 'tiles' },
  {
    src: 'data',
    dest: 'data',
    filter: (srcPath) => !srcPath.includes(`${path.sep}cache`),
  },
];

// Optional Cloudflare Pages headers file (prevents stale index.html caching after deploys)
if (existsSync(path.join(root, 'public', '_headers'))) {
  entries.push({ src: path.join('public', '_headers'), dest: '_headers' });
}

for (const entry of entries) {
  const from = path.join(root, entry.src);
  const to = path.join(dist, entry.dest);
  if (!existsSync(from)) {
    throw new Error(`Missing required static asset: ${entry.src}`);
  }
  cpSync(from, to, {
    recursive: true,
    force: true,
    filter: entry.filter,
  });
}

console.log('[copy-static] Copied cybercity.glb, assets/, tiles/, data/ -> dist/');
