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
const _playerObs = new YUKA.GameEntity();
_playerObs.boundingRadius = 1.6;
_playerObs.position.set(0, -100, 0);
let _initialized = false;

export const PLAZA_BOUNDS = { minX: -58, maxX: 58, minZ: -15.5, maxZ: 47.0 };

/**
 * Initializes Yuka (MIT) autonomous steering simulation for CyberHub pedestrians:
 * ArriveBehavior (back-and-forth promenade waypoints), SeparationBehavior (natural
 * anti-clumping), and ObstacleAvoidanceBehavior (cafe umbrella tables + live player).
 */
export function initYukaCrowd(
  npcList: Array<any>,
  tableColliders: TableCollider[],
): void {
  if (_initialized) return;
  _initialized = true;

  _manager.add(_playerObs);
  _obstacles.push(_playerObs);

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
    v.boundingRadius = 0.55;
    v.updateNeighborhood = true;
    v.neighborhoodRadius = 2.6;

    const targetA = new YUKA.Vector3(p.ax, 0, p.az);
    const targetB = new YUKA.Vector3(p.bx, 0, p.bz);
    const goingToB = n.dir >= 0;

    const arrive = new YUKA.ArriveBehavior(goingToB ? targetB : targetA, 1.8, 0.85);
    arrive.weight = 1.0;

    const sep = new YUKA.SeparationBehavior();
    sep.weight = 2.4;

    const avoid = new YUKA.ObstacleAvoidanceBehavior(_obstacles);
    avoid.dBoxMinLength = 2.4;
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
 * Advances all Yuka autonomous pedestrian agents by `dt` seconds, updates the dynamic
 * player obstacle, and enforces soft plaza containment so walkers stay off NH-48.
 */
export function updateYukaCrowd(
  dt: number,
  playerX?: number,
  playerZ?: number,
  walking = false,
): void {
  if (!_initialized) return;
  if (walking && playerX !== undefined && playerZ !== undefined) {
    _playerObs.position.set(playerX, 0, playerZ);
  } else {
    _playerObs.position.set(0, -100, 0);
  }
  _manager.update(Math.min(dt, 0.05));

  for (const ag of _agents) {
    // Keep agents strictly inside CyberHub/sidewalk containment bounds
    if (ag.vehicle.position.x < PLAZA_BOUNDS.minX) ag.vehicle.position.x = PLAZA_BOUNDS.minX;
    if (ag.vehicle.position.x > PLAZA_BOUNDS.maxX) ag.vehicle.position.x = PLAZA_BOUNDS.maxX;
    if (ag.vehicle.position.z < PLAZA_BOUNDS.minZ) ag.vehicle.position.z = PLAZA_BOUNDS.minZ;
    if (ag.vehicle.position.z > PLAZA_BOUNDS.maxZ) ag.vehicle.position.z = PLAZA_BOUNDS.maxZ;

    const tgt = ag.goingToB ? ag.targetB : ag.targetA;
    const dist = Math.hypot(tgt.x - ag.vehicle.position.x, tgt.z - ag.vehicle.position.z);
    if (dist < 1.35) {
      ag.goingToB = !ag.goingToB;
      ag.arrive.target = ag.goingToB ? ag.targetB : ag.targetA;
    }
  }
}
