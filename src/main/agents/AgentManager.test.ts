import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentEventMessage } from '@shared/ipc';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import { loadRecentMessages, seedDefaultAgent } from '../storage/agents';
import type { Db } from '../storage';
import { slimAgent } from '@shared/agentMerge';
import { AgentManager } from './AgentManager';
import { ManualScheduler } from './Scheduler';
import { UsageMeter } from './UsageMeter';
import { mintTicket } from './tickets';

let db: Db;
let clock: ManualScheduler;
let meter: UsageMeter;
let messages: AgentEventMessage[];
let agentId: string;
let manager: AgentManager;

function makeManager(): AgentManager {
  return new AgentManager({
    db,
    meter,
    workspaceRoot: '/ws',
    scheduler: clock,
    onEvent: (m) => messages.push(m),
    newTurnId: (() => {
      let n = 0;
      return () => `turn-${++n}`;
    })(),
  });
}

beforeEach(() => {
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  agentId = seedDefaultAgent(db, '/ws')!.id;
  clock = new ManualScheduler();
  meter = new UsageMeter();
  messages = [];
  manager = makeManager();
});
afterEach(() => {
  manager.dispose();
  db.close();
});

const pending = () => manager.get(agentId)!.pendingApprovals;

describe('loading', () => {
  it('loads agents from the database as idle states', () => {
    const list = manager.list();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ visual: 'idle', busy: false, config: { name: 'Scout' } });
    expect(messages).toEqual([]); // loading emits no events
  });

  it('calls ensureWorkspace for each agent', () => {
    const ensure = vi.fn();
    new AgentManager({
      db,
      meter,
      workspaceRoot: '/ws',
      scheduler: clock,
      onEvent: () => {},
      ensureWorkspace: ensure,
    }).dispose();
    expect(ensure).toHaveBeenCalledTimes(1);
  });
});

