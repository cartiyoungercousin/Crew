import type { AgentState } from '@shared/agent';
import type { Handoff } from '@shared/handoff';
import { needsAttention } from '@shared/monitor';
import type { Point } from '@shared/overlay';
import { agentStore } from '../../shared/agentStore';
import { offTrackStore } from '../../shared/offTrackStore';
import { OFF_TRACK_SHORT, alertOfHelper, anyAlertOf } from '@shared/offTrackView';
import { handoffStore } from '../../shared/handoffStore';
import type { ReactionKind } from '@shared/animationReactions';
import { EventReactions, type ReactOutcome } from '../behaviors/eventReactions';
import { BEHAVIOR_BY_ID } from '../behaviors/registry';
import { startPlay } from '../behaviors/scheduler';
import { Simulation, type QuietHours } from '../sim/Simulation';
import { BuddyStage } from './BuddyStage';
import { dimMask } from '@shared/focusSpots';
import { OverlayGains } from './gains';
import type { GainPlan } from '../../shared/beans/gains';
import { BuddyLabel, LABEL_GAP, declutter, labelOpacity, planBuddyLabel } from './labels';
import { FPS_ACTIVE, FPS_CALM, overallActivity, targetFps, type Activity } from './frameRate';
import type { PxRect } from './projection';
import type { FloorRange } from './hangout';
import { buddyInteractive } from '../buddyInteractive';
import { glanceHold, glanceOf, type Glance, type StateHold } from '../../shared/stateHold';

export interface SceneOptions {
  quality: 'high' | 'low';
  display: { index: number; count: number; spread: boolean };
  onContextLost: () => void;
}

const STALE_HANDOFF_MS = 15_000;
export const MAX_CAPTION_MS = 12_000;
export const MIN_CAPTION_MS = 3_500;
const SETTLE_SECONDS = 0.7;

export function captionDuration(text: string): number {
  return Math.min(MAX_CAPTION_MS, Math.max(MIN_CAPTION_MS, 1200 + text.length * 75));
}

export function homeDisplay(index: number, count: number, spread: boolean): number {
  return spread && count > 1 ? index % count : 0;
}

export interface OverlayStats {
  activity: Activity | 'hidden';
  // Rendered frames per second, refreshed once a second.
  fps: number;
  frames: number;
  hidden: boolean;
  width: number;
  height: number;
  cursor: { x: number; y: number } | null;
  lastRegions: number;
  lastPixels: number;
  lastRenderMs: number;
  skipped: number;
  simTime: number;
  timing: { sim: number; sync: number; labels: number; render: number };
  buddies: {
    id: string;
    x: number;
    y: number;
    surface: string;
    behavior: string | null;
    pose: string;
    gait: string;
    visual: string;
    character: string | null;
    vrm: boolean;
    head: { x: number; y: number };
    circle: { x: number; y: number; r: number };
  }[];
}

export class OverlayScene {
  readonly sim: Simulation;
  readonly reactions: EventReactions;
  readonly stage: BuddyStage;
  private readonly canvas: HTMLCanvasElement;
  private readonly labels = new Map<string, BuddyLabel>();
  /** The tiny "+18" over a buddy when Beans arrive (no jar in desk mode) */
  private readonly gains: OverlayGains;
  private width: number;
  private height: number;
  private timer = 0;
  private raf = 0;
  private lastRender = 0;
  private frames = 0;
  private fpsFrames = 0;
  private fpsSince = 0;
  fps = 0;
  private activity: Activity | 'hidden' = 'calm';
  private hidden = false;
  private selectedId: string | null = null;
  private hoveredId: string | null = null;
  private cursor: Point | null = null;
  private focusKeep: ReadonlySet<string> | null = null;
  // The agent that is ringing the user (a phone glyph on its label), or null.
  private ringingId: string | null = null;
  private dimMaskText = '';
  private drag: { id: string; samples: { x: number; y: number; t: number }[] } | null = null;
  private readonly seenHandoffs = new Set<string>();
  private readonly captionTimers = new Map<string, number>();
  private readonly signature = new Map<string, string>();
  private changeUntil = 0;
  private resizeObserver: ResizeObserver | null = null;
  private readonly disposers: (() => void)[] = [];
  private disposed = false;
  private agentOrder: string[] = [];
  // Each agent's state as its buddy shows it, held steady (see applyGlance).
  private readonly holds = new Map<string, StateHold<Glance>>();
  private readonly waitSince = new Map<string, number | null>();
  private holdTimer = 0;
  private readonly frameCosts = new Float32Array(300);
  private frameCostN = 0;
  readonly timing = { sim: 0, sync: 0, labels: 0, render: 0 };

