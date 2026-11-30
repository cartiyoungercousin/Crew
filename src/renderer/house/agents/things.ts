// the user's other things an idle agent likes (Crew House)

import { Matrix4, Vector3 } from 'three';
import { rotateY } from '@shared/home/geometry';
import { wristTarget } from '../../shared/anim/grip';
import { base, type Clip } from '../../office/character/clips';
import type { Pose } from '../../office/character/pose';
import { TERRAIN_Y } from '../world/moduleIndex';
import { USEFUL_POINTS } from '../world/catalog/models/useful';
import type { GardenKit } from '../world/GardenKit';
import type { PlanItem } from '../world/plan';
import { HOUSE_SCALE, type HandTargets, type HouseActor } from './HouseActor';
import type { Run } from './runBase';

export type ThingKind = 'swing' | 'telescope' | 'jukebox';

export interface Thing {
  kind: ThingKind;
  key: string;
  level: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  label: string;
  busy(): boolean;
  start(actor: HouseActor): Run;
}

export interface ThingSource {
  items: readonly PlanItem[];
  garden: GardenKit | null;
  toLot(x: number, z: number): { x: number; z: number };
  lotYaw: number;
  night: number;
  // Is the user at this gadget?
  occupied(uid: string): boolean;
  playing(uid: string): boolean;
}

const smooth = (k: number): number => k * k * (3 - 2 * k);
const _m = new Matrix4();
const _a = new Vector3();
const _s = new Vector3();
const _pole = new Vector3();

/** What there is to use now */
export function freeThings(src: ThingSource): Thing[] {
  const out: Thing[] = [];
  for (const p of src.items) {
    if (p.cat.id === 'telescope') {
      const e = USEFUL_POINTS.eyepiece;
      const o = rotateY(e.x, e.z + 0.4, p.yaw);
      out.push({
        kind: 'telescope',
        key: `telescope:${p.item.uid}`,
        level: p.level,
        x: p.x + o.x,
        y: p.y,
        z: p.z + o.z,
        yaw: p.yaw + Math.PI,
        label: 'Idle · looking through the telescope',
        busy: () => src.occupied(p.item.uid),
        start: (actor) => new TelescopeRun(actor, p),
      });
    } else if (p.cat.id === 'jukebox') {
      const o = rotateY(0.35, 1.25, p.yaw);
      out.push({
        kind: 'jukebox',
        key: `jukebox:${p.item.uid}`,
        level: p.level,
        x: p.x + o.x,
        y: p.y,
        z: p.z + o.z,
        yaw: p.yaw + Math.PI,
        label: 'Idle · dancing',
        busy: () => !src.playing(p.item.uid),
        start: (actor) => new DanceRun(actor),
      });
    }
  }
  const garden = src.garden;
  if (garden && src.night < 0.3)
    for (let i = 0; i < garden.swingCount; i++) {
      const s = garden.guestSeat(i);
      if (!s) continue;
      const at = src.toLot(s.x, s.z);
      const yaw = s.yaw - src.lotYaw;
      out.push({
        kind: 'swing',
        key: `swing:${i}`,
        level: 0,
        x: at.x + Math.sin(yaw) * 0.55,
        y: TERRAIN_Y,
        z: at.z + Math.cos(yaw) * 0.55,
        yaw,
        label: 'Idle · on the swing',
        busy: () => garden.ownerOn(i),
        start: (actor) => new SwingRun(actor, garden, i, { ...at, yaw, seat: s.seat }),
      });
    }
  return out.filter((t) => !t.busy());
}

const BAR = 2.22;
const SEAT = 0.55;
const SIT_SECONDS = 0.8;

class SwingRun implements Run {
  readonly kind = 'work' as const;
  private t = 0;
  private last = 0;
  private legs = 0;
  private readonly targets: HandTargets = { left: new Vector3(), right: new Vector3(), weight: 0 };
  private readonly feet = { left: new Vector3(), right: new Vector3() };

  constructor(
    private readonly actor: HouseActor,
    private readonly garden: GardenKit,
    private readonly i: number,
    private readonly at: { x: number; z: number; yaw: number; seat: number },
  ) {
    garden.setGuest(i, at.seat);
    actor.group.rotation.order = 'YXZ';
    actor.playCustom((pose, t, p) => this.pose(pose, t, p), 0.35);
  }

  private pose(pose: Pose, _t: number, p: Parameters<Clip>[2]): void {
    base(pose, p);
    pose.rot('spine', -0.05 - this.legs * 0.12);
    pose.rot('head', 0.05 + this.legs * 0.1);
    pose.hand('left', 0.85, 0.8);
    pose.hand('right', 0.85, 0.8);
  }

  update(dt: number): void {
    const a = this.actor;
    this.t += dt;
    const k = smooth(Math.min(1, this.t / SIT_SECONDS));
    const angle = this.garden.seatAngle(this.i, this.at.seat) * k;
    // (rotated about x by `angle`, the seat hangs at -sin: going forward is a falling angle)
    const forward = dt > 0 ? (this.last - angle) / dt : 0;
    this.last = angle;
    this.legs += (Math.max(-1, Math.min(1, forward * 1.6)) - this.legs) * Math.min(1, dt * 4);
    const stood = a.metrics.seatY * HOUSE_SCALE;
    a.setStance('sit', stood + (SEAT - stood) * k);
    // the ground point under the seat goes round the bar with it
    const back = -BAR * Math.sin(angle) + 0.55 * (1 - k) + 0.07 * k;
    const y = TERRAIN_Y + BAR - BAR * Math.cos(angle);
    a.place(
      this.at.x + Math.sin(this.at.yaw) * back,
      y,
      this.at.z + Math.cos(this.at.yaw) * back,
      this.at.yaw,
    );
    a.group.rotation.x = angle;
  }

