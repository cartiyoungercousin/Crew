import { afterEach, describe, expect, it, vi } from 'vitest';
import { mintTicket, ticketUnspent } from '../agents/tickets';
import { DAILY_QUEUE_TURN_CAP, MAX_QUEUED_PER_AGENT } from '@shared/queue/types';
import { T0, makeHarness, type Harness } from './queueTestKit';

let h: Harness;
afterEach(() => {
  h?.service.dispose();
  h?.db.close();
  vi.useRealTimers();
});

const enqueue = (text = 'do the next thing', options?: unknown, agentId = 'a1') => {
  const ticket = h.ticket();
  const result = h.service.enqueue({ agentId, text, options }, ticket);
  if (!result.ok) throw new Error(result.error);
  return { id: result.itemId!, ticket };
};
const statusOf = (id: string) => h.item(id)?.status;
const beat = () => h.advance(500);

describe('authority: one item = at most one turn', () => {
  it('an item starts exactly one turn with its own ticket, then the ticket is spent', () => {
    h = makeHarness();
    const { id, ticket } = enqueue('first');
    expect(h.agents.starts).toHaveLength(1);
    expect(h.agents.starts[0]).toMatchObject({ agentId: 'a1', text: 'first' });
    expect(ticketUnspent(ticket)).toBe(false);
    expect(statusOf(id)).toBe('running');
    h.agents.endTurn('a1');
    h.advance(60_000);
    expect(h.agents.starts).toHaveLength(1);
    expect(statusOf(id)).toBe('done');
  });

  it('refuses a forged, missing or already spent ticket, and a ticket that already backs another item', () => {
    h = makeHarness();
    h.agents.startManual('a1');
    const forged = {} as never;
    expect(h.service.enqueue({ agentId: 'a1', text: 'x' }, forged)).toMatchObject({ ok: false });
    expect(h.service.enqueue({ agentId: 'a1', text: 'x' }, undefined)).toMatchObject({ ok: false });
    const spent = mintTicket('test');
    h.agents.startTurn('a1', 'spend', spent);
    expect(h.service.enqueue({ agentId: 'a1', text: 'x' }, spent)).toMatchObject({ ok: false });
    const once = h.ticket();
    expect(h.service.enqueue({ agentId: 'a1', text: 'one' }, once)).toMatchObject({ ok: true });
    expect(h.service.enqueue({ agentId: 'a1', text: 'two' }, once)).toMatchObject({ ok: false });
    expect(h.snap().agents[0]!.items).toHaveLength(1);
  });

  it('a deleted item burns its ticket unused: nothing ever starts for it', () => {
    h = makeHarness();
    h.agents.startManual('a1');
    const { id, ticket } = enqueue('never');
    expect(h.service.remove(id)).toEqual({ ok: true });
    h.agents.endTurn('a1');
    h.advance(10 * 60_000);
    expect(ticketUnspent(ticket)).toBe(true); // unspent, and now unreachable
    expect(h.agents.starts).toHaveLength(1); // only the manual one
    expect(h.item(id)).toBeUndefined();
  });

  it('expired, skipped and cancelled items spend nothing', () => {
    h = makeHarness();
    h.agents.startManual('a1');
    const expiring = enqueue('late', { limits: { expireAfterMs: 60_000 } });
    const skipping = enqueue('skip me', { conditions: { prev: 'tests-passed' }, onFail: 'skip' });
    h.advance(61_000);
    expect(statusOf(expiring.id)).toBe('expired');
    h.agents.endTurn('a1');
    beat();
    expect(statusOf(skipping.id)).toBe('skipped');
    expect(ticketUnspent(expiring.ticket)).toBe(true);
    expect(ticketUnspent(skipping.ticket)).toBe(true);
    expect(h.agents.starts).toHaveLength(1);
  });

  it('there is no retry: a refused start burns the ticket, fails the item and pauses the queue instead of eating the line', () => {
    h = makeHarness();
    h.agents.startManual('a1');
    const a = enqueue('a');
    const b = enqueue('b');
    const c = enqueue('c');
    h.agents.refuse = 'Turn budget reached.';
    h.agents.endTurn('a1');
    beat();
    expect(statusOf(a.id)).toBe('failed');
    expect(h.item(a.id)?.reason).toBe('Could not start: Turn budget reached.');
    expect(ticketUnspent(a.ticket)).toBe(false);
    expect(h.agents.calls).toBe(2);
    expect(h.snap().agents[0]!.config).toMatchObject({ paused: true, pauseReason: 'failure' });
    expect(ticketUnspent(b.ticket)).toBe(true);
    expect(ticketUnspent(c.ticket)).toBe(true);
    h.advance(60 * 60_000);
    expect(h.agents.calls).toBe(2); // and it never tries again by itself
  });

  it('no item makes another item: events, timers and turn ends leave the item count alone', () => {
    h = makeHarness();
    enqueue('one');
    enqueue('two');
    const before = h.snap().agents[0]!.items.length;
    h.agents.endTurn('a1', 'done', { passed: true });
    h.advance(24 * 60 * 60_000);
    h.agents.endTurn('a1');
    h.advance(24 * 60 * 60_000);
    // both ran and finished; nothing new appeared, and nothing was started that was not queued by a
    // click
    expect(h.agents.starts.map((s) => s.text)).toEqual(['one', 'two']);
    expect(before).toBe(2);
    expect(h.items('a1').length).toBeLessThanOrEqual(2);
  });

  it('duplicate is a new click: it needs its own ticket and a spent or reused ticket is refused', () => {
    h = makeHarness();
    h.agents.startManual('a1');
    const { id } = enqueue('again');
    expect(h.service.duplicate(id, undefined)).toMatchObject({ ok: false });
    const t = h.ticket();
    const copy = h.service.duplicate(id, t);
    expect(copy).toMatchObject({ ok: true });
    expect(h.service.duplicate(id, t)).toMatchObject({ ok: false });
    expect(h.items('a1').map((i) => i.text)).toEqual(['again', 'again']);
  });
});

