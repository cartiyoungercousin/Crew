// The trip through a side door, drawn

import { Vector3 } from 'three';
import { oppositeSide, sideToward, type DoorSide } from '@shared/roomRow';
import { sideDoorPlacements } from './decorSlots';
import {
  beginTransition,
  frameOf,
  idleTransition,
  isIdle,
  stepTransition,
  type TransitionState,
} from './doorTransition';
import type { OfficeScene } from './OfficeScene';

/** How far the camera zooms in on a door: the door fills about a third of the screen's height */
const ZOOM_IN = 1.8;
const IRIS_COLOUR = '#1B1410';
const IRIS_FEATHER = 36;
// The time basis for the frame after the swap: the rebuild's hitch is not part of the story.
const AFTER_SWAP_DT_MS = 16;
const WATCHDOG_MS = 2500;

export interface TripHost {
  readonly scene: OfficeScene;
  readonly layer: HTMLElement;
  // The rooms in the row's order, and the one on show.
  rooms(): readonly { id: string }[];
  currentRoom(): string | null;
  swap(roomId: string): void;
  reducedMotion(): boolean;
  // The room just swapped to is ready to be looked at: its characters are loaded and their shaders
  // compiled.
  roomReady(): boolean;
}

const READY_WAIT_MS = 800;
const READY_CALM_MS = 22;
/** while the iris is held shut the camera looks at the room this much wider than its home view */
const WIDE_VIEW = 0.55;
const HOLD_VIEW_BELOW = 0.03;
const READY_FRAMES = 3;

interface Pose {
  target: Vector3;
  zoom: number;
}

const copyPose = (p: Pose): Pose => ({ target: p.target.clone(), zoom: p.zoom });
const lerpPose = (a: Pose, b: Pose, k: number, out: Pose): void => {
  out.target.lerpVectors(a.target, b.target, k);
  out.zoom = a.zoom + (b.zoom - a.zoom) * k;
};

export class RoomTrip {
  private state: TransitionState = idleTransition();
  private readonly iris: HTMLDivElement;
  private from: Pose = { target: new Vector3(), zoom: 1 };
  private to: Pose = { target: new Vector3(), zoom: 1 };
  private readonly here: Pose = { target: new Vector3(), zoom: 1 };
  private readonly tmp = new Vector3();
  private readonly at = { x: 0, y: 0, visible: true };
  private posed = false;
  private driven: DoorSide | null = null;
  private justSwapped = false;
  /** When the new room was swapped in (ms) */
  private swappedAt = 0;
  private warmed = true;
  private warmToken = 0;
  private waiters: (() => void)[] = [];
  private afterSwap = new Map<string, (() => void)[]>();
  private watchdog: ReturnType<typeof setTimeout> | null = null;
  private lastIris = '';
  timeScale = 1;
  swapFrame = 0;
  readonly marks: Record<'begin' | 'swap' | 'open' | 'done', number> = {
    begin: 0,
    swap: 0,
    open: 0,
    done: 0,
  };

  constructor(private readonly host: TripHost) {
    const el = document.createElement('div');
    el.className = 'room-iris';
    el.setAttribute('aria-hidden', 'true');
    el.style.display = 'none';
    host.layer.appendChild(el);
    this.iris = el;
  }

  get active(): boolean {
    return !isIdle(this.state);
  }

  get phase(): TransitionState['phase'] {
    return this.state.phase;
  }

  begin(target: string, afterSwap?: () => void): Promise<void> {
    const rooms = this.host.rooms();
    if (!this.active && this.host.currentRoom() === target) return Promise.resolve();
    const side = sideToward(rooms, this.host.currentRoom(), target) ?? 'right';
    if (afterSwap) this.afterSwap.set(target, [...(this.afterSwap.get(target) ?? []), afterSwap]);
    if (!this.active) {
      this.marks.begin = performance.now();
      this.marks.swap = this.marks.open = this.marks.done = 0;
    }
    const wasArriving = this.state.phase === 'arriving';
    this.state = beginTransition(this.state, target, side);
    if (this.state.phase === 'leaving' && (wasArriving || this.state.t === 0)) {
      // a fresh departure (or an arrival turned around): the camera leaves from where it is now
      this.posed = false;
    }
    if (this.watchdog !== null) clearTimeout(this.watchdog);
    this.watchdog = setTimeout(
      () => this.finishNow(),
      WATCHDOG_MS / Math.min(1, Math.max(0.02, this.timeScale)),
    );
    this.host.scene.wake();
    return new Promise((resolve) => this.waiters.push(resolve));
  }

  /** Advance by one rendered frame (seconds). Call every frame while `active`. */
  step(dt: number): void {
    if (this.state.phase === 'idle') return;
    const scene = this.host.scene;
    const reduced = this.host.reducedMotion();
    const ms = this.justSwapped ? AFTER_SWAP_DT_MS : dt * 1000 * this.timeScale;
    this.justSwapped = false;
    if (this.state.phase === 'leaving' && !this.posed && !reduced) this.poseLeaving();
    // after the swap the screen stays covered until the new room is ready (or a short wait has run
    // out)
    const hold = this.state.phase === 'arriving' && !reduced && this.holding();
    const result = stepTransition(this.state, ms, reduced, hold);
    if (this.marks.open === 0 && this.state.phase === 'arriving' && result.state.t > this.state.t)
      this.marks.open = performance.now();
    this.state = result.state;
    if (result.swap && result.swapTo !== null) this.doSwap(result.swapTo);
    if (result.done) {
      this.finish();
      return;
    }
    if (this.state.phase === 'idle') return;
    this.draw();
    scene.wake();
  }

  finishNow(): void {
    this.watchdog = null;
    if (!this.active) return;
    if (this.state.phase === 'leaving' && this.state.target !== null)
      this.doSwap(this.state.target);
    this.state = idleTransition();
    this.finish();
  }

