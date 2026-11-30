import { describe, expect, it } from 'vitest';
import {
  deadlineOf,
  expiredByDuration,
  makeItem,
  moveItem,
  nextOrder,
  orderItems,
  previewText,
} from './model';
import { clockText, countdownText, durationText } from './text';
import {
  parseConditions,
  parseConfigPatch,
  parseLimits,
  parseOptions,
  parseQueueText,
} from './validate';
import { MAX_EXPIRE_MS, MAX_SCHEDULE_AHEAD_MS } from './types';
import { T0, item } from './queueTestKit';

describe('order', () => {
  it('sorts an immediate item first, then pinned, then by place', () => {
    const a = item({ order: 1 });
    const b = item({ order: 2, pinned: true });
    const c = item({ order: 3, immediate: true });
    const d = item({ order: 4, pinned: true });
    expect(orderItems([a, b, c, d]).map((i) => i.id)).toEqual([c.id, b.id, d.id, a.id]);
  });

  it('puts new items at the end', () => {
    expect(nextOrder([])).toBe(1);
    expect(nextOrder([item({ order: 4 }), item({ order: 9 })])).toBe(10);
  });

  it('moves an item to an index and renumbers only what changed', () => {
    const [a, b, c] = [item({ order: 1 }), item({ order: 2 }), item({ order: 3 })];
    const changes = moveItem([a, b, c], c.id, 0)!;
    expect(Object.fromEntries(changes)).toEqual({ [c.id]: 1, [a.id]: 2, [b.id]: 3 });
    expect(moveItem([a, b, c], a.id, 0)).toBeNull(); // already there
    expect(moveItem([a, b, c], 'nope', 0)).toBeNull();
    expect([...moveItem([a, b, c], a.id, 99)!.entries()].find(([id]) => id === a.id)?.[1]).toBe(3);
  });

  it('keeps pinned items in front: an unpinned item cannot go above them, a pinned one cannot go below', () => {
    const p = item({ order: 5, pinned: true });
    const a = item({ order: 1 });
    const b = item({ order: 2 });
    const toFront = moveItem([p, a, b], b.id, 0)!;
    expect(toFront.get(a.id)).toBe(3);
    expect(toFront.has(b.id)).toBe(false); // b's place number is already 2
    const pinnedDown = moveItem([p, a, b], p.id, 2);
    expect(pinnedDown).toBeNull();
  });
});

describe('the expiry time', () => {
  it('counts from the creation time, or the scheduled time if later; the earlier of the two limits wins', () => {
    const base = item({ createdAt: T0 });
    expect(deadlineOf(base)).toBeNull();
    const rel = item({ createdAt: T0, limits: { expireAfterMs: 60_000 } });
    expect(deadlineOf(rel)).toBe(T0 + 60_000);
    expect(expiredByDuration(rel)).toBe(true);
    const sched = item({
      createdAt: T0,
      conditions: { notBefore: T0 + 600_000 },
      limits: { expireAfterMs: 60_000 },
    });
    expect(deadlineOf(sched)).toBe(T0 + 660_000);
    const both = item({ createdAt: T0, limits: { expireAfterMs: 120_000, expireAt: T0 + 60_000 } });
    expect(deadlineOf(both)).toBe(T0 + 60_000);
    expect(expiredByDuration(both)).toBe(false);
  });
});

describe('making an item', () => {
  it('trims the text, starts queued and not immediate, with the options it was given', () => {
    const made = makeItem({
      id: 'x',
      agentId: 'a',
      text: '  hello  ',
      now: T0,
      order: 1,
      options: {
        conditions: { prev: 'failed', after: null, notBefore: null, presence: true, hours: 'any' },
        limits: { expireAfterMs: null, expireAt: null, maxTurnMs: 1000 },
        onFail: 'pause',
      },
    });
    expect(made).toMatchObject({
      text: 'hello',
      status: 'queued',
      immediate: false,
      pinned: false,
      onFail: 'pause',
      startedAt: null,
      ranMs: 0,
    });
    expect(made.conditions.prev).toBe('failed');
    expect(made.limits.maxTurnMs).toBe(1000);
  });

  it('previews long text on one line', () => {
    expect(previewText('a\n  b\n c')).toBe('a b c');
    expect(previewText('x'.repeat(200), 20)).toHaveLength(20);
    expect(previewText('x'.repeat(200), 20).endsWith('…')).toBe(true);
  });

  it('previews a message with attached files as its words and "+2 files", never the trailer', () => {
    const text = 'read these\n\nAttached files:\n- a/b.png (4.1 KB)\n- notes.md (21 B)';
    expect(previewText(text)).toBe('read these +2 files');
    expect(previewText('Attached files:\n- notes.md (21 B)')).toBe('notes.md +1 file');
    expect(
      previewText(`${'w'.repeat(100)}\n\nAttached files:\n- notes.md (21 B)`, 30),
    ).toHaveLength(30);
  });
});

