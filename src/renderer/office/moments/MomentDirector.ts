// The lifecycle moments of the office

import { Vector3, type Object3D } from 'three';
import type { AgentState, VisualState } from '@shared/agent';
import type { AnimState } from '@shared/character';
import type { Crowd } from '../scene/crowd';
import type { SpotAllocator } from '../scene/spots';
import type { Placement } from '../scene/deskLayout';
import { DESK_TOP_Y } from '../scene/deskLayout';
import type { UnpackItem } from '../scene/furniture';
import { CAMERA_FACING_YAW } from '../scene/layout';
import { DOOR_SPOT } from '../character/entrance';
import {
  ArrivalLedger,
  BEAT_LIDS,
  BEAT_MONITOR,
  BEAT_NAMEPLATE,
  BEAT_TOUCH,
  BEAT_WELCOME,
  DepartureScript,
  GLANCE_SECONDS,
  GLANCE_STAGGER,
  HireScript,
  MomentBudget,
  carryStyleFor,
  departureSpec,
  hireSpec,
  pickGlancers,
  popScale,
  propScaleFor,
  usesArms,
  type CarryStyle,
  type GlanceCandidate,
} from './momentPlan';
import { FLAPS_CARRIED, FLAPS_OPEN, MomentKit, type Bindle, type CarryBox } from './momentProps';

export interface MomentDesk {
  readonly group: Object3D;
  setPacked(packed: boolean): void;
  unpack(item: UnpackItem, instant?: boolean): void;
}

// What a moment needs of a character (CharacterActor has it; the tests use fakes).
export interface MomentActor {
  readonly agentId: string;
  readonly isShown: boolean;
  readonly walkingIn: boolean;
  readonly moving: boolean;
  readonly taskActive: boolean;
  readonly isAnimal: boolean;
  readonly rigHeight: number;
  readonly handoffStyle: string | null;
  readonly facingYaw: number;
  readonly headWorld: Vector3;
  readonly displayedVisual: VisualState;
  readonly deskHandle: MomentDesk;
  strollIn: boolean;
  hasCarryPoint(style: string | null): boolean;
  floor(out: { x: number; z: number; yaw: number }): void;
  boxAnchor(out: Vector3): Vector3;
  carryAnchor(out: Vector3): Vector3;
  shoulderAnchor(out: Vector3): Vector3;
  backAnchor(out: Vector3): Vector3;
  setCarrying(on: boolean): void;
  glanceAt(point: { x: number; y: number; z: number }, seconds: number): void;
  nod(): void;
  cue(state: AnimState, seconds: number): void;
}

export interface GhostActor extends MomentActor {
  readonly isRetired: boolean;
  readonly crowd: Crowd;
  retire(ghostId: string): void;
  rejoin(crowd: Crowd, spots: SpotAllocator): void;
  taskGoTo(target: Placement, brisk?: boolean, stroll?: boolean): void;
  taskFace(yaw: number | null): void;
  setMomentPose(scale: number, dx?: number, dz?: number): void;
  update(dt: number): void;
  dispose(): void;
}

export interface MomentEnv {
  /** Scene root: the props are added here */
  parent: Object3D;
  actor(agentId: string): MomentActor | null;
  actors(): Iterable<MomentActor>;
  door(): { x: number; w: number };
  reducedMotion(): boolean;
  // Focus mode: the moments stay, without the confetti and the glances.
  focus(): boolean;
  // Something owns the stage (the new-project intro, the camera's trip through a door): no moment
  // starts
  stageBusy(): boolean;
  inIntro(agentId: string): boolean;
  sound?(event: string, gain: number): void;
  nowMs(): number;
}

// A removal counts as "just removed" (worth a departure) for this long after the store said so.
const REMOVAL_FRESH_MS = 3000;
const HIRE_PENDING_MS = 30_000;
const FIRST_TASK_WINDOW_MS = 30 * 60_000;
/** The same sound plays at most this often (a bulk change is not a cascade) */
const SOUND_GAP_MS = 350;
const AT_DOOR = 0.45;
/** A box carried out rides on the right shoulder */
const BOX_SHOULDER_OUT = 0.11;
const BOX_SHOULDER_UP = 0.1;
const BUNDLE_ON_BACK_UP = 0.06;
const BOX_ON_DESK = { x: 0.62, z: 2.82 } as const;
const FLAP_SECONDS = 0.28;

