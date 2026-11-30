import type { PropKind } from '@shared/house/botLots';

export const GRAVITY = 9.8;
/** No more than this many bodies move at the same time */
export const MAX_ACTIVE = 40;
export const SLEEP_AFTER = 0.6;
const SLEEP_SPEED = 0.18;
const SLEEP_SPIN = 0.6;
const STEP = 1 / 60;
const MAX_STEPS = 4;

export type { PropKind };

export interface PropSpec {
  radius: number;
  height: number;
  mass: number;
  bounce: number;
  drag: number;
  round: boolean;
  // How hard a hit (m/s of speed given) tips it over.
  topple: number;
}

export const PROP_SPECS: Readonly<Record<PropKind, PropSpec>> = {
  bin: { radius: 0.3, height: 0.8, mass: 2.2, bounce: 0.25, drag: 4.2, round: false, topple: 2.2 },
  ball: { radius: 0.24, height: 0.48, mass: 0.6, bounce: 0.6, drag: 3.2, round: true, topple: 99 },
  gnome: { radius: 0.22, height: 0.65, mass: 1.6, bounce: 0.2, drag: 5, round: false, topple: 1.6 },
  chair: { radius: 0.5, height: 0.9, mass: 3, bounce: 0.15, drag: 5.5, round: false, topple: 3 },
  cone: { radius: 0.2, height: 0.6, mass: 0.7, bounce: 0.3, drag: 4, round: false, topple: 1.2 },
  bike: { radius: 0.55, height: 1, mass: 4, bounce: 0.1, drag: 6, round: false, topple: 3.4 },
};

export interface Body {
  id: string;
  kind: PropKind;
  spec: PropSpec;
  /** Position of the base's centre (y = height above the ground) */
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  yawRate: number;
  tip: number;
  tipRate: number;
  // The heading (radians) the body falls toward.
  tipDir: number;
  roll: number;
  sleeping: boolean;
  still: number;
  /** Where it started (a reset puts it back) */
  home: { x: number; z: number; yaw: number };
}

export interface StaticBox {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  top: number;
}

export interface Bounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface ImpulseEvent {
  id: string;
  speed: number;
}

export function makeBody(id: string, kind: PropKind, x: number, z: number, yaw = 0): Body {
  const spec = PROP_SPECS[kind];
  return {
    id,
    kind,
    spec,
    x,
    y: 0,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: (yaw * Math.PI) / 180,
    yawRate: 0,
    tip: 0,
    tipRate: 0,
    tipDir: 0,
    roll: 0,
    sleeping: true,
    still: SLEEP_AFTER,
    home: { x, z, yaw: (yaw * Math.PI) / 180 },
  };
}

export class PhysicsWorld {
  readonly bodies: Body[] = [];
  boxes: StaticBox[] = [];
  bounds: Bounds = { minX: 0.5, maxX: 39.5, minZ: 0.5, maxZ: 47 };
  private acc = 0;
  readonly events: ImpulseEvent[] = [];

  add(body: Body): Body {
    this.bodies.push(body);
    return body;
  }

  get(id: string): Body | undefined {
    return this.bodies.find((b) => b.id === id);
  }

  get activeCount(): number {
    let n = 0;
    for (const b of this.bodies) if (!b.sleeping) n++;
    return n;
  }

  /** Wake a body and give it a velocity change (m/s) */
  push(body: Body, dvx: number, dvy: number, dvz: number): boolean {
    const wasSleeping = body.sleeping;
    if (wasSleeping && this.activeCount >= MAX_ACTIVE) return false;
    const k = 1 / Math.sqrt(body.spec.mass);
    body.vx += dvx * k;
    body.vy += dvy * k;
    body.vz += dvz * k;
    body.sleeping = false;
    body.still = 0;
    const given = Math.hypot(dvx, dvz) * k;
    this.events.push({ id: body.id, speed: given });
    if (!body.spec.round && given > body.spec.topple && body.tip < 0.2) {
      body.tipDir = Math.atan2(dvx, dvz);
      body.tipRate = 4 + given * 0.8;
    }
    body.yawRate += given * (((hash(body.id) % 7) - 3) / 3) * 1.2;
    return true;
  }

