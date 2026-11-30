// The desk-buddy simulation

import type { AgentStateLite, VisualState } from '@shared/agent';
import type { ReactionKind } from '@shared/animationReactions';
import { playReaction, type ReactOutcome } from '../behaviors/eventReactions';
import { heldScript } from '../behaviors/reactions';
import { updateScheduler } from '../behaviors/scheduler';
import {
  HeatMap,
  KEEP_CLEAR_MARGIN,
  inFloorRanges,
  pickHangout,
  type FloorRange,
} from '../scene/hangout';
import { approach, clamp, phaseDistance, shortestAngle, wrap01 } from '../world/math';
import { stepBody, type Body } from '../world/physics';
import { hashString, mulberry32, rangeOf, type Rng } from '../world/rng';
import { HELPER_SCALE, World } from '../world/world';
import {
  Buddy,
  REST_YAW,
  type BuddySpec,
  type Fx,
  type HandoffJob,
  type Prop,
  type Session,
} from './Buddy';
import { CursorModel } from './cursor';
import { GESTURES, type AttachSlot, type FxKind, type PropKind } from './vocab';

export interface QuietHours {
  enabled: boolean;
  start: number;
  end: number;
}

export interface SimOptions {
  width: number;
  height: number;
  seed?: number;
  // The local time as hours 0..24 (injectable for tests).
  hourOf?: () => number;
  reducedMotion?: boolean;
  quiet?: QuietHours;
}

export interface AgentView {
  visual: VisualState;
  label: string;
  needsApproval: boolean;
  waitingSince: number | null;
}

export const MAX_SUBSTEP = 1 / 30;
export const MAX_CATCH_UP = 1;

const SLOT_OFFSET: Record<AttachSlot, { x: number; y: number }> = {
  handR: { x: 0.28, y: -0.45 },
  handL: { x: -0.28, y: -0.45 },
  hands: { x: 0.3, y: -0.5 },
  head: { x: 0, y: -1.15 },
  lap: { x: 0.25, y: -0.22 },
  back: { x: -0.15, y: -0.6 },
  feet: { x: 0.2, y: -0.05 },
};

const PROP_DEFAULTS = {
  vx: 0,
  vy: 0,
  rot: 0,
  scale: 1,
  alpha: 1,
  t: 0,
  a: 0,
  b: 0,
  color: null,
  flip: 1,
  physics: false,
  ttl: 0,
  dropped: false,
} as const;

export class Simulation {
  world: World;
  readonly rng: Rng;
  readonly seed: number;
  time = 0;
  dt = 1 / 30;

  readonly buddies = new Map<string, Buddy>();
  order: Buddy[] = [];
  readonly props: Prop[] = [];
  readonly fx: Fx[] = [];
  readonly sessions: Session[] = [];
  readonly cursor = new CursorModel();
  readonly heat: HeatMap;
  keepClear: readonly FloorRange[] = [];
  // The foreground window's rectangle (window px), for the "typing zone", or null.
  foreground: { x: number; y: number; width: number; height: number } | null = null;

  reducedMotion: boolean;
  quiet: QuietHours;
  private readonly hourOf: () => number;
  nextSocialAt = 0;
  dragTarget: { x: number; y: number } | null = null;
  releaseVelocity: { vx: number; vy: number } | null = null;
  pendingPokes = new Set<string>();
  private readonly timers: { at: number; fn: () => void }[] = [];

  /** The last time a behaviour was cut short and why (diagnostics) */
  lastInterrupt: { id: string; reason: string; at: number } | null = null;
  /** How many social sessions have ended so far (diagnostics and tests) */
  sessionsEnded = 0;
  private nextPropId = 1;
  private nextSessionId = 1;
  private heatCache: { at: number; values: number[] } | null = null;
  private readonly unison = new Map<string, number>();

  constructor(options: SimOptions) {
    this.world = new World(options.width, options.height);
    this.seed = options.seed ?? 1;
    this.rng = mulberry32(this.seed ^ 0x5bd1e995);
    this.hourOf = options.hourOf ?? (() => new Date().getHours() + new Date().getMinutes() / 60);
    this.reducedMotion = options.reducedMotion ?? false;
    this.quiet = options.quiet ?? { enabled: true, start: 22, end: 7 };
    this.heat = new HeatMap(options.width);
  }

