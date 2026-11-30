import { describe, expect, it } from 'vitest';
import type { AgentConfig } from './agent';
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
  permissionProfile: 'ask',
};

let seq = 0;
function ev<K extends AgentEventType>(type: K, payload: AgentEventPayloads[K]): AgentEvent {
  seq += 1;
  return { seq, agentId: 'a1', turnId: 't1', ts: 1000 + seq, type, payload } as AgentEvent;
}

describe('lastTest.output', () => {
  it('keeps what the test command printed with its result', () => {
    let s = createAgentState(config);
    s = reduceAgent(
      s,
      ev('tool_output', {
        toolUseId: 'u1',
        tail: 'Tests  2 failed | 2 passed',
        tool: 'Bash',
        isError: true,
      }),
    );
    s = reduceAgent(s, ev('test_result', { toolUseId: 'u1', command: 'npm test', passed: false }));
    expect(s.lastTest).toMatchObject({
      passed: false,
      command: 'npm test',
      output: 'Tests  2 failed | 2 passed',
    });
  });

  it('has no output when the printed text belongs to another tool call', () => {
    let s = createAgentState(config);
    s = reduceAgent(
      s,
      ev('tool_output', { toolUseId: 'other', tail: 'something else', tool: 'Bash' }),
    );
    s = reduceAgent(s, ev('test_result', { toolUseId: 'u2', command: 'npm test', passed: true }));
    expect(s.lastTest?.output).toBeUndefined();
    expect(s.lastTest?.passed).toBe(true);
  });
});

describe('lastTurnUsage', () => {
  it('is the usage of the latest finished turn that reported one, and survives a turn without usage', () => {
    let s = createAgentState(config);
    expect(s.lastTurnUsage).toBeUndefined();
    const first = { input: 10, cacheRead: 200, cacheWrite: 30, output: 5 };
    s = reduceAgent(s, ev('turn_end', { reason: 'done', usage: first }));
    expect(s.lastTurnUsage).toEqual(first);
    s = reduceAgent(s, ev('turn_end', { reason: 'stopped' }));
    expect(s.lastTurnUsage).toEqual(first);
    const second = { input: 1, cacheRead: 2, cacheWrite: 3, output: 4 };
    s = reduceAgent(s, ev('turn_end', { reason: 'done', usage: second }));
    expect(s.lastTurnUsage).toEqual(second);
    // the running totals still add up
    expect(s.tokens).toEqual({ input: 11, cacheRead: 202, cacheWrite: 33, output: 9 });
  });
});
