import { describe, expect, it } from 'vitest';
import { RANKS } from '../home/ranks';
import {
  TOP_CARD,
  TOP_RANK_CARD,
  WRAPPED_CARDS,
  cardForTokens,
  cardLine,
  cardShelves,
  hasCard,
  howToReach,
  nextCardLine,
  reachedCard,
  shownCard,
} from './cards';
import type { WrappedFeats } from './types';

const NONE: WrappedFeats = {
  streakDays: 0,
  busiestDayTurns: 0,
  approvals: 0,
  testsPassed: 0,
  agents: 0,
  projects: 0,
  agentMs: 0,
  days: 0,
};
const at = (id: string): number => WRAPPED_CARDS.findIndex((c) => c.id === id);

describe('the cards and what reaches them', () => {
  it('has one card for each rank, in the same order, then six beyond and eight special, each with its own name', () => {
    expect(WRAPPED_CARDS.slice(0, 10).map((c) => c.id)).toEqual(RANKS.map((r) => r.id));
    expect(WRAPPED_CARDS.map((c) => c.group)).toEqual([
      ...Array<string>(10).fill('rank'),
      ...Array<string>(6).fill('beyond'),
      ...Array<string>(8).fill('special'),
    ]);
    expect(new Set(WRAPPED_CARDS.map((c) => c.name)).size).toBe(24);
    expect(new Set(WRAPPED_CARDS.map((c) => c.id)).size).toBe(24);
    expect([TOP_RANK_CARD, TOP_CARD]).toEqual([9, 15]);
  });

  it('the thresholds are this table (millions), and each step is at least twice the one before', () => {
    const tokens = WRAPPED_CARDS.slice(0, TOP_CARD + 1).map((c) => c.tokens!);
    expect(tokens.map((t) => t / 1e6)).toEqual([
      0, 5, 30, 100, 250, 600, 1500, 4000, 10_000, 25_000, 50_000, 100_000, 250_000, 500_000,
      1_000_000, 2_500_000,
    ]);
    for (let i = 2; i < tokens.length; i++)
      expect(tokens[i]! / tokens[i - 1]!).toBeGreaterThanOrEqual(2);
    expect(WRAPPED_CARDS.slice(TOP_CARD + 1).every((c) => c.tokens === null)).toBe(true);
  });

  it('tokens reach a card exactly at its threshold, and never a special one', () => {
    WRAPPED_CARDS.slice(0, TOP_CARD + 1).forEach((c, i) => {
      expect(cardForTokens(c.tokens!), c.id).toBe(i);
      if (i > 0) expect(cardForTokens(c.tokens! - 1), c.id).toBe(i - 1);
    });
    expect(cardForTokens(1e15)).toBe(TOP_CARD);
    expect(cardForTokens(Number.NaN)).toBe(0);
    expect(cardForTokens(-5)).toBe(0);
  });

  it('the higher of rank and tokens counts, and a rank never reaches beyond the ranks', () => {
    expect(reachedCard(4, 0)).toBe(4);
    expect(reachedCard(1, 2e9)).toBe(6);
    expect(reachedCard(8, 2e9)).toBe(8);
    expect(reachedCard(null, 40e6)).toBe(2);
    expect(reachedCard(99, 0)).toBe(TOP_RANK_CARD);
    expect(reachedCard(0, 3e12)).toBe(TOP_CARD);
  });

  it('each special card is earned by its own fact, exactly at its number', () => {
    const just: Record<string, [Partial<WrappedFeats>, Partial<WrappedFeats>]> = {
      cherry: [{ streakDays: 30 }, { streakDays: 29 }],
      ember: [{ busiestDayTurns: 100 }, { busiestDayTurns: 99 }],
      'black-and-cream': [{ approvals: 1000 }, { approvals: 999 }],
      amber: [{ testsPassed: 1000 }, { testsPassed: 999 }],
      porcelain: [{ agents: 12 }, { agents: 11 }],
      mokume: [{ projects: 10 }, { projects: 9 }],
      walnut: [{ agentMs: 500 * 3_600_000 }, { agentMs: 500 * 3_600_000 - 1 }],
      verdigris: [{ days: 365 }, { days: 364 }],
    };
    for (const [id, [yes, no]] of Object.entries(just)) {
      expect(hasCard(at(id), TOP_CARD, { ...NONE, ...yes }), id).toBe(true);
      expect(hasCard(at(id), TOP_CARD, { ...NONE, ...no }), id).toBe(false);
      const others = WRAPPED_CARDS.filter((_, i) => hasCard(i, 0, { ...NONE, ...yes }) && i > 0);
      expect(others.map((c) => c.id)).toEqual([id]);
    }
    expect(Object.keys(just)).toHaveLength(8);
  });

  it('a picked card is shown only when the owner has it; Automatic is the furthest and never a special one', () => {
    const feats = { ...NONE, streakDays: 40 };
    expect(shownCard(6, null, feats)).toBe(6);
    expect(shownCard(6, 'drip', feats)).toBe(1);
    expect(shownCard(6, 'barista', feats)).toBe(6);
    expect(shownCard(6, 'cherry', feats)).toBe(at('cherry'));
    expect(shownCard(6, 'amber', feats)).toBe(6);
    expect(shownCard(6, 'cherry', null)).toBe(6);
    expect(shownCard(6, 'platinum', feats)).toBe(6);
  });

  it('shows a new owner no wall of locks: their card, the next, the first beyond, and what can be earned', () => {
    const [rank, beyond, special] = cardShelves(0, NONE);
    expect(rank).toMatchObject({ cards: [0, 1], more: 8 });
    expect(beyond).toMatchObject({ cards: [10], more: 5 });
    expect(special).toMatchObject({
      cards: [at('cherry'), at('ember'), at('black-and-cream')],
      more: 5,
    });
    // the special ones shown are the nearest
    const near = cardShelves(0, { ...NONE, agents: 9, testsPassed: 400, days: 20 })[2]!;
    expect(near.cards).toEqual([at('porcelain'), at('amber'), at('verdigris')]);
    const [r2, b2, s2] = cardShelves(11, { ...NONE, projects: 12 });
    expect(r2).toMatchObject({ cards: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], more: 0 });
    expect(b2).toMatchObject({ cards: [10, 11, 12], more: 3 });
    expect(s2!.cards[0]).toBe(at('mokume')); // the ones they have come first
    expect(cardShelves(TOP_CARD, NONE)[1]).toMatchObject({ more: 0 });
  });

  it('says it plainly', () => {
    expect(cardLine(4)).toBe('Copper card, from Espresso');
    expect(cardLine(TOP_CARD)).toBe('Crystal card, beyond the ranks');
    expect(cardLine(at('amber'))).toBe('Amber card, a special one');
    expect(nextCardLine(4)).toBe(
      'Next: Black and copper card, reach Double shot, or 600M tokens in all',
    );
    expect(nextCardLine(9)).toBe('Next: Meteorite card, reach 50B tokens in all');
    expect(nextCardLine(14)).toBe('Next: Crystal card, reach 2.5T tokens in all');
    expect(nextCardLine(TOP_CARD)).toBeNull();
    expect(howToReach(6)).toBe('reach Cortado, or 1.5B tokens in all');
    expect(howToReach(at('ember'))).toBe('finish 100 turns in one day');
  });
});
