// An agent in one of the user's vehicles (Crew House driving)

import { Matrix4, Vector3 } from 'three';
import { wristTarget } from '../../shared/anim/grip';
import { base, type Clip } from '../../office/character/clips';
import type { Pose } from '../../office/character/pose';
import { SHORT_ARMS, hidesRiders, ridePointsOf, type RidePoints } from '../driving/ridePoints';
import { VEHICLE_POINTS } from '../world/catalog/models/vehicles';
import { HOUSE_SCALE, type HandTargets, type HouseActor } from './HouseActor';
import type { Run } from './runBase';

const STEP_SECONDS = 1.15;
const SLIDE = { car: 0.2, bike: 0.12 };

// the vehicle as its riders need it, refreshed once a frame before they are posed.
export interface RideFrame {
  itemId: string;
  readonly matrix: Matrix4;
  yaw: number;
  pitch: number;
  roll: number;
  steer: number;
  rolled: number;
  /** The top of the roof (lot metres): labels ride over it */
  roof: number;
}

export interface RideHost {
  readonly frame: RideFrame;
  /** The agent has walked up to it: false when it cannot get in after all */
  boards(rider: Rider): boolean;
  callHome(): void;
}

export interface DoorPlace {
  x: number;
  y: number;
  z: number;
}

type Phase = 'walk' | 'in' | 'seated' | 'out' | 'over';

/** From the wrist to the grip or the rim in the hand */
const REACH_OVER = 0.085;

const smooth = (k: number): number => k * k * (3 - 2 * k);
const _p = new Vector3();
const _q = new Vector3();
const _s = new Vector3();
const _m = new Matrix4();
const _axis = new Vector3();
const _pole = new Vector3();
const _feet = { left: new Vector3(), right: new Vector3() };

export class Rider implements Run {
  readonly kind = 'work' as const;
  phase: Phase = 'walk';
  /** It stands in the street now, not on the lot */
  outside = false;
  private actor: HouseActor | null = null;
  private t = 0;
  private slide = 0;
  private slideTo = 0;
  private measured = false;
  /** Too small for the saddle: it stands here, between the seat and the bars */
  private board: NonNullable<RidePoints['board']> | null = null;
  private readonly targets: HandTargets = {
    left: new Vector3(),
    right: new Vector3(),
    leftFrame: { finger: new Vector3(), back: new Vector3() },
    rightFrame: { finger: new Vector3(), back: new Vector3() },
    weight: 0,
  };

  constructor(
    readonly id: string,
    readonly passenger: boolean,
    private readonly host: RideHost,
    public door: DoorPlace,
  ) {}

  /** In the car (or stepping in or out): the car takes it along, it cannot simply walk off */
  get aboard(): boolean {
    return this.phase === 'in' || this.phase === 'seated' || this.phase === 'out';
  }

  get over(): boolean {
    return this.phase === 'over';
  }

  get label(): string {
    return this.passenger ? 'Idle · along for a ride' : 'Idle · out for a drive';
  }

  arrive(actor: HouseActor): Run | null {
    if (this.phase !== 'walk') return this.aboard ? this : null;
    if (!this.host.boards(this)) {
      this.phase = 'over';
      return null;
    }
    this.actor = actor;
    const { board } = ridePointsOf(this.host.frame.itemId);
    this.board = board && actor.armLength('left') < SHORT_ARMS ? board : null;
    this.phase = 'in';
    this.t = 0;
    return this;
  }

  callHome(): void {
    this.host.callHome();
  }

  giveUp(): void {
    if (this.phase === 'walk') this.phase = 'over';
  }

  alight(door: DoorPlace, outside: boolean): void {
    if (this.phase === 'walk' || this.phase === 'over') {
      this.phase = 'over';
      return;
    }
    if (this.phase === 'out') return;
    // (called back while it was getting in: out again from there)
    this.t = this.phase === 'in' ? Math.max(0, STEP_SECONDS - this.t) : 0;
    this.phase = 'out';
    this.door = door;
    this.outside = outside;
    this.actor?.releaseHands(0.3);
  }

  drop(door: DoorPlace, outside = false): void {
    const a = this.actor;
    const was = this.aboard;
    this.phase = 'over';
    this.outside = outside;
    if (!a || !was) return;
    a.place(door.x, door.y, door.z, a.yaw);
    this.leaveBody();
  }

