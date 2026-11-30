import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { LedgerEntry } from './economy';
import {
  PACE,
  RANKS,
  RANK_FEATURES,
  TOP_RANK_INDEX,
  daysToEarn,
  lifetimeEarned,
  pacingTable,
  rankFeatures,
  rankIndexFor,
  rankMomentGate,
  nextUnlockText,
  perkPhrase,
  rankMomentText,
  rankProgress,
  rankStepLabel,
  ranksVisible,
  settleRank,
  wrappedRank,
} from './ranks';

const row = (
  reason: LedgerEntry['reason'],
  amount: number,
  currency: LedgerEntry['currency'] = 'beans',
): Pick<LedgerEntry, 'reason' | 'amount' | 'currency'> => ({ reason, amount, currency });

describe('the ladder', () => {
  it('has ten coffee-themed ranks from Decaf to Master Roaster, strictly rising', () => {
    expect(RANKS.map((r) => r.name)).toEqual([
      'Decaf',
      'Drip',
      'Pour-over',
      'Americano',
      'Espresso',
      'Double shot',
      'Cortado',
      'Flat white',
      'Barista',
      'Master Roaster',
    ]);
    expect(RANKS[0]!.threshold).toBe(0);
    for (let i = 1; i < RANKS.length; i++) {
      expect(RANKS[i]!.threshold).toBeGreaterThan(RANKS[i - 1]!.threshold);
    }
    expect(new Set(RANKS.map((r) => r.id)).size).toBe(RANKS.length);
    expect(new Set(RANKS.map((r) => r.color)).size).toBe(RANKS.length);
    for (const r of RANKS) expect(r.perk.length).toBeGreaterThan(5); // one perk each
  });

  it('puts Master Roaster a little past room Level 10 (100,000 cumulative Beans)', () => {
    expect(RANKS[TOP_RANK_INDEX]!.threshold).toBeGreaterThanOrEqual(100_000);
    expect(RANKS[TOP_RANK_INDEX]!.threshold).toBeLessThanOrEqual(150_000);
  });
});

describe('rank from lifetime Beans earned, at the boundaries', () => {
  it('starts at Decaf and treats nonsense as nothing', () => {
    for (const bad of [0, -5, NaN, Infinity, -Infinity]) expect(rankIndexFor(bad)).toBe(0);
    expect(rankIndexFor(0.9)).toBe(0);
  });

  it('is one step lower just under a threshold and reached exactly on it', () => {
    for (let i = 1; i < RANKS.length; i++) {
      const t = RANKS[i]!.threshold;
      expect(rankIndexFor(t - 1)).toBe(i - 1);
      expect(rankIndexFor(t)).toBe(i);
      expect(rankIndexFor(t + 1)).toBe(i);
    }
  });

  it('stays at the top rank beyond the last threshold', () => {
    expect(rankIndexFor(10_000_000)).toBe(TOP_RANK_INDEX);
  });
});

describe('lifetime Beans earned from the ledger', () => {
  it('counts earnings only: spending, refunds, dev grants and Stars are never earned Beans', () => {
    const rows = [
      row('turn_done', 18),
      row('daily_first', 10),
      row('achievement', 50),
      row('purchase', -300),
      row('room_expansion', -100),
      row('refund', 500),
      row('turn_done', 7, 'stars'),
    ];
    expect(lifetimeEarned(rows)).toBe(78);
  });

  it('is not lowered by spending (the rank follows earnings, not the balance)', () => {
    const earned = [row('turn_done', 1000), row('workflow_done', 300)];
    const before = rankIndexFor(lifetimeEarned(earned));
    const afterSpending = rankIndexFor(lifetimeEarned([...earned, row('purchase', -1250)]));
    expect(before).toBe(3); // Americano at 1,200
    expect(afterSpending).toBe(before);
  });
});

describe('progress to the next rank', () => {
  it('says how many Beans to go and how far across the step', () => {
    const p = rankProgress(700);
    expect(p.rank.name).toBe('Pour-over');
    expect(p.next?.name).toBe('Americano');
    expect(p.toGo).toBe(500);
    expect(p.fraction).toBeCloseTo((700 - 400) / (1200 - 400));
  });

  it('is a full bar and nothing to go at the top', () => {
    const p = rankProgress(500_000);
    expect(p.index).toBe(TOP_RANK_INDEX);
    expect(p.next).toBeNull();
    expect(p.toGo).toBe(0);
    expect(p.fraction).toBe(1);
  });

  it('starts empty for a new owner', () => {
    const p = rankProgress(0);
    expect(p.rank.name).toBe('Decaf');
    expect(p.toGo).toBe(100);
    expect(p.fraction).toBe(0);
  });
});

