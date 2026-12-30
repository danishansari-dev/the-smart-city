import * as THREE from 'three';

export type VehicleLiveryKind = 'solid' | 'racing_stripe' | 'two_tone' | 'taxi' | 'police';

export interface VehicleSkin {
  id: string;
  name: string;
  hex: number;
  accentHex?: number;
  livery: VehicleLiveryKind;
  metalness: number;
  roughness: number;
  clearcoat: number;
  clearcoatRoughness: number;
}

/**
 * Curated 14-skin Vice City-inspired 80s coastal & hyper-gloss palette.
 * 100% original procedural finishes (0 KB external textures, zero trademark rips).
 */
export const VEHICLE_SKINS: readonly VehicleSkin[] = [
  { id: 'miami_coral', name: 'Miami Coral', hex: 0xfb4f78, livery: 'solid', metalness: 0.72, roughness: 0.14, clearcoat: 1.0, clearcoatRoughness: 0.04 },
  { id: 'vice_aqua', name: 'Electric Aqua', hex: 0x06d6d6, livery: 'solid', metalness: 0.70, roughness: 0.14, clearcoat: 1.0, clearcoatRoughness: 0.04 },
  { id: 'cobalt_stripe', name: 'Cobalt GT', hex: 0x2563eb, accentHex: 0xf8fafc, livery: 'racing_stripe', metalness: 0.78, roughness: 0.14, clearcoat: 1.0, clearcoatRoughness: 0.04 },
  { id: 'sunset_orange', name: 'Sunset Orange', hex: 0xff6b2b, accentHex: 0xfef3c7, livery: 'racing_stripe', metalness: 0.68, roughness: 0.15, clearcoat: 1.0, clearcoatRoughness: 0.05 },
  { id: 'miami_mint', name: 'Vice Mint', hex: 0x2ee6a6, livery: 'solid', metalness: 0.60, roughness: 0.16, clearcoat: 1.0, clearcoatRoughness: 0.05 },
  { id: 'candy_crimson', name: 'Candy Crimson', hex: 0xe11d48, livery: 'solid', metalness: 0.80, roughness: 0.13, clearcoat: 1.0, clearcoatRoughness: 0.04 },
  { id: 'testarossa_white', name: 'Pearl White', hex: 0xf8fafc, accentHex: 0xfb4f78, livery: 'two_tone', metalness: 0.35, roughness: 0.12, clearcoat: 1.0, clearcoatRoughness: 0.03 },
  { id: 'canary_yellow', name: 'Canary Yellow', hex: 0xfacc15, livery: 'solid', metalness: 0.45, roughness: 0.16, clearcoat: 1.0, clearcoatRoughness: 0.05 },
  { id: 'midnight_violet', name: 'Midnight Violet', hex: 0x7c3aed, accentHex: 0x22d3ee, livery: 'two_tone', metalness: 0.82, roughness: 0.15, clearcoat: 1.0, clearcoatRoughness: 0.04 },
  { id: 'neon_magenta', name: 'Flamingo Pink', hex: 0xec4899, livery: 'solid', metalness: 0.58, roughness: 0.18, clearcoat: 0.95, clearcoatRoughness: 0.06 },
  { id: 'emerald_coast', name: 'Emerald Coast', hex: 0x10b981, livery: 'solid', metalness: 0.72, roughness: 0.16, clearcoat: 1.0, clearcoatRoughness: 0.05 },
  { id: 'champagne_gold', name: 'Champagne Gold', hex: 0xeab308, livery: 'solid', metalness: 0.86, roughness: 0.18, clearcoat: 1.0, clearcoatRoughness: 0.05 },
  { id: 'taxi_cab', name: 'Cab Checker', hex: 0xfbbf24, accentHex: 0x0f172a, livery: 'taxi', metalness: 0.35, roughness: 0.22, clearcoat: 0.85, clearcoatRoughness: 0.08 },
  { id: 'metro_police', name: 'Cruiser', hex: 0xf1f5f9, accentHex: 0x0f172a, livery: 'police', metalness: 0.42, roughness: 0.18, clearcoat: 0.95, clearcoatRoughness: 0.05 },
];

const _liveryTexCache = new Map<string, THREE.CanvasTexture>();
const _paintMatPool = new Map<string, THREE.MeshPhysicalMaterial>();

/**
 * Generates a compact cached 256×256 procedural Canvas livery map (0 KB network asset).
 * Returns null in headless Node environments without `document`.
 */
