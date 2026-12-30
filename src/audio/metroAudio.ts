export interface MetroAudioTrain {
  centerX: number;
  centerY: number;
  centerZ: number;
  fwdX: number;
  fwdZ: number;
  speedMs: number;
  halfLen?: number;
}

export interface MetroAudioParams {
  minDist: number;
  targetGain: number;
  cutoffHz: number;
  baseFreqHz: number;
  dopplerRatio: number;
  finalFreqHz: number;
}

/**
 * Pure, zero-allocation solver computing proximity gain, distance LPF cutoff,
 * VVVF electric traction frequency, and clamped true radial Doppler shift across
 * all moving 4-coach Rapid Metro & DMRC Yellow Line trains on the 12.5 km corridor.
 */
export function computeNearestMetroAudio(
  camX: number,
  camY: number,
  camZ: number,
  trains: readonly MetroAudioTrain[],
): MetroAudioParams {
  let minDist = Infinity;
  let bestSpeed = 0;
  let bestVx = 0;
  let bestVz = 0;
  let bestCx = 0;
  let bestCy = 0;
  let bestCz = 0;

  for (let i = 0; i < trains.length; i++) {
    const tr = trains[i];
    const halfLen = tr.halfLen ?? 44.0;
    const rx = camX - tr.centerX;
    const rz = camZ - tr.centerZ;
    // Project camera onto the 88 m consist segment [tail, head] so passing trains track smoothly
    const proj = Math.max(-halfLen, Math.min(halfLen, rx * tr.fwdX + rz * tr.fwdZ));
    const cx = tr.centerX + tr.fwdX * proj;
    const cy = tr.centerY;
    const cz = tr.centerZ + tr.fwdZ * proj;
    const dx = camX - cx;
    const dy = camY - cy;
    const dz = camZ - cz;
    const d = Math.hypot(dx, dy, dz);
    if (d < minDist) {
      minDist = d;
      bestSpeed = Math.max(0, tr.speedMs);
      bestVx = tr.fwdX * bestSpeed;
      bestVz = tr.fwdZ * bestSpeed;
      bestCx = cx;
      bestCy = cy;
      bestCz = cz;
    }
  }

  if (!Number.isFinite(minDist) || minDist >= 280) {
    return { minDist: Number.isFinite(minDist) ? minDist : 999, targetGain: 0, cutoffHz: 320, baseFreqHz: 95, dopplerRatio: 1, finalFreqHz: 95 };
  }

  const normDist = Math.max(0, Math.min(1, (minDist - 22) / (280 - 22)));
  const proximity = Math.pow(1 - normDist, 2.2);
  const speedFactor = 0.12 + 0.88 * Math.min(1, bestSpeed / 12.0);
  const targetGain = Math.min(0.24, proximity * speedFactor * 0.24);
  const cutoffHz = 2800 - normDist * (2800 - 320);

  const baseFreqHz = 95 + (Math.min(bestSpeed, 20) / 20) * 145;
  const toCx = camX - bestCx;
  const toCy = camY - bestCy;
  const toCz = camZ - bestCz;
  const toCLen = Math.max(0.001, Math.hypot(toCx, toCy, toCz));
  // Clamp radial velocity to +-22 m/s to prevent loop-wrap teleport pitch spikes
  const radialVel = Math.max(-22, Math.min(22, (bestVx * toCx + bestVz * toCz) / toCLen));
  const dopplerRatio = 343 / (343 - radialVel);
  return {
    minDist,
    targetGain,
    cutoffHz,
    baseFreqHz,
    dopplerRatio,
    finalFreqHz: baseFreqHz * dopplerRatio,
  };
}
