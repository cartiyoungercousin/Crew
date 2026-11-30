import { CatmullRomCurve3, Vector3 } from 'three';

export const COASTER_SCALE = 1.3;
export const COASTER_LIFT = 3;

const R = 1.15;
const LOOP_CX = 0.1;
const LOOP_Z0 = 1.35;
const LOOP_BASE = 0.5;

function loopPoints(): Vector3[] {
  const out: Vector3[] = [];
  const n = 14;
  const cy = LOOP_BASE + R;
  for (let i = 1; i < n; i++) {
    const phi = (i / n) * Math.PI * 2;
    out.push(
      new Vector3(LOOP_CX - R * Math.sin(phi), cy - R * Math.cos(phi), LOOP_Z0 + 0.75 * (i / n)),
    );
  }
  return out;
}

export function coasterControlPoints(): Vector3[] {
  const pts: Vector3[] = [
    // the station, rolling out toward the lift
    new Vector3(-3.0, 0.45, -2.3),
    new Vector3(-1.4, 0.45, -2.3),
    // the lift hill
    new Vector3(0.6, 0.9, -2.3),
    new Vector3(2.4, 2.4, -2.2),
    new Vector3(3.3, 3.4, -1.3),
    // over the top, a banked turn
    new Vector3(3.4, 3.3, 0.1),
    // the drop, toward the loop
    new Vector3(2.8, 1.9, 1.3),
    new Vector3(1.9, 0.75, LOOP_Z0),
    new Vector3(LOOP_CX + 0.05, LOOP_BASE, LOOP_Z0),
    ...loopPoints(),
    // out of the loop, over a camelback, round the back
    new Vector3(LOOP_CX - 0.1, LOOP_BASE, LOOP_Z0 + 0.78),
    new Vector3(-1.4, 0.9, LOOP_Z0 + 0.8),
    new Vector3(-2.8, 1.1, 1.3),
    new Vector3(-3.5, 0.9, 0.0),
    new Vector3(-3.5, 0.6, -1.3),
  ];
  return pts.map(
    (p) =>
      new Vector3(p.x * COASTER_SCALE, p.y * COASTER_SCALE + COASTER_LIFT, p.z * COASTER_SCALE),
  );
}

export const G = 9.8;
export const LIFT_SPEED = 1.5;
export const MIN_SPEED = 1.7;
export const MAX_SPEED = 6.8;
// The crest the cart starts its run from.
export const CREST_Y = 3.4 * COASTER_SCALE + COASTER_LIFT;

export interface Frame {
  p: Vector3;
  t: Vector3;
  up: Vector3;
  // To the cart's left (unit).
  side: Vector3;
}

export class CoasterTrack {
  readonly curve: CatmullRomCurve3;
  readonly length: number;
  readonly frames: Frame[];
  private readonly n: number;
  readonly liftFrom: number;
  readonly liftTo: number;
  readonly stationTo: number;

  constructor(samples = 480) {
    this.curve = new CatmullRomCurve3(coasterControlPoints(), true, 'centripetal');
    this.curve.arcLengthDivisions = 1200;
    this.length = this.curve.getLength();
    this.n = samples;
    this.frames = this.buildFrames(samples);
    // fractions measured on the curve (the control points above fix them)
    let liftFrom = 0;
    let liftTo = 0;
    let top = -1;
    for (let i = 0; i < samples; i++) {
      const f = this.frames[i] as Frame;
      if (f.p.y > top) {
        top = f.p.y;
        liftTo = i / samples;
      }
    }
    for (let i = 0; i < samples; i++) {
      const f = this.frames[i] as Frame;
      if (f.p.x > -1.5 * COASTER_SCALE && f.t.y > 0.05) {
        liftFrom = i / samples;
        break;
      }
    }
    this.liftFrom = liftFrom;
    this.liftTo = liftTo;
    this.stationTo = liftFrom;
  }

