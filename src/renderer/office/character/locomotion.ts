import { Vector3 } from 'three';

const TWO_PI = Math.PI * 2;

export function shortestAngle(from: number, to: number): number {
  let d = (to - from) % TWO_PI;
  if (d > Math.PI) d -= TWO_PI;
  if (d <= -Math.PI) d += TWO_PI;
  return d;
}

export function turnToward(current: number, target: number, maxStep: number): number {
  const d = shortestAngle(current, target);
  if (Math.abs(d) <= maxStep) return target;
  return current + Math.sign(d) * maxStep;
}

export function yawForDirection(dx: number, dz: number): number {
  return Math.atan2(dx, dz);
}

export class Walker {
  readonly position = new Vector3();
  yaw = 0;
  moving = false;
  // Distance walked since the last reset; the walk cycle is driven from this.
  distance = 0;
  private readonly goal = new Vector3();

  constructor(
    public speed = 1.7,
    public turnRate = 8,
  ) {}

  teleport(p: Vector3, yaw: number): void {
    this.position.copy(p);
    this.goal.copy(p);
    this.yaw = yaw;
    this.moving = false;
  }

  moveTo(p: Vector3): void {
    this.goal.copy(p);
    this.moving = this.position.distanceToSquared(p) > 1e-6;
  }

  step(dt: number): boolean {
    if (!this.moving) return false;
    const dx = this.goal.x - this.position.x;
    const dz = this.goal.z - this.position.z;
    const dist = Math.hypot(dx, dz);
    const stride = this.speed * dt;
    if (dist <= stride) {
      this.position.set(this.goal.x, this.position.y, this.goal.z);
      this.distance += dist;
      this.moving = false;
      return true;
    }
    this.yaw = turnToward(this.yaw, yawForDirection(dx, dz), this.turnRate * dt);
    // walk slower while still turning toward the goal, so characters do not slide sideways.
    const facing = Math.max(0.25, Math.cos(shortestAngle(this.yaw, yawForDirection(dx, dz))));
    const move = stride * facing;
    this.position.x += (dx / dist) * move;
    this.position.z += (dz / dist) * move;
    this.distance += move;
    return false;
  }

  face(yaw: number, dt: number): void {
    this.yaw = turnToward(this.yaw, yaw, this.turnRate * dt);
  }
}
