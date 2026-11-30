// The renderer store with a fake `window.crew`

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentConfig, AgentState, ChatMessage } from '@shared/agent';
import { makeEventMessage } from '@shared/agentMerge';
import { createAgentState, reduceAgent } from '@shared/agentReducer';
import type { AgentEvent, AgentEventPayloads, AgentEventType } from '@shared/events';
import type { AgentEventMessage } from '@shared/ipc';
import { AgentStore } from './agentStore';

const cfg = (id: string, name = id): AgentConfig => ({
  id,
  name,
  role: 'Tester',
  color: '#4f8cff',
  voice: null,
  workspacePath: `/ws/${id}`,
  model: null,
  adapter: 'mock',
  permissionProfile: 'ask',
});

let seq = 0;
function ev<K extends AgentEventType>(
  agentId: string,
  type: K,
  payload: AgentEventPayloads[K],
): AgentEvent {
  seq += 1;
  return { seq, agentId, turnId: 't1', ts: 1000 + seq, type, payload } as AgentEvent;
}

class FakeMain {
  states = new Map<string, AgentState>();
  add(id: string, history: ChatMessage[] = []): AgentState {
    const s = createAgentState(cfg(id), history);
    this.states.set(id, s);
    return s;
  }
  emit(event: AgentEvent): AgentEventMessage {
    const before = this.states.get(event.agentId)!;
    const after = reduceAgent(before, event);
    this.states.set(event.agentId, after);
    return makeEventMessage(event, before, after);
  }
}

