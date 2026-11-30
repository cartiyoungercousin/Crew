import {
  Group,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
  type Object3D,
} from 'three';
import { base, lerp, smooth, type Clip } from '../../office/character/clips';
import type { Pose } from '../../office/character/pose';
import {
  blendWeight,
  heldOrientation,
  placeFromOneGrip,
  placement,
  wristTarget,
} from '../../shared/anim/grip';
import { ACTIVITY_GRIPS, DRIBBLE_GRIP, PROP_GRIPS } from './grips';
import { HeldProp, LocalSpace } from './handwork';
import { fwd, PI, ScreenGlow, setPos, type Run, type RunEnv } from './runBase';
import type { Prop } from './props';

const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();
const _d = new Vector3();
const _q1 = new Quaternion();
const _q2 = new Quaternion();

export class ArcadeRun implements Run {
  readonly kind = 'arcade';
  private readonly screen: ScreenGlow;
  private readonly screenPoint = new Vector3();
  private readonly space: LocalSpace;
  private age = 0;

  constructor(private readonly env: RunEnv) {
    // Close to the panel, so the arms are bent, not stretched.
    const f = fwd(env.slot.yaw);
    setPos(env, env.slot.x + f.x * 0.14, env.slot.z + f.z * 0.14, env.slot.yaw);
    env.actor.setStance('stand');
    this.space = new LocalSpace(env.root, env.actor);
    const s = { x: 0, y: 1.2422, z: 0.1717, w: 0.56, h: 0.44, tilt: 0.26 };
    this.screen = new ScreenGlow(env.root, env.frame, s, 'arcade');
    env.frame.to(s.x, s.y, s.z, this.screenPoint);
    env.actor.playCustom((pose, t, p) => this.pose(pose, t, p), 0.3, 'proc:animal.approvalBounce');
  }

  private pose(pose: Pose, _t: number, p: Parameters<Clip>[2]): void {
    base(pose, p);
    const t = this.age;
    // Feet apart, knees soft, leaning toward the screen, the body bobbing with the game.
    const bob = Math.sin(t * 4.2);
    pose.leg('left', { flex: 0.1, knee: 0.18, out: 0.06 });
    pose.leg('right', { flex: 0.1, knee: 0.18, out: 0.06 });
    pose.hips.y = -0.03 + bob * 0.006;
    pose.rot('spine', 0.12 + Math.sin(t * 2) * 0.02);
    pose.rot('chest', 0.06 + bob * 0.015);
    pose.rot('head', -0.12 + Math.sin(t * 1.3) * 0.03, Math.sin(t * 0.7) * 0.05);
    const mashR = Math.max(0, Math.sin(t * 15));
    pose.arm('left', { down: 1.15, fwd: 0.9, yaw: -0.2, elbow: 1.0, pronate: 0.8 });
    pose.arm('right', { down: 1.15, fwd: 0.95, yaw: 0.2, elbow: 1.0, pronate: 0.8 });
    const g = ACTIVITY_GRIPS.arcade.targets;
    pose.hand('left', g.stick?.curl ?? 0.8, g.stick?.thumb ?? 0.5);
    pose.hand('right', (g.buttons?.curl ?? 0.35) + mashR * 0.25, g.buttons?.thumb ?? 0.4);
  }

  update(dt: number): void {
    this.age += dt;
    this.screen.update(dt, 6);
  }

  post(): void {
    const env = this.env;
    const actor = env.actor;
    const { stick, buttons } = ACTIVITY_GRIPS.arcade.targets;
    if (!stick || !buttons) return;
    const space = this.space;
    space.sync();
    actor.setFocus(space.toWorld(_a.copy(this.screenPoint)), 0.9);
    const t = this.age;
    // The stick: a small circle; the buttons: one finger after another, so the wrist dips and rises
    const sx = Math.sin(t * 3.1) * 0.012;
    const sz = Math.cos(t * 2.3) * 0.01;
    const press = Math.max(0, Math.sin(t * 15)) * 0.012;
    const l = env.frame.to(stick.at[0] + sx, stick.at[1], stick.at[2] + sz, _a);
    const r = env.frame.to(buttons.at[0], buttons.at[1] - press, buttons.at[2], _b);
    // The targets are local; the arms are solved in the world
    space.toWorld(l);
    space.toWorld(r);
    const shoulderL = actor.armJoint('left', 'upper', _c);
    const shoulderR = actor.armJoint('right', 'upper', _d);
    if (!shoulderL || !shoulderR) return;
    const frameOf = (g: typeof stick) => ({
      finger: space.dirToWorld(env.frame.dir(g.finger[0], g.finger[1], g.finger[2], new Vector3())),
      back: space.dirToWorld(env.frame.dir(g.back[0], g.back[1], g.back[2], new Vector3())),
    });
    actor.reach({
      left: wristTarget(l, shoulderL, undefined, new Vector3()),
      right: wristTarget(r, shoulderR, undefined, new Vector3()),
      leftFrame: frameOf(stick),
      rightFrame: frameOf(buttons),
      weight: blendWeight(this.age, 0.3),
    });
  }

