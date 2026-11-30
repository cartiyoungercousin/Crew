import { describe, expect, it } from 'vitest';
import { declutter, hideOverlapping, labelPriority, type LabelBox } from './declutter';

const box = (id: string, x: number, y: number, priority = 10, w = 100, h = 28): LabelBox => ({
  id,
  x,
  y,
  w,
  h,
  priority,
});

function overlapFree(boxes: LabelBox[], gap = 0): boolean {
  const nudges = declutter(boxes);
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i] as LabelBox;
      const b = boxes[j] as LabelBox;
      const ya = a.y + (nudges.get(a.id)?.dy ?? 0);
      const yb = b.y + (nudges.get(b.id)?.dy ?? 0);
      const hit =
        a.x < b.x + b.w + gap &&
        b.x < a.x + a.w + gap &&
        ya < yb + b.h + gap &&
        yb < ya + a.h + gap;
      if (hit) return false;
    }
  }
  return true;
}

describe('declutter', () => {
  it('leaves non-overlapping labels alone', () => {
    const n = declutter([box('a', 0, 0), box('b', 200, 0), box('c', 0, 100)]);
    for (const nudge of n.values()) expect(nudge).toEqual({ dx: 0, dy: 0, leader: false });
  });

  it('separates two labels that overlap', () => {
    expect(overlapFree([box('a', 100, 100), box('b', 110, 108)])).toBe(true);
  });

  it('never moves the more important label', () => {
    const n = declutter([box('quiet', 100, 100, 10), box('waiting', 105, 104, 70)]);
    expect(n.get('waiting')?.dy).toBe(0);
    expect(n.get('quiet')?.dy).not.toBe(0);
  });

  it('pushes the lower label up when it sits above, down when below', () => {
    const above = declutter([box('top', 100, 90, 10), box('main', 100, 100, 50)]);
    expect(above.get('top')?.dy).toBeLessThan(0);
    const below = declutter([box('main', 100, 100, 50), box('low', 100, 110, 10)]);
    expect(below.get('low')?.dy).toBeGreaterThan(0);
  });

  it('keeps the gap between separated labels', () => {
    const n = declutter([box('a', 0, 100, 50), box('b', 0, 105, 10)], { gap: 4 });
    const b = 105 + (n.get('b')?.dy ?? 0);
    expect(b - (100 + 28)).toBeGreaterThanOrEqual(4);
  });

  it('untangles a ring of eight labels around a globe', () => {
    const ring: LabelBox[] = Array.from({ length: 8 }, (_, i) =>
      box(`g${i}`, 300 + (i % 4) * 30, 200 + (i % 3) * 6, 10 + (i % 2) * 30),
    );
    expect(overlapFree(ring)).toBe(true);
  });

  it('marks big displacements with a leader line, small ones not', () => {
    const stack = [
      box('a', 0, 100, 50),
      box('b', 0, 100, 40),
      box('c', 0, 100, 30),
      box('d', 0, 100, 20),
    ];
    const n = declutter(stack);
    expect(n.get('a')?.leader).toBe(false);
    expect(n.get('d')?.leader).toBe(true);
    const slight = declutter([box('a', 0, 100, 50), box('b', 0, 124, 10)], { gap: 4 });
    expect(slight.get('b')?.leader).toBe(false); // moved 8 px or less
  });

  it('is deterministic for equal priorities (ties broken by position, then id)', () => {
    const a = declutter([box('b', 0, 0), box('a', 0, 0)]);
    const b = declutter([box('a', 0, 0), box('b', 0, 0)]);
    expect([...a.entries()].sort()).toEqual([...b.entries()].sort());
  });
});

describe('labelPriority', () => {
  it('orders waiting > error > selected > working > thinking > done > idle', () => {
    const order = [
      labelPriority('needs_approval', false),
      labelPriority('error', true),
      labelPriority('idle', true),
      labelPriority('editing', false),
      labelPriority('thinking', false),
      labelPriority('done', false),
      labelPriority('idle', false),
    ];
    expect([...order].sort((x, y) => y - x)).toEqual(order);
    expect(new Set(order).size).toBe(order.length);
  });
});

describe('hideOverlapping (quiet labels give way instead of being pushed)', () => {
  it('keeps quiet labels that sit on nothing', () => {
    const hidden = hideOverlapping([box('a', 0, 0), box('b', 200, 0)], [box('lead', 0, 100, 40)]);
    expect(hidden.size).toBe(0);
  });
  it('hides a quiet label that would sit on a placed one, and nothing else', () => {
    const hidden = hideOverlapping([box('a', 0, 0), box('b', 200, 0)], [box('lead', 10, 10, 40)]);
    expect([...hidden]).toEqual(['a']);
  });
  it('lets the more important quiet label keep its place, the same one every frame', () => {
    const quiet = [box('x', 0, 0, 10), box('y', 20, 4, 30)];
    expect([...hideOverlapping(quiet, [])]).toEqual(['x']);
    expect([...hideOverlapping([...quiet].reverse(), [])]).toEqual(['x']);
  });
  it('breaks a tie by id', () => {
    expect([...hideOverlapping([box('b', 0, 0), box('a', 10, 0)], [])]).toEqual(['b']);
  });
  it('leaves a row of well-spaced labels alone', () => {
    const row = Array.from({ length: 7 }, (_, i) => box(`h${i}`, i * 130, 0));
    expect(hideOverlapping(row, []).size).toBe(0);
  });
});