let eventListener: (m: AgentEventMessage) => void;
let changedListener: (list: AgentState[]) => void;
let updatedListener: (agent: AgentState) => void;
let listAgents: ReturnType<typeof vi.fn>;
let getMessages: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => setTimeout(cb, 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  listAgents = vi.fn(() => Promise.resolve([]));
  getMessages = vi.fn(() => Promise.resolve([]));
  vi.stubGlobal('window', {
    setTimeout,
    crew: {
      onAgentEvent: (l: (m: AgentEventMessage) => void) => {
        eventListener = l;
        return () => undefined;
      },
      onAgentUpdated: (l: (agent: AgentState) => void) => {
        updatedListener = l;
        return () => undefined;
      },
      onAgentsChanged: (l: (list: AgentState[]) => void) => {
        changedListener = l;
        return () => undefined;
      },
      listAgents,
      getMessages,
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

const flush = () => new Promise((r) => setTimeout(r, 5));

describe('AgentStore', () => {
  it('applies the snapshot, then merges slim events into the chat', async () => {
    const main = new FakeMain();
    listAgents.mockResolvedValue([main.add('a')]);
    const store = new AgentStore();
    store.start();
    await flush();

    eventListener(main.emit(ev('a', 'turn_start', { userMessage: 'hi' })));
    eventListener(main.emit(ev('a', 'message_delta', { text: 'Hel' })));
    eventListener(main.emit(ev('a', 'message_delta', { text: 'lo' })));
    const a = store.getAgent('a')!;
    expect(a.messages.map((m) => [m.role, m.text])).toEqual([
      ['user', 'hi'],
      ['assistant', 'Hello'],
    ]);
    expect(a.visual).toBe('thinking');
    expect(getMessages).not.toHaveBeenCalled(); // in sync: no full fetch
    expect(a).toEqual(main.states.get('a'));
  });

  it('tells immediate listeners about every change, with the event', async () => {
    const main = new FakeMain();
    listAgents.mockResolvedValue([main.add('a')]);
    const store = new AgentStore();
    const seen: [string, string | null][] = [];
    store.subscribeEvents((agent, event) => seen.push([agent.config.id, event?.type ?? null]));
    store.start();
    await flush();
    eventListener(main.emit(ev('a', 'thinking', {})));
    expect(seen).toEqual([
      ['a', null],
      ['a', 'thinking'],
    ]);
  });

  it('fetches the full history when an event arrives for an agent whose chat it missed', async () => {
    const main = new FakeMain();
    const history: ChatMessage[] = [{ id: 'h1', role: 'user', text: 'earlier', ts: 1 }];
    main.add('a', history);
    getMessages.mockImplementation(() => Promise.resolve(main.states.get('a')!.messages));
    const store = new AgentStore();
    store.start();
    await flush(); // listAgents resolved to [] (this window has not seen agent a)

    eventListener(main.emit(ev('a', 'turn_start', { userMessage: 'go' })));
    expect(store.getAgent('a')!.messages).toHaveLength(1); // only the changed message so far
    await flush();
    expect(getMessages).toHaveBeenCalledWith('a');
    expect(store.getAgent('a')!.messages.map((m) => m.text)).toEqual(['earlier', 'go']);
  });

  it('asks for the history only once while a fetch is in flight', async () => {
    const main = new FakeMain();
    main.add('a', [{ id: 'h1', role: 'user', text: 'earlier', ts: 1 }]);
    getMessages.mockImplementation(() => Promise.resolve(main.states.get('a')!.messages));
    const store = new AgentStore();
    store.start();
    await flush();
    eventListener(main.emit(ev('a', 'turn_start', { userMessage: 'go' })));
    eventListener(main.emit(ev('a', 'message_delta', { text: 'x' })));
    eventListener(main.emit(ev('a', 'message_delta', { text: 'y' })));
    await flush();
    expect(getMessages).toHaveBeenCalledTimes(1);
  });

  it('ignores a snapshot older than what events already delivered', async () => {
    const main = new FakeMain();
    const first = main.add('a');
    let resolveList: (list: AgentState[]) => void = () => undefined;
    listAgents.mockReturnValue(new Promise<AgentState[]>((r) => (resolveList = r)));
    const store = new AgentStore();
    store.start();
    eventListener(main.emit(ev('a', 'turn_start', { userMessage: 'go' })));
    eventListener(main.emit(ev('a', 'thinking', {})));
    resolveList([first]);
    await flush();
    expect(store.getAgent('a')!.busy).toBe(true);
    expect(store.getAgent('a')!.lastEventSeq).toBeGreaterThan(first.lastEventSeq);
  });

  it('does not bring back an agent removed while the first snapshot was on its way', async () => {
    const main = new FakeMain();
    const a = main.add('a');
    const b = main.add('b');
    let resolveList: (list: AgentState[]) => void = () => undefined;
    listAgents.mockReturnValue(new Promise<AgentState[]>((r) => (resolveList = r)));
    const store = new AgentStore();
    store.start();
    changedListener([b]);
    resolveList([a, b]); // ...and then the snapshot, taken before that, arrives
    await flush();
    expect(store.getAll().map((x) => x.config.id)).toEqual(['b']);
    expect(store.getAgent('a')).toBeUndefined();
  });

  it('onLoaded: the first snapshot ids once they are applied; a late listener gets what is there now', async () => {
    const main = new FakeMain();
    const a = main.add('a');
    listAgents.mockResolvedValue([a]);
    const store = new AgentStore();
    const seen: string[][] = [];
    store.start();
    store.onLoaded((ids) => {
      seen.push([...ids]);
      expect(store.getAgent('a')).toBeDefined(); // applied before the callback
    });
    expect(seen).toEqual([]);
    await flush();
    expect(seen).toEqual([['a']]);
    changedListener([a, main.add('b')]); // a hire after launch: not part of the first snapshot
    expect(seen).toEqual([['a']]);
    const late: string[][] = [];
    store.onLoaded((ids) => late.push([...ids]));
    expect(late).toEqual([['a', 'b']]);
  });

  it('follows agents that are added and removed (agentsChanged), keeping desk order', async () => {
    const main = new FakeMain();
    const a = main.add('a');
    const b = main.add('b');
    listAgents.mockResolvedValue([a]);
    const store = new AgentStore();
    const removed: string[] = [];
    store.subscribeRemovals((id) => removed.push(id));
    store.start();
    await flush();

    changedListener([a, b]);
    expect(store.getAll().map((x) => x.config.id)).toEqual(['a', 'b']);
    expect(removed).toEqual([]);

    const c = main.add('c');
    changedListener([b, c]); // a was removed
    expect(store.getAll().map((x) => x.config.id)).toEqual(['b', 'c']);
    expect(removed).toEqual(['a']);
    expect(store.getAgent('a')).toBeUndefined();
  });

  it('keeps its own copy of an agent when the list is older than its events', async () => {
    const main = new FakeMain();
    const a = main.add('a');
    listAgents.mockResolvedValue([a]);
    const store = new AgentStore();
    store.start();
    await flush();
    eventListener(main.emit(ev('a', 'turn_start', { userMessage: 'go' })));
    changedListener([a]); // a stale list (taken before the turn started)
    expect(store.getAgent('a')!.busy).toBe(true);
  });

  it('notifies React listeners at most once per frame for a burst of events', async () => {
    const main = new FakeMain();
    listAgents.mockResolvedValue([main.add('a')]);
    const store = new AgentStore();
    store.start();
    await flush();
    let notified = 0;
    store.subscribe(() => notified++);
    eventListener(main.emit(ev('a', 'turn_start', { userMessage: 'go' })));
    for (let i = 0; i < 50; i++) eventListener(main.emit(ev('a', 'message_delta', { text: 'x' })));
    await flush();
    expect(notified).toBe(1);
    expect(store.getSnapshot()[0]?.messages[1]?.text).toBe('x'.repeat(50));
  });
});

describe('a rename arrives live (agentUpdated), also while the agent is busy', () => {
  it('shows the new name, role and colour at once and keeps the chat and the running turn', async () => {
    const main = new FakeMain();
    listAgents.mockResolvedValue([main.add('a')]);
    const store = new AgentStore();
    store.start();
    await flush();
    eventListener(main.emit(ev('a', 'turn_start', { userMessage: 'go' })));
    eventListener(main.emit(ev('a', 'message_delta', { text: 'working' })));
    const running = main.states.get('a')!;
    expect(store.getAgent('a')!.busy).toBe(true);

    const seen: string[] = [];
    store.subscribeEvents((agent) => seen.push(agent.config.name));
    // main renames it mid-turn and broadcasts the whole state (what AgentManager.updateAgent does)
    const renamed: AgentState = {
      ...running,
      config: { ...running.config, name: 'Pathfinder', role: 'Maps the repo', color: '#8e9bea' },
    };
    main.states.set('a', renamed);
    updatedListener(renamed);

    const now = store.getAgent('a')!;
    expect(now.config).toMatchObject({
      name: 'Pathfinder',
      role: 'Maps the repo',
      color: '#8e9bea',
    });
    expect(now.busy).toBe(true);
    expect(now.messages.map((m) => m.text)).toContain('working');
    expect(seen).toEqual(['Pathfinder']);
    // the next event keeps the new name
    eventListener(main.emit(ev('a', 'message_delta', { text: ' more' })));
    expect(store.getAgent('a')!.config.name).toBe('Pathfinder');
  });

  it('also follows a rename that comes with the full agent list', async () => {
    const main = new FakeMain();
    const a = main.add('a');
    listAgents.mockResolvedValue([a]);
    const store = new AgentStore();
    store.start();
    await flush();
    changedListener([{ ...a, config: { ...a.config, name: 'Renamed' } }]);
    expect(store.getAgent('a')!.config.name).toBe('Renamed');
  });
});
