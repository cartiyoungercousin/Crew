import { Vector3, type Object3D } from 'three';
import { DESK_TOP_Y, type OfficeLayout } from '../scene/deskLayout';
import type { Crowd } from '../scene/crowd';
import type { NavGrid, Vec2 } from '../scene/navGrid';
import { findPath } from '../scene/pathfinding';
import type { OfficeScene } from '../scene/OfficeScene';
import { knobsFor } from './emberAnim';
import { EMBER_TIMES, EmberBrain, type EmberState } from './emberBrain';
import { EmberFox } from './EmberFox';
import { nearestDesk } from './busiest';

export interface PetPort {
  setOut(on: boolean): void;
}

export const DESK_REST = { x: 0.9, z: 1.47 } as const;
export const DESK_FLOOR = { x: 0.9, z: 1.04 } as const;
const DESK_END_Z = 1.3;
// The part of a hop spent crossing the desk top before he drops over the edge.
const EDGE_U = (DESK_REST.z - DESK_END_Z) / (DESK_REST.z - DESK_FLOOR.z);
const TROT_SPEED = 1.1;
// Metres he covers in one full stride cycle.
const STRIDE = 0.3;
const YIELD_RANGE = 0.8;

export interface PetDeps {
  scene: OfficeScene;
  deskGroup(index: number): Object3D | null;
  busiest(): number | null;
  reducedMotion(): boolean;
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hopDownY(u: number): number {
  const v = Math.min(1, Math.max(0, u));
  if (v < EDGE_U) return DESK_TOP_Y + 0.11 * Math.sin((Math.PI * v) / EDGE_U);
  const f = (v - EDGE_U) / (1 - EDGE_U);
  return DESK_TOP_Y * (1 - f ** 1.7);
}

export class PetHost implements PetPort {
  private fox: EmberFox | null = null;
  private brain: EmberBrain | null = null;
  private out = false;
  private layout: OfficeLayout | null = null;
  private grid: NavGrid | null = null;
  private crowd: Crowd | null = null;
  private shown: EmberState | null = null;
  private clock = 0;
  private readonly pos = new Vector3();
  private readonly from = new Vector3();
  private readonly to = new Vector3();
  private yaw = 0;
  private gaitPhase = 0;
  private path: Vec2[] = [];
  private pathIndex = 0;
  private replan = false;
  private moving = false;
  private steer = 0;
  private resting = false;
  // Dev and screenshots only: rest here (the desk frame) instead of at DESK_REST.
  restOverride: { x: number; z: number } | null = null;

  constructor(private readonly deps: PetDeps) {}

  /** The room was (re)built: new layout, grid and crowd */
  attach(layout: OfficeLayout, grid: NavGrid, crowd: Crowd): void {
    this.layout = layout;
    this.grid = grid;
    this.crowd = crowd;
    this.path = [];
  }

  setOut(on: boolean): void {
    if (on === this.out) return;
    this.out = on;
    if (!on) {
      this.fox?.setVisible(false);
      this.brain = null;
      this.shown = null;
    }
    this.deps.scene.wake();
  }

  get isOut(): boolean {
    return this.out;
  }

  get state(): { state: EmberState | null; at: number | null; goal: number | null } {
    return {
      state: this.brain?.state ?? null,
      at: this.brain?.at ?? null,
      goal: this.brain?.goal ?? null,
    };
  }

  get model(): EmberFox | null {
    return this.fox;
  }

  debugTrip(goal: number): void {
    this.brain?.forceTrip(goal);
  }

  private rand = mulberry(Date.now());

  private ensure(layout: OfficeLayout): { fox: EmberFox; brain: EmberBrain } {
    if (!this.fox) {
      this.fox = new EmberFox();
      this.deps.scene.scene.add(this.fox.group);
    }
    if (!this.brain) {
      this.brain = new EmberBrain(this.rand, this.homeDesk(layout));
      this.shown = null;
    }
    return { fox: this.fox, brain: this.brain };
  }

  private homeDesk(layout: OfficeLayout): number | null {
    return nearestDesk(
      layout.slots.map((s) => s.center),
      layout.ownerSpot.seat,
    );
  }