describe('the default: wait for the agent, then go in order', () => {
  it('queues for a busy agent and starts when the turn ends, after a short beat', () => {
    h = makeHarness();
    h.agents.startManual('a1');
    const { id } = enqueue('next');
    expect(h.item(id)).toMatchObject({ status: 'queued', reason: 'Waiting for Scout to finish' });
    h.agents.endTurn('a1');
    expect(h.agents.starts).toHaveLength(1);
    h.advance(100);
    expect(h.agents.starts).toHaveLength(1);
    beat();
    expect(h.agents.starts.map((s) => s.text)).toEqual(['manual', 'next']);
    expect(statusOf(id)).toBe('running');
  });

  it('runs three items one at a time, in order, with the gap between them', () => {
    h = makeHarness();
    h.agents.startManual('a1');
    h.service.setQueueConfig('a1', { gapMs: 30_000 });
    enqueue('one');
    enqueue('two');
    enqueue('three');
    h.agents.endTurn('a1');
    beat();
    expect(h.agents.starts.map((s) => s.text)).toEqual(['manual', 'one']);
    h.agents.endTurn('a1');
    beat();
    expect(h.agents.starts).toHaveLength(2); // the gap holds 'two'
    expect(h.items('a1').find((i) => i.text === 'two')).toMatchObject({
      status: 'waiting',
      reason: 'Waiting 30 s between items',
    });
    h.advance(29_000);
    expect(h.agents.starts).toHaveLength(2);
    h.advance(2_000);
    expect(h.agents.starts.map((s) => s.text)).toEqual(['manual', 'one', 'two']);
    h.agents.endTurn('a1');
    h.advance(31_000);
    expect(h.agents.starts.map((s) => s.text)).toEqual(['manual', 'one', 'two', 'three']);
  });

  it('a manual send while the queue waits wins, and the item simply waits longer (no ticket burned)', () => {
    h = makeHarness();
    h.agents.startManual('a1');
    const { id, ticket } = enqueue('queued');
    h.agents.endTurn('a1');
    // the user types something before the beat is over
    h.agents.startManual('a1', 'typed by hand');
    beat();
    expect(h.agents.starts.map((s) => s.text)).toEqual(['manual', 'typed by hand']);
    expect(statusOf(id)).toBe('queued');
    expect(ticketUnspent(ticket)).toBe(true);
    h.agents.endTurn('a1');
    beat();
    expect(h.agents.starts.map((s) => s.text)).toEqual(['manual', 'typed by hand', 'queued']);
  });

  it('a blocked folder (a rewind) keeps the item waiting without spending the ticket', () => {
    h = makeHarness();
    h.agents.locked = true;
    const { id, ticket } = enqueue('after the rewind');
    expect(statusOf(id)).toBe('waiting');
    expect(ticketUnspent(ticket)).toBe(true);
    h.agents.locked = false;
    h.advance(20_000);
    expect(statusOf(id)).toBe('running');
  });

  it('a turn that ends inside startTurn (a spawn error) still finishes the item and pauses on failure', () => {
    h = makeHarness();
    h.agents.endInside = 'error';
    const { id } = enqueue('breaks at once');
    expect(statusOf(id)).toBe('failed');
    expect(h.snap().agents[0]!.config.paused).toBe(true);
  });
});

