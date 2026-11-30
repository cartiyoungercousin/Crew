// When does a character do something small, and what?

import type { VisualState } from '@shared/agent';
import { seededRandom } from '../gags/gagScheduler';
import {
  ACTIVITIES,
  spotsNeeded,
  type ActivityDef,
  type ActivityId,
  type Body,
  type TripPlace,
} from './activityCatalog';

export { seededRandom };

export interface LivelyActorInfo {
  id: string;
  body: Body;
  hasHands: boolean;
  visual: VisualState;
  /** Seconds the visual state has lasted */
  stateFor: number;
  busyFor: number;
  // Seconds the character has been resting (idle, done).
  idleFor: number;
  // On stage, on its own chair, not walking, not on a handoff, a gag, a reaction or an activity,
  // and has a desk.
  free: boolean;
  away: boolean;
  // In a desk activity right now.
  doing: boolean;
  /** The agent needs the user (an approval is pending, a call is ringing) */
  needsYou: boolean;
  helpers: number;
}

export interface LivelySnapshot {
  actors: readonly LivelyActorInfo[];
  places: Readonly<Record<TripPlace, number>>;
  reducedMotion: boolean;
  // Focus mode is on: the office is dimmed and quiet, and characters stay at their desks (the old
  // behaviour)
  focus: boolean;
  // The window is being looked at (full or steady frame rate): an office nobody watches does not
  // wake itself up
  watched: boolean;
  stageBusy: boolean;
  /** Something else walks on the floor: a handoff run, the user's avatar, a door. A trip waits. */
  trafficBusy: boolean;
  // Local hour of the day, 0..24 (fractions allowed).
  hour: number;
}

export interface LivelyPlan {
  activity: ActivityId;
  actorId: string;
  /** The other character of a chat */
  partnerId?: string;
}

export const CADENCE_S: readonly [number, number] = [20, 60];
export const FIRST_DELAY_S: readonly [number, number] = [6, 26];
export const RETRY_S: readonly [number, number] = [2.5, 5];
// Between two desk activities starting anywhere in the room.
export const DESK_GAP_S = 1.4;
/** Between two trips leaving anywhere in the room */
export const TRIP_GAP_S = 7;
export const TRIP_COOLDOWN_S = 80;
export const RESTING_TRIP_BOOST = 2.2;
export const WORKING_TRIP_SHARE = 0.55;

// How many characters may be away from their desks at once in a room of `n` (3 at most).
export function maxAway(n: number): number {
  if (n <= 0) return 0;
  return Math.min(3, 1 + Math.floor(n / 4));
}

// How many desk activities may play at once in a room of `n` (3 at most
export function maxDoing(n: number): number {
  if (n <= 0) return 0;
  return Math.min(3, Math.max(1, Math.ceil(n / 4)));
}

/** the states in which an agent is working (the working weights, the busy clock) */
export const WORKING_STATES: readonly VisualState[] = [
  'thinking',
  'reading',
  'editing',
  'running',
  'subagent',
];
export const STAY_PUT_STATES: readonly VisualState[] = [
  'needs_approval',
  'error',
  'blocked',
  'web',
];

export const isWorking = (v: VisualState): boolean => WORKING_STATES.includes(v);

