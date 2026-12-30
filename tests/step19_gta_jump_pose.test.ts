import { describe, expect, it } from 'vitest';
import { computeGtaJumpPose } from '../src/living/rocketboxRig';

describe('PR #30 · GTA / Vice City Airborne Jump Pose (Bip01)', () => {
  it('tucks both knees UP together, leans torso forward, and raises arms during takeoff', () => {
    const rise = computeGtaJumpPose(6.0, 1.0, 2.6);
    expect(rise.thighFlexL).toBeGreaterThan(0.75);
    expect(rise.thighFlexR).toBeGreaterThan(0.70);
    expect(rise.calfBendL).toBeLessThan(-0.9);
    expect(rise.calfBendR).toBeLessThan(-0.9);
    expect(rise.spineLean).toBeGreaterThan(0.2);
    // Natural athletic flare (avoids stiff horizontal T-pose!)
    expect(rise.armRaiseY).toBeGreaterThan(0.2);
    expect(rise.armRaiseY).toBeLessThan(0.6);
    expect(rise.armFwdZ).toBeLessThan(-0.5);
    expect(rise.elbowBend).toBeLessThan(-0.8);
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