  private restWorld(at: number | null, out: Vector3): number | null {
    const layout = this.layout;
    if (!layout) return null;
    if (at === null) {
      const g = layout.waypoints.globe;
      out.set(g.x, 0.02, g.z);
      return Math.PI * 0.75;
    }
    const desk = this.deps.deskGroup(at);
    if (!desk) return null;
    desk.updateWorldMatrix(true, false);
    const rest = this.restOverride ?? DESK_REST;
    out.set(rest.x, DESK_TOP_Y, rest.z);
    desk.localToWorld(out);
    return desk.rotation.y + Math.PI / 2;
  }

  // Where he hops on or off a desk, on the floor.
  private floorWorld(at: number | null, out: Vector3): void {
    if (at === null) {
      this.restWorld(null, out);
      return;
    }
    const desk = this.deps.deskGroup(at);
    if (!desk) {
      out.copy(this.pos);
      out.y = 0;
      return;
    }
    desk.updateWorldMatrix(true, false);
    out.set(DESK_FLOOR.x, 0, DESK_FLOOR.z);
    desk.localToWorld(out);
  }

  update(dt: number): void {
    const layout = this.layout;
    if (!this.out || !layout) {
      this.fox?.setVisible(false);
      return;
    }
    const { fox, brain } = this.ensure(layout);
    const reduced = this.deps.reducedMotion();
    brain.tick(dt, {
      desks: layout.slots.length,
      busiest: this.deps.busiest(),
      home: this.homeDesk(layout),
      reduced,
    });
    if (brain.takeSnap()) this.shown = null;
    if (brain.state !== this.shown) this.enter(brain.state, fox, brain);
    if (!reduced) this.clock += dt;

    this.moving = false;
    this.steer = 0;
    switch (brain.state) {
      case 'down':
      case 'up':
        this.hop(brain, dt);
        break;
      case 'trot':
        this.trot(brain, dt);
        break;
      default:
        this.rest(brain, dt);
        break;
    }

    fox.group.position.copy(this.pos);
    fox.group.rotation.y = this.yaw;
    const knobs = knobsFor(brain.state, {
      t: brain.time,
      clock: reduced ? 0 : this.clock,
      gaitPhase: this.gaitPhase,
      steer: this.steer,
    });
    if (brain.state === 'trot' && !this.moving) knobs.gait = 0;
    if (reduced)
      fox.snapTo(knobs);
    else fox.target = knobs;
    fox.update(reduced ? 0 : dt, reduced ? 0 : this.clock);
    this.resting = brain.state === 'napping';
  }

  /** Called once as each state begins */
  private enter(state: EmberState, fox: EmberFox, brain: EmberBrain): void {
    this.shown = state;
    if (state === 'trot') this.planTrip(brain);
    if (state === 'napping' || state === 'waking' || state === 'curl' || state === 'settle') {
      const yaw = this.restWorld(brain.at, this.pos);
      fox.setVisible(yaw !== null);
      if (yaw !== null) this.yaw = yaw;
    } else fox.setVisible(true);
  }

  private rest(brain: EmberBrain, dt: number): void {
    const yaw = this.restWorld(brain.at, this.pos);
    this.fox?.setVisible(yaw !== null);
    if (yaw === null) return;
    // turn toward his rest heading without a jump (a reduced-motion fox is already there)
    this.yaw = this.turnToward(this.yaw, yaw, 6 * dt);
  }

  private hop(brain: EmberBrain, dt: number): void {
    const down = brain.state === 'down';
    const total = down ? EMBER_TIMES.down : EMBER_TIMES.up;
    const u = Math.min(1, brain.time / total);
    const deskAt = down ? brain.at : brain.goal;
    const rest = this.restWorld(deskAt, this.from);
    this.floorWorld(deskAt, this.to);
    if (rest === null) return;
    // a hop down runs desk -> floor; a hop up runs floor -> desk
    const k = down ? u : 1 - u;
    this.pos.x = this.from.x + (this.to.x - this.from.x) * k;
    this.pos.z = this.from.z + (this.to.z - this.from.z) * k;
    this.pos.y = deskAt === null ? 0.02 : hopDownY(k);
    const heading = Math.atan2(this.to.x - this.from.x, this.to.z - this.from.z);
    this.yaw = this.turnToward(this.yaw, down ? heading : heading + Math.PI, 14 * dt);
  }

