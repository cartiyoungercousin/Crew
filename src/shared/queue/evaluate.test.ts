import { describe, expect, it } from 'vitest';
import { catchesFailure, nextDueAt, planQueue } from './evaluate';
import { T0, agentFacts, config, item, turn, world } from './queueTestKit';

const armedAll = () => true;
const plan = (
  items: ReturnType<typeof item>[],
  w = world(),
  c = config(),
  opts: { armed?: (id: string) => boolean; running?: boolean } = {},
) => planQueue(items, c, w, opts.armed ?? armedAll, opts.running ?? false);

describe('the default: start when the agent is idle', () => {
  it('starts the first item when the agent is idle', () => {
    const a = item();
    const b = item();
    const p = plan([b, a].sort((x, y) => x.order - y.order));
    expect(p.start).toBe(a.id);
    expect(p.items.find((i) => i.id === b.id)).toMatchObject({
      status: 'queued',
      reason: 'Behind 1 item',
    });
  });

  it('waits while the agent is busy, with the reason in words', () => {
    const a = item();
    const p = plan([a], world({ agent: { busy: true } }));
    expect(p.start).toBeNull();
    expect(p.items[0]).toMatchObject({ status: 'queued', reason: 'Waiting for Scout to finish' });
  });

  it('starts nothing while one of its own items runs', () => {
    const a = item();
    expect(plan([a], world(), config(), { running: true }).start).toBeNull();
  });

  it('never starts for a terminal session or a missing agent', () => {
    const a = item();
    expect(plan([a], world({ agent: { external: true } })).start).toBeNull();
    expect(plan([a], world({ agent: { exists: false } })).start).toBeNull();
  });

  it('waits when the folder is blocked (a rewind), without losing the item', () => {
    const p = plan([item()], world({ blocked: 'A rewind is running in this folder.' }));
    expect(p.start).toBeNull();
    expect(p.items[0]).toMatchObject({
      status: 'waiting',
      reason: 'A rewind is running in this folder.',
    });
  });

  it('puts pinned items first and an immediate item before them', () => {
    const plain = item({ order: 1 });
    const pinned = item({ order: 5, pinned: true });
    const now = item({ order: 9, immediate: true });
    expect(plan([plain, pinned, now]).start).toBe(now.id);
    expect(plan([plain, pinned]).start).toBe(pinned.id);
  });
});

describe('the previous turn condition', () => {
  const failedLast = world({ agent: { last: turn({ outcome: 'error' }) } });
  const okLast = world({ agent: { last: turn({ outcome: 'done' }) } });

  it('only if it succeeded: met after done, unmet after error, denied or stopped', () => {
    const a = item({ conditions: { prev: 'succeeded' } });
    expect(plan([a], okLast).start).toBe(a.id);
    expect(plan([a], failedLast).start).toBeNull();
    for (const outcome of ['denied', 'stopped'] as const) {
      expect(plan([a], world({ agent: { last: turn({ outcome }) } })).over).toHaveLength(1);
    }
  });

  it('only if it succeeded: nothing known is not a failure', () => {
    const a = item({ conditions: { prev: 'succeeded' } });
    expect(plan([a], world()).start).toBe(a.id);
  });

  it('only if tests passed: needs a done turn with a passing test run', () => {
    const a = item({ conditions: { prev: 'tests-passed' } });
    expect(plan([a], world({ agent: { last: turn({ tests: 'passed' }) } })).start).toBe(a.id);
    const failedTests = plan([a], world({ agent: { last: turn({ tests: 'failed' }) } }));
    expect(failedTests.over[0]?.reason).toBe('Skipped: tests failed');
    const noTests = plan([a], world({ agent: { last: turn({ tests: null }) } }));
    expect(noTests.over[0]?.reason).toBe('Skipped: no tests ran in the last turn');
    expect(plan([a], world()).over[0]?.reason).toBe('Skipped: no tests ran in the last turn');
    const errored = plan(
      [a],
      world({ agent: { last: turn({ outcome: 'error', tests: 'passed' }) } }),
    );
    expect(errored.over[0]?.reason).toBe('Skipped: last turn failed');
  });

  it('only if it failed: an error, a refusal or a failed test run is a failure; a clean turn is not', () => {
    const a = item({ conditions: { prev: 'failed' } });
    expect(plan([a], failedLast).start).toBe(a.id);
    expect(plan([a], world({ agent: { last: turn({ outcome: 'denied' }) } })).start).toBe(a.id);
    expect(plan([a], world({ agent: { last: turn({ tests: 'failed' }) } })).start).toBe(a.id);
    expect(plan([a], okLast).over[0]?.reason).toBe('Skipped: last turn did not fail');
    expect(plan([a], world()).over).toHaveLength(1);
    expect(catchesFailure(a)).toBe(true);
    expect(catchesFailure(item())).toBe(false);
  });
});

