import { describe, expect, it } from 'vitest';
import type { GuardRule } from '@shared/guard';
import {
  actionFor,
  agoText,
  budgetPattern,
  budgetSentence,
  builtinInput,
  builtinReason,
  checkDraft,
  draftFromRule,
  emptyDraft,
  groupRules,
  ruleNote,
  scopeChoices,
  scopeLabel,
  shortReason,
  splitBudget,
} from './guardText';

const rule = (over: Partial<GuardRule> = {}): GuardRule => ({
  id: 'r1',
  scope: 'global',
  kind: 'protected_path',
  pattern: '.env*',
  action: 'ask',
  enabled: true,
  builtin: false,
  note: '',
  createdAt: 1,
  ...over,
});

describe('groupRules', () => {
  it('groups by kind in a fixed order, built-ins first, and drops empty groups', () => {
    const groups = groupRules([
      rule({ id: 'a', kind: 'blocked_command', pattern: 'git push', builtin: false }),
      rule({ id: 'b', kind: 'protected_path', pattern: 'x', builtin: false }),
      rule({ id: 'c', kind: 'protected_path', pattern: 'y', builtin: true }),
    ]);
    expect(groups.map((g) => g.label)).toEqual(['Protected paths', 'Blocked commands']);
    expect(groups[0]!.rules.map((r) => r.id)).toEqual(['c', 'b']);
    expect(groupRules([])).toEqual([]);
  });
});

describe('rule text', () => {
  it('shows the owner note, else the built-in reason', () => {
    expect(ruleNote(rule({ note: 'Keep out' }))).toBe('Keep out');
    expect(ruleNote(rule({ id: 'builtin:git-push', builtin: true, note: '' }))).toContain(
      'git push is blocked',
    );
    expect(ruleNote(rule({ note: '' }))).toBe('');
    expect(builtinReason(rule({ id: 'builtin:nope', builtin: true }))).toBe('');
  });

  it('names a scope', () => {
    expect(scopeLabel('global')).toBe('All projects');
    expect(scopeLabel('C:\\Users\\me\\Shop\\frontend')).toBe('Shop/frontend');
  });
});

describe('turn budgets', () => {
  it('parses and writes N/day and N/session', () => {
    expect(splitBudget('50/day')).toEqual({ max: 50, period: 'day' });
    expect(splitBudget('5 per session')).toEqual({ max: 5, period: 'session' });
    expect(splitBudget('lots')).toBeNull();
    expect(budgetPattern(12, 'session')).toBe('12/session');
    expect(budgetPattern('7', 'day')).toBe('7/day');
    expect(budgetPattern('abc', 'day')).toBe('0/day');
  });

  it('says it in words', () => {
    expect(budgetSentence('50/day')).toBe('50 turns a day');
    expect(budgetSentence('1/session')).toBe('1 turn per session');
    expect(budgetSentence('git push')).toBeNull();
  });

  it('is always a block', () => {
    expect(actionFor('turn_budget', 'ask')).toBe('block');
    expect(actionFor('protected_path', 'ask')).toBe('ask');
  });
});

describe('checkDraft', () => {
  it('accepts a good rule and trims it', () => {
    const result = checkDraft({ ...emptyDraft(), pattern: '  secrets/**  ', note: ' no ' });
    expect(result).toEqual({
      ok: true,
      input: {
        scope: 'global',
        kind: 'protected_path',
        pattern: 'secrets/**',
        action: 'ask',
        enabled: true,
        note: 'no',
      },
    });
  });

  it('keeps the id when editing', () => {
    const r = checkDraft(draftFromRule(rule({ id: 'mine', pattern: 'a' })));
    expect(r.ok && r.input.id).toBe('mine');
  });

  it('says what is wrong in main’s words', () => {
    expect(checkDraft(emptyDraft())).toEqual({ ok: false, error: 'The rule needs a pattern.' });
    expect(checkDraft({ ...emptyDraft('turn_budget'), pattern: 'lots' })).toEqual({
      ok: false,
      error: 'A turn budget looks like 20/day or 5/session.',
    });
    const bad = checkDraft({ ...emptyDraft(), pattern: 'a', scope: 'relative/path' });
    expect(bad.ok).toBe(false);
  });

  it('turns a budget into a block', () => {
    const r = checkDraft({ ...emptyDraft('turn_budget'), pattern: '20/day', action: 'ask' });
    expect(r.ok && r.input.action).toBe('block');
  });
});

describe('builtinInput', () => {
  const builtin = rule({
    id: 'builtin:git-push',
    kind: 'blocked_command',
    pattern: 'git push',
    builtin: true,
    action: 'block',
  });

  it('never re-aims a built-in', () => {
    const input = builtinInput(builtin, { action: 'ask', pattern: 'rm -rf' });
    expect(input).toMatchObject({
      id: 'builtin:git-push',
      pattern: 'git push',
      action: 'ask',
      kind: 'blocked_command',
    });
  });

  it('lets the budget number change', () => {
    const budget = rule({
      id: 'builtin:turn-budget',
      kind: 'turn_budget',
      pattern: '50/day',
      builtin: true,
      action: 'block',
    });
    expect(builtinInput(budget, { pattern: '10/day' }).pattern).toBe('10/day');
    expect(builtinInput(budget, { action: 'ask' }).action).toBe('block');
  });
});

describe('scopeChoices', () => {
  it('lists each Claude Code project once, worktrees by their main checkout, plus the current scope', () => {
    const agents = [
      { config: { adapter: 'claude-cli', workspacePath: 'C:\\p\\a' } },
      {
        config: {
          adapter: 'claude-cli',
          workspacePath: 'C:\\p\\a.crew\\x',
          worktreeOf: 'C:\\p\\a',
        },
      },
      { config: { adapter: 'claude-cli', workspacePath: 'c:/p/A/' } },
      { config: { adapter: 'mock', workspacePath: 'C:\\practice' } },
      { config: { adapter: 'claude-cli', workspacePath: 'C:\\p\\b' } },
    ];
    expect(scopeChoices(agents)).toEqual(['C:\\p\\a', 'C:\\p\\b']);
    expect(scopeChoices(agents, 'C:\\other')).toEqual(['C:\\p\\a', 'C:\\p\\b', 'C:\\other']);
    expect(scopeChoices([], 'global')).toEqual([]);
  });
});

describe('shortReason', () => {
  it('keeps a short reason whole', () => {
    expect(shortReason('Blocked.')).toBe('Blocked.');
  });
  it('cuts a long reason at a word with an ellipsis', () => {
    const long =
      'git push is blocked by your guard rules. Agents work locally; push from your own terminal when you are ready (or change this rule to Ask).';
    const out = shortReason(long, 90);
    expect(out.length).toBeLessThanOrEqual(90);
    expect(out.endsWith('…')).toBe(true);
    expect(long.startsWith(out.slice(0, -1))).toBe(true);
  });
  it('cuts one very long word anyway', () => {
    expect(shortReason('x'.repeat(200), 20)).toHaveLength(20);
  });
});

describe('agoText', () => {
  const now = 1_000_000_000;
  it('reads like a person', () => {
    expect(agoText(now - 5_000, now)).toBe('just now');
    expect(agoText(now - 5 * 60_000, now)).toBe('5 min ago');
    expect(agoText(now - 3 * 3_600_000, now)).toBe('3 h ago');
    expect(agoText(now - 2 * 86_400_000, now)).toBe('2 d ago');
    expect(agoText(now + 5_000, now)).toBe('just now');
  });
});
