// A room's goal and its soft daily budget.

import { compactTokens } from './monitor';

export const MAX_GOAL_LENGTH = 120;
export const MIN_DAILY_BUDGET = 1_000;
export const MAX_DAILY_BUDGET = 10_000_000_000;

export const BUDGET_LABEL = 'tokens Crew saw today';

export const NEAR_RATIO = 0.8;
export const OVER_RATIO = 1;

export const roomGoalKey = (roomId: string): string => `roomGoal:${roomId}`;

export interface RoomGoal {
  goal: string | null;
  dailyBudget: number | null;
}

export const NO_GOAL: RoomGoal = { goal: null, dailyBudget: null };

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

type Cleaned<T> = { ok: true; value: T } | { ok: false; error: string };

// A goal: trimmed, one line, at most 120 characters. Empty (or null) clears it.
export function cleanGoal(value: unknown): Cleaned<string | null> {
  if (value === null || value === undefined) return { ok: true, value: null };
  if (typeof value !== 'string') return { ok: false, error: 'The goal must be text.' };
  const text = value.replace(/\s+/g, ' ').trim();
  if (text === '') return { ok: true, value: null };
  if (CONTROL.test(text)) return { ok: false, error: 'The goal has invalid characters.' };
  if (text.length > MAX_GOAL_LENGTH) {
    return { ok: false, error: `The goal can be at most ${MAX_GOAL_LENGTH} characters.` };
  }
  return { ok: true, value: text };
}

export function cleanBudget(value: unknown): Cleaned<number | null> {
  if (value === null || value === undefined) return { ok: true, value: null };
  if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value)) {
    return { ok: false, error: 'The budget must be a whole number of tokens.' };
  }
  if (value < MIN_DAILY_BUDGET || value > MAX_DAILY_BUDGET) {
    return {
      ok: false,
      error: `The budget must be between ${compactTokens(MIN_DAILY_BUDGET)} and ${compactTokens(MAX_DAILY_BUDGET)} tokens.`,
    };
  }
  return { ok: true, value };
}

export function parseBudgetInput(text: string): Cleaned<number | null> {
  const t = text
    .trim()
    .toLowerCase()
    .replace(/[,\s_]/g, '');
  if (t === '') return { ok: true, value: null };
  const m = /^(\d+(?:\.\d+)?)([kmb]?)$/.exec(t);
  if (!m) return { ok: false, error: 'Write the budget like 500k or 2m.' };
  const scale = m[2] === 'k' ? 1e3 : m[2] === 'm' ? 1e6 : m[2] === 'b' ? 1e9 : 1;
  return cleanBudget(Math.round(Number(m[1]) * scale));
}

export function cleanRoomGoalInput(raw: unknown): Cleaned<RoomGoal> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, error: 'Bad request.' };
  }
  const o = raw as Record<string, unknown>;
  if (Object.keys(o).some((k) => k !== 'goal' && k !== 'dailyBudget')) {
    return { ok: false, error: 'Bad request.' };
  }
  const goal = cleanGoal(o.goal);
  if (!goal.ok) return goal;
  const budget = cleanBudget(o.dailyBudget);
  if (!budget.ok) return budget;
  return { ok: true, value: { goal: goal.value, dailyBudget: budget.value } };
}

/** The stored text for a goal; null when there is nothing to keep (the setting is cleared) */
export function serializeRoomGoal(g: RoomGoal): string | null {
  if (g.goal === null && g.dailyBudget === null) return null;
  return JSON.stringify({ goal: g.goal, dailyBudget: g.dailyBudget });
}

export function parseRoomGoal(stored: string | null | undefined): RoomGoal {
  if (!stored) return NO_GOAL;
  try {
    const raw: unknown = JSON.parse(stored);
    const cleaned = cleanRoomGoalInput(raw);
    return cleaned.ok ? cleaned.value : NO_GOAL;
  } catch {
    return NO_GOAL;
  }
}

export type BudgetLevel = 'none' | 'ok' | 'near' | 'over';

export interface BudgetState {
  level: BudgetLevel;
  ratio: number;
  used: number;
  budget: number | null;
}

export function budgetState(usedToday: number, budget: number | null | undefined): BudgetState {
  const used = Math.max(0, Number.isFinite(usedToday) ? usedToday : 0);
  if (budget === null || budget === undefined || !(budget > 0)) {
    return { level: 'none', ratio: 0, used, budget: null };
  }
  const ratio = used / budget;
  const level: BudgetLevel = ratio >= OVER_RATIO ? 'over' : ratio >= NEAR_RATIO ? 'near' : 'ok';
  return { level, ratio, used, budget };
}

/** "120k of 500k tokens Crew saw today" */
export function budgetText(s: BudgetState): string {
  if (s.budget === null) return `${compactTokens(s.used)} ${BUDGET_LABEL}`;
  return `${compactTokens(s.used)} of ${compactTokens(s.budget)} ${BUDGET_LABEL}`;
}

export function budgetNote(level: BudgetLevel): string | null {
  if (level === 'near') return 'Close to the daily budget';
  if (level === 'over') return 'Over the daily budget';
  return null;
}