  // The window changed size (a display change): the buddies keep their place along the floor and
  // re-fit.
  resizeWorld(width: number, height: number): void {
    const old = this.world;
    if (old.width === width && old.height === height) return;
    this.world = new World(width, height);
    this.heat.setWidth(width);
    this.heatCache = null;
    for (const b of this.order) {
      b.size = this.world.unit * (b.helper ? HELPER_SCALE : 1);
      b.minX = this.world.minX(b.size * 0.35);
      b.maxX = this.world.maxX(b.size * 0.35);
      b.x = Math.min(b.maxX, (b.x / Math.max(1, old.width)) * width);
      if (b.surface === 'floor') b.y = this.world.floorYFor(b.depth);
      b.workX = null;
    }
  }

  addBuddy(spec: BuddySpec): Buddy {
    const existing = this.buddies.get(spec.id);
    if (existing) return existing;
    const rng = mulberry32(hashString(spec.id) ^ this.seed);
    const size = this.world.unit * (spec.helperOf ? HELPER_SCALE : 1);
    const b = new Buddy(spec, size, rng);
    b.index = this.order.length;
    b.depth = this.depthFor(b.index);
    b.speedMul = this.speedFor(b.index, rng);
    b.rate = b.speedMul;
    b.phaseOffset = rng();
    b.dir = rng() < 0.5 ? 1 : -1;
    b.yaw = b.yawTarget = b.dir * REST_YAW;
    b.minX = this.world.minX(size * 0.35);
    b.maxX = this.world.maxX(size * 0.35);
    // appear somewhere sensible along the floor, spread out, with a random first pick time
    b.x = this.pickSpot(b);
    b.y = this.world.floorYFor(b.depth);
    b.nextPickAt = this.time + rangeOf(rng, 3, 12);
    b.pop = 0;
    b.visualSince = this.time;
    this.buddies.set(spec.id, b);
    this.order.push(b);
    return b;
  }

  removeBuddy(id: string): void {
    const b = this.buddies.get(id);
    if (!b) return;
    this.cleanup(b);
    this.endSessionOf(b);
    this.buddies.delete(id);
    this.order = this.order.filter((o) => o !== b);
    for (const m of this.order) if (m.helperOf === id) m.stateDirty = true;
  }

  private speedFor(index: number, rng: Rng): number {
    // Golden-ratio stratification: successive minis land far apart within 0.9..1.1.
    const base = wrap01(index * 0.618033988749895 + rng() * 0.1);
    return 0.9 + base * 0.2;
  }

  private depthFor(index: number): number {
    return wrap01(index * 0.381966 + 0.13);
  }

  /** The agent's state changed. Work states interrupt play within one tick. */
  setAgent(id: string, view: AgentView): void {
    const b = this.buddies.get(id);
    if (!b) return;
    const changed = b.visual !== view.visual || b.needsApproval !== view.needsApproval;
    b.label = view.label;
    b.waitingSince = view.waitingSince;
    if (changed) {
      b.visual = view.visual;
      b.needsApproval = view.needsApproval;
      b.visualSince = this.time;
      b.stateDirty = true;
    }
  }

  // An agent is calling the user (or the call ended): its mini stands where it is, facing the user,
  // until it ends.
  setRinging(id: string | null): void {
    for (const b of this.order) {
      const ringing = b.id === id;
      if (b.ringing === ringing) continue;
      b.ringing = ringing;
      b.visualSince = this.time;
      b.stateDirty = true;
    }
  }

  setAgentState(agent: AgentStateLite): void {
    const approvals = agent.pendingApprovals;
    const needs = approvals.length > 0 || agent.visual === 'needs_approval';
    const visual: VisualState = approvals.length > 0 ? 'needs_approval' : agent.visual;
    const oldest = approvals.reduce<number | null>(
      (min, a) => (min === null || a.ts < min ? a.ts : min),
      null,
    );
    this.setAgent(agent.config.id, {
      visual,
      label: agent.label,
      needsApproval: needs,
      waitingSince: needs ? oldest : null,
    });
  }

  setCursor(point: { x: number; y: number } | null, idleSeconds: number | null = null): void {
    this.cursor.sample(point, this.time, idleSeconds);
  }

  setForeground(rect: { x: number; y: number; width: number; height: number } | null): void {
    this.foreground = rect;
  }