describe('startTurn', () => {
  it('starts a turn with a ticket, broadcasts events and reduces state', () => {
    const result = manager.startTurn(agentId, '  hello there  ', mintTicket('test'));
    expect(result).toEqual({ ok: true, turnId: 'turn-1' });
    expect(manager.get(agentId)).toMatchObject({
      busy: true,
      currentTurnId: 'turn-1',
      turnCount: 1,
    });
    expect(messages[0]?.event.type).toBe('turn_start');
    expect(messages[0]?.changed[0]?.text).toBe('hello there');
    expect(messages[0]).not.toHaveProperty('agent.messages'); // slim broadcast: no chat history
    expect(meter.snapshot()).toEqual({ userTurns: 1, appInitiatedCalls: 0 });

    clock.runAll(); // generic script blocks on the edit approval
    expect(manager.get(agentId)?.visual).toBe('needs_approval');
    expect(messages.at(-1)?.agent).toEqual(slimAgent(manager.get(agentId)!));
    // seq is strictly increasing
    const seqs = messages.map((m) => m.event.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    expect(new Set(seqs).size).toBe(seqs.length);
  });

  it('rejects empty messages and unknown agents without spending a turn', () => {
    expect(manager.startTurn(agentId, '   ', mintTicket('t'))).toMatchObject({ ok: false });
    expect(manager.startTurn('nope', 'hi', mintTicket('t'))).toMatchObject({ ok: false });
    expect(meter.snapshot().userTurns).toBe(0);
    expect(manager.get(agentId)?.busy).toBe(false);
  });

  it('rejects while busy: no queueing, no retry, nothing extra emitted', () => {
    manager.startTurn(agentId, 'first', mintTicket('t'));
    const eventsBefore = messages.length;
    const second = manager.startTurn(agentId, 'second', mintTicket('t'));
    expect(second).toMatchObject({ ok: false });
    expect(messages.length).toBe(eventsBefore);
    clock.runAll();
    expect(manager.get(agentId)?.turnCount).toBe(1);
    expect(meter.snapshot().userTurns).toBe(1);
    expect(meter.snapshot().appInitiatedCalls).toBe(0); // busy is not an app-initiated call
  });

  it('can start another turn after the first finished', () => {
    manager.startTurn(agentId, 'first', mintTicket('t'));
    clock.runAll();
    manager.answerApproval(agentId, pending()[0]!.requestId, 'allow_once');
    clock.runAll();
    expect(manager.get(agentId)).toMatchObject({ busy: false, visual: 'done' });
    expect(manager.startTurn(agentId, 'second', mintTicket('t'))).toMatchObject({ ok: true });
    expect(manager.get(agentId)?.turnCount).toBe(2);
  });
});

describe('approvals and stop', () => {
  it('answerApproval only accepts pending request ids', () => {
    manager.startTurn(agentId, 'go', mintTicket('t'));
    clock.runAll();
    expect(manager.answerApproval(agentId, 'bogus', 'allow_once')).toMatchObject({ ok: false });
    expect(manager.answerApproval('nope', 'x', 'allow_once')).toMatchObject({ ok: false });
    expect(manager.get(agentId)?.visual).toBe('needs_approval');

    const id = pending()[0]!.requestId;
    expect(manager.answerApproval(agentId, id, 'allow_once')).toEqual({ ok: true });
    expect(pending()).toEqual([]);
    // answering the same request twice is rejected: it is no longer pending
    expect(manager.answerApproval(agentId, id, 'allow_once')).toMatchObject({ ok: false });
  });

  it('deny shows blocked, then the turn ends as denied', () => {
    manager.startTurn(agentId, 'go', mintTicket('t'));
    clock.runAll();
    manager.answerApproval(agentId, pending()[0]!.requestId, 'deny');
    expect(manager.get(agentId)?.visual).toBe('blocked');
    clock.runAll();
    expect(manager.get(agentId)).toMatchObject({
      busy: false,
      visual: 'blocked',
      label: 'Blocked',
    });
  });

  it('stop ends the turn as stopped and clears pending approvals', () => {
    manager.startTurn(agentId, 'go', mintTicket('t'));
    clock.runAll();
    expect(manager.stop(agentId)).toEqual({ ok: true });
    expect(manager.get(agentId)).toMatchObject({
      busy: false,
      visual: 'idle',
      label: 'Stopped',
      pendingApprovals: [],
    });
    expect(manager.stop(agentId)).toEqual({ ok: true }); // idle: no-op
    expect(manager.stop('nope')).toMatchObject({ ok: false });
  });
});

describe('persistence', () => {
  it('saves the user message and final assistant message, and reloads them (with turn count)', () => {
    manager.startTurn(agentId, 'refactor it', mintTicket('t'));
    clock.runAll();
    manager.answerApproval(agentId, pending()[0]!.requestId, 'allow_once');
    clock.runAll();

    const saved = loadRecentMessages(db, agentId, 50);
    expect(saved.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(saved[0]?.text).toBe('refactor it');
    expect(saved[1]?.text).toContain('Research notes: refactor it');
    manager.dispose();

    const reloaded = makeManager();
    const state = reloaded.get(agentId)!;
    expect(state.messages.map((m) => m.text)).toEqual(saved.map((m) => m.text));
    expect(state.turnCount).toBe(1);
    expect(state.visual).toBe('idle');
    reloaded.dispose();
  });

  it('loads at most ~200 recent messages into state', () => {
    for (let i = 0; i < 250; i++) {
      db.run('INSERT INTO messages VALUES (?, ?, ?, ?, ?)', [`m${i}`, agentId, 'user', `t${i}`, i]);
    }
    manager.dispose();
    const reloaded = makeManager();
    const state = reloaded.get(agentId)!;
    expect(state.messages).toHaveLength(200);
    expect(state.messages.at(-1)?.text).toBe('t249');
    expect(state.turnCount).toBe(250);
    reloaded.dispose();
  });
});

describe('usage', () => {
  it('records tokens from turn_end', () => {
    manager.startTurn(agentId, 'go', mintTicket('t'));
    clock.runAll();
    manager.answerApproval(agentId, pending()[0]!.requestId, 'allow_once');
    clock.runAll();
    expect(meter.forAgent(agentId).input).toBeGreaterThan(0);
    expect(manager.get(agentId)?.tokens).toMatchObject({
      input: meter.forAgent(agentId).input,
      cacheRead: meter.forAgent(agentId).cacheRead,
      cacheWrite: meter.forAgent(agentId).cacheWrite,
      output: meter.forAgent(agentId).output,
    });
  });

  it('notifies onChange so appState can follow', () => {
    const changes: unknown[] = [];
    const m2 = new UsageMeter((s) => changes.push(s));
    m2.recordUserTurn('a');
    m2.recordAppInitiatedCall('a', 'x');
    expect(changes).toEqual([
      { userTurns: 1, appInitiatedCalls: 0 },
      { userTurns: 1, appInitiatedCalls: 1 },
    ]);
  });
});