describe('failure handling', () => {
  it('stop on first failure is on by default: the queue pauses, then Resume carries on', () => {
    h = makeHarness();
    h.agents.startManual('a1');
    enqueue('breaks');
    const next = enqueue('fine');
    h.agents.endTurn('a1');
    beat();
    h.agents.endTurn('a1', 'error');
    beat();
    expect(h.snap().agents[0]!.config).toMatchObject({ paused: true, pauseReason: 'failure' });
    expect(h.agents.starts.map((s) => s.text)).toEqual(['manual', 'breaks']);
    expect(h.item(next.id)).toMatchObject({ status: 'paused' });
    h.service.resume('a1', []);
    beat();
    expect(h.agents.starts.map((s) => s.text)).toEqual(['manual', 'breaks', 'fine']);
  });

  it('with stop on failure off the queue goes on after a failed item', () => {
    h = makeHarness();
    h.service.setQueueConfig('a1', { stopOnFailure: false });
    enqueue('breaks');
    enqueue('fine');
    h.agents.endTurn('a1', 'error');
    beat();
    expect(h.agents.starts.map((s) => s.text)).toEqual(['breaks', 'fine']);
  });

  it('a fix-up item ("only if it failed") catches a failure, so the queue does not stop for it', () => {
    h = makeHarness();
    enqueue('run the tests');
    enqueue('fix the failing tests', { conditions: { prev: 'failed' } });
    enqueue('celebrate', { conditions: { prev: 'succeeded' }, onFail: 'skip' });
    h.agents.endTurn('a1', 'error');
    beat();
    expect(h.snap().agents[0]!.config.paused).toBe(false);
    expect(h.agents.starts.map((s) => s.text)).toEqual(['run the tests', 'fix the failing tests']);
    h.agents.endTurn('a1', 'done');
    beat();
    expect(h.agents.starts.map((s) => s.text)).toEqual([
      'run the tests',
      'fix the failing tests',
      'celebrate',
    ]);
  });

  it('skip: an item that wants a clean last turn is skipped after a failure, with the reason', () => {
    h = makeHarness();
    h.service.setQueueConfig('a1', { stopOnFailure: false });
    h.agents.startManual('a1');
    enqueue('deploy', { conditions: { prev: 'succeeded' }, onFail: 'skip' });
    const after = enqueue('summarise');
    h.agents.endTurn('a1', 'error');
    beat();
    expect(h.items('a1').find((i) => i.text === 'deploy')).toMatchObject({
      status: 'skipped',
      reason: 'Skipped: last turn failed',
    });
    expect(statusOf(after.id)).toBe('running');
  });

  it('only if tests passed: reads the test result of the turn', () => {
    h = makeHarness();
    h.service.setQueueConfig('a1', { stopOnFailure: false });
    h.agents.startManual('a1');
    enqueue('ship it', { conditions: { prev: 'tests-passed' }, onFail: 'skip' });
    h.agents.endTurn('a1', 'done', { passed: false });
    beat();
    expect(h.items('a1')[0]).toMatchObject({ status: 'skipped', reason: 'Skipped: tests failed' });

    h.agents.startManual('a1');
    enqueue('ship it 2', { conditions: { prev: 'tests-passed' }, onFail: 'skip' });
    h.agents.endTurn('a1', 'done', { passed: true });
    beat();
    expect(h.agents.starts.at(-1)?.text).toBe('ship it 2');
  });

  it('pause: a condition that says pause holds the whole queue until the owner resumes', () => {
    h = makeHarness();
    h.agents.startManual('a1');
    enqueue('needs green', { conditions: { prev: 'succeeded' }, onFail: 'pause' });
    enqueue('behind');
    h.agents.endTurn('a1', 'error');
    beat();
    expect(h.snap().agents[0]!.config).toMatchObject({ paused: true, pauseReason: 'condition' });
    expect(h.agents.starts).toHaveLength(1);
  });

  it('wait: the item holds the line and starts when a later turn makes the condition true', () => {
    h = makeHarness();
    h.agents.startManual('a1');
    const waiter = enqueue('needs green', { conditions: { prev: 'succeeded' }, onFail: 'wait' });
    h.agents.endTurn('a1', 'error');
    beat();
    expect(h.item(waiter.id)).toMatchObject({
      status: 'waiting',
      reason: 'Waiting: last turn failed',
    });
    h.agents.startManual('a1', 'owner fixes it');
    h.agents.endTurn('a1', 'done');
    beat();
    expect(statusOf(waiter.id)).toBe('running');
  });
});

