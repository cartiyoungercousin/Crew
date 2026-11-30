// Event-driven reactions

import type { VisualState } from './agent';

export const REACTION_KINDS = [
  'facepalm',
  'headShake',
  'fistPump',
  'footTap',
  'watchCheck',
  'stretchYawn',
  'phew',
  'highFive',
] as const;
export type ReactionKind = (typeof REACTION_KINDS)[number];

// What happened (the cause).
export type ReactionEvent =
  | { kind: 'testFail' }
  | { kind: 'testPass' }
  | { kind: 'reviewMerged' }
  | { kind: 'wrappedOpened' }
  // The user reached a new rank (Beans earned): the agent whose work tipped it over gives one small
  // fist pump.
  | { kind: 'rankUp' }
  // the agent has waited this long for the user (the tracker raises it once per wait).
  | { kind: 'waitingLong'; seconds: number }
  | { kind: 'turnEnded'; seconds: number }
  | { kind: 'handoffLanded'; partnerId: string };
export type ReactionCause = ReactionEvent['kind'];

/** The animal forms (tail wag, play-bow, a sigh-flop, a head tilt, a paw tap) */
export const ANIMAL_REACTIONS = ['tailWag', 'playBow', 'sighFlop', 'headTilt', 'pawTap'] as const;
export type AnimalReaction = (typeof ANIMAL_REACTIONS)[number];

export const ANIMAL_FORM: Readonly<Record<ReactionKind, AnimalReaction>> = {
  facepalm: 'sighFlop',
  headShake: 'headTilt',
  fistPump: 'tailWag',
  footTap: 'pawTap',
  watchCheck: 'headTilt',
  stretchYawn: 'playBow',
  phew: 'sighFlop',
  highFive: 'playBow',
};

export const QUIET_REACTIONS: readonly ReactionKind[] = [
  'headShake',
  'footTap',
  'watchCheck',
  'phew',
];

// Reactions that never move the character from where it stands or sits (all of them: they play in
// place)
export const STAYS_PUT: readonly ReactionKind[] = REACTION_KINDS;

// How long each reaction plays (seconds), at rate 1: what the overlay and the office both budget
// for.
export const REACTION_SECONDS: Readonly<Record<ReactionKind, number>> = {
  facepalm: 2.2,
  headShake: 1.6,
  fistPump: 1.4,
  footTap: 3.0,
  watchCheck: 2.6,
  stretchYawn: 3.4,
  phew: 2.4,
  highFive: 1.2,
};

export const REACTION_COOLDOWN_S: Readonly<Record<ReactionKind, number>> = {
  facepalm: 45,
  headShake: 45,
  fistPump: 40,
  footTap: 90,
  watchCheck: 90,
  stretchYawn: 600,
  phew: 120,
  highFive: 30,
};

const FAMILY: Readonly<Record<ReactionKind, string>> = {
  facepalm: 'fail',
  headShake: 'fail',
  fistPump: 'cheer',
  footTap: 'wait',
  watchCheck: 'wait',
  stretchYawn: 'stretch',
  phew: 'phew',
  highFive: 'highFive',
};

export const MIN_GAP_S = 8;
// At most this many reactions begin in one office per rolling `WINDOW_S` (the room never turns into
// a circus)
export const MAX_PER_WINDOW = 4;
export const WINDOW_S = 10;
export const STALE_AFTER_S = 12;

export const WAITING_LONG_S = 20;
export const LONG_TURN_S = 10 * 60;
export const PHEW_TURN_S = 3 * 60;
// A test result older than this when the tracker first sees it is history (the app just started),
// not news
export const FRESH_TEST_MS = 15_000;

export interface ReactionGate {
  reducedMotion: boolean;
  focus: boolean;
  needsYou: boolean;
}

export type GateVerdict = 'play' | 'skip';

/** may this reaction play right now? Pure; the scheduler asks again when a delayed one comes due. */
export function gateReaction(kind: ReactionKind, gate: ReactionGate): GateVerdict {
  if (gate.reducedMotion) return 'skip';
  if (gate.needsYou) return kind === 'footTap' || kind === 'watchCheck' ? 'play' : 'skip';
  // The waiting pair belongs to needs-you: a foot-tap with nothing to wait for would be a tic
  if (kind === 'footTap' || kind === 'watchCheck') return 'skip';
  if (gate.focus && !QUIET_REACTIONS.includes(kind)) return 'skip';
  return 'play';
}

export interface PlannedReaction {
  kind: ReactionKind;
  delayS: number;
  cause: ReactionCause;
  partnerId?: string;
}

