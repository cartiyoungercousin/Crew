import { describe, expect, it } from 'vitest';
import {
  BUDGET_LABEL,
  MAX_GOAL_LENGTH,
  budgetNote,
  budgetState,
  budgetText,
  cleanBudget,
  cleanGoal,
  cleanRoomGoalInput,
  parseBudgetInput,
  parseRoomGoal,
  roomGoalKey,
  serializeRoomGoal,
} from './roomGoal';
import { aggregateTokens, bucketTotal, type UsageRow } from './tokenStats';

describe('goal and budget validation', () => {
  it('trims and flattens a goal, and clears on empty', () => {
    expect(cleanGoal('  Ship   the\n page ')).toEqual({ ok: true, value: 'Ship the page' });
    expect(cleanGoal('   ')).toEqual({ ok: true, value: null });
    expect(cleanGoal(null)).toEqual({ ok: true, value: null });
  });
  it('refuses a long, non-text or control-character goal', () => {
    expect(cleanGoal('x'.repeat(MAX_GOAL_LENGTH)).ok).toBe(true);
    expect(cleanGoal('x'.repeat(MAX_GOAL_LENGTH + 1)).ok).toBe(false);
    expect(cleanGoal(5).ok).toBe(false);
    expect(cleanGoal('a\u0000b').ok).toBe(false);
  });
  it('accepts a whole number of tokens in range only', () => {
    expect(cleanBudget(500_000)).toEqual({ ok: true, value: 500_000 });
    expect(cleanBudget(null)).toEqual({ ok: true, value: null });
    for (const bad of [0, 999, -5, 1.5, NaN, Infinity, 1e12, '500', {}]) {
      expect(cleanBudget(bad).ok).toBe(false);
    }
  });
  it('reads typed budgets', () => {
    expect(parseBudgetInput('500k')).toEqual({ ok: true, value: 500_000 });
    expect(parseBudgetInput('1.5M')).toEqual({ ok: true, value: 1_500_000 });
    expect(parseBudgetInput('2,000,000')).toEqual({ ok: true, value: 2_000_000 });
    expect(parseBudgetInput('')).toEqual({ ok: true, value: null });
    expect(parseBudgetInput('lots').ok).toBe(false);
    expect(parseBudgetInput('5').ok).toBe(false);
  });
  it('refuses the whole input when either half is bad, or an extra key is present', () => {
    expect(cleanRoomGoalInput({ goal: 'ok', dailyBudget: 10 }).ok).toBe(false);
    expect(cleanRoomGoalInput({ goal: 'x'.repeat(200), dailyBudget: 5000 }).ok).toBe(false);
    expect(cleanRoomGoalInput({ goal: 'ok', dailyBudget: 5000, extra: 1 }).ok).toBe(false);
    expect(cleanRoomGoalInput(null).ok).toBe(false);
    expect(cleanRoomGoalInput([]).ok).toBe(false);
    expect(cleanRoomGoalInput({ goal: 'ok', dailyBudget: 5000 })).toEqual({
      ok: true,
      value: { goal: 'ok', dailyBudget: 5000 },
    });
  });
  it('stores and reads back, and damaged text reads as nothing', () => {
    expect(roomGoalKey('r1')).toBe('roomGoal:r1');
    const g = { goal: 'Ship it', dailyBudget: 250_000 };
    expect(parseRoomGoal(serializeRoomGoal(g))).toEqual(g);
    expect(serializeRoomGoal({ goal: null, dailyBudget: null })).toBeNull();
    expect(parseRoomGoal('not json')).toEqual({ goal: null, dailyBudget: null });
    expect(parseRoomGoal('{"goal":5}')).toEqual({ goal: null, dailyBudget: null });
    expect(parseRoomGoal(null)).toEqual({ goal: null, dailyBudget: null });
  });
});

describe('budgetState', () => {
  it('has no state without a budget', () => {
    expect(budgetState(9_999_999, null).level).toBe('none');
    expect(budgetState(5, undefined).level).toBe('none');
  });
  it('flips at 80% and at 100%', () => {
    expect(budgetState(799, 1000).level).toBe('ok');
    expect(budgetState(800, 1000).level).toBe('near');
    expect(budgetState(999, 1000).level).toBe('near');
    expect(budgetState(1000, 1000).level).toBe('over');
    expect(budgetState(5000, 1000).level).toBe('over');
  });
  it('says what it counts, never a plan limit, and flags with words', () => {
    const text = budgetText(budgetState(120_000, 500_000));
    expect(text).toBe(`120k of 500k ${BUDGET_LABEL}`);
    expect(text).not.toMatch(/limit|plan|subscription|%/i);
    expect(budgetNote('near')).toBeTruthy();
    expect(budgetNote('over')).toBeTruthy();
    expect(budgetNote('ok')).toBeNull();
    expect(budgetNote('none')).toBeNull();
  });
  it('reads the same number as the Dashboard token total, terminal sessions included', () => {
    const NOW = new Date(2026, 11, 20, 15, 0, 0).getTime();
    const row = (over: Partial<UsageRow>, out: number): UsageRow => ({
      agentId: 'a',
      roomId: 'r1',
      startedAt: NOW - 60_000,
      endedAt: NOW - 30_000,
      outcome: 'done',
      extra: { usage: { input: 100, cacheRead: 1000, cacheWrite: 50, output: out } },
      ...over,
    });
    const rows = [
      row({}, 10),
      row({ agentId: 'term', terminal: true }, 20),
      row({ roomId: 'r2' }, 999), // another room
      row({ startedAt: NOW - 3 * 86_400_000, endedAt: NOW - 3 * 86_400_000 }, 777), // not today
    ];
    const stats = aggregateTokens(rows, NOW, { roomKeyOf: (r) => r.roomId ?? 'sessions' });
    const dash = bucketTotal(stats.byRoom.get('r1')!.today);
    expect(dash).toBe(1150 + 10 + 1150 + 20);
    expect(budgetState(dash, 2000).used).toBe(dash);
    expect(budgetState(dash, 2000).level).toBe('over');
  });
});
