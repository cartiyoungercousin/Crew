// small pure math helpers shared by the desk-buddy world, the behaviours and the animation layer.

export const TAU = Math.PI * 2;

export const clamp = (v: number, lo: number, hi: number): number =>
  hi < lo ? lo : Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
export const sign = (v: number): 1 | -1 => (v < 0 ? -1 : 1);
export const saturate = (v: number): number => clamp(v, 0, 1);

export const smooth = (x: number): number => {
  const k = saturate(x);
  return k * k * (3 - 2 * k);
};
// Quintic smootherstep: zero velocity AND acceleration at both ends (speed ramps).
export const smoother = (x: number): number => {
  const k = saturate(x);
  return k * k * k * (k * (k * 6 - 15) + 10);
};
export const easeOutCubic = (x: number): number => 1 - Math.pow(1 - saturate(x), 3);
export const easeInCubic = (x: number): number => Math.pow(saturate(x), 3);
export const easeOutBack = (x: number): number => {
  const k = saturate(x);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2);
};
export const bump = (x: number, a: number, b: number, f: number): number =>
  smooth((x - a) / f) * (1 - smooth((x - (b - f)) / f));
// 0 -> 1 over a..a+f and stays.
export const ramp = (x: number, a: number, f: number): number => smooth((x - a) / f);

export function shortestAngle(from: number, to: number): number {
  let d = (to - from) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d <= -Math.PI) d += TAU;
  return d;
}

// Wrap a phase into [0, 1).
export const wrap01 = (v: number): number => v - Math.floor(v);
export function phaseDistance(a: number, b: number): number {
  const d = Math.abs(wrap01(a) - wrap01(b));
  return Math.min(d, 1 - d);
}

export function smoothDamp(
  value: number,
  target: number,
  vel: { v: number },
  smoothTime: number,
  dt: number,
): number {
  const st = Math.max(0.0001, smoothTime);
  const omega = 2 / st;
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = value - target;
  const temp = (vel.v + omega * change) * dt;
  vel.v = (vel.v - omega * temp) * exp;
  return target + (change + temp) * exp;
}

export class Spring {
  value: number;
  vel = 0;
  constructor(
    value = 0,
    public omega = 14,
    public zeta = 0.45,
  ) {
    this.value = value;
  }
  step(target: number, dt: number): number {
    // Semi-implicit Euler, sub-stepped so a long frame cannot blow it up
    const n = Math.max(1, Math.ceil(dt / 0.008));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      const acc =
        this.omega * this.omega * (target - this.value) - 2 * this.zeta * this.omega * this.vel;
      this.vel += acc * h;
      this.value += this.vel * h;
    }
    return this.value;
  }
  set(value: number): void {
    this.value = value;
    this.vel = 0;
  }
}

/** Move `value` toward `target` by at most `maxStep` */
export function approach(value: number, target: number, maxStep: number): number {
  const d = target - value;
  return Math.abs(d) <= maxStep ? target : value + Math.sign(d) * maxStep;
}
