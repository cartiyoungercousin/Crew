// Event reactions for the desk buddies

import {
  ReactionScheduler,
  ReactionTracker,
  gateReaction,
  type ReactionAgentView,
  type ReactionEvent,
  type ReactionGate,
  type ReactionKind,
} from '@shared/animationReactions';
import type { Buddy } from '../sim/Buddy';
import type { Simulation } from '../sim/Simulation';
import type { GestureId, PoseId } from '../sim/vocab';

// The gesture each reaction plays on a person-shaped mini (animals map the same gestures to their
// own poses).
export const REACTION_GESTURE: Readonly<Record<ReactionKind, GestureId>> = {
  facepalm: 'facepalm',
  headShake: 'shake_head',
  fistPump: 'fist_pump',
  footTap: 'foot_tap',
  watchCheck: 'watch_check',
  stretchYawn: 'stretch_yawn',
  phew: 'phew',
  highFive: 'hi5_reach',
};

export const REACT_STANDING: ReadonlySet<PoseId> = new Set<PoseId>([
  'stand',
  'think',
  'flag',
  'arms_crossed',
  'press',
]);
// Seated poses (typing on the laptop, reading, sitting about)
export const REACT_SEATED: ReadonlySet<PoseId> = new Set<PoseId>([
  'sit_type',
  'sit_read',
  'sit_idle',
  'sit_chat',
]);
const FREE_UPPER: ReadonlySet<PoseId | null> = new Set<PoseId | null>([null, 'flag', 'think']);

export const RETRY_SECONDS = 6;

export type ReactOutcome = 'played' | 'later' | 'skip';

export function playReaction(sim: Simulation, b: Buddy, kind: ReactionKind): ReactOutcome {
  if (b.helper || sim.reducedMotion || sim.isQuiet()) return 'skip';
  const waiting = kind === 'footTap' || kind === 'watchCheck';
  if (b.attention && !waiting) return 'skip';
  if (b.session !== null) return 'skip';
  if (
    b.held ||
    b.surface !== 'floor' ||
    b.gait !== 'stand' ||
    b.gesture !== null ||
    b.pop < 1 ||
    b.behaviorKind === 'reaction' ||
    b.behaviorKind === 'recover' ||
    b.behavior === 'handoff'
  )
    return 'later';
  const standing = REACT_STANDING.has(b.pose);
  if (!standing && !REACT_SEATED.has(b.pose)) return 'later';
  if (!FREE_UPPER.has(b.upper)) return 'later';

  // A seated mini cannot stretch to its toes: a yawn instead.
  const gesture: GestureId = kind === 'stretchYawn' && !standing ? 'yawn' : REACTION_GESTURE[kind];
  b.play(gesture);
  extras(sim, b, kind);
  return 'played';
}

function extras(sim: Simulation, b: Buddy, kind: ReactionKind): void {
  const at = (seconds: number, fn: () => void) => sim.later(seconds, fn);
  const head = () => ({ x: b.x + b.dir * b.size * 0.16, y: b.y - b.size * 1.0 });
  switch (kind) {
    case 'facepalm':
      at(0.55, () => {
        const h = head();
        sim.burst('sweat', h.x, h.y, 1, {
          speed: 6,
          size: b.size * 0.13,
          life: 1.0,
          gravity: 55,
          vy: 8,
        });
      });
      break;
    case 'fistPump':
      at(0.5, () => {
        sim.burst('spark', b.x + b.dir * b.size * 0.3, b.y - b.size * 0.95, 3, {
          speed: 26,
          size: b.size * 0.09,
          life: 0.4,
          color: '#ffd166',
        });
      });
      break;
    case 'phew':
      at(0.8, () => {
        const h = head();
        sim.burst('steam', h.x + b.dir * b.size * 0.08, h.y + b.size * 0.1, 3, {
          speed: 9,
          size: b.size * 0.1,
          life: 1.0,
          vy: 14,
        });
      });
      break;
    default:
      break;
  }
}

export interface EventReactionsOptions {
  nowMs?: () => number;
  // Chooses between variants (a facepalm or a head shake).
  rng?: () => number;
}