describe('stopping, pausing and the owner', () => {
  it('stopping a turn by hand pauses the queue, so the next item does not fire right after', () => {
    h = makeHarness();
    h.agents.startManual('a1');
    const { id } = enqueue('waits');
    h.agents.endTurn('a1', 'stopped');
    h.advance(60_000);
    expect(h.agents.starts).toHaveLength(1);
    expect(h.snap().agents[0]!.config).toMatchObject({ paused: true, pauseReason: 'stopped' });
    expect(h.item(id)).toMatchObject({
      status: 'paused',
      reason: 'Paused because you stopped Scout.',
    });
    h.service.resume('a1', []);
    beat();
    expect(statusOf(id)).toBe('running');
  });

  it('stopping a queued turn by hand cancels that item and pauses', () => {
    h = makeHarness();
    const first = enqueue('long one');
    enqueue('next');
    h.agents.endTurn('a1', 'stopped');
    expect(h.item(first.id)).toMatchObject({ status: 'cancelled', reason: 'Stopped by you' });
    h.advance(60_000);
    expect(h.agents.starts).toHaveLength(1);
  });

  it('a stop with nothing waiting does not leave an empty queue paused', () => {
    h = makeHarness();
    h.agents.startManual('a1');
    h.agents.endTurn('a1', 'stopped');
    expect(h.snap().agents).toHaveLength(0);
  });

  it('pause and resume hold and release the line; pause after the current item', () => {
    h = makeHarness();
    h.agents.startManual('a1');
    enqueue('one');
    enqueue('two');
    h.service.pause('a1');
    h.agents.endTurn('a1');
    h.advance(10_000);
    expect(h.agents.starts).toHaveLength(1);
    h.service.resume('a1', []);
    beat();
    expect(h.agents.starts.at(-1)?.text).toBe('one');
    h.service.pauseAfterCurrent('a1', true);
    h.agents.endTurn('a1');
    h.advance(10_000);
    expect(h.agents.starts).toHaveLength(2);
    expect(h.snap().agents[0]!.config).toMatchObject({
      paused: true,
      pauseReason: 'after-current',
    });
  });

  it('pause after the current item holds when that item fails and a fix-up waits behind it', () => {
    h = makeHarness();
    enqueue('run the tests');
    enqueue('fix the failing tests', { conditions: { prev: 'failed' } });
    h.service.pauseAfterCurrent('a1', true);
    h.agents.endTurn('a1', 'error');
    h.advance(10_000);
    expect(h.agents.starts.map((s) => s.text)).toEqual(['run the tests']);
    expect(h.snap().agents[0]!.config).toMatchObject({
      paused: true,
      pauseReason: 'after-current',
    });
  });

  it('Run now starts a waiting item at once when the agent is idle, with a new ticket, ahead of the line and a pause', () => {
    h = makeHarness();
    h.agents.startManual('a1');
    const first = enqueue('first');
    const second = enqueue('second');
    h.service.pause('a1');
    h.agents.endTurn('a1');
    const fresh = h.ticket();
    expect(h.service.runNow(second.id, fresh)).toMatchObject({ ok: true });
    expect(h.agents.starts.at(-1)?.text).toBe('second');
    expect(ticketUnspent(fresh)).toBe(false);
    expect(ticketUnspent(second.ticket)).toBe(true); // the old one was dropped unused
    expect(statusOf(first.id)).toBe('paused');
  });

  it('Run now is refused while the agent is busy (and needs a ticket)', () => {
    h = makeHarness();
    h.agents.startManual('a1');
    const { id } = enqueue('x');
    expect(h.service.runNow(id, h.ticket())).toMatchObject({ ok: false });
    h.agents.endTurn('a1');
    expect(h.service.runNow(id, undefined)).toMatchObject({ ok: false });
  });

  it('Stop and send now stops the turn for this message and does not pause the queue', () => {
    h = makeHarness();
    h.agents.startManual('a1');
    const later = enqueue('later');
    const result = h.service.sendNow({ agentId: 'a1', text: 'urgent' }, h.ticket());
    expect(result).toMatchObject({ ok: true });
    expect(h.agents.stops).toEqual(['a1']);
    h.agents.endTurn('a1', 'stopped');
    beat();
    expect(h.agents.starts.map((s) => s.text)).toEqual(['manual', 'urgent']);
    expect(h.snap().agents[0]!.config.paused).toBe(false);
    expect(statusOf(later.id)).toBe('queued');
    h.agents.endTurn('a1');
    beat();
    expect(h.agents.starts.at(-1)?.text).toBe('later');
  });

  it('Stop and send now does not claim success when the turn could not be stopped', () => {
    h = makeHarness();
    h.agents.startManual('a1');
    const later = enqueue('later');
    h.agents.stopRefusal = 'This session is running in Claude. Stop it there.';
    const result = h.service.sendNow({ agentId: 'a1', text: 'urgent' }, h.ticket());
    expect(result).toEqual({
      ok: false,
      error: 'This session is running in Claude. Stop it there.',
    });
    // "urgent" is not left waiting, and the turn is still the user's
    expect(h.snap().agents[0]!.items.map((i) => i.id)).toEqual([later.id]);
    // when that turn is stopped by the user later, it is an user stop (the queue pauses), not a
    // leftover "send now"
    h.agents.stopRefusal = null;
    h.agents.endTurn('a1', 'stopped');
    beat();
    expect(h.agents.starts.map((s) => s.text)).toEqual(['manual']);
    expect(h.snap().agents[0]!.config.paused).toBe(true);
  });

  it('Stop and send now works while the queue is paused, and on an idle agent', () => {
    h = makeHarness();
    h.service.pause('a1');
    h.service.sendNow({ agentId: 'a1', text: 'go' }, h.ticket());
    expect(h.agents.starts.map((s) => s.text)).toEqual(['go']);
    expect(h.agents.stops).toEqual([]);
  });
});

