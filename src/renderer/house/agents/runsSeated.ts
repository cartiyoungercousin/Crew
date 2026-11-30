import { Vector3 } from 'three';
import { bump, base, lerp, smooth, type Clip } from '../../office/character/clips';
import type { Pose } from '../../office/character/pose';
import { blendWeight, heldOrientation, placement } from '../../shared/anim/grip';
import { PROP_GRIPS } from './grips';
import { HeldProp, LocalSpace } from './handwork';
import { fwd, PI, ScreenGlow, setPos, type Run, type RunEnv } from './runBase';

const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();

// The TV's screen in the nook's frame.
const TV = { x: -0.06, y: 1.0, z: -0.9082, w: 0.92, h: 0.52 };

interface SharedScreen {
  screen: ScreenGlow;
  users: number;
}

type Win = 'lean' | 'pump';

export class ConsoleRun implements Run {
  readonly kind = 'console';
  private readonly screen: SharedScreen;
  private readonly space: LocalSpace;
  private readonly held: HeldProp;
  private readonly rest = placement();
  private readonly want = placement();
  private readonly tv = new Vector3();
  private age = 0;
  private nextWin: number;
  private win: { at: number; kind: Win } | null = null;
  private handsOnPad = { left: true, right: true };
  private readonly grips = PROP_GRIPS.controller;

  constructor(private readonly env: RunEnv) {
    setPos(env, env.slot.x, env.slot.z, env.slot.yaw);
    env.actor.setStance('sit', 0.4);
    const key = `tv:${env.station.uid}`;
    let shared = env.shared.get(key) as SharedScreen | undefined;
    if (!shared) {
      shared = { screen: new ScreenGlow(env.root, env.frame, TV, 'tv'), users: 0 };
      env.shared.set(key, shared);
    }
    shared.users++;
    this.screen = shared;
    this.space = new LocalSpace(env.root, env.actor);
    env.frame.to(TV.x, TV.y, TV.z, this.tv);
    // The controller lies on the coffee table in front of the seat: it is picked up from there
    const f = fwd(env.slot.yaw);
    this.rest.position.set(env.slot.x + f.x * 0.5, env.frame.plan.y + 0.36, env.slot.z + f.z * 0.5);
    this.rest.quaternion.setFromAxisAngle(_a.set(0, 1, 0), env.slot.yaw + (env.rand() - 0.5) * 0.3);
    this.held = new HeldProp(env.actor, 'controller', this.space);
    this.held.setAt(this.rest);
    this.nextWin = 7 + env.rand() * 9;
    env.actor.playCustom((pose, t, p) => this.pose(pose, t, p), 0.3, 'proc:animal.type');
  }

  // The cat or the pug: no hands, the pad on the cushion in front of its paws, which tap it.
  private get animal(): boolean {
    return this.env.actor.isAnimal;
  }

  // 0 while the hands are still going down to the table, 1 once the controller is up and played
  // with.
  private get lifted(): number {
    return smooth((this.age - 0.55) / 0.55);
  }

  private get winK(): number {
    const w = this.win;
    return w ? bump(this.age - w.at, 0, 1.7, 0.3) : 0;
  }

  private pose(pose: Pose, _t: number, p: Parameters<Clip>[2]): void {
    base(pose, p);
    const a = this.age;
    const k = this.winK;
    const pump = this.win?.kind === 'pump' ? k : 0;
    const leanOut = 1 - this.lifted; // bent forward to the table, then settling into the game
    pose.rot('spine', 0.12 + leanOut * 0.3 + Math.sin(a * 0.9) * 0.03 - k * 0.22);
    pose.rot('chest', 0.06 + leanOut * 0.12 - k * 0.1);
    pose.rot('head', 0.04 - k * 0.2, Math.sin(a * 0.6) * 0.03);
    const tap = Math.max(0, Math.sin(a * 11));
    const tap2 = Math.max(0, Math.sin(a * 9 + 1.3));
    pose.arm('left', {
      down: 1.0,
      fwd: 0.85 + leanOut * 0.2,
      yaw: -0.25,
      elbow: 1.25 - leanOut * 0.35,
      pronate: 0.9,
    });
    if (pump > 0.01) {
      // The right fist goes up; the left hand keeps the pad
      pose.arm('right', {
        down: lerp(1.0, -0.4, pump),
        fwd: lerp(0.85, 0.35, pump),
        yaw: lerp(0.25, 0.1, pump),
        elbow: lerp(1.25, 1.9, pump),
        pronate: lerp(0.9, 0, pump),
      });
      pose.hand('right', lerp(0.7, 1, pump), lerp(0.1, 0.9, pump));
    } else {
      pose.arm('right', {
        down: 1.0,
        fwd: 0.85 + leanOut * 0.2,
        yaw: 0.25,
        elbow: 1.25 - leanOut * 0.35,
        pronate: 0.9,
      });
      pose.hand('right', (this.grips.right?.curl ?? 0.7) + tap2 * 0.05, 0.1 + tap2 * 0.3);
    }
    pose.hand('left', (this.grips.left?.curl ?? 0.7) + tap * 0.05, 0.1 + tap * 0.3);
  }