export function planReactions(
  event: ReactionEvent,
  rng: () => number,
  // focus mode: ask for the quiet variant (a failing test is then always the head shake, never the
  // facepalm).
  quiet = false,
): PlannedReaction[] {
  switch (event.kind) {
    case 'testFail':
      return [
        { kind: !quiet && rng() < 0.55 ? 'facepalm' : 'headShake', delayS: 0.4, cause: 'testFail' },
      ];
    case 'testPass':
      return [{ kind: 'fistPump', delayS: 0.3, cause: 'testPass' }];
    case 'reviewMerged':
      return [{ kind: 'fistPump', delayS: 0.2, cause: 'reviewMerged' }];
    case 'wrappedOpened':
      return [{ kind: 'fistPump', delayS: 0.45, cause: 'wrappedOpened' }];
    case 'rankUp':
      return [{ kind: 'fistPump', delayS: 0.6, cause: 'rankUp' }];
    case 'waitingLong':
      return [{ kind: rng() < 0.5 ? 'footTap' : 'watchCheck', delayS: 0, cause: 'waitingLong' }];
    case 'turnEnded': {
      if (event.seconds < PHEW_TURN_S) return [];
      const out: PlannedReaction[] = [{ kind: 'phew', delayS: 3.4, cause: 'turnEnded' }];
      if (event.seconds >= LONG_TURN_S)
        out.push({ kind: 'stretchYawn', delayS: 7.5, cause: 'turnEnded' });
      return out;
    }
    case 'handoffLanded':
      return [{ kind: 'highFive', delayS: 0, cause: 'handoffLanded', partnerId: event.partnerId }];
  }
}

export interface DueReaction extends PlannedReaction {
  agentId: string;
}

interface Queued extends DueReaction {
  dueAt: number;
  askedAt: number;
}

export class ReactionScheduler {
  private readonly queue: Queued[] = [];
  private readonly cooldownUntil = new Map<string, number>();
  private readonly lastPlayed = new Map<string, { at: number; ask: string }>();
  private readonly recent: number[] = [];

  constructor(private readonly rng: () => number = Math.random) {}

  // Queue what the event earns for this agent (already filtered by the current gate and cooldowns).
  request(
    agentId: string,
    event: ReactionEvent,
    gate: ReactionGate,
    now: number,
  ): PlannedReaction[] {
    const queued: PlannedReaction[] = [];
    for (const plan of planReactions(event, this.rng, gate.focus)) {
      if (gateReaction(plan.kind, gate) === 'skip') continue;
      if (!this.cooledDown(agentId, plan.kind, now)) continue;
      if (this.queue.some((q) => q.agentId === agentId && FAMILY[q.kind] === FAMILY[plan.kind]))
        continue;
      this.queue.push({ ...plan, agentId, dueAt: now + plan.delayS, askedAt: now });
      queued.push(plan);
    }
    return queued;
  }

  drain(now: number, gateFor: (agentId: string) => ReactionGate | null): DueReaction[] {
    while (this.recent.length > 0 && now - this.recent[0]! > WINDOW_S) this.recent.shift();
    const out: DueReaction[] = [];
    for (let i = 0; i < this.queue.length;) {
      const q = this.queue[i]!;
      if (q.dueAt > now) {
        i++;
        continue;
      }
      const gate = gateFor(q.agentId);
      const stale = now - q.askedAt > STALE_AFTER_S + q.delayS;
      const last = this.lastPlayed.get(q.agentId);
      // The steps of one event (a phew, then a stretch) are a sequence: the gap only separates
      // different events.
      const sameEvent = last !== undefined && last.ask === `${q.cause}@${q.askedAt}`;
      const tooSoon = last !== undefined && !sameEvent && now - last.at < MIN_GAP_S;
      if (!gate || stale || gateReaction(q.kind, gate) === 'skip') {
        this.queue.splice(i, 1);
        continue;
      }
      if (tooSoon) {
        // Held back, not dropped: it plays once the gap is over (the stale rule still ends it)
        i++;
        continue;
      }
      if (this.recent.length >= MAX_PER_WINDOW) {
        i++;
        continue;
      }
      this.queue.splice(i, 1);
      this.recent.push(now);
      this.lastPlayed.set(q.agentId, { at: now, ask: `${q.cause}@${q.askedAt}` });
      this.cooldownUntil.set(`${q.agentId}|${FAMILY[q.kind]}`, now + REACTION_COOLDOWN_S[q.kind]);
      out.push({
        agentId: q.agentId,
        kind: q.kind,
        delayS: q.delayS,
        cause: q.cause,
        partnerId: q.partnerId,
      });
    }
    return out;
  }

  cooledDown(agentId: string, kind: ReactionKind, now: number): boolean {
    return (this.cooldownUntil.get(`${agentId}|${FAMILY[kind]}`) ?? -Infinity) <= now;
  }

