import { Vector3 } from 'three';
import { applyLook, easeToward, wrapAngle, type Look } from '../player/playerMath';
import type { WallRay } from '../player/PlayerCamera';
import { ARM_PADDING, easeArm } from '../player/springArm';

export type DriveView = 'chase' | 'seat';

export interface ChaseSubject {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Speed along the heading (m/s) */
  v: number;
  /** half the length and the height of the car */
  hz: number;
  height: number;
  eye: { x: number; y: number; z: number };
}

const BASE_PITCH = -0.27;
const LIFTS = [0, -0.3, -0.6, -0.85] as const;
const LOOK_HOLD = 1.3;
const HEADING_RATE = 4.5;
/** Roofs and porches are in nobody's collision world */
const EAVES = 1.4;
const EAVES_Y = 2.15;
const PROBES = [
  [0, 0],
  [0.3, 0],
  [-0.3, 0],
  [0, 0.2],
  [0, -0.2],
] as const;

const _pivot = new Vector3();
const _back = new Vector3();
const _p = new Vector3();
const _flat = new Vector3();

export class ChaseCamera {
  readonly pos = new Vector3();
  yaw = 0;
  pitch = 0;
  shown: DriveView = 'chase';
  private look: Look = { yaw: 0, pitch: 0 };
  private idle = 0;
  private heading = 0;
  private lift = 0;
  private goal = 0;
  private settled = 0;
  private arm = Infinity;
  private room = 0;

  /** Start behind the car, nothing eased */
  reset(yaw: number): void {
    this.heading = yaw;
    this.look = { yaw: 0, pitch: 0 };
    this.idle = 0;
    this.lift = 0;
    this.goal = 0;
    this.settled = 0;
    this.arm = Infinity;
    this.room = 0;
    this.shown = 'chase';
  }

  addLook(dx: number, dy: number, sensitivity: number, invertY: boolean): void {
    this.look = applyLook(this.look, dx, dy, sensitivity, invertY);
    this.idle = 0;
  }

  private back(yaw: number, pitch: number): Vector3 {
    const c = Math.cos(pitch);
    return _back.set(-Math.sin(yaw) * c, -Math.sin(pitch), -Math.cos(yaw) * c);
  }

  update(
    dt: number,
    car: ChaseSubject,
    view: DriveView,
    ray: WallRay | null,
    reduced: boolean,
    over: WallRay | null = ray,
  ): boolean {
    const before = this.shown;
    const first = this.arm === Infinity;
    this.idle += dt;
    if (this.idle > LOOK_HOLD && Math.abs(car.v) > 1.2) {
      this.look.yaw = easeToward(this.look.yaw, 0, 2.6, dt);
      this.look.pitch = easeToward(this.look.pitch, 0, 2.6, dt);
    }
    this.heading = reduced
      ? car.yaw
      : wrapAngle(
          this.heading + wrapAngle(car.yaw - this.heading) * (1 - Math.exp(-HEADING_RATE * dt)),
        );

    const wantArm = 3 + car.hz * 1.25;
    const need = car.hz + 1;
    const yaw = wrapAngle(this.heading + this.look.yaw);
    const base = Math.max(-1.25, Math.min(0.05, BASE_PITCH + this.look.pitch));
    _pivot.set(car.x, car.y + car.height * 0.6 + 0.55, car.z);
    // how far back the camera can go before it is under (or in) the roof of a house that stands
    // there
    const wall =
      ray?.(
        _p.set(car.x, car.y + EAVES_Y - 0.25, car.z),
        _flat.set(-Math.sin(yaw), 0, -Math.cos(yaw)),
        wantArm + EAVES,
      ) ?? null;
    const under = (pitch: number): number =>
      wall === null
        ? Infinity
        : Math.max(
            (wall - EAVES) / Math.cos(pitch),
            pitch < -0.01 ? (car.y + EAVES_Y - _pivot.y) / -Math.sin(pitch) : Infinity,
          );
    // the lowest view with room behind the car and nothing in between, else the one with the most
    // room
    let goal = 0;
    let best = -1;
    let open = false;
    for (const l of LIFTS) {
      const pitch = Math.max(-1.3, base + l);
      const dir = this.back(yaw, pitch);
      const hit = ray?.(_pivot, dir, wantArm + ARM_PADDING) ?? null;
      const clear = Math.min(hit === null ? wantArm : hit - ARM_PADDING, under(pitch));
      const roomy = clear >= wantArm * 0.85;
      if (clear > best + 0.05) {
        best = clear;
        goal = l;
      }
      if (roomy && (over?.(_pivot, dir, wantArm + ARM_PADDING) ?? null) === null) {
        goal = l;
        open = true;
      }
      if (open) break;
    }
    // (up at once, down again only after a moment: it does not bob over every fence post)
    this.settled = goal > this.goal ? this.settled + dt : 0;
    if (goal < this.goal || this.settled > 0.8) this.goal = goal;
    goal = this.goal;
    // (a view lost to a wall comes back a moment after there is room again, so it never flickers
    // between the two)
    const seated = this.shown === 'seat';
    this.room = best >= need + (seated ? 0.8 : 0) ? this.room + dt : 0;
    const fits = first || !seated ? best >= need : this.room > 0.25;
    this.shown = view === 'seat' || !fits ? 'seat' : 'chase';
    if (first || reduced || (seated && this.shown === 'chase')) {
      this.lift = goal;
      this.arm = wantArm;
    } else this.lift = easeToward(this.lift, goal, 3.5, dt);

    if (this.shown === 'seat') {
      this.pos.set(car.eye.x, car.eye.y, car.eye.z);
      this.yaw = wrapAngle(car.yaw + this.look.yaw);
      this.pitch = Math.max(-1.2, Math.min(1, this.look.pitch - 0.05));
      return before !== this.shown;
    }
    this.yaw = yaw;
    this.pitch = Math.max(-1.3, base + this.lift);
    const dir = this.back(this.yaw, this.pitch);
    let reach = Math.max(0.6, Math.min(wantArm, under(this.pitch)));
    if (ray)
      for (const [side, up] of PROBES) {
        _p.set(
          _pivot.x - Math.cos(this.yaw) * side,
          _pivot.y + up,
          _pivot.z + Math.sin(this.yaw) * side,
        );
        const hit = ray(_p, dir, wantArm + ARM_PADDING);
        if (hit !== null) reach = Math.min(reach, Math.max(0.6, hit - ARM_PADDING));
      }
    this.arm = easeArm(this.arm, reach, dt, reduced);
    this.pos.copy(_pivot).addScaledVector(dir, this.arm);
    this.pos.y = Math.max(this.pos.y, car.y + 0.45);
    return before !== this.shown;
  }
}
