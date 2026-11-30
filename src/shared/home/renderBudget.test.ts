import { describe, expect, it } from 'vitest';
import { MAX_RENDERED_AGENTS } from '../agent';
import { FAR_DISTANCE, isFar, pickRendered, takesStep, type RenderCandidate } from './renderBudget';

const cand = (id: string, distance: number, alert = false): RenderCandidate => ({
  id,
  distance,
  alert,
});

describe('render budget', () => {
  it('draws at most 24 and everybody when there are fewer', () => {
    expect(MAX_RENDERED_AGENTS).toBe(24);
    const forty = Array.from({ length: 40 }, (_, i) => cand(`a${i}`, i));
    expect(pickRendered(forty).size).toBe(24);
    expect(pickRendered(forty.slice(0, 10)).size).toBe(10);
  });

  it('keeps the nearest, and the alerts even when they are far', () => {
    const list = Array.from({ length: 30 }, (_, i) => cand(`a${i}`, i + 1));
    list.push(cand('far-alert', 200, true));
    const drawn = pickRendered(list);
    expect(drawn.size).toBe(24);
    expect(drawn.has('far-alert')).toBe(true);
    expect(drawn.has('a0')).toBe(true);
    expect(drawn.has('a22')).toBe(true);
    expect(drawn.has('a23')).toBe(false);
  });

  it('is stable for ties', () => {
    const list = Array.from({ length: 30 }, (_, i) => cand(`a${String(i).padStart(2, '0')}`, 5));
    expect([...pickRendered(list)].sort()).toEqual([...pickRendered([...list].reverse())].sort());
  });

  it('far means over 25 m or another floor, and far agents step every second frame', () => {
    expect(isFar(FAR_DISTANCE, true)).toBe(false);
    expect(isFar(FAR_DISTANCE + 0.1, true)).toBe(true);
    expect(isFar(3, false)).toBe(true);
    for (let f = 0; f < 6; f++) expect(takesStep(f, 0, false)).toBe(true);
    let steps = 0;
    for (let f = 0; f < 100; f++) if (takesStep(f, 3, true)) steps++;
    expect(steps).toBe(50);
    // two far agents with neighbouring indices step on different frames
    expect(takesStep(10, 0, true)).not.toBe(takesStep(10, 1, true));
  });
});
