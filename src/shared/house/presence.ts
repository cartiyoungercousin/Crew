import type { VisualState } from '../agent';
import type { Spot } from './spots';

export const PRESENCE_STATES = ['working', 'waiting', 'idle', 'sleeping', 'offline'] as const;
export type CoarsePresence = (typeof PRESENCE_STATES)[number];

// An idle agent falls asleep only after this long, at night.
export const SLEEP_IDLE_MS = 10 * 60 * 1000;
export const SLEEP_FROM_HOUR = 23;
export const SLEEP_TO_HOUR = 7;

export function isSleepHour(hour: number): boolean {
  return hour >= SLEEP_FROM_HOUR || hour < SLEEP_TO_HOUR;
}

export interface PresenceInput {
  visual: VisualState;
  /** Local hour of the day, 0..24 (fractions allowed) */
  hour: number;
  idleMs: number;
  // The agent is not in the house at all (a viewer shows an empty chair).
  offline?: boolean;
}

export function presenceOf(input: PresenceInput): CoarsePresence {
  if (input.offline) return 'offline';
  switch (input.visual) {
    case 'thinking':
    case 'reading':
    case 'editing':
    case 'running':
    case 'web':
    case 'subagent':
      return 'working';
    case 'needs_approval':
    case 'blocked':
    case 'error':
      return 'waiting';
    case 'done':
      return 'idle';
    case 'idle':
      return isSleepHour(input.hour) && input.idleMs >= SLEEP_IDLE_MS ? 'sleeping' : 'idle';
  }
}

export type SpotType = 'work' | 'leisure' | 'sleep';

export interface PresencePlan {
  presence: CoarsePresence;
  spotType: SpotType | null;
  /** Stands at the spot instead of sitting (waiting for the user) */
  standing: boolean;
  alert: boolean;
  /** Walks to the spot fast (approval and error) */
  urgent: boolean;
}

export function planFor(input: PresenceInput): PresencePlan {
  const presence = presenceOf(input);
  switch (presence) {
    case 'working':
      return { presence, spotType: 'work', standing: false, alert: false, urgent: false };
    case 'waiting':
      return {
        presence,
        spotType: 'work',
        standing: true,
        alert: true,
        urgent: input.visual === 'needs_approval' || input.visual === 'error',
      };
    case 'idle':
      return { presence, spotType: 'leisure', standing: false, alert: false, urgent: false };
    case 'sleeping':
      return { presence, spotType: 'sleep', standing: false, alert: false, urgent: false };
    case 'offline':
      return { presence, spotType: null, standing: false, alert: false, urgent: false };
  }
}

export interface SpotRequest {
  type: SpotType;
  // the user pinned this agent to a work-spot item (its uid). Preferred for work.
  pinUid?: string | null;
  // The agent's current level (leisure prefers its own floor).
  level?: number;
  stayAt?: number | null;
  // Spots other agents hold.
  taken: ReadonlySet<number>;
  // Uniform [0, 1) to pick among equally good leisure spots; omit for the first.
  random?: () => number;
}

export function chooseSpot(spots: readonly Spot[], req: SpotRequest): Spot | null {
  const free = (s: Spot): boolean => !req.taken.has(s.index);
  if (req.stayAt != null) {
    const here = spots.find((s) => s.index === req.stayAt);
    const fits =
      here &&
      (req.type === 'work'
        ? here.kind === 'work' || here.kind === 'sofa'
        : req.type === 'sleep'
          ? here.kind === 'bed' || here.kind === 'sofa'
          : here.kind === 'station');
    if (here && fits && free(here)) return here;
  }
  if (req.type === 'work') {
    const work = spots.filter((s) => s.kind === 'work' && free(s));
    const pinned = req.pinUid ? work.filter((s) => s.itemUid === req.pinUid) : [];
    const tiers: Spot[][] = [
      pinned,
      work.filter((s) => s.roomKind === 'office'),
      work.filter((s) => s.level < 0),
      work.filter((s) => s.roomKind === 'kitchen'),
      work,
      spots.filter((s) => s.kind === 'sofa' && free(s)),
    ];
    return tiers.find((t) => t.length > 0)?.[0] ?? null;
  }
  if (req.type === 'sleep') {
    return (
      spots.find((s) => s.kind === 'bed' && free(s)) ??
      spots.find((s) => s.kind === 'sofa' && free(s)) ??
      null
    );
  }
  const stations = spots.filter((s) => s.kind === 'station' && free(s));
  if (stations.length === 0) return null;
  const level = req.level ?? 0;
  const best = Math.min(...stations.map((s) => Math.abs(s.level - level)));
  const near = stations.filter((s) => Math.abs(s.level - level) === best);
  return near[Math.min(near.length - 1, Math.floor((req.random?.() ?? 0) * near.length))] ?? null;
}

export const PRESENCE_MIN_INTERVAL_MS = 5000;

export class PresenceDebouncer {
  private last: string | null = null;
  private lastSentAt = -Infinity;
  private pending: string | null = null;

  constructor(private readonly minIntervalMs = PRESENCE_MIN_INTERVAL_MS) {}

  // offer the newest frame's content key; returns true when it should be sent now.
  offer(key: string, now: number): boolean {
    if (key === this.last) {
      this.pending = null;
      return false;
    }
    if (now - this.lastSentAt >= this.minIntervalMs) {
      this.last = key;
      this.pending = null;
      this.lastSentAt = now;
      return true;
    }
    this.pending = key;
    return false;
  }

  due(now: number): string | null {
    if (this.pending === null || now - this.lastSentAt < this.minIntervalMs) return null;
    const key = this.pending;
    this.last = key;
    this.pending = null;
    this.lastSentAt = now;
    return key;
  }
}