  blast(cx: number, cy: number, cz: number, radius: number, strength: number): Body[] {
    const hit: { b: Body; d: number }[] = [];
    for (const b of this.bodies) {
      const d = Math.hypot(b.x - cx, b.y + b.spec.height / 2 - cy, b.z - cz);
      if (d < radius) hit.push({ b, d });
    }
    hit.sort((p, q) => p.d - q.d);
    const moved: Body[] = [];
    for (const { b, d } of hit) {
      const fall = 1 - d / radius;
      const s = strength * fall * fall * (3 - 2 * fall) + strength * 0.08 * fall;
      const dx = b.x - cx;
      const dz = b.z - cz;
      const len = Math.hypot(dx, dz) || 1;
      const lift = 0.35 + 0.45 * fall;
      if (this.push(b, (dx / len) * s, s * lift, (dz / len) * s)) moved.push(b);
    }
    return moved;
  }

  reset(body: Body): void {
    body.x = body.home.x;
    body.z = body.home.z;
    body.y = 0;
    body.vx = body.vy = body.vz = 0;
    body.yaw = body.home.yaw;
    body.yawRate = 0;
    body.tip = 0;
    body.tipRate = 0;
    body.roll = 0;
    body.sleeping = true;
    body.still = SLEEP_AFTER;
  }

  update(dt: number): void {
    this.acc = Math.min(this.acc + dt, STEP * MAX_STEPS);
    this.events.length = 0;
    while (this.acc >= STEP) {
      this.acc -= STEP;
      this.step(STEP);
    }
  }

  private step(dt: number): void {
    const live: Body[] = [];
    for (const b of this.bodies) if (!b.sleeping) live.push(b);
    // keep the cap: when too many are moving the slowest ones settle at once
    if (live.length > MAX_ACTIVE) {
      live.sort((a, b) => speedOf(b) - speedOf(a));
      for (const b of live.slice(MAX_ACTIVE)) settle(b);
      live.length = MAX_ACTIVE;
    }
    for (const b of live) this.integrate(b, dt);
    // props push each other (only awake ones start a push; a sleeper hit by one wakes)
    for (let i = 0; i < live.length; i++) {
      const a = live[i] as Body;
      for (const b of this.bodies) {
        if (b === a) continue;
        this.collide(a, b);
      }
    }
    for (const b of live) {
      if (b.sleeping) continue;
      const speed = speedOf(b);
      const grounded = b.y <= 1e-3 && Math.abs(b.vy) < 0.4;
      const calm =
        speed < SLEEP_SPEED && Math.abs(b.yawRate) < SLEEP_SPIN && Math.abs(b.tipRate) < 0.3;
      if (grounded && calm) {
        b.still += dt;
        if (b.still >= SLEEP_AFTER) {
          b.sleeping = true;
          b.vx = b.vy = b.vz = 0;
          b.yawRate = 0;
          b.tipRate = 0;
        }
      } else b.still = 0;
    }
  }

  private integrate(b: Body, dt: number): void {
    const s = b.spec;
    b.vy -= GRAVITY * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
    b.yaw += b.yawRate * dt;
    // ground
    if (b.y <= 0) {
      b.y = 0;
      if (b.vy < -0.6) {
        b.vy = -b.vy * s.bounce;
        // a hard landing scrubs some sideways speed and tips a tall prop
        b.vx *= 0.94;
        b.vz *= 0.94;
      } else b.vy = 0;
      const sp = Math.hypot(b.vx, b.vz);
      if (sp > 0) {
        const keep = Math.max(0, sp - s.drag * dt) / sp;
        b.vx *= keep;
        b.vz *= keep;
      }
      b.yawRate *= Math.max(0, 1 - 2.2 * dt);
      if (s.round) b.roll += (sp / s.radius) * dt;
    }
    // tipping: a tall prop falls toward its tip heading until it lies (about 80 degrees) and rocks
    // to rest there
    if (!s.round) {
      if (b.tipRate !== 0 || b.tip > 0) {
        b.tip += b.tipRate * dt;
        b.tipRate += (b.tip < 1.4 ? 7 : -6) * dt * (b.tip > 0.25 ? 1 : 0.2);
        if (b.tip >= 1.45) {
          b.tip = 1.45;
          b.tipRate *= -0.18;
          if (Math.abs(b.tipRate) < 0.4) b.tipRate = 0;
        }
        if (b.tip < 0) {
          b.tip = 0;
          b.tipRate = 0;
        }
      }
    }
    // static boxes and the lot's edge
    for (const box of this.boxes) this.pushOut(b, box);
    const r = s.radius;
    const bd = this.bounds;
    if (b.x < bd.minX + r) {
      b.x = bd.minX + r;
      b.vx = Math.abs(b.vx) * 0.4;
    } else if (b.x > bd.maxX - r) {
      b.x = bd.maxX - r;
      b.vx = -Math.abs(b.vx) * 0.4;
    }
    if (b.z < bd.minZ + r) {
      b.z = bd.minZ + r;
      b.vz = Math.abs(b.vz) * 0.4;
    } else if (b.z > bd.maxZ - r) {
      b.z = bd.maxZ - r;
      b.vz = -Math.abs(b.vz) * 0.4;
    }
  }

