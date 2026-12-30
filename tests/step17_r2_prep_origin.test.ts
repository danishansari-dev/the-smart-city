import { describe, expect, it } from 'vitest';
import {
  WORLD_REBASE_THRESHOLD_M,
  computeOriginRebase,
  localToAbsoluteXZ,
  shouldRebaseOrigin,
} from '../src/gis/floatingOrigin';

describe('Step 4 Prep · Floating Origin Rebasing (NCR Scale)', () => {
  it('stays idle inside the 12 km² Gurugram core and triggers rebasing beyond threshold', () => {
    expect(shouldRebaseOrigin(500, -400)).toBe(false);
    expect(shouldRebaseOrigin(1900, 0)).toBe(false);
    expect(shouldRebaseOrigin(WORLD_REBASE_THRESHOLD_M, 0)).toBe(true);
    expect(shouldRebaseOrigin(1500, 1500)).toBe(true);
  });

  it('preserves absolute coordinates exactly across snapped origin rebases', () => {
    const o0 = { ox: 0, oz: 0 };
    const { nextOrigin, shiftX, shiftZ } = computeOriginRebase(o0, 2140, -1620, 500);
    expect(shiftX).toBe(2000);
    expect(shiftZ).toBe(-1500);
    const [absX, absZ] = localToAbsoluteXZ(nextOrigin, 2140 - shiftX, -1620 - shiftZ);
    expect(absX).toBe(2140);
    expect(absZ).toBe(-1620);
  });
});
