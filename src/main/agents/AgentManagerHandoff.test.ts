import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentConfig, AgentState } from '@shared/agent';
import type { RawAgentEvent } from '@shared/events';
import {
  SESSION_AWAY,
  SESSION_OPEN_IN_CLAUDE,
  SESSION_OPEN_UNKNOWN,
  SESSION_PAUSED_NOTE,
  type SessionHolder,
} from '@shared/sessionHandoff';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import { getSetting, loadRecentMessages, setSessionId } from '../storage/agents';
import type { Db } from '../storage';
import { YIELD_POLL_MS } from '../handoff/SessionGuard';
import type { AgentAdapter, EmitEvent } from './AgentAdapter';
import { AgentManager } from './AgentManager';
import { ManualScheduler } from './Scheduler';
import { UsageMeter } from './UsageMeter';
import { mintTicket } from './tickets';

let db: Db;
let clock: ManualScheduler;
let root: string;
let holder: SessionHolder;
let asked: { id: string; ignore: readonly string[] }[];
let manager: AgentManager;
let agentId: string;
let adapter: AgentAdapter & { send: ReturnType<typeof vi.fn> };
let emit: EmitEvent;
let updates: AgentState[];

const registry = {
  holderOf: (id: string, options?: { ignoreEntrypoints?: readonly string[] }): SessionHolder => {
    asked.push({ id, ignore: options?.ignoreEntrypoints ?? [] });
    return holder;
  },
};

function build(): AgentManager {
  return new AgentManager({
    db,
    meter: new UsageMeter(),
    workspaceRoot: root,
    scheduler: clock,
    onEvent: () => {},
    onAgentUpdated: (a) => updates.push(a),
    liveRegistry: registry,
    adapterFactory: (_config: AgentConfig, emitEvent: EmitEvent): AgentAdapter => {
      emit = emitEvent;
      adapter = {
        send: vi.fn(),
        approve: vi.fn(),
        stop: vi.fn(() => {
          // the real adapter ends the turn it was running
          const turnId = manager.get(agentId)?.currentTurnId;
          if (turnId) emit({ type: 'turn_end', agentId, turnId, payload: { reason: 'stopped' } });
        }),
        dispose: vi.fn(),
      } as AgentAdapter & { send: ReturnType<typeof vi.fn> };
      return adapter;
    },
  });
}

const send = (text = 'hello') => manager.startTurn(agentId, text, mintTicket('send-message'));

beforeEach(() => {
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  root = mkdtempSync(join(tmpdir(), 'crew-handoff-'));
  clock = new ManualScheduler();
  holder = { state: 'free' };
  asked = [];
  updates = [];
  manager = build();
  const made = manager.createAgent({
    name: 'Scout',
    role: 'Helper',
    color: '#2fbf71',
    voice: null,
    adapter: 'claude-cli',
    model: null,
    permissionProfile: 'read_only',
    workspacePath: root,
  });
  if (!made.ok) throw new Error(made.error);
  agentId = made.agent.config.id;
  setSessionId(db, agentId, 'sess-1');
});

afterEach(() => {
  manager.dispose();
  db.close();
  rmSync(root, { recursive: true, force: true });
});

describe('the lock before a turn', () => {
  it('starts a turn when nobody else holds the session', () => {
    expect(send().ok).toBe(true);
    expect(adapter.send).toHaveBeenCalledTimes(1);
    expect(asked[0]).toEqual({ id: 'sess-1', ignore: [] });
  });

  it('refuses while Claude holds the session, and starts nothing', () => {
    holder = { state: 'live', status: 'idle', pid: 7 };
    expect(send()).toEqual({ ok: false, error: SESSION_OPEN_IN_CLAUDE });
    expect(adapter.send).not.toHaveBeenCalled();
    expect(manager.get(agentId)?.busy).toBe(false);
  });

  it('refuses when the registry cannot be read: unknown counts as held', () => {
    holder = { state: 'unknown' };
    expect(send()).toEqual({ ok: false, error: SESSION_OPEN_UNKNOWN });
    expect(adapter.send).not.toHaveBeenCalled();
  });

  it('a session that does not exist yet cannot be held by anyone', () => {
    setSessionId(db, agentId, null);
    holder = { state: 'live', status: 'idle', pid: 7 };
    expect(send().ok).toBe(true);
    expect(asked).toEqual([]);
  });

  it('tells a waiting caller (the queue) that a held session may free up', () => {
    holder = { state: 'live', status: 'busy', pid: 7 };
    expect(manager.canStartNow(agentId)).toMatchObject({ ok: false, transient: true });
    holder = { state: 'free' };
    expect(manager.canStartNow(agentId)).toEqual({ ok: true });
  });

  it('does not apply to practice agents or other engines', () => {
    const made = manager.createAgent({
      name: 'Practice',
      role: 'x',
      color: '#2fbf71',
      voice: null,
      adapter: 'mock',
      model: null,
      permissionProfile: 'ask',
    });
    if (!made.ok) throw new Error(made.error);
    holder = { state: 'live', status: 'idle', pid: 7 };
    expect(manager.startTurn(made.agent.config.id, 'hi', mintTicket('send-message')).ok).toBe(true);
  });
});

