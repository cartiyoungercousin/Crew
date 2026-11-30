import { describe, expect, it } from 'vitest';
import {
  ACHIEVEMENTS,
  CREDIT_REASONS,
  EARN_REASONS,
  LEDGER_REASONS,
  EMPTY_COUNTERS,
  EMPTY_WALLET,
  approvalReward,
  canAfford,
  dailyFirst,
  dayKey,
  handoffReward,
  newAchievements,
  sourceKey,
  testsGreenReward,
  total,
  turnReward,
  validateLedgerEntry,
  walletFromLedger,
  withComfort,
  workflowReward,
  type LedgerEntry,
  type TurnFacts,
} from './economy';

const facts = (f: Partial<TurnFacts>): TurnFacts => ({
  reason: 'done',
  topLevel: true,
  distinctFilesWritten: 0,
  commandsOk: 0,
  doneTurnsToday: 0,
  ...f,
});

describe('economy rules', () => {
  it('a done turn: +10, +2 per file (max 10), +1 per command (max 5)', () => {
    expect(total(turnReward(facts({})))).toBe(10);
    expect(total(turnReward(facts({ distinctFilesWritten: 3, commandsOk: 2 })))).toBe(18);
    expect(total(turnReward(facts({ distinctFilesWritten: 50, commandsOk: 50 })))).toBe(
      10 + 20 + 5,
    );
  });

  it('never earns for error, denied, stopped or subagent ends', () => {
    for (const reason of ['error', 'denied', 'stopped'] as const) {
      expect(turnReward(facts({ reason, distinctFilesWritten: 5 }))).toEqual([]);
    }
    expect(turnReward(facts({ topLevel: false }))).toEqual([]);
  });

  it('halves turn rewards past 60 done turns in a day', () => {
    expect(total(turnReward(facts({ doneTurnsToday: 59, distinctFilesWritten: 4 })))).toBe(18);
    expect(total(turnReward(facts({ doneTurnsToday: 60, distinctFilesWritten: 4 })))).toBe(9);
    expect(total(turnReward(facts({ doneTurnsToday: 60 })))).toBe(5);
  });

  it('comfort bonus is a separate receipt line, rounded down', () => {
    const lines = withComfort(turnReward(facts({ distinctFilesWritten: 4 })), 100);
    expect(lines.at(-1)).toEqual({ label: 'Comfort +20%', amount: 3 }); // floor(18 * 1.2) - 18
    expect(total(lines)).toBe(21);
    expect(withComfort([{ label: 'Done', amount: 10 }], 0)).toHaveLength(1);
  });

  it('daily first: +10, then +5 per streak day up to +50, reset after a gap', () => {
    const d1 = dailyFirst({ lastDay: null, days: 0 }, '2026-11-01');
    expect(d1 && total(d1.lines)).toBe(10);
    expect(dailyFirst(d1!.next, '2026-11-01')).toBeNull(); // already paid today
    let state = d1!.next;
    let last = 0;
    for (let i = 2; i <= 15; i++) {
      const r = dailyFirst(state, `2026-11-${String(i).padStart(2, '0')}`)!;
      last = total(r.lines);
      state = r.next;
    }
    expect(state.days).toBe(15);
    expect(last).toBe(60);
    const gap = dailyFirst(state, '2026-11-20')!;
    expect(gap.next.days).toBe(1);
    expect(total(gap.lines)).toBe(10);
  });

  it('approvals: within 30 s, allow and deny alike, at most 40 a day', () => {
    expect(total(approvalReward(29_000, 0))).toBe(2);
    expect(approvalReward(31_000, 0)).toEqual([]);
    expect(total(approvalReward(1000, 38))).toBe(2);
    expect(approvalReward(1000, 40)).toEqual([]);
    expect(approvalReward(-1, 0)).toEqual([]);
  });

  it('tests red -> green, reviews, handoffs and workflows', () => {
    expect(total(testsGreenReward(false, true))).toBe(15);
    expect(testsGreenReward(null, true)).toEqual([]);
    expect(testsGreenReward(true, true)).toEqual([]);
    expect(total(handoffReward('owner', 'started'))).toBe(5);
    expect(total(handoffReward('workflow', 'started'))).toBe(5);
    expect(handoffReward('file', 'delivered')).toEqual([]);
    expect(handoffReward('owner', 'cancelled')).toEqual([]);
    expect(total(workflowReward('done'))).toBe(20);
    expect(workflowReward('stopped')).toEqual([]);
  });

  it('day keys follow the local offset', () => {
    const ts = Date.UTC(2026, 10, 18, 23, 30);
    expect(dayKey(ts, 0)).toBe('2026-11-18');
    expect(dayKey(ts, 60)).toBe('2026-11-19');
    expect(dayKey(ts, -300)).toBe('2026-11-18');
  });

  it('sourceKey makes one key per fact', () => {
    expect(sourceKey('turn_done', { agentId: 'a1', id: 't1' })).toBe('turn_done:a1:t1');
    expect(sourceKey('review_accepted', { id: 'r1' })).toBe('review_accepted:r1');
  });
});

