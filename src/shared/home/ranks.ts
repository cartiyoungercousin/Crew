// Ranks: a small, calm layer on top of Beans

import { EARN_REASONS, type LedgerEntry } from './economy';
import type { UiMode } from '../uiMode';

export interface Rank {
  id: string;
  name: string;
  threshold: number;
  color: string;
  perk: string;
}

export const RANKS: readonly Rank[] = [
  { id: 'decaf', name: 'Decaf', threshold: 0, color: '#aab4a0', perk: 'A mug beside your Beans' },
  {
    id: 'drip',
    name: 'Drip',
    threshold: 100,
    color: '#c8a678',
    perk: 'Your rank on the Wrapped card',
  },
  {
    id: 'pour-over',
    name: 'Pour-over',
    threshold: 400,
    color: '#d39b52',
    perk: 'A honey-coloured mug',
  },
  {
    id: 'americano',
    name: 'Americano',
    threshold: 1_200,
    color: '#b9763a',
    perk: 'A caramel mug',
  },
  {
    id: 'espresso',
    name: 'Espresso',
    threshold: 3_000,
    color: '#8f522b',
    perk: 'A soft glow around your mug',
  },
  {
    id: 'double-shot',
    name: 'Double shot',
    threshold: 6_500,
    color: '#6a381f',
    perk: 'A dark-roast mug',
  },
  {
    id: 'cortado',
    name: 'Cortado',
    threshold: 12_000,
    color: '#c8643c',
    perk: 'A rank-coloured frame on the Wrapped card',
  },
  {
    id: 'flat-white',
    name: 'Flat white',
    threshold: 24_000,
    color: '#dba24a',
    perk: 'A butter-cream mug',
  },
  {
    id: 'barista',
    name: 'Barista',
    threshold: 50_000,
    color: '#e0b030',
    perk: 'A gold rim on your mug',
  },
  {
    id: 'master-roaster',
    name: 'Master Roaster',
    threshold: 120_000,
    color: '#f2b705',
    perk: 'A gold mug and a gold frame on the Wrapped card',
  },
];

export const TOP_RANK_INDEX = RANKS.length - 1;

export const RANK_FEATURES = {
  /** The rank's name on the Wrapped card */
  wrappedTitle: 1,
  /** A soft glow around the mug */
  glow: 4,
  wrappedFrame: 6,
  goldRim: 8,
} as const;

export function rankFeatures(index: number): {
  glow: boolean;
  goldRim: boolean;
  wrappedTitle: boolean;
  wrappedFrame: boolean;
} {
  return {
    glow: index >= RANK_FEATURES.glow,
    goldRim: index >= RANK_FEATURES.goldRim,
    wrappedTitle: index >= RANK_FEATURES.wrappedTitle,
    wrappedFrame: index >= RANK_FEATURES.wrappedFrame,
  };
}

// What the Wrapped card shows for the rank at `index` (a perk)
export function wrappedRank(index: number): { name: string; color: string; frame: boolean } | null {
  const f = rankFeatures(index);
  if (!f.wrappedTitle) return null;
  const r = rankAt(index);
  return { name: r.name, color: r.color, frame: f.wrappedFrame };
}

export function rankAt(index: number): Rank {
  return RANKS[Math.max(0, Math.min(TOP_RANK_INDEX, Math.floor(index) || 0))]!;
}