describe('yielding while a Crew turn runs', () => {
  it('polls on the clock and keeps going while nobody else holds the session', () => {
    expect(send().ok).toBe(true);
    clock.advance(YIELD_POLL_MS * 3);
    expect(asked.length).toBe(1 + 3); // one at the start, one per poll
    expect(manager.get(agentId)?.busy).toBe(true);
    expect(adapter.stop).not.toHaveBeenCalled();
  });

  it("ignores Crew's own claude -p runs when it looks", () => {
    send();
    clock.advance(YIELD_POLL_MS);
    expect(asked.at(-1)?.ignore).toEqual(['sdk-cli']);
  });

  it('stops the turn at once when Claude opens the session, with one calm note', () => {
    expect(send().ok).toBe(true);
    clock.advance(YIELD_POLL_MS);
    expect(adapter.stop).not.toHaveBeenCalled();
    holder = { state: 'live', status: 'idle', pid: 7 };
    clock.advance(YIELD_POLL_MS);
    expect(adapter.stop).toHaveBeenCalledTimes(1);
    const state = manager.get(agentId)!;
    expect(state.busy).toBe(false);
    expect(state.messages.filter((m) => m.text === SESSION_PAUSED_NOTE)).toHaveLength(1);
    // and it does not keep polling or stop twice
    clock.advance(YIELD_POLL_MS * 5);
    expect(adapter.stop).toHaveBeenCalledTimes(1);
  });

  it('stops looking when the turn ends by itself', () => {
    send();
    const turnId = manager.get(agentId)!.currentTurnId!;
    emit({ type: 'turn_end', agentId, turnId, payload: { reason: 'done' } });
    const before = asked.length;
    clock.advance(YIELD_POLL_MS * 4);
    expect(asked.length).toBe(before);
    expect(clock.pending).toBe(0);
  });

  it('an unreadable registry mid-turn does not kill the turn (it is refused at the start instead)', () => {
    send();
    holder = { state: 'unknown' };
    clock.advance(YIELD_POLL_MS * 3);
    expect(adapter.stop).not.toHaveBeenCalled();
  });

  it('a copy does not yield to the original it was copied from', () => {
    holder = { state: 'live', status: 'idle', pid: 7 };
    expect(manager.makeCopy(agentId)).toEqual({ ok: true });
    expect(send().ok).toBe(true); // refusal is skipped: it writes a NEW session
    clock.advance(YIELD_POLL_MS * 3);
    expect(adapter.stop).not.toHaveBeenCalled();
  });
});

