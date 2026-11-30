import { describe, expect, it } from 'vitest';
import { chooseExpanded, type StackItem } from './bubbleStack';

const item = (id: string, x: number, y: number, since: number, selected = false): StackItem => ({
  id,
  rect: { x, y, w: 260, h: 110 },
  since,
  selected,
});

describe('chooseExpanded', () => {
  it('keeps everything when nothing overlaps', () => {
    const kept = chooseExpanded([item('a', 0, 0, 1), item('b', 400, 0, 2), item('c', 0, 300, 3)]);
    expect([...kept].sort()).toEqual(['a', 'b', 'c']);
  });

  it('keeps only the oldest of an overlapping group', () => {
    const kept = chooseExpanded([
      item('late', 100, 0, 30),
      item('early', 0, 10, 10),
      item('mid', 50, 5, 20),
    ]);
    expect([...kept]).toEqual(['early']);
  });

  it('keeps the selected agent even if it is the youngest', () => {
    const kept = chooseExpanded([item('old', 0, 0, 1), item('open', 50, 0, 99, true)]);
    expect([...kept]).toEqual(['open']);
  });

  it('lets a far-away bubble stay expanded next to a collapsed group', () => {
    const kept = chooseExpanded([
      item('a', 0, 0, 1),
      item('b', 20, 0, 2),
      item('far', 600, 400, 3),
    ]);
    expect([...kept].sort()).toEqual(['a', 'far']);
  });

  it('can limit how many keep their card, the selected or oldest first', () => {
    const items = [item('b', 0, 0, 2), item('a', 400, 0, 1), item('c', 800, 0, 3)];
    expect([...chooseExpanded(items, [], 4, 1)]).toEqual(['a']);
    expect([...chooseExpanded([...items, item('open', 1200, 0, 9, true)], [], 4, 1)]).toEqual([
      'open',
    ]);
    expect([...chooseExpanded(items, [], 4, 2)].sort()).toEqual(['a', 'b']);
  });

  it('treats a gap smaller than the margin as touching', () => {
    const near = chooseExpanded([item('a', 0, 0, 1), item('b', 262, 0, 2)], [], 4);
    expect([...near]).toEqual(['a']);
    const apart = chooseExpanded([item('a', 0, 0, 1), item('b', 270, 0, 2)], [], 4);
    expect([...apart].sort()).toEqual(['a', 'b']);
  });

  it('breaks ties by id so the result is stable', () => {
    const first = chooseExpanded([item('b', 0, 0, 5), item('a', 10, 0, 5)]);
    const second = chooseExpanded([item('a', 10, 0, 5), item('b', 0, 0, 5)]);
    expect([...first]).toEqual(['a']);
    expect([...second]).toEqual(['a']);
  });

  it('lets the first card cover other labels but keeps the rest clear of them', () => {
    const label = { id: 'x', rect: { x: 20, y: 60, w: 100, h: 24 } };
    // 'first' sits over x's label and still keeps its card; 'second' is far from the first but also
    // over the label
    const kept = chooseExpanded(
      [item('first', 0, 0, 1), item('second', 400, 0, 2), item('third', 1000, 0, 3)],
      [label, { id: 'y', rect: { x: 420, y: 50, w: 100, h: 24 } }],
    );
    expect([...kept].sort()).toEqual(['first', 'third']);
  });

  it('lets a card sit over its own label', () => {
    const own = { id: 'second', rect: { x: 410, y: 60, w: 100, h: 24 } };
    const kept = chooseExpanded([item('first', 0, 0, 1), item('second', 400, 0, 2)], [own]);
    expect([...kept].sort()).toEqual(['first', 'second']);
  });

  it('handles no bubbles', () => {
    expect(chooseExpanded([]).size).toBe(0);
  });
});
