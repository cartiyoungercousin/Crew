import { afterEach, describe, expect, it } from 'vitest';
import {
  GUARD_BLOCK_REASON,
  evaluateBeforeAnswer,
  setGuardEvaluator,
  type GuardRequest,
} from './guard';

const REQUEST: GuardRequest = {
  source: 'internal',
  event: 'PreToolUse',
  agentId: 'a',
  tool: 'Bash',
  toolInput: { command: 'ls' },
  kind: 'command',
  target: 'ls',
  workspace: '/ws',
};

afterEach(() => setGuardEvaluator(null));

describe('evaluateBeforeAnswer', () => {
  it("defaults to 'none' for everything", () => {
    expect(evaluateBeforeAnswer(REQUEST)).toBe('none');
    expect(
      evaluateBeforeAnswer({ ...REQUEST, source: 'external', event: 'PermissionRequest' }),
    ).toBe('none');
  });

  it("passes only 'ask' and 'block' through: it can never allow", () => {
    setGuardEvaluator(() => 'ask');
    expect(evaluateBeforeAnswer(REQUEST)).toBe('ask');
    setGuardEvaluator(() => 'block');
    expect(evaluateBeforeAnswer(REQUEST)).toBe('block');
    setGuardEvaluator(() => 'allow' as never);
    expect(evaluateBeforeAnswer(REQUEST)).toBe('none');
    setGuardEvaluator(() => true as never);
    expect(evaluateBeforeAnswer(REQUEST)).toBe('none');
  });

  it('a rule engine that throws makes Crew ask, never allow', () => {
    setGuardEvaluator(() => {
      throw new Error('bad rule');
    });
    expect(evaluateBeforeAnswer(REQUEST)).toBe('ask');
  });

  it('hands the evaluator the whole request', () => {
    const seen: GuardRequest[] = [];
    setGuardEvaluator((r) => (seen.push(r), 'none'));
    evaluateBeforeAnswer(REQUEST);
    expect(seen).toEqual([REQUEST]);
    expect(GUARD_BLOCK_REASON).toMatch(/guard rule/);
  });
});
