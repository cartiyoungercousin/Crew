import { describe, expect, it } from 'vitest';
import { CURSOR_FEED_HZ, type OverlayCursor, type Point } from '@shared/overlay';
import { CursorFeed } from './cursorFeed';

function setup() {
  const sent: { key: number; cursor: OverlayCursor | null }[] = [];
  let cursor: Point = { x: 300, y: 1000 };
  let idle: number | null = 4.7;
  let tick: (() => void) | null = null;
  let intervalMs = 0;
  let timersStarted = 0;
  const feed = new CursorFeed({
    getCursor: () => cursor,
    getTargets: () => [
      { key: 1, bounds: { x: 100, y: 0, width: 1000, height: 1040 } },
      { key: 2, bounds: { x: 3000, y: 0, width: 1000, height: 1040 } },
    ],
    getIdle: () => idle,
    deliver: (key, c) => sent.push({ key, cursor: c }),
    setInterval: (fn, ms) => {
      timersStarted++;
      tick = fn;
      intervalMs = ms;
      return 1;
    },
    clearInterval: () => {
      tick = null;
    },
  });
  return {
    feed,
    sent,
    move: (p: Point) => {
      cursor = p;
    },
    setIdle: (v: number | null) => {
      idle = v;
    },
    fire: () => tick?.(),
    get running() {
      return tick !== null;
    },
    get intervalMs() {
      return intervalMs;
    },
    get timersStarted() {
      return timersStarted;
    },
  };
}

describe('CursorFeed', () => {
  it('has no timer at all until desk mode is visible', () => {
    const t = setup();
    expect(t.running).toBe(false);
    t.feed.setVisible(true);
    expect(t.running).toBe(true);
    expect(t.timersStarted).toBe(1);
  });

  it('polls at 15 Hz', () => {
    const t = setup();
    t.feed.setVisible(true);
    expect(CURSOR_FEED_HZ).toBe(15);
    expect(t.intervalMs).toBe(Math.round(1000 / CURSOR_FEED_HZ));
  });

  it('sends the cursor relative to each overlay window with the whole-second idle time, first at once, then only on change', () => {
    const t = setup();
    t.feed.setVisible(true);
    // window 1 is where the cursor is; window 2 (another display) is told once that it is away
    expect(t.sent).toEqual([
      { key: 1, cursor: { x: 200, y: 1000, idle: 4 } },
      { key: 2, cursor: null },
    ]);
    t.fire();
    t.fire();
    expect(t.sent).toHaveLength(2);
    t.move({ x: 700, y: 900 });
    t.fire();
    expect(t.sent.at(-1)).toEqual({ key: 1, cursor: { x: 600, y: 900, idle: 4 } });
    expect(t.sent).toHaveLength(3);
    t.setIdle(6.2);
    t.fire();
    expect(t.sent.at(-1)).toEqual({ key: 1, cursor: { x: 600, y: 900, idle: 6 } });
  });

  it('moves the pointer between displays: the new one gets it, the old one is told it left', () => {
    const t = setup();
    t.feed.setVisible(true);
    t.sent.length = 0;
    t.move({ x: 3300, y: 500 });
    t.fire();
    expect(t.sent).toEqual([
      { key: 1, cursor: null },
      { key: 2, cursor: { x: 300, y: 500, idle: 4 } },
    ]);
  });

  it('stops when desk mode is hidden and picks up again when it is shown', () => {
    const t = setup();
    t.feed.setVisible(true);
    expect(t.running).toBe(true);
    t.feed.setVisible(false);
    expect(t.running).toBe(false);
    t.feed.setVisible(true);
    expect(t.running).toBe(true);
  });

  it('drops to no timer at all while the screen is locked, and picks the cursor up again on unlock', () => {
    const t = setup();
    t.feed.setVisible(true);
    expect(t.running).toBe(true);
    t.feed.setLocked(true);
    expect(t.running).toBe(false);
    const before = t.sent.length;
    t.fire();
    expect(t.sent).toHaveLength(before);
    t.feed.setVisible(false); // desk mode hidden while locked
    t.feed.setLocked(false);
    expect(t.running).toBe(false);
    t.feed.setVisible(true);
    t.feed.setLocked(true);
    t.feed.setLocked(false);
    expect(t.running).toBe(true);
    expect(t.sent.length).toBeGreaterThan(before); // the first position goes out at once again
  });

  it('never sends after it stopped, and dispose clears the timer', () => {
    const t = setup();
    t.feed.setVisible(true);
    const before = t.sent.length;
    t.feed.dispose();
    t.fire();
    expect(t.running).toBe(false);
    expect(t.sent).toHaveLength(before);
  });
});