describe('ledger and wallet', () => {
  const entry = (e: Partial<LedgerEntry>): LedgerEntry => ({
    id: 'e1',
    ts: 1_763_000_000_000,
    day: '2026-11-18',
    agentId: 'a1',
    currency: 'beans',
    amount: 18,
    reason: 'turn_done',
    sourceKey: 'turn_done:a1:t1',
    sourceIds: ['t1'],
    breakdown: [
      { label: 'Done', amount: 10 },
      { label: '4 files', amount: 8 },
    ],
    ...e,
  });

  it('validates rows: sign by reason, breakdown adds up, key prefix', () => {
    expect(validateLedgerEntry(entry({})).ok).toBe(true);
    expect(validateLedgerEntry(entry({ amount: 19 })).ok).toBe(false);
    expect(validateLedgerEntry(entry({ sourceKey: 'x:1' })).ok).toBe(false);
    const spend = entry({
      reason: 'purchase',
      amount: -40,
      sourceKey: 'purchase:i1',
      breakdown: [{ label: 'Plant', amount: -40 }],
    });
    expect(validateLedgerEntry(spend).ok).toBe(true);
    expect(
      validateLedgerEntry({ ...spend, amount: 40, breakdown: [{ label: 'Plant', amount: 40 }] }).ok,
    ).toBe(false);
    expect(validateLedgerEntry({ ...entry({}), currency: 'gold' }).ok).toBe(false);
  });

  it("the 'refund' reason is a positive credit that is not an earning (migration 14's one-time refund)", () => {
    expect(LEDGER_REASONS).toContain('refund');
    expect(EARN_REASONS).not.toContain('refund');
    expect(CREDIT_REASONS).toEqual(['refund']);
    const refund = entry({
      reason: 'refund',
      amount: 1500,
      agentId: null,
      sourceKey: 'refund:house-v2:l-42',
      breakdown: [{ label: 'Refund: Upgrade to the Studio', amount: 1500 }],
    });
    expect(validateLedgerEntry(refund).ok).toBe(true);
    // a refund is never negative, and its key must start with the reason like every other row
    expect(
      validateLedgerEntry({ ...refund, amount: -1500, breakdown: [{ label: 'x', amount: -1500 }] })
        .ok,
    ).toBe(false);
    expect(validateLedgerEntry({ ...refund, sourceKey: 'purchase:l-42' }).ok).toBe(false);
  });

  it('the wallet is the sum of the ledger, per currency; spending needs the balance', () => {
    const w = walletFromLedger([
      { currency: 'beans', amount: 100 },
      { currency: 'beans', amount: -40 },
      { currency: 'stars', amount: 3 },
    ]);
    expect(w).toEqual({ beans: 60, stars: 3 });
    expect(canAfford(w, { currency: 'beans', amount: 60 })).toBe(true);
    expect(canAfford(w, { currency: 'beans', amount: 61 })).toBe(false);
    expect(canAfford(EMPTY_WALLET, { currency: 'stars', amount: 1 })).toBe(false);
  });
});

describe('achievements', () => {
  it('Tidy desk is now Cozy home (the id stays, so earned rows survive)', () => {
    const a = ACHIEVEMENTS.find((x) => x.id === 'tidy-desk')!;
    expect(a.title).toBe('Cozy home');
    expect(a.description).toBe('Reach Comfort 100.');
    expect(a.reward).toBe(100);
    expect(ACHIEVEMENTS.some((x) => /desk/i.test(x.title))).toBe(false);
  });

  it('unlock once from the counters', () => {
    const c = { ...EMPTY_COUNTERS, agentsHired: 1, doneTurns: 12, nightOwl: true };
    const got = newAchievements(c, new Set()).map((a) => a.id);
    expect(got).toEqual(['first-hire', 'tasks-10', 'night-owl']);
    expect(newAchievements(c, new Set(got))).toEqual([]);
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(ACHIEVEMENTS.length);
    for (const a of ACHIEVEMENTS) expect(a.reward).toBeGreaterThanOrEqual(50);
  });
});
