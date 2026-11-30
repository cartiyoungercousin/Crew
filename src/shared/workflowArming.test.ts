import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GLOBAL_DAILY_CAP,
  MAX_GLOBAL_DAILY_CAP,
  PER_DAY_BUDGET_CAP,
  PER_RUN_BUDGET_CAP,
  RE_ARM_TEXT,
  budgetProblem,
  defaultPerDayBudget,
  defaultPerRunBudget,
  inQuietHours,
  maxPerDayText,
  quietHoursProblem,
  startOfDay,
} from './workflowArming';
import { SETTING_DEFAULTS, validateSetting } from './settings';

describe('budget defaults and caps (docs/WORKFLOWS_V2.md A2)', () => {
  it('per run defaults to the worst case, capped at 20; per day to 2 x per run, capped at 100', () => {
    expect(PER_RUN_BUDGET_CAP).toBe(20);
    expect(PER_DAY_BUDGET_CAP).toBe(100);
    expect(DEFAULT_GLOBAL_DAILY_CAP).toBe(40);
    expect(defaultPerRunBudget(3)).toBe(3);
    expect(defaultPerRunBudget(0)).toBe(0);
    expect(defaultPerRunBudget(35)).toBe(20);
    expect(defaultPerDayBudget(3)).toBe(6);
    expect(defaultPerDayBudget(20)).toBe(40);
    expect(defaultPerDayBudget(60)).toBe(100);
  });

  it('accepts sensible budgets and refuses the rest, with a reason', () => {
    expect(budgetProblem(3, 6, 3)).toBeNull();
    expect(budgetProblem(0, 0, 0)).toBeNull(); // a zero-turn workflow
    expect(budgetProblem(2, 4, 5)).toBeNull(); // smaller than the worst case: the run parks at its budget
    expect(budgetProblem(21, 40, 3)).toMatch(/at most 20/);
    expect(budgetProblem(3, 101, 3)).toMatch(/at most 100/);
    expect(budgetProblem(5, 4, 5)).toMatch(/cannot be smaller/);
    expect(budgetProblem(0, 5, 2)).toMatch(/at least 1/);
    expect(budgetProblem(-1, 5, 2)).toMatch(/whole number/);
    expect(budgetProblem(1.5, 5, 2)).toMatch(/whole number/);
    expect(budgetProblem('3', 5, 2)).toMatch(/whole number/);
    expect(budgetProblem(3, NaN, 2)).toMatch(/whole number/);
  });

  it('the settings: a global daily cap (default 40, up to 100), global quiet hours, a per-room allow-list', () => {
    expect(SETTING_DEFAULTS['workflows.globalDailyCap']).toBe(40);
    expect(validateSetting('workflows.globalDailyCap', 40).ok).toBe(true);
    expect(validateSetting('workflows.globalDailyCap', MAX_GLOBAL_DAILY_CAP).ok).toBe(true);
    expect(validateSetting('workflows.globalDailyCap', MAX_GLOBAL_DAILY_CAP + 1).ok).toBe(false);
    expect(validateSetting('workflows.globalDailyCap', -1).ok).toBe(false);
    expect(validateSetting('workflows.globalDailyCap', 2.5).ok).toBe(false);
    expect(SETTING_DEFAULTS['workflows.quietHours']).toBe(false);
    expect(validateSetting('workflows.quietStart', 22).ok).toBe(true);
    expect(validateSetting('workflows.quietEnd', 24).ok).toBe(false);
    expect(SETTING_DEFAULTS['workflows.checkCommands']).toEqual({});
    expect(validateSetting('workflows.checkCommands', { '/a': ['npm test'] }).ok).toBe(true);
    expect(validateSetting('workflows.checkCommands', { '/a': 'npm test' }).ok).toBe(false);
  });
});

describe('quiet hours', () => {
  const at = (h: number) => new Date(2026, 10, 18, h, 30).getTime();

  it('wrap past midnight; a start equal to the end means never; end is exclusive', () => {
    const night = { start: 22, end: 7 };
    expect(inQuietHours(night, at(23))).toBe(true);
    expect(inQuietHours(night, at(3))).toBe(true);
    expect(inQuietHours(night, at(7))).toBe(false);
    expect(inQuietHours(night, at(12))).toBe(false);
    expect(inQuietHours(night, at(22))).toBe(true);
    expect(inQuietHours({ start: 9, end: 17 }, at(12))).toBe(true);
    expect(inQuietHours({ start: 9, end: 17 }, at(17))).toBe(false);
    expect(inQuietHours({ start: 5, end: 5 }, at(5))).toBe(false);
    expect(inQuietHours(null, at(5))).toBe(false);
    expect(inQuietHours(undefined, at(5))).toBe(false);
  });

  it('validates whole hours from 0 to 23', () => {
    expect(quietHoursProblem(null)).toBeNull();
    expect(quietHoursProblem({ start: 22, end: 7 })).toBeNull();
    expect(quietHoursProblem({ start: 24, end: 7 })).not.toBeNull();
    expect(quietHoursProblem({ start: 1.5, end: 7 })).not.toBeNull();
    expect(quietHoursProblem({ start: 'a', end: 7 })).not.toBeNull();
    expect(quietHoursProblem('x')).not.toBeNull();
  });

  it('finds local midnight', () => {
    const noon = new Date(2026, 10, 18, 12, 34, 56).getTime();
    expect(startOfDay(noon)).toBe(new Date(2026, 10, 18).getTime());
  });
});

describe('the words on the arming sheet', () => {
  it('"This can start up to X turns a day without asking you"', () => {
    expect(maxPerDayText(6)).toBe('This can start up to 6 turns a day without asking you.');
    expect(maxPerDayText(1)).toBe('This can start up to 1 turn a day without asking you.');
    expect(maxPerDayText(0)).toMatch(/no agent turns/);
    expect(RE_ARM_TEXT(3)).toBe('Re-arm 3 workflows?');
    expect(RE_ARM_TEXT(1)).toBe('Re-arm 1 workflow?');
  });
});