  stop(): void {
    this.env.actor.releaseHands(0.3);
    this.env.actor.setFocus(null);
    this.screen.dispose();
  }
}

interface Drop {
  mesh: Mesh;
  age: number;
  v: Vector3;
}

export class GardenRun implements Run {
  readonly kind = 'garden';
  private readonly held: HeldProp;
  private readonly rest = placement();
  private readonly want = placement();
  private readonly drops: Drop[] = [];
  private readonly dropGeometry = new SphereGeometry(0.012, 6, 5);
  private readonly dropMaterial = new MeshBasicMaterial({ color: '#9ED9F0' });
  private readonly group = new Group();
  private readonly space: LocalSpace;
  private age = 0;
  private spawn = 0;
  private tilt = 0;

  constructor(private readonly env: RunEnv) {
    setPos(env, env.slot.x, env.slot.z, env.slot.yaw);
    env.actor.setStance('stand');
    // The can stands on the ground by the bed (the def's `can` point) and is picked up from there.
    const can = env.station.points.can;
    if (can) this.rest.position.set(can.x, env.frame.plan.y + 0.0, can.z);
    else this.rest.position.set(env.slot.x - 0.6, env.frame.plan.y, env.slot.z - 0.3);
    this.rest.quaternion.setFromAxisAngle(_a.set(0, 1, 0), env.slot.yaw);
    this.space = new LocalSpace(env.root, env.actor);
    this.held = new HeldProp(env.actor, 'wateringCan', this.space);
    this.held.setAt(this.rest);
    env.root.add(this.group);
    env.actor.playCustom((pose, t, p) => this.pose(pose, t, p), 0.3, 'proc:animal.thinkSniff');
  }

  private get lifted(): number {
    return smooth((this.age - 0.5) / 0.7);
  }

  private pose(pose: Pose, _t: number, p: Parameters<Clip>[2]): void {
    base(pose, p);
    const t = this.age;
    const out = 1 - this.lifted;
    // Bent at the hips and knees, looking down at the bed over the can.
    pose.leg('left', { flex: 0.45 + out * 0.15, knee: 0.8, foot: 0.2 });
    pose.leg('right', { flex: 0.3 + out * 0.15, knee: 0.65, foot: 0.2 });
    pose.hips.y = -0.12;
    pose.hips.z = -0.06;
    pose.rot('spine', 0.34 + out * 0.2);
    pose.rot('chest', 0.2 + out * 0.1);
    pose.rot('head', -0.12, Math.sin(t * 0.5) * 0.1);
    pose.arm('right', { down: 0.9, fwd: 1.0, yaw: 0.15, elbow: 0.8, pronate: 0.2 });
    // The free hand rests on the knee.
    pose.arm('left', { down: 1.15, fwd: 0.55, yaw: -0.1, elbow: 0.7 });
    pose.hand('right', PROP_GRIPS.wateringCan.right?.curl ?? 0.85, 0.3);
    pose.hand('left', 0.3, 0.3);
  }