describe('time: schedule, expiry, turn limit', () => {
  it('a scheduled item waits for its time (and does not hold up the line), then starts', () => {
    h = makeHarness();
    h.agents.startManual('a1');
    const at = T0 + 30 * 60_000;
    const scheduled = enqueue('at half past', { conditions: { notBefore: at } });
    const plain = enqueue('plain');
    expect(h.item(scheduled.id)).toMatchObject({ status: 'scheduled', startsAt: at });
    h.agents.endTurn('a1');
    beat();
    expect(h.agents.starts.at(-1)?.text).toBe('plain');
    h.agents.endTurn('a1');
    h.advance(10 * 60_000);
    expect(h.item(scheduled.id)?.status).toBe('scheduled');
    h.advance(20 * 60_000);
    expect(h.agents.starts.at(-1)?.text).toBe('at half past');
    expect(h.agents.starts.map((x) => x.text)).toEqual(['manual', 'plain', 'at half past']);
    void plain;
  });

  it('a scheduled item that is due while the agent is busy goes next, in front of later items', () => {
    h = makeHarness();
    h.agents.startManual('a1');
    enqueue('scheduled', { conditions: { notBefore: T0 + 60_000 } });
    enqueue('plain');
    h.advance(120_000);
    h.agents.endTurn('a1');
    beat();
    expect(h.agents.starts.at(-1)?.text).toBe('scheduled');
  });

  it('expires when it has not started within N minutes, and says so', () => {
    h = makeHarness();
    h.agents.startManual('a1');
    const { id, ticket } = enqueue('stale', { limits: { expireAfterMs: 30 * 60_000 } });
    h.advance(29 * 60_000);
    expect(statusOf(id)).toBe('queued');
    expect(h.item(id)?.expiresAt).toBe(T0 + 30 * 60_000);
    h.advance(2 * 60_000);
    expect(h.item(id)).toMatchObject({ status: 'expired', reason: 'Expired after 30 min' });
    h.agents.endTurn('a1');
    beat();
    expect(h.agents.starts).toHaveLength(1);
    expect(ticketUnspent(ticket)).toBe(true);
  });

  it('expires even while the queue is paused', () => {
    h = makeHarness();
    h.agents.startManual('a1');
    enqueue('x', { limits: { expireAfterMs: 60_000 } });
    h.service.pause('a1');
    h.advance(61_000);
    expect(h.items('a1')[0]?.status).toBe('expired');
  });

  it('auto-stops a turn at its time limit with the same Stop, marks it failed and pauses', () => {
    h = makeHarness();
    const { id } = enqueue('long task', { limits: { maxTurnMs: 20 * 60_000 } });
    h.advance(19 * 60_000);
    expect(h.agents.stops).toEqual([]);
    h.advance(2 * 60_000);
    expect(h.agents.stops).toEqual(['a1']);
    h.advance(60_000);
    expect(h.agents.stops).toEqual(['a1']); // asked once
    h.agents.endTurn('a1', 'stopped');
    expect(h.item(id)).toMatchObject({
      status: 'failed',
      reason: 'Stopped after 20 min (time limit)',
    });
    expect(h.snap().agents[0]!.config).toMatchObject({ paused: true, pauseReason: 'failure' });
  });

  it('a sleeping computer or a forward clock jump does not eat a turn’s limit', () => {
    h = makeHarness();
    enqueue('long task', { limits: { maxTurnMs: 20 * 60_000 } });
    h.advance(5 * 60_000);
    h.offset.ms += 8 * 60 * 60_000; // the lid was shut for eight hours
    h.service.wake();
    h.advance(20_000);
    expect(h.agents.stops).toEqual([]);
    expect(h.items('a1')[0]!.ranMs).toBeLessThan(6 * 60_000);
  });

  it('a clock jump without a wake counts at most two ticks of time', () => {
    h = makeHarness();
    enqueue('long task', { limits: { maxTurnMs: 20 * 60_000 } });
    h.offset.ms += 3 * 60 * 60_000;
    h.advance(15_000);
    expect(h.agents.stops).toEqual([]);
    h.offset.ms -= 5 * 60 * 60_000; // and back: time never runs backwards for the limit
    h.advance(15_000);
    expect(h.items('a1')[0]!.ranMs).toBeLessThanOrEqual(60_000);
  });

  it('a forward jump past a schedule starts it (a wall-clock moment), and a jump past an expiry expires it', () => {
    h = makeHarness();
    h.agents.startManual('a1');
    const sched = enqueue('later', { conditions: { notBefore: T0 + 60 * 60_000 } });
    const exp = enqueue('stale', { limits: { expireAfterMs: 2 * 60 * 60_000 } });
    h.agents.endTurn('a1');
    h.offset.ms += 3 * 60 * 60_000;
    h.service.wake();
    expect(statusOf(exp.id)).toBe('expired');
    expect(h.agents.starts.at(-1)?.text).toBe('later');
    expect(statusOf(sched.id)).toBe('running');
  });

  it('a backward jump only makes a schedule wait longer; nothing fires early or twice', () => {
    h = makeHarness();
    h.agents.startManual('a1');
    enqueue('later', { conditions: { notBefore: T0 + 60 * 60_000 } });
    h.offset.ms -= 2 * 60 * 60_000;
    h.advance(61 * 60_000);
    h.agents.endTurn('a1');
    h.advance(61 * 60_000);
    expect(h.agents.starts).toHaveLength(1);
  });

  it('uses one timer: re-arming never leaves a second one behind, and it stops when nothing waits', () => {
    h = makeHarness();
    h.agents.startManual('a1');
    enqueue('a');
    enqueue('b');
    enqueue('c');
    expect(h.clock.pending).toBe(1);
    h.service.pause('a1');
    h.service.resume('a1', []);
    expect(h.clock.pending).toBe(1);
    h.agents.endTurn('a1');
    h.advance(60_000);
    for (const text of ['b', 'c']) {
      void text;
      h.agents.endTurn('a1');
      h.advance(60_000);
    }
    h.agents.endTurn('a1');
    h.advance(60_000);
    expect(h.agents.starts).toHaveLength(4);
    expect(h.clock.pending).toBe(0);
  });

  it('never double-fires: many looks in a row start an item once', () => {
    h = makeHarness();
    h.agents.startManual('a1');
    enqueue('once');
    h.agents.endTurn('a1');
    for (let i = 0; i < 20; i++) h.service.wake();
    h.advance(5_000);
    expect(h.agents.starts.filter((s) => s.text === 'once')).toHaveLength(1);
  });
});

