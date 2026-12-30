/**
 * GTA-style full-screen interactive Delhi-NCR regional map ([M] hotkey or Map button).
 * Unifies Gurugram, New Delhi, Noida, Faridabad, and Ghaziabad with real-world highways,
 * Yamuna river, Metro corridors, restricted defense zone marker (India 2021 Geospatial
 * Guidelines), live player marker, and 1-click teleport into the built 12 km² 3D corridor.
 */

export interface NcrLandmarkPin {
  id: string;
  label: string;
  city: 'Delhi' | 'Gurugram' | 'Noida' | 'NCR';
  /** Normalized regional coordinates [0..1] (x: West->East, y: North->South) */
  nx: number;
  ny: number;
  playable?: boolean;
  teleportKey?: string;
}

export const NCR_PINS: readonly NcrLandmarkPin[] = [
  { id: 'cyberhub', label: 'DLF CyberHub (3D Live)', city: 'Gurugram', nx: 0.30, ny: 0.67, playable: true, teleportKey: 'gate' },
  { id: 'gateway', label: 'Gateway Tower (3D)', city: 'Gurugram', nx: 0.27, ny: 0.66, playable: true, teleportKey: 'gateway' },
  { id: 'metro_ggn', label: 'Rapid Metro (3D)', city: 'Gurugram', nx: 0.31, ny: 0.70, playable: true, teleportKey: 'metro' },
  { id: 'nh48_hero', label: 'NH-48 Corridor (3D)', city: 'Gurugram', nx: 0.29, ny: 0.71, playable: true, teleportKey: 'road' },
  { id: 'sec29', label: 'Gurugram Sec 29', city: 'Gurugram', nx: 0.26, ny: 0.76 },
  { id: 'igi', label: 'IGI Airport (T3)', city: 'Delhi', nx: 0.32, ny: 0.54 },
  { id: 'cantt', label: 'Delhi Cantt (Restricted)', city: 'Delhi', nx: 0.37, ny: 0.48 },
  { id: 'cp', label: 'Connaught Place', city: 'Delhi', nx: 0.50, ny: 0.35 },
  { id: 'indiagate', label: 'India Gate', city: 'Delhi', nx: 0.53, ny: 0.41 },
  { id: 'qutub', label: 'Qutub Minar', city: 'Delhi', nx: 0.44, ny: 0.61 },
  { id: 'rohini', label: 'Rohini / North Delhi', city: 'Delhi', nx: 0.35, ny: 0.20 },
  { id: 'noida18', label: 'Noida Sec 18', city: 'Noida', nx: 0.71, ny: 0.49 },
  { id: 'noida62', label: 'Noida Sec 62 / IT Hub', city: 'Noida', nx: 0.76, ny: 0.35 },
  { id: 'ghaziabad', label: 'Ghaziabad / Indirapuram', city: 'NCR', nx: 0.79, ny: 0.25 },
  { id: 'faridabad', label: 'Faridabad', city: 'NCR', nx: 0.62, ny: 0.80 },
  { id: 'gnoida', label: 'Greater Noida', city: 'Noida', nx: 0.87, ny: 0.74 },
];

export interface NcrMapCallbacks {
  getPlayerXZ: () => { x: number; z: number; yaw: number };
  onTeleportKey: (tpKey: string) => void;
}

