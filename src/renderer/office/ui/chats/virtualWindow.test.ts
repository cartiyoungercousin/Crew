import { describe, expect, it, vi } from 'vitest';
import { createCoalescer, type Timers } from './throttle';
import { virtualWindow } from './virtualWindow';

const fixed = (h: number) => () => h;

describe('virtualWindow: only the rows near the visible part are drawn', () => {
  it('draws nothing for an empty list', () => {
    expect(virtualWindow({ count: 0, heightOf: fixed(50), scrollTop: 0, viewport: 300 })).toEqual({
      start: 0,
      end: 0,
      before: 0,
      after: 0,
      total: 0,
    });
  });

  it('draws the top rows plus the overscan, and a spacer for the rest', () => {
    const w = virtualWindow({
      count: 1000,
      heightOf: fixed(50),
      scrollTop: 0,
      viewport: 300,
      overscan: 100,
    });
    expect(w.start).toBe(0);
    expect(w.before).toBe(0);
    expect(w.end).toBe(8);
    expect(w.total).toBe(50_000);
    expect(w.after).toBe(50_000 - 8 * 50);
  });

  it('draws the middle of a long list with spacers on both sides that add up to the whole', () => {
    const w = virtualWindow({
      count: 1000,
      heightOf: fixed(50),
      scrollTop: 20_000,
      viewport: 400,
      overscan: 100,
    });
    expect(w.start).toBe(398);
    expect(w.end).toBe(410);
    expect(w.before).toBe(398 * 50);
    expect(w.before + (w.end - w.start) * 50 + w.after).toBe(w.total);
    expect(w.end - w.start).toBeLessThan(40);
  });

  it('draws the tail when scrolled to the bottom', () => {
    const w = virtualWindow({
      count: 100,
      heightOf: fixed(40),
      scrollTop: 4000 - 300,
      viewport: 300,
      overscan: 80,
    });
    expect(w.end).toBe(100);
    expect(w.after).toBe(0);
    expect(w.start).toBeGreaterThan(85);
  });

  it('uses each row its own height', () => {
    const heights = [10, 200, 10, 10, 500, 10];
    const w = virtualWindow({
      count: 6,
      heightOf: (i) => heights[i]!,
      scrollTop: 215,
      viewport: 20,
      overscan: 0,
    });
    expect(w.start).toBe(2);
    expect(w.before).toBe(210);
    expect(w.total).toBe(740);
    expect(w.before + heights.slice(w.start, w.end).reduce((a, b) => a + b, 0) + w.after).toBe(740);
  });

  it('shows the last row when the list shrank under the scroll position', () => {
    const w = virtualWindow({
      count: 3,
      heightOf: fixed(50),
      scrollTop: 9999,
      viewport: 100,
      overscan: 0,
    });
    expect(w.start).toBe(2);
    expect(w.end).toBe(3);
    expect(w.before).toBe(100);
  });
});

function fakeTimers() {
  let now = 0;
  const pending: { at: number; fn: () => void; id: number }[] = [];
  let next = 1;
  const timers: Timers = {
    now: () => now,
    setTimeout: (fn, ms) => {
      const id = next++;
      pending.push({ at: now + ms, fn, id });
      return id;
    },
    clearTimeout: (handle) => {
      const i = pending.findIndex((p) => p.id === handle);
      if (i >= 0) pending.splice(i, 1);
    },
  };
  const advance = (ms: number) => {
    const end = now + ms;
    for (;;) {
      pending.sort((a, b) => a.at - b.at);
      const due = pending[0];
      if (!due || due.at > end) break;
      pending.shift();
      now = due.at;
      due.fn();
    }
    now = end;
  };
  return { timers, advance };
}

describe('createCoalescer: a streaming tile redraws a few times a second, not per token', () => {
  it('fires the first change at once and folds a burst into one more call at the end of the interval', () => {
    const t = fakeTimers();
    const fire = vi.fn();
    const c = createCoalescer(fire, 150, t.timers);
    c.poke();
    expect(fire).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 50; i++) {
      t.advance(2);
      c.poke();
    }
    expect(fire).toHaveBeenCalledTimes(1);
    t.advance(60);
    expect(fire).toHaveBeenCalledTimes(2);
    t.advance(1000);
    expect(fire).toHaveBeenCalledTimes(2); // nothing changed since: nothing more
  });

  it('never loses the last change of a burst', () => {
    const t = fakeTimers();
    const fire = vi.fn();
    const c = createCoalescer(fire, 100, t.timers);
    c.poke();
    t.advance(10);
    c.poke();
    expect(fire).toHaveBeenCalledTimes(1);
    t.advance(100);
    expect(fire).toHaveBeenCalledTimes(2);
  });

  it('holds changes while paused (a tile out of view) and draws once when it comes back', () => {
    const t = fakeTimers();
    const fire = vi.fn();
    const c = createCoalescer(fire, 100, t.timers);
    c.setPaused(true);
    for (let i = 0; i < 20; i++) {
      c.poke();
      t.advance(30);
    }
    expect(fire).not.toHaveBeenCalled();
    c.setPaused(false);
    expect(fire).toHaveBeenCalledTimes(1);
  });

  it('stops for good when cancelled', () => {
    const t = fakeTimers();
    const fire = vi.fn();
    const c = createCoalescer(fire, 100, t.timers);
    c.poke();
    c.poke();
    c.cancel();
    t.advance(1000);
    expect(fire).toHaveBeenCalledTimes(1);
  });
});
