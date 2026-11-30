// The two gags where an animal goes visiting

import { Vector3 } from 'three';
import type { GagName } from './gagScheduler';
import { CAMERA_FACING_YAW, CHAIR_PUSH_OFFSET, DESK_SEAT_LOCAL } from '../scene/layout';
import { DESK_TOP_Y } from '../scene/deskLayout';
import { GAG_ANIMAL } from './gagRefs';
import { HopPath, headingTo, type V3 } from './gagMath';
import { ZzzFx } from './gagProps';
import type { Gag, GagActor, GagContext } from './gagTypes';

const _v = new Vector3();
const _base: V3 = { x: 0, y: 0, z: 0 };

const GO_TIMEOUT = 18;
const MAX_HOP = 1.3;

function chairWorld(desk: GagActor['deskHandle']): Vector3 {
  desk.group.updateMatrixWorld(true);
  return desk.group.localToWorld(
    _v.set(DESK_SEAT_LOCAL.x + CHAIR_PUSH_OFFSET.x, 0, DESK_SEAT_LOCAL.z + CHAIR_PUSH_OFFSET.z),
  );
}

function deskPoint(desk: GagActor['deskHandle'], x: number, y: number, z: number): V3 {
  desk.group.updateMatrixWorld(true);
  const p = desk.group.localToWorld(new Vector3(x, y, z));
  return { x: p.x, y: p.y, z: p.z };
}

const dist2d = (a: V3, b: V3): number => Math.hypot(a.x - b.x, a.z - b.z);

type PugState = 'go' | 'crouch' | 'hop' | 'sit' | 'startle' | 'hopOff' | 'done';

export class PugChairGag implements Gag {
  readonly name: GagName = 'pugChair';
  phase: string = 'go';
  private state: PugState = 'go';
  private t = 0;
  private begun = false;
  private tasked = false;
  private stopping = false;
  private readonly path = new HopPath();
  private seat: V3 = { x: 0, y: 0, z: 0 };
  private home: V3 = { x: 0, y: 0, z: 0 };
  private readonly sitSeconds: number;

  constructor(
    private readonly ctx: GagContext,
    private readonly pugId: string,
    private readonly hostId: string,
  ) {
    this.sitSeconds = 5 + this.ctx.random() * 4;
  }

  get involved(): readonly string[] {
    return [this.pugId, this.hostId];
  }

  update(dt: number): boolean {
    if (this.state === 'done') return true;
    const pug = this.ctx.actor(this.pugId);
    const host = this.ctx.actor(this.hostId);
    if (!pug || !host) return this.release(pug);
    if (!this.begun) {
      this.begun = true;
      const slot = this.ctx.slotOf(this.hostId);
      if (pug.taskActive || !pug.seatedNow || !slot) return this.release(pug);
      pug.beginTask();
      this.tasked = true;
      pug.taskGoTo(slot.approach, false);
    }
    // the room was rebuilt under us (the task was reset): nothing to tidy but the levers
    if (this.tasked && !pug.taskActive) return this.release(pug);
    this.t += dt;
    // reasons to leave: the user of the chair is coming back, or the pug itself has work to do
    if (!this.stopping && (host.placeNow === 'desk' || host.seatedNow || pug.visualNow !== 'idle'))
      this.stopping = true;
    this.path.step(dt);

    switch (this.state) {
      case 'go': {
        this.phase = 'go';
        if (this.stopping || this.t > GO_TIMEOUT) return this.release(pug);
        if (!pug.moving && this.t > 0.6) {
          const chair = chairWorld(host.deskHandle);
          pug.gagBase(_base);
          this.home = { x: _base.x, y: _base.y, z: _base.z };
          this.seat = { x: chair.x, y: host.deskHandle.chair.height, z: chair.z };
          if (dist2d(this.home, this.seat) > MAX_HOP) return this.release(pug);
          this.path.reset(this.home);
          pug.taskFace(headingTo(this.home, this.seat));
          pug.gagPlay(GAG_ANIMAL.crouch, 0.2);
          this.enter('crouch');
        }
        break;
      }
      case 'crouch':
        if (this.t >= 0.4) {
          this.path.start(this.seat, 0.6, 0.3);
          pug.gagPlay(GAG_ANIMAL.smug, 0.3);
          this.enter('hop');
        }
        break;
      case 'hop':
        this.place(pug);
        if (!this.path.moving) {
          pug.taskFace(CAMERA_FACING_YAW);
          this.enter('sit');
        }
        break;
      case 'sit':
        this.place(pug);
        if (this.stopping || this.t >= this.sitSeconds) {
          pug.gagPlay(GAG_ANIMAL.startle, 0.12);
          this.enter('startle');
        }
        break;
      case 'startle': {
        // a jolt on the chair, then down
        const k = Math.sin(Math.PI * Math.min(1, this.t / 0.5));
        this.placeAt(pug, { ...this.seat, y: this.seat.y + 0.05 * k });
        if (this.t >= 0.5) {
          pug.taskFace(headingTo(this.seat, this.home));
          this.path.start(this.home, 0.5, 0.2);
          this.enter('hopOff');
        }
        break;
      }
      case 'hopOff':
        this.place(pug);
        if (!this.path.moving) return this.release(pug);
        break;
      default:
        break;
    }
    return false;
  }

