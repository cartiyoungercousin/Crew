// The preview in the "Add character" card

import {
  AmbientLight,
  DirectionalLight,
  Group,
  HemisphereLight,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { CharacterDef } from '@shared/character';
import { AnimationPlayer } from '../animationPlayer';
import type { CharacterAnimator } from '../animator';
import type { CharacterRig } from '../CharacterRig';
import { DEFAULT_ANIMATIONS, resolveAnimations } from '../defaults';
import { faceFor } from '../expressions';
import type { RigClips } from '../clipLibrary';
import { reachWith, type ArmChain } from '../reachIk';
import type { CharacterRegistry } from '../registry';
import { measureRig } from '../rigMetrics';
import { REACH_GOALS, SEAT_PULL_BACK, seatedLegYaw } from '../seatFit';
import { buildDesk, SPOT, type DeskHandle } from '../../scene/furniture';
import { DESK_TOP_Y } from '../../scene/deskLayout';
import { DESK_SEAT_LOCAL } from '../../scene/layout';

export type PreviewView = 'idle' | 'walk' | 'desk';

const SEAT_YAW = -Math.PI / 2;
const STAND_YAW = 0.55;
/** How fast it walks in place (office units per second), so the legs keep the pace of the real walk */
const WALK_SPEED = 0.55;
const WALK_PHASE_PER_UNIT = 8;
const CAMERA_EASE_SECONDS = 0.45;

interface CameraPose {
  position: Vector3;
  target: Vector3;
}

const _anchor = new Vector3();
const _reach = new Vector3();
const _pole = new Vector3();
const _fwd = new Vector3();
const _lat = new Vector3();

const ease = (t: number): number => t * t * (3 - 2 * t);

export class CustomPreview {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(26, 1, 0.1, 30);
  private readonly holder = new Group();
  private rig: CharacterRig | null = null;
  private def: CharacterDef | null = null;
  private baseY = 0;
  private player: CharacterAnimator | null = null;
  private clips: RigClips | null = null;
  private desk: DeskHandle | null = null;
  private view: PreviewView = 'idle';
  private raf = 0;
  private last = 0;
  private time = 0;
  private generation = 0;
  private disposed = false;
  private from: CameraPose | null = null;
  private to: CameraPose = { position: new Vector3(0, 1, 3.6), target: new Vector3(0, 0.66, 0) };
  private blend = 1;
  private reach = 0;
  private armChains: { left: ArmChain | null; right: ArmChain | null } | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly registry: CharacterRegistry,
  ) {
    this.renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
    this.renderer.setClearColor(0x000000, 0);
    this.scene.add(new HemisphereLight(0xfff4e0, 0x8a7a6a, 1.25), new AmbientLight(0xffffff, 0.45));
    const sun = new DirectionalLight(0xffffff, 1.35);
    sun.position.set(3, 5, 4);
    this.scene.add(sun, this.holder);
    this.resize();
  }

  /** Match the canvas to the size it is shown at (called when the layout changes) */
  resize(): void {
    const w = Math.max(1, this.canvas.clientWidth);
    const h = Math.max(1, this.canvas.clientHeight);
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Load (or reload) a character into the view. Resolves to false when it cannot be loaded. */
  async show(characterId: string): Promise<boolean> {
    const generation = ++this.generation;
    await this.registry.clips.load();
    const loaded = await this.registry.loadRig(characterId, {
      maxTextureSize: 1024,
      detailTextureSize: 512,
    });
    if (this.disposed || generation !== this.generation) {
      loaded?.rig.dispose();
      return false;
    }
    if (!loaded) return false;
    this.removeRig();
    const rig = loaded.rig;
    this.rig = rig;
    this.def = this.registry.get(characterId)?.def ?? null;
    this.baseY = rig.root.position.y;
    this.holder.add(rig.root);
    rig.setSpringsActive?.(true);
    this.player = rig.createAnimator?.() ?? new AnimationPlayer(rig);
    this.clips = rig.createAnimator ? null : this.registry.clips.forRig(rig);
    const clips = this.clips;
    this.player.setClipResolver(clips ? (name) => clips.clip(name) : null);
    const metrics = measureRig(rig);
    this.player.params.sitDrop = metrics.sitDrop;
    this.armChains = null;
    this.reach = 0;
    this.fit = 1;
    this.holder.scale.setScalar(1);
    this.holder.rotation.y = 0;
    this.applyView(this.view, true);
    // compile every shader (the character's and the desk's) off the main thread before the first
    // frame
    this.ensureDesk().group.visible = this.view === 'desk';
    try {
      await this.renderer.compileAsync(this.scene, this.camera);
    } catch {
      // a driver without parallel compile just compiles on the first frame
    }
    if (this.disposed || generation !== this.generation) return false;
    this.start();
    return true;
  }

  turnNow(): void {
    this.holder.rotation.y += Math.PI;
  }

  setRelativeScale(k: number): void {
    const scale = Math.min(3, Math.max(0.2, k));
    this.holder.scale.setScalar(scale);
    // A taller character still fits the picture
    const fit = Math.max(1, scale) ** 0.8;
    if (fit !== this.fit) {
      this.fit = fit;
      this.frame(this.view, false);
    }
  }

  private fit = 1;

  get currentView(): PreviewView {
    return this.view;
  }

  setView(view: PreviewView): void {
    if (view === this.view) return;
    this.view = view;
    this.applyView(view, false);
  }

  private removeRig(): void {
    if (this.rig) {
      this.rig.root.removeFromParent();
      this.rig.dispose();
    }
    this.rig = null;
    this.player = null;
    this.clips = null;
  }

  private defRef(state: 'walk' | 'idle' | 'type'): string | null {
    const pool = this.def
      ? resolveAnimations(this.def.animations)[state]
      : DEFAULT_ANIMATIONS[state];
    // the first ref this rig can actually play
    for (const choice of pool) if (this.canPlay(choice.ref)) return choice.ref;
    return null;
  }

  private canPlay(ref: string): boolean {
    const rig = this.rig;
    if (!rig) return false;
    if (rig.describeRef) return rig.describeRef(ref) !== null;
    if (ref.startsWith('proc:')) return true;
    return this.clips?.clip(ref.slice(5)) != null;
  }

  private ensureDesk(): DeskHandle {
    if (!this.desk) {
      const desk = buildDesk(null, 0);
      desk.group.position.set(-DESK_SEAT_LOCAL.x, 0, -DESK_SEAT_LOCAL.z);
      desk.group.visible = false;
      this.scene.add(desk.group);
      this.desk = desk;
    }
    return this.desk;
  }

  private applyView(view: PreviewView, instant: boolean): void {
    const rig = this.rig;
    const player = this.player;
    if (!rig || !player) return;
    const animal = !!rig.createAnimator;
    const seated = view === 'desk';
    player.params.seated = seated;
    player.layers.seat.weight = seated ? 1 : 0;
    player.layers.seat.legYaw = seated ? seatedLegYaw(SEAT_YAW) : 0;
    rig.setSeated?.(seated);
    rig.setFace?.(faceFor(seated ? 'type' : 'idle'));
    const desk = this.ensureDesk();
    desk.group.visible = seated;
    if (seated) desk.chair.setSeatHeight(measureRig(rig).seatY);
    const ref =
      view === 'desk'
        ? (this.defRef('type') ?? (animal ? 'proc:animal.type' : 'proc:type.fast'))
        : view === 'walk'
          ? (this.defRef('walk') ?? (animal ? 'proc:animal.gait' : 'proc:locomotion.walk'))
          : animal
            ? (this.defRef('idle')?.replace(/^proc:animal\.sit.*/, 'proc:animal.stand') ??
              'proc:animal.stand')
            : this.canPlay('clip:Idle_Loop')
              ? 'clip:Idle_Loop'
              : 'proc:idle.rest';
    player.play(ref, 0, instant ? 0 : 0.3);
    this.frame(view, instant);
  }

  private frame(view: PreviewView, instant: boolean): void {
    const rig = this.rig;
    if (!rig) return;
    // the size of the character against the standard (a person taller than standard backs the
    // camera off
    const k = Math.min(1.8, Math.max(0.3, rig.height / 1.4375)) * this.fit;
    const room = rig.createAnimator ? 1.3 : 1;
    const pose: CameraPose =
      view === 'desk'
        ? {
            // from the front, left and above
            position: new Vector3(-1.75, 1.9, 2.55).multiplyScalar(
              rig.createAnimator ? 1.3 : (0.7 + 0.3 * k) * Math.max(1, k),
            ),
            target: rig.createAnimator
              ? new Vector3(-0.25, 0.85, -0.2)
              : new Vector3(-0.3, 0.72 * (0.7 + 0.3 * k), 0.05),
          }
        : (() => {
            const y = 0.7 * Math.min(k, 1.6) + (k < 1 ? 0.02 : 0);
            const dist = 4.0 * k * room;
            return {
              position: new Vector3(0, y + 0.29 * (dist / 4.0), dist),
              target: new Vector3(0, y, 0),
            };
          })();
    if (instant || !this.from) {
      this.to = pose;
      this.from = null;
      this.blend = 1;
    } else {
      this.from = { position: this.camera.position.clone(), target: this.currentTarget.clone() };
      this.to = pose;
      this.blend = 0;
    }
    this.place();
  }

  private readonly currentTarget = new Vector3(0, 0.66, 0);

  private place(): void {
    const t = ease(Math.min(1, this.blend));
    const from = this.from;
    if (from) {
      this.camera.position.lerpVectors(from.position, this.to.position, t);
      this.currentTarget.lerpVectors(from.target, this.to.target, t);
    } else {
      this.camera.position.copy(this.to.position);
      this.currentTarget.copy(this.to.target);
    }
    this.camera.lookAt(this.currentTarget);
  }

  private start(): void {
    if (this.raf) return;
    this.last = performance.now();
    const tick = (now: number): void => {
      this.raf = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      this.step(dt);
      this.renderer.render(this.scene, this.camera);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private step(dt: number): void {
    const rig = this.rig;
    const player = this.player;
    if (!rig || !player) return;
    this.time += dt;
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / CAMERA_EASE_SECONDS);
      this.place();
    }
    const seated = this.view === 'desk';
    if (this.view === 'walk') player.params.walkPhase += WALK_SPEED * WALK_PHASE_PER_UNIT * dt;
    // the placement of the rig: on the floor, or at the seat (an animal hops up beside its laptop
    // or onto the chair)
    const seat = rig.seat;
    const back = seated && !seat ? SEAT_PULL_BACK : 0;
    const yaw = seated ? SEAT_YAW : STAND_YAW;
    const sy = Math.sin(yaw);
    const cy = Math.cos(yaw);
    let px = -sy * back;
    let pz = -cy * back;
    let py = 0;
    if (seated && seat) {
      px += sy * seat.forward + cy * seat.side;
      pz += cy * seat.forward - sy * seat.side;
      py += seat.lift;
    }
    rig.root.position.set(px, this.baseY + py, pz);
    rig.root.rotation.set(0, yaw, 0);
    if (this.desk) {
      const onChair = seated && (!seat || seat.mode === 'chair');
      this.desk.chair.update(dt, !onChair, onChair ? yaw : null, back);
    }
    player.update(dt);
    this.applyReach(dt, seated && !rig.createAnimator, yaw);
    rig.update(dt);
  }

  private applyReach(dt: number, want: boolean, yaw: number): void {
    const rig = this.rig;
    const desk = this.desk;
    if (!rig || !desk) return;
    const target = want && rig.boneRoot ? 1 : 0;
    this.reach += (target - this.reach) * Math.min(1, dt * 7);
    if (Math.abs(target - this.reach) < 0.004) this.reach = target;
    if (this.reach < 0.01) return;
    if (!this.armChains) {
      const chain = (side: 'left' | 'right'): ArmChain | null => {
        const upper = rig.getBone(`${side}UpperArm`);
        const lower = rig.getBone(`${side}LowerArm`);
        const hand = rig.getBone(`${side}Hand`);
        return upper && lower && hand ? { upper, lower, hand } : null;
      };
      this.armChains = { left: chain('left'), right: chain('right') };
    }
    const k = rig.height / 1.625;
    _fwd.set(Math.sin(yaw), 0, Math.cos(yaw));
    _lat.set(Math.cos(yaw), 0, -Math.sin(yaw));
    this.holder.updateMatrixWorld(true);
    for (const side of ['left', 'right'] as const) {
      const goal = REACH_GOALS.type[side];
      const arm = this.armChains[side];
      if (!goal || !arm) continue;
      _anchor.set(SPOT.keyboard.x, DESK_TOP_Y + 0.016, SPOT.keyboard.z);
      desk.group.localToWorld(_anchor);
      const tap = Math.max(0, Math.sin(this.time * 14 + (side === 'left' ? 0 : 2.4))) * 0.012;
      _reach
        .copy(_anchor)
        .addScaledVector(_lat, goal.lateral * k)
        .addScaledVector(_fwd, goal.forward * k);
      _reach.y += (goal.lift - tap) * k;
      _pole
        .set(0, -1, 0)
        .addScaledVector(_lat, side === 'left' ? 0.45 : -0.45)
        .addScaledVector(_fwd, -0.3);
      reachWith(arm, _reach, _pole, this.reach);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.generation++;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.removeRig();
    this.desk?.dispose();
    this.desk = null;
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