  private planTrip(brain: EmberBrain): void {
    const grid = this.grid;
    const a: Vector3 = new Vector3();
    const b: Vector3 = new Vector3();
    this.floorWorld(brain.at, a);
    this.floorWorld(brain.goal, b);
    this.pos.copy(a);
    this.pos.y = 0;
    if (grid) {
      const r = findPath(grid, { x: a.x, z: a.z }, { x: b.x, z: b.z }, { snapRadius: 1.3 });
      this.path = r.waypoints.length > 1 ? r.waypoints.slice(1) : [{ x: b.x, z: b.z }];
    } else this.path = [{ x: b.x, z: b.z }];
    this.pathIndex = 0;
    this.replan = false;
  }

  private trot(brain: EmberBrain, dt: number): void {
    this.pos.y = 0;
    const walkers = this.crowd?.all() ?? [];
    // anyone coming close: step away from them (off their way) and wait until they have passed
    let near: { x: number; z: number } | null = null;
    let nearD = YIELD_RANGE;
    for (const w of walkers) {
      const d = Math.hypot(w.x - this.pos.x, w.z - this.pos.z);
      if (d < nearD) {
        nearD = d;
        near = w;
      }
    }
    if (near) {
      const dx = this.pos.x - near.x;
      const dz = this.pos.z - near.z;
      const d = Math.max(0.05, Math.hypot(dx, dz));
      const nx = this.pos.x + (dx / d) * 1.3 * dt;
      const nz = this.pos.z + (dz / d) * 1.3 * dt;
      if (!this.grid || this.grid.isWalkable({ x: nx, z: nz })) {
        this.pos.x = nx;
        this.pos.z = nz;
      }
      this.replan = true;
      this.yaw = this.turnToward(
        this.yaw,
        Math.atan2(near.x - this.pos.x, near.z - this.pos.z),
        8 * dt,
      );
      return; // standing, watching them go by
    }
    if (this.replan && this.grid) {
      this.replan = false;
      const b = new Vector3();
      this.floorWorld(brain.goal, b);
      const r = findPath(
        this.grid,
        { x: this.pos.x, z: this.pos.z },
        { x: b.x, z: b.z },
        { snapRadius: 1.3 },
      );
      this.path = r.waypoints.length > 1 ? r.waypoints.slice(1) : [{ x: b.x, z: b.z }];
      this.pathIndex = 0;
    }
    let budget = TROT_SPEED * dt;
    const before = { x: this.pos.x, z: this.pos.z };
    while (budget > 1e-6 && this.pathIndex < this.path.length) {
      const w = this.path[this.pathIndex]!;
      const d = Math.hypot(w.x - this.pos.x, w.z - this.pos.z);
      if (d <= budget) {
        this.pos.x = w.x;
        this.pos.z = w.z;
        budget -= d;
        this.pathIndex++;
      } else {
        this.pos.x += ((w.x - this.pos.x) / d) * budget;
        this.pos.z += ((w.z - this.pos.z) / d) * budget;
        budget = 0;
      }
    }
    const moved = Math.hypot(this.pos.x - before.x, this.pos.z - before.z);
    if (moved > 1e-5) {
      this.moving = true;
      const heading = Math.atan2(this.pos.x - before.x, this.pos.z - before.z);
      const turn = this.turnToward(this.yaw, heading, 10 * dt);
      this.steer = Math.max(-1, Math.min(1, wrapAngle(heading - this.yaw) * 1.2));
      this.yaw = turn;
      this.gaitPhase += (moved / STRIDE) * Math.PI * 2;
    }
    if (this.pathIndex >= this.path.length) brain.arrived();
  }

  private turnToward(from: number, to: number, maxStep: number): number {
    const d = wrapAngle(to - from);
    return from + Math.max(-maxStep, Math.min(maxStep, d));
  }

  dispose(): void {
    this.fox?.dispose();
    this.fox = null;
    this.brain = null;
  }

  // True while he is curled up asleep (for the dev handle).
  get asleep(): boolean {
    return this.resting;
  }
}

function wrapAngle(a: number): number {
  let v = a;
  while (v > Math.PI) v -= Math.PI * 2;
  while (v < -Math.PI) v += Math.PI * 2;
  return v;
}
