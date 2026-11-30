// The small rules of walking around the house (Crew House C6)

import { describe, expect, it } from 'vitest';
import {
  GREET_COOLDOWN_MS,
  LOSE_RADIUS,
  NOTICE_RADIUS,
  YIELD_GAP,
  noticeDecision,
  yieldPush,
  yieldSpeed,
  type NoticeInput,
} from './awareness';
import {
  CLOSE_RADIUS,
  OPEN_ANGLE,
  OPEN_RADIUS,
  doorWanted,
  stepDoor,
  swingSign,
} from './doorMotion';
import {
  REACH,
  agentLabel,
  nearestSpot,
  pickTarget,
  promptOf,
  rayShapeDistance,
  spotLabel,
  type Ray,
  type Target,
} from './interactions';
import {
  FakeRemotePlayer,
  REMOTE_DELAY_MS,
  interpolate,
  obstacleOf,
  type PlayerSnapshot,
} from './PlayerController';
import { isOutside, levelDetails, nearWell } from './worldView';

const ahead = (x: number, z: number, dx = 0, dz = 1, y = 1.6, dy = 0): Ray => ({
  ox: x,
  oy: y,
  oz: z,
  dx,
  dy,
  dz,
});

const person = (id: string, x: number, z: number, priority = 3): Target => ({
  id,
  kind: 'agent',
  label: agentLabel(id, false),
  shape: { kind: 'cyl', x, z, r: 0.35, y0: 0, y1: 1.7 },
  priority,
  ref: id,
});

describe('the crosshair', () => {
  it('picks a person in reach, not one beyond it, and reads "Talk to Mika"', () => {
    const mika = person('Mika', 0, 2);
    expect(pickTarget(ahead(0, 0), [mika])?.target.id).toBe('Mika');
    expect(promptOf(mika)).toEqual({ key: 'E', text: 'Talk to Mika' });
    expect(pickTarget(ahead(0, 0), [person('Far', 0, REACH + 1.5)])).toBeNull();
    // looking away
    expect(pickTarget(ahead(0, 0, 0, -1), [mika])).toBeNull();
  });

  it('a person waiting on you reads "Allow / Deny"', () => {
    expect(agentLabel('Mika', true)).toBe('Allow / Deny');
    expect(agentLabel('Mika', false)).toBe('Talk to Mika');
  });

  it('a wall closer than the target hides it', () => {
    const mika = person('Mika', 0, 2);
    expect(pickTarget(ahead(0, 0), [mika], (d) => d > 1)).toBeNull();
    expect(pickTarget(ahead(0, 0), [mika], (d) => d > 3)).not.toBeNull();
  });

  it('the nearer of two wins, and a person wins a near tie against the furniture behind', () => {
    const chair: Target = {
      id: 'chair',
      kind: 'seat',
      label: 'Sit',
      shape: { kind: 'box', x: 0, z: 1.9, hx: 0.3, hz: 0.3, yaw: 0, y0: 0, y1: 0.9 },
      priority: 1,
      ref: 4,
    };
    expect(pickTarget(ahead(0, 0), [chair, person('Mika', 0, 2.1)])?.target.id).toBe('Mika');
    const near = person('Near', 0, 1);
    expect(pickTarget(ahead(0, 0), [person('Mika', 0, 2), near])?.target.id).toBe('Near');
  });

  it('boxes are oriented and cylinders have a height', () => {
    const box = {
      kind: 'box',
      x: 0,
      z: 2,
      hx: 1,
      hz: 0.1,
      yaw: Math.PI / 2,
      y0: 0,
      y1: 2,
    } as const;
    // turned a quarter, its 2 m length runs along z from 1 to 3
    expect(rayShapeDistance(ahead(0, 0), box)).toBeCloseTo(0.88, 2);
    const cyl = { kind: 'cyl', x: 0, z: 2, r: 0.3, y0: 0, y1: 1.7 } as const;
    expect(rayShapeDistance(ahead(0, 0, 0, 1, 3), cyl)).toBeNull(); // over its head
    expect(rayShapeDistance(ahead(0, 0, 0, 1, 1.2), cyl)).toBeGreaterThan(1.5);
  });

  it('spots read Sit, Lie down and the station verbs, and the nearest free one is chosen', () => {
    expect(spotLabel({ index: 0, kind: 'work', at: { x: 0, z: 0 } })?.label).toBe('Sit');
    expect(spotLabel({ index: 0, kind: 'sofa', at: { x: 0, z: 0 } })?.label).toBe('Sit');
    expect(spotLabel({ index: 0, kind: 'bed', at: { x: 0, z: 0 } })).toEqual({
      kind: 'bed',
      label: 'Lie down',
    });
    expect(
      spotLabel({ index: 0, kind: 'station', at: { x: 0, z: 0 }, activity: 'pool' })?.label,
    ).toBe('Play pool');
    // a station nobody can play shows no prompt at all (it used to read "Use" and do nothing)
    expect(
      spotLabel({ index: 0, kind: 'station', at: { x: 0, z: 0 }, activity: 'petPlay' }),
    ).toBeNull();
    const spots = [
      { index: 0, kind: 'sofa' as const, at: { x: 0, z: 0 } },
      { index: 1, kind: 'sofa' as const, at: { x: 1, z: 0 } },
      { index: 2, kind: 'sofa' as const, at: { x: 2, z: 0 } },
    ];
    expect(nearestSpot(spots, () => true, 1.1, 0)?.index).toBe(1);
    expect(nearestSpot(spots, (s) => s.index !== 1, 1.1, 0)?.index).toBe(2);
    expect(nearestSpot(spots, () => false, 0, 0)).toBeNull();
  });
});