const _v = new Vector3();
const _w = new Vector3();
const _floor = { x: 0, z: 0, yaw: 0 };

type Prop = { kind: 'box'; box: CarryBox } | { kind: 'bindle'; bindle: Bindle };

interface HireMoment {
  id: string;
  kind: 'hire' | 'move';
  actor: MomentActor;
  desk: MomentDesk;
  script: HireScript;
  style: CarryStyle;
  prop: Prop | null;
  scale: number;
  /** Where the prop was when it was set down, and the seconds its flaps have been opening */
  from: Vector3;
  flapT: number;
}

interface Ghost {
  id: string;
  actor: GhostActor;
  script: DepartureScript;
  style: CarryStyle;
  prop: Prop | null;
  scale: number;
  joined: boolean;
  walkT: number;
}

interface PendingGlance {
  actor: MomentActor;
  at: number;
  point: Vector3;
  nod: boolean;
}

export interface PropView {
  kind: 'box' | 'bindle';
  visible: boolean;
  at: [number, number, number];
  scale: number;
}

export class MomentDirector {
  private readonly budget = new MomentBudget();
  private readonly kit: MomentKit;
  private readonly pendingHires = new Map<string, { kind: 'hire' | 'move'; at: number }>();
  private readonly hires = new Map<string, HireMoment>();
  private readonly ghosts: Ghost[] = [];
  private readonly removedAt = new Map<string, number>();
  private readonly firstTask = new Map<string, { at: number; visual: VisualState }>();
  private readonly glances: PendingGlance[] = [];
  private readonly lastSound = new Map<string, number>();
  // Agents carrying their box out to another room (carryOut).
  private readonly carriers = new Map<
    string,
    { actor: MomentActor; style: CarryStyle; prop: Prop; scale: number; t: number }
  >();
  private clock = 0;
  private ghostSeq = 0;
  private disposed = false;

  private readonly ledger = new ArrivalLedger();

  constructor(private readonly env: MomentEnv) {
    this.kit = new MomentKit(env.parent);
  }

  start(restored: Iterable<string>): void {
    this.ledger.seed(restored, this.env.nowMs());
  }

  /** Every agent the office hears about (on every event) */
  observe(agent: AgentState): void {
    if (this.disposed) return;
    const id = agent.config.id;
    const now = this.env.nowMs();
    const kind = this.ledger.observe(id, now, {
      foreign: !!agent.config.helper,
      scanned: agent.config.external?.seen === 'transcript',
    });
    if (kind === 'hire') this.pendingHires.set(id, { kind: 'hire', at: now });
    const first = this.firstTask.get(id);
    if (first) {
      if (now - first.at > FIRST_TASK_WINDOW_MS) this.firstTask.delete(id);
      else if (agent.visual === 'done' && first.visual !== 'done') {
        this.firstTask.delete(id);
        this.firstTaskPuff(id);
      } else first.visual = agent.visual;
    }
  }

  noteRemoved(id: string): void {
    if (this.disposed) return;
    const now = this.env.nowMs();
    this.ledger.noteDeparted(id, now);
    this.pendingHires.delete(id);
    this.firstTask.delete(id);
    this.removedAt.set(id, now);
    for (const [other, at] of this.removedAt) if (now - at > REMOVAL_FRESH_MS) this.removedAt.delete(other);
  }

  /** an agent that moved here from the room next door is about to come in through the side door */
  noteArrivingByDoor(id: string): void {
    if (this.disposed) return;
    this.pendingHires.set(id, { kind: 'move', at: this.env.nowMs() });
  }

  carryOut(id: string): void {
    if (this.disposed || this.env.reducedMotion() || this.carriers.has(id)) return;
    const actor = this.env.actor(id);
    if (!actor || !actor.isShown) return;
    const style = this.styleOf(actor);
    const prop = this.takeProp(style);
    if (!prop) return;
    this.carriers.set(id, { actor, style, prop, scale: propScaleFor(actor.rigHeight, style), t: 0 });
    this.play('handoffPaper', 0.35);
  }

  // The move did not happen: the box goes away (the character walks back to its desk).
  cancelCarry(id: string): void {
    const c = this.carriers.get(id);
    if (!c) return;
    this.carriers.delete(id);
    this.giveProp(c.prop);
    c.actor.setCarrying(false);
  }

  actorCreated(id: string): void {
    for (const ghost of this.ghosts) if (ghost.id === id) ghost.script.hurry();
  }