  update(dt: number): void {
    this.age += dt;
    this.screen.screen.update(dt, 4);
    const w = this.win;
    if (w && this.age - w.at > 1.7) {
      this.win = null;
      this.handsOnPad = { left: true, right: true };
      this.env.actor.setMood(null);
      this.nextWin = this.age + 8 + this.env.rand() * 12;
    } else if (!w && this.lifted >= 1 && this.age > this.nextWin) {
      this.win = { at: this.age, kind: this.env.rand() < 0.5 ? 'lean' : 'pump' };
      this.handsOnPad = { left: true, right: this.win.kind !== 'pump' };
      this.env.actor.setMood({ happy: 1 });
      this.screen.screen.flash = 1;
    }
  }

  post(): void {
    const actor = this.env.actor;
    const space = this.space;
    space.sync();
    const frame = space.frame();
    const k = this.winK;
    const lifted = this.lifted;
    // The eyes stay on the TV (the focus is a world point)
    actor.setFocus(space.toWorld(_c.copy(this.tv)), 0.9);
    // The pad in play: in front of the belly, tipped toward the face; a win lifts it.
    const shoulders = space.shoulders(_a);
    const play = placement();
    if (shoulders) {
      _b.copy(shoulders)
        .addScaledVector(frame.forward, 0.28 - k * 0.04)
        .addScaledVector(frame.up, -0.2 + k * 0.1);
      play.position.copy(_b);
    } else {
      play.position.copy(this.rest.position);
    }
    heldOrientation(frame, 0.55 + k * 0.2, 0, 0, play.quaternion);
    if (this.animal) {
      // On the cushion in front of the paws, flat, pressed a little with every tap.
      const hips = space.bone('hips', _b);
      if (hips) play.position.copy(hips).addScaledVector(frame.forward, 0.34);
      play.position.y = this.env.frame.plan.y + 0.43 + Math.max(0, Math.sin(this.age * 7)) * 0.012;
      heldOrientation(frame, 0, 0, 0, play.quaternion);
    }
    if (this.win?.kind === 'pump' && shoulders) {
      // One hand holds it: let it ride a little to the left, still tipped to the face.
      play.position.addScaledVector(frame.left, 0.04);
    }
    // Up off the table: the wanted placement travels from the rest pose to the play pose, hands
    // following
    const t = lifted;
    this.want.position.lerpVectors(this.rest.position, play.position, t);
    // A small tap of the pad with every press.
    this.want.position.y += Math.sin(this.age * 11) * 0.0015 * t;
    this.want.quaternion.slerpQuaternions(this.rest.quaternion, play.quaternion, t);
    const weight = blendWeight(this.age, 0.3);
    this.held.hold(this.want, weight, this.handsOnPad);
  }

  stop(): void {
    const env = this.env;
    env.actor.releaseHands(0.3);
    env.actor.setFocus(null);
    env.actor.setMood(null);
    // The controller goes back on the table, where it was picked up
    env.actor.putDown('controller', this.rest, 0.35);
    this.screen.users--;
    if (this.screen.users <= 0) {
      this.screen.screen.dispose();
      env.shared.delete(`tv:${env.station.uid}`);
    }
  }
}

export class ReadingRun implements Run {
  readonly kind = 'reading';
  private readonly space: LocalSpace;
  private readonly held: HeldProp;
  private readonly rest = placement();
  private readonly want = placement();
  private age = 0;
  private nextFlip = 4 + Math.random() * 3;
  private flipAt = -1;