describe('what happens when a condition fails', () => {
  const failed = world({ agent: { last: turn({ outcome: 'error' }) } });

  it('skip: the item is over and the next one is looked at with the same facts', () => {
    const a = item({ conditions: { prev: 'succeeded' }, onFail: 'skip' });
    const b = item({ conditions: { prev: 'succeeded' }, onFail: 'skip' });
    const c = item();
    const p = plan([a, b, c], failed);
    expect(p.over.map((o) => o.id)).toEqual([a.id, b.id]);
    expect(p.over[0]).toMatchObject({ status: 'skipped', reason: 'Skipped: last turn failed' });
    expect(p.start).toBe(c.id);
  });

  it('pause: the queue is told to pause and nothing starts', () => {
    const a = item({ conditions: { prev: 'succeeded' }, onFail: 'pause' });
    const b = item();
    const p = plan([a, b], failed);
    expect(p.start).toBeNull();
    expect(p.pause).toEqual({ reason: 'condition', note: 'Last turn failed' });
    expect(p.items.find((i) => i.id === a.id)).toMatchObject({
      status: 'paused',
      reason: 'Paused: last turn failed',
    });
    expect(p.over).toHaveLength(0);
  });

  it('wait: the item stays at the front and holds the line', () => {
    const a = item({ conditions: { prev: 'succeeded' }, onFail: 'wait' });
    const b = item();
    const p = plan([a, b], failed);
    expect(p.start).toBeNull();
    expect(p.items.find((i) => i.id === a.id)).toMatchObject({
      status: 'waiting',
      reason: 'Waiting: last turn failed',
    });
    expect(p.items.find((i) => i.id === b.id)?.status).toBe('queued');
  });

  it('with no choice of its own an item follows the queue default', () => {
    const a = item({ conditions: { prev: 'succeeded' } });
    expect(plan([a], failed, config({ onFail: 'skip' })).over).toHaveLength(1);
    expect(plan([a], failed, config({ onFail: 'pause' })).pause).not.toBeNull();
    expect(plan([a], failed, config({ onFail: 'wait' })).items[0]?.status).toBe('waiting');
  });

  it('an item that overrides the default wins over it', () => {
    const a = item({ conditions: { prev: 'succeeded' }, onFail: 'wait' });
    expect(plan([a], failed, config({ onFail: 'skip' })).over).toHaveLength(0);
  });
});

describe('after another agent finishes', () => {
  const mika = agentFacts({ name: 'Mika', busy: true, currentTurnId: 'm1' });

  it('waits for the turn it is bound to, then starts', () => {
    const a = item({
      conditions: { after: { agentId: 'mika', requireOk: false } },
      after: { turnId: 'm1', ended: null },
    });
    const waiting = plan([a], world({ others: { mika } }));
    expect(waiting.start).toBeNull();
    expect(waiting.items[0]?.reason).toBe('Waiting for Mika to finish');
    const done = { ...a, after: { turnId: 'm1', ended: turn({ turnId: 'm1', outcome: 'done' }) } };
    expect(plan([done], world({ others: { mika: { ...mika, busy: false } } })).start).toBe(a.id);
  });

  it('with no turn yet it waits for that agent’s next turn', () => {
    const a = item({ conditions: { after: { agentId: 'mika', requireOk: false } } });
    const p = plan([a], world({ others: { mika: { ...mika, busy: false } } }));
    expect(p.items[0]?.reason).toBe("Waiting for Mika's next turn");
  });

  it('only if that turn ended OK: an error is unmet and follows on-fail', () => {
    const base = {
      conditions: { after: { agentId: 'mika', requireOk: true } },
      after: { turnId: 'm1', ended: turn({ turnId: 'm1', outcome: 'error' }) },
    };
    const skipped = item({ ...base, onFail: 'skip' });
    expect(plan([skipped], world({ others: { mika } })).over[0]?.reason).toBe(
      "Skipped: Mika's turn did not end OK",
    );
    const lax = item({
      conditions: { after: { agentId: 'mika', requireOk: false } },
      after: base.after,
    });
    expect(plan([lax], world({ others: { mika } })).start).toBe(lax.id);
  });

  it('is unmet when the other agent is gone (and nothing was recorded)', () => {
    const a = item({
      conditions: { after: { agentId: 'mika', requireOk: false } },
      after: { turnId: 'm1', ended: null },
      onFail: 'skip',
    });
    expect(plan([a], world()).over[0]?.reason).toBe('Skipped: the agent it waits for is gone');
  });
});