  private pushOut(b: Body, box: StaticBox): void {
    if (b.y >= box.top - 0.02) return;
    const r = b.spec.radius;
    const cx = Math.max(box.minX, Math.min(b.x, box.maxX));
    const cz = Math.max(box.minZ, Math.min(b.z, box.maxZ));
    let dx = b.x - cx;
    let dz = b.z - cz;
    const d = Math.hypot(dx, dz);
    if (d >= r) return;
    if (d < 1e-6) {
      // the centre is inside the box: leave by the nearest face
      const l = b.x - box.minX;
      const rr = box.maxX - b.x;
      const t = b.z - box.minZ;
      const bt = box.maxZ - b.z;
      const m = Math.min(l, rr, t, bt);
      dx = m === l ? -1 : m === rr ? 1 : 0;
      dz = m === t ? -1 : m === bt ? 1 : 0;
      b.x += dx * (m + r);
      b.z += dz * (m + r);
    } else {
      dx /= d;
      dz /= d;
      b.x = cx + dx * r;
      b.z = cz + dz * r;
    }
    const vn = b.vx * dx + b.vz * dz;
    if (vn < 0) {
      const e = 0.35 + b.spec.bounce * 0.4;
      b.vx -= (1 + e) * vn * dx;
      b.vz -= (1 + e) * vn * dz;
    }
  }

  private collide(a: Body, b: Body): void {
    const rr = a.spec.radius + b.spec.radius;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const d2 = dx * dx + dz * dz;
    if (d2 >= rr * rr || d2 === 0) return;
    // different heights do not touch (a ball lobbed over a bin)
    if (a.y > b.spec.height * 0.9 + b.y || b.y > a.spec.height * 0.9 + a.y) return;
    const d = Math.sqrt(d2);
    const nx = dx / d;
    const nz = dz / d;
    const overlap = rr - d;
    const ma = a.spec.mass;
    const mb = b.spec.mass;
    const wa = b.sleeping ? 1 : mb / (ma + mb);
    const wb = b.sleeping ? 0 : ma / (ma + mb);
    a.x -= nx * overlap * wa;
    a.z -= nz * overlap * wa;
    b.x += nx * overlap * wb;
    b.z += nz * overlap * wb;
    const rv = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
    if (rv <= 0) return;
    const e = 0.5;
    const j = ((1 + e) * rv) / (1 / ma + 1 / mb);
    // a sleeper hit by a mover wakes (if the cap allows): the transfer is the push
    const transfer = j / mb;
    if (b.sleeping) {
      this.push(
        b,
        nx * transfer * Math.sqrt(mb),
        0.4 * Math.min(2, transfer),
        nz * transfer * Math.sqrt(mb),
      );
    } else {
      b.vx += nx * transfer;
      b.vz += nz * transfer;
    }
    a.vx -= (nx * j) / ma;
    a.vz -= (nz * j) / ma;
  }
}

function speedOf(b: Body): number {
  return Math.hypot(b.vx, b.vy, b.vz) + Math.abs(b.yawRate) * 0.1 + Math.abs(b.tipRate) * 0.1;
}

function settle(b: Body): void {
  b.vx *= 0.2;
  b.vz *= 0.2;
  b.vy = Math.min(0, b.vy);
  b.yawRate *= 0.2;
  b.tipRate = 0;
  if (b.y < 0.05) {
    b.sleeping = true;
    b.vx = b.vz = b.vy = 0;
  }
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