export class EventReactions {
  private readonly tracker = new ReactionTracker();
  private readonly scheduler: ReactionScheduler;
  private readonly latest = new Map<string, ReactionAgentView>();
  private readonly retry: { agentId: string; kind: ReactionKind; until: number }[] = [];
  private focus = false;
  private nextTickMs = 0;
  private readonly nowMs: () => number;
  readonly played: { agentId: string; kind: ReactionKind; at: number }[] = [];

  constructor(
    private readonly sim: Simulation,
    options: EventReactionsOptions = {},
  ) {
    this.nowMs = options.nowMs ?? (() => Date.now());
    this.scheduler = new ReactionScheduler(options.rng ?? Math.random);
  }

  /** Focus mode is on: only the quiet reactions play */
  setFocus(on: boolean): void {
    this.focus = on;
  }

  // An agent's latest state (call it after the simulation has the same snapshot, so `needs you` is
  // current)
  observe(agent: ReactionAgentView): void {
    this.latest.set(agent.config.id, agent);
    for (const event of this.tracker.observe(agent, this.nowMs()))
      this.request(agent.config.id, event);
  }

  forget(agentId: string): void {
    this.latest.delete(agentId);
    this.tracker.forget(agentId);
    this.scheduler.forget(agentId);
    for (let i = this.retry.length - 1; i >= 0; i--)
      if (this.retry[i]!.agentId === agentId) this.retry.splice(i, 1);
  }

  // Once per frame, after the simulation stepped: the 20 s wait clock, delayed reactions that came
  // due, retries
  update(): void {
    const nowMs = this.nowMs();
    if (nowMs >= this.nextTickMs) {
      this.nextTickMs = nowMs + 1000;
      for (const { agentId, event } of this.tracker.tick([...this.latest.values()], nowMs))
        this.request(agentId, event);
    }
    for (const due of this.scheduler.drain(this.sim.time, (id) => this.gateFor(id))) {
      this.attempt(due.agentId, due.kind, true);
    }
    for (let i = this.retry.length - 1; i >= 0; i--) {
      const r = this.retry[i]!;
      if (this.sim.time > r.until) {
        this.retry.splice(i, 1);
        continue;
      }
      const gate = this.gateFor(r.agentId);
      if (!gate || gateReaction(r.kind, gate) === 'skip') {
        this.retry.splice(i, 1);
        continue;
      }
      if (this.attempt(r.agentId, r.kind, false) !== 'later') this.retry.splice(i, 1);
    }
  }

  fire(agentId: string, kind: ReactionKind): ReactOutcome {
    const gate = this.gateFor(agentId);
    if (!gate || gateReaction(kind, gate) === 'skip') return 'skip';
    return this.attempt(agentId, kind, false);
  }

  // The gate for this agent's mini right now, or null when it has none (another display, a helper,
  // quiet hours).
  gateFor(agentId: string): ReactionGate | null {
    const b = this.sim.buddies.get(agentId);
    if (!b || b.helper || this.sim.isQuiet()) return null;
    return { reducedMotion: this.sim.reducedMotion, focus: this.focus, needsYou: b.attention };
  }

  get pending(): number {
    return this.scheduler.pending + this.retry.length;
  }

  private request(agentId: string, event: ReactionEvent): void {
    const gate = this.gateFor(agentId);
    if (!gate) return;
    this.scheduler.request(agentId, event, gate, this.sim.time);
  }

  private attempt(agentId: string, kind: ReactionKind, queueIfLater: boolean): ReactOutcome {
    const b = this.sim.buddies.get(agentId);
    if (!b) return 'skip';
    const outcome = playReaction(this.sim, b, kind);
    if (outcome === 'played') this.played.push({ agentId, kind, at: this.sim.time });
    if (this.played.length > 64) this.played.shift();
    if (outcome === 'later' && queueIfLater && !this.retry.some((r) => r.agentId === agentId))
      this.retry.push({ agentId, kind, until: this.sim.time + RETRY_SECONDS });
    return outcome;
  }
}