  update(dt: number): void {
    this.age += dt;
    const t = this.lifted;
    // The pour tips the can forward and back, the stream running while it is tipped.
    const pour = t * (0.5 + 0.5 * Math.sin(this.age * 0.8 - 0.5));
    this.tilt += (pour - this.tilt) * Math.min(1, dt * 4);
    this.spawn -= dt;
    const group = this.held.prop.group;
    if (this.tilt > 0.45 && this.spawn <= 0 && group.parent) {
      this.spawn = 0.05;
      // The rose is at the end of the spout.
      group.updateWorldMatrix(true, false);
      _a.set(0, 0.19, 0.27);
      group.localToWorld(_a);
      this.env.root.worldToLocal(_a);
      _b.set(0, 0, 1).transformDirection(group.matrixWorld);
      _b.multiplyScalar(0.7).y -= 0.25;
      const mesh = new Mesh(this.dropGeometry, this.dropMaterial);
      mesh.position.copy(_a);
      this.group.add(mesh);
      this.drops.push({ mesh, age: 0, v: _b.clone() });
    }
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i] as Drop;
      d.age += dt;
      d.v.y -= 9 * dt;
      d.mesh.position.addScaledVector(d.v, dt);
      if (d.age > 0.7 || d.mesh.position.y < this.env.frame.plan.y + 0.28) {
        d.mesh.removeFromParent();
        this.drops.splice(i, 1);
      }
    }
  }

  post(): void {
    const actor = this.env.actor;
    const space = this.space;
    space.sync();
    const frame = space.frame();
    const shoulderR = space.joint('right', 'upper', _c);
    const carried = placement();
    if (shoulderR) {
      // The hand is out in front of the right shoulder, over the bed; the handle is in it.
      _d.copy(shoulderR)
        .addScaledVector(frame.forward, 0.36)
        .addScaledVector(frame.up, -0.28)
        .addScaledVector(frame.left, -0.04);
    } else if (actor.isAnimal) {
      // The cat and the pug nose the can over: it lies tipped on the ground in front of them,
      // spilling onto the bed
      const hips = space.bone('hips', _d);
      if (hips) _d.addScaledVector(frame.forward, 0.42);
      _d.y = this.env.frame.plan.y + 0.17;
    } else {
      _d.copy(this.rest.position);
    }
    // tipped forward by the pour (the spout points down toward the bed).
    const q = heldOrientation(frame, -(0.2 + this.tilt * 0.7));
    const grip = PROP_GRIPS.wateringCan.right!;
    placeFromOneGrip(_d, grip.at, q, carried);
    const t = this.lifted;
    this.want.position.lerpVectors(this.rest.position, carried.position, t);
    this.want.quaternion.slerpQuaternions(this.rest.quaternion, carried.quaternion, t);
    this.held.hold(this.want, blendWeight(this.age, 0.3), { left: false, right: true });
    // Eyes on the stream: a point ahead of the rose and down at the bed
    actor.setFocus(
      space.toWorld(
        _b
          .copy(this.held.local.position)
          .addScaledVector(frame.forward, 0.45)
          .addScaledVector(frame.up, -0.4),
      ),
      0.8,
    );
  }

  stop(): void {
    const env = this.env;
    env.actor.releaseHands(0.3);
    env.actor.setFocus(null);
    env.actor.putDown('wateringCan', this.rest, 0.35);
    this.group.removeFromParent();
    this.dropGeometry.dispose();
    this.dropMaterial.dispose();
    this.drops.length = 0;
  }
}

type BallPhase = 'pickup' | 'dribble' | 'wind' | 'flight' | 'fetch';

// The ball's centre when it rests on the floor, above the floor.
const BALL_R = 0.12;
const BOUNCE = 0.52;
const HAND_FLOOR = 0.66;

export class BasketballRun implements Run {
  readonly kind = 'basketball';
  private age = 0;
  private phase: BallPhase = 'pickup';
  private phaseT = 0;
  private readonly held: HeldProp;
  private made = false;
  private readonly from = new Vector3();
  private readonly to = new Vector3();
  private readonly rim = new Vector3();
  private readonly home = new Vector3();
  // The ball's centre, whoever has it.
  private readonly ball = placement();
  private readonly want = placement();
  private readonly start = new Vector3();
  private dribbles = 0;
  private flightTime = 1.0;
  private bounceT = 0;
  private lastLow = false;
  private jump = 0;
  private readonly ownBall: Object3D | null;
  private readonly space: LocalSpace;
  private released = false;