  stop(hard: boolean): void {
    if (this.state === 'done') return;
    if (hard) {
      this.release(this.ctx.actor(this.pugId));
      return;
    }
    this.stopping = true;
  }

  private enter(state: PugState): void {
    this.state = state;
    this.phase = state;
    this.t = 0;
  }

  /** Put the pug at the path's current point */
  private place(pug: GagActor): void {
    this.placeAt(pug, this.path.pos);
  }

  private placeAt(pug: GagActor, at: V3): void {
    pug.gagBase(_base);
    pug.setGagOffset(at.x - _base.x, at.y - _base.y, at.z - _base.z);
  }

  private release(pug: GagActor | undefined): boolean {
    if (this.state !== 'done') {
      this.state = 'done';
      this.phase = 'done';
      if (pug) {
        pug.clearGag();
        if (this.tasked && pug.taskActive) pug.endTask();
      }
    }
    return true;
  }
}

type CatState =
  'go' | 'crouch' | 'leap' | 'creep' | 'settle' | 'nap' | 'wake' | 'creepBack' | 'leapOff' | 'done';

// Desk-local spots (the desk's template frame: its chair side is +x, its top is DESK_TOP_Y high).
const KEYBOARD = { x: 0.86, z: 2.2 };
const CORNER = { x: 0.92, z: 1.42 };
const LAUNCH = { x: 1.5, z: 1.1 };
const NAP_CAP = 55;

export class CatNapGag implements Gag {
  readonly name: GagName = 'catNap';
  phase: string = 'go';
  private state: CatState = 'go';
  private t = 0;
  private begun = false;
  private tasked = false;
  private stopping = false;
  private readonly own: boolean;
  private readonly path = new HopPath();
  private home: V3 = { x: 0, y: 0, z: 0 };
  private corner: V3 = { x: 0, y: 0, z: 0 };
  private keys: V3 = { x: 0, y: 0, z: 0 };
  private fx: ZzzFx | null = null;
  private zOn = false;
  private lastGoal: V3 = { x: 0, y: 0, z: 0 };

  constructor(
    private readonly ctx: GagContext,
    private readonly catId: string,
    private readonly hostId: string,
  ) {
    this.own = catId === hostId;
  }

  get involved(): readonly string[] {
    return this.own ? [this.catId] : [this.catId, this.hostId];
  }