describe('which floors draw', () => {
  const levels = [-1, 0, 1, 2, 3, 4, 5];
  it('inside: the level is whole, the one above is a ceiling, the one below a shell, the rest are not drawn', () => {
    const d = levelDetails(levels, 2, false);
    expect(d.get(2)).toBe('full');
    expect(d.get(3)).toBe('ceiling');
    expect(d.get(1)).toBe('shell');
    expect(d.get(5)).toBe('hidden');
    expect(d.get(-1)).toBe('hidden');
    expect(levelDetails(levels, 0, false).get(-1)).toBe('shell');
  });

  it('near a stair well or the elevator both neighbours are whole (you look up and down the well), the next one up a ceiling', () => {
    const d = levelDetails(levels, 2, false, true);
    expect([...d.entries()].filter(([, v]) => v === 'full').map(([k]) => k)).toEqual([1, 2, 3]);
    // the slab of level 4 is the ceiling of the whole level 3 seen up the well
    expect(d.get(4)).toBe('ceiling');
    expect(d.get(5)).toBe('hidden');
    expect(d.get(0)).toBe('hidden');
    const wells = [{ minX: 10, maxX: 12, minZ: 7, maxZ: 12 }];
    expect(nearWell(14, 9, wells)).toBe(true);
    expect(nearWell(30, 9, wells)).toBe(false);
    expect(nearWell(11, 25, wells)).toBe(false);
    expect(nearWell(11, 17, wells, 6)).toBe(true);
  });

  it('outside: ground and first floor whole, the storey over them a ceiling, the rest above as shells, the basement not at all', () => {
    const d = levelDetails(levels, 0, true);
    expect(d.get(0)).toBe('full');
    expect(d.get(1)).toBe('full');
    expect(d.get(2)).toBe('ceiling');
    expect(d.get(3)).toBe('shell');
    expect(d.get(5)).toBe('shell');
    expect(d.get(-1)).toBe('hidden');
  });

  it('outside on a roof terrace: that level is whole too (its furniture), the one over it a ceiling', () => {
    const d = levelDetails(levels, 3, true);
    expect(d.get(3)).toBe('full');
    expect(d.get(2)).toBe('full');
    expect(d.get(4)).toBe('ceiling');
    expect(d.get(5)).toBe('shell');
    expect(d.get(-1)).toBe('hidden');
  });

  it('a point is outside when it is in no indoor room of its level', () => {
    const indoor = new Map([[0, [{ minX: 10, maxX: 20, minZ: 6, maxZ: 12 }]]]);
    expect(isOutside(15, 8, 0, indoor)).toBe(false);
    expect(isOutside(15, 3, 0, indoor)).toBe(true);
    expect(isOutside(15, 5.9, 0, indoor)).toBe(false); // the doorway counts as inside
    expect(isOutside(15, 8, 1, indoor)).toBe(true);
  });
});

describe('door leaves', () => {
  it('open at 1.7 m and shut again past 2.5 m, with a gap between so nothing flutters', () => {
    expect(doorWanted(false, OPEN_RADIUS - 0.1)).toBe(true);
    expect(doorWanted(false, OPEN_RADIUS + 0.1)).toBe(false);
    expect(doorWanted(true, CLOSE_RADIUS - 0.1)).toBe(true);
    expect(doorWanted(true, CLOSE_RADIUS + 0.1)).toBe(false);
    expect(doorWanted(true, null)).toBe(false);
  });

  it('swings at a steady rate, at once with reduced motion, and away from the visitor', () => {
    let a = 0;
    for (let i = 0; i < 6; i++) a = stepDoor(a, OPEN_ANGLE, 1 / 60, false);
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(OPEN_ANGLE);
    for (let i = 0; i < 60; i++) a = stepDoor(a, OPEN_ANGLE, 1 / 60, false);
    expect(a).toBe(OPEN_ANGLE);
    expect(stepDoor(0, OPEN_ANGLE, 1 / 60, true)).toBe(OPEN_ANGLE);
    const door = { x: 0, z: 0, yaw: 0 };
    expect(swingSign(door, { x: 0, z: 1 })).toBe(1);
    expect(swingSign(door, { x: 0, z: -1 })).toBe(-1);
    // a door turned a quarter: its +z faces +x
    expect(swingSign({ x: 0, z: 0, yaw: Math.PI / 2 }, { x: 2, z: 0 })).toBe(1);
    expect(swingSign({ x: 0, z: 0, yaw: Math.PI / 2 }, { x: -2, z: 0 })).toBe(-1);
  });
});

