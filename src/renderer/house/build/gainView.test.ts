import { describe, expect, it } from 'vitest';
import {
  GAIN_FAR_M,
  GAIN_NEAR_M,
  gainOpacity,
  gainScale,
  gainShown,
  type GainSight,
} from './gainView';
import {
  WorkUsage,
  chooseNameplates,
  plateTransform,
  type NameplateAgent,
  type WorkSeatRef,
} from './nameplates';

const sight = (over: Partial<GainSight> = {}): GainSight => ({
  distance: 3,
  sameLevel: true,
  lineOfSight: true,
  onScreen: true,
  ...over,
});

describe('which floating gains are shown', () => {
  it('shows one over an agent who is near, in view and in the clear', () => {
    expect(gainShown(sight())).toBe(true);
    expect(gainShown(sight({ distance: GAIN_FAR_M }))).toBe(true);
  });

  it('skips far agents, agents behind walls, on another floor, or off screen', () => {
    expect(gainShown(sight({ distance: GAIN_FAR_M + 0.1 }))).toBe(false);
    expect(gainShown(sight({ lineOfSight: false }))).toBe(false);
    expect(gainShown(sight({ sameLevel: false }))).toBe(false);
    expect(gainShown(sight({ onScreen: false }))).toBe(false);
  });

  it('shrinks and fades with distance, never to nothing', () => {
    expect(gainScale(0)).toBe(1);
    expect(gainScale(GAIN_NEAR_M)).toBe(1);
    expect(gainScale(GAIN_FAR_M)).toBeCloseTo(0.7, 5);
    expect(gainOpacity(GAIN_NEAR_M)).toBe(1);
    expect(gainOpacity(GAIN_FAR_M)).toBeCloseTo(0.55, 5);
    expect(gainScale(100)).toBeCloseTo(0.7, 5);
    let prev = 2;
    for (let d = 0; d <= 20; d += 1) {
      expect(gainScale(d)).toBeLessThanOrEqual(prev);
      prev = gainScale(d);
    }
  });
});

const agents: NameplateAgent[] = [
  { id: 'a-mika', name: 'Mika', color: '#f28b82' },
  { id: 'b-juno', name: 'Juno', color: '#f6b26b' },
  { id: 'c-pip', name: 'Pip', color: '#e8c547' },
];
const seat = (itemUid: string, slot: number, x = 10, z = 10, yaw = 0): WorkSeatRef => ({
  itemUid,
  slot,
  at: { x, z },
  yaw,
  level: 0,
  floorY: 0,
  deskHeight: 0.75,
});

