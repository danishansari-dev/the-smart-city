import { describe, expect, it } from 'vitest';
import { computeGtaJumpPose } from '../src/living/rocketboxRig';

describe('PR #30 / #36 · GTA / Vice City Forward Airborne Jump Pose (Bip01)', () => {
  it('drives both thighs FORWARD & UP (+X rot on -Y limb -> -Z forward), bends knees back, and swings arms forward', () => {
    const rise = computeGtaJumpPose(6.0, 1.0, 2.6);
    expect(rise.thighFlexL).toBeGreaterThan(0.75);
    expect(rise.thighFlexR).toBeGreaterThan(0.70);
    expect(rise.calfBendL).toBeLessThan(-0.85);
    expect(rise.calfBendR).toBeLessThan(-0.85);
    expect(rise.spineLean).toBeGreaterThan(0.2);
    // Natural athletic flare (+Z left / -Z right flares OUTWARD, never crossing chest or T-pose)
    expect(rise.armRaiseY).toBeGreaterThan(0.18);
    expect(rise.armRaiseY).toBeLessThan(0.5);
    // Positive +X rotations swing hanging arms & forearms FORWARD (-Z) toward horizon!
    expect(rise.armFwdZ).toBeGreaterThan(0.5);
    expect(rise.elbowBend).toBeGreaterThan(0.8);
    expect(rise.pelvisLiftY).toBeGreaterThan(0.04);
  });

  it('extends legs smoothly during descent and returns strictly to zero when grounded (blend = 0)', () => {
    const rise = computeGtaJumpPose(6.0, 1.0, 0);
    const fall = computeGtaJumpPose(-5.0, 1.0, 0);
    expect(fall.thighFlexL).toBeLessThan(rise.thighFlexL);
    expect(fall.thighFlexL).toBeGreaterThan(0.3);
    expect(Math.abs(fall.calfBendL)).toBeLessThan(Math.abs(rise.calfBendL));

    const ground = computeGtaJumpPose(0, 0, 2.6);
    expect(ground.thighFlexL).toBeCloseTo(0, 6);
    expect(ground.thighFlexR).toBeCloseTo(0, 6);
    expect(ground.calfBendL).toBeCloseTo(0, 6);
    expect(ground.armRaiseY).toBeCloseTo(0, 6);
    expect(ground.pelvisLiftY).toBeCloseTo(0, 6);
  });
});
