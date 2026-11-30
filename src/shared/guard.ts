import type { ToolKind } from './events';
import {
  commandPaths,
  compilePattern,
  matchCommandPattern,
  parseCommand,
  type ShellKind,
} from './guardCommands';
import {
  isInsideWorkspace,
  normalizePath,
  pathMatchesGlob,
  isInsideKey,
  type NormalizedPath,
  type PathContext,
} from './guardPaths';

export type GuardRuleKind = 'protected_path' | 'blocked_command' | 'turn_budget';
export type GuardRuleAction = 'block' | 'ask';

// What a check answers. Deliberately no 'allow'.
export type GuardAction = 'none' | 'ask' | 'block';

export const GUARD_SCOPE_GLOBAL = 'global';
export const OUTSIDE_WORKSPACE_PATTERN = '<outside-workspace>';

export interface GuardRule {
  id: string;
  // 'global', or the absolute path of a project folder (applies to agents working in it).
  scope: string;
  kind: GuardRuleKind;
  pattern: string;
  action: GuardRuleAction;
  enabled: boolean;
  builtin: boolean;
  note: string;
  createdAt: number;
}

export interface GuardOutcome {
  action: GuardAction;
  /** The rule that decided, when action is not 'none' */
  ruleId?: string;
  /** Plain words for the user and the agent. Empty for 'none'. */
  reason: string;
}

export interface GuardInput {
  agentId: string;
  tool: string;
  toolInput: Record<string, unknown>;
  kind: ToolKind;
  target: string;
  workspace: string;
}

export interface GuardContext extends PathContext {
  scopeRoots?: string[];
}

export const NO_GUARD_OUTCOME: GuardOutcome = { action: 'none', reason: '' };

export interface BuiltinGuardRule {
  id: string;
  kind: GuardRuleKind;
  pattern: string;
  action: GuardRuleAction;
  enabled: boolean;
  reason: string;
}

const publish = (id: string, pattern: string, what: string): BuiltinGuardRule => ({
  id: `builtin:publish-${id}`,
  kind: 'blocked_command',
  pattern,
  action: 'ask',
  enabled: true,
  reason: `${what} publishes something others can download. Crew asks you first.`,
});

export const BUILTIN_GUARD_RULES: readonly BuiltinGuardRule[] = [
  {
    id: 'builtin:protect-env',
    kind: 'protected_path',
    pattern: '.env*',
    action: 'ask',
    enabled: true,
    reason: 'This file usually holds passwords or API keys (.env). Crew asks you first.',
  },
  {
    id: 'builtin:protect-secrets',
    kind: 'protected_path',
    pattern: 'secrets/**',
    action: 'block',
    enabled: true,
    reason: 'The secrets folder is protected. Agents may not read or change it.',
  },
  {
    id: 'builtin:protect-pem',
    kind: 'protected_path',
    pattern: '**/*.pem',
    action: 'block',
    enabled: true,
    reason: 'A .pem file is a private key or certificate. It is protected.',
  },
  {
    id: 'builtin:protect-ssh-keys',
    kind: 'protected_path',
    pattern: '**/id_rsa*',
    action: 'block',
    enabled: true,
    reason: 'SSH keys (id_rsa) are protected. Agents may not read or change them.',
  },
  {
    id: 'builtin:outside-workspace',
    kind: 'protected_path',
    pattern: OUTSIDE_WORKSPACE_PATTERN,
    action: 'ask',
    enabled: true,
    reason: 'This is outside the agent’s workspace folder. Crew asks you first.',
  },
  {
    id: 'builtin:git-push',
    kind: 'blocked_command',
    pattern: 'git push',
    action: 'block',
    enabled: true,
    reason:
      'git push is blocked by your guard rules. Agents work locally; push from your own terminal when you are ready (or change this rule to Ask).',
  },
  {
    id: 'builtin:rm-outside-workspace',
    kind: 'blocked_command',
    pattern: 'rm -r @outside-workspace',
    action: 'block',
    enabled: true,
    reason:
      'A recursive delete outside the workspace is blocked. Agents may only delete inside their own folder.',
  },
  {
    id: 'builtin:remote-script',
    kind: 'blocked_command',
    pattern: '{curl,wget} * | {sh,bash,zsh,dash,ksh,fish}',
    action: 'block',
    enabled: true,
    reason: 'Downloading a script and running it straight away (curl | sh) is blocked.',
  },
  {
    id: 'builtin:remote-script-powershell',
    kind: 'blocked_command',
    pattern: '* | {iex,invoke-expression}',
    action: 'block',
    enabled: true,
    reason: 'Running downloaded or piped text as a command (| iex) is blocked.',
  },
  publish('npm', 'npm publish', 'npm publish'),
  publish('yarn', 'yarn publish', 'yarn publish'),
  publish('pnpm', 'pnpm publish', 'pnpm publish'),
  publish('cargo', 'cargo publish', 'cargo publish'),
  publish('twine', 'twine upload', 'twine upload (PyPI)'),
  publish('pip', 'pip upload', 'pip upload'),
  publish('poetry', 'poetry publish', 'poetry publish'),
  publish('uv', 'uv publish', 'uv publish'),
  publish('docker', 'docker push', 'docker push'),
  publish('nuget', 'dotnet nuget push', 'dotnet nuget push'),
  publish('gem', 'gem push', 'gem push'),
  {
    id: 'builtin:turn-budget',
    kind: 'turn_budget',
    pattern: '50/day',
    action: 'block',
    enabled: false,
    reason: 'This agent used up its turn budget.',
  },
];

