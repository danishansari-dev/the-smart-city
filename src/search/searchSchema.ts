import MiniSearch from 'minisearch';

export type SearchDocKind = 'hero' | 'landmark' | 'building' | 'metro' | 'road';

export interface CitySearchDoc {
  id: string;
  gers?: string;
  kind: SearchDocKind;
  name: string;
  sub: string;
  alt: string[];
  tile?: string;
  fid?: number;
  /** World-space target center [x, y, z] in Hero coordinates */
  pos: [number, number, number];
  /** Building/structure height in meters for fly-to framing */
  h: number;
}

export interface CitySearchPayload {
  version: string;
  count: number;
  attribution: string;
  docs: CitySearchDoc[];
}

export const KIND_BADGE: Record<SearchDocKind, string> = {
  hero: 'Plaza',
  landmark: 'Landmark',
  building: 'Building',
  metro: 'Metro',
  road: 'Road',
};

/**
 * Builds an in-memory MiniSearch index configured for fuzzy prefix matching
 * across Gurugram landmarks, named GIS buildings, Rapid Metro stations, and roads.
 */
export function createCitySearchIndex(docs: CitySearchDoc[]): MiniSearch<CitySearchDoc> {
  const ms = new MiniSearch<CitySearchDoc>({
    idField: 'id',
    fields: ['name', 'alt', 'sub'],
    storeFields: ['id', 'gers', 'kind', 'name', 'sub', 'tile', 'fid', 'pos', 'h'],
    extractField: (doc, fieldName) => {
      if (fieldName === 'alt') return Array.isArray(doc.alt) ? doc.alt.join(' ') : '';
      return String((doc as unknown as Record<string, unknown>)[fieldName] ?? '');
    },
    searchOptions: {
      boost: { name: 3.5, alt: 2.0, sub: 1.0 },
      prefix: true,
      fuzzy: 0.2,
    },
  });
  ms.addAll(docs);
  return ms;
}

/**
 * Runs a ranked search query against the MiniSearch index, returning up to `limit` hits.
 * Empty query returns curated hero spots & landmarks for immediate discovery.
 */
export function queryCitySearch(
  index: MiniSearch<CitySearchDoc>,
  allDocs: CitySearchDoc[],
  rawQuery: string,
  limit = 8,
): CitySearchDoc[] {
  const q = rawQuery.trim();
  if (!q) {
    return allDocs.filter((d) => d.kind === 'hero' || d.kind === 'landmark').slice(0, limit);
  }
  const hits = index.search(q).slice(0, limit);
  return hits.map((hit) => ({
    id: String(hit.id),
    gers: hit.gers as string | undefined,
    kind: hit.kind as SearchDocKind,
    name: String(hit.name),
    sub: String(hit.sub),
    alt: [],
    tile: hit.tile as string | undefined,
    fid: hit.fid as number | undefined,
    pos: hit.pos as [number, number, number],
    h: Number(hit.h ?? 20),
  }));
}