  takeDeparture(actor: GhostActor): boolean {
    if (this.disposed) return false;
    const id = actor.agentId;
    const now = this.env.nowMs();
    this.abortHire(id);
    const removed = this.removedAt.get(id);
    if (removed === undefined || now - removed > REMOVAL_FRESH_MS) return false;
    this.removedAt.delete(id);
    if (this.ledger.settling(now) || !actor.isShown || this.env.stageBusy()) return false;
    const admission = this.budget.admitDeparture(now, this.ghosts.length, this.env.reducedMotion());
    if (admission.mode === 'plain') return false;
    actor.retire(`departing:${id}:${++this.ghostSeq}`);
    actor.setCarrying(false);
    const style = this.styleOf(actor);
    this.ghosts.push({
      id,
      actor,
      script: new DepartureScript(departureSpec(admission.mode, admission.delay)),
      style,
      prop: null,
      scale: propScaleFor(actor.rigHeight, style),
      joined: false,
      walkT: 0,
    });
    return true;
  }

  attach(crowd: Crowd, spots: SpotAllocator): void {
    if (this.disposed) return;
    for (const ghost of this.ghosts) {
      if (ghost.joined && ghost.actor.crowd === crowd) continue;
      ghost.actor.rejoin(crowd, spots);
      ghost.joined = true;
    }
    this.startHires();
  }

  // Another room is shown (or the office is rebuilt from scratch)
  roomChanged(): void {
    for (const ghost of this.ghosts) this.endGhost(ghost);
    this.ghosts.length = 0;
    for (const id of [...this.hires.keys()]) this.abortHire(id);
    for (const id of [...this.carriers.keys()]) this.cancelCarry(id);
    this.removedAt.clear();
    this.glances.length = 0;
    this.kit.reset();
  }

  get active(): boolean {
    return (
      this.ghosts.length > 0 ||
      this.hires.size > 0 ||
      this.carriers.size > 0 ||
      this.glances.length > 0 ||
      this.kit.animating
    );
  }

  describe(): {
    hires: { id: string; kind: string; phase: string; style: CarryStyle; prop: PropView | null }[];
    ghosts: {
      id: string;
      phase: string;
      style: CarryStyle;
      head: [number, number, number];
      prop: PropView | null;
    }[];
    pending: string[];
    pooled: { boxes: number; bindles: number; puffs: number };
  } {
    const view = (prop: Prop | null): PropView | null => {
      if (!prop) return null;
      const root = this.propRoot(prop);
      const p = root.position;
      return {
        kind: prop.kind,
        visible: root.visible,
        at: [p.x, p.y, p.z],
        scale: root.scale.x,
      };
    };
    return {
      hires: [...this.hires.values()].map((h) => ({
        id: h.id,
        kind: h.kind,
        phase: h.script.phase,
        style: h.style,
        prop: view(h.prop),
      })),
      ghosts: this.ghosts.map((g) => {
        const head = g.actor.headWorld;
        return {
          id: g.id,
          phase: g.script.phase,
          style: g.style,
          head: [head.x, head.y, head.z] as [number, number, number],
          prop: view(g.prop),
        };
      }),
      pending: [...this.pendingHires.keys()],
      pooled: this.kit.pooled,
    };
  }

  /** once per frame, after the crowd stepped and the actors updated */
  update(dt: number): void {
    if (this.disposed) return;
    this.clock += dt;
    const reduced = this.env.reducedMotion();
    for (const moment of [...this.hires.values()]) this.stepHire(moment, dt);
    for (let i = this.ghosts.length - 1; i >= 0; i--) {
      const ghost = this.ghosts[i]!;
      if (this.stepGhost(ghost, dt)) {
        this.endGhost(ghost);
        this.ghosts.splice(i, 1);
      }
    }
    for (const [id, c] of this.carriers) {
      if (this.env.actor(id) !== c.actor || !c.actor.isShown) {
        this.cancelCarry(id);
        continue;
      }
      c.t += dt;
      if (usesArms(c.style)) c.actor.setCarrying(true);
      this.placeCarried(c.prop, c.actor, c.style, c.scale, popScale(Math.min(1, c.t / 0.35)));
    }
    for (let i = this.glances.length - 1; i >= 0; i--) {
      const g = this.glances[i]!;
      if (this.clock < g.at) continue;
      this.glances.splice(i, 1);
      g.actor.glanceAt(g.point, GLANCE_SECONDS);
      if (g.nod) g.actor.nod();
    }
    this.kit.update(dt, reduced);
  }

