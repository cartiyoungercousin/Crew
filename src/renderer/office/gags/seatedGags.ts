// The three gags a person plays without leaving the chair

import type { VisualState } from '@shared/agent';
import type { Object3D } from 'three';
import type { GagName } from './gagScheduler';
import { GAG_PEN_SPIN_REF, GAG_PEN_TAP_REF, GAG_SIP_REF, GAG_SPIN_REF } from './gagRefs';
import { GAG_CLIP_SECONDS, WOBBLE_END, WOBBLE_START, mugWobble } from './gagClips';
import { PenProp, penSpinAngle } from './gagProps';
import { clamp01, spinYaw, TAU } from './gagMath';
import type { Gag, GagActor, GagContext } from './gagTypes';

abstract class SeatedGag implements Gag {
  abstract readonly name: GagName;
  phase = 'start';
  protected t = 0;
  protected stopping = false;
  private over = false;

  constructor(
    protected readonly ctx: GagContext,
    protected readonly actorId: string,
    private readonly wantVisual: VisualState,
  ) {}

  get involved(): readonly string[] {
    return [this.actorId];
  }

  protected get actor(): GagActor | undefined {
    return this.ctx.actor(this.actorId);
  }

  update(dt: number): boolean {
    if (this.over) return true;
    const a = this.actor;
    if (!a) {
      this.finish();
      return true;
    }
    if (!this.stopping && (a.taskActive || !a.seatedNow || a.visualNow !== this.wantVisual))
      this.stop(false);
    this.t += dt;
    if (this.step(a, dt)) this.finish();
    return this.over;
  }

  stop(hard: boolean): void {
    if (this.over) return;
    if (hard) this.finish();
    else this.stopping = true;
  }

  protected abstract step(a: GagActor, dt: number): boolean;
  // Put every lever back. Safe to call twice.
  protected abstract tidy(): void;

  private finish(): void {
    if (this.over) return;
    this.over = true;
    this.phase = 'done';
    this.tidy();
  }
}

const SPIN_LEAD = 0.45;
const SPIN_SECONDS = 1.25;
const SPIN_TAIL = 0.5;

export class ChairSpinGag extends SeatedGag {
  readonly name = 'chairSpin' as const;
  private readonly dir: 1 | -1;
  private yaw = 0;
  private started = false;

  constructor(ctx: GagContext, actorId: string) {
    super(ctx, actorId, 'thinking');
    this.dir = ctx.random() < 0.5 ? 1 : -1;
  }

  protected step(a: GagActor, dt: number): boolean {
    if (!this.started) {
      this.started = true;
      a.gagPlay(GAG_SPIN_REF, 0.28);
      a.setGagFace({ happy: 0.45, relaxed: 0.2 });
    }
    if (this.stopping) {
      // finish the turn if it is past half way, else unwind it, both quickly and smoothly
      this.phase = 'unwind';
      const goal = Math.abs(this.yaw) > TAU / 2 ? this.dir * TAU : 0;
      this.yaw += (goal - this.yaw) * Math.min(1, dt * 9);
      a.setGagYaw(this.yaw);
      return Math.abs(goal - this.yaw) < 0.03;
    }
    const s = clamp01((this.t - SPIN_LEAD) / SPIN_SECONDS);
    this.phase = this.t < SPIN_LEAD ? 'lead' : s < 1 ? 'spin' : 'settle';
    this.yaw = this.dir * spinYaw(s);
    a.setGagYaw(this.yaw);
    return this.t >= SPIN_LEAD + SPIN_SECONDS + SPIN_TAIL;
  }

  protected tidy(): void {
    const a = this.actor;
    if (!a) return;
    a.setGagYaw(0);
    a.setGagFace(null);
    a.gagPlay(null);
  }
}

const PEN_TAP_END = GAG_CLIP_SECONDS.penTap;
const PEN_SPIN_START_AT = 0.6;
const PEN_TOTAL = GAG_CLIP_SECONDS.penTap + GAG_CLIP_SECONDS.penSpin;

export class PenGag extends SeatedGag {
  readonly name = 'penTap' as const;
  private readonly pen: PenProp;
  private started = false;
  private spinning = false;
  private spinClock = 0;
  private attached = false;

  constructor(ctx: GagContext, actorId: string, accent?: string) {
    super(ctx, actorId, 'thinking');
    this.pen = new PenProp(accent);
  }

  protected step(a: GagActor, dt: number): boolean {
    if (!this.started) {
      this.started = true;
      this.attached = this.pen.attach(a.boneOf('rightHand'));
      if (!this.attached) return true;
      a.gagPlay(GAG_PEN_TAP_REF, 0.3);
    }
    if (this.stopping) {
      this.phase = 'put-away';
      return true;
    }
    this.pen.setShown(this.t > 0.3);
    if (this.t >= PEN_TAP_END && !this.spinning) {
      this.spinning = true;
      this.spinClock = 0;
      a.gagPlay(GAG_PEN_SPIN_REF, 0.3);
    }
    if (this.spinning) {
      this.spinClock += dt;
      this.phase = 'spin';
      this.pen.setSpin(penSpinAngle(Math.max(0, this.spinClock - PEN_SPIN_START_AT)));
    } else {
      this.phase = 'tap';
    }
    return this.t >= PEN_TOTAL;
  }

  protected tidy(): void {
    this.pen.setShown(false);
    this.pen.dispose();
    const a = this.actor;
    if (a) a.gagPlay(null);
  }

  get penGroup(): Object3D {
    return this.pen.group;
  }
}

export class CoffeeWobbleGag extends SeatedGag {
  readonly name = 'coffeeWobble' as const;
  private started = false;

  constructor(ctx: GagContext, actorId: string) {
    super(ctx, actorId, 'idle');
  }

  protected step(a: GagActor): boolean {
    if (!this.started) {
      this.started = true;
      a.gagPlay(GAG_SIP_REF, 0.3);
    }
    if (this.stopping) {
      this.phase = 'put-down';
      return true;
    }
    const c = a.gagClipTime;
    const w = mugWobble(c);
    a.setMugWobble(w.x, w.z);
    if (c >= WOBBLE_START - 0.1 && c < WOBBLE_END) {
      this.phase = 'wobble';
      a.setGagFace({ surprised: 0.7 });
    } else if (c >= WOBBLE_END && c < 3.9) {
      this.phase = 'whew';
      a.setGagFace({ relaxed: 0.6, happy: 0.15 });
    } else {
      this.phase = c < WOBBLE_START ? 'sip' : 'settle';
      a.setGagFace(null);
    }
    return this.t >= GAG_CLIP_SECONDS.coffeeWobble + 0.2;
  }

  protected tidy(): void {
    const a = this.actor;
    if (!a) return;
    a.setMugWobble(0, 0);
    a.setGagFace(null);
    a.gagPlay(null);
  }
}
