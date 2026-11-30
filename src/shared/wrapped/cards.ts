import type { WrappedFeats } from './types';
import { RANKS } from '../home/ranks';

export type CardGroup = 'rank' | 'beyond' | 'special';

export interface WrappedCard {
  id: string;
  name: string;
  group: CardGroup;
  tokens: number | null;
  how?: string;
  need?: { fact: keyof WrappedFeats; at: number };
}

const M = 1_000_000;
const B = 1_000 * M;
const T = 1_000 * B;

export const WRAPPED_CARDS: readonly WrappedCard[] = [
  { id: 'decaf', name: 'Pewter card', group: 'rank', tokens: 0 },
  { id: 'drip', name: 'Steel card', group: 'rank', tokens: 5 * M },
  { id: 'pour-over', name: 'Bronze card', group: 'rank', tokens: 30 * M },
  { id: 'americano', name: 'Blued steel card', group: 'rank', tokens: 100 * M },
  { id: 'espresso', name: 'Copper card', group: 'rank', tokens: 250 * M },
  { id: 'double-shot', name: 'Black and copper card', group: 'rank', tokens: 600 * M },
  { id: 'cortado', name: 'Gold card', group: 'rank', tokens: 1.5 * B },
  { id: 'flat-white', name: 'Pearl card', group: 'rank', tokens: 4 * B },
  { id: 'barista', name: 'Emerald card', group: 'rank', tokens: 10 * B },
  { id: 'master-roaster', name: 'Damascus card', group: 'rank', tokens: 25 * B },
  // beyond the ranks: tokens alone.
  { id: 'meteorite', name: 'Meteorite card', group: 'beyond', tokens: 50 * B },
  { id: 'abalone', name: 'Abalone card', group: 'beyond', tokens: 100 * B },
  { id: 'stained-glass', name: 'Stained glass card', group: 'beyond', tokens: 250 * B },
  { id: 'kintsugi', name: 'Kintsugi card', group: 'beyond', tokens: 500 * B },
  { id: 'night-sky', name: 'Night sky card', group: 'beyond', tokens: 1 * T },
  { id: 'crystal', name: 'Crystal card', group: 'beyond', tokens: 2.5 * T },
  // special: a fact of the user's history, never tokens or rank
  {
    id: 'cherry',
    name: 'Cherry card',
    group: 'special',
    tokens: null,
    how: 'finish a turn on 30 days in a row',
    need: { fact: 'streakDays', at: 30 },
  },
  {
    id: 'ember',
    name: 'Ember card',
    group: 'special',
    tokens: null,
    how: 'finish 100 turns in one day',
    need: { fact: 'busiestDayTurns', at: 100 },
  },
  {
    id: 'black-and-cream',
    name: 'Black and cream card',
    group: 'special',
    tokens: null,
    how: 'answer 1,000 approvals',
    need: { fact: 'approvals', at: 1000 },
  },
  {
    id: 'amber',
    name: 'Amber card',
    group: 'special',
    tokens: null,
    how: 'pass 1,000 test runs',
    need: { fact: 'testsPassed', at: 1000 },
  },
  {
    id: 'porcelain',
    name: 'Porcelain card',
    group: 'special',
    tokens: null,
    how: 'work with 12 different agents',
    need: { fact: 'agents', at: 12 },
  },
  {
    id: 'mokume',
    name: 'Mokume card',
    group: 'special',
    tokens: null,
    how: 'work in 10 projects',
    need: { fact: 'projects', at: 10 },
  },
  {
    id: 'walnut',
    name: 'Walnut card',
    group: 'special',
    tokens: null,
    how: 'reach 500 hours of agent time',
    need: { fact: 'agentMs', at: 500 * 3_600_000 },
  },
  {
    id: 'verdigris',
    name: 'Verdigris card',
    group: 'special',
    tokens: null,
    how: 'work with Crew for a year',
    need: { fact: 'days', at: 365 },
  },
];

export const TOP_RANK_CARD = RANKS.length - 1;
export const TOP_CARD = WRAPPED_CARDS.filter((c) => c.tokens !== null).length - 1;