  private leaveBody(): void {
    const a = this.actor;
    if (!a) return;
    a.group.rotation.x = 0;
    a.group.rotation.z = 0;
    a.body.visible = true;
    a.setFade(1);
    a.markFloor = -Infinity;
    a.setStance('stand');
    a.playRef('idle');
    this.actor = null;
  }

  stop(): void {
    if (this.aboard) this.phase = 'over';
    this.leaveBody();
  }

  private seat(out: Vector3): Vector3 {
    if (this.board) return out.set(0, 0, this.board.z + this.slide);
    const s = VEHICLE_POINTS[this.host.frame.itemId]?.seat ?? { x: -0.4, y: 0.5, z: 0 };
    return out.set(this.passenger ? -s.x : s.x, s.y, s.z + this.slide);
  }

  update(dt: number): void {
    const a = this.actor;
    const f = this.host.frame;
    if (!a || !this.aboard) return;
    this.t += dt;
    this.slide += (this.slideTo - this.slide) * Math.min(1, dt * 5);
    const seat = this.seat(_p);
    const surface = seat.y;
    // the ground under the seat: the body stands on it, lifted onto the seat
    seat.y = this.board?.y ?? 0;
    seat.applyMatrix4(f.matrix);
    a.level = 0;
    a.markFloor = f.roof;
    if (this.phase === 'seated') {
      this.sit(a, surface, 1);
      a.place(seat.x, seat.y, seat.z, f.yaw);
      a.group.rotation.set(-f.pitch, f.yaw, f.roll, 'YXZ');
      return;
    }
    const k = Math.min(1, this.t / STEP_SECONDS);
    // 0 beside the car, 1 in the seat
    const at = smooth(this.phase === 'in' ? k : 1 - k);
    const d = this.door;
    const toCar = Math.atan2(seat.x - d.x, seat.z - d.z);
    const turn = smooth(Math.min(1, at * 1.6));
    const yaw = toCar + Math.atan2(Math.sin(f.yaw - toCar), Math.cos(f.yaw - toCar)) * turn;
    const down = Math.max(0, (at - 0.45) / 0.55);
    if (down > 0) this.sit(a, surface, smooth(down));
    else if (a.stance !== 'stand' || (this.board && this.sat > 0)) {
      this.sat = 0;
      a.setStance('stand');
      a.playRef('idle', 0.3);
    }
    // up over the sill on the way
    const lift = Math.sin(Math.PI * Math.min(1, at * 1.15)) * 0.1;
    a.place(
      d.x + (seat.x - d.x) * at,
      d.y + (seat.y - d.y) * at + lift,
      d.z + (seat.z - d.z) * at,
      yaw,
    );
    this.fade(a, at);
    if (k < 1) return;
    if (this.phase === 'in') {
      this.phase = 'seated';
      this.fade(a, 1);
    } else {
      a.place(d.x, d.y, d.z, yaw);
      this.phase = 'over';
      this.leaveBody();
    }
  }

  private fade(a: HouseActor, at: number): void {
    const itemId = this.host.frame.itemId;
    if (VEHICLE_POINTS[itemId]?.open) return;
    const hidden = hidesRiders(itemId);
    a.setFade(at >= 1 ? 1 : at < 0.3 ? 1 : at < 0.5 ? 1 - (at - 0.3) / 0.2 : (at - 0.5) / 0.5);
    a.body.visible = !(hidden && at >= 0.5);
  }

  private sit(a: HouseActor, surface: number, k: number): void {
    if (this.board) {
      if (this.sat === 0) a.playCustom((pose, _t, p) => this.pose(pose, p), 0.3);
      this.sat = 1;
      return;
    }
    const stood = a.isAnimal ? 0 : a.metrics.seatY * HOUSE_SCALE;
    const y = stood + (surface - stood) * k;
    if (a.stance !== 'sit') {
      a.setStance('sit', y);
      if (!this.passenger) a.playCustom((pose, _t, p) => this.pose(pose, p), 0.3);
      else
        a.playRef(a.hasLibraryClip('Sitting_Idle_Loop') ? 'clip:Sitting_Idle_Loop' : 'idle', 0.3);
    } else if (k < 1 || Math.abs(this.sat - y) > 1e-4) a.setStance('sit', y);
    this.sat = y;
  }
  private sat = 0;

  /** At the wheel: a little forward (further over a bike's bars), the hands closed */
  private pose(pose: Pose, p: Parameters<Clip>[2]): void {
    base(pose, p);
    const bike = VEHICLE_POINTS[this.host.frame.itemId]?.fork !== undefined;
    const lean = bike && !this.board ? 0.2 : 0.05;
    pose.rot('spine', lean);
    pose.rot('chest', lean * 0.6);
    pose.rot('head', -lean * 1.2);
    pose.hand('left', 0.85, 0.8);
    pose.hand('right', 0.85, 0.8);
  }