function getLiveryTexture(skin: VehicleSkin): THREE.CanvasTexture | null {
  if (skin.livery === 'solid' || typeof document === 'undefined') return null;
  const cached = _liveryTexCache.get(skin.id);
  if (cached) return cached;

  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  const base = `#${skin.hex.toString(16).padStart(6, '0')}`;
  const accent = `#${(skin.accentHex ?? 0xffffff).toString(16).padStart(6, '0')}`;

  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 256);

  if (skin.livery === 'racing_stripe') {
    // Classic twin center racing stripes + thin pinstripes
    ctx.fillStyle = accent;
    ctx.fillRect(104, 0, 18, 256);
    ctx.fillRect(134, 0, 18, 256);
    ctx.fillRect(96, 0, 4, 256);
    ctx.fillRect(156, 0, 4, 256);
  } else if (skin.livery === 'two_tone') {
    // Crisp 80s coastal lower split + double pinstripe band
    ctx.fillStyle = accent;
    ctx.fillRect(0, 154, 256, 102);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 146, 256, 6);
    ctx.fillRect(0, 160, 256, 3);
  } else if (skin.livery === 'taxi') {
    // Classic yellow & black checker belt around the body
    ctx.fillStyle = '#111827';
    for (let x = 0; x < 256; x += 16) {
      ctx.fillRect(x, 112, 8, 12);
      ctx.fillRect(x + 8, 124, 8, 12);
    }
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 108, 256, 4);
    ctx.fillRect(0, 136, 256, 4);
  } else if (skin.livery === 'police') {
    // High-contrast navy/white cruiser band with gold hairline trim
    ctx.fillStyle = accent;
    ctx.fillRect(0, 128, 256, 128);
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(0, 122, 256, 6);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(0, 116, 256, 4);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  _liveryTexCache.set(skin.id, tex);
  return tex;
}

/**
 * Looks up a Vice City skin by ID, falling back to the first vibrant skin.
 */
export function getVehicleSkin(skinId?: string): VehicleSkin {
  if (!skinId) return VEHICLE_SKINS[0];
  return VEHICLE_SKINS.find((s) => s.id === skinId) ?? VEHICLE_SKINS[0];
}

/**
 * Finds the closest matching skin entry for a raw RGB hex color (or defaults to Miami Coral).
 */
export function getVehicleSkinByHex(hex?: number): VehicleSkin {
  if (hex === undefined) return VEHICLE_SKINS[0];
  const exact = VEHICLE_SKINS.find((s) => s.hex === hex);
  if (exact) return exact;
  const r0 = (hex >> 16) & 0xff, g0 = (hex >> 8) & 0xff, b0 = hex & 0xff;
  let best = VEHICLE_SKINS[0];
  let bestD = Infinity;
  for (const s of VEHICLE_SKINS) {
    const dr = ((s.hex >> 16) & 0xff) - r0;
    const dg = ((s.hex >> 8) & 0xff) - g0;
    const db = (s.hex & 0xff) - b0;
    const d = dr * dr + dg * dg + db * db;
    if (d < bestD) { bestD = d; best = s; }
  }
  return best;
}

/**
 * Cycles to the next (or previous) skin ID in `VEHICLE_SKINS`.
 */
export function cycleVehicleSkinId(currentId?: string, step = 1): string {
  const idx = Math.max(0, VEHICLE_SKINS.findIndex((s) => s.id === currentId));
  const next = (idx + step + VEHICLE_SKINS.length) % VEHICLE_SKINS.length;
  return VEHICLE_SKINS[next].id;
}

/**
 * Returns a pooled glossy `MeshPhysicalMaterial` for a vehicle skin (clearcoat + optional
 * procedural Canvas livery map) so multiple vehicles reuse GPU materials cleanly.
 */
export function getPooledPaintMaterial(
  skin: VehicleSkin,
  options?: { overrideHex?: number; useLiveryMap?: boolean },
): THREE.MeshPhysicalMaterial {
  const useMap = Boolean(options?.useLiveryMap && skin.livery !== 'solid');
  const hex = options?.overrideHex ?? skin.hex;
  const key = `${skin.id}:${hex.toString(16)}:${useMap ? 1 : 0}`;
  const existing = _paintMatPool.get(key);
  if (existing) return existing;

  const map = useMap ? getLiveryTexture(skin) : null;
  const mat = new THREE.MeshPhysicalMaterial({
    color: map ? 0xffffff : hex,
    map,
    metalness: skin.metalness,
    roughness: skin.roughness,
    clearcoat: skin.clearcoat,
    clearcoatRoughness: skin.clearcoatRoughness,
    envMapIntensity: 1.55,
  });
  _paintMatPool.set(key, mat);
  return mat;
}
