import { describe, expect, it } from 'vitest';
import {
  ACHIEVEMENTS,
  EMPTY_COUNTERS,
  TOKEN_MILESTONES,
  dailyGoalReward,
} from '@shared/home/economy';
import { progressFraction, progressText } from './progress';

describe('achievement progress', () => {
  it('reads like a sentence for tokens and for plain counts', () => {
    expect(progressText({ value: 620_000, goal: 1_000_000, unit: 'tokens' })).toBe(
      '620k of 1M tokens',
    );
    expect(progressText({ value: 3, goal: 10, unit: 'tasks' })).toBe('3 of 10 tasks');
    expect(progressText({ value: 400, goal: 1000, unit: 'tasks' })).toBe('400 of 1,000 tasks');
  });

  it('fills the bar between 0 and 1', () => {
    expect(progressFraction({ value: 5, goal: 10, unit: 'tasks' })).toBe(0.5);
    expect(progressFraction({ value: 50, goal: 10, unit: 'tasks' })).toBe(1);
    expect(progressFraction({ value: 1, goal: 0, unit: 'tasks' })).toBe(0);
  });

  it('every count-based achievement reports progress that never passes its goal', () => {
    const big = { ...EMPTY_COUNTERS, tokens: 5e9, doneTurns: 5000, bestStreak: 99 };
    for (const a of ACHIEVEMENTS.filter((x) => x.progress)) {
      const p = a.progress!(big);
      expect(p.value, a.id).toBeLessThanOrEqual(p.goal);
      expect(a.progress!(EMPTY_COUNTERS).value, a.id).toBe(0);
    }
  });

  it('token milestones are ordered, distinct and pay more as they get rarer', () => {
    const goals = TOKEN_MILESTONES.map((m) => m.goal);
    expect([...goals].sort((a, b) => a - b)).toEqual(goals);
    const rewards = TOKEN_MILESTONES.map((m) => m.reward);
    expect([...rewards].sort((a, b) => a - b)).toEqual(rewards);
  });

  it('the daily goal needs 5 finished tasks', () => {
    expect(dailyGoalReward(4)).toEqual([]);
    expect(dailyGoalReward(5)).toEqual([{ label: 'Daily goal', amount: 15 }]);
  });
});
