

import { state } from '../state/appState';

// Studio-grade Web Audio Synthwave Engine (original MIT-clean: Em–C–D–B 118 BPM groove + compressor + stereo echo!)
export let audioCtx: any = null;
let musicGain: any = null, compNode: any = null, musicTimer: any = null, musicOn = false, userMuted = false;
function mtof(m: number) { return 440 * Math.pow(2, (m - 69) / 12); }

function ensureAudioGraph() {
  if (audioCtx) return true;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  audioCtx = new AC();
  compNode = audioCtx.createDynamicsCompressor();
  compNode.threshold.value = -14;
  compNode.ratio.value = 6;
  musicGain = audioCtx.createGain();
  musicGain.gain.value = 0.0;
  musicGain.connect(compNode);
  compNode.connect(audioCtx.destination);
  return true;
}

function playKick(t: number, gainAmt = 0.34) {
  const o = audioCtx.createOscillator(), g = audioCtx.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(145, t);
  o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
  g.gain.setValueAtTime(gainAmt, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
  o.connect(g); g.connect(musicGain);
  o.start(t); o.stop(t + 0.24);
}

function playHat(t: number, gainAmt = 0.06) {
  const len = Math.floor(audioCtx.sampleRate * 0.045);
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = audioCtx.createBufferSource();
  src.buffer = buf;
  const hp = audioCtx.createBiquadFilter();
  hp.type = 'highpass'; hp.frequency.value = 6800;
  const g = audioCtx.createGain();
  g.gain.value = gainAmt;
  src.connect(hp); hp.connect(g); g.connect(musicGain);
  src.start(t);
}

function startMusicLoop() {
  if (musicTimer || !audioCtx) return;
  const chords = [
    { root: 40, notes: [64, 67, 71] }, // Em
    { root: 36, notes: [60, 64, 67] }, // C
    { root: 38, notes: [62, 66, 69] }, // D
    { root: 35, notes: [59, 63, 66] }, // B
  ];
  const beatSec = 60 / 118; // crisp upbeat driving synthwave tempo!
  let bar = 0;
  const playBar = () => {
    if (!musicOn || !audioCtx || audioCtx.state !== 'running') return;
    const now = audioCtx.currentTime + 0.03;
    const c = chords[bar % 4];
    const barLen = beatSec * 4;
    // 4-on-the-floor kick & offbeat crisp hi-hat groove
    for (let q = 0; q < 4; q++) {
      playKick(now + q * beatSec, state.planeMode ? 0.36 : 0.24);
      playHat(now + (q + 0.5) * beatSec, 0.075);
    }
    // Pumping octave saw bass
    for (let e = 0; e < 8; e++) {
      const t = now + e * (beatSec / 2);
      const bo = audioCtx.createOscillator(), bf = audioCtx.createBiquadFilter(), bg = audioCtx.createGain();
      bo.type = 'sawtooth';
      bo.frequency.setValueAtTime(mtof(c.root + (e % 2 ? 12 : 0)), t);
      bf.type = 'lowpass'; bf.frequency.value = state.planeMode ? 980 : 720;
      bg.gain.setValueAtTime(0.001, t);
      bg.gain.linearRampToValueAtTime(0.18, t + 0.015);
      bg.gain.exponentialRampToValueAtTime(0.001, t + beatSec * 0.42);
      bo.connect(bf); bf.connect(bg); bg.connect(musicGain);
      bo.start(t); bo.stop(t + beatSec * 0.46);
    }
    // Warm stereo detuned synth pad chords
    c.notes.forEach((n, i) => {
      const po = audioCtx.createOscillator(), pf = audioCtx.createBiquadFilter(), pg = audioCtx.createGain();
      po.type = 'triangle';
      po.frequency.setValueAtTime(mtof(n - 12), now);
      po.detune.value = (i - 1) * 9;
      pf.type = 'lowpass'; pf.frequency.value = 1650;
      pg.gain.setValueAtTime(0.001, now);
      pg.gain.linearRampToValueAtTime(0.11, now + 0.18);
      pg.gain.exponentialRampToValueAtTime(0.001, now + barLen);
      po.connect(pf); pf.connect(pg); pg.connect(musicGain);
      po.start(now); po.stop(now + barLen + 0.05);
    });
    // Bright 16th-style sparkling synthwave arp
    const arpSeq = [c.notes[0], c.notes[1], c.notes[2], c.notes[0] + 12];
    for (let a = 0; a < 8; a++) {
      const t = now + a * (beatSec / 2);
      const ao = audioCtx.createOscillator(), ag = audioCtx.createGain();
      ao.type = 'sine';
      ao.frequency.setValueAtTime(mtof(arpSeq[a % 4]), t);
      ag.gain.setValueAtTime(0.001, t);
      ag.gain.linearRampToValueAtTime(0.10, t + 0.02);
      ag.gain.exponentialRampToValueAtTime(0.001, t + beatSec * 0.45);
      ao.connect(ag); ag.connect(musicGain);
      ao.start(t); ao.stop(t + beatSec * 0.48);
    }
    bar++;
  };
  playBar();
  musicTimer = setInterval(playBar, beatSec * 4 * 1000);
}

export function setMusicState(turnOn: boolean) {
  const btnM = document.getElementById('btn-music')!;
  if (!ensureAudioGraph()) return;
  musicOn = turnOn;
  if (musicOn) {
    btnM.textContent = '🔊 Music';
    btnM.classList.add('primary');
    const activate = () => {
      if (!musicOn || !audioCtx) return;
      musicGain.gain.cancelScheduledValues(audioCtx.currentTime);
      musicGain.gain.setTargetAtTime(0.75, audioCtx.currentTime, 0.12);
      // Audible start chime routed safely through master bus
      const co = audioCtx.createOscillator(), cg = audioCtx.createGain();
      co.type = 'sine';
      co.frequency.setValueAtTime(523.25, audioCtx.currentTime);
      co.frequency.exponentialRampToValueAtTime(783.99, audioCtx.currentTime + 0.12);
      cg.gain.setValueAtTime(0.12, audioCtx.currentTime);
      cg.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.25);
      co.connect(cg); cg.connect(musicGain);
      co.start(); co.stop(audioCtx.currentTime + 0.28);
      startMusicLoop();
    };
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().then(activate).catch(() => {});
    } else {
      activate();
    }
  } else {
    btnM.textContent = '🔇 Music';
    btnM.classList.remove('primary');
    musicGain.gain.cancelScheduledValues(audioCtx.currentTime);
    musicGain.gain.setTargetAtTime(0.0, audioCtx.currentTime, 0.15);
  }
}
export function toggleMusic() {
  userMuted = musicOn;
  setMusicState(!musicOn);
  document.getElementById('btn-music')?.blur();
}
document.getElementById('btn-music')?.addEventListener('click', (e) => { e.stopPropagation(); toggleMusic(); });
// Auto-start softly on first user interaction OUTSIDE the Music/SFX buttons
export const sfxState: any = {
  enabled: true,
  gain: null,
  cityGain: null,
  windGain: null,
  windFilter: null,
  cafeGain: null,
  metroGain: null,
  metroFilter: null,
  metroHumGain: null,
  metroOsc: null,
  jetGain: null,
  jetOsc: null,
  rainGain: null,
  lastStepTime: 0,
  lastChimeCycle: -1,
};
function initSfxGraph() {
  if (sfxState.gain || !audioCtx) return;
  sfxState.gain = audioCtx.createGain();
  sfxState.gain.gain.value = sfxState.enabled ? 0.85 : 0.0;
  sfxState.gain.connect(compNode);

  // Shared 2s looping pink-ish noise buffer for city hum, wind, rain, café murmur & metro whoosh
  const sr = audioCtx.sampleRate;
  const nBuf = audioCtx.createBuffer(1, sr * 2, sr);
  const nd = nBuf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < nd.length; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99765 * b0 + w * 0.0990460;
    b1 = 0.96300 * b1 + w * 0.2965164;
    b2 = 0.57000 * b2 + w * 1.0526913;
    nd[i] = (b0 + b1 + b2 + w * 0.1848) * 0.06;
  }
  const makeLoop = (type: BiquadFilterType, freq: number, Q: number, initGain: number) => {
    const src = audioCtx.createBufferSource();
    src.buffer = nBuf; src.loop = true;
    const flt = audioCtx.createBiquadFilter();
    flt.type = type; flt.frequency.value = freq; flt.Q.value = Q;
    const g = audioCtx.createGain(); g.gain.value = initGain;
    src.connect(flt); flt.connect(g); g.connect(sfxState.gain);
    src.start();
    return { flt, g };
  };
  sfxState.cityGain = makeLoop('lowpass', 140, 0.7, 0.0).g;
  const windN = makeLoop('bandpass', 360, 0.9, 0.0);
  sfxState.windFilter = windN.flt; sfxState.windGain = windN.g;
  sfxState.cafeGain = makeLoop('bandpass', 780, 0.85, 0.0).g;
  const metroN = makeLoop('lowpass', 950, 0.9, 0.0);
  sfxState.metroFilter = metroN.flt;
  sfxState.metroGain = metroN.g;
  sfxState.rainGain = makeLoop('highpass', 2400, 0.6, 0.0).g;

  // VVVF electric traction inverter hum modulated by nearest moving 4-coach train Doppler
  const mo = audioCtx.createOscillator();
  mo.type = 'triangle'; mo.frequency.value = 110;
  const mlp = audioCtx.createBiquadFilter();
  mlp.type = 'lowpass'; mlp.frequency.value = 420;
  sfxState.metroHumGain = audioCtx.createGain(); sfxState.metroHumGain.gain.value = 0.0;
  mo.connect(mlp); mlp.connect(sfxState.metroHumGain); sfxState.metroHumGain.connect(sfxState.gain);
  mo.start();
  sfxState.metroOsc = mo;

  const jo = audioCtx.createOscillator();
  jo.type = 'triangle'; jo.frequency.value = 95;
  const jlp = audioCtx.createBiquadFilter();
  jlp.type = 'lowpass'; jlp.frequency.value = 260;
  sfxState.jetGain = audioCtx.createGain(); sfxState.jetGain.gain.value = 0.0;
  jo.connect(jlp); jlp.connect(sfxState.jetGain); sfxState.jetGain.connect(sfxState.gain);
  jo.start();
  sfxState.jetOsc = jo;

  // Procedural Drive Mode engine hum (SUV smooth low purr vs Auto-Rickshaw 2-stroke buzz) + tire screech
  const eo = audioCtx.createOscillator();
  eo.type = 'sawtooth'; eo.frequency.value = 62;
  const elp = audioCtx.createBiquadFilter(); elp.type = 'lowpass'; elp.frequency.value = 260; elp.Q.value = 2.0;
  sfxState.engGain = audioCtx.createGain(); sfxState.engGain.gain.value = 0.0;
  eo.connect(elp); elp.connect(sfxState.engGain); sfxState.engGain.connect(sfxState.gain);
  eo.start();
  sfxState.engOsc = eo;
  sfxState.engFilter = elp;

  const screech = makeLoop('bandpass', 1850, 4.5, 0.0);
  sfxState.screechGain = screech.g;
}
export function updateDriveAudio(active: boolean, kmh: number, isAuto: boolean, throttle: number, isDrifting: boolean): void {
  if (!sfxState.enabled || !audioCtx || !sfxState.engGain || audioCtx.state !== 'running') return;
  const t = audioCtx.currentTime;
  if (!active) {
    sfxState.engGain.gain.setTargetAtTime(0.0, t, 0.12);
    if (sfxState.screechGain) sfxState.screechGain.gain.setTargetAtTime(0.0, t, 0.08);
    return;
  }
  const speedK = Math.min(1, kmh / (isAuto ? 55 : 105));
  const baseHz = isAuto ? 86 : 52;
  const topHz = isAuto ? 215 : 148;
  const thrBoost = Math.abs(throttle) > 0.1 ? 1.12 : 1.0;
  sfxState.engOsc.frequency.setTargetAtTime((baseHz + (topHz - baseHz) * speedK) * thrBoost, t, 0.09);
  sfxState.engFilter.frequency.setTargetAtTime((isAuto ? 320 : 180) + speedK * 360, t, 0.1);
  sfxState.engGain.gain.setTargetAtTime(0.055 + speedK * 0.065 + (Math.abs(throttle) > 0.1 ? 0.025 : 0), t, 0.1);
  if (sfxState.screechGain) sfxState.screechGain.gain.setTargetAtTime(isDrifting ? 0.16 : 0.0, t, 0.06);
}
export function playDriveImpact(dv: number): void {
  if (!sfxState.enabled || !audioCtx || !sfxState.gain || audioCtx.state !== 'running' || dv < 4.0) return;
  const k = Math.min(1, dv / 16);
  const now = audioCtx.currentTime;
  const o = audioCtx.createOscillator(), g = audioCtx.createGain();
  o.type = 'triangle';
  o.frequency.setValueAtTime(125, now);
  o.frequency.exponentialRampToValueAtTime(34, now + 0.18);
  g.gain.setValueAtTime(0.24 * k, now);
  g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
  o.connect(g); g.connect(sfxState.gain);
  o.start(now); o.stop(now + 0.24);
}
export type HornProfile = 'auto' | 'bus' | 'bike' | 'car';