  setReducedMotion(on: boolean): void {
    this.reducedMotion = on;
  }

  setQuiet(quiet: QuietHours): void {
    this.quiet = quiet;
  }

  isQuiet(): boolean {
    const q = this.quiet;
    if (!q.enabled) return false;
    const h = this.hourOf();
    return q.start === q.end
      ? false
      : q.start < q.end
        ? h >= q.start && h < q.end
        : h >= q.start || h < q.end;
  }

  // Mouse down and drag on a mini: it is held by the collar at (x, y).
  grab(id: string, x: number, y: number): boolean {
    const b = this.buddies.get(id);
    if (!b || b.helper || b.held) return false;
    this.interrupt(b, 'grab');
    this.dragTarget = { x, y };
    this.releaseVelocity = null;
    // (starting a behaviour cleans up first, which clears `held`: set it after)
    this.startBehavior(b, 'reaction', 'held', heldScriptFactory(this, b));
    b.held = true;
    b.surface = 'held';
    b.x = x;
    b.y = y;
    return true;
  }

  dragTo(x: number, y: number): void {
    this.dragTarget = { x, y };
  }

  /** The button came up: with the pointer's velocity (px/s) a toss, slowly a set-down */
  release(vx: number, vy: number): void {
    for (const b of this.order) {
      if (!b.held) continue;
      b.held = false;
      this.releaseVelocity = { vx, vy };
    }
  }

  poke(id: string): void {
    const b = this.buddies.get(id);
    if (!b || b.held) return;
    this.pendingPokes.add(id);
  }

  setBubbleOpen(id: string | null): void {
    for (const b of this.order) b.bubbleOpen = b.id === id;
  }

  requestHandoff(senderId: string, job: HandoffJob): boolean {
    const b = this.buddies.get(senderId);
    if (!b || b.helper || !this.buddies.has(job.receiverId) || senderId === job.receiverId)
      return false;
    if (b.handoffs.some((h) => h.id === job.id) || b.behavior === 'handoff') return false;
    b.handoffs.push(job);
    return true;
  }

  syncSubagents(
    parentId: string,
    list: readonly { id: string; visual: VisualState; label: string; description?: string }[],
    color: string,
  ): void {
    const parent = this.buddies.get(parentId);
    if (!parent) return;
    const seen = new Set<string>();
    for (const info of list) {
      const id = `sub:${parentId}:${info.id}`;
      seen.add(id);
      let helper = this.buddies.get(id);
      if (!helper) {
        helper = this.addBuddy({ id, name: 'helper', color, helperOf: parentId });
        helper.x = parent.x;
        helper.y = this.world.floorYFor(helper.depth);
      }
      if (helper.visual !== info.visual) {
        helper.visual = info.visual;
        helper.visualSince = this.time;
        helper.stateDirty = true;
      }
      helper.label = info.label;
      // its task is its name (the cursor on the mini brings it up)
      const task = info.description?.replace(/\s+/g, ' ').trim();
      if (task) helper.name = task;
    }
    for (const b of this.order) {
      if (b.helperOf === parentId && !seen.has(b.id) && !b.retiring) b.retiring = true;
    }
  }

  cleanupProps(b: Buddy): void {
    for (const p of [...b.owned]) this.retireProp(p, 0.2);
  }

  others(b: Buddy): Buddy[] {
    return this.order.filter((o) => o !== b);
  }

  isFree(b: Buddy): boolean {
    return (
      !b.helper &&
      !b.held &&
      b.script === null &&
      b.session === null &&
      b.surface === 'floor' &&
      !b.ringing &&
      (b.visual === 'idle' || b.visual === 'done' || b.visual === 'blocked') &&
      this.time - b.visualSince > 2 &&
      b.pop >= 0.99
    );
  }

  freeNear(b: Buddy, maxDistance: number): Buddy[] {
    return this.order.filter(
      (o) => o !== b && this.isFree(o) && Math.abs(o.x - b.x) <= maxDistance,
    );
  }

  bigActive(): boolean {
    return (
      this.sessions.some((s) => s.big) ||
      this.order.some((o) => o.session === null && o.script !== null && o.bigBehavior)
    );
  }

  socialActive(): number {
    return this.sessions.length;
  }

  cursorClear(x: number, y: number, margin = 0): boolean {
    return !this.cursor.known || this.cursor.distanceTo(x, y) >= this.cursor.radius + margin;
  }

