import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { type CitySearchPayload, createCitySearchIndex, queryCitySearch } from '../src/search/searchSchema';

describe('Step 2 · MiniSearch Off-Main-Thread Index & Schema', () => {
  const payload = JSON.parse(
    readFileSync(path.resolve(__dirname, '../data/search.json'), 'utf-8'),
  ) as CitySearchPayload;
  const idx = createCitySearchIndex(payload.docs);

  it('contains hero spots, landmarks, metro stations, and named GIS buildings within bounds', () => {
    expect(payload.docs.length).toBeGreaterThanOrEqual(100);
    for (const d of payload.docs) {
      expect(d.id).toBeTruthy();
      expect(d.name).toBeTruthy();
      expect(d.pos).toHaveLength(3);
      expect(Math.abs(d.pos[0])).toBeLessThanOrEqual(2500);
      expect(Math.abs(d.pos[2])).toBeLessThanOrEqual(2500);
    }
  });

  it('matches exact and typoed queries quickly via fuzzy prefix MiniSearch', () => {
    const exact = queryCitySearch(idx, payload.docs, 'Cyber Park', 5);
    expect(exact[0]?.name.toLowerCase()).toContain('cyber park');

    const typo = queryCitySearch(idx, payload.docs, 'ambince mal', 5);
    expect(typo.some((r) => r.name.toLowerCase().includes('ambience mall'))).toBe(true);

    const bldg = queryCitySearch(idx, payload.docs, 'Bharti Airtel', 5);
    expect(bldg.some((r) => r.name.toLowerCase().includes('airtel'))).toBe(true);
    expect(bldg[0]?.gers).toBeTruthy();
    expect(bldg[0]?.tile).toBeTruthy();
  });
});