  dispose(): void {
    if (this.disposed) return;
    this.roomChanged();
    this.pendingHires.clear();
    this.disposed = true;
    this.kit.dispose();
  }

  private startHires(): void {
    if (this.pendingHires.size === 0) return;
    const now = this.env.nowMs();
    for (const [id, pending] of [...this.pendingHires]) {
      if (now - pending.at > HIRE_PENDING_MS || this.env.inIntro(id)) {
        this.pendingHires.delete(id);
        continue;
      }
      const actor = this.env.actor(id);
      if (!actor || this.env.stageBusy()) continue;
      this.pendingHires.delete(id);
      // already standing in the room (shown some other way): nothing to greet
      if (actor.isShown && !actor.walkingIn) continue;
      const admission = this.budget.admitHire(now, this.hires.size, this.env.reducedMotion());
      if (admission.mode === 'plain') continue;
      const spec = hireSpec(admission.mode, pending.kind);
      const desk = actor.deskHandle;
      desk.setPacked(true);
      actor.strollIn = spec.carry;
      this.hires.set(id, {
        id,
        kind: pending.kind,
        actor,
        desk,
        script: new HireScript(spec),
        style: 'none',
        prop: null,
        scale: 1,
        from: new Vector3(),
        flapT: -1,
      });
    }
  }

  private stepHire(m: HireMoment, dt: number): void {
    // the character went (removed, the room changed) or was replaced
    if (
      this.env.actor(m.id) !== m.actor ||
      (m.script.phase === 'waiting' && this.env.inIntro(m.id))
    ) {
      this.abortHire(m.id);
      return;
    }
    const actor = m.actor;
    const out = m.script.step(dt, { shown: actor.isShown, walkingIn: actor.walkingIn });
    const spec = m.script.spec;
    if (out.entered === 'carryIn') {
      m.style = this.styleOf(actor);
      m.scale = propScaleFor(actor.rigHeight, m.style);
      if (spec.carry) m.prop = this.takeProp(m.style);
      if (m.kind === 'hire') {
        const door = this.env.door();
        this.kit.door.place(door.x, door.w);
        this.kit.door.open(1.5);
      }
    }
    if (m.script.phase === 'carryIn') {
      // re-asserted every frame: a room rebuild (setEnv) drops the arms
      if (m.prop && usesArms(m.style)) actor.setCarrying(true);
      this.placeCarried(m.prop, actor, m.style, m.scale, 1);
    }
    if (out.entered === 'setDown') {
      actor.setCarrying(false);
      actor.strollIn = false;
      if (m.prop) this.propRoot(m.prop).getWorldPosition(m.from);
    }
    if (m.script.phase === 'setDown' && m.prop) {
      this.deskSpot(m.desk, m.scale, _w);
      const k = out.k * out.k * (3 - 2 * out.k);
      const root = this.propRoot(m.prop);
      root.position.lerpVectors(m.from, _w, k);
      root.position.y += Math.sin(Math.PI * out.k) * 0.12;
      root.rotation.set(0, m.desk.group.rotation.y + Math.PI / 2, 0);
    }
    if (out.entered === 'unpack') {
      actor.setCarrying(false);
      actor.strollIn = false;
      if (m.prop) {
        this.deskSpot(m.desk, m.scale, _w);
        const root = this.propRoot(m.prop);
        root.position.copy(_w);
        root.rotation.set(0, m.desk.group.rotation.y + Math.PI / 2, 0);
      }
    }
    if (out.beats & BEAT_LIDS && m.prop) {
      m.flapT = 0;
      this.play('handoffPaper', 0.45);
    }
    if (m.flapT >= 0 && m.prop?.kind === 'box') {
      m.flapT += dt;
      const k = Math.min(1, m.flapT / FLAP_SECONDS);
      m.prop.box.setFlaps(FLAPS_CARRIED + (FLAPS_OPEN - FLAPS_CARRIED) * popScale(k));
      if (k >= 1) m.flapT = -1;
    }
    if (out.beats & BEAT_NAMEPLATE) m.desk.unpack('nameplate');
    if (out.beats & BEAT_TOUCH) m.desk.unpack('touch');
    if (out.beats & BEAT_MONITOR) m.desk.unpack('monitor');
    if (out.beats & BEAT_WELCOME) this.welcome(actor);
    if (m.script.phase === 'fold' && m.prop) {
      const k = out.k;
      if (m.prop.kind === 'box') m.prop.box.setFlaps(FLAPS_OPEN * (1 - k));
      this.propRoot(m.prop).scale.setScalar(m.scale * Math.max(0.001, 1 - k * k));
    }
    // an aborted script (popped in instead of walking in, never came): the desk is simply there,
    // unpacked
    if (m.script.phase === 'done') {
      if (out.aborted) this.abortHire(m.id);
      else this.finishHire(m);
    }
  }