  constructor(private readonly env: RunEnv) {
    setPos(env, env.slot.x, env.slot.z, env.slot.yaw);
    env.actor.setStance('stand');
    this.space = new LocalSpace(env.root, env.actor);
    this.held = new HeldProp(env.actor, 'basketball', this.space, DRIBBLE_GRIP);
    this.ownBall = env.model?.root.getObjectByName('ball') ?? null;
    if (this.ownBall) this.ownBall.visible = false;
    const reb = env.station.points.rebound;
    this.rim.set(reb?.x ?? env.slot.x, env.frame.plan.y + 2.3, reb?.z ?? env.slot.z - 1.5);
    this.home.set(env.slot.x, env.frame.plan.y, env.slot.z);
    // the ball starts where the hoop's own ball lay, and is picked up from the floor.
    if (this.ownBall) {
      this.ownBall.updateWorldMatrix(true, false);
      this.start.setFromMatrixPosition(this.ownBall.matrixWorld);
    } else this.start.set(this.home.x + 0.3, this.home.y + BALL_R, this.home.z - 0.6);
    this.ball.position.copy(this.start);
    this.held.setAt(this.ball);
    env.actor.playCustom((pose, t, p) => this.pose(pose, t, p), 0.3, 'clip:Idle');
  }

  private get shotK(): number {
    return this.phase === 'wind'
      ? smooth(this.phaseT / 0.7)
      : this.phase === 'flight'
        ? 1 - smooth(this.phaseT / 0.35)
        : 0;
  }

  private pose(pose: Pose, _t: number, p: Parameters<Clip>[2]): void {
    base(pose, p);
    const k = this.shotK;
    const bounce = Math.abs(Math.sin(this.bounceT * 5.2));
    const crouch = this.phase === 'wind' ? Math.sin(Math.min(1, this.phaseT / 0.7) * PI * 0.55) : 0;
    const pick = this.phase === 'pickup' ? Math.sin(Math.min(1, this.phaseT / 0.7) * PI) : 0;
    pose.leg('left', {
      flex: 0.18 + crouch * 0.35 + pick * 0.4 - k * 0.2,
      knee: 0.3 + crouch * 0.55 + pick * 0.7 - k * 0.4,
      out: 0.05,
    });
    pose.leg('right', {
      flex: 0.12 + crouch * 0.3 + pick * 0.35 - k * 0.15,
      knee: 0.25 + crouch * 0.5 + pick * 0.6 - k * 0.35,
      out: 0.05,
    });
    pose.hips.y = -0.04 - crouch * 0.05 - pick * 0.1;
    pose.rot('spine', 0.1 + pick * 0.3 - k * 0.14);
    pose.rot('chest', 0.05 + pick * 0.15 - k * 0.1);
    pose.rot('head', -0.04 - k * 0.3);
    if (this.phase === 'wind' || this.phase === 'flight') {
      pose.arm('right', {
        down: lerp(0.4, -1.1, k),
        fwd: lerp(1.1, 1.5, k),
        yaw: -0.1,
        elbow: lerp(1.3, 0.35, k),
        pronate: 0.3,
      });
      pose.arm('left', {
        down: lerp(0.5, -0.9, k),
        fwd: lerp(1.0, 1.4, k),
        yaw: 0.1,
        elbow: lerp(1.3, 0.5, k),
        pronate: -0.2,
      });
      const flick = this.phase === 'flight' ? 1 - k : 0;
      pose.hand('right', lerp(PROP_GRIPS.basketball.right?.curl ?? 0.45, 0.1, flick), 0.1);
      pose.hand('left', lerp(PROP_GRIPS.basketball.left?.curl ?? 0.45, 0.1, flick), 0.1);
    } else {
      // Right hand pumping the ball up and down at hip height.
      pose.arm('right', {
        down: 1.1 - bounce * 0.15,
        fwd: 0.6 + bounce * 0.2,
        yaw: 0.1,
        elbow: 0.7 - bounce * 0.3,
        pronate: 0.9,
      });
      pose.arm('left', { down: 1.2, fwd: 0.3, yaw: -0.25, elbow: 0.5 });
      pose.hand('right', DRIBBLE_GRIP.right?.curl ?? 0.35, 0.2);
    }
  }

  private dribbleSpot(out: Vector3): Vector3 {
    const space = this.space;
    space.sync();
    const frame = space.frame();
    const sh = space.joint('right', 'upper', out);
    if (!sh) return out.copy(this.home).addScaledVector(frame.forward, 0.3);
    return out.addScaledVector(frame.forward, 0.3).addScaledVector(frame.left, -0.05);
  }