describe('a conversation that is left behind', () => {
  it('New session tells the windows at once, and the gauge and the plan of the old conversation go', () => {
    send();
    const turnId = manager.get(agentId)!.currentTurnId!;
    const at = { agentId, turnId };
    emit({ ...at, type: 'context_usage', payload: { used: 180_000, window: 200_000 } });
    emit({
      ...at,
      type: 'todos_update',
      payload: { todos: [{ content: 'x', status: 'pending' }] },
    });
    emit({ ...at, type: 'turn_end', payload: { reason: 'done' } });
    expect(manager.get(agentId)?.context?.used).toBe(180_000);
    updates = [];
    expect(manager.newSession(agentId)).toEqual({ ok: true });
    expect(updates.at(-1)).toMatchObject({ context: null, todos: [] });
    expect(updates.at(-1)?.chatSession?.name).toBeUndefined();
  });

  it('an away agent that moves to another folder is not away any more: its new session is nobody else’s', () => {
    manager.markAway(agentId);
    const moved = manager.updateAgent(agentId, { workspacePath: join(root, 'other') });
    expect(moved.ok && moved.agent.away).toBeFalsy();
    expect(updates.at(-1)?.away).toBeUndefined();
    expect(send().ok).toBe(true);
  });

  it('a reply cut off by the yield is saved too (the calm note comes after it in the chat)', () => {
    send();
    const turnId = manager.get(agentId)!.currentTurnId!;
    const at = { agentId, turnId };
    emit({ ...at, type: 'message_delta', payload: { text: 'half a rep' } });
    emit({ ...at, type: 'note', payload: { text: SESSION_PAUSED_NOTE } });
    emit({ ...at, type: 'message_done', payload: { text: 'half a rep' } });
    const saved = loadRecentMessages(db, agentId, 10).map((m) => m.text);
    expect(saved).toEqual(['hello', 'half a rep']);
  });
});

describe('away and "Take back"', () => {
  it('an away agent shows state but starts nothing', () => {
    expect(manager.markAway(agentId)).toEqual({ ok: true });
    expect(manager.get(agentId)?.away).toBe(true);
    expect(updates.at(-1)?.away).toBe(true);
    expect(send()).toEqual({ ok: false, error: SESSION_AWAY });
    expect(manager.canStartNow(agentId)).toMatchObject({ ok: false, transient: false });
    expect(adapter.send).not.toHaveBeenCalled();
  });

  it('is saved: a new run of Crew still has the agent away', () => {
    manager.markAway(agentId);
    expect(getSetting(db, `away:${agentId}`)).not.toBeNull();
    manager.dispose();
    manager = build();
    expect(manager.get(agentId)?.away).toBe(true);
    expect(send().ok).toBe(false);
  });

  it('take back works when Claude does not hold the session', () => {
    manager.markAway(agentId);
    expect(manager.takeBack(agentId)).toEqual({ ok: true });
    expect(manager.get(agentId)?.away).toBeUndefined();
    expect(getSetting(db, `away:${agentId}`)).toBeNull();
    expect(send().ok).toBe(true);
  });

  it('take back is refused while Claude holds the session, and offers a copy', () => {
    manager.markAway(agentId);
    holder = { state: 'live', status: 'busy', pid: 7 };
    expect(manager.takeBack(agentId)).toMatchObject({ ok: false, canCopy: true });
    expect(manager.get(agentId)?.away).toBe(true);
  });

  it('take back is refused when the registry cannot be read', () => {
    manager.markAway(agentId);
    holder = { state: 'unknown' };
    expect(manager.takeBack(agentId)).toMatchObject({ ok: false, canCopy: true });
    expect(manager.isAway(agentId)).toBe(true);
  });

  it('"Make a copy" ends the away state and the next turn is a copy of the session', () => {
    manager.markAway(agentId);
    holder = { state: 'live', status: 'idle', pid: 7 };
    expect(manager.makeCopy(agentId)).toEqual({ ok: true });
    expect(manager.isAway(agentId)).toBe(false);
    expect(getSetting(db, `fork:${agentId}`)).toBe('sess-1');
  });

  it('a copy needs a session to copy, and not a running turn', () => {
    setSessionId(db, agentId, null);
    expect(manager.makeCopy(agentId)).toMatchObject({ ok: false });
    setSessionId(db, agentId, 'sess-1');
    send();
    expect(manager.makeCopy(agentId)).toMatchObject({ ok: false });
  });

  it("a new session in Crew is nobody else's: the away state ends", () => {
    manager.markAway(agentId);
    expect(manager.newSession(agentId)).toEqual({ ok: true });
    expect(manager.isAway(agentId)).toBe(false);
  });
});