describe('time: schedule, hours and presence', () => {
  it('a scheduled item that is not due is passed over and does not hold the line', () => {
    const later = item({ conditions: { notBefore: T0 + 3_600_000 }, order: 1 });
    const plain = item({ order: 2 });
    const p = plan([later, plain]);
    expect(p.start).toBe(plain.id);
    expect(p.items.find((i) => i.id === later.id)).toMatchObject({
      status: 'scheduled',
      reason: 'Starts at 13:00',
      startsAt: T0 + 3_600_000,
    });
  });

  it('a scheduled item starts once its time has come', () => {
    const a = item({ conditions: { notBefore: T0 - 1 } });
    expect(plan([a]).start).toBe(a.id);
  });

  it('only while present: waits (by default) until the owner is back, or skips if asked', () => {
    const a = item({ conditions: { presence: true } });
    const away = world({ present: false });
    expect(plan([a], away).items[0]).toMatchObject({
      status: 'waiting',
      reason: 'Waiting until you are back at your computer',
    });
    expect(plan([a], world({ present: true })).start).toBe(a.id);
    const skip = item({ conditions: { presence: true }, onFail: 'skip' });
    expect(plan([skip], away).over[0]?.status).toBe('skipped');
  });

  it('outside quiet hours: uses the owner’s quiet hours, and does nothing when they are off', () => {
    const a = item({ conditions: { hours: 'outside-quiet' } });
    const night = new Date(2026, 10, 23, 23, 30).getTime();
    const quiet = { enabled: true, start: 22, end: 7 };
    expect(plan([a], world({ now: night, quiet })).start).toBeNull();
    expect(plan([a], world({ now: night, quiet })).items[0]?.reason).toBe(
      'Waiting for quiet hours to end',
    );
    expect(plan([a], world({ now: T0, quiet })).start).toBe(a.id);
    expect(plan([a], world({ now: night, quiet: { ...quiet, enabled: false } })).start).toBe(a.id);
  });

  it('within working hours: a window that may wrap past midnight', () => {
    const work = item({ conditions: { hours: { start: 9, end: 18 } } });
    expect(plan([work], world({ now: T0 })).start).toBe(work.id);
    const evening = new Date(2026, 10, 23, 20, 0).getTime();
    expect(plan([work], world({ now: evening })).items[0]?.reason).toBe(
      'Waiting for 9:00 to 18:00',
    );
    const night = item({ conditions: { hours: { start: 22, end: 6 } } });
    expect(plan([night], world({ now: new Date(2026, 10, 23, 23, 0).getTime() })).start).toBe(
      night.id,
    );
    expect(plan([night], world({ now: T0 })).start).toBeNull();
  });

  it('every condition must hold: one that fails blocks the item', () => {
    const a = item({ conditions: { presence: true, prev: 'succeeded' } });
    expect(plan([a], world({ present: false })).start).toBeNull();
    expect(
      plan([a], world({ present: true, agent: { last: turn({ outcome: 'error' }) } })).start,
    ).toBeNull();
    expect(plan([a], world({ present: true, agent: { last: turn() } })).start).toBe(a.id);
  });
});

