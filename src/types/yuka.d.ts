declare module 'yuka' {
  export class Vector3 {
    x: number;
    y: number;
    z: number;
    constructor(x?: number, y?: number, z?: number);
    set(x: number, y: number, z: number): this;
    copy(v: Vector3): this;
    length(): number;
  }

  export class GameEntity {
    name: string;
    position: Vector3;
    boundingRadius: number;
    neighbors: GameEntity[];
    updateNeighborhood: boolean;
    neighborhoodRadius: number;
    rotation: { x: number; y: number; z: number; w: number };
  }

  export class MovingEntity extends GameEntity {
    velocity: Vector3;
    maxSpeed: number;
    maxForce: number;
    getSpeed(): number;
  }

  export class SteeringBehavior {
    active: boolean;
    weight: number;
  }

  export class ArriveBehavior extends SteeringBehavior {
    target: Vector3;
    deceleration: number;
    tolerance: number;
    constructor(target?: Vector3, deceleration?: number, tolerance?: number);
  }

  export class SeparationBehavior extends SteeringBehavior {}

  export class ObstacleAvoidanceBehavior extends SteeringBehavior {
    obstacles: GameEntity[];
    brakingWeight: number;
    dBoxMinLength: number;
    constructor(obstacles?: GameEntity[]);
  }

  export class SteeringManager {
    behaviors: SteeringBehavior[];
    add(behavior: SteeringBehavior): this;
  }

  export class Vehicle extends MovingEntity {
    steering: SteeringManager;
    smoother: unknown;
    mass: number;
    maxTurnRate: number;
    constructor();
  }

  export class EntityManager {
    entities: GameEntity[];
    add(entity: GameEntity): this;
    remove(entity: GameEntity): this;
    update(delta: number): this;
  }
}