function whole(n: number): number {
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export function rankIndexFor(lifetime: number): number {
  const earned = whole(lifetime);
  let index = 0;
  for (let i = 1; i < RANKS.length; i++) {
    if (earned >= RANKS[i]!.threshold) index = i;
  }
  return index;
}

export function lifetimeEarned(
  entries: readonly Pick<LedgerEntry, 'currency' | 'amount' | 'reason'>[],
): number {
  let total = 0;
  for (const e of entries) {
    if (e.currency === 'beans' && e.amount > 0 && EARN_REASONS.includes(e.reason))
      total += e.amount;
  }
  return total;
}

export interface RankProgress {
  index: number;
  rank: Rank;
  next: Rank | null;
  lifetime: number;
  toGo: number;
  fraction: number;
}

export function rankProgress(lifetime: number): RankProgress {
  const earned = whole(lifetime);
  const index = rankIndexFor(earned);
  const rank = RANKS[index]!;
  const next = RANKS[index + 1] ?? null;
  if (!next) return { index, rank, next: null, lifetime: earned, toGo: 0, fraction: 1 };
  const span = next.threshold - rank.threshold;
  return {
    index,
    rank,
    next,
    lifetime: earned,
    toGo: next.threshold - earned,
    fraction: Math.max(0, Math.min(1, (earned - rank.threshold) / span)),
  };
}

/** A perk as words inside a sentence: "a caramel mug", "your rank on the Wrapped card" */
export function perkPhrase(rank: Rank): string {
  return rank.perk.charAt(0).toLowerCase() + rank.perk.slice(1);
}

// "Rank 4 of 10": where a rank sits on the ladder, counted from 1.
export function rankStepLabel(index: number): string {
  const i = Math.max(0, Math.min(TOP_RANK_INDEX, Math.floor(index) || 0));
  return `Rank ${i + 1} of ${RANKS.length}`;
}

// What the next rank brings, in plain words ("Espresso unlocks a soft glow around your mug."); null
// at the top.
export function nextUnlockText(progress: RankProgress): string | null {
  return progress.next ? `${progress.next.name} unlocks ${perkPhrase(progress.next)}.` : null;
}

/** "Cortado", "Master Roaster": the word after "You're a" */
export function indefinite(name: string): string {
  return /^[aeiou]/i.test(name) ? `an ${name}` : `a ${name}`;
}

export const PACE = { regular: 400, heavy: 1_100 } as const;

export interface PacingRow {
  index: number;
  name: string;
  threshold: number;
  /** Whole days of earning, rounded up (1 = within the first day) */
  regularDays: number;
  heavyDays: number;
}

export function daysToEarn(beans: number, perDay: number): number {
  return Math.max(1, Math.ceil(whole(beans) / perDay));
}

export function pacingTable(): PacingRow[] {
  return RANKS.map((r, index) => ({
    index,
    name: r.name,
    threshold: r.threshold,
    regularDays: r.threshold === 0 ? 0 : daysToEarn(r.threshold, PACE.regular),
    heavyDays: r.threshold === 0 ? 0 : daysToEarn(r.threshold, PACE.heavy),
  }));
}

export interface RankMemory {
  announced: number;
}

export interface RankMoment {
  kind: 'rankup' | 'welcome';
  /** index of the rank to announce */
  rank: number;
  agentId: string | null;
}

export interface RankSettle {
  memory: RankMemory;
  moment: RankMoment | null;
}

export function settleRank(
  memory: RankMemory | null,
  lifetime: number,
  agentId: string | null = null,
): RankSettle {
  const index = rankIndexFor(lifetime);
  if (memory === null) {
    return {
      memory: { announced: index },
      moment: index >= 1 ? { kind: 'welcome', rank: index, agentId: null } : null,
    };
  }
  const announced = Math.max(0, Math.min(TOP_RANK_INDEX, Math.floor(memory.announced) || 0));
  if (index > announced) {
    return { memory: { announced: index }, moment: { kind: 'rankup', rank: index, agentId } };
  }
  return { memory: { announced }, moment: null };
}

export function isRankMemory(v: unknown): v is RankMemory {
  return (
    typeof v === 'object' &&
    v !== null &&
    typeof (v as { announced?: unknown }).announced === 'number' &&
    Number.isInteger((v as { announced: number }).announced) &&
    (v as { announced: number }).announced >= 0
  );
}

// Ranks are part of Beans: the Professional interface shows neither.
export function ranksVisible(mode: UiMode): boolean {
  return mode !== 'pro';
}

export interface RankMomentGate {
  // Focus mode is on: nothing may interrupt.
  focus: boolean;
  quietHours: boolean;
  reducedMotion: boolean;
}

export function rankMomentGate(g: RankMomentGate): {
  toast: boolean;
  chime: boolean;
  reaction: boolean;
} {
  const quiet = g.focus || g.quietHours;
  return { toast: !quiet, chime: !quiet, reaction: !quiet && !g.reducedMotion };
}

export function rankMomentText(
  moment: RankMoment,
  lifetime: number,
): {
  kicker: string;
  title: string;
  description: string;
} {
  const rank = rankAt(moment.rank);
  const shown = new Intl.NumberFormat('en-US').format(whole(lifetime));
  return moment.kind === 'welcome'
    ? {
        kicker: 'Your rank',
        title: `You're ${indefinite(rank.name)}`,
        description: 'Ranks follow the Beans you earn, so spending never lowers one.',
      }
    : {
        kicker: 'New rank',
        title: rank.name,
        description: `Unlocked: ${perkPhrase(rank)}. ${shown} Beans earned.`,
      };
}
