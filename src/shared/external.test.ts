import { describe, expect, it } from 'vitest';
import {
  MAX_AGENTS,
  isExternalAgent,
  splitSeats,
  type AdapterKind,
  type AgentConfig,
} from './agent';
import { createAgentState, reduceAgent } from './agentReducer';
import { planBroadcast } from './broadcast';
import { EXTERNAL_EVENTS, isExternalEvent } from './external';

const config = (id: string, adapter: AdapterKind): AgentConfig => ({
  id,
  name: id,
  role: 'r',
  color: '#fff',
  voice: null,
  voiceMuted: false,
  workspacePath: '/w',
  model: null,
  adapter,
  permissionProfile: 'ask',
});
const agent = (id: string, adapter: AdapterKind) => ({ config: config(id, adapter) });

describe('seats', () => {
  it("the owner's agents come first, terminal sessions fill the remaining desks", () => {
    const list = [
      agent('t1', 'external'),
      agent('a', 'mock'),
      agent('t2', 'external'),
      agent('b', 'claude-cli'),
    ];
    const { seated, overflow } = splitSeats(list);
    expect(seated.map((x) => x.config.id)).toEqual(['a', 'b', 't1', 't2']);
    expect(overflow).toEqual([]);
  });

  it('never seats more than MAX_AGENTS; the extra terminal sessions overflow in order', () => {
    const list = [
      ...Array.from({ length: 9 }, (_, i) => agent(`t${i}`, 'external')),
      ...Array.from({ length: 9 }, (_, i) => agent(`o${i}`, 'mock')),
    ];
    const { seated, overflow } = splitSeats(list);
    expect(seated).toHaveLength(MAX_AGENTS);
    expect(seated.slice(0, 9).every((x) => !isExternalAgent(x))).toBe(true);
    expect(overflow.map((x) => x.config.id)).toEqual(['t3', 't4', 't5', 't6', 't7', 't8']);
  });
});

describe('broadcast', () => {
  it('rejects a terminal session as a receiver', () => {
    const plan = planBroadcast(
      ['a', 't'],
      [
        { id: 'a', busy: false },
        { id: 't', busy: false, external: true },
      ],
    );
    expect(plan).toMatchObject({ ok: false });
    expect(planBroadcast(['a'], [{ id: 'a', busy: false }])).toMatchObject({ ok: true });
  });
});

describe('the contract', () => {
  it('knows the ten hook events', () => {
    expect(EXTERNAL_EVENTS).toHaveLength(10);
    expect(isExternalEvent('PermissionRequest')).toBe(true);
    expect(isExternalEvent('PreCompact')).toBe(false);
    expect(isExternalEvent(1)).toBe(false);
  });
});

describe('the note event', () => {
  const base = createAgentState(config('e', 'external'));
  const note = (state: typeof base, text: string, seq: number) =>
    reduceAgent(state, {
      type: 'note',
      agentId: 'e',
      turnId: 't',
      seq,
      ts: seq,
      payload: { text },
    });

  it('sets the label and adds a system line without changing the visual state', () => {
    const next = note(base, 'Claude is waiting for your input', 1);
    expect(next.label).toBe('Claude is waiting for your input');
    expect(next.visual).toBe('idle');
    expect(next.messages.at(-1)).toMatchObject({
      role: 'system',
      text: 'Claude is waiting for your input',
    });
  });

  it('cuts a long note to the label length', () => {
    expect(note(base, 'x'.repeat(200), 1).label.length).toBeLessThanOrEqual(40);
  });

  it('does not overwrite the label of a waiting approval', () => {
    const waiting = reduceAgent(base, {
      type: 'tool_request',
      agentId: 'e',
      turnId: 't',
      seq: 1,
      ts: 1,
      payload: {
        requestId: 'r',
        toolUseId: 'u',
        tool: 'Write',
        kind: 'edit',
        target: 'a.txt',
        workspace: '/w',
        alwaysAllowKey: null,
      },
    });
    expect(note(waiting, 'later', 2).label).toBe(waiting.label);
  });
});
