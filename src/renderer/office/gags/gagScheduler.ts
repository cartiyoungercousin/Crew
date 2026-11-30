import type { VisualState } from '@shared/agent';

export const GAG_NAMES = ['pugChair', 'catNap', 'chairSpin', 'penTap', 'coffeeWobble'] as const;
export type GagName = (typeof GAG_NAMES)[number];

export type GagKind = 'person' | 'pug' | 'cat' | 'otherAnimal';

export interface GagActorInfo {
  id: string;
  kind: GagKind;
  visual: VisualState;
  stateFor: number;
  seated: boolean;
  away: boolean;
  /** has a desk and a chair in this room */
  hasDesk: boolean;
  shown: boolean;
  tasked: boolean;
  // The agent waits for the user (an approval is pending, or a call is ringing).
  needsYou: boolean;
  hasHands: boolean;
}

export interface GagSnapshot {
  actors: readonly GagActorInfo[];
  reducedMotion: boolean;
  focus: boolean;
  officeBusy: boolean;
  bubbleOpen: boolean;
}

// Which actors a gag uses: the performer, and for the two visiting gags the one whose chair or
// keyboard it uses.
export interface GagPlan {
  gag: GagName;
  actorId: string;
  // The agent whose chair (pug) or keyboard (cat) it is; the cat's own id when it naps on its own
  // desk
  hostId?: string;
}

export interface GagRule {
  cooldownS: number;
  weight: number;
}

export const GAG_RULES: Readonly<Record<GagName, GagRule>> = {
  pugChair: { cooldownS: 8 * 60, weight: 1.5 },
  catNap: { cooldownS: 8 * 60, weight: 2 },
  chairSpin: { cooldownS: 5 * 60, weight: 3 },
  penTap: { cooldownS: 4 * 60, weight: 3 },
  coffeeWobble: { cooldownS: 6 * 60, weight: 2 },
};

export const FIRST_GAG_DELAY_S = 3 * 60;
/** Between the end of one gag and the start of the next */
export const GLOBAL_GAP_S = 90;
export const CHECK_EVERY_S = 5;
export const FIRE_CHANCE = 0.011;

export const SETTLED_S = {
  idle: 20,
  thinking: 4,
  host: 15,
} as const;

/** mulberry32: a small seeded generator (the scheduler never touches Math.random) */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function free(a: GagActorInfo): boolean {
  return a.shown && !a.tasked && !a.needsYou && a.hasDesk;
}

export class GagScheduler {
  private readonly startedAt = new Map<GagName, number>();
  private openedAt: number;
  private lastEnd = -Infinity;
  private nextCheck: number;
  private runningGag: GagName | null = null;

  constructor(
    private readonly rng: () => number = Math.random,
    now = 0,
  ) {
    this.openedAt = now;
    this.nextCheck = now + FIRST_GAG_DELAY_S;
  }

  get running(): GagName | null {
    return this.runningGag;
  }

  static blocked(s: GagSnapshot): boolean {
    return (
      s.reducedMotion || s.focus || s.officeBusy || s.bubbleOpen || s.actors.some((a) => a.needsYou)
    );
  }

  private cooled(gag: GagName, now: number): boolean {
    const at = this.startedAt.get(gag);
    return at === undefined || now - at >= GAG_RULES[gag].cooldownS;
  }

  candidates(s: GagSnapshot, now: number): GagPlan[] {
    if (this.runningGag !== null) return [];
    if (now - this.openedAt < FIRST_GAG_DELAY_S) return [];
    if (now - this.lastEnd < GLOBAL_GAP_S) return [];
    return this.eligible(s).filter((plan) => this.cooled(plan.gag, now));
  }

  eligible(s: GagSnapshot, relaxed = false): GagPlan[] {
    if (GagScheduler.blocked(s)) return [];
    const out: GagPlan[] = [];
    const idleFor = relaxed ? 0 : SETTLED_S.idle;
    const thinkFor = relaxed ? 0 : SETTLED_S.thinking;
    const hostFor = relaxed ? 0 : SETTLED_S.host;
    const idleLongEnough = (a: GagActorInfo) =>
      a.visual === 'idle' && a.stateFor >= idleFor && a.seated;
    const thinkingLongEnough = (a: GagActorInfo) =>
      a.visual === 'thinking' && a.stateFor >= thinkFor && a.seated;

    for (const a of s.actors) {
      if (!free(a)) continue;
      if (a.kind === 'person') {
        if (thinkingLongEnough(a)) out.push({ gag: 'chairSpin', actorId: a.id });
        if (a.hasHands && thinkingLongEnough(a)) out.push({ gag: 'penTap', actorId: a.id });
        if (a.hasHands && idleLongEnough(a)) out.push({ gag: 'coffeeWobble', actorId: a.id });
      }
      if (a.kind === 'pug' && idleLongEnough(a)) {
        // an empty chair: another agent's, away from its desk, not walking, not in a task of its
        // own
        for (const host of s.actors) {
          if (host.id === a.id || !free(host) || !host.away) continue;
          out.push({ gag: 'pugChair', actorId: a.id, hostId: host.id });
        }
      }
      if (a.kind === 'cat' && idleLongEnough(a)) {
        // another agent that has been idle at its desk a while, else the cat's own keyboard
        const hosts = s.actors.filter(
          (h) =>
            h.id !== a.id &&
            free(h) &&
            h.seated &&
            h.visual === 'idle' &&
            h.stateFor >= hostFor &&
            h.kind !== 'cat',
        );
        if (hosts.length > 0)
          for (const host of hosts) out.push({ gag: 'catNap', actorId: a.id, hostId: host.id });
        else out.push({ gag: 'catNap', actorId: a.id, hostId: a.id });
      }
    }
    return out;
  }

  pick(s: GagSnapshot, now: number): GagPlan | null {
    if (now < this.nextCheck) return null;
    this.nextCheck = now + CHECK_EVERY_S;
    if (this.rng() >= FIRE_CHANCE) return null;
    return this.choose(s, now);
  }

  /** Choose among the candidates now (no roll): the dev hook and the tests use it */
  choose(s: GagSnapshot, now: number): GagPlan | null {
    const list = this.candidates(s, now);
    if (list.length === 0) return null;
    // one weight per gag, spread over its candidate plans (a gag with many hosts is not likelier
    // for it)
    const perGag = new Map<GagName, GagPlan[]>();
    for (const plan of list) {
      const arr = perGag.get(plan.gag) ?? [];
      arr.push(plan);
      perGag.set(plan.gag, arr);
    }
    const gags = [...perGag.keys()];
    const total = gags.reduce((sum, g) => sum + GAG_RULES[g].weight, 0);
    let r = this.rng() * total;
    let chosen = gags[gags.length - 1]!;
    for (const g of gags) {
      r -= GAG_RULES[g].weight;
      if (r < 0) {
        chosen = g;
        break;
      }
    }
    const plans = perGag.get(chosen)!;
    return plans[Math.floor(this.rng() * plans.length) % plans.length]!;
  }

  started(plan: GagPlan, now: number): void {
    this.runningGag = plan.gag;
    this.startedAt.set(plan.gag, now);
  }

  finished(now: number): void {
    this.runningGag = null;
    this.lastEnd = now;
  }

  reset(now: number): void {
    this.startedAt.clear();
    this.runningGag = null;
    this.lastEnd = -Infinity;
    this.nextCheck = now + FIRST_GAG_DELAY_S;
    this.openedAt = now;
  }
}
