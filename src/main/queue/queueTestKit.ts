import type { AgentState } from '@shared/agent';
import type { AgentEvent, TurnEndReason } from '@shared/events';
import type { SendMessageResult } from '@shared/ipc';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import type { Db } from '../storage';
import { ManualScheduler } from '../agents/Scheduler';
import { mintTicket as mintForTest, spendTicket, type UserActionTicket } from '../agents/tickets';
import { QueueService, type QueueAgents, type QueueServiceOptions } from './QueueService';
import type { QueueSnapshot } from '@shared/queue/types';

export const T0 = new Date(2026, 10, 23, 12, 0, 0).getTime();

interface FakeAgent {
  id: string;
  name: string;
  roomId: string | null;
  adapter: 'mock' | 'external';
  busy: boolean;
  currentTurnId: string | null;
  limit: AgentState['limit'];
}

export class FakeAgents implements QueueAgents {
  readonly agents = new Map<string, FakeAgent>();
  readonly starts: { agentId: string; text: string; turnId: string }[] = [];
  calls = 0;
  readonly stops: string[] = [];
  refuse: string | null = null;
  /** The turn ends inside startTurn (a spawn error) */
  endInside: TurnEndReason | null = null;
  locked = false;
  service: QueueService | null = null;
  private seq = 0;

  add(id: string, name: string, roomId: string | null = 'room-1'): void {
    this.agents.set(id, {
      id,
      name,
      roomId,
      adapter: 'mock',
      busy: false,
      currentTurnId: null,
      limit: null,
    });
  }

  setLimit(id: string, limit: { status: 'warning' | 'rejected'; resetsAt?: number } | null): void {
    const a = this.agents.get(id)!;
    a.limit = limit === null ? null : { ...limit, turnId: 'turn-limit', ts: 0 };
  }

  remove(id: string): void {
    this.agents.delete(id);
    this.service?.agentsChanged([...this.agents.keys()]);
  }

  get(agentId: string): AgentState | undefined {
    const a = this.agents.get(agentId);
    if (!a) return undefined;
    return {
      config: { id: a.id, name: a.name, adapter: a.adapter, roomId: a.roomId ?? undefined },
      busy: a.busy,
      currentTurnId: a.currentTurnId,
      limit: a.limit,
    } as unknown as AgentState;
  }

  canStartNow(agentId: string): { ok: true } | { ok: false; error: string; transient: boolean } {
    const a = this.agents.get(agentId);
    if (!a) return { ok: false, error: 'Unknown agent.', transient: false };
    if (a.adapter === 'external') return { ok: false, error: 'Read only.', transient: false };
    if (a.busy) return { ok: false, error: `${a.name} is busy.`, transient: true };
    if (this.locked)
      return { ok: false, error: 'A rewind is running in this folder.', transient: true };
    return { ok: true };
  }

  startTurn(
    agentId: string,
    text: string,
    ticket: UserActionTicket | null | undefined,
  ): SendMessageResult {
    this.calls += 1;
    const a = this.agents.get(agentId);
    if (!a) return { ok: false, error: 'Unknown agent.' };
    if (!spendTicket(ticket))
      return { ok: false, error: 'Refused: a turn can only start from an owner action.' };
    if (a.busy) return { ok: false, error: `${a.name} is busy. Stop the current turn first.` };
    if (this.refuse !== null) return { ok: false, error: this.refuse };
    const turnId = `turn-${++this.seq}`;
    a.busy = true;
    a.currentTurnId = turnId;
    this.starts.push({ agentId, text, turnId });
    this.emit({ type: 'turn_start', agentId, turnId, payload: { userMessage: text } });
    if (this.endInside) this.endTurn(agentId, this.endInside);
    return { ok: true, turnId };
  }

  stopRefusal: string | null = null;

  stop(agentId: string): { ok: true } | { ok: false; error: string } {
    this.stops.push(agentId);
    return this.stopRefusal === null ? { ok: true } : { ok: false, error: this.stopRefusal };
  }

  // The agent started a turn on its own account (a manual send, a handoff): the same events, no
  // queue involved
  startManual(agentId: string, text = 'manual'): string {
    const result = this.startTurn(agentId, text, mintForTest('test'));
    if (!result.ok) throw new Error(result.error);
    return result.turnId;
  }

  endTurn(agentId: string, reason: TurnEndReason = 'done', tests?: { passed: boolean }): void {
    const a = this.agents.get(agentId)!;
    const turnId = a.currentTurnId!;
    if (tests) {
      this.emit({
        type: 'test_result',
        agentId,
        turnId,
        payload: { toolUseId: 'u1', command: 'npm test', passed: tests.passed },
      });
    }
    a.busy = false;
    a.currentTurnId = null;
    this.emit({ type: 'turn_end', agentId, turnId, payload: { reason } });
  }

  private emit(partial: {
    type: AgentEvent['type'];
    agentId: string;
    turnId: string;
    payload: unknown;
  }): void {
    this.service?.handleEvent({ ...partial, seq: 0, ts: 0 } as unknown as AgentEvent);
  }
}

export interface Harness {
  db: Db;
  agents: FakeAgents;
  clock: ManualScheduler;
  offset: { ms: number };
  service: QueueService;
  snapshots: QueueSnapshot[];
  present: { value: boolean };
  quiet: { enabled: boolean; start: number; end: number };
  now(): number;
  advance(ms: number): void;
  ticket(): UserActionTicket;
  // Build another service on the same database (a restart): the old one is disposed.
  restart(): QueueService;
  snap(): QueueSnapshot;
  item(id: string): QueueSnapshot['agents'][number]['items'][number] | undefined;
  items(agentId: string): QueueSnapshot['agents'][number]['items'];
}

export function makeHarness(
  opts: Partial<QueueServiceOptions> = {},
  agentNames: [string, string][] = [['a1', 'Scout']],
): Harness {
  const db = openBetterSqlite(':memory:');
  runMigrations(db);
  const agents = new FakeAgents();
  for (const [id, name] of agentNames) agents.add(id, name);
  const clock = new ManualScheduler();
  const offset = { ms: 0 };
  const present = { value: true };
  const quiet = { enabled: false, start: 22, end: 7 };
  const snapshots: QueueSnapshot[] = [];
  let ids = 0;
  const now = (): number => T0 + clock.now + offset.ms;
  const build = (): QueueService => {
    const service = new QueueService({
      db,
      agents,
      scheduler: clock,
      now,
      present: () => present.value,
      quiet: () => quiet,
      newId: () => `q${++ids}`,
      onChanged: (s) => snapshots.push(s),
      ...opts,
    });
    agents.service = service;
    return service;
  };
  const h: Harness = {
    db,
    agents,
    clock,
    offset,
    snapshots,
    present,
    quiet,
    service: build(),
    now,
    advance: (ms) => clock.advance(ms),
    ticket: () => mintForTest('test'),
    restart() {
      h.service.dispose();
      h.service = build();
      h.service.start();
      return h.service;
    },
    snap: () => h.service.snapshot(),
    item: (id) =>
      h
        .snap()
        .agents.flatMap((a) => a.items)
        .find((i) => i.id === id),
    items: (agentId) => h.snap().agents.find((a) => a.agentId === agentId)?.items ?? [],
  };
  h.service.start();
  return h;
}