describe('agents notice the player', () => {
  const base: NoticeInput = {
    distance: 2,
    sameLevel: true,
    seeing: true,
    looking: false,
    working: false,
    freeToTurn: true,
    nowMs: 100_000,
    lastGreetMs: 0,
  };

  it('within 3 m an idle agent looks, turns round and waves once; a working one looks and nods', () => {
    expect(noticeDecision(base)).toEqual({ look: true, turnBody: true, greet: 'wave' });
    expect(noticeDecision({ ...base, working: true, freeToTurn: false })).toEqual({
      look: true,
      turnBody: false,
      greet: 'nod',
    });
  });

  it('does nothing beyond 3 m, on another level, or behind a wall', () => {
    expect(noticeDecision({ ...base, distance: NOTICE_RADIUS + 0.2 }).look).toBe(false);
    expect(noticeDecision({ ...base, sameLevel: false }).look).toBe(false);
    expect(noticeDecision({ ...base, seeing: false }).look).toBe(false);
  });

  it('greets once, then not again for a while, and keeps looking a little past the noticing distance', () => {
    expect(noticeDecision({ ...base, looking: true }).greet).toBeNull();
    expect(noticeDecision({ ...base, lastGreetMs: base.nowMs - 1000 }).greet).toBeNull();
    expect(noticeDecision({ ...base, lastGreetMs: base.nowMs - GREET_COOLDOWN_MS }).greet).toBe(
      'wave',
    );
    expect(noticeDecision({ ...base, distance: NOTICE_RADIUS + 0.3, looking: true }).look).toBe(
      true,
    );
    expect(noticeDecision({ ...base, distance: LOSE_RADIUS + 0.1, looking: true }).look).toBe(
      false,
    );
  });

  it('an agent in the middle of something (not free to turn) looks but neither turns nor waves', () => {
    expect(noticeDecision({ ...base, freeToTurn: false })).toEqual({
      look: true,
      turnBody: false,
      greet: null,
    });
  });
});

describe('the multiplayer seam: a remote player is snapshots in, a position out', () => {
  const snap = (t: number, x: number, extra: Partial<PlayerSnapshot> = {}): PlayerSnapshot => ({
    id: 'friend',
    x,
    y: 0,
    z: 0,
    yaw: 0,
    level: 0,
    pose: 'walk',
    t,
    ...extra,
  });

  it('interpolates between two snapshots and wraps the heading the short way', () => {
    const mid = interpolate(snap(0, 0, { yaw: 3 }), snap(100, 10, { yaw: -3 }), 0.5);
    expect(mid.x).toBe(5);
    expect(Math.abs(Math.abs(mid.yaw) - Math.PI)).toBeLessThan(0.2);
  });

  it('is drawn a little behind the newest snapshot so there are two to blend, ignores late ones and other ids', () => {
    const p = new FakeRemotePlayer('friend', {
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      level: 0,
      pose: 'stand',
      t: 0,
    });
    p.applySnapshot(snap(1000, 0));
    p.applySnapshot(snap(1100, 10));
    p.applySnapshot(snap(1050, 99)); // late: ignored
    p.applySnapshot({ ...snap(1200, 99), id: 'someone else' });
    p.update(0.016, 1100 + REMOTE_DELAY_MS - 50); // 50 ms into the pair
    expect(p.snapshot().x).toBeCloseTo(5, 6);
    p.update(0.016, 5000);
    expect(p.snapshot().x).toBe(10);
    expect(p.isLocal).toBe(false);
    expect(obstacleOf(p.snapshot())).toEqual({ id: 'friend', x: 10, z: 0, level: 0, radius: 0.25 });
    p.dispose();
    p.applySnapshot(snap(9000, 50));
    p.update(0.016, 20000);
    expect(p.snapshot().x).toBe(10);
  });
});

describe('agents give way to the owner', () => {
  const person = { x: 0, z: 1, radius: 0.25 };
  it('an agent walking toward a person slows right down, and does not for one behind it or far away', () => {
    const ahead = yieldSpeed({ x: 0, z: 0, yaw: 0 }, person);
    expect(ahead).toBeLessThan(0.7);
    expect(yieldSpeed({ x: 0, z: 0, yaw: Math.PI }, person)).toBe(1); // facing away
    expect(yieldSpeed({ x: 0, z: -3, yaw: 0 }, person)).toBe(1); // far
    expect(yieldSpeed({ x: 0, z: 0.7, yaw: 0 }, person)).toBeCloseTo(0.12, 2); // all but waiting
  });

  it('is pushed out to the contact distance and never inside the person', () => {
    expect(yieldPush({ x: 0, z: 3 }, person)).toEqual({ x: 0, z: 0 });
    const p = yieldPush({ x: 0, z: 1.2 }, person);
    expect(Math.hypot(0 + p.x - person.x, 1.2 + p.z - person.z)).toBeCloseTo(
      person.radius + YIELD_GAP,
      6,
    );
    expect(yieldPush({ x: 0.3, z: 1 }, person).x).toBeGreaterThan(0);
  });
});
