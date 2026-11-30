import { describe, expect, it } from 'vitest';
import { parseBudgetInput } from '@shared/roomGoal';
import { budgetInputText } from './RoomGoalRow';

describe('the room goal editor', () => {
  it('shows the budget in its box exactly, so saving only the goal keeps the budget as it was', () => {
    for (const budget of [1_000, 12_345, 500_000, 1_250_000, 2_000_000, 1_234_567, 10_000_000_000]) {
      expect(parseBudgetInput(budgetInputText(budget))).toEqual({ ok: true, value: budget });
    }
    expect(budgetInputText(500_000)).toBe('500k');
    expect(budgetInputText(2_000_000)).toBe('2m');
    expect(budgetInputText(null)).toBe('');
  });
});
