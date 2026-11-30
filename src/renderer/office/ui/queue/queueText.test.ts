import { describe, expect, it } from 'vitest';
import { makeItem } from '@shared/queue/model';
import type { QueueItemView } from '@shared/queue/types';
import {
  composerMode,
  countdownTarget,
  defaultOptions,
  fromLocalInput,
  isDefaultOptions,
  keyboardMoveTarget,
  lastEditable,
  summaryOf,
  toLocalInput,
} from './queueText';

const NOW = new Date(2026, 10, 23, 12, 0, 0).getTime();

const view = (over: Partial<QueueItemView> = {}): QueueItemView => ({
  ...makeItem({ id: 'x', agentId: 'a', text: 'hi', now: NOW, order: 1, options: defaultOptions() }),
  armed: true,
  startsAt: null,
  expiresAt: null,
  afterName: null,
  ...over,
});

describe('the composer', () => {
  it('sends when the agent is idle and nothing waits, and queues otherwise', () => {
    expect(composerMode(false, 0)).toBe('send');
    expect(composerMode(true, 0)).toBe('queue');
    expect(composerMode(false, 2)).toBe('queue');
    expect(composerMode(true, 3)).toBe('queue');
  });

  it('the up arrow picks the message queued last, and only one that can still change', () => {
    expect(lastEditable([])).toBeNull();
    const a = view({ id: 'a', createdAt: 100, status: 'queued' });
    const b = view({ id: 'b', createdAt: 200, status: 'waiting' });
    const done = view({ id: 'c', createdAt: 300, status: 'done' });
    const running = view({ id: 'd', createdAt: 400, status: 'running' });
    expect(lastEditable([a, b, done, running])?.id).toBe('b');
    expect(lastEditable([done, running])).toBeNull();
  });
});

describe('options', () => {
  it('knows the plain defaults, and says in words what is set', () => {
    expect(isDefaultOptions(defaultOptions())).toBe(true);
    const o = defaultOptions();
    o.conditions = {
      prev: 'tests-passed',
      after: { agentId: 'm', requireOk: true },
      notBefore: NOW + 30 * 60_000,
      presence: true,
      hours: { start: 9, end: 18 },
    };
    o.limits = { expireAfterMs: 30 * 60_000, expireAt: null, maxTurnMs: 10 * 60_000 };
    o.onFail = 'skip';
    expect(isDefaultOptions(o)).toBe(false);
    expect(summaryOf(o, (id) => (id === 'm' ? 'Mika' : null), NOW)).toEqual([
      'after Mika (if OK)',
      'only if tests passed',
      'from 12:30',
      'while you are here',
      '9:00 to 18:00',
      'expires after 30 min',
      'stops after 10 min',
      'skips if unmet',
    ]);
  });

  it('converts the date-time field to a moment and back (local time), and ignores junk', () => {
    expect(fromLocalInput(toLocalInput(NOW))).toBe(NOW);
    expect(toLocalInput(null)).toBe('');
    expect(fromLocalInput('')).toBeNull();
    expect(fromLocalInput('tomorrow')).toBeNull();
  });
});

describe('the countdown on a row', () => {
  it('counts to a start for a scheduled or held item, else to an expiry, else nothing', () => {
    expect(countdownTarget(view({ status: 'scheduled', startsAt: 5, expiresAt: 9 }))).toEqual({
      label: 'starts',
      at: 5,
    });
    expect(countdownTarget(view({ status: 'queued', startsAt: null, expiresAt: 9 }))).toEqual({
      label: 'expires',
      at: 9,
    });
    expect(countdownTarget(view())).toBeNull();
  });
});

describe('keyboardMoveTarget (Alt+arrows on a waiting row)', () => {
  // the list shows [running, A, B, C]: B is row 2 but waiting place 1
  it('moves by places among the waiting messages, not rows of the whole list', () => {
    expect(keyboardMoveTarget(1, 3, true)).toBe(0);
    expect(keyboardMoveTarget(0, 3, false)).toBe(1);
    expect(keyboardMoveTarget(1, 3, false)).toBe(2);
  });

  it('stops at both ends of the waiting messages', () => {
    expect(keyboardMoveTarget(0, 3, true)).toBeNull();
    expect(keyboardMoveTarget(2, 3, false)).toBeNull();
  });

  it('never moves a running or finished row', () => {
    expect(keyboardMoveTarget(-1, 3, false)).toBeNull();
  });
});
