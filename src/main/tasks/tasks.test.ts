import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentConfig } from '@shared/agent';
import type { RawAgentEvent } from '@shared/events';
import type { Task } from '@shared/tasks';
import type { AgentAdapter, EmitEvent } from '../agents/AgentAdapter';
import { AgentManager } from '../agents/AgentManager';
import { UsageMeter } from '../agents/UsageMeter';
import { mintTicket } from '../agents/tickets';
import { seedDefaultAgent } from '../storage/agents';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import type { Db } from '../storage';
import { TaskService } from './tasks';

let db: Db;
let agentId: string;
let meter: UsageMeter;
let manager: AgentManager;
let tasks: TaskService;
let changes: Task[][];
let emitFor: (event: Omit<RawAgentEvent, 'agentId'>) => void;
const spy = { send: vi.fn(), approve: vi.fn(), stop: vi.fn(), dispose: vi.fn() };

function build(): void {
  manager = new AgentManager({
    db,
    meter,
    workspaceRoot: '/ws',
    onEvent: (m) => tasks.handleEvent(m.event),
    cli: { getCliPath: () => null },
    adapterFactory: (_c: AgentConfig, emit: EmitEvent): AgentAdapter => {
      emitFor = (event) => emit({ ...event, agentId } as RawAgentEvent);
      return spy;
    },
  });
  tasks = new TaskService({
    db,
    getAgent: (id) => {
      const s = manager.get(id);
      return s ? { adapter: s.config.adapter, busy: s.busy } : undefined;
    },
    agents: manager,
    onChanged: (list) => changes.push(list),
  });
}

beforeEach(() => {
  Object.values(spy).forEach((fn) => fn.mockReset());
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  agentId = seedDefaultAgent(db, '/ws')!.id;
  db.run("UPDATE agents SET adapter = 'claude-cli', workspace_path = '/ws/a' WHERE id = ?", [
    agentId,
  ]);
  meter = new UsageMeter();
  changes = [];
  build();
});
afterEach(() => {
  manager.dispose();
  tasks.dispose();
  db.close();
});

const create = (title = 'Write the tests', body = ''): Task => {
  const r = tasks.create({ title, body });
  if (!r.ok) throw new Error(r.error);
  return r.task;
};
const endTurn = (reason: 'done' | 'error' | 'stopped' = 'done') =>
  emitFor({ turnId: manager.get(agentId)!.currentTurnId!, type: 'turn_end', payload: { reason } });

describe('cards', () => {
  it('are created in the inbox, trimmed, in order, and every change is broadcast', () => {
    const a = create('  First  ', '  details  ');
    const b = create('Second');
    expect(a).toMatchObject({
      title: 'First',
      body: 'details',
      status: 'inbox',
      agentId: null,
      turnId: null,
    });
    expect(tasks.list().map((t) => t.title)).toEqual(['First', 'Second']);
    expect(changes).toHaveLength(2);
    expect(b.id).not.toBe(a.id);
  });

  it('validate: a title is required and sizes are capped', () => {
    expect(tasks.create({ title: '   ' })).toMatchObject({ ok: false });
    expect(tasks.create({ title: 'x'.repeat(300) })).toMatchObject({ ok: false });
    expect(tasks.create({ title: 'ok', body: 'x'.repeat(30_000) })).toMatchObject({ ok: false });
    expect(tasks.list()).toEqual([]);
  });

  it('are edited, moved to done by hand and back, and deleted; none of that starts anything', () => {
    const t = create('Old');
    expect(tasks.update(t.id, { title: 'New', body: 'b' })).toMatchObject({
      ok: true,
      task: { title: 'New', body: 'b' },
    });
    expect(tasks.update(t.id, { status: 'done' })).toMatchObject({
      ok: true,
      task: { status: 'done' },
    });
    expect(tasks.update(t.id, { status: 'inbox' })).toMatchObject({
      ok: true,
      task: { status: 'inbox' },
    });
    expect(tasks.update(t.id, { title: ' ' })).toMatchObject({ ok: false });
    expect(tasks.update('nope', { title: 'x' })).toMatchObject({ ok: false });
    expect(tasks.delete(t.id)).toEqual({ ok: true });
    expect(tasks.delete(t.id)).toMatchObject({ ok: false });
    expect(tasks.list()).toEqual([]);
    expect(spy.send).not.toHaveBeenCalled();
    expect(meter.snapshot()).toEqual({ userTurns: 0, appInitiatedCalls: 0 });
  });

  it('survive a restart, and an assigned one goes back to the inbox (no turn survives)', () => {
    const t = create('Survives');
    tasks.assign(t.id, agentId, mintTicket('test'));
    expect(tasks.list()[0]).toMatchObject({ status: 'assigned', agentId });
    manager.dispose();
    const again = new TaskService({
      db,
      getAgent: () => undefined,
      agents: manager,
      onChanged: () => {},
    });
    expect(again.list()[0]).toMatchObject({
      title: 'Survives',
      status: 'inbox',
      agentId: null,
      turnId: null,
    });
  });
});