  private welcome(actor: MomentActor): void {
    this.play('subagentPop', 0.5);
    if (this.env.focus() || this.env.reducedMotion()) return;
    const head = actor.headWorld;
    this.kit.confetti(head.x, head.y + 0.28, head.z);
    this.glanceAt(actor, _v.copy(head));
  }

  private firstTaskPuff(id: string): void {
    if (this.env.focus() || this.env.reducedMotion()) return;
    const actor = this.env.actor(id);
    if (!actor || !actor.isShown) return;
    const head = actor.headWorld;
    this.kit.confetti(head.x, head.y + 0.3, head.z);
  }

  private finishHire(m: HireMoment): void {
    this.hires.delete(m.id);
    if (m.prop) this.giveProp(m.prop);
    m.prop = null;
    m.actor.setCarrying(false);
    m.actor.strollIn = false;
    if (m.kind === 'hire') this.firstTask.set(m.id, { at: this.env.nowMs(), visual: 'idle' });
  }

  private abortHire(id: string): void {
    const m = this.hires.get(id);
    this.pendingHires.delete(id);
    if (!m) return;
    m.script.abort();
    this.hires.delete(id);
    if (m.prop) this.giveProp(m.prop);
    m.prop = null;
    m.desk.setPacked(false);
    m.actor.setCarrying(false);
    m.actor.strollIn = false;
  }

  private stepGhost(g: Ghost, dt: number): boolean {
    if (!g.joined) return false; // retired during this sync, joins the crowd at the end of it
    const actor = g.actor;
    actor.update(dt);
    actor.floor(_floor);
    const atDoor = Math.hypot(_floor.x - DOOR_SPOT.x, _floor.z - DOOR_SPOT.z) < AT_DOOR;
    // the walk ended short of the door (somebody in the way, no route): it leaves from where it
    // stands
    if (g.script.phase === 'walk') g.walkT += dt;
    const stalled = g.script.phase === 'walk' && g.walkT > 0.5 && !actor.moving;
    const out = g.script.step(dt, { atDoor: atDoor || stalled });
    const spec = g.script.spec;
    switch (out.entered) {
      case 'wave':
        actor.taskFace(CAMERA_FACING_YAW);
        actor.cue('wave', spec.wave);
        if (!this.env.focus()) this.glanceAt(actor, _v.copy(actor.headWorld));
        break;
      case 'pickUp':
        actor.taskFace(null);
        g.prop = this.takeProp(g.style);
        // an animal heading out wears its bundle on its back (readable from behind); see
        // placeCarried
        if (g.prop?.kind === 'bindle') g.prop.bindle.setOnBack(true);
        this.play('handoffPaper', 0.4);
        break;
      case 'walk':
        actor.taskGoTo(DOOR_SPOT, false, true);
        break;
      case 'out': {
        actor.taskFace(Math.PI); // the door is in the wall behind the door spot
        const door = this.env.door();
        this.kit.door.place(door.x, door.w);
        this.kit.door.open(spec.out + 0.35);
        break;
      }
    }
    // A box goes out on the shoulder, not held in front
    actor.setMomentPose(out.scale, 0, out.phase === 'out' ? -out.step : 0);
    if (g.prop)
      this.placeCarried(g.prop, actor, g.style, g.scale * out.scale, popScale(out.box), true);
    return out.phase === 'done';
  }

  private endGhost(g: Ghost): void {
    if (g.prop) this.giveProp(g.prop);
    g.prop = null;
    g.actor.dispose();
  }

