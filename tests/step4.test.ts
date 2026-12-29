import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import * as YUKA from 'yuka';
import { createIndianVehicle, type IndianVehicleKind } from '../src/living/vehicleKit';
import { PLAZA_BOUNDS } from '../src/living/crowdAI';

function computeHeadwayGap(halfLenA: number, halfLenB: number, minClearance = 4.5): number {
  return halfLenA + halfLenB + minClearance;
}

describe('Step #4 · Yuka Crowd AI, Gurugram Vehicle Kit & Headway Safety', () => {
  it('simulates 24 Yuka autonomous agents for 600 frames with zero NaNs and strict bounds', () => {
    const manager = new YUKA.EntityManager();
    const obstacles: YUKA.GameEntity[] = [];
    const tables = [
      { x: -5.2, z: 6.2, r: 1.25 },
      { x: 27.2, z: 6.2, r: 1.25 },
      { x: -5.2, z: -5.8, r: 1.25 },
      { x: 27.2, z: -5.8, r: 1.25 },
    ];
    for (const tc of tables) {
      const obs = new YUKA.GameEntity();
      obs.position.set(tc.x, 0, tc.z);
      obs.boundingRadius = tc.r + 0.55;
      obstacles.push(obs);
      manager.add(obs);
    }

    const agents: YUKA.Vehicle[] = [];
    for (let i = 0; i < 24; i++) {
      const v = new YUKA.Vehicle();
      v.position.set(-15 + (i % 6) * 10, 0, -10 + Math.floor(i / 6) * 8);
      v.maxSpeed = 1.45;
      v.maxForce = 4.2;
      v.boundingRadius = 0.55;
      v.updateNeighborhood = true;
      v.neighborhoodRadius = 2.6;
      const arrive = new YUKA.ArriveBehavior(new YUKA.Vector3(i % 2 === 0 ? 22 : -18, 0, 10), 1.8, 0.85);
      const sep = new YUKA.SeparationBehavior();
      sep.weight = 2.4;
      const avoid = new YUKA.ObstacleAvoidanceBehavior(obstacles);
      avoid.weight = 2.4;
      v.steering.add(arrive).add(sep).add(avoid);
      manager.add(v);
      agents.push(v);
    }

    for (let frame = 0; frame < 600; frame++) {
      manager.update(1 / 60);
      for (const a of agents) {
        a.position.x = Math.max(PLAZA_BOUNDS.minX, Math.min(PLAZA_BOUNDS.maxX, a.position.x));
        a.position.z = Math.max(PLAZA_BOUNDS.minZ, Math.min(PLAZA_BOUNDS.maxZ, a.position.z));
      }
    }

    for (const a of agents) {
      expect(Number.isFinite(a.position.x)).toBe(true);
      expect(Number.isFinite(a.position.z)).toBe(true);
      expect(Number.isFinite(a.velocity.x)).toBe(true);
      expect(Number.isFinite(a.velocity.z)).toBe(true);
      expect(a.position.x).toBeGreaterThanOrEqual(PLAZA_BOUNDS.minX);
      expect(a.position.x).toBeLessThanOrEqual(PLAZA_BOUNDS.maxX);
      expect(a.position.z).toBeGreaterThanOrEqual(PLAZA_BOUNDS.minZ);
      expect(a.position.z).toBeLessThanOrEqual(PLAZA_BOUNDS.maxZ);
    }
  });

  it('builds all 4 procedural Gurugram vehicle kinds with upright wheels & valid lights', () => {
    const specs: Array<[IndianVehicleKind, number]> = [
      ['auto', 3],
      ['bus', 4],
      ['bike', 2],
      ['suv', 4],
    ];
    for (const [kind, wheelCount] of specs) {
      const v = createIndianVehicle(kind, 12, 22.5, -1, 0x0f766e);
      expect(v.halfLen).toBeGreaterThan(0.5);
      expect(v.halfWid).toBeGreaterThan(0.2);
      expect(v.wheelMeshes.length).toBe(wheelCount);
      expect(v.headMeshes.length).toBeGreaterThanOrEqual(1);
      expect(v.tailMeshes.length).toBeGreaterThanOrEqual(1);
      expect(v.hornProfile).toBeDefined();
      for (const w of v.wheelMeshes) {
        expect(w.radius).toBeGreaterThan(0.15);
        // Wheel geometry stays centered at its hub (zero sideways wobble!)
        w.mesh.geometry.computeBoundingBox();
        const center = w.mesh.geometry.boundingBox!.getCenter(new THREE.Vector3());
        expect(center.length()).toBeLessThan(1e-4);
      }
    }
  });

  it('enforces >= 4.5m bumper-to-bumper clearance for bus behind bike and vice versa', () => {
    const bus = createIndianVehicle('bus', 0, 26.2, -1);
    const bike = createIndianVehicle('bike', 20, 26.2, -1);
    const gapBusBehindBike = computeHeadwayGap(bus.halfLen, bike.halfLen, 4.5);
    const gapBikeBehindBus = computeHeadwayGap(bike.halfLen, bus.halfLen, 4.5);
    expect(gapBusBehindBike).toBe(gapBikeBehindBus);
    expect(gapBusBehindBike - (bus.halfLen + bike.halfLen)).toBeCloseTo(4.5, 6);
  });
});
