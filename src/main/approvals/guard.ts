import type { ToolKind } from '@shared/events';
import type { GuardOutcome } from '@shared/guard';

export type GuardVerdict = 'none' | 'ask' | 'block';

export interface GuardRequest {
  source: 'internal' | 'external';
  // Which hook event this answers.
  event: 'PreToolUse' | 'PermissionRequest';
  agentId: string;
  tool: string;
  toolInput: Record<string, unknown>;
  kind: ToolKind;
  /** the exact command, path or URL (as the card shows it) */
  target: string;
  workspace: string;
}

/** An engine may answer with just a verdict, or with the rule and the reason as well */
export type GuardEvaluator = (request: GuardRequest) => GuardVerdict | GuardOutcome;

let evaluator: GuardEvaluator = () => 'none';

export function setGuardEvaluator(next: GuardEvaluator | null): void {
  evaluator = next ?? (() => 'none');
}

// The reason shown for a 'block' when the engine gave none.
export const GUARD_BLOCK_REASON = 'Blocked by a Crew guard rule.';
export const GUARD_ASK_REASON = 'A Crew guard rule asks you first.';

export function guardCheck(request: GuardRequest): GuardOutcome {
  try {
    const answer = evaluator(request);
    const outcome: GuardOutcome =
      typeof answer === 'string' ? { action: answer, reason: '' } : answer;
    if (outcome.action === 'block') {
      return {
        action: 'block',
        ...(outcome.ruleId !== undefined ? { ruleId: outcome.ruleId } : {}),
        reason: outcome.reason || GUARD_BLOCK_REASON,
      };
    }
    if (outcome.action === 'ask') {
      return {
        action: 'ask',
        ...(outcome.ruleId !== undefined ? { ruleId: outcome.ruleId } : {}),
        reason: outcome.reason || GUARD_ASK_REASON,
      };
    }
    return { action: 'none', reason: '' };
  } catch {
    return { action: 'ask', reason: GUARD_ASK_REASON };
  }
}

// just the verdict.
export function evaluateBeforeAnswer(request: GuardRequest): GuardVerdict {
  return guardCheck(request).action;
}
