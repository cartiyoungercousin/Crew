// Plain-language helpers for the guard rules editor and the "guard stepped in" bubble.

import {
  BUILTIN_GUARD_RULES,
  GUARD_SCOPE_GLOBAL,
  formatTurnBudget,
  parseTurnBudget,
  validateGuardRuleInput,
  type GuardRule,
  type GuardRuleAction,
  type GuardRuleInput,
  type GuardRuleKind,
  type TurnBudgetPeriod,
} from '@shared/guard';
import { middleEllipsis, shortWorkspace, comparablePath } from '@shared/paths';

export const GUARD_KINDS: readonly GuardRuleKind[] = [
  'protected_path',
  'blocked_command',
  'turn_budget',
];

export const KIND_LABEL: Record<GuardRuleKind, string> = {
  protected_path: 'Protected paths',
  blocked_command: 'Blocked commands',
  turn_budget: 'Turn budget',
};

export const KIND_NOUN: Record<GuardRuleKind, string> = {
  protected_path: 'Protected path',
  blocked_command: 'Blocked command',
  turn_budget: 'Turn budget',
};

export const KIND_EXAMPLE: Record<GuardRuleKind, string> = {
  protected_path: 'Example: .env*  (any file whose name starts with .env)',
  blocked_command: 'Example: git push  (any command that starts like this)',
  turn_budget: 'Example: 50/day  or  5/session  (turns an agent may start)',
};

export const KIND_PLACEHOLDER: Record<GuardRuleKind, string> = {
  protected_path: '.env*',
  blocked_command: 'git push',
  turn_budget: '50/day',
};

export const ACTION_LABEL: Record<GuardRuleAction, string> = {
  block: 'Block',
  ask: 'Ask first',
};

export const GUARD_PROMISE = 'Guard rules only block or ask first. They never approve.';
export const GUARD_PROMISE_LONG =
  'A rule can stop an agent or make Crew ask you first, even where you chose "always allow". It can never approve anything on its own: approvals stay your click.';

export interface RuleGroup {
  kind: GuardRuleKind;
  label: string;
  rules: GuardRule[];
}

// The rules grouped by kind, in a fixed order, built-ins before the user's own, each otherwise in
// main's order.
export function groupRules(rules: readonly GuardRule[]): RuleGroup[] {
  return GUARD_KINDS.map((kind) => {
    const ofKind = rules.filter((r) => r.kind === kind);
    const rank = (r: GuardRule) => (r.builtin ? 0 : 1);
    // Array.prototype.sort is stable: main's order survives inside each half
    return { kind, label: KIND_LABEL[kind], rules: [...ofKind].sort((a, b) => rank(a) - rank(b)) };
  }).filter((g) => g.rules.length > 0);
}

export function builtinReason(rule: Pick<GuardRule, 'id' | 'builtin'>): string {
  return rule.builtin ? (BUILTIN_GUARD_RULES.find((b) => b.id === rule.id)?.reason ?? '') : '';
}

export function ruleNote(rule: GuardRule): string {
  const own = rule.note.trim();
  return own !== '' ? own : builtinReason(rule);
}

export function scopeLabel(
  scope: string,
  rooms: readonly { name: string; folder: string }[] = [],
): string {
  if (scope === GUARD_SCOPE_GLOBAL) return 'All projects';
  const key = comparablePath(scope);
  return rooms.find((r) => comparablePath(r.folder) === key)?.name ?? shortWorkspace(scope);
}

export function budgetSentence(pattern: string): string | null {
  const budget = parseTurnBudget(pattern);
  if (!budget) return null;
  const n = budget.max;
  return `${n} turn${n === 1 ? '' : 's'} ${budget.period === 'day' ? 'a day' : 'per session'}`;
}

export function budgetPattern(max: number | string, period: TurnBudgetPeriod): string {
  const n = typeof max === 'number' ? max : Number.parseInt(max, 10);
  return formatTurnBudget({ max: Number.isFinite(n) && n >= 0 ? n : 0, period });
}

export function splitBudget(pattern: string): { max: number; period: TurnBudgetPeriod } | null {
  return parseTurnBudget(pattern);
}

export interface RuleDraft {
  /** Set when editing an existing rule */
  id?: string;
  kind: GuardRuleKind;
  pattern: string;
  action: GuardRuleAction;
  note: string;
  scope: string;
  enabled: boolean;
}

export const emptyDraft = (kind: GuardRuleKind = 'protected_path'): RuleDraft => ({
  kind,
  pattern: '',
  action: 'ask',
  note: '',
  scope: GUARD_SCOPE_GLOBAL,
  enabled: true,
});

export const draftFromRule = (rule: GuardRule): RuleDraft => ({
  id: rule.id,
  kind: rule.kind,
  pattern: rule.pattern,
  action: rule.action,
  note: rule.note,
  scope: rule.scope,
  enabled: rule.enabled,
});

export const actionFor = (kind: GuardRuleKind, action: GuardRuleAction): GuardRuleAction =>
  kind === 'turn_budget' ? 'block' : action;

export type DraftCheck = { ok: true; input: GuardRuleInput } | { ok: false; error: string };

export function checkDraft(draft: RuleDraft): DraftCheck {
  const result = validateGuardRuleInput({
    ...(draft.id !== undefined ? { id: draft.id } : {}),
    kind: draft.kind,
    pattern: draft.pattern,
    action: actionFor(draft.kind, draft.action),
    note: draft.note,
    scope: draft.scope,
    enabled: draft.enabled,
  });
  if (!result.ok) return result;
  const v = result.value;
  return {
    ok: true,
    input: {
      ...(v.id !== undefined ? { id: v.id } : {}),
      scope: v.scope,
      kind: v.kind,
      pattern: v.pattern,
      action: v.action,
      enabled: v.enabled,
      note: v.note,
    },
  };
}

// What changing a built-in sends
export function builtinInput(
  rule: GuardRule,
  change: { action?: GuardRuleAction; note?: string; pattern?: string },
): GuardRuleInput {
  return {
    id: rule.id,
    scope: rule.scope,
    kind: rule.kind,
    pattern: rule.kind === 'turn_budget' ? (change.pattern ?? rule.pattern) : rule.pattern,
    action: actionFor(rule.kind, change.action ?? rule.action),
    enabled: rule.enabled,
    note: change.note ?? rule.note,
  };
}

export function scopeChoices(
  agents: readonly { config: { adapter: string; workspacePath: string; worktreeOf?: string } }[],
  current: string = GUARD_SCOPE_GLOBAL,
  rooms: readonly { folder: string }[] = [],
): string[] {
  const seen = new Map<string, string>();
  const add = (path: string) => {
    const key = path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
    if (key !== '' && !seen.has(key)) seen.set(key, path);
  };
  for (const a of agents) {
    if (a.config.adapter !== 'claude-cli') continue;
    add(a.config.worktreeOf ?? a.config.workspacePath);
  }
  // A room is one project folder
  for (const room of rooms) add(room.folder);
  if (current !== GUARD_SCOPE_GLOBAL) add(current);
  return [...seen.values()];
}

export function shortReason(reason: string, max = 90): string {
  const text = reason.replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

export function shortTarget(target: string, max = 48): string {
  return middleEllipsis(target.trim(), max);
}

/** "just now", "5 min ago", "2 h ago", "3 d ago" */
export function agoText(ts: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - ts) / 1000));
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

export const GUARD_BUBBLE_MS = 7000;