  dispose(): void {
    if (this.watchdog !== null) clearTimeout(this.watchdog);
    this.watchdog = null;
    this.iris.remove();
    this.resolveWaiters();
  }

  private poseLeaving(): void {
    const scene = this.host.scene;
    const side = this.state.side as DoorSide;
    // an arrival turned around: the door the camera was coming out of lets go
    if (this.driven && this.driven !== side) scene.sideDoors.drive(this.driven, null);
    scene.cameraPose(this.here);
    this.from = copyPose(this.here);
    const door = this.doorFocus(side);
    const zoom = Math.max(this.here.zoom, this.homeZoom()) * ZOOM_IN;
    this.to = {
      target: door ?? this.here.target.clone(),
      zoom: Math.min(scene.controls.maxZoom, door ? zoom : this.here.zoom * 1.25),
    };
    this.driven = side;
    this.posed = true;
  }

  private homeZoom(): number {
    const home = { target: new Vector3(), zoom: 1 };
    this.host.scene.homePose(home);
    return home.zoom;
  }

  private doorFocus(side: DoorSide): Vector3 | null {
    const scene = this.host.scene;
    if (scene.sideDoors.focusPoint(side, this.tmp)) return this.tmp.clone();
    const planned = sideDoorPlacements(scene.layout).find((p) => p.slot.side === side);
    if (!planned) return null;
    return planned.slot.wall === 'z0'
      ? new Vector3(planned.along, 1.0, 0.4)
      : new Vector3(0.4, 1.0, planned.along);
  }

  private holding(): boolean {
    if (performance.now() - this.swappedAt > READY_WAIT_MS * (1 / Math.max(0.05, this.timeScale)))
      return false;
    if (!this.warmed || !this.host.roomReady()) return true;
    const recent = this.host.scene.frameLog.workSamples(READY_FRAMES);
    return recent.length < READY_FRAMES || recent.some((ms) => ms > READY_CALM_MS);
  }

  private doSwap(roomId: string): void {
    const scene = this.host.scene;
    if (this.driven) scene.sideDoors.drive(this.driven, null);
    this.swapFrame = scene.frameLog.total;
    this.host.swap(roomId);
    this.swappedAt = performance.now();
    this.marks.swap = this.swappedAt;
    this.warmed = false;
    const mine = ++this.warmToken;
    void scene.warmRoom().then(() => {
      if (mine === this.warmToken) this.warmed = true;
    });
    this.justSwapped = true;
    const leftBy = this.state.side ?? 'right';
    const arrival = oppositeSide(leftBy);
    const home = { target: new Vector3(), zoom: 1 };
    scene.homePose(home);
    const door = this.doorFocus(arrival);
    this.from = {
      target: door ?? home.target.clone(),
      zoom: Math.min(scene.controls.maxZoom, home.zoom * ZOOM_IN),
    };
    this.to = home;
    this.driven = scene.sideDoors.has(arrival) ? arrival : null;
    scene.setCameraPose(this.from.target, this.from.zoom);
    const callbacks = this.afterSwap.get(roomId);
    this.afterSwap.clear();
    for (const run of callbacks ?? []) run();
  }

  private draw(): void {
    const scene = this.host.scene;
    const f = frameOf(this.state);
    if (this.state.phase === 'arriving' && this.state.t < HOLD_VIEW_BELOW) {
      this.here.target.copy(this.to.target);
      this.here.zoom = Math.max(scene.controls.minZoom, this.to.zoom * WIDE_VIEW);
    } else lerpPose(this.from, this.to, f.camera, this.here);
    scene.setCameraPose(this.here.target, this.here.zoom);
    if (this.driven) scene.sideDoors.drive(this.driven, f.doorOpen);
    this.drawIris(f.cover);
  }

  private drawIris(cover: number): void {
    const scene = this.host.scene;
    let css: string;
    if (cover <= 0.001) css = 'none';
    else if (cover >= 0.999) css = 'solid';
    else {
      const w = scene.viewWidth;
      const h = scene.viewHeight;
      // the iris closes on the door in use (the middle of the screen when there is none)
      let x = w / 2;
      let y = h / 2;
      if (this.driven && scene.sideDoors.focusPoint(this.driven, this.tmp)) {
        scene.project(this.tmp, this.at);
        x = this.at.x;
        y = this.at.y;
      }
      const far = Math.hypot(Math.max(x, w - x), Math.max(y, h - y)) + IRIS_FEATHER;
      const r = far * (1 - cover) ** 1.35;
      css = `radial-gradient(circle at ${x.toFixed(0)}px ${y.toFixed(0)}px, transparent ${r.toFixed(0)}px, ${IRIS_COLOUR} ${(r + IRIS_FEATHER).toFixed(0)}px)`;
    }
    if (css === this.lastIris) return;
    this.lastIris = css;
    if (css === 'none') this.iris.style.display = 'none';
    else {
      this.iris.style.display = 'block';
      this.iris.style.background = css === 'solid' ? IRIS_COLOUR : css;
    }
  }

  private finish(): void {
    const scene = this.host.scene;
    this.marks.done = performance.now();
    if (this.watchdog !== null) clearTimeout(this.watchdog);
    this.watchdog = null;
    if (this.driven) scene.sideDoors.drive(this.driven, null);
    this.driven = null;
    this.posed = false;
    this.afterSwap.clear();
    this.lastIris = 'none';
    this.iris.style.display = 'none';
    scene.resetView(true);
    this.resolveWaiters();
    scene.wake();
  }

  private resolveWaiters(): void {
    const waiting = this.waiters;
    this.waiters = [];
    for (const resolve of waiting) resolve();
  }
}
