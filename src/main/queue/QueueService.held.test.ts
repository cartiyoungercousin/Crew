// "Send when it's free"

import { afterEach, describe, expect, it } from 'vitest';
import type { SendMessageResult } from '@shared/ipc';
import {
  HELD_WAIT_POLL_MS,
  SESSION_WAITING_FOR_CLAUDE,
  type SessionHolder,
} from '@shared/sessionHandoff';
import { SessionGuard } from '../handoff/SessionGuard';
import type { UserActionTicket } from '../agents/tickets';
import { QueueService } from './QueueService';
import { FakeAgents, makeHarness, type Harness } from './queueTestKit';

const LIVE = (pid = 100): SessionHolder => ({ state: 'live', status: 'idle', pid });
const FREE: SessionHolder = { state: 'free' };

// The queue's fake agents with the real single-writer guard in front of every start, like
// AgentManager
class GuardedAgents extends FakeAgents {
  holder: SessionHolder = FREE;
  forkPending = false;
  readonly writes: { text: string; fork: boolean; holder: SessionHolder['state'] }[] = [];
  readonly guard: SessionGuard;

  constructor(scheduler: ConstructorParameters<typeof SessionGuard>[0]['scheduler']) {
    super();
    this.guard = new SessionGuard({
      registry: { holderOf: () => this.holder },
      scheduler,
      sessionIdOf: () => 'session-1',
      isForkPending: () => this.forkPending,
      isBusy: (id) => this.agents.get(id)?.busy === true,
      onYield: () => undefined,
      loadAway: () => false,
      saveAway: () => undefined,
      onAwayChanged: () => undefined,
    });
  }

  override canStartNow(agentId: string) {
    const base = super.canStartNow(agentId);
    if (!base.ok) return base;
    return this.guard.check(agentId);
  }

  override startTurn(
    agentId: string,
    text: string,
    ticket: UserActionTicket | null | undefined,
  ): SendMessageResult {
    const writer = this.guard.check(agentId);
    if (!writer.ok) {
      this.calls += 1;
      return { ok: false, error: writer.error };
    }
    this.writes.push({ text, fork: this.forkPending, holder: this.holder.state });
    return super.startTurn(agentId, text, ticket);
  }

  takeBackIfFree(agentId: string): boolean {
    return this.guard.takeBackIfFree(agentId);
  }
}

let h: Harness;
let agents: GuardedAgents;

function setup(): void {
  // the harness builds its own scheduler; ours must be the same one, so build the harness first
  h = makeHarness();
  agents = new GuardedAgents(h.clock);
  agents.add('a1', 'Scout');
  h.service.dispose();
  rebuild();
}

/** Point the harness's service at the guarded agents (a restart builds on the same database) */
function rebuild(): void {
  h.restart = () => {
    h.service.dispose();
    h.service = build();
    h.service.start();
    return h.service;
  };
  h.service = build();
  h.service.start();
}

function build(): QueueService {
  const service = new QueueService({
    db: h.db,
    agents,
    scheduler: h.clock,
    now: h.now,
    newId: (() => {
      let n = 0;
      return () => `held-${++n}`;
    })(),
    onChanged: () => undefined,
  });
  agents.service = service;
  return service;
}

afterEach(() => {
  h?.service.dispose();
  h?.db.close();
});

const send = (text: string): string => {
  const result = h.service.enqueue({ agentId: 'a1', text }, h.ticket());
  if (!result.ok) throw new Error(result.error);
  return result.itemId!;
};
const view = () => h.service.snapshot().agents.find((a) => a.agentId === 'a1');
const statusOf = (id: string) => view()?.items.find((i) => i.id === id)?.status;