export function hash01(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

export function rhythmOf(agentId: string): number {
  return 0.85 + 0.35 * hash01(`rhythm:${agentId}`);
}

/** This character's taste for one activity: 0.55 (rarely) to 1.6 (a favourite). Stable. */
export function tasteFor(agentId: string, activity: ActivityId): number {
  return 0.55 + 1.05 * hash01(`${agentId}:${activity}`);
}

const within = (hour: number, from: number, to: number): boolean => hour >= from && hour < to;

// How the hour of the day tilts one activity (1 = not at all).
export function timeOfDay(activity: ActivityId, hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  switch (activity) {
    case 'coffee':
      if (within(h, 5, 11)) return 1.8;
      if (within(h, 14, 17)) return 1.5;
      if (within(h, 11, 14)) return 1;
      if (within(h, 17, 22)) return 0.8;
      return 0.5;
    case 'window':
      if (within(h, 17, 21)) return 2;
      if (within(h, 5, 8)) return 1.6;
      if (within(h, 21, 24) || within(h, 0, 5)) return 1.2;
      return 0.9;
    case 'chat':
      if (within(h, 12, 14)) return 1.6;
      if (within(h, 9, 12)) return 1.3;
      return 1;
    case 'stretch':
    case 'neckRoll':
    case 'yawn':
    case 'catStretch':
      if (within(h, 13, 17)) return 1.4;
      if (within(h, 17, 24) || within(h, 0, 5)) return 1.25;
      return 1;
    case 'phone':
      return within(h, 12, 14) ? 1.5 : 1;
    case 'sip':
      return within(h, 6, 10) ? 1.4 : 1;
    default:
      return 1;
  }
}

export function mayDoAnything(a: LivelyActorInfo): boolean {
  return a.free && !a.needsYou && !STAY_PUT_STATES.includes(a.visual);
}

export function fits(def: ActivityDef, a: LivelyActorInfo): boolean {
  if (def.body !== a.body) return false;
  if (def.hands && !a.hasHands) return false;
  if (def.needsHelper && a.helpers < 1) return false;
  if (!def.states.includes(a.visual)) return false;
  if (a.stateFor < def.minStateS) return false;
  const working = isWorking(a.visual);
  const need = working ? (def.minBusyS ?? 0) : (def.minIdleS ?? 0);
  return (working ? a.busyFor : a.idleFor) >= need;
}

interface Track {
  nextAt: number;
  rhythm: number;
  // Seconds (scheduler clock) each activity last started for this character.
  last: Map<ActivityId, number>;
  tripEndedAt: number;
}

export class ActivityScheduler {
  private readonly tracks = new Map<string, Track>();
  private lastTripStart = -Infinity;
  private lastDeskStart = -Infinity;

  constructor(private readonly rng: () => number = Math.random) {}

  static blocked(s: LivelySnapshot): boolean {
    return s.reducedMotion || s.focus || !s.watched || s.stageBusy;
  }

  private track(id: string, now: number): Track {
    let t = this.tracks.get(id);
    if (!t) {
      t = {
        nextAt: now + FIRST_DELAY_S[0] + this.rng() * (FIRST_DELAY_S[1] - FIRST_DELAY_S[0]),
        rhythm: rhythmOf(id),
        last: new Map(),
        tripEndedAt: -Infinity,
      };
      this.tracks.set(id, t);
    }
    return t;
  }

  private cadence(t: Track): number {
    return (CADENCE_S[0] + this.rng() * (CADENCE_S[1] - CADENCE_S[0])) * t.rhythm;
  }

  tick(s: LivelySnapshot, now: number): LivelyPlan[] {
    if (ActivityScheduler.blocked(s)) return [];
    const n = s.actors.length;
    if (n === 0) return [];
    const needsSomeone = s.actors.some((a) => a.needsYou);
    const capAway = needsSomeone ? Math.min(1, maxAway(n)) : maxAway(n);
    const capDoing = maxDoing(n);
    let away = 0;
    let doing = 0;
    for (const a of s.actors) {
      if (a.away) away++;
      if (a.doing) doing++;
    }
    const plans: LivelyPlan[] = [];
    const used = new Set<string>();
    const free = new Map<TripPlace, number>(Object.entries(s.places) as [TripPlace, number][]);
    // one desk start and one departure per tick: the gaps below spread them over time
    let deskThisTick = false;
    let tripThisTick = false;
    const order = [...s.actors];
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
    for (const a of order) {
      const t = this.track(a.id, now);
      if (used.has(a.id) || now < t.nextAt) continue;
      if (!mayDoAnything(a)) {
        t.nextAt = now + RETRY_S[0] + this.rng() * (RETRY_S[1] - RETRY_S[0]);
        continue;
      }
      const options: { def: ActivityDef; weight: number; partner?: LivelyActorInfo }[] = [];
      const working = isWorking(a.visual);
      for (const def of ACTIVITIES) {
        if (!fits(def, a)) continue;
        // while the user is needed elsewhere
        if (needsSomeone && def.kind === 'desk' && !def.quiet) continue;
        const last = t.last.get(def.id);
        if (last !== undefined && now - last < def.cooldownS) continue;
        let weight = def.weight * tasteFor(a.id, def.id) * timeOfDay(def.id, s.hour);
        if (def.busyBoostS && working) weight *= Math.min(2.4, 1 + a.busyFor / def.busyBoostS);
        if (def.kind === 'desk') {
          if (deskThisTick || doing >= capDoing) continue;
          if (now - this.lastDeskStart < DESK_GAP_S) continue;
        } else {
          if (s.trafficBusy || tripThisTick) continue;
          // a chat is two characters away
          const cap = def.pair && !needsSomeone ? Math.max(capAway, 2) : capAway;
          if (away + spotsNeeded(def) > cap) continue;
          if (now - this.lastTripStart < TRIP_GAP_S) continue;
          if (now - t.tripEndedAt < TRIP_COOLDOWN_S) continue;
          if (def.place === undefined || (free.get(def.place) ?? 0) < spotsNeeded(def)) continue;
          weight *= working ? WORKING_TRIP_SHARE : RESTING_TRIP_BOOST;
        }
        if (def.pair) {
          const partners = s.actors.filter(
            (b) => b.id !== a.id && !used.has(b.id) && this.canPartner(def, b, now),
          );
          if (partners.length === 0) continue;
          const partner = partners[Math.floor(this.rng() * partners.length)]!;
          options.push({ def, weight, partner });
        } else {
          options.push({ def, weight });
        }
      }
      if (options.length === 0) {
        t.nextAt = now + RETRY_S[0] + this.rng() * (RETRY_S[1] - RETRY_S[0]);
        continue;
      }
      const total = options.reduce((sum, o) => sum + o.weight, 0);
      let r = this.rng() * total;
      let chosen = options[options.length - 1]!;
      for (const o of options) {
        r -= o.weight;
        if (r < 0) {
          chosen = o;
          break;
        }
      }
      const def = chosen.def;
      t.last.set(def.id, now);
      used.add(a.id);
      if (def.kind === 'desk') {
        this.lastDeskStart = now;
        deskThisTick = true;
        t.nextAt = now + this.cadence(t);
      } else {
        this.lastTripStart = now;
        tripThisTick = true;
        // away for the length of the trip, then the usual wait
        t.nextAt = now + TRIP_COOLDOWN_S * 0.4 + this.cadence(t);
      }
      const plan: LivelyPlan = { activity: def.id, actorId: a.id };
      if (chosen.partner) {
        plan.partnerId = chosen.partner.id;
        used.add(chosen.partner.id);
        const pt = this.track(chosen.partner.id, now);
        pt.last.set(def.id, now);
        pt.nextAt = Math.max(pt.nextAt, now + TRIP_COOLDOWN_S * 0.4 + this.cadence(pt));
      }
      plans.push(plan);
      if (deskThisTick && tripThisTick) break;
    }
    return plans;
  }

  private canPartner(def: ActivityDef, b: LivelyActorInfo, now: number): boolean {
    if (!mayDoAnything(b) || !fits(def, b)) return false;
    const t = this.track(b.id, now);
    const last = t.last.get(def.id);
    if (last !== undefined && now - last < def.cooldownS) return false;
    return now - t.tripEndedAt >= TRIP_COOLDOWN_S;
  }

  /** A trip ended (or was cut short): the character may not leave again for TRIP_COOLDOWN_S */
  finished(actorId: string, now: number): void {
    const t = this.tracks.get(actorId);
    if (t) t.tripEndedAt = now;
  }

  // The agent was removed.
  forget(actorId: string): void {
    this.tracks.delete(actorId);
  }

  reset(): void {
    this.tracks.clear();
    this.lastTripStart = -Infinity;
    this.lastDeskStart = -Infinity;
  }
}
