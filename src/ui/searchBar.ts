import * as THREE from 'three';
import { gisState, runtime, state } from '../state/appState';
import {
  clearBuildingHighlight,
  flyToLandmark,
  openGisBuildingCard,
  openInfoCard,
} from '../gis/landmarks';
import { type CitySearchDoc, KIND_BADGE } from '../search/searchSchema';

/**
 * Minimal top-left collapsible city search powered by MiniSearch in a Web Worker
 * (0 main-thread frame drops, fuzzy typo tolerance, 3D highlight & unobstructed fly-to).
 * Shortcut: `/` opens search, `ArrowUp`/`ArrowDown` selects, `Enter` flies there, `Esc` closes.
 */
export function initCitySearch(): void {
  const leftStack = document.querySelector('.hud-top .left-stack');
  if (!leftStack || document.getElementById('city-search-wrap')) return;

  const wrap = document.createElement('div');
  wrap.id = 'city-search-wrap';
  wrap.style.cssText = 'pointer-events:auto;position:relative;width:186px;';

  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.id = 'btn-city-search';
  toggleBtn.className = 'btn';
  toggleBtn.textContent = '🔍 Search [/]';
  toggleBtn.style.cssText = 'width:118px;padding:6px 10px;font-size:11px;text-align:center;';

  const panel = document.createElement('div');
  panel.id = 'city-search-panel';
  panel.style.cssText =
    'display:none;margin-top:6px;width:270px;background:rgba(10,16,30,0.94);' +
    'border:1px solid rgba(56,189,248,0.45);border-radius:12px;padding:8px;' +
    'box-shadow:0 16px 38px rgba(0,0,0,0.55);';

  const input = document.createElement('input');
  input.type = 'search';
  input.id = 'city-search-input';
  input.placeholder = 'Search tower, mall, metro, office…';
  input.autocomplete = 'off';
  input.style.cssText =
    'width:100%;padding:7px 10px;border-radius:8px;border:1px solid rgba(148,163,184,0.35);' +
    'background:rgba(15,23,42,0.95);color:#f8fafc;font:500 12px/1.2 system-ui,sans-serif;outline:none;';

  const list = document.createElement('div');
  list.id = 'city-search-results';
  list.style.cssText =
    'margin-top:6px;max-height:240px;overflow-y:auto;display:flex;flex-direction:column;gap:3px;';

  panel.append(input, list);
  wrap.append(toggleBtn, panel);
  leftStack.appendChild(wrap);

  // Resolve absolute data/search.json URL relative to the page before passing to the Web Worker
  const dataUrl = new URL('data/search.json', window.location.href).toString();
  const worker = new Worker(new URL('../search/searchWorker.ts', import.meta.url), { type: 'module' });
  worker.postMessage({ type: 'init', url: dataUrl });

  let isOpen = false;
  let reqSeq = 0;
  let results: CitySearchDoc[] = [];
  let activeIdx = 0;

  const setOpen = (open: boolean) => {
    isOpen = open;
    panel.style.display = open ? 'block' : 'none';
    if (open) {
      input.focus();
      input.select();
      worker.postMessage({ type: 'query', reqId: ++reqSeq, q: input.value, limit: 8 });
    } else {
      input.blur();
    }
  };

  const navigateToDoc = (doc: CitySearchDoc) => {
    setOpen(false);
    // If backed by a loaded GIS tile feature row, highlight it in 3D & show full metadata card!
    if (doc.tile && doc.fid !== undefined) {
      const row = gisState.metaByTile.get(doc.tile)?.[doc.fid];
      if (row) {
        openGisBuildingCard(doc.tile, doc.fid, row);
        const dist = Math.max(60, Math.max(row.half[0], row.half[2]) * 2.4 + 34);
        const lookAt = new THREE.Vector3(doc.pos[0], Math.max(10, doc.h * 0.52), doc.pos[2]);
        const camPos = lookAt.clone().add(new THREE.Vector3(dist * 0.72, Math.max(24, doc.h * 0.52), dist * 0.72));
        flyToLandmark({ camPos, lookAt, signPos: null, signFwd: null, viewDist: dist });
        state.pitch = 0.0;
        state.targetPitch = 0.0;
        return;
      }
    }
    clearBuildingHighlight();
    const lookAt = new THREE.Vector3(doc.pos[0], Math.max(10, doc.h * 0.45), doc.pos[2]);
    const dist = doc.kind === 'road' ? 46 : Math.max(58, doc.h * 1.9 + 34);
    const camPos = lookAt.clone().add(new THREE.Vector3(dist * 0.65, Math.max(26, doc.h * 0.45), dist * 0.78));
    openInfoCard({
      title: doc.name,
      sub: doc.sub,
      meta: [KIND_BADGE[doc.kind], `${Math.round(doc.h)} m`],
      desc: doc.gers
        ? `Indexed Overture/OSM building (${doc.tile}) — click the tower directly once its tile streams in for full details.`
        : 'Real-world indexed destination in The Smart City · Gurugram 12 km² corridor.',
      secLabel: 'Search Match (Step 2)',
      tenants: [
        ...(doc.gers ? [`GERS: ${doc.gers.slice(0, 18)}…`] : []),
        ...(doc.tile ? [`Tile: ${doc.tile}`] : []),
        `Coords: ${doc.pos[0].toFixed(0)}, ${doc.pos[2].toFixed(0)}`,
      ],
      fly: { camPos, lookAt, signPos: null, signFwd: null, viewDist: dist },
    });
    flyToLandmark({ camPos, lookAt, signPos: null, signFwd: null, viewDist: dist });
    state.pitch = 0.0;
    state.targetPitch = 0.0;
    runtime.snapCamNextFrame = true;
  };

  const renderResults = () => {
    list.innerHTML = '';
    if (results.length === 0) {
      const empty = document.createElement('div');
      empty.textContent = 'No matches — try "Cyber Park", "Ambience", "Airtel"';
      empty.style.cssText = 'padding:8px;font-size:11px;color:#94a3b8;';
      list.appendChild(empty);
      return;
    }
    results.forEach((doc, idx) => {
      const row = document.createElement('button');
      row.type = 'button';
      const active = idx === activeIdx;
      row.style.cssText =
        `width:100%;text-align:left;cursor:pointer;padding:6px 8px;border-radius:7px;border:1px solid ${active ? 'rgba(56,189,248,0.65)' : 'transparent'};` +
        `background:${active ? 'rgba(2,132,199,0.28)' : 'rgba(30,41,59,0.45)'};color:#f8fafc;display:flex;justify-content:space-between;align-items:center;gap:8px;`;
      const left = document.createElement('div');
      left.style.cssText = 'min-width:0;';
      const title = document.createElement('div');
      title.textContent = doc.name;
      title.style.cssText = 'font:600 12px/1.25 system-ui,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
      const sub = document.createElement('div');
      sub.textContent = doc.sub;
      sub.style.cssText = 'font:500 10px/1.2 system-ui,sans-serif;color:#94a3b8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
      left.append(title, sub);
      const badge = document.createElement('span');
      badge.textContent = KIND_BADGE[doc.kind];
      badge.style.cssText = 'flex-shrink:0;font:700 9px/1 system-ui,sans-serif;padding:3px 6px;border-radius:999px;background:rgba(56,189,248,0.18);color:#7dd3fc;';
      row.append(left, badge);
      row.addEventListener('mouseenter', () => { activeIdx = idx; renderResults(); });
      row.addEventListener('click', (e) => {
        e.stopPropagation();
        navigateToDoc(doc);
      });
      list.appendChild(row);
    });
  };

  worker.addEventListener('message', (ev: MessageEvent) => {
    const msg = ev.data || {};
    if (msg.type === 'ready') {
      if (isOpen) worker.postMessage({ type: 'query', reqId: ++reqSeq, q: input.value, limit: 8 });
      return;
    }
    if (msg.type === 'results' && msg.reqId === reqSeq) {
      results = Array.isArray(msg.results) ? msg.results : [];
      activeIdx = 0;
      renderResults();
    }
  });

  toggleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setOpen(!isOpen);
    toggleBtn.blur();
  });

  input.addEventListener('input', () => {
    worker.postMessage({ type: 'query', reqId: ++reqSeq, q: input.value, limit: 8 });
  });

  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      setOpen(false);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (results.length > 0) { activeIdx = (activeIdx + 1) % results.length; renderResults(); }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (results.length > 0) { activeIdx = (activeIdx - 1 + results.length) % results.length; renderResults(); }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (results[activeIdx]) navigateToDoc(results[activeIdx]);
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement !== input) {
      e.preventDefault();
      setOpen(true);
    }
  });

  document.addEventListener('click', (e) => {
    if (isOpen && !wrap.contains(e.target as Node | null)) setOpen(false);
  });
}