const HORN_PROFILES: Record<HornProfile, { freqs: number[]; pulses: Array<[number, number]>; bp: number; gain: number }> = {
  car:  { freqs: [410, 515], pulses: [[0.0, 0.09], [0.15, 0.18]], bp: 920,  gain: 0.095 },
  auto: { freqs: [620, 780], pulses: [[0.0, 0.07], [0.11, 0.08]], bp: 1250, gain: 0.085 },
  bus:  { freqs: [210, 265], pulses: [[0.0, 0.24], [0.30, 0.22]], bp: 540,  gain: 0.125 },
  bike: { freqs: [740],      pulses: [[0.0, 0.09]],               bp: 1480, gain: 0.075 },
};

export function playCarHorn(dist: number, profile: HornProfile = 'car') {
  if (!sfxState.enabled || !audioCtx || !sfxState.gain || audioCtx.state !== 'running') return;
  const atten = Math.min(1, 1 / (1 + Math.max(0, dist) * 0.08));
  if (atten < 0.08) return;
  const spec = HORN_PROFILES[profile] ?? HORN_PROFILES.car;
  const now = audioCtx.currentTime;
  spec.pulses.forEach(([off, dur]) => {
    spec.freqs.forEach((hz) => {
      const o = audioCtx.createOscillator();
      const bp = audioCtx.createBiquadFilter();
      const g = audioCtx.createGain();
      o.type = 'sawtooth'; o.frequency.setValueAtTime(hz, now + off);
      bp.type = 'bandpass'; bp.frequency.value = spec.bp; bp.Q.value = 1.6;
      g.gain.setValueAtTime(0.001, now + off);
      g.gain.linearRampToValueAtTime(spec.gain * atten, now + off + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, now + off + dur);
      o.connect(bp); bp.connect(g); g.connect(sfxState.gain);
      o.start(now + off); o.stop(now + off + dur + 0.02);
    });
  });
}
export function playFootstep(running: boolean) {
  if (!sfxState.enabled || !audioCtx || !sfxState.gain || audioCtx.state !== 'running') return;
  const now = audioCtx.currentTime;
  if (now - sfxState.lastStepTime < (running ? 0.22 : 0.34)) return;
  sfxState.lastStepTime = now;
  const len = Math.floor(audioCtx.sampleRate * 0.042);
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = audioCtx.createBufferSource(); src.buffer = buf;
  const bp = audioCtx.createBiquadFilter(); bp.type = 'bandpass';
  bp.frequency.value = (running ? 290 : 215) + Math.random() * 55;
  const g = audioCtx.createGain(); g.gain.value = running ? 0.085 : 0.055;
  src.connect(bp); bp.connect(g); g.connect(sfxState.gain);
  src.start(now);
}
export function playLandingThud(strength: number) {
  if (!sfxState.enabled || !audioCtx || !sfxState.gain || audioCtx.state !== 'running') return;
  const now = audioCtx.currentTime;
  const o = audioCtx.createOscillator(), g = audioCtx.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(98, now);
  o.frequency.exponentialRampToValueAtTime(42, now + 0.14);
  g.gain.setValueAtTime(Math.min(0.22, 0.08 + strength * 0.12), now);
  g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
  o.connect(g); g.connect(sfxState.gain);
  o.start(now); o.stop(now + 0.18);
}
export function playMetroChime(dist: number) {
  if (!sfxState.enabled || !audioCtx || !sfxState.gain || audioCtx.state !== 'running' || dist > 55) return;
  const atten = Math.max(0.1, 1 - dist / 55);
  const now = audioCtx.currentTime;
  [[523.25, 0.0], [659.25, 0.22]].forEach(([hz, off]) => {
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(hz, now + off);
    g.gain.setValueAtTime(0.001, now + off);
    g.gain.linearRampToValueAtTime(0.075 * atten, now + off + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, now + off + 0.55);
    o.connect(g); g.connect(sfxState.gain);
    o.start(now + off); o.stop(now + off + 0.58);
  });
}
const btnSfx = document.getElementById('btn-sfx')!;
if (btnSfx) {
  btnSfx.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!ensureAudioGraph()) return;
    initSfxGraph();
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    sfxState.enabled = !sfxState.enabled;
    btnSfx.textContent = sfxState.enabled ? '🔊 SFX' : '🔇 SFX';
    btnSfx.classList.toggle('primary', sfxState.enabled);
    if (sfxState.gain) sfxState.gain.gain.setTargetAtTime(sfxState.enabled ? 0.85 : 0.0, audioCtx.currentTime, 0.08);
    btnSfx.blur();
  });
}
const autoUnlock = (e: Event) => {
  const tgt = e.target as HTMLElement | null; if (tgt?.closest?.('#btn-music') || tgt?.closest?.('#btn-sfx')) return;
  if (ensureAudioGraph()) initSfxGraph();
  if (!musicOn && !userMuted) setMusicState(true);
  window.removeEventListener('pointerdown', autoUnlock);
  window.removeEventListener('keydown', autoUnlock);
};
window.addEventListener('pointerdown', autoUnlock);
window.addEventListener('keydown', autoUnlock);
