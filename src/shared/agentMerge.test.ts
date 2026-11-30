import { describe, expect, it } from 'vitest';
import type { AgentConfig, AgentState, ChatMessage } from './agent';
import { applyEventMessage, changedMessages, makeEventMessage, slimAgent } from './agentMerge';
import { createAgentState, reduceAgent } from './agentReducer';
import type { AgentEvent, AgentEventPayloads, AgentEventType } from './events';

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

const msg = (id: string, text: string, streaming = false): ChatMessage => ({
  id,
  role: 'assistant',
  text,
  ts: 1,
  streaming,
});

function replay(events: AgentEvent[], initial: AgentState = createAgentState(config)) {
  let main = initial;
  let window = initial;
  let allInSync = true;
  const sent: ReturnType<typeof makeEventMessage>[] = [];
  for (const event of events) {
    const next = reduceAgent(main, event);
    const message = makeEventMessage(event, main, next);
    sent.push(message);
    const merged = applyEventMessage(window, message);
    window = merged.agent;
    allInSync &&= merged.inSync;
    main = next;
  }
  return { main, window, allInSync, sent };
}

describe('slimAgent', () => {
  it('drops only the chat history', () => {
    const state = { ...createAgentState(config), messages: [msg('m1', 'hi')] };
    const slim = slimAgent(state);
    expect(slim).not.toHaveProperty('messages');
    expect(slim.config).toBe(state.config);
    expect(slim.visual).toBe('idle');
  });
});

describe('changedMessages', () => {
  it('returns new and modified messages, oldest first, and nothing when nothing changed', () => {
    const a = msg('a', 'one');
    const b = msg('b', 'two', true);
    expect(changedMessages([a, b], [a, b])).toEqual([]);
    expect(changedMessages([a, b], [a, { ...b, text: 'two more' }])).toEqual([
      { ...b, text: 'two more' },
    ]);
    const c = msg('c', 'three');
    expect(changedMessages([a], [a, b, c])).toEqual([b, c]);
  });
});

describe('applyEventMessage (the store merge)', () => {
  const turn = [
    ev('turn_start', { userMessage: 'Fix the bug' }),
    ev('thinking', {}),
    ev('message_delta', { text: 'Looking ' }),
    ev('message_delta', { text: 'at it.' }),
    ev('message_done', { text: 'Looking at it.' }),
    ev('turn_end', { reason: 'done' }),
  ];

  it('rebuilds exactly the state main has, event by event, from the slim broadcasts', () => {
    const { main, window, allInSync } = replay(turn);
    expect(allInSync).toBe(true);
    expect(window).toEqual(main);
    expect(window.messages.map((m) => m.text)).toEqual(['Fix the bug', 'Looking at it.']);
    expect(window.messages[1]?.streaming).toBe(false);
  });

  it('broadcasts carry no chat history, only what changed', () => {
    const { sent } = replay(turn);
    for (const message of sent) {
      expect(message.agent).not.toHaveProperty('messages');
      expect(message.changed.length).toBeLessThanOrEqual(1);
    }
    expect(sent[1]?.changed).toEqual([]);
    expect(sent[2]?.changed).toHaveLength(1); // the first delta creates the reply
    expect(sent[3]?.changed[0]?.text).toBe('Looking at it.'); // the next delta updates it
  });

  it('updates a streaming message in place instead of duplicating it', () => {
    const { window } = replay(turn.slice(0, 4));
    expect(window.messages).toHaveLength(2);
    expect(window.messages[1]).toMatchObject({ text: 'Looking at it.', streaming: true });
  });

  it('keeps the history the window already had (200 messages) and appends to it', () => {
    const history = Array.from({ length: 200 }, (_, i) => msg(`h${i}`, `old ${i}`));
    const { window, allInSync } = replay(turn, createAgentState(config, history));
    expect(allInSync).toBe(true);
    expect(window.messages).toHaveLength(202);
    expect(window.messages[0]?.id).toBe('h0');
    expect(window.messages.at(-1)?.text).toBe('Looking at it.');
  });

  it('never mutates the copy it merges into', () => {
    const frozen = Object.freeze([msg('a', 'x')]) as ChatMessage[];
    const before = { ...createAgentState(config), messages: frozen };
    const event = ev('turn_start', { userMessage: 'go' });
    const next = reduceAgent(before, event);
    const out = applyEventMessage(before, makeEventMessage(event, before, next));
    expect(before.messages).toHaveLength(1);
    expect(out.agent.messages).toHaveLength(2);
  });

  it('shares the messages array when an event changes no message', () => {
    const existing = { ...createAgentState(config), messages: [msg('a', 'x')] };
    const event = ev('thinking', {});
    const thinking = reduceAgent(existing, event);
    const out = applyEventMessage(existing, makeEventMessage(event, existing, thinking));
    expect(out.agent.messages).toBe(existing.messages);
    expect(out.inSync).toBe(true);
  });

  it('reports out-of-sync when the window missed earlier messages (it started late)', () => {
    // The window has never seen this agent: it only gets the one changed message
    const mainBefore = {
      ...createAgentState(config),
      messages: [msg('h1', 'old'), msg('h2', 'older')],
    };
    const event = ev('turn_start', { userMessage: 'go' });
    const message = makeEventMessage(event, mainBefore, reduceAgent(mainBefore, event));
    const out = applyEventMessage(undefined, message);
    expect(message.messageCount).toBe(3);
    expect(out.inSync).toBe(false);
    expect(out.agent.messages).toHaveLength(1);
  });

  it('is in sync for a brand-new agent whose whole history is in the first broadcast', () => {
    const fresh = createAgentState(config);
    const event = ev('turn_start', { userMessage: 'hi' });
    const out = applyEventMessage(
      undefined,
      makeEventMessage(event, fresh, reduceAgent(fresh, event)),
    );
    expect(out.inSync).toBe(true);
    expect(out.agent.messages).toHaveLength(1);
  });
});