  constructor(
    private readonly host: HTMLElement,
    private readonly layer: HTMLElement,
    private readonly options: SceneOptions,
  ) {
    this.gains = new OverlayGains(layer);
    offTrackStore.start(); // an agent that looks off track wears an amber dot (read only)
    this.width = Math.max(300, host.clientWidth || window.innerWidth);
    this.height = Math.max(200, host.clientHeight || window.innerHeight);
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'strip-canvas';
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    host.appendChild(this.canvas);
    this.stage = new BuddyStage({
      canvas: this.canvas,
      width: this.width,
      height: this.height,
      antialias: options.quality === 'high',
      onContextLost: options.onContextLost,
    });
    this.sim = new Simulation({
      width: this.width,
      height: this.height,
      seed: Math.floor(Math.random() * 1e9),
    });
    this.reactions = new EventReactions(this.sim);
  }

  start(): void {
    agentStore.start();
    handoffStore.start();
    this.resizeObserver = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r && (Math.abs(r.width - this.width) > 0.5 || Math.abs(r.height - this.height) > 0.5)) {
        this.resize(r.width, r.height);
      }
    });
    this.resizeObserver.observe(this.host);
    this.syncAgents();
    this.disposers.push(
      agentStore.subscribeEvents((agent) => {
        // With more than ten agents the ones that need the user take a buddy's place: re-pick when
        // that changes
        const needs = needsAttention(agent);
        if (this.needy.get(agent.config.id) !== needs) {
          this.needy.set(agent.config.id, needs);
          this.syncAgents();
        }
        this.applyAgent(agent);
        this.wake();
      }),
      agentStore.subscribeRemovals((agentId) => {
        this.reactions.forget(agentId);
        this.syncAgents();
        this.wake();
      }),
      handoffStore.subscribeChanges((list) => {
        this.applyHandoffs(list);
        this.wake();
      }),
    );
    this.applyHandoffs(handoffStore.getAll());
    const onVisibility = () => {
      this.stage.invalidate();
      this.wake();
    };
    document.addEventListener('visibilitychange', onVisibility);
    this.disposers.push(() => document.removeEventListener('visibilitychange', onVisibility));
    this.schedule(0);
  }

  private resize(width: number, height: number): void {
    this.width = Math.max(300, Math.round(width));
    this.height = Math.max(200, Math.round(height));
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    this.stage.resize(this.width, this.height);
    this.sim.resizeWorld(this.width, this.height);
    this.wake();
  }

  setHidden(hidden: boolean): void {
    if (hidden === this.hidden) return;
    this.hidden = hidden;
    this.lastRender = 0;
    if (hidden) {
      window.clearTimeout(this.timer);
      cancelAnimationFrame(this.raf);
      this.activity = 'hidden';
    } else {
      this.stage.invalidate();
      this.schedule(0);
    }
  }

  setSelected(agentId: string | null): void {
    this.selectedId = agentId;
    this.sim.setBubbleOpen(agentId);
    this.wake();
  }

  setFocus(keep: ReadonlySet<string> | null): void {
    this.focusKeep = keep;
    this.reactions.setFocus(keep !== null); // Focus mode: only the quiet reactions play
    if (keep === null && this.dimMaskText !== '') {
      this.dimMaskText = '';
      this.canvas.style.maskImage = '';
    }
    this.wake();
  }

  /** An agent is calling the user: its label shows a phone glyph */
  setRinging(agentId: string | null): void {
    if (agentId === this.ringingId) return;
    this.ringingId = agentId;
    this.sim.setRinging(agentId);
    this.wake();
  }

  setHovered(agentId: string | null): void {
    if (agentId === this.hoveredId) return;
    this.hoveredId = agentId;
    this.wake();
  }

  private cursorBuddy(): string | null {
    const c = this.cursor;
    if (c === null) return null;
    let best: string | null = null;
    let bestD = Infinity;
    for (const b of this.sim.order) {
      const circle = this.stage.viewOf(b.id)?.circle;
      if (!circle) continue;
      const d = Math.hypot(c.x - circle.x, c.y - circle.y);
      if (d <= circle.r * 1.1 && d < bestD) {
        best = b.id;
        bestD = d;
      }
    }
    return best;
  }

  /** the cursor relative to the overlay window (null = not over this display) */
  setCursor(point: Point | null, idleSeconds: number | null = null): void {
    this.cursor = point;
    this.sim.setCursor(point, idleSeconds);
  }

  setForeground(rect: { x: number; y: number; width: number; height: number } | null): void {
    this.sim.setForeground(rect);
  }

  setKeepClear(ranges: readonly FloorRange[]): void {
    this.sim.setKeepClear(ranges);
    this.wake();
  }

  setReducedMotion(on: boolean): void {
    if (this.sim.reducedMotion === on) return;
    this.sim.setReducedMotion(on);
    this.wake();
  }

  setQuiet(quiet: QuietHours): void {
    this.sim.setQuiet(quiet);
  }

  showGains(plan: GainPlan): void {
    if (this.hidden || this.disposed) return;
    const now = performance.now();
    this.gains.arrive(plan, now);
    // keep the frame rate up while the numbers float
    this.changeUntil = Math.max(this.changeUntil, now + 2000);
    this.wake();
  }

  showCaption(agentId: string, text: string, ms: number): void {
    const label = this.labels.get(agentId);
    if (!label) return;
    label.setCaption(text);
    window.clearTimeout(this.captionTimers.get(agentId));
    this.captionTimers.set(
      agentId,
      window.setTimeout(() => {
        this.labels.get(agentId)?.setCaption(null);
        this.captionTimers.delete(agentId);
      }, ms),
    );
    this.wake();
  }

  captionOf(agentId: string): string | null {
    return this.labels.get(agentId)?.captionText ?? null;
  }

  hitTest(x: number, y: number): string | null {
    return this.stage.hitTest(x, y, (id, b) => buddyInteractive(b.visual, id === this.ringingId));
  }

  beginDrag(id: string, x: number, y: number): boolean {
    if (!this.sim.grab(id, x, y)) return false;
    this.drag = { id, samples: [{ x, y, t: performance.now() }] };
    this.wake();
    return true;
  }

  dragTo(x: number, y: number): void {
    if (!this.drag) return;
    const now = performance.now();
    this.drag.samples.push({ x, y, t: now });
    while (this.drag.samples.length > 2 && now - this.drag.samples[0]!.t > 110)
      this.drag.samples.shift();
    this.sim.dragTo(x, y);
    this.wake();
  }

  // The button came up: a toss at the pointer's velocity, or a gentle set-down.
  endDrag(): void {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    const s = d.samples;
    const last = s[s.length - 1]!;
    const first = s[0]!;
    const dt = Math.max(0.016, (last.t - first.t) / 1000);
    // A pointer that stopped before release is a set-down, not a toss.
    const idle = performance.now() - last.t > 90;
    this.sim.release(idle ? 0 : (last.x - first.x) / dt, idle ? 0 : (last.y - first.y) / dt);
    this.wake();
  }

  get dragging(): boolean {
    return this.drag !== null;
  }

  poke(id: string): void {
    this.sim.poke(id);
    this.wake();
  }

  // Where a chat bubble should point: the top of the buddy's head (window px), or null.
  anchor(agentId: string): { x: number; y: number; top: number; bottom: number } | null {
    const v = this.stage.viewOf(agentId);
    if (!v) return null;
    return { x: v.head.x, y: v.head.y, top: v.rect.top, bottom: v.circle.y + v.circle.r };
  }

  stats(): OverlayStats {
    return {
      activity: this.activity,
      fps: this.fps,
      frames: this.frames,
      hidden: this.hidden || document.hidden,
      width: this.width,
      height: this.height,
      cursor: this.cursor,
      lastRegions: this.stage.lastStats.regions,
      lastPixels: this.stage.lastStats.pixels,
      lastRenderMs: this.stage.lastStats.ms,
      skipped: this.stage.skipped,
      simTime: this.sim.time,
      timing: { ...this.timing },
      buddies: this.sim.order.map((b) => {
        const v = this.stage.viewOf(b.id);
        return {
          id: b.id,
          x: Math.round(b.x),
          y: Math.round(b.y),
          surface: b.surface,
          behavior: b.behavior,
          pose: b.pose,
          gait: b.gait,
          visual: b.visual,
          character: b.characterId,
          vrm: v?.mini.loaded ?? false,
          head: v ? { x: Math.round(v.head.x), y: Math.round(v.head.y) } : { x: 0, y: 0 },
          circle: v
            ? { x: Math.round(v.circle.x), y: Math.round(v.circle.y), r: Math.round(v.circle.r) }
            : { x: 0, y: 0, r: 0 },
        };
      }),
    };
  }

  private mine(agentId: string): boolean {
    const index = this.agentOrder.indexOf(agentId);
    if (index < 0) return false;
    const { count, spread, index: me } = this.options.display;
    return homeDisplay(index, count, spread) === me;
  }

  /** Make the set of buddies match the agents that live on this display */
  private syncAgents(): void {
    // Desk mode is one screen for every room
    const agents = agentStore.getDeskBuddies().shown;
    this.agentOrder = agents.map((a) => a.config.id);
    const wanted = new Set(agents.filter((a) => this.mine(a.config.id)).map((a) => a.config.id));
    for (const agent of agents) if (wanted.has(agent.config.id)) this.applyAgent(agent);
    for (const b of [...this.sim.order]) {
      if (b.helper) {
        if (!wanted.has(b.helperOf ?? '')) this.removeBuddy(b.id);
        continue;
      }
      if (!wanted.has(b.id)) this.removeBuddy(b.id);
    }
  }

  private removeBuddy(id: string): void {
    this.sim.removeBuddy(id);
    this.holds.delete(id);
    this.waitSince.delete(id);
    this.labels.get(id)?.dispose();
    this.labels.delete(id);
    window.clearTimeout(this.captionTimers.get(id));
    this.captionTimers.delete(id);
    if (this.selectedId === id) this.selectedId = null;
  }

  // Which agents needed the user at their last event (desk mode shows at most ten buddies, those
  // first)
  private readonly needy = new Map<string, boolean>();

  private applyAgent(agent: AgentState): void {
    const id = agent.config.id;
    if (!this.agentOrder.includes(id))
      this.agentOrder = agentStore.getDeskBuddies().shown.map((a) => a.config.id);
    if (!this.mine(id)) return;
    let b = this.sim.buddies.get(id);
    if (!b) {
      b = this.sim.addBuddy({
        id,
        name: agent.config.name,
        color: agent.config.color,
        characterId: agent.config.characterId ?? null,
      });
      this.labels.set(id, new BuddyLabel(this.layer, agent.config.color));
    }
    if (b.name !== agent.config.name) b.name = agent.config.name;
    b.characterId = agent.config.characterId ?? null;
    if (b.color !== agent.config.color) {
      b.color = agent.config.color;
      this.labels.get(id)?.setAccent(agent.config.color);
    }
    this.applyGlance(agent);
    this.reactions.observe(agent);
    this.sim.syncSubagents(id, agent.subagents, agent.config.color);
    for (const s of agent.subagents) {
      const hid = `sub:${id}:${s.id}`;
      if (!this.labels.has(hid))
        this.labels.set(hid, new BuddyLabel(this.layer, agent.config.color, true));
    }
    this.applyTrays();
  }

  private applyGlance(agent: AgentState): void {
    const id = agent.config.id;
    let hold = this.holds.get(id);
    if (!hold) {
      hold = glanceHold();
      this.holds.set(id, hold);
    }
    const oldest = agent.pendingApprovals.reduce<number | null>(
      (min, a) => (min === null || a.ts < min ? a.ts : min),
      null,
    );
    this.waitSince.set(id, oldest);
    this.showGlance(id, hold.push(glanceOf(agent), performance.now()));
    this.armHolds();
  }

  private showGlance(id: string, g: Glance): void {
    this.sim.setAgent(id, {
      visual: g.visual,
      label: g.label,
      needsApproval: g.needsYou,
      waitingSince: g.needsYou ? (this.waitSince.get(id) ?? null) : null,
    });
  }

  private armHolds(): void {
    window.clearTimeout(this.holdTimer);
    let due: number | null = null;
    for (const [id, hold] of this.holds) {
      if (!this.sim.buddies.has(id)) {
        this.holds.delete(id);
        continue;
      }
      const at = hold.dueAt;
      if (at !== null && (due === null || at < due)) due = at;
    }
    if (due === null || this.disposed) return;
    this.holdTimer = window.setTimeout(
      () => {
        const now = performance.now();
        for (const [id, hold] of this.holds) {
          if (hold.dueAt === null || hold.dueAt > now) continue;
          const g = hold.tick(now);
          if (g) this.showGlance(id, g);
        }
        this.armHolds();
        this.wake();
      },
      Math.max(0, due - performance.now()) + 8,
    );
  }

  private applyHandoffs(list: readonly Handoff[]): void {
    const present = new Set(list.map((h) => h.id));
    for (const id of this.seenHandoffs) if (!present.has(id)) this.seenHandoffs.delete(id);
    const now = Date.now();
    for (const h of list) {
      if (this.seenHandoffs.has(h.id)) continue;
      this.seenHandoffs.add(h.id);
      if (h.status !== 'carrying' || now - h.createdAt > STALE_HANDOFF_MS) continue;
      this.sim.requestHandoff(h.from, {
        id: h.id,
        receiverId: h.to,
        color: h.color,
        title: h.title,
        toTray: h.toTray,
      });
    }
    this.applyTrays(list);
  }

  /** Small tray badge on every buddy that has handoffs waiting */
  private applyTrays(list: readonly Handoff[] = handoffStore.getAll()): void {
    const counts = new Map<string, number>();
    for (const h of list) if (h.status === 'queued') counts.set(h.to, (counts.get(h.to) ?? 0) + 1);
    for (const [id, label] of this.labels) label.setTray(counts.get(id) ?? 0);
  }

  /** Draw the next frame as soon as possible (something changed) */
  wake(): void {
    if (this.hidden || this.disposed) return;
    this.changeUntil = Math.max(this.changeUntil, performance.now() + 400);
    window.clearTimeout(this.timer);
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(this.tick);
  }

  private schedule(ms: number): void {
    if (this.hidden || this.disposed) return;
    window.clearTimeout(this.timer);
    cancelAnimationFrame(this.raf);
    if (ms <= 20) this.raf = requestAnimationFrame(this.tick);
    else this.timer = window.setTimeout(() => (this.raf = requestAnimationFrame(this.tick)), ms);
  }

  private tick = (now: number): void => {
    // hidden by the window manager (a fullscreen app in front, the screen locked)
    if (this.disposed || this.hidden || document.hidden) return;
    const interval = 1000 / (this.activity === 'calm' ? FPS_CALM : FPS_ACTIVE);
    if (
      this.lastRender !== 0 &&
      (this.activity === 'active' || this.activity === 'calm') &&
      now - this.lastRender < interval - 2
    ) {
      this.raf = requestAnimationFrame(this.tick);
      return;
    }
    const dt = this.lastRender === 0 ? 1 / FPS_ACTIVE : Math.min(1, (now - this.lastRender) / 1000);
    this.lastRender = now;
    this.frame(dt, now);

    // Decide the next rate from what the simulation is doing
    const recent = now < this.changeUntil;
    this.activity = overallActivity(this.sim, this.drag !== null, recent);
    const fps = targetFps(this.activity);
    if (this.activity === 'active' || this.activity === 'calm')
      this.raf = requestAnimationFrame(this.tick);
    else this.schedule(Math.max(21, 1000 / fps - 3));
  };

  private frame(dt: number, now: number): void {
    const sim = this.sim;
    const t0 = performance.now();
    sim.step(dt);
    this.reactions.update();
    this.forgetGone();
    const t1 = performance.now();
    for (const b of sim.order) {
      const sig = `${b.pose}|${b.upper ?? ''}|${b.gait}|${b.surface}|${b.gesture?.id ?? ''}`;
      if (this.signature.get(b.id) !== sig) {
        this.signature.set(b.id, sig);
        this.changeUntil = Math.max(this.changeUntil, now + SETTLE_SECONDS * 1000);
      }
    }
    this.stage.sync(sim, dt, this.cursor);
    const t2 = performance.now();
    this.updateLabels(now);
    const t3 = performance.now();
    this.stage.render(sim);
    const t4 = performance.now();
    this.frameCosts[this.frameCostN++ % this.frameCosts.length] = t4 - t0;
    // running averages (ms per frame) for the performance report
    const k = 0.05;
    this.timing.sim += (t1 - t0 - this.timing.sim) * k;
    this.timing.sync += (t2 - t1 - this.timing.sync) * k;
    this.timing.labels += (t3 - t2 - this.timing.labels) * k;
    this.timing.render += (t4 - t3 - this.timing.render) * k;

    this.frames++;
    this.fpsFrames++;
    if (this.fpsSince === 0) this.fpsSince = now;
    if (now - this.fpsSince >= 1000) {
      this.fps = Math.round((this.fpsFrames * 1000) / (now - this.fpsSince));
      this.fpsFrames = 0;
      this.fpsSince = now;
    }
  }

  private forgetGone(): void {
    const buddies = this.sim.buddies;
    if (this.labels.size > buddies.size) {
      for (const [id, label] of this.labels) {
        if (buddies.has(id)) continue;
        label.dispose();
        this.labels.delete(id);
      }
    }
    if (this.signature.size > buddies.size) {
      for (const id of this.signature.keys()) if (!buddies.has(id)) this.signature.delete(id);
    }
  }

  private updateLabels(now: number): void {
    const sim = this.sim;
    const entries: {
      id: string;
      label: BuddyLabel;
      rect: PxRect;
      headX: number;
      dot: boolean;
      unseen: boolean;
    }[] = [];
    const cursorOver = this.cursorBuddy();
    const offTrackAlerts = offTrackStore.get();
    const helpersOf = new Map<string, number>();
    for (const o of sim.order) {
      if (o.helper && o.helperOf && !o.retiring)
        helpersOf.set(o.helperOf, (helpersOf.get(o.helperOf) ?? 0) + 1);
    }
    for (const b of sim.order) {
      const label = this.labels.get(b.id);
      const view = this.stage.viewOf(b.id);
      if (!label || !view) continue;
      const peeked =
        this.hoveredId === b.id ||
        this.drag?.id === b.id ||
        this.selectedId === b.id ||
        cursorOver === b.id;
      // off track: a lead wears its own alert or a helper's; a helper mini wears its own
      const alert =
        offTrackAlerts.length === 0
          ? null
          : b.helper && b.helperOf
            ? alertOfHelper(offTrackAlerts, b.helperOf, b.id.slice(`sub:${b.helperOf}:`.length))
            : anyAlertOf(offTrackAlerts, b.id);
      const plan = planBuddyLabel({
        helper: b.helper,
        name: b.name,
        visual: b.visual,
        label: b.label,
        needsApproval: b.needsApproval,
        ringing: this.ringingId === b.id,
        peeked,
        helpers: helpersOf.get(b.id) ?? 0,
        offTrack: alert ? OFF_TRACK_SHORT[alert.kind] : null,
      });
      label.setIdentity(plan.name);
      label.setChip(plan.chip);
      label.setStatus(b.visual, plan.status);
      label.setStrong(plan.strong);
      label.setOffTrack(plan.offTrack);
      label.setDotOnly(plan.dotOnly);
      label.setRinging(this.ringingId === b.id);
      label.setTimer(
        b.needsApproval && b.waitingSince !== null ? (Date.now() - b.waitingSince) / 1000 : null,
      );
      const idleFor = b.visual === 'idle' ? sim.time - b.visualSince : 0;
      const baseAlpha = labelOpacity({
        visual: b.visual,
        needsApproval: b.needsApproval,
        idleFor,
        hovered: peeked,
        selected: this.selectedId === b.id,
        offTrack: plan.offTrack,
      });
      // a ringing buddy's label stays up, even an idle one that would fade
      const alpha = this.ringingId === b.id ? 1 : baseAlpha;
      const faded = this.focusKeep !== null && !b.helper && !this.focusKeep.has(b.id);
      const opacity = b.pop < 0.6 ? 0 : faded ? Math.min(alpha, 0.3) : alpha;
      label.setOpacity(opacity);
      label.setSelected(this.selectedId === b.id);
      const unseen = opacity <= 0.01;
      const { width, height } = unseen ? { width: 0, height: 16 } : label.measure();
      // 4-6 px above the head, lifted over anything floating there
      const lift = this.liftFor(b.id);
      const top = view.head.y - LABEL_GAP - lift - height;
      const left = Math.max(2, Math.min(this.width - width - 2, view.head.x - width / 2));
      entries.push({
        id: b.id,
        label,
        rect: {
          left,
          top: Math.max(2, top),
          right: left + width,
          bottom: Math.max(2, top) + height,
        },
        headX: view.head.x,
        dot: plan.dotOnly,
        unseen,
      });
    }
    this.applyFocusMask();
    this.gains.update(
      performance.now(),
      (id) => {
        const label = this.labels.get(id);
        const rect = entries.find((e) => e.id === id)?.rect;
        return label && rect ? { x: (rect.left + rect.right) / 2, y: rect.top } : null;
      },
      this.sim.reducedMotion,
    );
    const texts = entries.filter((e) => !e.dot && !e.unseen);
    const stacked = declutter(texts.map((e) => e.rect));
    const placed = new Map(texts.map((e, i) => [e.id, stacked[i]!]));
    entries.forEach((e) => {
      const r = placed.get(e.id) ?? e.rect;
      if (!e.unseen) e.label.place(r.left, r.top);
      const b = sim.buddies.get(e.id)!;
      e.label.placeCaption(e.headX, r.top - 4, this.width);
      e.label.placeTray(b.x + b.size * 0.35, b.y - 18);
    });
    void now;
  }

  // The canvas mask that fades the buddies who are fine while focus mode is on (written only when
  // it changes).
  private applyFocusMask(): void {
    if (this.focusKeep === null) return;
    const circles: { x: number; y: number; r: number }[] = [];
    for (const b of this.sim.order) {
      if (b.helper || this.focusKeep.has(b.id)) continue;
      const view = this.stage.viewOf(b.id);
      if (view) circles.push({ x: view.circle.x, y: view.circle.y, r: view.circle.r * 1.35 });
    }
    const next = dimMask(circles);
    if (next === this.dimMaskText) return;
    this.dimMaskText = next;
    this.canvas.style.maskImage = next;
    this.canvas.style.maskComposite = 'intersect';
  }

  // Extra px a label rides up when something floats over the head (a thought cloud, a gear, a
  // canopy, a flag)
  private liftFor(id: string): number {
    const sim = this.sim;
    let lift = 0;
    for (const p of sim.props) {
      if (p.owner !== id || p.slot !== 'head') continue;
      const size = sim.world.unit;
      if (p.kind === 'thought') lift = Math.max(lift, size * 0.5);
      else if (p.kind === 'gear') lift = Math.max(lift, size * 0.42);
      else if (p.kind === 'speech') lift = Math.max(lift, size * 0.42);
    }
    const b = sim.buddies.get(id);
    if (b && b.upper === 'flag') lift = Math.max(lift, sim.world.unit * 0.28);
    return lift;
  }

  debugAddBuddies(count: number): string[] {
    const colors = [
      '#f28b82',
      '#f6b26b',
      '#e8c547',
      '#7cc9a2',
      '#74b9e8',
      '#c19be0',
      '#ee8fb8',
      '#8e9bea',
    ];
    const ids: string[] = [];
    for (let i = 0; i < count; i++) {
      const id = `debug-${this.sim.order.length}-${i}`;
      const color = colors[this.sim.order.length % colors.length]!;
      this.sim.addBuddy({ id, name: `Test ${this.sim.order.length + 1}`, color });
      this.labels.set(id, new BuddyLabel(this.layer, color));
      ids.push(id);
    }
    this.wake();
    return ids;
  }

  debugPlay(agentId: string, behaviorId: string): boolean {
    const b = this.sim.buddies.get(agentId);
    const def = BEHAVIOR_BY_ID.get(behaviorId);
    if (!b || !def) return false;
    const partners = this.sim.freeNear(b, 800);
    if (def.group && partners.length + 1 < def.group[0]) return false; // not enough friends around
    this.sim.interrupt(b, 'debug');
    b.nextPickAt = this.sim.time + 1000;
    const started = startPlay(this.sim, b, def, partners);
    this.wake();
    return started;
  }

  // Pretend the agent is in a visual state (a buddy without an agent, or a quick look at a state).
  debugSetVisual(agentId: string, visual: AgentState['visual'], label = ''): void {
    this.sim.setAgent(agentId, {
      visual,
      label,
      needsApproval: visual === 'needs_approval',
      waitingSince: visual === 'needs_approval' ? Date.now() : null,
    });
    this.wake();
  }

  debugFrameCosts(): number[] {
    const n = Math.min(this.frameCostN, this.frameCosts.length);
    const out: number[] = [];
    for (let i = this.frameCostN - n; i < this.frameCostN; i++)
      out.push(this.frameCosts[i % this.frameCosts.length]!);
    return out;
  }

  debugReact(agentId: string, kind: ReactionKind): ReactOutcome {
    const outcome = this.reactions.fire(agentId, kind);
    this.wake();
    return outcome;
  }

  // An animal plays one clip or catalog ref now (null = back to normal). For the end-to-end looks
  // only.
  debugAnimalRef(agentId: string, ref: string | null): boolean {
    const ok = this.stage.viewOf(agentId)?.mini.setDebugRef(ref) ?? false;
    this.wake();
    return ok;
  }

  /** Where a buddy's feet are, in window px with y DOWN (for the foot-slide check). Read only. */
  debugFeet(agentId: string): { name: string; x: number; y: number }[] {
    const v = this.stage.viewOf(agentId);
    if (!v) return [];
    return v.mini.debugFeet().map((f) => ({ ...f, y: this.height - f.y }));
  }

  /** Stop the idle picker (so a test sees exactly what it asked for) */
  debugFreeze(on: boolean): void {
    for (const b of this.sim.order) b.nextPickAt = on ? Infinity : this.sim.time + 3;
  }

  dispose(): void {
    this.disposed = true;
    window.clearTimeout(this.timer);
    window.clearTimeout(this.holdTimer);
    cancelAnimationFrame(this.raf);
    this.resizeObserver?.disconnect();
    for (const off of this.disposers) off();
    for (const t of this.captionTimers.values()) window.clearTimeout(t);
    for (const l of this.labels.values()) l.dispose();
    this.labels.clear();
    this.gains.dispose();
    this.stage.dispose();
    this.canvas.remove();
  }
}