describe('expiry', () => {
  it('expires after N minutes from when it was queued', () => {
    const a = item({ createdAt: T0 - 31 * 60_000, limits: { expireAfterMs: 30 * 60_000 } });
    const p = plan([a], world({ agent: { busy: true } }));
    expect(p.over[0]).toMatchObject({ status: 'expired', reason: 'Expired after 30 min' });
  });

  it('counts from the scheduled time when that is later', () => {
    const a = item({
      createdAt: T0 - 3_600_000,
      conditions: { notBefore: T0 + 60_000 },
      limits: { expireAfterMs: 10 * 60_000 },
    });
    expect(plan([a]).over).toHaveLength(0);
    expect(plan([a], world({ now: T0 + 11 * 60_000 })).over[0]?.status).toBe('expired');
  });

  it('expires by a time, and the earlier of the two wins', () => {
    const a = item({ limits: { expireAt: T0 - 1, expireAfterMs: 3_600_000 } });
    expect(plan([a]).over[0]).toMatchObject({ status: 'expired', reason: 'Expired at 11:59' });
  });

  it('applies even to items behind the front and while the queue is paused', () => {
    const a = item({ order: 1 });
    const b = item({ order: 2, createdAt: T0 - 120_000, limits: { expireAfterMs: 60_000 } });
    const p = plan([a, b], world(), config({ paused: true, pauseReason: 'owner' }));
    expect(p.over.map((o) => o.id)).toEqual([b.id]);
    expect(p.start).toBeNull();
  });

  it('never expires an item that has no limit', () => {
    const a = item({ createdAt: T0 - 10 * 86_400_000 });
    expect(plan([a]).over).toHaveLength(0);
  });
});

describe('pause, authority, the gap and the day’s cap', () => {
  it('a paused queue starts nothing and says why in one calm line', () => {
    const a = item();
    const p = plan([a], world(), config({ paused: true, pauseReason: 'restart' }));
    expect(p.start).toBeNull();
    expect(p.items[0]).toMatchObject({
      status: 'paused',
      reason: 'Paused after a restart. Resume to continue.',
    });
    const stopped = plan([a], world(), config({ paused: true, pauseReason: 'stopped' }));
    expect(stopped.items[0]?.reason).toBe('Paused because you stopped Scout.');
  });

  it('an item that holds no ticket never starts, even in a running queue', () => {
    const a = item();
    const p = plan([a], world(), config(), { armed: () => false });
    expect(p.start).toBeNull();
    expect(p.items[0]).toMatchObject({ status: 'paused', reason: 'Needs your click to resume.' });
  });

  it('Run now and Stop and send now ignore the pause, the gap and the cap, but not a busy agent', () => {
    const a = item({ immediate: true });
    const paused = config({ paused: true, pauseReason: 'owner', gapMs: 30_000 });
    const w = world({ gapLeftMs: 20_000, startedToday: 60 });
    expect(plan([a], w, paused).start).toBe(a.id);
    expect(plan([a], world({ agent: { busy: true } }), paused).start).toBeNull();
  });

  it('the gap holds the next item and says when it starts', () => {
    const a = item();
    const p = plan([a], world({ gapLeftMs: 12_000 }), config({ gapMs: 30_000 }));
    expect(p.start).toBeNull();
    expect(p.items[0]).toMatchObject({
      status: 'waiting',
      reason: 'Waiting 30 s between items',
      startsAt: T0 + 12_000,
    });
  });

  it('the day’s cap pauses the queue instead of starting another', () => {
    const p = plan([item()], world({ startedToday: 60, dailyCap: 60 }));
    expect(p.start).toBeNull();
    expect(p.pause).toEqual({ reason: 'daily-cap', note: null });
  });
});

describe('nextDueAt', () => {
  it('is the earliest of a schedule, an expiry and the end of the gap', () => {
    const a = item({ conditions: { notBefore: T0 + 5000 }, limits: { expireAt: T0 + 9000 } });
    const b = item({ limits: { expireAt: T0 + 2000 } });
    expect(nextDueAt([a, b], { now: T0, gapLeftMs: 0 })).toBe(T0 + 2000);
    expect(nextDueAt([a], { now: T0, gapLeftMs: 1000 })).toBe(T0 + 1000);
    expect(nextDueAt([item()], { now: T0, gapLeftMs: 0 })).toBeNull();
  });
});
