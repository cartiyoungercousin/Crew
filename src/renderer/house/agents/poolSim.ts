export interface Ball {
  x: number;
  z: number;
  vx: number;
  vz: number;
  alive: boolean;
}

export interface TableShape {
  /** Half extents of the playing surface (the cushions' inner edges), in the table's frame */
  hx: number;
  hz: number;
  radius: number;
  pocket: number;
}

export const BALL_RADIUS = 0.0285;
export const DEFAULT_TABLE: TableShape = { hx: 1.02, hz: 0.46, radius: BALL_RADIUS, pocket: 0.07 };
export const STOP_SPEED = 0.025;

export class PoolSim {
  readonly balls: Ball[];

  constructor(
    positions: readonly { x: number; z: number }[],
    readonly shape: TableShape = DEFAULT_TABLE,
  ) {
    this.balls = positions.map((p) => ({ x: p.x, z: p.z, vx: 0, vz: 0, alive: true }));
  }

  get moving(): boolean {
    return this.balls.some((b) => b.alive && Math.hypot(b.vx, b.vz) > STOP_SPEED);
  }

  /** Hit ball `i` toward (tx, tz) with a speed in m/s */
  strike(i: number, tx: number, tz: number, speed: number): void {
    const b = this.balls[i];
    if (!b || !b.alive) return;
    const dx = tx - b.x;
    const dz = tz - b.z;
    const d = Math.hypot(dx, dz) || 1;
    b.vx = (dx / d) * speed;
    b.vz = (dz / d) * speed;
  }

  private pockets(): { x: number; z: number }[] {
    const { hx, hz } = this.shape;
    return [
      { x: -hx, z: -hz },
      { x: hx, z: -hz },
      { x: -hx, z: hz },
      { x: hx, z: hz },
      { x: 0, z: -hz - 0.02 },
      { x: 0, z: hz + 0.02 },
    ];
  }

  step(dt: number): void {
    const steps = Math.max(1, Math.ceil(dt / 0.004));
    const h = dt / steps;
    for (let s = 0; s < steps; s++) this.substep(h);
  }

  private substep(h: number): void {
    const { hx, hz, radius, pocket } = this.shape;
    const bs = this.balls;
    for (const b of bs) {
      if (!b.alive) continue;
      b.x += b.vx * h;
      b.z += b.vz * h;
      // Rolling friction: an exponential slow-down plus a small constant, so balls come to rest
      const speed = Math.hypot(b.vx, b.vz);
      if (speed > 0) {
        const k = Math.max(0, speed - 0.12 * h) / speed;
        const damp = Math.exp(-0.55 * h) * k;
        b.vx *= damp;
        b.vz *= damp;
        if (Math.hypot(b.vx, b.vz) < STOP_SPEED) {
          b.vx = 0;
          b.vz = 0;
        }
      }
      // Cushions
      const lx = hx - radius;
      const lz = hz - radius;
      if (b.x > lx) {
        b.x = lx - (b.x - lx);
        b.vx = -Math.abs(b.vx) * 0.78;
      } else if (b.x < -lx) {
        b.x = -lx + (-lx - b.x);
        b.vx = Math.abs(b.vx) * 0.78;
      }
      if (b.z > lz) {
        b.z = lz - (b.z - lz);
        b.vz = -Math.abs(b.vz) * 0.78;
      } else if (b.z < -lz) {
        b.z = -lz + (-lz - b.z);
        b.vz = Math.abs(b.vz) * 0.78;
      }
      // Pockets.
      for (const p of this.pockets()) {
        if (Math.hypot(b.x - p.x, b.z - p.z) < pocket) {
          b.alive = false;
          b.vx = b.vz = 0;
          break;
        }
      }
    }
    // Ball against ball: equal masses, elastic.
    for (let i = 0; i < bs.length; i++) {
      const a = bs[i] as Ball;
      if (!a.alive) continue;
      for (let j = i + 1; j < bs.length; j++) {
        const b = bs[j] as Ball;
        if (!b.alive) continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const dist = Math.hypot(dx, dz);
        if (dist >= radius * 2 || dist < 1e-9) continue;
        const nx = dx / dist;
        const nz = dz / dist;
        const overlap = radius * 2 - dist;
        a.x -= nx * overlap * 0.5;
        a.z -= nz * overlap * 0.5;
        b.x += nx * overlap * 0.5;
        b.z += nz * overlap * 0.5;
        const rel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
        if (rel <= 0) continue;
        a.vx -= rel * nx;
        a.vz -= rel * nz;
        b.vx += rel * nx;
        b.vz += rel * nz;
      }
    }
  }

  static rack(
    apex: { x: number; z: number },
    n = 15,
    radius = BALL_RADIUS,
  ): { x: number; z: number }[] {
    const out: { x: number; z: number }[] = [];
    const gap = radius * 2 * 1.002;
    let row = 0;
    while (out.length < n) {
      for (let k = 0; k <= row && out.length < n; k++) {
        out.push({ x: apex.x + row * gap * 0.866, z: apex.z + (k - row / 2) * gap });
      }
      row++;
    }
    return out;
  }
}