  constructor(private readonly env: RunEnv) {
    setPos(env, env.slot.x, env.slot.z, env.slot.yaw);
    env.actor.setStance('sit', 0.42);
    // The book lies on the little table beside the chair (by the mug), and is picked up from there.
    env.frame.to(0.55, 0.535, 0.43, this.rest.position);
    this.rest.quaternion.setFromAxisAngle(_a.set(0, 1, 0), env.frame.yaw + PI + 0.3);
    this.space = new LocalSpace(env.root, env.actor);
    this.held = new HeldProp(env.actor, 'book', this.space);
    this.held.setAt(this.rest);
    env.actor.playCustom((pose, t, p) => this.pose(pose, t, p), 0.3, 'proc:animal.read');
  }

  private get animal(): boolean {
    return this.env.actor.isAnimal;
  }

  private get lifted(): number {
    return smooth((this.age - 0.6) / 0.6);
  }

  private pose(pose: Pose, _t: number, p: Parameters<Clip>[2]): void {
    base(pose, p);
    const a = this.age;
    const out = 1 - this.lifted;
    pose.rot('spine', -0.02 + out * 0.25);
    pose.rot('chest', 0.04 + out * 0.1);
    pose.rot('head', 0.16 + Math.sin(a * 1.5) * 0.015, Math.sin(a * 0.4) * 0.03);
    pose.arm('left', { down: 1.0, fwd: 0.8, yaw: -0.3, elbow: 1.3, pronate: 0.5 });
    pose.arm('right', { down: 1.0, fwd: 0.8, yaw: 0.3, elbow: 1.3, pronate: 0.5 });
    pose.hand('left', PROP_GRIPS.book.left?.curl ?? 0.5, 0.0);
    pose.hand('right', PROP_GRIPS.book.right?.curl ?? 0.5, 0.0);
  }

  update(dt: number): void {
    this.age += dt;
    if (this.flipAt < 0 && this.lifted >= 1 && this.age > this.nextFlip) {
      this.flipAt = this.age;
    }
    const pages = this.held.prop.pages;
    if (pages) {
      const f = this.flipAt < 0 ? 0 : Math.min(1, (this.age - this.flipAt) / 0.55);
      const th = smooth(f) * PI;
      // The right page turns over the spine onto the left; at the end a fresh page is there again
      if (f >= 1) {
        this.flipAt = -1;
        this.nextFlip = this.age + 6 + Math.random() * 6;
        pages.right.position.set(-0.074, -0.002, 0);
        pages.right.rotation.z = 0.07;
      } else {
        pages.right.position.set(-0.074 * Math.cos(th), -0.002 + 0.074 * Math.sin(th) * 0.9, 0);
        pages.right.rotation.z = 0.07 + th;
      }
    }
  }

  post(): void {
    const actor = this.env.actor;
    const space = this.space;
    space.sync();
    const frame = space.frame();
    const shoulders = space.shoulders(_a);
    const play = placement();
    if (shoulders) {
      play.position
        .copy(shoulders)
        .addScaledVector(frame.forward, 0.34)
        .addScaledVector(frame.up, -0.06);
    } else {
      play.position.copy(this.rest.position);
    }
    // Upright, the top of the page leaning toward the reader's brow: the page faces the face.
    heldOrientation(frame, 1.05, 0, 0, play.quaternion);
    if (this.animal) {
      // Open on the cushion between the front paws, tipped up a little toward the face
      const hips = space.bone('hips', _b);
      if (hips) play.position.copy(hips).addScaledVector(frame.forward, 0.3);
      play.position.y = this.env.frame.plan.y + 0.46;
      heldOrientation(frame, 0.25, 0, 0, play.quaternion);
    }
    const t = this.lifted;
    this.want.position.lerpVectors(this.rest.position, play.position, t);
    this.want.quaternion.slerpQuaternions(this.rest.quaternion, play.quaternion, t);
    this.held.hold(this.want, blendWeight(this.age, 0.3));
    // Eyes and head on the page (a point a little above the spine).
    _c.set(0, 0.03, 0.05).applyQuaternion(this.held.local.quaternion).add(this.held.local.position);
    actor.setFocus(space.toWorld(_c), 0.85);
  }

  stop(): void {
    const env = this.env;
    env.actor.releaseHands(0.3);
    env.actor.setFocus(null);
    const pages = this.held.prop.pages;
    if (pages) {
      pages.right.position.set(-0.074, -0.002, 0);
      pages.right.rotation.z = 0.07;
    }
    env.actor.putDown('book', this.rest, 0.35);
  }
}
