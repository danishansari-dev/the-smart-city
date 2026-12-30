import { describe, expect, it } from 'vitest';
import {
  GTA_MOVE,
  computeAutoRecenterDelta,
  computeGtaCameraTarget,
  shortestAngleDelta,
  stepWalkVelocity,
} from '../src/player/cameraController';
import { resolveHumanClip } from '../src/living/humanRig';

describe('Step #7 · GTA Camera & Character Movement Controller', () => {
  it('accelerates smoothly toward walk speed and decelerates cleanly to 0', () => {
    let vx = 0;
    let vz = 0;
    // After 1 tick (16 ms), character must NOT instantly snap to full walk speed
    const r1 = stepWalkVelocity(vx, vz, 0, -1, GTA_MOVE.walkSpeed, true, 1 / 60);
    expect(r1.speed).toBeGreaterThan(0.2);
    expect(r1.speed).toBeLessThan(GTA_MOVE.walkSpeed * 0.55);

    // After 1 s holding forward, reaches walk speed
    vx = r1.vx;
    vz = r1.vz;
    for (let i = 0; i < 60; i++) {
      const r = stepWalkVelocity(vx, vz, 0, -1, GTA_MOVE.walkSpeed, true, 1 / 60);
      vx = r.vx;
      vz = r.vz;
    }
    expect(Math.hypot(vx, vz)).toBeCloseTo(GTA_MOVE.walkSpeed, 2);
    expect(resolveHumanClip({ speedMs: Math.hypot(vx, vz), onGround: true })).toBe('Walk');

    // Releasing input eases smoothly to a complete stop
    for (let i = 0; i < 60; i++) {
      const r = stepWalkVelocity(vx, vz, 0, 0, 0, true, 1 / 60);
      vx = r.vx;
      vz = r.vz;
    }
    expect(Math.hypot(vx, vz)).toBe(0);
    expect(resolveHumanClip({ speedMs: 0, onGround: true })).toBe('Idle');
  });

  it('maps slow walk, normal walk, jog, and sprint cleanly to distinct clips', () => {
    expect(resolveHumanClip({ speedMs: GTA_MOVE.slowWalkSpeed, onGround: true })).toBe('Walk');
    expect(resolveHumanClip({ speedMs: GTA_MOVE.walkSpeed, onGround: true })).toBe('Walk');
    expect(resolveHumanClip({ speedMs: GTA_MOVE.jogSpeed, onGround: true })).toBe('Jog');
    expect(resolveHumanClip({ speedMs: GTA_MOVE.sprintSpeed, onGround: true })).toBe('Sprint');
  });

  it('never auto-recenters camera during A/D strafing or recent mouse input', () => {
    // Player strafing sideways (isMovingForward = false) -> 0 camera yank!
    expect(computeAutoRecenterDelta(Math.PI / 2, 0, false, 10, 1 / 60)).toBe(0);
    // Player moved mouse 0.4 s ago while running forward -> 0 camera yank!
    expect(computeAutoRecenterDelta(Math.PI / 2, 0, true, 0.4, 1 / 60)).toBe(0);
    // Player running forward AND idle mouse >= 1.6 s -> gentle smooth recenter
    const d = computeAutoRecenterDelta(Math.PI / 2, 0, true, 2.0, 1 / 60);
    expect(d).toBeGreaterThan(0);
    expect(d).toBeLessThan(0.15);
  });

  it('wraps shortestAngleDelta across +/-PI boundary cleanly', () => {
    expect(shortestAngleDelta(Math.PI - 0.1, -Math.PI + 0.1)).toBeCloseTo(0.2, 5);
    expect(shortestAngleDelta(-Math.PI + 0.1, Math.PI - 0.1)).toBeCloseTo(-0.2, 5);
  });

  it('pulls GTA over-the-shoulder camera in front of blocking walls with zero overshoot', () => {
    const res = computeGtaCameraTarget({
      posX: 0,
      posY: 0.24,
      posZ: 0,
      yaw: 0,
      pitch: -0.1,
      desiredDist: 4.4,
      getGroundHeight: () => 0.24,
      // Wall sitting behind player at Z >= 2.0
      isBlocked: (_x, _y, z) => z >= 2.0,
    });
    expect(res.blocked).toBe(true);
    expect(res.effectiveDist).toBeLessThan(2.0);
    expect(res.targetPos.z).toBeLessThan(2.0);
    expect(res.pivot.x).toBeCloseTo(GTA_MOVE.shoulderOffset, 2);
  });
});