  update(dt: number): void {
    this.age += dt;
    this.phaseT += dt;
    const env = this.env;
    const floorY = env.frame.plan.y + BALL_R;
    const g = this.ball.position;
    if (this.phase === 'pickup') {
      // Walk up, bend, take the ball off the floor and bring it to the dribbling spot.
      const k = smooth((this.phaseT - 0.3) / 0.4);
      this.dribbleSpot(_c);
      g.set(lerp(this.start.x, _c.x, k), floorY + 0.0 + k * 0.0, lerp(this.start.z, _c.z, k));
      if (this.phaseT > 0.8) {
        this.phase = 'dribble';
        this.phaseT = 0;
        this.bounceT = 0;
      }
    } else if (this.phase === 'dribble') {
      this.bounceT += dt;
      const b = Math.abs(Math.sin(this.bounceT * 5.2));
      this.dribbleSpot(_c);
      g.set(_c.x, floorY + BOUNCE * b, _c.z);
      const low = b < 0.15;
      if (low && !this.lastLow) this.dribbles++;
      this.lastLow = low;
      if (this.dribbles >= 4 + Math.floor(env.rand() * 3) && b > 0.95) {
        this.phase = 'wind';
        this.phaseT = 0;
        this.dribbles = 0;
        this.released = false;
      }
    } else if (this.phase === 'wind') {
      this.jump = Math.sin(Math.max(0, this.phaseT / 0.7 - 0.5) * PI) * 0.16;
      if (this.phaseT >= 0.7) {
        this.phase = 'flight';
        this.phaseT = 0;
        this.made = env.rand() < 0.6;
        this.from.copy(g);
        this.to.copy(this.rim);
        if (!this.made) this.to.x += (env.rand() < 0.5 ? -1 : 1) * 0.22;
        this.flightTime = 0.95 + env.rand() * 0.2;
      }
    } else if (this.phase === 'flight') {
      this.jump = Math.max(0, this.jump - dt * 0.6);
      const k = Math.min(1, this.phaseT / this.flightTime);
      g.lerpVectors(this.from, this.to, k);
      g.y += Math.sin(k * PI) * 1.1;
      if (k >= 1) {
        this.phase = 'fetch';
        this.phaseT = 0;
        this.from.copy(this.to);
        this.dribbleSpot(_c);
        this.to.set(
          this.made ? this.rim.x : this.rim.x + (env.rand() - 0.5) * 0.8,
          floorY,
          this.made ? this.rim.z + 0.1 : this.rim.z + 0.5,
        );
      }
    } else {
      this.jump = Math.max(0, this.jump - dt * 0.6);
      // The ball drops and bounces back toward the shooter's dribbling spot
      const k = Math.min(1, this.phaseT / 1.6);
      this.dribbleSpot(_c);
      const drop = Math.max(0, 1 - this.phaseT * 1.4);
      g.set(
        lerp(this.from.x, _c.x, smooth(k)),
        floorY +
          Math.abs(Math.sin(this.phaseT * 7)) * 0.3 * (1 - k) +
          drop * (this.rim.y - env.frame.plan.y) * 0.4,
        lerp(this.from.z, _c.z, smooth(k)),
      );
      if (k >= 1) {
        this.phase = 'dribble';
        this.phaseT = 0;
        this.bounceT = 0;
      }
    }
    env.actor.setBodyOffset(this.jump, 0);
  }