describe('words and times', () => {
  it('writes durations the way the owner chose them', () => {
    expect(durationText(30_000)).toBe('30 s');
    expect(durationText(5 * 60_000)).toBe('5 min');
    expect(durationText(90 * 60_000)).toBe('1 h 30 min');
    expect(durationText(2 * 3_600_000)).toBe('2 h');
  });

  it('writes a moment as a clock time, tomorrow or a date', () => {
    expect(clockText(T0 + 30 * 60_000, T0)).toBe('12:30');
    expect(clockText(T0 + 24 * 3_600_000, T0)).toBe('tomorrow 12:00');
    expect(clockText(T0 + 3 * 24 * 3_600_000, T0)).toBe('Thu 12:00');
    expect(clockText(T0 + 20 * 24 * 3_600_000, T0)).toBe('13 Dec, 12:00');
  });

  it('counts down, never below zero', () => {
    expect(countdownText(12_300)).toBe('13 s');
    expect(countdownText(250_000)).toBe('4:10');
    expect(countdownText(3_725_000)).toBe('1:02:05');
    expect(countdownText(-5)).toBe('0 s');
  });
});

describe('reading what a window sent', () => {
  it('accepts the defaults and refuses junk', () => {
    expect(parseOptions(undefined, T0)).toMatchObject({ ok: true });
    expect(parseOptions('x', T0)).toMatchObject({ ok: false });
    expect(parseQueueText('  hi ')).toEqual({ ok: true, value: 'hi' });
    expect(parseQueueText(5)).toMatchObject({ ok: false });
    expect(parseQueueText('   ')).toMatchObject({ ok: false });
  });

  it('checks every condition field', () => {
    expect(parseConditions({ prev: 'nonsense' }, T0)).toMatchObject({ ok: false });
    expect(parseConditions({ hours: { start: 25, end: 3 } }, T0)).toMatchObject({ ok: false });
    expect(parseConditions({ hours: 'outside-quiet', presence: true }, T0)).toMatchObject({
      ok: true,
      value: { hours: 'outside-quiet', presence: true },
    });
    expect(parseConditions({ after: { agentId: '' } }, T0)).toMatchObject({ ok: false });
    expect(parseConditions({ notBefore: T0 + MAX_SCHEDULE_AHEAD_MS + 1 }, T0)).toMatchObject({
      ok: false,
    });
    expect(parseConditions({ notBefore: 'soon' }, T0)).toMatchObject({ ok: false });
    // a time that has just passed means "now"
    expect(parseConditions({ notBefore: T0 - 1000 }, T0)).toMatchObject({
      ok: true,
      value: { notBefore: null },
    });
  });

  it('bounds the limits', () => {
    expect(parseLimits({ expireAfterMs: 5 }, T0)).toMatchObject({ ok: false });
    expect(parseLimits({ expireAfterMs: MAX_EXPIRE_MS + 1 }, T0)).toMatchObject({ ok: false });
    expect(parseLimits({ maxTurnMs: 60_000 }, T0)).toMatchObject({
      ok: true,
      value: { maxTurnMs: 60_000 },
    });
    expect(parseLimits({ expireAt: T0 - 5 }, T0)).toMatchObject({ ok: false });
  });

  it('reads the queue-wide choices key by key', () => {
    expect(parseConfigPatch({ stopOnFailure: false, gapMs: 30_000 })).toEqual({
      ok: true,
      value: { stopOnFailure: false, gapMs: 30_000 },
    });
    expect(parseConfigPatch({ onFail: 'explode' })).toMatchObject({ ok: false });
    expect(parseConfigPatch({ gapMs: 99_999_999 })).toMatchObject({ ok: false });
    expect(parseConfigPatch(null)).toMatchObject({ ok: false });
  });
});
