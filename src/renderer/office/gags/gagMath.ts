// The small pure maths of the gags: easing, a hop arc between two points, the one-turn chair spin

export interface V3 {
  x: number;
  y: number;
  z: number;
}

export const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
export const smooth = (x: number): number => {
  const k = clamp01(x);
  return k * k * (3 - 2 * k);
};
export const TAU = Math.PI * 2;

export function hopPoint(from: V3, to: V3, k: number, height: number, out: V3): V3 {
  const e = smooth(k);
  const h = 4 * clamp01(k) * (1 - clamp01(k));
  out.x = from.x + (to.x - from.x) * e;
  out.z = from.z + (to.z - from.z) * e;
  out.y = from.y + (to.y - from.y) * e + height * h;
  return out;
}

export class HopPath {
  readonly pos: V3 = { x: 0, y: 0, z: 0 };
  private from: V3 = { x: 0, y: 0, z: 0 };
  private to: V3 = { x: 0, y: 0, z: 0 };
  private duration = 1;
  private height = 0;
  private t = 1;

  reset(at: V3): void {
    this.pos.x = this.from.x = this.to.x = at.x;
    this.pos.y = this.from.y = this.to.y = at.y;
    this.pos.z = this.from.z = this.to.z = at.z;
    this.t = 1;
  }

  start(to: V3, duration: number, height: number): void {
    this.from = { ...this.pos };
    this.to = { ...to };
    this.duration = Math.max(0.05, duration);
    this.height = height;
    this.t = 0;
  }

  get moving(): boolean {
    return this.t < 1;
  }

  // 0..1 progress of the hop in progress (1 when none).
  get progress(): number {
    return this.t;
  }

  step(dt: number): void {
    if (this.t >= 1) return;
    this.t = Math.min(1, this.t + dt / this.duration);
    hopPoint(this.from, this.to, this.t, this.height, this.pos);
  }
}

export function spinYaw(x: number, turns = 1): number {
  return TAU * turns * smooth(x);
}

export function headingTo(from: { x: number; z: number }, to: { x: number; z: number }): number {
  return Math.atan2(to.x - from.x, to.z - from.z);
}