describe("a session open in Claude that belongs to one of Crew's own agents", () => {
  const handle = () => ({ approve: vi.fn(() => true) });
  const raw = (event: Omit<RawAgentEvent, 'agentId'>): RawAgentEvent =>
    ({ ...event, agentId }) as RawAgentEvent;

  it("shows its status and routes the owner's clicks, but never its replies", () => {
    const h = handle();
    expect(manager.attachRouted(agentId, h)).toBe(true);
    manager.publishExternal(
      raw({ type: 'turn_start', turnId: 'x:t1', payload: { userMessage: 'from Claude' } }),
    );
    expect(manager.get(agentId)?.busy).toBe(true);
    manager.publishExternal(
      raw({ type: 'message_done', turnId: 'x:t1', payload: { text: 'reply' } }),
    );
    manager.publishExternal(raw({ type: 'file_write', turnId: 'x:t1', payload: { path: '/a' } }));
    expect(manager.get(agentId)?.messages.some((m) => m.text === 'reply')).toBe(false);
    manager.publishExternal(
      raw({
        type: 'tool_request',
        turnId: 'x:t1',
        payload: {
          requestId: 'r1',
          toolUseId: 't1',
          tool: 'Bash',
          kind: 'command',
          target: 'ls',
          workspace: root,
          alwaysAllowKey: null,
        },
      }),
    );
    expect(manager.get(agentId)?.pendingApprovals).toHaveLength(1);
    expect(manager.answerApproval(agentId, 'r1', 'allow_once')).toEqual({ ok: true });
    expect(h.approve).toHaveBeenCalledWith('r1', 'allow_once');
  });

  it('cannot be stopped from Crew (it runs in Claude) and starts no Crew turn meanwhile', () => {
    manager.attachRouted(agentId, handle());
    manager.publishExternal(
      raw({ type: 'turn_start', turnId: 'x:t1', payload: { userMessage: 'hi' } }),
    );
    expect(manager.stop(agentId)).toMatchObject({ ok: false });
    expect(send().ok).toBe(false);
    expect(adapter.send).not.toHaveBeenCalled();
  });

  it('ignores events while it is not attached, and over a turn Crew itself runs', () => {
    manager.publishExternal(
      raw({ type: 'turn_start', turnId: 'x:t1', payload: { userMessage: 'hi' } }),
    );
    expect(manager.get(agentId)?.busy).toBe(false);
    expect(send().ok).toBe(true);
    manager.attachRouted(agentId, handle());
    manager.publishExternal(raw({ type: 'note', turnId: 'x:t9', payload: { text: 'intruder' } }));
    expect(manager.get(agentId)?.messages.some((m) => m.text === 'intruder')).toBe(false);
  });

  it("a turn of Crew's own is still the owner's to stop and to approve while the original is open in Claude (a copy)", () => {
    const h = handle();
    manager.attachRouted(agentId, h);
    holder = { state: 'live', status: 'idle', pid: 7 };
    expect(manager.makeCopy(agentId)).toEqual({ ok: true });
    expect(send().ok).toBe(true);
    const turnId = manager.get(agentId)!.currentTurnId!;
    emit(
      raw({
        type: 'tool_request',
        turnId,
        payload: {
          requestId: 'own-1',
          toolUseId: 't1',
          tool: 'Bash',
          kind: 'command',
          target: 'ls',
          workspace: root,
          alwaysAllowKey: null,
        },
      }),
    );
    expect(manager.answerApproval(agentId, 'own-1', 'allow_once')).toEqual({ ok: true });
    expect(adapter.approve).toHaveBeenCalledWith('own-1', 'allow_once');
    expect(h.approve).not.toHaveBeenCalled();
    expect(manager.stop(agentId)).toEqual({ ok: true });
    expect(adapter.stop).toHaveBeenCalledTimes(1);
    expect(manager.get(agentId)?.busy).toBe(false);
  });

  it('yields when Claude takes the session, also when its hooks reached Crew first', () => {
    expect(send().ok).toBe(true);
    manager.attachRouted(agentId, handle()); // SessionStart of the Claude that opened it
    holder = { state: 'live', status: 'idle', pid: 7 };
    clock.advance(YIELD_POLL_MS);
    expect(adapter.stop).toHaveBeenCalledTimes(1);
    expect(manager.get(agentId)?.busy).toBe(false);
  });

  it('refuses an unknown or terminal agent', () => {
    expect(manager.attachRouted('nobody', handle())).toBe(false);
    manager.detachRouted(agentId);
  });
});
