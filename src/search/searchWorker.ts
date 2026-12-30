import { type CitySearchDoc, type CitySearchPayload, createCitySearchIndex, queryCitySearch } from './searchSchema';
import type MiniSearch from 'minisearch';

let index: MiniSearch<CitySearchDoc> | null = null;
let docs: CitySearchDoc[] = [];

async function init(dataUrl: string): Promise<void> {
  try {
    const resp = await fetch(dataUrl);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const payload = (await resp.json()) as CitySearchPayload;
    docs = Array.isArray(payload.docs) ? payload.docs : [];
    index = createCitySearchIndex(docs);
    self.postMessage({ type: 'ready', count: docs.length });
  } catch (err) {
    self.postMessage({ type: 'error', message: String(err) });
  }
}

self.addEventListener('message', (ev: MessageEvent) => {
  const msg = ev.data || {};
  if (msg.type === 'init') {
    void init(String(msg.url || '../data/search.json'));
    return;
  }
  if (msg.type === 'query') {
    if (!index) {
      self.postMessage({ type: 'results', reqId: msg.reqId, results: [] });
      return;
    }
    const results = queryCitySearch(index, docs, String(msg.q || ''), Number(msg.limit || 8));
    self.postMessage({ type: 'results', reqId: msg.reqId, results });
  }
});