  post(): void {
    const env = this.env;
    const actor = env.actor;
    const space = this.space;
    space.sync();
    const frame = space.frame();
    const weight = blendWeight(this.age, 0.3);
    this.want.position.copy(this.ball.position);
    this.want.quaternion.identity();
    if (this.phase === 'pickup') {
      this.held.useGrips(DRIBBLE_GRIP);
      const k = smooth((this.phaseT - 0.3) / 0.4);
      // The hand goes down to the ball on the floor, takes it, and comes up with it
      this.held.hold(this.want, weight, { left: false, right: true }, { snap: k > 0.05 });
    } else if (this.phase === 'dribble') {
      this.held.useGrips(DRIBBLE_GRIP);
      // The palm rides on the ball while it is high; low down the ball is free and the hand waits
      // above it
      const top = this.ball.position.y + BALL_R;
      const inHand = top >= env.frame.plan.y + HAND_FLOOR - 0.005;
      this.held.hold(
        this.want,
        weight,
        { left: false, right: true },
        {
          snap: inHand,
          minY: env.frame.plan.y + HAND_FLOOR,
        },
      );
    } else if (this.phase === 'wind') {
      this.held.useGrips(PROP_GRIPS.basketball);
      // Chest height first, then over the head: the shot rises with the jump
      const k = smooth(this.phaseT / 0.7);
      const head = space.bone('head', _a);
      const sh = space.shoulders(_b);
      if (head && (sh || actor.isAnimal)) {
        _c.copy(sh ?? head)
          .addScaledVector(frame.forward, 0.3)
          .addScaledVector(frame.up, -0.15);
        _d.copy(head)
          .addScaledVector(frame.up, actor.isAnimal ? 0.18 : 0.24)
          .addScaledVector(frame.forward, 0.12);
        // from where the ball is now (the dribble's hip height) to the chest, then up
        const rise = smooth(this.phaseT / 0.3);
        const chest = _a.copy(this.ball.position).lerp(_c, rise);
        this.want.position.copy(chest).lerp(_d, k * k);
      }
      heldOrientation(frame, 0, 0, 0, this.want.quaternion);
      this.held.hold(this.want, weight);
      this.ball.position.copy(this.held.local.position);
    } else {
      if (!this.released) {
        // Let go: the arms ease out of the shot while the ball flies on its own.
        this.released = true;
        actor.releaseHands(0.3);
      }
      this.held.setAt(this.ball);
    }
  }

  stop(): void {
    const env = this.env;
    env.actor.releaseHands(0.3);
    env.actor.setBodyOffset(0, 0);
    const own = this.ownBall;
    const inHand = this.phase === 'dribble' || this.phase === 'wind' || this.phase === 'pickup';
    const rest = placement();
    rest.position.copy(this.start);
    const restore = (): void => {
      if (own) own.visible = true;
    };
    if (inHand) env.actor.putDown('basketball', rest, 0.4, restore);
    else {
      env.actor.dropProps();
      restore();
    }
  }
}

export interface Rally {
  // 0 or 1: who hits next.
  hitter: number;
  t: number;
  duration: number;
  swing: number[];
  frame: number;
  players: number;
  /** The ball, in the level's frame (every player's eyes follow it) */
  ball: Vector3;
}

function contactPoint(
  env: RunEnv,
  slot: { x: number; z: number; yaw: number },
  out: Vector3,
): Vector3 {
  const f = fwd(slot.yaw);
  return out.set(slot.x + f.x * 0.52, env.frame.plan.y + 0.96, slot.z + f.z * 0.52);
}

const PADDLE_BLADE = 0.12;

export class PingPongRun implements Run {
  readonly kind = 'pingpong';
  private readonly rally: Rally;
  private readonly mine: number;
  private readonly held: HeldProp;
  private readonly ballProp;
  private stool: Prop | null = null;
  private readonly space: LocalSpace;
  private readonly ballNode: Object3D | null;
  private readonly rest = placement();
  private readonly want = placement();
  private readonly paddleNode: Object3D | null;
  private age = 0;
  private sinceHit = 9;
  private wasHit = false;

