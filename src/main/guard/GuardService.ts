// The user's guard rules at run time (UTILITY_PASS C2)

import { realpathSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import type { AgentEvent } from '@shared/events';
import { networkShareOf } from '@shared/guardPaths';
import {
  evaluateGuard,
  evaluateTurnBudget,
  validateGuardRuleInput,
  type GuardBlock,
  type GuardContext,
  type GuardOutcome,
  type GuardRule,
  type SaveGuardRuleResult,
  type TurnUsage,
} from '@shared/guard';
import type { SimpleResult } from '@shared/ipc';
import { logError } from '../log';
import type { GuardRequest } from '../approvals/guard';
import type { Db } from '../storage';
import {
  deleteGuardRule,
  getGuardRule,
  insertGuardRule,
  listGuardRules,
  setGuardRuleEnabled,
  updateGuardRule,
} from '../storage/guardRules';

export const MAX_GUARD_RULES = 300;
const MAX_BLOCKS = 200;

export interface GuardAgentView {
  name?: string;
  workspacePath: string;
  // The project an isolated copy (worktree) was made from.
  worktreeOf?: string;
}

export interface GuardServiceOptions {
  db: Db;
  getAgent: (agentId: string) => GuardAgentView | undefined;
  onRulesChanged?: (rules: GuardRule[]) => void;
  now?: () => number;
  platform?: NodeJS.Platform;
  home?: string;
  realpath?: ((absolute: string) => string | null) | null;
  newId?: () => string;
}

/** the real location of an absolute path (forward slashes), following symlinks of what exists */
export function realpathOfExisting(absolute: string): string | null {
  let current = absolute;
  const rest: string[] = [];
  for (let i = 0; i < 64; i++) {
    try {
      const real = realpathSync.native(current);
      const joined = rest.length > 0 ? `${real}/${rest.reverse().join('/')}` : real;
      return joined.replace(/\\/g, '/');
    } catch {
      const cut = Math.max(current.lastIndexOf('/'), current.lastIndexOf('\\'));
      if (cut <= 0) return null;
      rest.push(current.slice(cut + 1));
      current = current.slice(0, cut);
    }
  }
  return null;
}

export type TurnGateResult = { ok: true } | { ok: false; error: string };

export class GuardService {
  private rules: GuardRule[];
  private readonly blocks: GuardBlock[] = [];
  private readonly sessionStart = new Map<string, number>();
  private readonly startedAt: number;
  private readonly now: () => number;
  private readonly platform: NodeJS.Platform;

  constructor(private readonly options: GuardServiceOptions) {
    this.now = options.now ?? Date.now;
    this.platform = options.platform ?? process.platform;
    this.startedAt = this.now();
    this.rules = listGuardRules(options.db);
  }

  list(): GuardRule[] {
    return this.rules.map((r) => ({ ...r }));
  }

  save(raw: unknown): SaveGuardRuleResult {
    const parsed = validateGuardRuleInput(raw);
    if (!parsed.ok) return parsed;
    const input = parsed.value;
    try {
      if (input.id === undefined) {
        if (this.rules.length >= MAX_GUARD_RULES) {
          return {
            ok: false,
            error: 'That is a lot of rules. Remove some you no longer need first.',
          };
        }
        const rule: GuardRule = {
          id: this.options.newId?.() ?? `rule-${randomUUID()}`,
          scope: input.scope,
          kind: input.kind,
          pattern: input.pattern,
          action: input.action,
          enabled: input.enabled,
          builtin: false,
          note: input.note,
          createdAt: this.now(),
        };
        insertGuardRule(this.options.db, rule);
        this.refresh();
        return { ok: true, rule };
      }
      const existing = getGuardRule(this.options.db, input.id);
      if (!existing) return { ok: false, error: 'That rule is gone.' };
      const next: GuardRule = existing.builtin
        ? {
            ...existing,
            action: existing.kind === 'turn_budget' ? 'block' : input.action,
            enabled: input.enabled,
            note: input.note,
            pattern:
              existing.kind === 'turn_budget' && input.kind === 'turn_budget'
                ? input.pattern
                : existing.pattern,
          }
        : {
            ...existing,
            scope: input.scope,
            kind: input.kind,
            pattern: input.pattern,
            action: input.action,
            enabled: input.enabled,
            note: input.note,
          };
      updateGuardRule(this.options.db, existing.id, next);
      this.refresh();
      return { ok: true, rule: next };
    } catch (error) {
      logError('could not save the guard rule:', error);
      return { ok: false, error: 'Could not save the rule.' };
    }
  }

  toggle(id: string, enabled: boolean): SaveGuardRuleResult {
    try {
      const existing = getGuardRule(this.options.db, id);
      if (!existing) return { ok: false, error: 'That rule is gone.' };
      setGuardRuleEnabled(this.options.db, id, enabled);
      this.refresh();
      return { ok: true, rule: { ...existing, enabled } };
    } catch (error) {
      logError('could not switch the guard rule:', error);
      return { ok: false, error: 'Could not change the rule.' };
    }
  }

  delete(id: string): SimpleResult {
    try {
      const existing = getGuardRule(this.options.db, id);
      if (!existing) return { ok: false, error: 'That rule is gone.' };
      if (existing.builtin) {
        return {
          ok: false,
          error: 'A built-in rule cannot be deleted. Turn it off instead.',
        };
      }
      deleteGuardRule(this.options.db, id);
      this.refresh();
      return { ok: true };
    } catch (error) {
      logError('could not delete the guard rule:', error);
      return { ok: false, error: 'Could not delete the rule.' };
    }
  }

  private refresh(): void {
    this.rules = listGuardRules(this.options.db);
    this.options.onRulesChanged?.(this.list());
  }

  private contextFor(agent: GuardAgentView | undefined): GuardContext {
    const realpath =
      this.options.realpath === undefined ? realpathOfExisting : this.options.realpath;
    const scopeRoots = [agent?.workspacePath, agent?.worktreeOf].filter((p): p is string => !!p);
    return {
      platform: this.platform === 'win32' ? 'win32' : 'posix',
      caseInsensitive: this.platform === 'win32' || this.platform === 'darwin',
      home: (this.options.home ?? homedir()).replace(/\\/g, '/'),
      ...(realpath ? { realpath } : {}),
      scopeRoots,
      // only the share the project is on may be looked up on disk (a path on any other share is
      // not: see PathContext)
      ownShares: scopeRoots.map(networkShareOf).filter((s): s is string => s !== null),
    };
  }

  evaluate(request: GuardRequest): GuardOutcome {
    const agent = this.options.getAgent(request.agentId);
    return evaluateGuard(request, this.rules, this.contextFor(agent));
  }

  turnUsage(agentId: string): TurnUsage {
    const now = this.now();
    const midnight = new Date(now);
    midnight.setHours(0, 0, 0, 0);
    // Messages are stamped when a turn starts
    const count = (sql: string, since: number): number =>
      this.options.db.all<{ n: number }>(
        `SELECT COUNT(*) AS n FROM messages WHERE agent_id = ? AND role = 'user' AND created_at ${sql} ?`,
        [agentId, since],
      )[0]?.n ?? 0;
    return {
      session: count('>', this.sessionStart.get(agentId) ?? this.startedAt),
      today: count('>=', midnight.getTime()),
    };
  }

  resetSession(agentId: string): void {
    this.sessionStart.set(agentId, this.now());
  }

  checkTurn(agentId: string): TurnGateResult {
    if (!this.rules.some((r) => r.enabled && r.kind === 'turn_budget')) return { ok: true };
    try {
      const agent = this.options.getAgent(agentId);
      const outcome = evaluateTurnBudget(
        {
          agentId,
          ...(agent?.name !== undefined ? { agentName: agent.name } : {}),
          workspace: agent?.workspacePath ?? '',
        },
        this.rules,
        this.turnUsage(agentId),
        this.contextFor(agent),
      );
      if (outcome.action === 'none') return { ok: true };
      this.record({
        agentId,
        ruleId: outcome.ruleId ?? 'turn-budget',
        reason: outcome.reason,
        tool: 'turn',
        target: '',
        ts: this.now(),
      });
      return { ok: false, error: outcome.reason };
    } catch (error) {
      logError('turn budget check failed (no turn was started):', error);
      return { ok: false, error: 'Crew could not check the turn budget, so no turn was started.' };
    }
  }

  handleEvent(event: AgentEvent): void {
    if (event.type !== 'guard_block') return;
    this.record({
      agentId: event.agentId,
      ruleId: event.payload.ruleId,
      reason: event.payload.reason,
      tool: event.payload.tool,
      target: event.payload.target,
      ts: event.ts,
    });
  }

  private record(block: GuardBlock): void {
    this.blocks.push(block);
    if (this.blocks.length > MAX_BLOCKS) this.blocks.splice(0, this.blocks.length - MAX_BLOCKS);
  }

  /** The newest `limit` blocks, newest first */
  recentBlocks(limit = 20): GuardBlock[] {
    const n = Math.max(0, Math.min(MAX_BLOCKS, Math.floor(limit)));
    return n === 0 ? [] : this.blocks.slice(-n).reverse();
  }
}