describe('assignTask = exactly one turn, started by the drop', () => {
  it('starts one turn with the card’s text and marks it assigned; the turn’s end marks it done', () => {
    const t = create('Add a login page', 'Use the existing form component.\nNo new dependencies.');
    const result = tasks.assign(t.id, agentId, mintTicket('test'));
    expect(result).toMatchObject({ ok: true, task: { status: 'assigned', agentId } });
    expect(spy.send).toHaveBeenCalledTimes(1);
    expect(spy.send.mock.calls[0]![0]).toMatchObject({
      text: 'Add a login page\n\nUse the existing form component.\nNo new dependencies.',
    });
    expect(meter.snapshot()).toEqual({ userTurns: 1, appInitiatedCalls: 0 });
    const turnId = result.ok ? result.turnId : '';
    expect(tasks.list()[0]).toMatchObject({ turnId });
    expect(manager.get(agentId)!.busy).toBe(true);

    endTurn('done');
    expect(tasks.list()[0]).toMatchObject({ status: 'done', agentId, turnId: null });
    expect(spy.send).toHaveBeenCalledTimes(1); // finishing a card starts nothing
    expect(meter.snapshot()).toEqual({ userTurns: 1, appInitiatedCalls: 0 });
  });

  it('a title-only card sends just the title', () => {
    const t = create('Just do it');
    tasks.assign(t.id, agentId, mintTicket('test'));
    expect(spy.send.mock.calls[0]![0]).toMatchObject({ text: 'Just do it' });
  });

  it('a turn that fails or is stopped puts the card back in the inbox, and nothing retries', () => {
    for (const reason of ['error', 'stopped'] as const) {
      const t = create(`card ${reason}`);
      tasks.assign(t.id, agentId, mintTicket('test'));
      endTurn(reason);
      expect(tasks.list().find((x) => x.id === t.id)).toMatchObject({
        status: 'inbox',
        agentId: null,
        turnId: null,
      });
    }
    expect(spy.send).toHaveBeenCalledTimes(2); // one per user drop, none by itself
    expect(meter.snapshot().appInitiatedCalls).toBe(0);
  });

  it('is refused for a busy agent, an unknown agent, a missing card, a card already assigned or done: no turn, card unchanged', () => {
    const t = create('x');
    const other = create('y');
    expect(tasks.assign('nope', agentId, mintTicket('test'))).toMatchObject({ ok: false });
    expect(tasks.assign(t.id, 'nobody', mintTicket('test'))).toMatchObject({ ok: false });
    tasks.assign(t.id, agentId, mintTicket('test')); // now busy
    expect(spy.send).toHaveBeenCalledTimes(1);
    expect(tasks.assign(other.id, agentId, mintTicket('test'))).toMatchObject({
      ok: false,
      error: expect.stringMatching(/busy/),
    });
    expect(tasks.assign(t.id, agentId, mintTicket('test'))).toMatchObject({
      ok: false,
      error: expect.stringMatching(/already with an agent/),
    });
    endTurn('done');
    expect(tasks.assign(t.id, agentId, mintTicket('test'))).toMatchObject({
      ok: false,
      error: expect.stringMatching(/already done/),
    });
    expect(spy.send).toHaveBeenCalledTimes(1);
    expect(tasks.list().find((x) => x.id === other.id)!.status).toBe('inbox');
    // a busy assigned card cannot be edited into something else or deleted underneath the agent
    const live = create('live');
    tasks.assign(live.id, agentId, mintTicket('test'));
    expect(tasks.update(live.id, { status: 'inbox' })).toMatchObject({ ok: false });
    expect(tasks.delete(live.id)).toMatchObject({ ok: false });
  });

  it('a forged ticket starts nothing and leaves the card in the inbox', () => {
    const t = create('x');
    expect(tasks.assign(t.id, agentId, {} as never)).toMatchObject({ ok: false });
    expect(spy.send).not.toHaveBeenCalled();
    expect(tasks.list()[0]!.status).toBe('inbox');
    expect(meter.snapshot().appInitiatedCalls).toBe(1); // the forged attempt is counted, as always
  });

  it('a card dropped on a terminal session is refused (nothing can be sent to one)', () => {
    const t = create('x');
    const external = new TaskService({
      db,
      getAgent: () => ({ adapter: 'external', busy: false }),
      agents: manager,
      onChanged: () => {},
    });
    expect(external.assign(t.id, agentId, mintTicket('test'))).toMatchObject({
      ok: false,
      error: expect.stringMatching(/terminal session/),
    });
    expect(spy.send).not.toHaveBeenCalled();
  });

  it('a turn that ends before assign() returns still finishes its card', () => {
    const t = create('fast');
    spy.send.mockImplementationOnce(() => {
      endTurn('done'); // the adapter finishes inside send()
    });
    const result = tasks.assign(t.id, agentId, mintTicket('test'));
    expect(result).toMatchObject({ ok: true, task: { status: 'done' } });
    expect(spy.send).toHaveBeenCalledTimes(1);
  });

  it('removing the agent returns its card to the inbox', () => {
    const t = create('x');
    tasks.assign(t.id, agentId, mintTicket('test'));
    tasks.agentRemoved(agentId);
    expect(tasks.list()[0]).toMatchObject({ status: 'inbox', agentId: null });
  });

  it('there is no auto-assign: a finished card never pulls the next one', () => {
    const a = create('a');
    const b = create('b');
    tasks.assign(a.id, agentId, mintTicket('test'));
    endTurn('done');
    expect(spy.send).toHaveBeenCalledTimes(1);
    expect(tasks.list().find((x) => x.id === b.id)!.status).toBe('inbox');
  });
});