  canClaim(agentId: string, kind: ReactionKind, gate: ReactionGate, now: number): boolean {
    if (gateReaction(kind, gate) === 'skip') return false;
    if (!this.cooledDown(agentId, kind, now)) return false;
    const last = this.lastPlayed.get(agentId);
    if (last !== undefined && now - last.at < MIN_GAP_S) return false;
    return this.recent.filter((at) => now - at <= WINDOW_S).length < MAX_PER_WINDOW;
  }

  claim(
    agentId: string,
    kind: ReactionKind,
    cause: ReactionCause,
    gate: ReactionGate,
    now: number,
  ): boolean {
    if (!this.canClaim(agentId, kind, gate, now)) return false;
    this.recent.push(now);
    this.lastPlayed.set(agentId, { at: now, ask: `${cause}@${now}` });
    this.cooldownUntil.set(`${agentId}|${FAMILY[kind]}`, now + REACTION_COOLDOWN_S[kind]);
    return true;
  }

  forget(agentId: string): void {
    for (let i = this.queue.length - 1; i >= 0; i--)
      if (this.queue[i]!.agentId === agentId) this.queue.splice(i, 1);
    this.lastPlayed.delete(agentId);
    for (const key of [...this.cooldownUntil.keys()])
      if (key.startsWith(`${agentId}|`)) this.cooldownUntil.delete(key);
  }

  get pending(): number {
    return this.queue.length;
  }
}

export interface ReactionAgentView {
  config: { id: string };
  visual: VisualState;
  busy: boolean;
  currentTurnId: string | null;
  lastTest: { passed: boolean; ts: number; toolUseId: string } | null;
  pendingApprovals: readonly unknown[];
}

interface Seen {
  testKey: string | null;
  turnStartedAt: number | null;
  waitingSince: number | null;
  waitingFired: boolean;
  visual: VisualState;
}

export function needsOwner(agent: Pick<ReactionAgentView, 'visual' | 'pendingApprovals'>): boolean {
  return agent.visual === 'needs_approval' || agent.pendingApprovals.length > 0;
}

export class ReactionTracker {
  private readonly seen = new Map<string, Seen>();

  observe(agent: ReactionAgentView, nowMs: number): ReactionEvent[] {
    const id = agent.config.id;
    const key = agent.lastTest ? `${agent.lastTest.toolUseId}@${agent.lastTest.ts}` : null;
    let s = this.seen.get(id);
    if (!s) {
      // Baseline: a result that is fresh counts (a test finished a moment ago), an old one does
      // not.
      s = {
        testKey: agent.lastTest && nowMs - agent.lastTest.ts > FRESH_TEST_MS ? key : null,
        turnStartedAt: agent.busy ? nowMs : null,
        waitingSince: needsOwner(agent) ? nowMs : null,
        waitingFired: false,
        visual: agent.visual,
      };
      this.seen.set(id, s);
      if (key !== null && s.testKey === null) return this.testEvent(agent, s, key);
      return [];
    }
    const events: ReactionEvent[] = [];
    if (key !== s.testKey) {
      events.push(...this.testEvent(agent, s, key));
    }
    // Turns: started when busy flips on, ended when it flips off
    if (agent.busy && s.turnStartedAt === null) s.turnStartedAt = nowMs;
    if (!agent.busy && s.turnStartedAt !== null) {
      const seconds = (nowMs - s.turnStartedAt) / 1000;
      s.turnStartedAt = null;
      if (agent.visual !== 'error' && agent.visual !== 'blocked')
        events.push({ kind: 'turnEnded', seconds });
    }
    // Waiting on the user: the clock starts when the need begins and restarts after it was answered
    if (needsOwner(agent)) {
      if (s.waitingSince === null) {
        s.waitingSince = nowMs;
        s.waitingFired = false;
      }
    } else {
      s.waitingSince = null;
      s.waitingFired = false;
    }
    s.visual = agent.visual;
    return events;
  }

  /** Call about once a second with every agent: raises `waitingLong` once per wait */
  tick(
    agents: readonly ReactionAgentView[],
    nowMs: number,
  ): { agentId: string; event: ReactionEvent }[] {
    const out: { agentId: string; event: ReactionEvent }[] = [];
    for (const agent of agents) {
      const s = this.seen.get(agent.config.id);
      if (!s || s.waitingSince === null || s.waitingFired) continue;
      if (!needsOwner(agent)) continue;
      const seconds = (nowMs - s.waitingSince) / 1000;
      if (seconds >= WAITING_LONG_S) {
        s.waitingFired = true;
        out.push({ agentId: agent.config.id, event: { kind: 'waitingLong', seconds } });
      }
    }
    return out;
  }

  forget(agentId: string): void {
    this.seen.delete(agentId);
  }

  private testEvent(agent: ReactionAgentView, s: Seen, key: string | null): ReactionEvent[] {
    s.testKey = key;
    const test = agent.lastTest;
    if (!test) return [];
    return [{ kind: test.passed ? 'testPass' : 'testFail' }];
  }
}