  private glanceAt(subject: MomentActor, point: Vector3): void {
    if (this.env.reducedMotion()) return;
    subject.floor(_floor);
    const candidates: GlanceCandidate[] = [];
    const byId = new Map<string, MomentActor>();
    const busy = new Set<string>([...this.hires.keys()]);
    for (const a of this.env.actors()) {
      if (a === subject) continue;
      const at = { x: 0, z: 0, yaw: 0 };
      a.floor(at);
      byId.set(a.agentId, a);
      candidates.push({
        id: a.agentId,
        x: at.x,
        z: at.z,
        free:
          a.isShown &&
          !a.moving &&
          !a.walkingIn &&
          !a.taskActive &&
          a.displayedVisual !== 'needs_approval' &&
          !busy.has(a.agentId),
      });
    }
    pickGlancers(_floor, candidates, subject.agentId).forEach((id, i) => {
      const actor = byId.get(id);
      if (!actor) return;
      this.glances.push({
        actor,
        at: this.clock + i * GLANCE_STAGGER,
        point: point.clone(),
        nod: i === 0,
      });
    });
  }

  private styleOf(actor: MomentActor): CarryStyle {
    const handoff = actor.handoffStyle;
    return carryStyleFor({
      animal: actor.isAnimal,
      handoffStyle: handoff,
      hasCarryPoint: actor.hasCarryPoint(handoff),
    });
  }

  private takeProp(style: CarryStyle): Prop | null {
    if (style === 'none') return null;
    if (style === 'bindleMouth' || style === 'bundleBack') {
      const bindle = this.kit.takeBindle();
      bindle.setOnBack(style === 'bundleBack');
      return { kind: 'bindle', bindle };
    }
    return { kind: 'box', box: this.kit.takeBox() };
  }

  private giveProp(prop: Prop): void {
    if (prop.kind === 'box') this.kit.giveBox(prop.box);
    else this.kit.giveBindle(prop.bindle);
  }

  private propRoot(prop: Prop): Object3D {
    return prop.kind === 'box' ? prop.box.group : prop.bindle.group;
  }

  private placeCarried(
    prop: Prop | null,
    actor: MomentActor,
    style: CarryStyle,
    size: number,
    grow: number,
    leaving = false,
  ): void {
    if (!prop) return;
    const root = this.propRoot(prop);
    root.visible = actor.isShown && grow > 0.001 && size > 0.001;
    if (!root.visible) return;
    const yaw = actor.facingYaw;
    const s = size * Math.max(0.001, grow);
    let roll = 0;
    switch (style) {
      case 'boxHands':
        if (leaving) {
          // on the right shoulder
          actor.shoulderAnchor(_v);
          _v.x -= Math.cos(yaw) * BOX_SHOULDER_OUT * size;
          _v.z += Math.sin(yaw) * BOX_SHOULDER_OUT * size;
          _v.y += BOX_SHOULDER_UP * size;
          roll = 0.2;
          break;
        }
        actor.boxAnchor(_v);
        // between the hands, a touch forward and down so the fingers hold its sides
        _v.x += Math.sin(yaw) * 0.04 * size;
        _v.z += Math.cos(yaw) * 0.04 * size;
        _v.y -= 0.03 * size;
        break;
      case 'boxHead':
        _v.copy(actor.headWorld);
        _v.y += 0.2 * size;
        break;
      case 'boxFloat':
        actor.carryAnchor(_v);
        _v.y += 0.05 + Math.sin(this.clock * 3) * 0.02;
        break;
      case 'bindleMouth':
        if (leaving) {
          actor.backAnchor(_v);
          _v.y += BUNDLE_ON_BACK_UP * size;
          break;
        }
        actor.carryAnchor(_v);
        break;
      default:
        actor.carryAnchor(_v);
        break;
    }
    root.position.copy(_v);
    root.rotation.set(0, yaw, roll);
    root.scale.setScalar(s);
  }

  // Where the box stands on this desk (world), for a box of this size.
  private deskSpot(desk: MomentDesk, size: number, out: Vector3): Vector3 {
    out.set(BOX_ON_DESK.x, DESK_TOP_Y + 0.085 * size, BOX_ON_DESK.z);
    desk.group.updateWorldMatrix(true, false);
    return desk.group.localToWorld(out);
  }

  private play(event: string, gain: number): void {
    const now = this.env.nowMs();
    const last = this.lastSound.get(event) ?? -Infinity;
    if (now - last < SOUND_GAP_MS) return;
    this.lastSound.set(event, now);
    this.env.sound?.(event, gain);
  }
}
