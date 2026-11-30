import { describe, expect, it } from 'vitest';
import { VISUAL_STATES, type ActiveTool } from '@shared/agent';
import { MIN_STAY_SECONDS, PlaceHold, placeFor, placeForTool } from './places';

const tool = (name: string, kind: ActiveTool['kind']): ActiveTool => ({
  toolUseId: 't1',
  tool: name,
  kind,
});

describe('placeFor (state + active tool -> place)', () => {
  it('stays at the desk for most states', () => {
    for (const state of ['thinking', 'reading', 'editing', 'running', 'subagent'] as const) {
      expect(placeFor(state, null)).toBe('desk');
    }
  });

  it('goes to the globe for web', () => {
    expect(placeFor('web', null)).toBe('globe');
    expect(placeFor('web', tool('WebSearch', 'web'))).toBe('globe');
  });

  it('goes to the whiteboard while the active tool is TodoWrite (planning)', () => {
    expect(placeFor('thinking', tool('TodoWrite', 'other'))).toBe('whiteboard');
    expect(placeFor('thinking', tool('Read', 'read'))).toBe('desk');
    expect(placeFor('thinking', null)).toBe('desk');
  });

  it('needs approval, error, blocked, done and idle always show at the desk', () => {
    for (const state of ['needs_approval', 'error', 'blocked', 'done', 'idle'] as const) {
      expect(placeFor(state, tool('TodoWrite', 'other'))).toBe('desk');
      expect(placeFor(state, tool('WebFetch', 'web'))).toBe('desk');
    }
  });

  it('knows a place for every visual state', () => {
    for (const state of VISUAL_STATES) expect(placeFor(state, null)).toBeTruthy();
  });

  it('maps tools by name first, then by kind', () => {
    expect(placeForTool('TodoWrite', 'other')).toBe('whiteboard');
    expect(placeForTool('WebFetch', 'web')).toBe('globe');
    expect(placeForTool('Bash', 'command')).toBeNull();
  });
});

describe('PlaceHold', () => {
  it('leaves the desk at once', () => {
    const hold = new PlaceHold();
    expect(hold.step('whiteboard', 0.016, true)).toBe('whiteboard');
  });

  it('stays at a place for a minimum time after arriving, then returns', () => {
    const hold = new PlaceHold();
    hold.step('globe', 0.016, false);
    // Walking there: the want to go back does not count while still on the way.
    for (let t = 0; t < 5; t += 0.1) expect(hold.step('desk', 0.1, false)).toBe('globe');
    // Arrived: held until MIN_STAY_SECONDS have passed.
    let place = hold.current;
    let waited = 0;
    while (place !== 'desk' && waited < 10) {
      place = hold.step('desk', 0.1, true);
      waited += 0.1;
    }
    expect(place).toBe('desk');
    expect(waited).toBeGreaterThanOrEqual(MIN_STAY_SECONDS - 0.15);
    expect(waited).toBeLessThan(MIN_STAY_SECONDS + 0.3);
  });

  it('an urgent state brings the character back immediately', () => {
    const hold = new PlaceHold();
    hold.step('globe', 0.016, false);
    hold.step('globe', 0.1, true);
    expect(hold.step('desk', 0.016, true, true)).toBe('desk');
  });

  it('changing from one shared place to another also waits out the stay', () => {
    const hold = new PlaceHold();
    hold.step('globe', 0.016, false);
    hold.step('globe', 0.5, true);
    expect(hold.step('whiteboard', 0.1, true)).toBe('globe');
    for (let i = 0; i < 30; i++) hold.step('whiteboard', 0.1, true);
    expect(hold.current).toBe('whiteboard');
  });
});