  update(dt: number): boolean {
    if (this.state === 'done') return true;
    const cat = this.ctx.actor(this.catId);
    const host = this.ctx.actor(this.hostId);
    if (!cat || !host) return this.release(cat);
    if (!this.begun) {
      this.begun = true;
      const desk = host.deskHandle;
      this.corner = deskPoint(desk, CORNER.x, DESK_TOP_Y, CORNER.z);
      this.keys = deskPoint(desk, KEYBOARD.x, DESK_TOP_Y + 0.02, KEYBOARD.z);
      if (cat.taskActive || !cat.seatedNow) return this.release(cat);
      if (this.own) {
        cat.gagBase(_base);
        this.home = { x: _base.x, y: _base.y, z: _base.z };
        this.path.reset(this.home);
        cat.gagPlay(GAG_ANIMAL.crouch, 0.25);
        this.enter('crouch');
      } else {
        const slot = this.ctx.slotOf(this.hostId);
        if (!slot || !host.seatedNow) return this.release(cat);
        const launch = deskPoint(desk, LAUNCH.x, 0, LAUNCH.z);
        cat.beginTask();
        this.tasked = true;
        cat.taskGoTo({ x: launch.x, z: launch.z, yaw: headingTo(launch, this.corner) }, false);
      }
    }
    if (this.tasked && !cat.taskActive) return this.release(cat);
    this.t += dt;
    // wake when the cat is wanted elsewhere or its host starts working (or leaves, or is taken for
    // a task)
    if (!this.stopping) {
      const hostBusy =
        !this.own && (host.visualNow !== 'idle' || host.taskActive || !host.seatedNow);
      if (cat.visualNow !== 'idle' || hostBusy || (this.own && cat.taskActive))
        this.stopping = true;
    }
    this.path.step(dt);
    this.updateFx(cat, dt);

    switch (this.state) {
      case 'go':
        this.phase = 'go';
        if (this.stopping || this.t > GO_TIMEOUT) return this.release(cat);
        if (!cat.moving && this.t > 0.6) {
          cat.gagBase(_base);
          this.home = { x: _base.x, y: _base.y, z: _base.z };
          if (dist2d(this.home, this.corner) > MAX_HOP) return this.release(cat);
          this.path.reset(this.home);
          cat.taskFace(headingTo(this.home, this.corner));
          cat.gagPlay(GAG_ANIMAL.crouch, 0.2);
          this.enter('crouch');
        }
        break;
      case 'crouch':
        if (this.t >= 0.45) {
          if (this.stopping) return this.release(cat);
          this.path.start(this.own ? this.keys : this.corner, this.own ? 0.8 : 0.65, 0.32);
          this.enter(this.own ? 'creep' : 'leap');
        }
        break;
      case 'leap':
        this.place(cat);
        if (!this.path.moving) {
          cat.taskFace(headingTo(this.corner, this.keys));
          this.path.start(this.keys, 1.0, 0.07);
          this.enter('creep');
        }
        break;
      case 'creep':
        this.place(cat);
        if (!this.path.moving) {
          cat.gagPlay(GAG_ANIMAL.nap, 0.5);
          if (!this.own) {
            const slot = this.ctx.slotOf(this.hostId);
            if (slot) cat.taskFace(slot.seat.yaw + Math.PI);
          }
          this.enter('settle');
        }
        break;
      case 'settle':
        this.place(cat);
        if (this.t >= 0.8) this.enter('nap');
        break;
      case 'nap':
        this.place(cat);
        if (this.stopping || this.t >= NAP_CAP) {
          cat.gagPlay(GAG_ANIMAL.napWake, 0.2);
          this.enter('wake');
        }
        break;
      case 'wake':
        this.place(cat);
        if (this.t >= 1.1) {
          this.lastGoal = this.own ? this.home : this.corner;
          this.path.start(this.lastGoal, this.own ? 0.7 : 0.55, 0.07);
          cat.gagPlay(GAG_ANIMAL.crouch, 0.3);
          this.enter('creepBack');
        }
        break;
      case 'creepBack':
        this.place(cat);
        if (!this.path.moving) {
          if (this.own) return this.release(cat);
          cat.taskFace(headingTo(this.corner, this.home));
          this.path.start(this.home, 0.55, 0.3);
          this.enter('leapOff');
        }
        break;
      case 'leapOff':
        this.place(cat);
        if (!this.path.moving) return this.release(cat);
        break;
      default:
        break;
    }
    return false;
  }

  stop(hard: boolean): void {
    if (this.state === 'done') return;
    if (hard) {
      this.release(this.ctx.actor(this.catId));
      return;
    }
    this.stopping = true;
  }

  private enter(state: CatState): void {
    this.state = state;
    this.phase = state;
    this.t = 0;
  }

  private place(cat: GagActor): void {
    cat.gagBase(_base);
    const p = this.path.pos;
    cat.setGagOffset(p.x - _base.x, p.y - _base.y, p.z - _base.z);
  }

  private updateFx(cat: GagActor, dt: number): void {
    const sleeping = this.state === 'settle' || this.state === 'nap';
    if (sleeping && !this.fx) {
      this.fx = new ZzzFx();
      this.ctx.scene.add(this.fx.group);
    }
    if (!this.fx) return;
    this.zOn = sleeping && !this.stopping;
    this.fx.update(dt, this.zOn);
    this.fx.group.position.set(cat.headWorld.x, cat.headWorld.y + 0.1, cat.headWorld.z);
    if (!this.zOn && !this.fx.visible && !sleeping) {
      this.fx.dispose();
      this.fx = null;
    }
  }

  private release(cat: GagActor | undefined): boolean {
    if (this.state !== 'done') {
      this.state = 'done';
      this.phase = 'done';
      this.fx?.dispose();
      this.fx = null;
      if (cat) {
        cat.clearGag();
        if (this.tasked && cat.taskActive) cat.endTask();
      }
    }
    return true;
  }
}