describe('who gets a nameplate', () => {
  it('a pinned agent gets a plate at the pinned spot', () => {
    const plates = chooseNameplates(agents, { 'a-mika': 'desk2' }, new WorkUsage(), [
      seat('desk1', 0),
      seat('desk2', 0),
    ]);
    expect(plates.map((p) => [p.agentId, p.seat.itemUid])).toEqual([['a-mika', 'desk2']]);
    expect(plates[0]).toMatchObject({ name: 'Mika', color: '#f28b82' });
  });

  it('without a pin, the most used work spot is theirs', () => {
    const usage = new WorkUsage();
    usage.record('b-juno', 'desk1', 3);
    usage.record('b-juno', 'desk2', 9);
    usage.record('c-pip', 'desk1', 1);
    const plates = chooseNameplates(agents, {}, usage, [seat('desk1', 0), seat('desk2', 0)]);
    expect(plates.find((p) => p.agentId === 'b-juno')?.seat.itemUid).toBe('desk2');
    expect(plates.find((p) => p.agentId === 'c-pip')?.seat.itemUid).toBe('desk1');
    expect(plates.find((p) => p.agentId === 'a-mika')).toBeUndefined(); // no pin, no history, no plate
  });

  it('a pin beats history', () => {
    const usage = new WorkUsage();
    usage.record('a-mika', 'desk1', 50);
    const plates = chooseNameplates(agents, { 'a-mika': 'desk2' }, usage, [
      seat('desk1', 0),
      seat('desk2', 0),
    ]);
    expect(plates[0]!.seat.itemUid).toBe('desk2');
  });

  it('a table with several seats gives each agent a seat of their own, pinned agents first', () => {
    const seats = [seat('table', 0), seat('table', 1), seat('table', 2)];
    const plates = chooseNameplates(
      agents,
      { 'c-pip': 'table', 'b-juno': 'table', 'a-mika': 'table' },
      new WorkUsage(),
      seats,
    );
    expect(plates.map((p) => p.seat.slot).sort()).toEqual([0, 1, 2]);
    expect(new Set(plates.map((p) => `${p.seat.itemUid}:${p.seat.slot}`)).size).toBe(3);
  });

  it('a full table leaves the extra agent without a plate instead of doubling up', () => {
    const plates = chooseNameplates(
      agents,
      { 'a-mika': 'desk1', 'b-juno': 'desk1' },
      new WorkUsage(),
      [seat('desk1', 0)],
    );
    expect(plates).toHaveLength(1);
  });

  it('a pin on a spot that is gone falls back to history, then to nothing', () => {
    const usage = new WorkUsage();
    usage.record('a-mika', 'desk1', 2);
    expect(
      chooseNameplates(agents, { 'a-mika': 'gone' }, usage, [seat('desk1', 0)])[0]!.seat.itemUid,
    ).toBe('desk1');
    expect(
      chooseNameplates(agents, { 'a-mika': 'gone' }, new WorkUsage(), [seat('desk1', 0)]),
    ).toEqual([]);
  });

  it('is stable: the same input gives the same plates', () => {
    const usage = new WorkUsage();
    usage.record('a-mika', 'd1', 2);
    usage.record('a-mika', 'd2', 2);
    const a = chooseNameplates(agents, {}, usage, [seat('d1', 0), seat('d2', 0)]);
    const b = chooseNameplates(agents, {}, usage, [seat('d2', 0), seat('d1', 0)]);
    expect(a).toEqual(b);
    expect(a[0]!.seat.itemUid).toBe('d1');
  });
});

describe('the plate on the desk', () => {
  it('stands half a metre in front of the seat at desk-top height, facing the person', () => {
    const p = plateTransform(seat('d', 0, 10, 10, 0));
    expect(p.x).toBeCloseTo(10, 5);
    expect(p.z).toBeCloseTo(10.5, 5);
    expect(p.y).toBe(0.75);
    expect(p.yawDeg).toBeCloseTo(180, 5);
    const east = plateTransform(seat('d', 0, 10, 10, Math.PI / 2));
    expect(east.x).toBeCloseTo(10.5, 5);
    expect(east.z).toBeCloseTo(10, 5);
    expect(east.yawDeg).toBeCloseTo(270, 5);
    expect(plateTransform({ ...seat('d', 0), floorY: 3.2 }).y).toBeCloseTo(3.95, 5);
  });
});

describe('usage counts', () => {
  it('survive a round trip through JSON, ignore bad data and forget what is gone', () => {
    const u = new WorkUsage();
    u.record('a', 'd1', 4);
    u.record('a', 'd2');
    u.record('b', 'd1');
    const back = WorkUsage.from(JSON.parse(JSON.stringify(u.toJSON())));
    expect(back.top('a', new Set(['d1', 'd2']))).toBe('d1');
    expect(back.top('a', new Set(['d2']))).toBe('d2');
    expect(back.top('a', new Set())).toBeNull();
    expect(WorkUsage.from('nonsense').toJSON()).toEqual({});
    expect(WorkUsage.from({ a: { d1: -2, d2: 'x', d3: 5 } }).toJSON()).toEqual({ a: { d3: 5 } });
    back.prune(new Set(['a']), new Set(['d2']));
    expect(back.toJSON()).toEqual({ a: { d2: 1 } });
  });
});