  post(): void {
    const a = this.actor;
    const parent = a.group.parent;
    if (!parent) return;
    const weight = Math.min(1, this.t / SIT_SECONDS);
    // the seat's frame: metres, the seat's middle at x 0, z 0, upright along the ropes
    a.group.updateMatrixWorld(true);
    _m.copy(a.group.matrixWorld).scale(_a.setScalar(1 / HOUSE_SCALE));
    const out = this.legs;
    for (const side of ['left', 'right'] as const) {
      const s = side === 'left' ? 1 : -1;
      this.feet[side]
        .set(s * 0.1, 0.2 + Math.max(0, out) * 0.2, 0.36 + out * 0.26)
        .applyMatrix4(_m);
      const hand = this.targets[side] as Vector3;
      _a.set(s * 0.22, 1.02, 0.03).applyMatrix4(_m);
      if (a.armJoint(side, 'upper', _s)) wristTarget(_a, _s, 0.05, hand);
    }
    _pole.set(0, 0.6, 0.8).transformDirection(_m);
    a.plantFeet(this.feet.left, this.feet.right, _pole, weight);
    this.targets.weight = weight;
    a.reach(this.targets);
  }

  stop(): void {
    this.garden.setGuest(this.i, -1);
    const a = this.actor;
    a.releaseHands(0.3);
    a.group.rotation.x = 0;
    // (off in front of the seat, not through it)
    const f = 0.55;
    a.place(
      this.at.x + Math.sin(this.at.yaw) * f,
      TERRAIN_Y,
      this.at.z + Math.cos(this.at.yaw) * f,
      this.at.yaw,
    );
    a.setStance('stand');
  }
}

// Bent down to the eyepiece, as far as the character is tall, a hand on the tube
class TelescopeRun implements Run {
  readonly kind = 'work' as const;
  private t = 0;
  private down = 0;
  private bend = 0;
  private readonly eye = new Vector3();
  private readonly tube = new Vector3();
  private readonly head = new Vector3();
  private readonly targets: HandTargets = { right: new Vector3(), weight: 0 };

  constructor(
    private readonly actor: HouseActor,
    p: PlanItem,
  ) {
    const e = USEFUL_POINTS.eyepiece;
    const at = (x: number, y: number, z: number, out: Vector3): void => {
      const o = rotateY(x, z, p.yaw);
      out.set(p.x + o.x, p.y + y, p.z + o.z);
    };
    at(e.x, e.y, e.z, this.eye);
    at(0.05, 0.98, 0.09, this.tube);
    const to = Math.atan2(this.eye.x - actor.pos.x, this.eye.z - actor.pos.z);
    actor.place(actor.pos.x, p.y, actor.pos.z, to);
    actor.setStance('stand');
    actor.playCustom((pose, t, q) => this.pose(pose, t, q), 0.35);
  }

  private pose(pose: Pose, _t: number, p: Parameters<Clip>[2]): void {
    base(pose, p);
    const b = this.down * this.bend;
    // knees and hips fold together, the feet stay flat where they are
    const knee = 2.15 * b;
    for (const side of ['left', 'right'] as const)
      pose.leg(side, { flex: knee * 0.62, knee, out: 0.1, foot: -knee * 0.38 });
    pose.hips.y = -(p.hipsY ?? 0.5) * 0.66 * b * b - 0.03 * b;
    pose.hips.z = -0.08 * b;
    pose.rot('spine', 0.6 * b);
    pose.rot('chest', 0.4 * b);
    pose.rot('head', -0.55 * b - 0.3 * (1 - this.down));
    pose.arm('left', { down: 1.25, fwd: 0.9 * b, elbow: 0.5 + 0.7 * b });
    pose.arm('right', { down: 1.2, fwd: 0.7, elbow: 1 });
    pose.hand('right', 0.45, 0.4);
  }

  update(dt: number): void {
    this.t += dt;
    // fourteen seconds at the eyepiece, four looking up at the sky
    const want = this.t % 18 < 14 ? 1 : 0;
    this.down += (want - this.down) * Math.min(1, dt * 2.6);
  }

  post(dt = 0): void {
    const a = this.actor;
    const parent = a.group.parent;
    const head = a.bonePosition('head', this.head);
    if (!parent || !head) return;
    parent.worldToLocal(head);
    // the eyes are a little over the head joint
    if (this.down > 0.7) {
      const over = head.y + 0.07 - (this.eye.y + 0.02);
      this.bend = Math.max(0, Math.min(1, this.bend + over * Math.min(1, dt * 3)));
    }
    const hand = this.targets.right as Vector3;
    parent.localToWorld(_a.copy(this.tube));
    if (!a.armJoint('right', 'upper', _s)) return;
    wristTarget(_a, _s, 0.06, hand);
    this.targets.weight = this.down * Math.min(1, this.t * 2);
    a.reach(this.targets);
  }

  stop(): void {
    this.actor.releaseHands(0.3);
  }
}

class DanceRun implements Run {
  readonly kind = 'work' as const;
  constructor(private readonly actor: HouseActor) {
    actor.setStance('stand');
    actor.playRef(actor.hasLibraryClip('Dance_Loop') ? 'clip:Dance_Loop' : 'proc:wave', 0.35);
  }
  update(): void {
    // (the clip does it all)
  }
  stop(): void {
    this.actor.playRef('idle', 0.3);
  }
}