  setKeepClear(ranges: readonly FloorRange[]): void {
    this.keepClear = ranges;
  }

  underPanel(x: number): boolean {
    return this.keepClear.length > 0 && inFloorRanges(x, this.keepClear, KEEP_CLEAR_MARGIN);
  }

  heatSnapshot(): number[] {
    if (this.heatCache && this.time - this.heatCache.at < 0.5) return this.heatCache.values;
    const values = this.heat.snapshot(this.time * 1000).slice();
    const fg = this.foreground;
    if (fg && this.cursor.typingRecently) {
      // Typing: keep out of the floor band under the foreground window's centre (approximate)
      const cx = fg.x + fg.width / 2;
      const bucket = this.heat.bucketCount > 0 ? this.world.width / this.heat.bucketCount : 24;
      for (let i = 0; i < values.length; i++) {
        const x = (i + 0.5) * bucket;
        if (Math.abs(x - cx) < 230) values[i] = 1;
      }
    }
    this.heatCache = { at: this.time, values };
    return values;
  }

  pickSpot(b: Buddy, extraOccupied: readonly number[] = []): number {
    const occupied: number[] = [...extraOccupied];
    for (const o of this.order) {
      if (o === b) continue;
      occupied.push(o.targetX ?? o.x);
    }
    const nearFloor = this.cursor.known && this.cursor.y! > this.world.floorY - this.world.unit * 3;
    const x = pickHangout(
      this.world.width,
      occupied,
      nearFloor ? this.cursor.x : null,
      this.heatSnapshot(),
      {
        random: b.rng,
        keepClear: this.keepClear,
      },
    );
    return this.world.clampX(x, b.size * 0.35);
  }

  frontSlot(b: Buddy): number {
    const spacing = this.world.unit * 1.35;
    const centre = this.world.centerX;
    // Slots already claimed by other minis that need the user (walking there, or standing in them)
    const taken = this.order
      .filter((o) => o !== b && o.attention && (o.targetX !== null || o.workX !== null))
      .map((o) => o.targetX ?? o.workX!);
    const cx = this.cursor.known ? this.cursor.x! : null;
    const crowded = this.order.filter((o) => o.attention && !o.helper).length >= 4;
    const anchor = crowded ? b.x : centre;
    // Stay on the side of the cursor the mini is already on, so it never has to walk through the
    // cursor's zone
    for (const sameSide of [true, false]) {
      for (let i = 0; i < 14; i++) {
        const step = Math.ceil(i / 2) * (i % 2 === 1 ? -1 : 1);
        const x = this.world.clampX(anchor + step * spacing, b.size * 0.4);
        if (taken.some((t) => Math.abs(t - x) < spacing * 0.8)) continue;
        if (this.underPanel(x)) continue;
        if (!this.cursorClear(x, this.world.floorY - b.size * 0.5, b.size * 0.6)) continue;
        if (sameSide && cx !== null && Math.sign(x - cx) !== Math.sign(b.x - cx)) continue;
        return x;
      }
    }
    return this.world.clampX(anchor, b.size * 0.4);
  }

  spawnProp(
    kind: PropKind,
    init: Partial<Prop> = {},
    owner: Buddy | null = null,
    slot: AttachSlot | null = null,
  ): Prop {
    const p: Prop = {
      ...PROP_DEFAULTS,
      id: this.nextPropId++,
      kind,
      owner: owner?.id ?? null,
      slot,
      x: owner?.x ?? 0,
      y: owner?.y ?? 0,
      ...init,
    };
    this.props.push(p);
    owner?.owned.add(p);
    return p;
  }

  removeProp(p: Prop): void {
    const i = this.props.indexOf(p);
    if (i >= 0) this.props.splice(i, 1);
    for (const b of this.order) b.owned.delete(p);
  }

  /** A prop's job is done: it shrinks away where it is (held props stay in the hand while they fade) */
  retireProp(p: Prop, seconds = 0.25): void {
    p.ttl = Math.max(0.05, seconds);
    p.physics = false;
  }