describe('send when it is free', () => {
  it('queues while the session is held: calm reason, held flag, nothing written', () => {
    setup();
    agents.holder = LIVE();
    const id = send('hello');
    expect(statusOf(id)).toBe('waiting');
    expect(view()?.items[0]?.reason).toBe(SESSION_WAITING_FOR_CLAUDE);
    expect(view()?.heldByClaude).toBe(true);
    h.advance(60_000);
    expect(agents.writes).toHaveLength(0);
    expect(agents.starts).toHaveLength(0);
  });

  it('sends on the same session (no copy) as soon as the registry shows it free', () => {
    setup();
    agents.holder = LIVE();
    const id = send('hello');
    h.advance(HELD_WAIT_POLL_MS * 3);
    expect(agents.starts).toHaveLength(0);
    agents.holder = FREE;
    h.advance(HELD_WAIT_POLL_MS);
    expect(agents.writes).toEqual([{ text: 'hello', fork: false, holder: 'free' }]);
    expect(statusOf(id)).toBe('running');
    expect(view()?.heldByClaude).toBe(false);
  });

  it('unknown registry state counts as held', () => {
    setup();
    agents.holder = { state: 'unknown' };
    const id = send('hello');
    h.advance(60_000);
    expect(agents.starts).toHaveLength(0);
    expect(statusOf(id)).toBe('waiting');
    expect(view()?.heldByClaude).toBe(true);
    agents.holder = FREE;
    h.advance(HELD_WAIT_POLL_MS);
    expect(agents.starts).toHaveLength(1);
  });

  it('a holder that changes pid is still a holder', () => {
    setup();
    agents.holder = LIVE(100);
    send('hello');
    h.advance(5_000);
    agents.holder = LIVE(200);
    h.advance(5_000);
    expect(agents.starts).toHaveLength(0);
    agents.holder = FREE;
    h.advance(HELD_WAIT_POLL_MS);
    expect(agents.starts).toHaveLength(1);
  });

  it('keeps the order of several queued messages', () => {
    setup();
    agents.holder = LIVE();
    send('one');
    send('two');
    send('three');
    agents.holder = FREE;
    h.advance(HELD_WAIT_POLL_MS);
    expect(agents.writes.map((w) => w.text)).toEqual(['one']);
    agents.endTurn('a1');
    h.advance(1_000);
    agents.endTurn('a1');
    h.advance(1_000);
    agents.endTurn('a1');
    h.advance(1_000);
    expect(agents.writes.map((w) => w.text)).toEqual(['one', 'two', 'three']);
  });

  it('Cancel (remove) drops the message: nothing is sent later and polling stops', () => {
    setup();
    agents.holder = LIVE();
    const id = send('hello');
    expect(h.clock.pending).toBeGreaterThan(0);
    expect(h.service.remove(id)).toEqual({ ok: true });
    expect(view()?.heldByClaude ?? false).toBe(false);
    agents.holder = FREE;
    h.advance(60_000);
    expect(agents.starts).toHaveLength(0);
    expect(h.clock.pending).toBe(0);
  });

  it('Make a copy: the waiting message goes to the new session at once, the original is not written', () => {
    setup();
    agents.holder = LIVE();
    send('hello');
    agents.forkPending = true; // what makeCopy sets
    h.service.wake();
    expect(agents.writes).toEqual([{ text: 'hello', fork: true, holder: 'live' }]);
  });

  it('polls the registry only while something waits for a held session', () => {
    setup();
    expect(h.clock.pending).toBe(0);
    agents.holder = LIVE();
    send('hello');
    expect(h.clock.pending).toBe(1);
    agents.holder = FREE;
    h.advance(HELD_WAIT_POLL_MS);
    agents.endTurn('a1');
    h.advance(1_000);
    expect(h.clock.pending).toBe(0);
  });

  it('polls every couple of seconds, not every 15 s', () => {
    setup();
    agents.holder = LIVE();
    send('hello');
    agents.holder = FREE;
    h.advance(HELD_WAIT_POLL_MS + 50);
    expect(agents.starts).toHaveLength(1);
  });

  it('a send to an "away" session counts as Take back once it is free', () => {
    setup();
    agents.holder = LIVE();
    agents.guard.setAway('a1', true);
    const id = send('hello');
    expect(statusOf(id)).toBe('waiting');
    expect(view()?.heldByClaude).toBe(true);
    expect(agents.guard.isAway('a1')).toBe(true);
    agents.holder = FREE;
    h.advance(HELD_WAIT_POLL_MS);
    expect(agents.guard.isAway('a1')).toBe(false);
    expect(agents.writes).toEqual([{ text: 'hello', fork: false, holder: 'free' }]);
  });

  it('away and already free: the queued send takes the session back and goes at once', () => {
    setup();
    agents.guard.setAway('a1', true);
    send('hello');
    expect(agents.guard.isAway('a1')).toBe(false);
    expect(agents.starts).toHaveLength(1);
  });

  it('survives a restart: the message comes back paused, Resume re-arms it, and it still waits for the holder', () => {
    setup();
    agents.holder = LIVE();
    const id = send('hello');
    h.restart();
    expect(statusOf(id)).toBe('paused');
    h.advance(60_000);
    expect(agents.starts).toHaveLength(0);
    const tickets = [h.ticket()];
    expect(h.service.resume('a1', tickets)).toEqual({ ok: true });
    expect(statusOf(id)).toBe('waiting');
    expect(view()?.heldByClaude).toBe(true);
    h.advance(10_000);
    expect(agents.starts).toHaveLength(0);
    agents.holder = FREE;
    h.advance(HELD_WAIT_POLL_MS);
    expect(agents.writes).toEqual([{ text: 'hello', fork: false, holder: 'free' }]);
  });

  it('held again mid-send: the turn is stopped by the guard and the rest stays queued', () => {
    setup();
    agents.holder = LIVE();
    send('one');
    const second = send('two');
    agents.holder = FREE;
    h.advance(HELD_WAIT_POLL_MS);
    expect(agents.writes.map((w) => w.text)).toEqual(['one']);
    agents.holder = LIVE(300); // the existing yield logic stops the running turn
    agents.endTurn('a1', 'stopped');
    h.advance(10_000);
    expect(agents.writes.map((w) => w.text)).toEqual(['one']);
    expect(['queued', 'waiting', 'paused']).toContain(statusOf(second));
  });
});

describe('SessionGuard additions', () => {
  it('check marks a hold as `held` (waitable), and a plain away-and-free as not', () => {
    setup();
    agents.holder = LIVE();
    expect(agents.guard.check('a1')).toMatchObject({ ok: false, transient: true, held: true });
    agents.holder = { state: 'unknown' };
    expect(agents.guard.check('a1')).toMatchObject({ ok: false, transient: true, held: true });
    agents.holder = FREE;
    agents.guard.setAway('a1', true);
    expect(agents.guard.check('a1')).toMatchObject({ ok: false, transient: false });
    expect(agents.guard.check('a1')).not.toHaveProperty('held');
    agents.holder = LIVE();
    expect(agents.guard.check('a1')).toMatchObject({ ok: false, transient: true, held: true });
  });

  it('takeBackIfFree only clears away when nobody holds the session', () => {
    setup();
    agents.guard.setAway('a1', true);
    agents.holder = LIVE();
    expect(agents.guard.takeBackIfFree('a1')).toBe(false);
    agents.holder = { state: 'unknown' };
    expect(agents.guard.takeBackIfFree('a1')).toBe(false);
    expect(agents.guard.isAway('a1')).toBe(true);
    agents.holder = FREE;
    expect(agents.guard.takeBackIfFree('a1')).toBe(true);
    expect(agents.guard.isAway('a1')).toBe(false);
  });
});