describe('conditions on the world', () => {
  it('only while the owner is present: waits until they are back', () => {
    h = makeHarness();
    h.present.value = false;
    const { id } = enqueue('when I am here', { conditions: { presence: true } });
    h.advance(60_000);
    expect(h.item(id)).toMatchObject({
      status: 'waiting',
      reason: 'Waiting until you are back at your computer',
    });
    h.present.value = true;
    h.advance(20_000);
    expect(statusOf(id)).toBe('running');
  });

  it('outside quiet hours: uses the owner’s quiet hours setting', () => {
    h = makeHarness();
    h.quiet.enabled = true;
    h.quiet.start = 11;
    h.quiet.end = 13; // it is noon
    const { id } = enqueue('not now', { conditions: { hours: 'outside-quiet' } });
    expect(statusOf(id)).toBe('waiting');
    h.quiet.enabled = false;
    h.advance(20_000);
    expect(statusOf(id)).toBe('running');
  });

  it('after another agent finishes: waits for its current turn, then starts', () => {
    h = makeHarness({}, [
      ['a1', 'Scout'],
      ['a2', 'Mika'],
    ]);
    h.agents.startManual('a2');
    const { id } = enqueue('review it', {
      conditions: { after: { agentId: 'a2', requireOk: false } },
    });
    expect(h.item(id)).toMatchObject({ status: 'waiting', reason: 'Waiting for Mika to finish' });
    expect(h.agents.starts).toHaveLength(1);
    h.agents.endTurn('a2');
    beat();
    expect(h.agents.starts.at(-1)).toMatchObject({ agentId: 'a1', text: 'review it' });
  });

  it('after another agent: an idle agent means its next turn', () => {
    h = makeHarness({}, [
      ['a1', 'Scout'],
      ['a2', 'Mika'],
    ]);
    const { id } = enqueue('after Mika', {
      conditions: { after: { agentId: 'a2', requireOk: false } },
    });
    expect(h.item(id)?.reason).toBe("Waiting for Mika's next turn");
    h.agents.startManual('a2');
    h.advance(20_000);
    expect(statusOf(id)).toBe('waiting');
    h.agents.endTurn('a2');
    beat();
    expect(statusOf(id)).toBe('running');
  });

  it('after another agent, only if it ended OK: an error skips the item', () => {
    h = makeHarness({}, [
      ['a1', 'Scout'],
      ['a2', 'Mika'],
    ]);
    h.agents.startManual('a2');
    const { id, ticket } = enqueue('review', {
      conditions: { after: { agentId: 'a2', requireOk: true } },
      onFail: 'skip',
    });
    h.agents.endTurn('a2', 'error');
    beat();
    expect(h.item(id)).toMatchObject({
      status: 'skipped',
      reason: "Skipped: Mika's turn did not end OK",
    });
    expect(ticketUnspent(ticket)).toBe(true);
    expect(h.agents.starts).toHaveLength(1);
  });

  it('only waits for an agent of the same room, never itself', () => {
    h = makeHarness({}, [
      ['a1', 'Scout'],
      ['a2', 'Mika'],
    ]);
    h.agents.add('a3', 'Rex', 'room-2');
    const opts = (agentId: string) => ({ conditions: { after: { agentId, requireOk: false } } });
    expect(
      h.service.enqueue({ agentId: 'a1', text: 'x', options: opts('a3') }, h.ticket()),
    ).toMatchObject({ ok: false });
    expect(
      h.service.enqueue({ agentId: 'a1', text: 'x', options: opts('a1') }, h.ticket()),
    ).toMatchObject({ ok: false });
    expect(
      h.service.enqueue({ agentId: 'a1', text: 'x', options: opts('a2') }, h.ticket()),
    ).toMatchObject({ ok: true });
  });
});

