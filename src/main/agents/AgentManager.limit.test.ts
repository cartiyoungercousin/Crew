// A plan usage limit the tool refused with stays on the agent only while it is true

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { RawAgentEvent } from '@shared/events';
import { QueueService } from '../queue/QueueService';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import type { Db } from '../storage';
import { AgentManager } from './AgentManager';
import { ManualScheduler } from './Scheduler';
import { mintTicket } from './tickets';
import { UsageMeter } from './UsageMeter';

const WEEK = 5 * 86_400_000;

let db: Db;
let clock: ManualScheduler;
let manager: AgentManager;
let queue: QueueService;
let sent: { turnId: string; adapter: string }[];
let emits: Record<string, (event: RawAgentEvent) => void>;
let id: string;

beforeEach(() => {
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  clock = new ManualScheduler();
  clock.advance(Date.now() - clock.now); // real time: the limit's reset is in the future
  sent = [];
  emits = {};
  manager = new AgentManager({
    db,
    meter: new UsageMeter(),
    workspaceRoot: '/ws',
    scheduler: clock,
    onEvent: (m) => queue?.handleEvent(m.event),
    adapterFactory: (config, emit) => {
      emits[config.id] = emit;
      return {
        send: (input: { turnId: string }) =>
          void sent.push({ turnId: input.turnId, adapter: config.adapter }),
        approve() {},
        stop() {},
        dispose() {},
      } as never;
    },
  });
  const made = manager.createAgent({
    name: 'Scout',
    role: 'x',
    color: '#ffffff',
    voice: null,
    model: null,
    adapter: 'claude-cli',
    permissionProfile: 'ask',
    workspacePath: 'C:\\Users\\me\\projects\\demo',
  });
  if (!made.ok) throw new Error(made.error);
  id = made.agent.config.id;
  queue = new QueueService({
    db,
    agents: manager as never,
    scheduler: clock,
    onChanged() {},
    now: () => clock.now,
  });
  queue.start();
});
afterEach(() => {
  queue.dispose?.();
  manager.dispose();
  db.close();
});

// Starts a turn and lets the tool end it as `reason`, after the events given.
function turn(
  text: string,
  events: RawAgentEvent['type'][] | RawAgentEvent[],
  reason: 'done' | 'error',
) {
  manager.startTurn(id, text, mintTicket('x' as never));
  const last = sent.at(-1)!;
  for (const e of events as RawAgentEvent[]) emits[id]!({ ...e, agentId: id, turnId: last.turnId });
  emits[id]!({ type: 'turn_end', agentId: id, turnId: last.turnId, payload: { reason } });
}
const rejected = (limitType = 'seven_day'): RawAgentEvent =>
  ({
    type: 'usage_limit',
    agentId: id,
    turnId: '',
    payload: { status: 'rejected', resetsAt: Date.now() + WEEK, limitType },
  }) as RawAgentEvent;
const limit = () => manager.get(id)!.limit;

describe('a usage limit does not outlive what it was about', () => {
  it('a turn that went through (the owner bought more or switched account) lifts it, and the queue goes on', () => {
    turn('a', [rejected()], 'error');
    expect(limit()?.status).toBe('rejected');
    // the next turn is started by hand and works
    turn('b', [], 'done');
    expect(limit()).toBeNull();
    expect(manager.get(id)!.visual).toBe('done');

    queue.enqueue({ agentId: id, text: 'c' }, mintTicket('x' as never));
    clock.advance(10 * 60_000);
    expect(sent.map((s) => s.turnId)).toHaveLength(3);
  });

  it('a turn that fails again keeps it', () => {
    turn('a', [rejected()], 'error');
    turn('b', [], 'error');
    expect(limit()?.status).toBe('rejected');
  });

  it('moving the agent to another engine drops it, and its look', () => {
    turn('a', [rejected()], 'error');
    expect(manager.get(id)!.visual).toBe('error');
    const r = manager.updateAgent(id, { adapter: 'codex-cli' });
    expect(r.ok).toBe(true);
    expect(manager.get(id)!.limit).toBeNull();
    expect(manager.get(id)!.visual).toBe('idle');
    queue.enqueue({ agentId: id, text: 'c' }, mintTicket('x' as never));
    clock.advance(10 * 60_000);
    expect(sent.at(-1)).toMatchObject({ adapter: 'codex-cli' });
  });

  it('another model drops a limit of one model family, and keeps a whole-plan one', () => {
    turn('a', [rejected('seven_day_opus')], 'error');
    expect(manager.updateAgent(id, { model: 'sonnet' }).ok).toBe(true);
    expect(manager.get(id)!.limit).toBeNull();

    turn('b', [rejected('five_hour')], 'error');
    expect(manager.updateAgent(id, { model: 'opus' }).ok).toBe(true);
    expect(manager.get(id)!.limit?.limitType).toBe('five_hour');
  });

  it('a change that is not about the account keeps it (a new name, a mode)', () => {
    turn('a', [rejected()], 'error');
    manager.updateAgent(id, { name: 'Scout 2' });
    expect(limit()?.status).toBe('rejected');
  });
});