  private buildFrames(count: number): Frame[] {
    const pts: Vector3[] = [];
    const tans: Vector3[] = [];
    for (let i = 0; i < count; i++) {
      const u = i / count;
      pts.push(this.curve.getPointAt(u));
      tans.push(this.curve.getTangentAt(u).normalize());
    }
    // parallel transport of the up vector from the station
    const ups: Vector3[] = [];
    let up = new Vector3(0, 1, 0);
    {
      const t0 = tans[0] as Vector3;
      up = up.sub(t0.clone().multiplyScalar(up.dot(t0))).normalize();
    }
    ups.push(up.clone());
    for (let i = 1; i < count; i++) {
      const a = tans[i - 1] as Vector3;
      const b = tans[i] as Vector3;
      const axis = new Vector3().crossVectors(a, b);
      const s = axis.length();
      if (s > 1e-9) {
        const ang = Math.atan2(s, a.dot(b));
        up = up.clone().applyAxisAngle(axis.normalize(), ang);
      }
      const bi = b;
      up = up.sub(bi.clone().multiplyScalar(up.dot(bi))).normalize();
      ups.push(up.clone());
    }
    const a = tans[count - 1] as Vector3;
    const b = tans[0] as Vector3;
    let last = up.clone();
    {
      const axis = new Vector3().crossVectors(a, b);
      const s = axis.length();
      if (s > 1e-9) last = last.applyAxisAngle(axis.normalize(), Math.atan2(s, a.dot(b)));
    }
    const first = ups[0] as Vector3;
    const t0 = tans[0] as Vector3;
    const cross = new Vector3().crossVectors(last, first);
    const residual = Math.atan2(cross.dot(t0), last.dot(first));
    const frames: Frame[] = [];
    for (let i = 0; i < count; i++) {
      const t = tans[i] as Vector3;
      let u = (ups[i] as Vector3).clone();
      u.applyAxisAngle(t, residual * (i / count));
      // a little bank into the flat turns (the loop is left as it is): lean toward the inside of
      // the bend
      const next = tans[(i + 1) % count] as Vector3;
      const horiz = Math.max(0, 1 - Math.abs(t.y) * 1.6);
      if (horiz > 0 && u.y > 0.3) {
        const turn = Math.atan2(t.x * next.z - t.z * next.x, t.x * next.x + t.z * next.z);
        const lean = Math.max(-0.5, Math.min(0.5, turn * (count / 6) * 0.12)) * horiz;
        u = u.applyAxisAngle(t, -lean);
      }
      u.normalize();
      const side = new Vector3().crossVectors(u, t).normalize();
      frames.push({ p: pts[i] as Vector3, t: t.clone(), up: u, side });
    }
    return frames;
  }

  // The frame at an arc fraction (0..1, wraps).
  frameAt(u: number, out?: Frame): Frame {
    const x = ((u % 1) + 1) % 1;
    const f = x * this.n;
    const i = Math.floor(f);
    const k = f - i;
    const a = this.frames[i % this.n] as Frame;
    const b = this.frames[(i + 1) % this.n] as Frame;
    const r = out ?? { p: new Vector3(), t: new Vector3(), up: new Vector3(), side: new Vector3() };
    r.p.lerpVectors(a.p, b.p, k);
    r.t.lerpVectors(a.t, b.t, k).normalize();
    r.up.lerpVectors(a.up, b.up, k);
    // keep up perpendicular to the tangent, then derive the side
    r.up.sub(r.t.clone().multiplyScalar(r.up.dot(r.t))).normalize();
    r.side.crossVectors(r.up, r.t).normalize();
    return r;
  }

  heightAt(u: number): number {
    return this.frameAt(u).p.y;
  }

  /** The cart's speed (m/s) at a fraction of the lap */
  speedAt(u: number): number {
    const x = ((u % 1) + 1) % 1;
    const inLift = x >= this.liftFrom && x <= this.liftTo;
    const inStation = x < this.liftFrom || x > 0.94;
    if (inLift || inStation) return LIFT_SPEED + (inStation ? 0.4 : 0);
    const h = this.heightAt(x);
    const v = Math.sqrt(Math.max(0, 2 * G * (CREST_Y - h)) * 0.78 + MIN_SPEED * MIN_SPEED);
    return Math.min(MAX_SPEED, v);
  }

  advance(u: number, dt: number): number {
    // a few small steps so the speed follows the height through the drop
    const steps = Math.max(1, Math.ceil(dt / 0.02));
    let x = u;
    for (let i = 0; i < steps; i++) x += (this.speedAt(x) * dt) / steps / this.length;
    return ((x % 1) + 1) % 1;
  }

  lapSeconds(): number {
    let u = 0;
    let t = 0;
    const dt = 0.02;
    while (t < 200) {
      const next = this.advance(u, dt);
      t += dt;
      if (next < u) return t;
      u = next;
    }
    return t;
  }
}