describe('list controls', () => {
  it('reorders (and keeps pinned items first), duplicates, moves and edits', () => {
    h = makeHarness({}, [
      ['a1', 'Scout'],
      ['a2', 'Mika'],
    ]);
    h.agents.startManual('a1');
    const a = enqueue('a');
    const b = enqueue('b');
    const c = enqueue('c');
    const order = () =>
      h
        .items('a1')
        .filter((i) => i.status === 'queued')
        .map((i) => i.text);
    expect(order()).toEqual(['a', 'b', 'c']);
    h.service.reorder(c.id, 0);
    expect(order()).toEqual(['c', 'a', 'b']);
    h.service.pin(b.id, true);
    expect(order()).toEqual(['b', 'c', 'a']);
    h.service.reorder(a.id, 0); // cannot go above a pinned item
    expect(order()).toEqual(['b', 'a', 'c']);
    expect(h.service.update(a.id, { text: 'a edited' })).toMatchObject({ ok: true });
    expect(h.item(a.id)?.text).toBe('a edited');
    h.agents.startManual('a2'); // Mika is busy, so the moved message waits in her queue
    expect(h.service.move(c.id, 'a2')).toMatchObject({ ok: true });
    expect(h.items('a2').map((i) => i.text)).toEqual(['c']);
    expect(h.item(c.id)?.armed).toBe(true); // the same click, the same ticket
    h.agents.endTurn('a2');
    h.agents.endTurn('a1');
    beat();
    expect(h.agents.starts.map((s) => s.text)).toEqual(['manual', 'manual', 'b', 'c']);
  });

  it('cannot edit, delete or reorder an item that is running', () => {
    h = makeHarness();
    const { id } = enqueue('running');
    expect(h.service.update(id, { text: 'x' })).toMatchObject({ ok: false });
    expect(h.service.remove(id)).toMatchObject({ ok: false });
    expect(h.service.reorder(id, 0)).toMatchObject({ ok: false });
  });

  it('validates the text and the options', () => {
    h = makeHarness();
    expect(h.service.enqueue({ agentId: 'a1', text: '   ' }, h.ticket())).toMatchObject({
      ok: false,
    });
    expect(
      h.service.enqueue({ agentId: 'a1', text: 'x'.repeat(50_001) }, h.ticket()),
    ).toMatchObject({ ok: false });
    expect(
      h.service.enqueue(
        { agentId: 'a1', text: 'x', options: { limits: { maxTurnMs: 5 } } },
        h.ticket(),
      ),
    ).toMatchObject({ ok: false });
    expect(h.service.enqueue({ agentId: 'nope', text: 'x' }, h.ticket())).toMatchObject({
      ok: false,
    });
  });

  it('clears the finished items from the list', () => {
    h = makeHarness();
    enqueue('x');
    h.agents.endTurn('a1');
    expect(h.items('a1').map((i) => i.status)).toEqual(['done']);
    h.service.clearFinished('a1');
    expect(h.items('a1')).toEqual([]);
  });
});

describe('caps', () => {
  it('holds at most 20 waiting items per agent', () => {
    h = makeHarness();
    h.agents.startManual('a1');
    for (let i = 0; i < MAX_QUEUED_PER_AGENT; i++) enqueue(`m${i}`);
    const result = h.service.enqueue({ agentId: 'a1', text: 'one too many' }, h.ticket());
    expect(result).toMatchObject({ ok: false });
    expect((result as { error: string }).error).toContain('queue is full');
    h.service.remove(h.items('a1')[0]!.id);
    expect(h.service.enqueue({ agentId: 'a1', text: 'fits now' }, h.ticket())).toMatchObject({
      ok: true,
    });
  });

  it('pauses the queue at the day’s cap instead of starting another turn', () => {
    h = makeHarness();
    for (let i = 0; i < DAILY_QUEUE_TURN_CAP; i++) {
      enqueue(`m${i}`);
      h.agents.endTurn('a1');
      beat();
    }
    expect(h.agents.starts).toHaveLength(DAILY_QUEUE_TURN_CAP);
    const extra = h.ticket();
    h.service.enqueue({ agentId: 'a1', text: 'over the cap' }, extra);
    h.advance(10 * 60_000);
    expect(h.agents.starts).toHaveLength(DAILY_QUEUE_TURN_CAP);
    expect(h.snap().agents[0]!.config).toMatchObject({ paused: true, pauseReason: 'daily-cap' });
    expect(ticketUnspent(extra)).toBe(true);
    expect(h.snap().today).toEqual({ started: DAILY_QUEUE_TURN_CAP, cap: DAILY_QUEUE_TURN_CAP });
  });
});