export function initNcrFullMap(cb: NcrMapCallbacks): { toggle: (force?: boolean) => void } {
  const overlay = document.createElement('div');
  overlay.id = 'ncr-map-overlay';
  overlay.style.cssText =
    'display:none;position:fixed;inset:0;z-index:80;background:rgba(5,9,18,0.92);backdrop-filter:blur(8px);' +
    'align-items:center;justify-content:center;flex-direction:column;gap:10px;padding:18px;';

  const header = document.createElement('div');
  header.style.cssText =
    'width:min(94vw,980px);display:flex;align-items:center;justify-content:space-between;color:#f8fafc;font:700 14px/1.2 system-ui,sans-serif;';
  header.innerHTML =
    '<span>🗺 DELHI · GURUGRAM · NOIDA — Unified Regional Map <small style="color:#94a3b8;font-weight:500;">(Live 3D active in 12 km² Gurugram zone · Delhi/Noida queued for R2 streaming)</small></span>';
  const closeBtn = document.createElement('button');
  closeBtn.className = 'btn';
  closeBtn.textContent = 'Close [M / Esc]';
  header.appendChild(closeBtn);

  const canvas = document.createElement('canvas');
  canvas.width = 980;
  canvas.height = 560;
  canvas.style.cssText =
    'width:min(94vw,980px);height:auto;border-radius:14px;border:1px solid rgba(56,189,248,0.45);' +
    'box-shadow:0 24px 60px rgba(0,0,0,0.65);cursor:pointer;background:#0a1222;';

  const legend = document.createElement('div');
  legend.style.cssText =
    'width:min(94vw,980px);display:flex;flex-wrap:wrap;gap:14px;color:#cbd5e1;font:600 11px/1 system-ui,sans-serif;';
  legend.innerHTML =
    '<span><i style="display:inline-block;width:10px;height:10px;background:#f59e0b;border-radius:2px;margin-right:5px;"></i>Live 3D Corridor (12 km² · Click to Jump)</span>' +
    '<span><i style="display:inline-block;width:10px;height:10px;background:#ef4444;border-radius:2px;margin-right:5px;"></i>Defense Restricted (No 3D Tiles)</span>' +
    '<span><i style="display:inline-block;width:14px;height:3px;background:#38bdf8;margin-right:5px;vertical-align:middle;"></i>Yamuna River</span>' +
    '<span><i style="display:inline-block;width:14px;height:3px;background:#eab308;margin-right:5px;vertical-align:middle;"></i>NH-48 / DND / Ring Rd</span>' +
    '<span><i style="display:inline-block;width:14px;height:3px;background:#22c55e;margin-right:5px;vertical-align:middle;"></i>Metro Lines</span>';

  overlay.append(header, canvas, legend);
  document.body.appendChild(overlay);

  const ctx = canvas.getContext('2d')!;
  let isOpen = false;

  const draw = () => {
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    // Subtle dark tactical GTA V/VI map grid
    ctx.fillStyle = '#0c1626';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(148,163,184,0.08)';
    ctx.lineWidth = 1;
    for (let x = 0; x < W; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (let y = 0; y < H; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

    // Regional urban mass silhouettes (Delhi, Gurugram, Noida, Faridabad, Ghaziabad)
    const drawBlob = (pts: Array<[number, number]>, fill: string, label: string, lx: number, ly: number) => {
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x * W, y * H) : ctx.lineTo(x * W, y * H)));
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = 'rgba(148,163,184,0.22)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = 'rgba(226,232,240,0.20)';
      ctx.font = '800 22px system-ui,sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(label, lx * W, ly * H);
    };

    drawBlob([[0.22, 0.14], [0.58, 0.12], [0.64, 0.44], [0.58, 0.68], [0.36, 0.65], [0.24, 0.48]], '#16243b', 'NEW DELHI', 0.45, 0.30);
    drawBlob([[0.12, 0.60], [0.37, 0.61], [0.40, 0.88], [0.16, 0.90]], '#1a2736', 'GURUGRAM', 0.24, 0.82);
    drawBlob([[0.64, 0.36], [0.92, 0.36], [0.94, 0.82], [0.68, 0.72]], '#152a36', 'NOIDA', 0.80, 0.57);
    drawBlob([[0.70, 0.14], [0.92, 0.14], [0.90, 0.34], [0.68, 0.34]], '#1b2234', 'GHAZIABAD', 0.80, 0.22);
    drawBlob([[0.50, 0.69], [0.69, 0.71], [0.71, 0.92], [0.48, 0.91]], '#1a2232', 'FARIDABAD', 0.59, 0.86);

    // Yamuna River winding North -> South between Delhi & Noida
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0.58 * W, 0.02 * H);
    ctx.bezierCurveTo(0.57 * W, 0.24 * H, 0.65 * W, 0.40 * H, 0.63 * W, 0.58 * H);
    ctx.bezierCurveTo(0.62 * W, 0.72 * H, 0.68 * W, 0.85 * H, 0.70 * W, 0.98 * H);
    ctx.stroke();

    // Major Expressways & Ring Roads (GTA highway ribbons)
    const drawRoad = (pts: Array<[number, number]>, color: string, width: number, dash: number[] = []) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.setLineDash(dash);
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x * W, y * H) : ctx.lineTo(x * W, y * H)));
      ctx.stroke();
      ctx.restore();
    };
    drawRoad([[0.06, 0.92], [0.22, 0.76], [0.30, 0.66], [0.38, 0.52], [0.49, 0.37]], '#eab308', 4.5); // NH-48
    drawRoad([[0.51, 0.43], [0.61, 0.45], [0.71, 0.49], [0.89, 0.76]], '#eab308', 3.5);             // DND + Noida-GrNoida
    drawRoad([[0.36, 0.24], [0.56, 0.24], [0.58, 0.49], [0.42, 0.53], [0.34, 0.38], [0.36, 0.24]], '#f59e0b', 2.5); // Ring Road
    drawRoad([[0.27, 0.65], [0.42, 0.62], [0.57, 0.57], [0.64, 0.48]], '#cbd5e1', 2.2, [6, 4]);    // MG Rd / Outer Ring
    // Metro Corridors
    drawRoad([[0.48, 0.16], [0.50, 0.35], [0.44, 0.61], [0.30, 0.67], [0.26, 0.76]], '#facc15', 2, [4, 4]); // Yellow + Rapid Metro
    drawRoad([[0.35, 0.36], [0.50, 0.35], [0.71, 0.49], [0.78, 0.47]], '#38bdf8', 2, [4, 4]);               // Blue Line
    drawRoad([[0.24, 0.64], [0.33, 0.64], [0.33, 0.73], [0.24, 0.73], [0.24, 0.64]], '#22c55e', 2);         // CyberCity Rapid Loop

    // Delhi Cantonment restricted defense zone marker (India 2021 Geospatial Guidelines)
    ctx.fillStyle = 'rgba(239,68,68,0.22)';
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(0.37 * W, 0.48 * H, 28, 20, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Live 3D Built 12 km² Gurugram Playable Corridor highlight box
    ctx.fillStyle = 'rgba(245,158,11,0.18)';
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(0.245 * W, 0.635 * H, 0.088 * W, 0.095 * H);
    ctx.fillRect(0.245 * W, 0.635 * H, 0.088 * W, 0.095 * H);

    // Draw landmark pins
    for (const pin of NCR_PINS) {
      const px = pin.nx * W;
      const py = pin.ny * H;
      ctx.beginPath();
      ctx.arc(px, py, pin.playable ? 6 : 4, 0, Math.PI * 2);
      ctx.fillStyle = pin.playable ? '#fbbf24' : (pin.id === 'cantt' ? '#ef4444' : '#38bdf8');
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = pin.playable ? '#fef08a' : '#e2e8f0';
      ctx.font = pin.playable ? '700 11px system-ui,sans-serif' : '600 10px system-ui,sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(pin.label, px + 9, py + 3);
    }

    // Live Player marker mapped across the full 12 km² Gurugram corridor box (-1600..+1600 m)
    const pl = cb.getPlayerXZ();
    const u = Math.max(0, Math.min(1, (pl.x + 1600) / 3200));
    const v = Math.max(0, Math.min(1, (pl.z + 1600) / 3200));
    const mx = (0.245 + u * 0.088) * W;
    const my = (0.635 + v * 0.095) * H;
    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(-pl.yaw);
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(0, -8); ctx.lineTo(5, 6); ctx.lineTo(0, 3); ctx.lineTo(-5, 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  const toggle = (force?: boolean) => {
    isOpen = force !== undefined ? force : !isOpen;
    overlay.style.display = isOpen ? 'flex' : 'none';
    if (isOpen) draw();
  };

  closeBtn.addEventListener('click', () => toggle(false));
  overlay.addEventListener('click', (e) => { if (e.target === overlay) toggle(false); });
  canvas.addEventListener('click', (e) => {
    const rect = canvas.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    let best: NcrLandmarkPin | null = null;
    let bestD = 0.06;
    for (const pin of NCR_PINS) {
      if (!pin.playable || !pin.teleportKey) continue;
      const d = Math.hypot(pin.nx - nx, pin.ny - ny);
      if (d < bestD) { bestD = d; best = pin; }
    }
    if (best?.teleportKey) {
      cb.onTeleportKey(best.teleportKey);
      toggle(false);
    }
  });

  return { toggle };
}
