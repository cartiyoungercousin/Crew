import { describe, expect, it } from 'vitest';
import type { AgentConfig, AgentState } from './agent';
import type { AgentEvent, AgentEventPayloads, AgentEventType } from './events';
import { createAgentState, reduceAgent } from './agentReducer';

const config: AgentConfig = {
  id: 'ext-s1',
  name: 'Terminal · demo',
  role: 'Terminal session',
  color: '#7b8794',
  voice: null,
  voiceMuted: true,
  workspacePath: '/ws/demo',
  model: null,
  adapter: 'external',
  permissionProfile: 'ask',
  external: { sessionId: 's1', cwd: '/ws/demo' },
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
    agentId: 'ext-s1',
    turnId: extra.turnId ?? 't1',
    ts: extra.ts ?? NOW + seq,
    type,
    payload,
    ...(extra.parentId ? { parentId: extra.parentId } : {}),
  } as AgentEvent;
}
const run = (state: AgentState, ...events: AgentEvent[]) =>
  events.reduce((s, e) => reduceAgent(s, e), state);
const fresh = () => createAgentState(config);

describe('a fresh agent', () => {
  it('has empty monitor fields', () => {
    const s = fresh();
    expect(s).toMatchObject({
      todos: [],
      outputTail: null,
      model: null,
      context: null,
      compacting: false,
      lastCompactionTs: null,
      limit: null,
      lastTest: null,
    });
  });
});

describe('todos_update', () => {
  it('replaces the whole list each time', () => {
    const s = run(
      fresh(),
      ev('todos_update', { todos: [{ content: 'A', status: 'pending' }] }),
      ev('todos_update', {
        todos: [
          { content: 'A', status: 'completed' },
          { content: 'B', status: 'in_progress', activeForm: 'Doing B' },
        ],
      }),
    );
    expect(s.todos.map((t) => `${t.content}:${t.status}`)).toEqual([
      'A:completed',
      'B:in_progress',
    ]);
  });

  it('ignores a subagent list, and survives a new turn', () => {
    const s = run(
      fresh(),
      ev('todos_update', { todos: [{ content: 'Plan', status: 'pending' }] }),
      ev('todos_update', { todos: [] }, { parentId: 'sub1' }),
      ev('turn_start', { userMessage: 'next' }),
    );
    expect(s.todos).toHaveLength(1);
  });
});

describe('tool_output', () => {
  it('keeps only the latest output', () => {
    const s = run(
      fresh(),
      ev('tool_output', { toolUseId: 'a', tail: 'first' }),
      ev('tool_output', { toolUseId: 'b', tail: 'boom', tool: 'Bash', isError: true }),
    );
    expect(s.outputTail).toMatchObject({
      toolUseId: 'b',
      tail: 'boom',
      tool: 'Bash',
      isError: true,
    });
  });

  it('defaults tool to "" and isError to false; ignores subagents', () => {
    const s = run(
      fresh(),
      ev('tool_output', { toolUseId: 'a', tail: 'x' }),
      ev('tool_output', { toolUseId: 'z', tail: 'sub' }, { parentId: 'sub1' }),
    );
    expect(s.outputTail).toMatchObject({ toolUseId: 'a', tool: '', isError: false });
  });
});

describe('model and context', () => {
  it('stores the model and the context fill', () => {
    const s = run(
      fresh(),
      ev('model_info', { model: 'claude-sonnet-5-5' }),
      ev('context_usage', { used: 124_000, window: 200_000 }),
    );
    expect(s.model).toBe('claude-sonnet-5-5');
    expect(s.context).toEqual({ used: 124_000, window: 200_000 });
  });

  it('ignores subagent events', () => {
    const s = run(
      fresh(),
      ev('model_info', { model: 'sub' }, { parentId: 'x' }),
      ev('context_usage', { used: 1, window: 2 }, { parentId: 'x' }),
    );
    expect(s.model).toBeNull();
    expect(s.context).toBeNull();
  });
});

describe('compaction', () => {
  it('start sets compacting, end clears it and stamps the time', () => {
    const started = run(fresh(), ev('compaction', { phase: 'start' }));
    expect(started.compacting).toBe(true);
    const ended = run(
      started,
      ev('compaction', { phase: 'end', preTokens: 190_000 }, { ts: NOW + 99 }),
    );
    expect(ended.compacting).toBe(false);
    expect(ended.lastCompactionTs).toBe(NOW + 99);
  });

  it('an end alone (the transcript only records the end) stamps the time', () => {
    const s = run(fresh(), ev('compaction', { phase: 'end', preTokens: 5 }));
    expect(s.lastCompactionTs).not.toBeNull();
    expect(s.compacting).toBe(false);
  });
});

describe('usage_limit', () => {
  it('a warning is shown but does not change the character', () => {
    const s = run(fresh(), ev('usage_limit', { status: 'warning', limitType: 'five_hour' }));
    expect(s.limit).toMatchObject({ status: 'warning', limitType: 'five_hour' });
    expect(s.visual).toBe('idle');
  });

  it('a rejection puts the character in the error state with the reset time', () => {
    const resetsAt = NOW + 2 * 3_600_000;
    const s = run(fresh(), ev('usage_limit', { status: 'rejected', resetsAt }));
    expect(s.limit).toMatchObject({ status: 'rejected', resetsAt });
    expect(s.visual).toBe('error');
    expect(s.label).toMatch(/Usage limit reached/);
  });

  it('stays until the reset time has passed, then the next turn clears it', () => {
    const resetsAt = NOW + 60_000;
    const limited = run(fresh(), ev('usage_limit', { status: 'rejected', resetsAt }));
    const early = run(limited, ev('turn_start', { userMessage: 'again' }, { ts: NOW + 1000 }));
    expect(early.limit).not.toBeNull();
    const later = run(limited, ev('turn_start', { userMessage: 'again' }, { ts: NOW + 120_000 }));
    expect(later.limit).toBeNull();
  });
});

describe('test_result', () => {
  it('keeps the last test with its command and verdict', () => {
    const s = run(
      fresh(),
      ev('test_result', { toolUseId: 'a', command: 'npm test', passed: false }),
      ev('test_result', { toolUseId: 'b', command: 'vitest run', passed: true }),
    );
    expect(s.lastTest).toMatchObject({ toolUseId: 'b', command: 'vitest run', passed: true });
  });
});

describe('purity', () => {
  it('does not mutate the previous state', () => {
    const before = fresh();
    const frozen = JSON.stringify(before);
    run(before, ev('model_info', { model: 'm' }), ev('todos_update', { todos: [] }));
    expect(JSON.stringify(before)).toBe(frozen);
  });
});
