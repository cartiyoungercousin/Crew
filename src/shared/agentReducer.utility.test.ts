import { describe, expect, it } from 'vitest';
import type { AgentConfig, AgentState } from './agent';
import type { AgentEvent, AgentEventPayloads, AgentEventType } from './events';
import { createAgentState, reduceAgent } from './agentReducer';

const config: AgentConfig = {
  id: 'a1',
  name: 'Scout',
  role: 'Researcher',
  color: '#4f8cff',
  voice: null,
  voiceMuted: false,
  workspacePath: '/ws/scout',
  model: null,
  adapter: 'mock',
  permissionProfile: 'read_only',
};

let seq = 0;
const NOW = new Date(2026, 10, 18, 9, 0).getTime();
function ev<K extends AgentEventType>(
  type: K,
  payload: AgentEventPayloads[K],
  extra: { parentId?: string; turnId?: string; ts?: number } = {},
): AgentEvent {
  seq += 1;
  return {
    seq,
    agentId: 'a1',
    turnId: extra.turnId ?? 't1',
    ts: extra.ts ?? NOW + seq,
    type,
    payload,
    ...(extra.parentId ? { parentId: extra.parentId } : {}),
  } as AgentEvent;
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

const run = (state: AgentState, ...events: AgentEvent[]) =>
  events.reduce((s, e) => reduceAgent(s, e), state);
const fresh = () => deepFreeze(createAgentState(config));
const started = () => run(fresh(), ev('turn_start', { userMessage: 'go' }));

describe('a new agent', () => {
  it('starts with empty utility fields', () => {
    const s = fresh();
    expect(s.todos).toEqual([]);
    expect(s.outputTail).toBeNull();
    expect(s.model).toBeNull();
    expect(s.context).toBeNull();
    expect(s.compacting).toBe(false);
    expect(s.lastCompactionTs).toBeNull();
    expect(s.limit).toBeNull();
    expect(s.lastTest).toBeNull();
  });
});

describe('todos', () => {
  const todos = [
    { content: 'A', status: 'completed' as const },
    { content: 'B', status: 'in_progress' as const, activeForm: 'Doing B' },
  ];

  it('todos_update replaces the whole list and survives into the next turn', () => {
    let s = run(started(), ev('todos_update', { todos }));
    expect(s.todos).toEqual(todos);
    s = run(s, ev('todos_update', { todos: [{ content: 'C', status: 'pending' }] }));
    expect(s.todos).toEqual([{ content: 'C', status: 'pending' }]);
    s = run(s, ev('turn_end', { reason: 'done' }), ev('turn_start', { userMessage: 'more' }));
    expect(s.todos).toEqual([{ content: 'C', status: 'pending' }]);
  });

  it("a subagent's list is not the agent's plan", () => {
    const s = run(started(), ev('todos_update', { todos }, { parentId: 'sub1' }));
    expect(s.todos).toEqual([]);
  });

  it('does not change the visual state (the TodoWrite tool_start does that)', () => {
    const before = started();
    const after = run(before, ev('todos_update', { todos }));
    expect(after.visual).toBe(before.visual);
    expect(after.label).toBe(before.label);
  });
});

describe('outputTail', () => {
  it('keeps the last top-level tool output with its tool name and error flag', () => {
    const s = run(
      started(),
      ev('tool_output', { toolUseId: 'u1', tail: 'ok', tool: 'Bash', isError: false }),
      ev('tool_output', { toolUseId: 'u2', tail: 'boom', tool: 'Bash', isError: true }),
    );
    expect(s.outputTail).toMatchObject({
      toolUseId: 'u2',
      tail: 'boom',
      tool: 'Bash',
      isError: true,
    });
  });

  it('defaults the tool to "" and isError to false, and ignores subagents', () => {
    let s = run(started(), ev('tool_output', { toolUseId: 'u1', tail: 'x' }));
    expect(s.outputTail).toMatchObject({ tool: '', isError: false });
    s = run(s, ev('tool_output', { toolUseId: 'u9', tail: 'sub' }, { parentId: 'sub1' }));
    expect(s.outputTail?.toolUseId).toBe('u1');
  });
});

describe('model and context', () => {
  it('model_info sets the model; a subagent does not', () => {
    let s = run(started(), ev('model_info', { model: 'claude-sonnet-5-5' }));
    expect(s.model).toBe('claude-sonnet-5-5');
    s = run(s, ev('model_info', { model: 'haiku' }, { parentId: 'sub1' }));
    expect(s.model).toBe('claude-sonnet-5-5');
  });

  it('context_usage sets the gauge and stays after the turn', () => {
    let s = run(started(), ev('context_usage', { used: 50_000, window: 200_000 }));
    expect(s.context).toEqual({ used: 50_000, window: 200_000 });
    s = run(s, ev('turn_end', { reason: 'done' }));
    expect(s.context).toEqual({ used: 50_000, window: 200_000 });
    s = run(s, ev('context_usage', { used: 1, window: 2 }, { parentId: 'sub1' }));
    expect(s.context).toEqual({ used: 50_000, window: 200_000 });
  });
});

describe('compaction', () => {
  it('start sets compacting, end clears it and stamps the time', () => {
    let s = run(started(), ev('compaction', { phase: 'start' }));
    expect(s.compacting).toBe(true);
    expect(s.lastCompactionTs).toBeNull();
    const end = ev('compaction', { phase: 'end', preTokens: 150_000 });
    s = run(s, end);
    expect(s.compacting).toBe(false);
    expect(s.lastCompactionTs).toBe(end.ts);
  });

  it('a turn ending mid-compaction does not leave it stuck', () => {
    const s = run(
      started(),
      ev('compaction', { phase: 'start' }),
      ev('turn_end', { reason: 'stopped' }),
    );
    expect(s.compacting).toBe(false);
  });
});

describe('usage limits', () => {
  const reset = NOW + 2.5 * 60 * 60 * 1000;

  it('a warning is recorded without changing what the character shows', () => {
    const before = started();
    const s = run(
      before,
      ev('usage_limit', { status: 'warning', resetsAt: reset, limitType: 'five_hour' }),
    );
    expect(s.limit).toMatchObject({
      status: 'warning',
      resetsAt: reset,
      limitType: 'five_hour',
      turnId: 't1',
    });
    expect(s.visual).toBe(before.visual);
    expect(s.label).toBe(before.label);
  });

  it('a rejected turn ends as a clear "Usage limit reached" state with the reset time, not as "Error"', () => {
    const s = run(
      started(),
      ev('usage_limit', { status: 'rejected', resetsAt: reset }),
      ev('turn_end', { reason: 'error' }),
    );
    expect(s.visual).toBe('error');
    expect(s.label).toMatch(/^Usage limit reached · resets \d\d:\d\d$/);
    expect(s.label.length).toBeLessThanOrEqual(40);
    expect(s.busy).toBe(false);
    expect(s.limit?.status).toBe('rejected');
  });

  it('shows the state at once, before the turn ends, and works without a reset time', () => {
    const s = run(started(), ev('usage_limit', { status: 'rejected' }));
    expect(s).toMatchObject({ visual: 'error', label: 'Usage limit reached' });
    expect(run(s, ev('turn_end', { reason: 'error' })).label).toBe('Usage limit reached');
  });

  it('an ordinary error turn keeps the plain "Error" label', () => {
    const s = run(started(), ev('turn_end', { reason: 'error' }));
    expect(s.label).toBe('Error');
  });

  it('a rejection from an older turn does not rename a later, ordinary error', () => {
    let s = run(
      started(),
      ev('usage_limit', { status: 'rejected', resetsAt: reset }),
      ev('turn_end', { reason: 'error' }),
    );
    s = run(
      s,
      ev('turn_start', { userMessage: 'again' }, { turnId: 't2' }),
      ev('turn_end', { reason: 'error' }, { turnId: 't2' }),
    );
    expect(s.label).toBe('Error');
  });

  it('a turn that went on after the warning (extra usage) and finished done clears the rejection', () => {
    const s = run(
      started(),
      ev('usage_limit', { status: 'rejected', resetsAt: reset }),
      ev('turn_end', { reason: 'done' }),
    );
    expect(s.limit).toBeNull();
    expect(s.visual).toBe('done');
  });

  it('a later turn that ends well lifts a rejection that stood when it began (a new account, extra usage)', () => {
    let s = run(
      started(),
      ev('usage_limit', { status: 'rejected', resetsAt: reset }),
      ev('turn_end', { reason: 'error' }),
    );
    s = run(s, ev('turn_start', { userMessage: 'again' }, { turnId: 't2', ts: NOW + 1000 }));
    expect(s.limit?.status).toBe('rejected'); // it stands while the new turn runs
    s = run(s, ev('turn_end', { reason: 'done' }, { turnId: 't2' }));
    expect(s.limit).toBeNull();
    expect(s.visual).toBe('done');
  });

  it('a later turn that fails, or is stopped, keeps the rejection', () => {
    for (const reason of ['error', 'stopped', 'denied'] as const) {
      let s = run(
        started(),
        ev('usage_limit', { status: 'rejected', resetsAt: reset }),
        ev('turn_end', { reason: 'error' }),
      );
      s = run(
        s,
        ev('turn_start', { userMessage: 'again' }, { turnId: 't2', ts: NOW + 1000 }),
        ev('turn_end', { reason }, { turnId: 't2' }),
      );
      expect(s.limit?.status).toBe('rejected');
    }
  });

  it("a rejection a terminal session reports while its turn runs is not lifted by that turn's own Stop", () => {
    // (the transcript gives the refusal an id of its own, and the Stop hook that follows ends the
    // turn "done")
    let s = run(
      started(),
      ev('usage_limit', { status: 'rejected', resetsAt: reset }, { turnId: 'ext-a:limit' }),
    );
    s = run(s, ev('turn_end', { reason: 'done' }));
    expect(s.limit?.status).toBe('rejected');
  });

  it('the limit stays until its reset time has passed, then the next turn clears it', () => {
    let s = run(
      started(),
      ev('usage_limit', { status: 'warning', resetsAt: reset }),
      ev('turn_end', { reason: 'done' }),
    );
    s = run(s, ev('turn_start', { userMessage: 'next' }, { turnId: 't2', ts: NOW + 1000 }));
    expect(s.limit?.status).toBe('warning');
    s = run(s, ev('turn_end', { reason: 'done' }, { turnId: 't2' }));
    s = run(s, ev('turn_start', { userMessage: 'later' }, { turnId: 't3', ts: reset + 1 }));
    expect(s.limit).toBeNull();
  });

  it('a limit with no known reset time is dropped at the next turn (it reports itself again)', () => {
    let s = run(
      started(),
      ev('usage_limit', { status: 'rejected' }),
      ev('turn_end', { reason: 'error' }),
    );
    s = run(s, ev('turn_start', { userMessage: 'again' }, { turnId: 't2' }));
    expect(s.limit).toBeNull();
  });
});

describe('lastTest', () => {
  it('records the last test result', () => {
    const fail = ev('test_result', { toolUseId: 'u1', command: 'npm test', passed: false });
    let s = run(started(), fail);
    expect(s.lastTest).toEqual({
      passed: false,
      command: 'npm test',
      ts: fail.ts,
      toolUseId: 'u1',
    });
    const pass = ev('test_result', { toolUseId: 'u2', command: 'npm test', passed: true });
    s = run(s, pass);
    expect(s.lastTest).toEqual({ passed: true, command: 'npm test', ts: pass.ts, toolUseId: 'u2' });
  });

  it('survives into the next turn', () => {
    let s = run(started(), ev('test_result', { toolUseId: 'u1', command: 'pytest', passed: true }));
    s = run(s, ev('turn_end', { reason: 'done' }), ev('turn_start', { userMessage: 'x' }));
    expect(s.lastTest?.passed).toBe(true);
  });
});
