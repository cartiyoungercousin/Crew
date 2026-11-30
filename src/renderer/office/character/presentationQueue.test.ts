import { describe, expect, it } from 'vitest';
import type { VisualState } from '@shared/agent';
import { PresentationQueue } from './presentationQueue';

const s = (state: VisualState, label: string = state) => ({ state, label });

describe('PresentationQueue', () => {
  it('shows the first state immediately', () => {
    const q = new PresentationQueue();
    expect(q.push(s('thinking'), 0)?.state).toBe('thinking');
    expect(q.shown?.state).toBe('thinking');
  });

  it('holds each state for the minimum dwell before the next replaces it', () => {
    const q = new PresentationQueue({ minDwellMs: 600 });
    q.push(s('thinking'), 0);
    expect(q.push(s('reading'), 100)).toBeNull();
    expect(q.tick(599)).toBeNull();
    expect(q.tick(600)?.state).toBe('reading');
    expect(q.shown?.state).toBe('reading');
  });

  it('plays queued states one after another, each for the full dwell', () => {
    const q = new PresentationQueue({ minDwellMs: 600, maxLagMs: 5000 });
    q.push(s('thinking'), 0);
    q.push(s('reading'), 10);
    q.push(s('editing'), 20);
    expect(q.tick(600)?.state).toBe('reading');
    expect(q.tick(1100)).toBeNull();
    expect(q.tick(1200)?.state).toBe('editing');
    expect(q.tick(5000)).toBeNull();
  });

  it('urgent states jump the queue and clear stale waiting states', () => {
    const q = new PresentationQueue();
    q.push(s('thinking'), 0);
    q.push(s('reading'), 10);
    q.push(s('editing'), 20);
    const shown = q.push(s('needs_approval'), 30);
    expect(shown?.state).toBe('needs_approval');
    expect(q.backlog).toBe(0);
    // The urgent state still keeps its own dwell before the next one shows
    q.push(s('running'), 40);
    expect(q.tick(300)).toBeNull();
    expect(q.tick(700)?.state).toBe('running');
  });

  it('shows errors immediately too', () => {
    const q = new PresentationQueue();
    q.push(s('editing'), 0);
    expect(q.push(s('error'), 50)?.state).toBe('error');
  });

  it('collapses a long backlog so it never lags more than maxLagMs', () => {
    const q = new PresentationQueue({ minDwellMs: 600, maxLagMs: 1500 });
    q.push(s('thinking'), 0);
    const states: VisualState[] = [
      'reading',
      'editing',
      'running',
      'web',
      'thinking',
      'reading',
      'editing',
      'done',
    ];
    states.forEach((state, i) => q.push(s(state), 10 + i));
    // At most two waiting states fit in 1500ms; the newest is always kept
    expect(q.backlog).toBeLessThanOrEqual(2);
    let last = q.shown?.state;
    for (let t = 600; t <= 3000; t += 600) last = q.tick(t)?.state ?? last;
    expect(last).toBe('done');
  });

  it('updates the label in place when the state does not change', () => {
    const q = new PresentationQueue();
    q.push(s('editing', 'Editing a.ts'), 0);
    const again = q.push(s('editing', 'Editing b.ts'), 100);
    expect(again?.label).toBe('Editing b.ts');
    expect(q.shown?.label).toBe('Editing b.ts');
    expect(q.backlog).toBe(0);
  });

  it('updates the label of a waiting state instead of queueing a duplicate', () => {
    const q = new PresentationQueue();
    q.push(s('thinking'), 0);
    q.push(s('editing', 'Editing a.ts'), 10);
    q.push(s('editing', 'Editing b.ts'), 20);
    expect(q.backlog).toBe(1);
    expect(q.tick(700)?.label).toBe('Editing b.ts');
  });

  it('reset forgets everything', () => {
    const q = new PresentationQueue();
    q.push(s('thinking'), 0);
    q.reset();
    expect(q.shown).toBeNull();
    expect(q.push(s('idle'), 5)?.state).toBe('idle');
  });
});