const clampTo = (i: number, top: number): number =>
  Number.isFinite(i) ? Math.max(0, Math.min(top, Math.floor(i))) : 0;

export const cardAt = (index: number): WrappedCard =>
  WRAPPED_CARDS[clampTo(index, WRAPPED_CARDS.length - 1)]!;

export function cardForTokens(tokens: number): number {
  let index = 0;
  for (let i = 1; i <= TOP_CARD; i++) if (tokens >= WRAPPED_CARDS[i]!.tokens!) index = i;
  return index;
}

// The furthest card reached: by rank or by tokens, whichever is higher.
export const reachedCard = (rank: number | null, tokens: number): number =>
  Math.max(clampTo(rank ?? 0, TOP_RANK_CARD), cardForTokens(tokens));

export function hasCard(index: number, reached: number, feats: WrappedFeats | null): boolean {
  const card = WRAPPED_CARDS[index];
  if (!card) return false;
  return card.need ? feats !== null && feats[card.need.fact] >= card.need.at : index <= reached;
}

export function shownCard(
  reached: number,
  pickedId: string | null,
  feats: WrappedFeats | null = null,
): number {
  const picked = pickedId === null ? -1 : WRAPPED_CARDS.findIndex((c) => c.id === pickedId);
  return hasCard(picked, reached, feats) ? picked : clampTo(reached, TOP_CARD);
}

// "250M", "1.5B", "2.5T": a threshold in short.
export const thresholdText = (tokens: number): string =>
  tokens >= T ? `${tokens / T}T` : tokens >= B ? `${tokens / B}B` : `${Math.round(tokens / M)}M`;

export function cardLine(index: number): string {
  const c = cardAt(index);
  if (c.group === 'special') return `${c.name}, a special one`;
  if (c.group === 'beyond') return `${c.name}, beyond the ranks`;
  return `${c.name}, from ${RANKS[clampTo(index, TOP_RANK_CARD)]!.name}`;
}

/** How to get a card, as the end of a sentence: "reach Cortado, or 1.5B tokens in all" */
export function howToReach(index: number): string {
  const c = cardAt(index);
  if (c.how) return c.how;
  if (!c.tokens) return 'everyone starts with this card';
  const all = `${thresholdText(c.tokens)} tokens in all`;
  return c.group === 'beyond' ? `reach ${all}` : `reach ${RANKS[index]!.name}, or ${all}`;
}

/** The line about what comes next, or null when every card on the way is reached */
export function nextCardLine(reached: number): string | null {
  const next = clampTo(reached, TOP_CARD) + 1;
  return next > TOP_CARD ? null : `Next: ${cardAt(next).name}, ${howToReach(next)}`;
}

export interface CardShelf {
  group: CardGroup;
  label: string;
  cards: number[];
  more: number;
}

export function cardShelves(reached: number, feats: WrappedFeats | null): CardShelf[] {
  const of = (group: CardGroup): number[] =>
    WRAPPED_CARDS.flatMap((c, i) => (c.group === group ? [i] : []));
  const steps = (group: CardGroup, label: string): CardShelf => {
    const all = of(group);
    const mine = all.filter((i) => hasCard(i, reached, feats));
    const cards = all.slice(0, Math.min(all.length, mine.length + 1));
    return { group, label, cards, more: all.length - cards.length };
  };
  const special = of('special');
  const mine = special.filter((i) => hasCard(i, reached, feats));
  const near = (i: number): number => {
    const need = WRAPPED_CARDS[i]!.need!;
    return (feats?.[need.fact] ?? 0) / need.at;
  };
  const nearest = special
    .filter((i) => !mine.includes(i))
    .sort((a, b) => near(b) - near(a) || a - b)
    .slice(0, 3);
  return [
    steps('rank', 'By rank'),
    steps('beyond', 'Beyond'),
    {
      group: 'special',
      label: 'Special',
      cards: [...mine, ...nearest],
      more: special.length - mine.length - nearest.length,
    },
  ];
}