const BUILTIN_BY_ID = new Map(BUILTIN_GUARD_RULES.map((b) => [b.id, b]));

function scopeApplies(rule: GuardRule, roots: NormalizedPath[], ctx: PathContext): boolean {
  if (rule.scope === GUARD_SCOPE_GLOBAL) return true;
  const scope = normalizePath(rule.scope, '', ctx);
  return roots.some((root) => isInsideKey(scope.key, root.key));
}

const PATH_KEYS = ['file_path', 'notebook_path', 'path', 'directory', 'dir', 'cwd', 'folder'];
const PATH_LIST_KEYS = ['paths', 'file_paths'];

const asString = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined;

export function toolPaths(request: GuardInput): string[] {
  const input = request.toolInput;
  const out: string[] = [];
  for (const key of PATH_KEYS) {
    const value = asString(input[key]);
    if (value !== undefined) out.push(value);
  }
  for (const key of PATH_LIST_KEYS) {
    const list = input[key];
    if (Array.isArray(list))
      for (const v of list) if (typeof v === 'string' && v !== '') out.push(v);
  }
  // Glob's pattern is itself a path when it is absolute or climbs out with `..`
  const pattern = asString(input.pattern);
  if (
    request.tool === 'Glob' &&
    pattern !== undefined &&
    /^([A-Za-z]:|[\\/]|~)|(^|[\\/])\.\.([\\/]|$)/.test(pattern)
  ) {
    const wild = pattern.search(/[*?[{]/);
    out.push(wild >= 0 ? pattern.slice(0, wild) || '.' : pattern);
  }
  if (
    out.length === 0 &&
    (request.kind === 'read' || request.kind === 'edit') &&
    request.target !== ''
  ) {
    out.push(request.target);
  }
  return out;
}

/** The command text of a shell tool, or null for any other tool */
export function commandOf(request: GuardInput): string | null {
  const command = asString(request.toolInput.command);
  if (command !== undefined) return command;
  return request.kind === 'command' && request.target !== '' ? request.target : null;
}

export const shellOf = (tool: string): ShellKind =>
  /powershell|pwsh/i.test(tool) ? 'powershell' : 'posix';

interface Hit {
  rule: GuardRule;
  detail: string;
}

function reasonFor(hit: Hit): string {
  const builtin = BUILTIN_BY_ID.get(hit.rule.id);
  if (hit.rule.note !== '') return hit.rule.note;
  if (hit.rule.builtin && builtin) return builtin.reason;
  const verb = hit.rule.action === 'block' ? 'blocked' : 'needs your approval';
  return hit.rule.kind === 'protected_path'
    ? `${hit.detail} is a protected path (${hit.rule.pattern}); it ${verb}.`
    : `This command ${verb} by your guard rule "${hit.rule.pattern}": ${hit.detail}`;
}

const actionRank = (rule: GuardRule): number => (rule.action === 'block' ? 0 : 1);

function pickBest(hits: Hit[]): Hit {
  return [...hits].sort(
    (a, b) =>
      actionRank(a.rule) - actionRank(b.rule) ||
      Number(a.rule.scope === GUARD_SCOPE_GLOBAL) - Number(b.rule.scope === GUARD_SCOPE_GLOBAL) ||
      Number(a.rule.builtin) - Number(b.rule.builtin) ||
      a.rule.id.localeCompare(b.rule.id),
  )[0]!;
}

function outcomeOf(hit: Hit): GuardOutcome {
  // Anything that is not exactly 'block' asks: a hostile or corrupt row can never loosen a check
  const action: GuardAction = hit.rule.action === 'block' ? 'block' : 'ask';
  return { action, ruleId: hit.rule.id, reason: reasonFor(hit) };
}

const MAX_COMMAND = 32_000;
const MAX_PATH = 4096;
const TOO_LONG: GuardOutcome = {
  action: 'ask',
  reason:
    'This request is too long for Crew to check against its guard rules, so it asks you first.',
};

function evaluateInner(
  request: GuardInput,
  rules: readonly GuardRule[],
  ctx: GuardContext,
): GuardOutcome {
  const roots = [request.workspace, ...(ctx.scopeRoots ?? [])].map((p) =>
    normalizePath(p, '', ctx),
  );
  const active = rules.filter(
    (r) => r.enabled && r.kind !== 'turn_budget' && scopeApplies(r, roots, ctx),
  );
  if (active.length === 0) return NO_GUARD_OUTCOME;

  const workspace = normalizePath(request.workspace, '', ctx);
  const command = commandOf(request);
  if (command !== null && command.length > MAX_COMMAND) return TOO_LONG;
  const shell = shellOf(request.tool);
  const parsed = command !== null ? parseCommand(command, shell, request.workspace, ctx) : null;

  // every path the request touches, each as `sure` (certainly a path) or just path-like
  const touched: { path: NormalizedPath; sure: boolean; raw: string }[] = [];
  for (const raw of toolPaths(request)) {
    if (raw.length > MAX_PATH) return TOO_LONG;
    touched.push({ path: normalizePath(raw, request.workspace, ctx), sure: true, raw });
  }
  if (parsed) {
    for (const p of commandPaths(parsed)) {
      if (p.raw.length > MAX_PATH) return TOO_LONG;
      const base = p.cwd ?? workspace.abs;
      const path = normalizePath(p.raw, base, ctx);
      // a `cd` to somewhere unknown makes every relative word suspect
      touched.push({
        path:
          p.cwd === null && !/^([A-Za-z]:|[\\/]|~|[%$])/.test(p.raw)
            ? { ...path, unresolved: true }
            : path,
        sure: p.sure,
        raw: p.raw,
      });
    }
  }

  const hits: Hit[] = [];
  for (const rule of active) {
    if (rule.kind === 'protected_path') {
      if (rule.pattern === OUTSIDE_WORKSPACE_PATTERN) {
        const outside = touched.find((t) => t.sure && !isInsideWorkspace(t.path, workspace, ctx));
        if (outside) hits.push({ rule, detail: outside.raw });
      } else {
        const hit = touched.find((t) => pathMatchesGlob(rule.pattern, t.path, workspace, ctx));
        if (hit) hits.push({ rule, detail: hit.raw });
      }
    } else if (rule.kind === 'blocked_command' && parsed) {
      const compiled = compilePattern(rule.pattern, shell);
      if (!compiled) continue;
      const matched = matchCommandPattern(compiled, parsed, workspace, ctx);
      if (matched !== null) hits.push({ rule, detail: matched });
    }
  }
  return hits.length === 0 ? NO_GUARD_OUTCOME : outcomeOf(pickBest(hits));
}

export function evaluateGuard(
  request: GuardInput,
  rules: readonly GuardRule[],
  ctx: GuardContext,
): GuardOutcome {
  try {
    return evaluateInner(request, rules, ctx);
  } catch {
    return {
      action: 'ask',
      reason: 'Crew could not check its guard rules for this request, so it asks you first.',
    };
  }
}

export type TurnBudgetPeriod = 'session' | 'day';

export interface TurnBudget {
  max: number;
  period: TurnBudgetPeriod;
}

// `20/day`, `5/session` (also `20 per day`). Null when the text is not a budget.
export function parseTurnBudget(pattern: string): TurnBudget | null {
  const match = /^\s*(\d{1,6})\s*(?:\/|per)\s*(session|day)\s*$/i.exec(pattern);
  if (!match) return null;
  const max = Number(match[1]);
  return max >= 0 ? { max, period: match[2]!.toLowerCase() as TurnBudgetPeriod } : null;
}

export const formatTurnBudget = (budget: TurnBudget): string => `${budget.max}/${budget.period}`;

export interface TurnUsage {
  session: number;
  // Turns this agent started since local midnight.
  today: number;
}

export function evaluateTurnBudget(
  turn: { agentId: string; agentName?: string; workspace: string },
  rules: readonly GuardRule[],
  usage: TurnUsage,
  ctx: GuardContext,
): GuardOutcome {
  try {
    const roots = [turn.workspace, ...(ctx.scopeRoots ?? [])].map((p) => normalizePath(p, '', ctx));
    let worst: { rule: GuardRule; budget: TurnBudget; used: number } | null = null;
    for (const rule of rules) {
      if (!rule.enabled || rule.kind !== 'turn_budget' || !scopeApplies(rule, roots, ctx)) continue;
      const budget = parseTurnBudget(rule.pattern);
      if (!budget) continue;
      const used = budget.period === 'day' ? usage.today : usage.session;
      if (used < budget.max) continue;
      if (!worst || budget.max < worst.budget.max) worst = { rule, budget, used };
    }
    if (!worst) return NO_GUARD_OUTCOME;
    const who = turn.agentName ?? 'This agent';
    const span = worst.budget.period === 'day' ? 'today' : 'this session';
    const own = worst.rule.note !== '' ? ` ${worst.rule.note}` : '';
    return {
      action: 'block',
      ruleId: worst.rule.id,
      reason: `${who} has used its turn budget (${worst.budget.max} turns ${span}). Raise or turn off the budget in the guard rules to continue.${own}`,
    };
  } catch {
    return {
      action: 'block',
      reason: 'Crew could not check the turn budget, so no turn was started.',
    };
  }
}

export const MAX_PATTERN_LENGTH = 300;
export const MAX_NOTE_LENGTH = 300;
export const MAX_SCOPE_LENGTH = 500;

export interface GuardRuleInput {
  id?: string;
  scope?: string;
  kind: GuardRuleKind;
  pattern: string;
  action: GuardRuleAction;
  enabled?: boolean;
  note?: string;
}

export type GuardRuleInputResult =
  | { ok: true; value: Required<Omit<GuardRuleInput, 'id'>> & { id?: string } }
  | { ok: false; error: string };

const KINDS: readonly GuardRuleKind[] = ['protected_path', 'blocked_command', 'turn_budget'];

export function validateGuardRuleInput(raw: unknown): GuardRuleInputResult {
  if (typeof raw !== 'object' || raw === null) return { ok: false, error: 'Bad request.' };
  const input = raw as Record<string, unknown>;
  const kind = input.kind;
  if (typeof kind !== 'string' || !KINDS.includes(kind as GuardRuleKind)) {
    return { ok: false, error: 'Pick what kind of rule this is.' };
  }
  const pattern = typeof input.pattern === 'string' ? input.pattern.trim() : '';
  if (pattern === '') return { ok: false, error: 'The rule needs a pattern.' };
  if (pattern.length > MAX_PATTERN_LENGTH) return { ok: false, error: 'That pattern is too long.' };
  let action = input.action;
  if (action !== 'block' && action !== 'ask') {
    return { ok: false, error: 'A rule can only block an action or ask first.' };
  }
  const scope =
    typeof input.scope === 'string' && input.scope.trim() !== ''
      ? input.scope.trim()
      : GUARD_SCOPE_GLOBAL;
  if (scope.length > MAX_SCOPE_LENGTH) return { ok: false, error: 'That folder path is too long.' };
  if (scope !== GUARD_SCOPE_GLOBAL && !/^([A-Za-z]:[\\/]|\\\\|\/)/.test(scope)) {
    return { ok: false, error: 'A project rule needs the full path of the project folder.' };
  }
  const note = typeof input.note === 'string' ? input.note.trim().slice(0, MAX_NOTE_LENGTH) : '';
  const enabled = input.enabled === undefined ? true : input.enabled === true;

  if (kind === 'turn_budget') {
    if (!parseTurnBudget(pattern)) {
      return { ok: false, error: 'A turn budget looks like 20/day or 5/session.' };
    }
    action = 'block';
  } else if (kind === 'blocked_command' && compilePattern(pattern, 'posix') === null) {
    return { ok: false, error: 'That command pattern is empty.' };
  }
  const id = typeof input.id === 'string' && input.id !== '' ? input.id : undefined;
  return {
    ok: true,
    value: {
      ...(id !== undefined ? { id } : {}),
      scope,
      kind: kind as GuardRuleKind,
      pattern,
      action: action as GuardRuleAction,
      enabled,
      note,
    },
  };
}

// One thing the guard stopped (a tool request blocked, or a turn refused by the budget).
export interface GuardBlock {
  agentId: string;
  ruleId: string;
  reason: string;
  tool: string;
  target: string;
  ts: number;
}

export type SaveGuardRuleResult = { ok: true; rule: GuardRule } | { ok: false; error: string };