describe('restart: items come back paused, authority does not', () => {
  it('waiting items are paused after a restart, nothing starts, and Resume (a new click) re-arms them', () => {
    h = makeHarness();
    h.agents.startManual('a1');
    const a = enqueue('one');
    const b = enqueue('two');
    h.agents.endTurn('a1');
    // the app closes before the beat is over
    h.restart();
    h.advance(24 * 60 * 60_000);
    expect(h.agents.starts).toHaveLength(1);
    expect(h.item(a.id)).toMatchObject({ status: 'paused', armed: false });
    expect(h.item(b.id)).toMatchObject({ status: 'paused', armed: false });
    const config = h.snap().agents[0]!;
    expect(config.config).toMatchObject({ paused: true, pauseReason: 'restart' });
    expect(config.needsResume).toBe(2);
    expect(h.item(a.id)?.reason).toBe('Paused after a restart. Resume to continue.');
    // the old tickets are gone with the old process: even if someone still held them, a started
    // item needs a NEW one
    const tickets = [h.ticket(), h.ticket()];
    h.service.resume('a1', tickets);
    expect(h.agents.starts.at(-1)?.text).toBe('one');
    expect(ticketUnspent(tickets[0]!)).toBe(false);
    h.agents.endTurn('a1');
    beat();
    expect(h.agents.starts.map((s) => s.text)).toEqual(['manual', 'one', 'two']);
  });

  it('Resume with too few tickets arms only that many; the rest stay paused', () => {
    h = makeHarness();
    h.agents.startManual('a1');
    enqueue('one');
    const two = enqueue('two');
    h.restart();
    h.agents.endTurn('a1');
    h.service.resume('a1', [h.ticket()]);
    expect(h.agents.starts.at(-1)?.text).toBe('one');
    h.agents.endTurn('a1');
    beat();
    expect(h.item(two.id)).toMatchObject({ status: 'paused', armed: false });
  });

  it('a turn that was running when the app closed is over, not run again', () => {
    h = makeHarness();
    enqueue('was running');
    h.restart();
    expect(h.items('a1')[0]).toMatchObject({
      status: 'failed',
      reason: 'Interrupted by a restart.',
    });
    h.advance(60_000);
    expect(h.agents.starts).toHaveLength(1);
  });

  it('keeps the order, the options and the pause choices', () => {
    h = makeHarness();
    h.agents.startManual('a1');
    enqueue('first');
    enqueue('second', {
      conditions: { prev: 'succeeded' },
      limits: { expireAfterMs: 600_000 },
      onFail: 'wait',
    });
    h.service.setQueueConfig('a1', { gapMs: 12_000, stopOnFailure: false });
    h.restart();
    const items = h.items('a1');
    expect(items.map((i) => i.text)).toEqual(['first', 'second']);
    expect(items[1]!.conditions.prev).toBe('succeeded');
    expect(items[1]!.limits.expireAfterMs).toBe(600_000);
    expect(items[1]!.onFail).toBe('wait');
    expect(h.snap().agents[0]!.config).toMatchObject({ gapMs: 12_000, stopOnFailure: false });
  });

  it('the day’s count survives a restart', () => {
    h = makeHarness();
    enqueue('x');
    h.agents.endTurn('a1');
    h.restart();
    expect(h.snap().today.started).toBe(1);
  });

  it('an agent that is gone at startup takes its rows with it', () => {
    h = makeHarness();
    h.agents.startManual('a1');
    enqueue('orphan');
    h.agents.agents.delete('a1');
    h.restart();
    expect(h.snap().agents).toEqual([]);
    expect(h.db.all('SELECT * FROM queue_items')).toEqual([]);
  });
});

describe('a removed agent', () => {
  it('cancels its queue: nothing starts, the rows go, other agents are untouched', () => {
    h = makeHarness({}, [
      ['a1', 'Scout'],
      ['a2', 'Mika'],
    ]);
    h.agents.startManual('a1');
    const gone = enqueue('for Scout');
    const kept = enqueue('for Mika', undefined, 'a2');
    h.agents.endTurn('a1');
    h.agents.remove('a1');
    h.advance(60_000);
    expect(h.agents.starts.map((s) => s.text)).toEqual(['manual', 'for Mika']);
    expect(h.item(gone.id)).toBeUndefined();
    expect(ticketUnspent(gone.ticket)).toBe(true);
    expect(statusOf(kept.id)).toBe('running');
    expect(h.db.all('SELECT agent_id FROM queue_items WHERE agent_id = ?', ['a1'])).toEqual([]);
  });

  it('an item waiting for a removed agent is skipped, not stuck', () => {
    h = makeHarness({}, [
      ['a1', 'Scout'],
      ['a2', 'Mika'],
    ]);
    h.agents.startManual('a2');
    const { id } = enqueue('after Mika', {
      conditions: { after: { agentId: 'a2', requireOk: false } },
      onFail: 'skip',
    });
    h.agents.remove('a2');
    h.advance(1_000);
    expect(h.item(id)).toMatchObject({ status: 'skipped' });
  });
});

describe('what the windows see', () => {
  it('broadcasts a snapshot after changes, once per burst', async () => {
    h = makeHarness();
    h.agents.startManual('a1');
    h.snapshots.length = 0;
    enqueue('a');
    enqueue('b');
    await Promise.resolve();
    expect(h.snapshots).toHaveLength(1);
    expect(h.snapshots[0]!.agents[0]!.items.map((i) => i.text)).toEqual(['a', 'b']);
    expect(h.snapshots[0]!.total.live).toBe(2);
  });

  it('with fake system timers too: the real scheduler path fires the single timer', () => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    const realSchedulers = {
      setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
      clearTimeout: (x: unknown) => clearTimeout(x as never),
    };
    h = makeHarness({ scheduler: realSchedulers, now: () => Date.now() });
    h.agents.startManual('a1');
    const { id } = enqueue('x', { limits: { expireAfterMs: 60_000 } });
    vi.advanceTimersByTime(30_000);
    expect(statusOf(id)).toBe('queued');
    vi.advanceTimersByTime(31_000);
    expect(statusOf(id)).toBe('expired');
  });
});