describe('remembering what was announced', () => {
  it('lands a brand-new home on Decaf silently', () => {
    expect(settleRank(null, 0)).toEqual({ memory: { announced: 0 }, moment: null });
  });

  it("retroactive first run: one welcome note for the owner's current rank, never a cascade", () => {
    const first = settleRank(null, 13_000);
    expect(first.memory).toEqual({ announced: 6 });
    expect(first.moment).toEqual({ kind: 'welcome', rank: 6, agentId: null });
    // settling again with what was remembered says nothing
    expect(settleRank(first.memory, 13_000).moment).toBeNull();
  });

  it('fires once per rank and again only for the next one', () => {
    let memory = settleRank(null, 90).memory;
    const up = settleRank(memory, 105, 'agent-a');
    expect(up.moment).toEqual({ kind: 'rankup', rank: 1, agentId: 'agent-a' });
    memory = up.memory;
    expect(settleRank(memory, 105).moment).toBeNull();
    expect(settleRank(memory, 399).moment).toBeNull();
    expect(settleRank(memory, 400, 'agent-b').moment).toMatchObject({ kind: 'rankup', rank: 2 });
  });

  it('is idempotent across restarts: the same remembered rank never announces twice', () => {
    const a = settleRank({ announced: 2 }, 450);
    expect(a.moment).toBeNull();
    const b = settleRank(a.memory, 450);
    expect(b).toEqual(a);
  });

  it('collapses several steps crossed at once (a catch-up) into one moment for the highest', () => {
    const s = settleRank({ announced: 0 }, 3_100, 'x');
    expect(s.moment).toEqual({ kind: 'rankup', rank: 4, agentId: 'x' });
    expect(s.memory.announced).toBe(4);
  });

  it('never moves the remembered rank down', () => {
    expect(settleRank({ announced: 5 }, 100).memory.announced).toBe(5);
  });
});

describe('the words of a moment', () => {
  it('welcomes with "You\'re a Cortado" and an "an" where it belongs', () => {
    expect(rankMomentText({ kind: 'welcome', rank: 6, agentId: null }, 12_500).title).toBe(
      "You're a Cortado",
    );
    expect(rankMomentText({ kind: 'welcome', rank: 3, agentId: null }, 1_300).title).toBe(
      "You're an Americano",
    );
  });

  it('names the new rank and says what it adds', () => {
    const t = rankMomentText({ kind: 'rankup', rank: 4, agentId: null }, 3_005);
    expect(t.kicker).toBe('New rank');
    expect(t.title).toBe('Espresso');
    expect(t.description).toContain('3,005 Beans');
    expect(t.description).toContain('Unlocked: a soft glow around your mug');
  });
});

describe('the words around the ladder', () => {
  it('puts a perk inside a sentence, keeping proper names', () => {
    expect(perkPhrase(RANKS[3]!)).toBe('a caramel mug');
    expect(perkPhrase(RANKS[1]!)).toBe('your rank on the Wrapped card');
  });

  it('counts the ladder from 1', () => {
    expect(rankStepLabel(0)).toBe('Rank 1 of 10');
    expect(rankStepLabel(3)).toBe('Rank 4 of 10');
    expect(rankStepLabel(99)).toBe('Rank 10 of 10');
  });

  it('says what the next rank unlocks, and nothing at the top', () => {
    expect(nextUnlockText(rankProgress(1_250))).toBe(
      'Espresso unlocks a soft glow around your mug.',
    );
    expect(nextUnlockText(rankProgress(200_000))).toBeNull();
  });
});

describe('who sees it, and how loudly', () => {
  it('Professional mode hides ranks (like Beans); Crew mode shows them', () => {
    expect(ranksVisible('pro')).toBe(false);
    expect(ranksVisible('crew')).toBe(true);
  });

  it('Focus mode and quiet hours drop the card, the chime and the cheer', () => {
    expect(rankMomentGate({ focus: true, quietHours: false, reducedMotion: false })).toEqual({
      toast: false,
      chime: false,
      reaction: false,
    });
    expect(rankMomentGate({ focus: false, quietHours: true, reducedMotion: false })).toEqual({
      toast: false,
      chime: false,
      reaction: false,
    });
  });

  it('reduced motion keeps the card and the chime but drops the cheer', () => {
    expect(rankMomentGate({ focus: false, quietHours: false, reducedMotion: true })).toEqual({
      toast: true,
      chime: true,
      reaction: false,
    });
    expect(rankMomentGate({ focus: false, quietHours: false, reducedMotion: false })).toEqual({
      toast: true,
      chime: true,
      reaction: true,
    });
  });
});