  post(): void {
    const a = this.actor;
    const f = this.host.frame;
    if (!a || a.isAnimal || !a.body.visible || !this.aboard) return;
    const k = Math.min(1, this.t / STEP_SECONDS);
    const weight =
      this.phase === 'seated'
        ? Math.min(1, 0.4 + this.t - STEP_SECONDS)
        : this.phase === 'in'
          ? 0
          : 0;
    const legs =
      this.phase === 'seated'
        ? 1
        : smooth(Math.max(0, ((this.phase === 'in' ? k : 1 - k) - 0.6) / 0.4));
    const parent = a.group.parent;
    if (!parent) return;
    _m.multiplyMatrices(parent.matrixWorld, f.matrix);
    const pts = ridePointsOf(f.itemId);
    if (pts.feet && legs > 0 && !this.board) {
      const sx = this.seat(_q).x;
      for (const side of ['left', 'right'] as const) {
        const s = side === 'left' ? 1 : -1;
        const foot = _feet[side].set(sx + s * pts.feet.x, pts.feet.y, pts.feet.z);
        if (pts.crank) {
          // (about 4.2 m to a turn of the pedals)
          const turn = f.rolled * 1.5 + (s > 0 ? 0 : Math.PI);
          foot.y = pts.crank.y + 0.08 - Math.sin(turn) * pts.crank.r;
          foot.z = pts.crank.z + Math.cos(turn) * pts.crank.r;
        }
        foot.applyMatrix4(_m);
      }
      _pole.set(0, 0.75, 0.65).transformDirection(_m);
      a.plantFeet(_feet.left, _feet.right, _pole, legs);
    }
    if (this.passenger || weight <= 0) return;
    const t = this.targets;
    t.weight = weight;

    for (const side of ['left', 'right'] as const) {
      const s = side === 'left' ? 1 : -1;
      if (!this.grip(_p, s)) return;
      const hand = t[side] as Vector3;
      const frame = (side === 'left' ? t.leftFrame : t.rightFrame) as {
        finger: Vector3;
        back: Vector3;
      };
      _p.applyMatrix4(_m);
      if (!a.armJoint(side, 'upper', _s)) return;
      wristTarget(_p, _s, REACH_OVER, hand);
      if (pts.bars) {
        frame.finger.set(0, -0.35, 0.94);
        frame.back.set(0, 0.94, 0.35);
      } else {
        frame.finger.set(-s * 0.35, 0.35, 0.87);
        frame.back.set(s * 0.8, 0.3, -0.5);
      }
      frame.finger.normalize().transformDirection(_m);
      frame.back.normalize().transformDirection(_m);
      if (!this.measured) {
        // short arms: slide forward on the seat until the hands get there
        const missing = _s.distanceTo(hand) - a.armLength(side) * 0.96;
        if (missing > 0) {
          this.slideTo = Math.min(
            this.board ? 0.03 : pts.bars ? SLIDE.bike : SLIDE.car,
            Math.max(this.slideTo, missing * 1.15),
          );
        }
      }
    }
    this.measured = true;
    a.reach(t);
  }

  private grip(out: Vector3, s: number): boolean {
    const f = this.host.frame;
    if (this.board) {
      const { x, y, z } = this.board.hold;
      out.set(s * x, y, z);
      return true;
    }
    const { wheel, bars } = ridePointsOf(f.itemId);
    if (wheel) {
      // a little below ten to two, turned with the wheel
      const a = s * 1.25 + Math.max(-1.1, Math.min(1.1, f.steer * 2.4));
      const up = Math.cos(a) * wheel.r;
      out.set(
        wheel.x + Math.sin(a) * wheel.r,
        wheel.y + up * Math.cos(wheel.tilt),
        wheel.z + up * Math.sin(wheel.tilt),
      );
      return true;
    }
    const fork = VEHICLE_POINTS[f.itemId]?.fork;
    if (!bars || !fork) return false;
    _axis
      .set(...fork.head)
      .sub(_q.set(...fork.hub))
      .normalize();
    out
      .set(s * bars.x, bars.y, bars.z)
      .sub(_q)
      .applyAxisAngle(_axis, f.steer)
      .add(_q);
    return true;
  }
}
