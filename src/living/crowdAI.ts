import * as YUKA from 'yuka';
import type { TableCollider } from '../state/types';

export interface CrowdAgent {
  vehicle: YUKA.Vehicle;
  arrive: YUKA.ArriveBehavior;
  targetA: YUKA.Vector3;
  targetB: YUKA.Vector3;
  goingToB: boolean;
  baseSpeed: number;
}

const _manager = new YUKA.EntityManager();
const _obstacles: YUKA.GameEntity[] = [];
const _agents: CrowdAgent[] = [];
let _initialized = false;

/**
 * Initializes Yuka (MIT) autonomous steering simulation for CyberHub pedestrians:
 * ArriveBehavior (back-and-forth promenade waypoints), SeparationBehavior (natural
 * anti-clumping), and ObstacleAvoidanceBehavior (cafe umbrella tables & pillars).
 */
export function initYukaCrowd(
  npcList: Array<any>,
  tableColliders: TableCollider[],
): void {
  if (_initialized) return;
  _initialized = true;

  // Register outdoor cafe umbrella tables as static Yuka obstacle spheres
  for (const tc of tableColliders) {
    const obs = new YUKA.GameEntity();
    obs.position.set(tc.x, 0, tc.z);
    obs.boundingRadius = tc.r + 0.55;
    _obstacles.push(obs);
    _manager.add(obs);
  }

  for (let i = 0; i < npcList.length; i++) {
    const n = npcList[i];
    const p = n.path;
    const v = new YUKA.Vehicle();
    v.name = `npc_${i}`;
    v.position.set(n.g.position.x, 0, n.g.position.z);
    v.maxSpeed = n.speedM || 1.65;
    v.maxForce = 4.2;
    v.boundingRadius = 0.48;
    v.updateNeighborhood = true;
    v.neighborhoodRadius = 2.6;

    const targetA = new YUKA.Vector3(p.ax, 0, p.az);
    const targetB = new YUKA.Vector3(p.bx, 0, p.bz);
    const goingToB = n.dir >= 0;

    const arrive = new YUKA.ArriveBehavior(goingToB ? targetB : targetA, 1.8, 0.85);
    arrive.weight = 1.0;

    const sep = new YUKA.SeparationBehavior();
    sep.weight = 2.15;

    const avoid = new YUKA.ObstacleAvoidanceBehavior(_obstacles);
    avoid.dBoxMinLength = 2.2;
    avoid.brakingWeight = 0.35;
    avoid.weight = 2.4;

    v.steering.add(arrive);
    v.steering.add(sep);
    v.steering.add(avoid);

    _manager.add(v);
    _agents.push({ vehicle: v, arrive, targetA, targetB, goingToB, baseSpeed: v.maxSpeed });
    n.yukaAgent = _agents[_agents.length - 1];
  }
  console.info(`[Yuka] Crowd AI ready: ${_agents.length} autonomous pedestrians, ${_obstacles.length} obstacles`);
}

/**
 * Advances all Yuka autonomous pedestrian agents by `dt` seconds.
 */
export function updateYukaCrowd(dt: number): void {
  if (!_initialized) return;
  _manager.update(Math.min(dt, 0.05));

  for (const ag of _agents) {
    const tgt = ag.goingToB ? ag.targetB : ag.targetA;
    const dist = Math.hypot(tgt.x - ag.vehicle.position.x, tgt.z - ag.vehicle.position.z);
    if (dist < 1.35) {
      ag.goingToB = !ag.goingToB;
      ag.arrive.target = ag.goingToB ? ag.targetB : ag.targetA;
    }
  }
}