describe('the perks', () => {
  it('switch on at the ranks the table says, and only add cosmetics', () => {
    expect(rankFeatures(0)).toEqual({
      glow: false,
      goldRim: false,
      wrappedTitle: false,
      wrappedFrame: false,
    });
    expect(rankFeatures(RANK_FEATURES.wrappedTitle).wrappedTitle).toBe(true);
    expect(rankFeatures(RANK_FEATURES.glow - 1).glow).toBe(false);
    expect(rankFeatures(RANK_FEATURES.glow).glow).toBe(true);
    expect(rankFeatures(RANK_FEATURES.wrappedFrame).wrappedFrame).toBe(true);
    expect(rankFeatures(RANK_FEATURES.goldRim - 1).goldRim).toBe(false);
    expect(rankFeatures(TOP_RANK_INDEX).goldRim).toBe(true);
  });

  it('puts the rank on the Wrapped card from Drip up, framed from Cortado up', () => {
    expect(wrappedRank(0)).toBeNull();
    expect(wrappedRank(1)).toEqual({ name: 'Drip', color: RANKS[1]!.color, frame: false });
    expect(wrappedRank(6)?.frame).toBe(true);
    expect(wrappedRank(TOP_RANK_INDEX)?.name).toBe('Master Roaster');
  });

  it('the perk text of each rank matches what is drawn (title, glow, frame, gold rim are all named)', () => {
    expect(RANKS[RANK_FEATURES.wrappedTitle]!.perk).toMatch(/Wrapped/);
    expect(RANKS[RANK_FEATURES.glow]!.perk).toMatch(/glow/);
    expect(RANKS[RANK_FEATURES.wrappedFrame]!.perk).toMatch(/frame/);
    expect(RANKS[RANK_FEATURES.goldRim]!.perk).toMatch(/gold rim/);
  });
});

describe('the pacing table', () => {
  const table = pacingTable();

  it('has a row per rank with whole days for a regular and a heavy owner', () => {
    expect(table).toHaveLength(RANKS.length);
    for (const r of table) {
      const threshold = RANKS[r.index]!.threshold;
      expect(r.threshold).toBe(threshold);
      if (threshold === 0) continue;
      expect(r.regularDays).toBe(daysToEarn(threshold, PACE.regular));
      expect(r.heavyDays).toBe(daysToEarn(threshold, PACE.heavy));
      expect(r.heavyDays).toBeLessThanOrEqual(r.regularDays);
    }
  });

  it('brings the first three ranks within the first days', () => {
    for (const i of [1, 2, 3]) expect(table[i]!.regularDays).toBeLessThanOrEqual(3);
  });

  it('lands the top rank months out: past room Level 10 for a heavy owner, most of a year for a regular one', () => {
    const top = table[TOP_RANK_INDEX]!;
    expect(top.heavyDays).toBeGreaterThanOrEqual(90);
    expect(top.regularDays).toBeGreaterThanOrEqual(250);
    expect(top.regularDays).toBeLessThanOrEqual(400);
  });

  it.skip('matches the table in docs/COSMETICS_PLAN.md, row for row', () => {
    const doc = readFileSync(resolve(__dirname, '../../../docs/COSMETICS_PLAN.md'), 'utf8');
    const lines = doc.split('\n').filter((l) => l.startsWith('| ') && /\|\s*\d+\s*\|/.test(l));
    const rows = new Map<string, string>();
    for (const l of lines) {
      const cells = l.split('|').map((c) => c.trim());
      if (RANKS.some((r) => r.name === cells[2])) rows.set(cells[2]!, l);
    }
    expect(rows.size).toBe(RANKS.length);
    const fmt = (n: number): string => new Intl.NumberFormat('en-US').format(n);
    for (const r of table) {
      const cells = rows
        .get(r.name)!
        .split('|')
        .map((c) => c.trim());
      expect(cells[1]).toBe(String(r.index + 1));
      expect(cells[3]).toBe(fmt(r.threshold));
      expect(cells[4]).toBe(r.threshold === 0 ? 'start' : String(r.regularDays));
      expect(cells[5]).toBe(r.threshold === 0 ? 'start' : String(r.heavyDays));
      expect(cells[6]).toBe(RANKS[r.index]!.perk);
    }
  });
});
