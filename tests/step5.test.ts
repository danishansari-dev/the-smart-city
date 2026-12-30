import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createHeadlessDriveRig, type DriveVehicleKind } from '../src/physics/driveMode';

async function loadRapierNode() {
  const mod = await import('@dimforge/rapier3d-compat');
  const RAPIER = (mod as any).default ?? mod;
  await RAPIER.init();
  return RAPIER;
}

describe('Step #5 · Lazy Rapier3D Drive Mode (SUV, Auto-Rickshaw, Bus & Bike)', () => {
  const kinds: DriveVehicleKind[] = ['suv', 'auto', 'bus', 'bike'];

  for (const kind of kinds) {
    it(`${kind}: settles upright, accelerates in +Z, steers, respects cap, brakes & resets cleanly`, async () => {
      const R = await loadRapierNode();
      const world = new R.World({ x: 0, y: -9.81, z: 0 });
      const ground = world.createRigidBody(R.RigidBodyDesc.fixed());
      world.createCollider(
        R.ColliderDesc.cuboid(2000, 0.5, 2000).setTranslation(0, -0.5, 0).setFriction(0.95),
        ground,
      );

      // Spawn facing +Z (yaw = 0)
      const rig = createHeadlessDriveRig(R, world, kind, 0, 1.15, 0, 0);

      // 1. Settle on ground for 60 ticks without bouncing or NaNs
      for (let i = 0; i < 60; i++) {
        rig.step(1 / 60, { throttle: 0, steer: 0, handbrake: false, turbo: false });
      }
      const p0 = rig.chassis.translation();
      const q0 = rig.chassis.rotation();
      expect(Number.isFinite(p0.y)).toBe(true);
      expect(p0.y).toBeGreaterThan(0.2);
      expect(p0.y).toBeLessThan(2.5);
      const up0 = new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion(q0.x, q0.y, q0.z, q0.w));
      expect(up0.y).toBeGreaterThan(0.95);

      // 2. Accelerate straight forward for 120 ticks
      let peakSpeed = 0;
      for (let i = 0; i < 120; i++) {
        const res = rig.step(1 / 60, { throttle: 1, steer: 0, handbrake: false, turbo: false });
        peakSpeed = Math.max(peakSpeed, Math.abs(res.speedMs));
      }
      const p1 = rig.chassis.translation();
      const q1 = rig.chassis.rotation();
      expect(p1.z).toBeGreaterThan(p0.z + 2.0);
      expect(peakSpeed).toBeLessThanOrEqual(rig.spec.maxSpeedMs * 1.18);
      const up1 = new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion(q1.x, q1.y, q1.z, q1.w));
      expect(up1.y).toBeGreaterThan(0.9);

      // 3. Steer left for 60 ticks -> heading rotates
      const yawBefore = new THREE.Euler().setFromQuaternion(
        new THREE.Quaternion(q1.x, q1.y, q1.z, q1.w), 'YXZ',
      ).y;
      for (let i = 0; i < 60; i++) {
        rig.step(1 / 60, { throttle: 0.7, steer: 0.85, handbrake: false, turbo: false });
      }
      const q2 = rig.chassis.rotation();
      const yawAfter = new THREE.Euler().setFromQuaternion(
        new THREE.Quaternion(q2.x, q2.y, q2.z, q2.w), 'YXZ',
      ).y;
      expect(Math.abs(yawAfter - yawBefore)).toBeGreaterThan(0.08);

      // 4. Brake to stop
      let lastRes = { kmh: 99, speedMs: 99, isDrifting: false, impactDv: 0 };
      for (let i = 0; i < 90; i++) {
        lastRes = rig.step(1 / 60, { throttle: 0, steer: 0, handbrake: true, turbo: false });
      }
      expect(lastRes.kmh).toBeLessThan(8);

      // Check suspension compression lengths remain finite & positive
      for (let wi = 0; wi < rig.spec.wheels.length; wi++) {
        const len = Number(rig.controller.wheelSuspensionLength(wi));
        expect(Number.isFinite(len)).toBe(true);
        expect(len).toBeGreaterThanOrEqual(0);
      }

      // 5. Reset upright on NH-48
      rig.reset(-8, 1.15, 35.8, Math.PI / 2);
      const pr = rig.chassis.translation();
      const qr = rig.chassis.rotation();
      const upR = new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion(qr.x, qr.y, qr.z, qr.w));
      expect(pr.x).toBeCloseTo(-8, 2);
      expect(pr.z).toBeCloseTo(35.8, 2);
      expect(upR.y).toBeGreaterThan(0.99);
    });
  }

  it('keeps dist/index.html free of rapier modulepreload when built', () => {
    const htmlPath = path.resolve(process.cwd(), 'dist', 'index.html');
    if (!existsSync(htmlPath)) return; // skipped before first build
    const html = readFileSync(htmlPath, 'utf8');
    expect(html.toLowerCase()).not.toMatch(/modulepreload[^>]*rapier/);
  });
});
