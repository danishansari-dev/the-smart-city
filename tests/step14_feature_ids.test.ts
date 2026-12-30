import { describe, expect, it } from 'vitest';
import {
  GURUGRAM_STYLE_LABELS,
  formatHeightSource,
  isGisBuildingMaterial,
  normalizeFeatureId,
} from '../src/gis/buildingMeta';

describe('Step 1 · Per-Building _FEATURE_ID_0 & Metadata Schema', () => {
  it('selects only building wall/roof materials and rejects roads/parks/viaducts/accents', () => {
    expect(isGisBuildingMaterial('mat_glass_office')).toBe(true);
    expect(isGisBuildingMaterial('mat_concrete_commercial')).toBe(true);
    expect(isGisBuildingMaterial('mat_residential')).toBe(true);
    expect(isGisBuildingMaterial('mat_utility_low')).toBe(true);
    expect(isGisBuildingMaterial('mat_roof_cap')).toBe(true);
    expect(isGisBuildingMaterial('mat_lod2_walls')).toBe(true);
    expect(isGisBuildingMaterial('mat_lod2_roof')).toBe(true);

    expect(isGisBuildingMaterial('mat_road_major')).toBe(false);
    expect(isGisBuildingMaterial('mat_road_minor')).toBe(false);
    expect(isGisBuildingMaterial('mat_park_green')).toBe(false);
    expect(isGisBuildingMaterial('mat_infra_elevated')).toBe(false);
    expect(isGisBuildingMaterial('mat_rooftop_accent')).toBe(false);
  });

  it('rounds float vertex feature IDs safely and rejects -1/NaN non-building markers', () => {
    expect(normalizeFeatureId(0)).toBe(0);
    expect(normalizeFeatureId(42.0001)).toBe(42);
    expect(normalizeFeatureId(573.99)).toBe(574);
    expect(normalizeFeatureId(-1)).toBe(-1);
    expect(normalizeFeatureId(Number.NaN)).toBe(-1);
  });

  it('maps all 5 Gurugram style zones and height provenance labels cleanly', () => {
    for (let i = 0; i < 5; i++) {
      expect(GURUGRAM_STYLE_LABELS[i]).toBeTruthy();
    }
    expect(formatHeightSource('osm:height')).toBe('OSM Surveyed');
    expect(formatHeightSource('osm:levels')).toBe('OSM Floors');
    expect(formatHeightSource('google_ob25d:2023')).toBe('Google 2.5D (2023)');
    expect(formatHeightSource('default:class_area')).toBe('Class Default');
  });
});
