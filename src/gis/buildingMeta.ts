/**
 * Pure zero-DOM types and lookup helpers for Step 1 per-building metadata
 * indexed by the GLB `_FEATURE_ID_0` vertex attribute (loaded as `_feature_id_0` in Three.js 0.169).
 */

export interface BuildingMetaRow {
  /** Stable Overture GERS UUID (used as canonical key for overrides & search) */
  gers: string;
  /** Architectural style ID (0..4, matching scripts/style_classifier.py) */
  s: number;
  /** Extruded building height in meters */
  h: number;
  /** Height provenance (osm:height | osm:levels | overture:height | google_ob25d:2023 | default:class_area) */
  hs: string;
  /** Estimated floor count */
  f: number;
  /** Footprint area in square meters */
  a: number;
  /** Tile-local glTF Y-up center [x, y, z] in meters */
  c: [number, number, number];
  /** Tile-local half-extents [hx, hy, hz] in meters */
  half: [number, number, number];
  /** Optional real-world OSM / Overture building name */
  n?: string;
  /** Optional OSM building class */
  cls?: string;
}

export const GURUGRAM_STYLE_LABELS: Record<number, string> = {
  0: 'Glass Office',
  1: 'Retail & Mall',
  2: 'Builder Floor',
  3: 'Urban Village',
  4: 'Industrial',
};

export const GIS_BUILDING_MAT_NAMES = new Set<string>([
  'mat_glass_office',
  'mat_concrete_commercial',
  'mat_residential',
  'mat_utility_low',
  'mat_roof_cap',
  'mat_lod2_walls',
  'mat_lod2_roof',
]);

/**
 * Returns whether a streamed GLB material name belongs to a selectable building mesh.
 * Excludes roads, parks, viaducts, and LED crown accents so clicking streets never selects building #0.
 */
export function isGisBuildingMaterial(matName: string): boolean {
  return GIS_BUILDING_MAT_NAMES.has(matName);
}

/**
 * Resolves a rounded integer feature ID from a raw float attribute value.
 * @param rawValue - Value read from `_feature_id_0` / `_FEATURE_ID_0`
 * @returns Non-negative integer index into `tiles/meta/{tileId}.json`, or -1 if invalid/non-building
 */
export function normalizeFeatureId(rawValue: number): number {
  if (!Number.isFinite(rawValue) || rawValue < -0.5) return -1;
  return Math.round(rawValue);
}

/**
 * Formats a concise human-readable height provenance badge for the building inspector card.
 */
export function formatHeightSource(hs: string): string {
  if (hs === 'osm:height') return 'OSM Surveyed';
  if (hs === 'osm:levels') return 'OSM Floors';
  if (hs === 'overture:height') return 'Overture Height';
  if (hs === 'overture:num_floors') return 'Overture Floors';
  if (hs.startsWith('google_ob25d')) return 'Google 2.5D (2023)';
  return 'Class Default';
}