  constructor(private readonly env: RunEnv) {
    setPos(env, env.slot.x, env.slot.z, env.slot.yaw);
    env.actor.setStance('stand');
    const key = `rally:${env.station.uid}`;
    let rally = env.shared.get(key) as Rally | undefined;
    if (!rally) {
      rally = {
        hitter: 0,
        t: 0,
        duration: 0.8,
        swing: [0, 0],
        frame: -1,
        players: 0,
        ball: new Vector3(),
      };
      env.shared.set(key, rally);
    }
    this.rally = rally;
    this.mine = rally.players++;
    this.space = new LocalSpace(env.root, env.actor);
    this.held = new HeldProp(env.actor, 'paddle', this.space);
    // Our paddle lies on the table (the model's `paddle_<n>`); it is picked up from there
    this.paddleNode = env.model?.root.getObjectByName(`paddle_${this.mine}`) ?? null;
    if (this.paddleNode) {
      this.paddleNode.updateWorldMatrix(true, false);
      this.rest.position.setFromMatrixPosition(this.paddleNode.matrixWorld);
      this.paddleNode.visible = false;
    } else {
      this.rest.position.copy(contactPoint(env, env.slot, _a)).setY(env.frame.plan.y + 0.78);
    }
    this.rest.position.y += 0.01;
    // Flat on the table: the blade away from the player, the face up.
    this.rest.quaternion
      .setFromAxisAngle(_a.set(0, 1, 0), env.slot.yaw)
      .multiply(_q1.setFromAxisAngle(_b.set(1, 0, 0), PI / 2))
      .multiply(_q2.setFromAxisAngle(_b.set(0, 1, 0), PI));
    this.held.setAt(this.rest);
    this.ballNode = env.model?.root.getObjectByName('ball') ?? null;
    this.ballProp = env.actor.prop('pingpongBall');
    if (!this.ballNode && this.mine === 0) env.root.add(this.ballProp.group);
    env.actor.playCustom((pose, t, p) => this.pose(pose, t, p), 0.3, 'proc:animal.typeSlow');
    if (env.actor.isAnimal) {
      // The cat and the pug sit on a little stool at the end of the table, paws on its edge
      env.actor.setStance('sit', 0.5);
      this.stool = env.actor.prop('stool');
      env.root.add(this.stool.group);
      const f = fwd(env.slot.yaw);
      this.stool.group.position.set(
        env.slot.x + f.x * 0.1,
        env.frame.plan.y,
        env.slot.z + f.z * 0.1,
      );
      this.stool.group.rotation.y = env.slot.yaw;
      env.actor.place(
        env.slot.x + f.x * 0.1,
        env.frame.plan.y,
        env.slot.z + f.z * 0.1,
        env.slot.yaw,
      );
      this.held.show(false);
      if (this.paddleNode) this.paddleNode.visible = true;
    }
  }

  // How far into the backswing (before the hit), 0..1, and how far into the follow-through (after
  // it).
  private strokes(): { wind: number; follow: number } {
    const r = this.rally;
    const k = Math.min(1, r.t / Math.max(0.1, r.duration));
    const wind = r.hitter === this.mine && r.players > 1 ? smooth((k - 0.5) / 0.45) : 0;
    const f = this.sinceHit;
    const follow = smooth(f / 0.14) * (1 - smooth((f - 0.14) / 0.4));
    return { wind, follow };
  }

  private pose(pose: Pose, t: number, p: Parameters<Clip>[2]): void {
    base(pose, p);
    const { wind, follow } = this.strokes();
    const rock = Math.sin(t * 3.1) * 0.03;
    pose.leg('left', { flex: 0.22, knee: 0.4, out: 0.09 });
    pose.leg('right', { flex: 0.12, knee: 0.3, out: 0.09 });
    pose.hips.y = -0.07;
    pose.rot('spine', 0.18 + rock + follow * 0.08);
    pose.rot('chest', 0.06 + wind * 0.12 - follow * 0.2, wind * -0.15 + follow * 0.2);
    pose.rot('head', -0.04, rock * 2);
    pose.arm('left', { down: 1.15, fwd: 0.5, yaw: -0.3, elbow: 0.8 });
    pose.arm('right', { down: 1.0, fwd: 0.85, yaw: 0.1, elbow: 1.1, pronate: 0.4 });
    pose.hand('left', 0.35, 0.3);
    pose.hand('right', PROP_GRIPS.paddle.right?.curl ?? 0.85, 0.3);
  }