  dropProp(p: Prop): void {
    const owner = p.owner ? this.buddies.get(p.owner) : null;
    if (owner && p.slot) {
      const off = SLOT_OFFSET[p.slot];
      p.x = owner.x + off.x * owner.size * owner.dir;
      p.y = owner.y + off.y * owner.size;
    }
    p.owner = null;
    p.slot = null;
    p.dropped = true;
    p.physics = true;
    p.vx = (p.vx || 0) + (owner ? owner.dir * 20 : 0);
    p.vy = Math.min(p.vy, -40);
    p.ttl = 0.5;
    for (const b of this.order) b.owned.delete(p);
  }

  attachPosition(p: Prop): { x: number; y: number } {
    const owner = p.owner ? this.buddies.get(p.owner) : null;
    if (!owner || !p.slot) return { x: p.x, y: p.y };
    const off = SLOT_OFFSET[p.slot];
    return { x: owner.x + off.x * owner.size * owner.dir, y: owner.y + off.y * owner.size };
  }

  burst(
    kind: FxKind,
    x: number,
    y: number,
    count: number,
    options: Partial<Fx> & { spread?: number; speed?: number; colors?: readonly string[] } = {},
  ): void {
    const rng = this.rng;
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2;
      const s = (options.speed ?? 60) * (0.4 + rng() * 0.8);
      const spread = options.spread ?? 1;
      this.fx.push({
        kind,
        x: x + (rng() - 0.5) * 6,
        y: y + (rng() - 0.5) * 4,
        vx: Math.cos(a) * s * spread,
        vy: Math.sin(a) * s * spread - (options.vy ?? 0),
        age: 0,
        life: (options.life ?? 0.6) * (0.75 + rng() * 0.5),
        size: (options.size ?? 6) * (0.75 + rng() * 0.5),
        rot: rng() * 6,
        spin: (rng() - 0.5) * 8,
        gravity: options.gravity ?? 0,
        color: options.colors
          ? options.colors[Math.floor(rng() * options.colors.length)]!
          : (options.color ?? null),
      });
    }
    if (this.fx.length > 220) this.fx.splice(0, this.fx.length - 220);
  }

  startBehavior(
    b: Buddy,
    kind: NonNullable<Buddy['behaviorKind']>,
    id: string,
    script: Generator<void, void, void>,
  ): void {
    this.cleanup(b);
    b.script = script;
    b.behavior = id;
    b.behaviorKind = kind;
    b.behaviorSince = this.time;
    b.phase = b.rng();
    b.phaseRate = 0;
    b.bigBehavior = false;
    b.targetX = null;
  }

  /** The script finished or was cancelled: free the mini */
  endScript(b: Buddy): void {
    this.cleanup(b);
    b.script = null;
    b.behavior = null;
    b.behaviorKind = null;
    b.targetX = null;
    b.phaseRate = 0;
    b.bigBehavior = false;
  }

  interrupt(b: Buddy, reason: string): void {
    this.lastInterrupt = { id: b.id, reason, at: this.time };
    if (b.session) {
      this.endSession(b.session, b);
      return;
    }
    if (b.script) {
      try {
        b.script.return();
      } catch {
        // a script's finally block threw: nothing to do
      }
    }
    this.endScript(b);
  }

  // Drop props, reset the pose, and make sure the mini is not left floating when its script is
  // gone.
  cleanup(b: Buddy): void {
    for (const p of [...b.owned]) this.dropProp(p);
    b.owned.clear();
    b.resetPose();
    b.held = false;
    if (b.surface === 'floor') b.y = this.world.floorYFor(b.depth);
  }

  beginSession(behavior: string, members: Buddy[], big: boolean): Session {
    const session: Session = {
      id: this.nextSessionId++,
      behavior,
      members,
      big,
      startedAt: this.time,
    };
    this.sessions.push(session);
    // Social behaviours start at most once every 45-90 s
    this.nextSocialAt = Math.max(this.nextSocialAt, this.time + rangeOf(this.rng, 45, 90));
    for (const m of members) {
      if (m.script || m.session) this.interrupt(m, 'invited');
      m.session = session;
      m.behavior = behavior;
      m.behaviorKind = 'social';
      m.behaviorSince = this.time;
      m.targetX = null;
    }
    return session;
  }

  endSession(session: Session, by: Buddy | null = null, completed = false): void {
    const i = this.sessions.indexOf(session);
    if (i >= 0) this.sessions.splice(i, 1);
    const lead = session.members[0]!;
    if (lead.script) {
      try {
        lead.script.return();
      } catch {
        // ignore
      }
      lead.script = null;
    }
    for (const m of session.members) {
      this.cleanup(m);
      m.session = null;
      m.script = null;
      m.behavior = null;
      m.behaviorKind = null;
      m.targetX = null;
      m.phaseRate = 0;
      m.bigBehavior = false;
      if (!completed && m !== by && m.visual === 'idle') {
        m.play('shrug');
        m.nextPickAt = this.time + rangeOf(m.rng, 2, 5);
      }
    }
    // the social cooldown starts when a session ends: one every 45-90 s.
    this.nextSocialAt = Math.max(this.nextSocialAt, this.time + rangeOf(this.rng, 45, 90));
    this.sessionsEnded++;
  }

  endSessionOf(b: Buddy): void {
    if (b.session) this.endSession(b.session, b);
  }

  get activeScripts(): number {
    return this.order.filter((b) => b.script !== null || b.session !== null).length;
  }

  later(seconds: number, fn: () => void): void {
    this.timers.push({ at: this.time + seconds, fn });
  }

  react(agentId: string, kind: ReactionKind): ReactOutcome {
    const b = this.buddies.get(agentId);
    return b ? playReaction(this, b, kind) : 'skip';
  }

  step(dt: number): void {
    let left = Math.min(MAX_CATCH_UP, Math.max(0, dt));
    while (left > 1e-6) {
      const h = Math.min(left, MAX_SUBSTEP);
      this.tick(h);
      left -= h;
    }
  }

  private tick(dt: number): void {
    this.dt = dt;
    this.time += dt;
    this.cursor.tick(dt);
    if (this.timers.length > 0) this.runTimers();
    if (this.cursor.known && this.cursor.stillFor < 4) {
      this.heat.add(this.cursor.x!, this.time * 1000, dt);
    }
    for (const b of this.order) {
      b.prevX = b.x;
      b.prevY = b.y;
      b.prevSpeed = b.speed;
    }
    updateScheduler(this);
    this.physics(dt);
    this.post(dt);
  }

  private runTimers(): void {
    for (let i = 0; i < this.timers.length;) {
      const t = this.timers[i]!;
      if (t.at > this.time) {
        i++;
        continue;
      }
      this.timers.splice(i, 1);
      t.fn();
    }
  }

  private physics(dt: number): void {
    const w = this.world;
    for (const b of this.order) {
      if (b.surface !== 'air' || !b.ballistic) continue;
      const body: Body = {
        x: b.x,
        y: b.y,
        vx: b.vx,
        vy: b.vy,
        bounces: b.bounces,
        wallHits: b.wallHits,
      };
      const ev = stepBody(
        body,
        dt,
        {
          floorY: w.floorYFor(b.depth),
          minX: w.minX(b.size * 0.3),
          maxX: w.maxX(b.size * 0.3),
          minY: b.size,
        },
        { restitution: 0.45, maxBounces: 2, maxWallHits: 2 },
      );
      b.x = body.x;
      b.y = body.y;
      b.vx = body.vx;
      b.vy = body.vy;
      b.bounces = body.bounces;
      b.wallHits = body.wallHits;
      if (ev && (ev.kind === 'bounce' || ev.kind === 'landed')) {
        b.squash.vel += clamp(ev.speed * 0.014, 2, 14);
        this.burst('dust', b.x, b.y, ev.kind === 'landed' ? 4 : 3, {
          speed: 36,
          size: 7,
          life: 0.45,
          vy: 12,
        });
        b.lastImpact = { speed: ev.speed, at: this.time, landed: ev.kind === 'landed' };
        if (ev.kind === 'landed') {
          b.surface = 'floor';
          b.ballistic = false;
        }
      }
      if (ev && ev.kind === 'wall') b.squash.vel += clamp(ev.speed * 0.008, 1, 8);
    }

    for (let i = this.props.length - 1; i >= 0; i--) {
      const p = this.props[i]!;
      p.t += dt;
      if (p.physics && p.owner === null) {
        p.vy += 1500 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += (p.vx / 60) * dt;
        const floor = w.floorY;
        if (p.y >= floor && p.vy > 0) {
          p.y = floor;
          p.vy = p.dropped ? 0 : -p.vy * 0.55;
          p.vx *= 0.82;
          if (Math.abs(p.vy) < 60) p.vy = 0;
        }
        if (p.x < 0 || p.x > w.width) {
          p.x = clamp(p.x, 0, w.width);
          p.vx = -p.vx * 0.5;
        }
      }
      if (p.ttl > 0) {
        p.ttl -= dt;
        p.alpha = clamp(p.ttl / 0.25, 0, 1);
        if (p.ttl <= 0) {
          this.props.splice(i, 1);
          for (const b of this.order) b.owned.delete(p);
        }
      }
    }

    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i]!;
      f.age += dt;
      if (f.age >= f.life) {
        this.fx.splice(i, 1);
        continue;
      }
      f.vy += f.gravity * dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.rot += f.spin * dt;
      f.vx *= Math.exp(-dt * 1.2);
    }
  }

  /** Yaw, springs, pose and gesture clocks, speeds, phases, and the "never in unison" governor */
  private post(dt: number): void {
    for (const b of this.order) {
      // Pop-in.
      if (b.pop < 1) b.pop = Math.min(1, b.pop + dt / 0.4);
      // Keep inside the world (peeks go a little past the edge via minX)
      if (b.surface === 'floor') b.x = clamp(b.x, b.minX, b.maxX);

      // Yaw: ease toward the target, quickly (about 0.2 s for a 180 degree turn).
      const dy = shortestAngle(b.yaw, b.yawTarget);
      b.yaw += dy * clamp(dt * 13, 0, 1);

      // Ground speed from what the script actually moved this tick.
      b.speed = b.surface === 'floor' && dt > 0 ? Math.abs(b.x - b.prevX) / dt : 0;

      // Lean: accelerating leans in, braking leans back (the skid and follow-through).
      const accel = dt > 0 ? ((b.speed - b.prevSpeed) / dt) * (b.gait === 'stand' ? 0 : 1) : 0;
      const runLean = b.gait === 'run' ? 0.17 : b.gait === 'walk' ? 0.05 : 0;
      const target = clamp(accel * 0.00085, -0.32, 0.22) + runLean * clamp(b.speed / 90, 0, 1);
      b.lean.step(target, dt);
      b.squash.step(0, dt);

      // Clocks
      b.nudge = approach(b.nudge, 1, dt * 0.35);
      b.poseT += dt * b.rate * b.nudge;
      if (b.gesture) {
        b.gesture.t += dt * b.gesture.rate * b.nudge;
        if (b.gesture.t >= GESTURES[b.gesture.id].dur) b.gesture = null;
      }
      if (b.phaseRate > 0) b.phase = wrap01(b.phase + b.phaseRate * b.rate * b.nudge * dt);
      else if (b.gait !== 'stand') {
        b.phase = wrap01(
          b.phase + (b.speed / Math.max(1, b.size)) * 0.62 * dt * (b.gait === 'run' ? 0.9 : 1),
        );
      } else b.phase = wrap01(b.phase + 0.3 * b.rate * b.nudge * dt); // breathing
    }
    this.governUnison(dt);
  }

  private governUnison(dt: number): void {
    const list = this.order;
    for (let i = 0; i < list.length; i++) {
      const a = list[i]!;
      for (let j = i + 1; j < list.length; j++) {
        const c = list[j]!;
        const key = `${a.id}|${c.id}`;
        const same =
          sameBehavior(a) === sameBehavior(c) &&
          !(a.session && a.session === c.session) &&
          phaseDistance(a.phase, c.phase) < 0.1;
        if (!same) {
          this.unison.delete(key);
          continue;
        }
        const t = (this.unison.get(key) ?? 0) + dt;
        this.unison.set(key, t);
        if (t > 0.45) {
          const later = a.index > c.index ? a : c;
          later.nudge = later.nudge < 1.1 ? 1.28 : later.nudge;
          if (t > 1.2) later.phase = wrap01(later.phase + 0.3);
        }
      }
    }
  }

  stats(): { time: number; buddies: number; sessions: number; props: number; fx: number } {
    return {
      time: this.time,
      buddies: this.order.length,
      sessions: this.sessions.length,
      props: this.props.length,
      fx: this.fx.length,
    };
  }
}

export function sameBehavior(b: Buddy): string {
  return b.behavior ?? `stand:${b.visual}`;
}

function heldScriptFactory(sim: Simulation, b: Buddy): Generator<void, void, void> {
  return heldScript(sim, b);
}
