import { describe, expect, it } from 'vitest';
import { VISUAL_STATES, type VisualState } from '../agent';
import {
  PRESENCE_MIN_INTERVAL_MS,
  PRESENCE_STATES,
  PresenceDebouncer,
  SLEEP_IDLE_MS,
  chooseSpot,
  isSleepHour,
  planFor,
  presenceOf,
  type CoarsePresence,
} from './presence';
import type { Spot } from './spots';

const at = (visual: VisualState, hour = 14, idleMs = 0) => presenceOf({ visual, hour, idleMs });

describe('presence table: every visual state', () => {
  it('maps work states to working, approval and error to waiting, done and idle to idle', () => {
    const expected: Record<VisualState, CoarsePresence> = {
      idle: 'idle',
      thinking: 'working',
      reading: 'working',
      editing: 'working',
      running: 'working',
      web: 'working',
      subagent: 'working',
      needs_approval: 'waiting',
      blocked: 'waiting',
      error: 'waiting',
      done: 'idle',
    };
    for (const v of VISUAL_STATES) expect(at(v), v).toBe(expected[v]);
    expect(Object.keys(expected).sort()).toEqual([...VISUAL_STATES].sort());
  });

  it('only the coarse states ever come out', () => {
    for (const v of VISUAL_STATES)
      for (const hour of [0, 6.9, 7, 12, 22.9, 23, 23.5])
        expect(PRESENCE_STATES).toContain(presenceOf({ visual: v, hour, idleMs: 3_600_000 }));
  });

  it('sleep: 23:00 to 07:00, only after 10 idle minutes, and only for idle (not done or working)', () => {
    expect(isSleepHour(23)).toBe(true);
    expect(isSleepHour(0)).toBe(true);
    expect(isSleepHour(6.99)).toBe(true);
    expect(isSleepHour(7)).toBe(false);
    expect(isSleepHour(22.99)).toBe(false);
    expect(at('idle', 23.5, SLEEP_IDLE_MS)).toBe('sleeping');
    expect(at('idle', 23.5, SLEEP_IDLE_MS - 1)).toBe('idle');
    expect(at('idle', 12, 10 * SLEEP_IDLE_MS)).toBe('idle');
    expect(at('done', 2, 10 * SLEEP_IDLE_MS)).toBe('idle');
    expect(at('editing', 2, 10 * SLEEP_IDLE_MS)).toBe('working'); // work always wins: a new turn wakes it
    expect(at('thinking', 3, 0)).toBe('working');
  });

  it('offline wins over everything', () => {
    expect(presenceOf({ visual: 'editing', hour: 12, idleMs: 0, offline: true })).toBe('offline');
  });
});

describe('plans', () => {
  it('working sits at a work spot; waiting stands there with the "!" and hurries when it needs the owner', () => {
    expect(planFor({ visual: 'editing', hour: 12, idleMs: 0 })).toEqual({
      presence: 'working',
      spotType: 'work',
      standing: false,
      alert: false,
      urgent: false,
    });
    const approval = planFor({ visual: 'needs_approval', hour: 12, idleMs: 0 });
    expect(approval).toMatchObject({ spotType: 'work', standing: true, alert: true, urgent: true });
    expect(planFor({ visual: 'error', hour: 12, idleMs: 0 })).toMatchObject({
      alert: true,
      urgent: true,
    });
    expect(planFor({ visual: 'blocked', hour: 12, idleMs: 0 })).toMatchObject({
      alert: true,
      urgent: false,
    });
  });

  it('idle goes to leisure, sleeping to a bed, offline nowhere', () => {
    expect(planFor({ visual: 'idle', hour: 12, idleMs: 0 }).spotType).toBe('leisure');
    expect(planFor({ visual: 'done', hour: 12, idleMs: 0 }).spotType).toBe('leisure');
    expect(planFor({ visual: 'idle', hour: 23, idleMs: SLEEP_IDLE_MS }).spotType).toBe('sleep');
    expect(planFor({ visual: 'idle', hour: 1, idleMs: SLEEP_IDLE_MS })).toMatchObject({
      presence: 'sleeping',
      alert: false,
    });
    expect(planFor({ visual: 'idle', hour: 12, idleMs: 0, offline: true }).spotType).toBeNull();
  });
});

const spot = (index: number, p: Partial<Spot>): Spot => ({
  index,
  kind: 'work',
  itemUid: `u${index}`,
  itemId: 'desk',
  roomId: 'r',
  roomKind: 'living',
  level: 0,
  slot: 0,
  at: { x: 0, z: 0 },
  yaw: 0,
  ...p,
});