  update(dt: number): void {
    this.age += dt;
    this.sinceHit += dt;
    const r = this.rally;
    const frame = this.env.tick();
    if (r.frame !== frame) {
      r.frame = frame;
      r.t += dt;
      // The hitter swings at the moment the ball arrives; the swing decays after
      r.swing[0] = Math.max(0, (r.swing[0] ?? 0) - dt * 5);
      r.swing[1] = Math.max(0, (r.swing[1] ?? 0) - dt * 5);
      if (r.t >= r.duration) {
        r.t = 0;
        r.swing[r.hitter] = 1;
        r.hitter = r.players > 1 ? 1 - r.hitter : r.hitter;
        r.duration = 0.62 + this.env.rand() * 0.45;
      }
      // The ball flies from the last hitter's paddle to the other end in an arc, bouncing once
      // mid-table.
      const sx = this.env.station.slots[0];
      const ex = this.env.station.slots[1];
      if (sx && ex) {
        const k = Math.min(1, r.t / r.duration);
        const a = r.hitter === 0 ? contactPoint(this.env, ex, _a) : contactPoint(this.env, sx, _a);
        const b = r.hitter === 0 ? contactPoint(this.env, sx, _b) : contactPoint(this.env, ex, _b);
        const tableY = this.env.frame.plan.y + 0.79;
        const x = lerp(a.x, b.x, k);
        const z = lerp(a.z, b.z, k);
        const mid = Math.abs(k - 0.5) * 2;
        const arc = (1 - mid * mid) * 0.18;
        const y =
          k < 0.5
            ? lerp(a.y, tableY + 0.02, smooth(k * 2)) + arc * 0.5
            : lerp(tableY + 0.02, b.y, smooth((k - 0.5) * 2)) + arc * 0.5;
        r.ball.set(x, y, z);
      }
    }
    // our own swing moment: the shared swing value jumped to 1 for us
    const s = r.swing[this.mine] ?? 0;
    if (s >= 0.99 && !this.wasHit) this.sinceHit = 0;
    this.wasHit = s >= 0.99;
    if (this.mine === 0) this.placeBall();
  }

  private placeBall(): void {
    const r = this.rally;
    if (this.ballNode) {
      const parent = this.ballNode.parent;
      if (parent) {
        parent.updateWorldMatrix(true, false);
        _c.copy(r.ball);
        this.env.root.localToWorld(_c);
        parent.worldToLocal(_c);
        this.ballNode.position.copy(_c);
      }
    } else {
      this.ballProp.group.position.copy(r.ball);
    }
  }

  post(): void {
    const env = this.env;
    const actor = env.actor;
    const space = this.space;
    space.sync();
    actor.setFocus(space.toWorld(_c.copy(this.rally.ball)), 0.9);
    const frame = space.frame();
    const { wind, follow } = this.strokes();
    const contact = contactPoint(env, env.slot, _a);
    // The blade meets the ball at the contact point; the swing goes back, through, and across.
    const ready = _b
      .copy(contact)
      .addScaledVector(frame.forward, -0.2)
      .addScaledVector(frame.up, -0.14);
    const back = _c
      .copy(contact)
      .addScaledVector(frame.forward, -0.4)
      .addScaledVector(frame.up, -0.04)
      .addScaledVector(frame.left, -0.16);
    const through = _d
      .copy(contact)
      .addScaledVector(frame.forward, 0.2)
      .addScaledVector(frame.up, 0.14)
      .addScaledVector(frame.left, 0.22);
    const hit = contact;
    const blade = placement();
    blade.position.copy(ready).lerp(back, wind);
    if (follow > 0) {
      const f = this.sinceHit < 0.14 ? this.sinceHit / 0.14 : 1;
      blade.position.lerp(hit, 1 - f).lerp(through, follow * f);
    }
    // The face looks at the net, tipped over a little for the stroke
    heldOrientation(
      frame,
      0.2 + wind * 0.2 - follow * 0.5,
      wind * -0.3 + follow * 0.4,
      0,
      blade.quaternion,
    );
    const q = blade.quaternion;
    const hand = placement();
    // The palm is PADDLE_BLADE below the blade's centre along the handle.
    placeFromOneGrip(
      _d.copy(blade.position).addScaledVector(_b.set(0, 1, 0).applyQuaternion(q), -PADDLE_BLADE),
      PROP_GRIPS.paddle.right!.at,
      q,
      hand,
    );
    const t = smooth((this.age - 0.3) / 0.5);
    this.want.position.lerpVectors(this.rest.position, hand.position, t);
    this.want.quaternion.slerpQuaternions(this.rest.quaternion, hand.quaternion, t);
    this.held.hold(this.want, blendWeight(this.age, 0.3), { left: false, right: true });
  }

  stop(): void {
    const env = this.env;
    env.actor.releaseHands(0.3);
    env.actor.setFocus(null);
    const node = this.paddleNode;
    env.actor.putDown('paddle', this.rest, 0.35, () => {
      if (node) node.visible = true;
    });
    this.ballProp.group.removeFromParent();
    this.rally.players = Math.max(0, this.rally.players - 1);
    if (this.rally.players === 0) env.shared.delete(`rally:${env.station.uid}`);
  }
}