describe('spot choice', () => {
  const spots: Spot[] = [
    spot(0, { roomKind: 'kitchen', itemUid: 'table' }),
    spot(1, { roomKind: 'office', itemUid: 'deskA' }),
    spot(2, { roomKind: 'office', itemUid: 'deskB' }),
    spot(3, { roomKind: 'basement', level: -1, itemUid: 'bdesk' }),
    spot(4, { kind: 'station', level: 0, activity: 'pool' }),
    spot(5, { kind: 'station', level: 1, activity: 'arcade' }),
    spot(6, { kind: 'bed', level: 1 }),
    spot(7, { kind: 'sofa', roomKind: 'living' }),
  ];
  const pick = (req: Parameters<typeof chooseSpot>[1]) => chooseSpot(spots, req)?.index ?? null;

  it('work: the pin first, then the home office, then basement desks, then the kitchen table, then any, then the sofa', () => {
    expect(pick({ type: 'work', taken: new Set(), pinUid: 'table' })).toBe(0);
    expect(pick({ type: 'work', taken: new Set() })).toBe(1); // the home office
    expect(pick({ type: 'work', taken: new Set([1, 2]) })).toBe(3); // basement desk
    expect(pick({ type: 'work', taken: new Set([1, 2, 3]) })).toBe(0); // kitchen table
    expect(pick({ type: 'work', taken: new Set([0, 1, 2, 3]) })).toBe(7);
    expect(pick({ type: 'work', taken: new Set([0, 1, 2, 3, 7]) })).toBeNull();
  });

  it('a taken pin falls back to the normal order', () => {
    expect(pick({ type: 'work', taken: new Set([0]), pinUid: 'table' })).toBe(1);
  });

  it('a waiting agent keeps its spot (stayAt), unless it is gone or taken', () => {
    expect(pick({ type: 'work', taken: new Set(), stayAt: 3 })).toBe(3);
    expect(pick({ type: 'work', taken: new Set([3]), stayAt: 3 })).toBe(1);
    expect(pick({ type: 'work', taken: new Set(), stayAt: 4 })).toBe(1); // a station is not a work spot
  });

  it('leisure: a free station on its own floor first; sleep: a bed, else a sofa nap', () => {
    expect(pick({ type: 'leisure', taken: new Set(), level: 0 })).toBe(4);
    expect(pick({ type: 'leisure', taken: new Set(), level: 1 })).toBe(5);
    expect(pick({ type: 'leisure', taken: new Set([4]), level: 0 })).toBe(5);
    expect(pick({ type: 'leisure', taken: new Set([4, 5]), level: 0 })).toBeNull();
    expect(pick({ type: 'sleep', taken: new Set() })).toBe(6);
    expect(pick({ type: 'sleep', taken: new Set([6]) })).toBe(7);
    expect(pick({ type: 'sleep', taken: new Set([6, 7]) })).toBeNull();
  });

  it('leisure picks among equally near stations with the injected random', () => {
    const two = [
      spot(0, { kind: 'station', activity: 'pool' }),
      spot(1, { kind: 'station', activity: 'arcade' }),
    ];
    expect(chooseSpot(two, { type: 'leisure', taken: new Set(), random: () => 0 })?.index).toBe(0);
    expect(chooseSpot(two, { type: 'leisure', taken: new Set(), random: () => 0.99 })?.index).toBe(
      1,
    );
  });
});

describe('presence frame rate (debouncer)', () => {
  it('sends the first frame at once, nothing when nothing changed, and at most one per 5 s', () => {
    const d = new PresenceDebouncer();
    expect(d.offer('a', 0)).toBe(true);
    expect(d.offer('a', 1000)).toBe(false);
    expect(d.offer('b', 2000)).toBe(false); // changed too early: held
    expect(d.due(3000)).toBeNull();
    expect(d.due(PRESENCE_MIN_INTERVAL_MS)).toBe('b'); // goes out once the interval is over
    expect(d.due(PRESENCE_MIN_INTERVAL_MS + 1)).toBeNull();
    expect(d.offer('b', PRESENCE_MIN_INTERVAL_MS + 2)).toBe(false);
    expect(d.offer('c', 2 * PRESENCE_MIN_INTERVAL_MS + 10)).toBe(true);
  });

  it('a change that flips back before the interval ends sends nothing', () => {
    const d = new PresenceDebouncer();
    expect(d.offer('a', 0)).toBe(true);
    expect(d.offer('b', 100)).toBe(false);
    expect(d.offer('a', 200)).toBe(false);
    expect(d.due(10_000)).toBeNull();
  });

  it('a flood of changes yields one frame per interval', () => {
    const d = new PresenceDebouncer();
    let sent = 0;
    for (let t = 0; t < 60_000; t += 100) {
      if (d.offer(`k${t}`, t)) sent++;
      if (d.due(t) !== null) sent++;
    }
    expect(sent).toBeLessThanOrEqual(60_000 / PRESENCE_MIN_INTERVAL_MS + 1);
    expect(sent).toBeGreaterThanOrEqual(10);
  });
});
