import { describe, expect, it } from 'vitest';
import { sideDoorPlacements } from './decorSlots';
import { layoutOffice } from './deskLayout';
import {
  PASS_BEYOND,
  PASS_SPEED,
  behindWall,
  classifyMove,
  entryPass,
  exitPass,
  intoWall,
  passOffset,
  standDistance,
} from './doorWalk';

const rooms = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
const doors = sideDoorPlacements(layoutOffice(4));
const left = doors.find((d) => d.slot.side === 'left')!;
const right = doors.find((d) => d.slot.side === 'right')!;

describe('the walk through a door: routes', () => {
  it('goes into the wall from the stand: -z for the right wall, -x for the left', () => {
    expect(intoWall(right)).toEqual({ dx: 0, dz: -1 });
    expect(intoWall(left)).toEqual({ dx: -1, dz: 0 });
    expect(standDistance(right)).toBeCloseTo(right.stand.z);
    expect(standDistance(left)).toBeCloseTo(left.stand.x);
  });

  it('an exit runs from the stand to past the wall, and ends hidden; the stand is where the line meets the wall', () => {
    for (const door of [left, right]) {
      const pass = exitPass(door);
      expect(pass.from).toBe(0);
      expect(pass.to).toBeCloseTo(standDistance(door) + PASS_BEYOND);
      expect(pass.endsHidden).toBe(true);
      expect(pass.seconds).toBeCloseTo(pass.to / PASS_SPEED);
      // the line from the stand along the direction reaches the doorway point past the wall
      const end = {
        x: door.stand.x + pass.dx * pass.to,
        z: door.stand.z + pass.dz * pass.to,
      };
      expect(end.x).toBeCloseTo(door.slot.wall === 'x0' ? -PASS_BEYOND : door.stand.x);
      expect(end.z).toBeCloseTo(door.slot.wall === 'z0' ? -PASS_BEYOND : door.stand.z);
      // and it stays in the doorway: the line is along the door's middle
      if (door.slot.wall === 'z0') expect(end.x).toBeCloseTo(door.along);
      else expect(end.z).toBeCloseTo(door.along);
    }
  });

  it('an entry is the exit run backwards: from behind the wall in to the stand', () => {
    for (const door of [left, right]) {
      const out = exitPass(door);
      const into = entryPass(door);
      expect(into.dx).toBeCloseTo(-out.dx);
      expect(into.dz).toBeCloseTo(-out.dz);
      expect(into.from).toBeCloseTo(-out.to);
      expect(into.to).toBe(0);
      expect(into.endsHidden).toBe(false);
      // it starts behind the wall and ends on the stand
      const start = {
        x: door.stand.x + into.dx * into.from,
        z: door.stand.z + into.dz * into.from,
      };
      expect(door.slot.wall === 'z0' ? start.z : start.x).toBeCloseTo(-PASS_BEYOND);
    }
  });

  it('hides the labels exactly while the body is behind the wall', () => {
    const out = exitPass(right);
    expect(behindWall(out, 0)).toBe(false);
    expect(behindWall(out, out.wallAt - 0.2)).toBe(false);
    expect(behindWall(out, out.wallAt + 0.1)).toBe(true);
    expect(behindWall(out, out.to)).toBe(true);
    const into = entryPass(right);
    expect(behindWall(into, into.from)).toBe(true);
    expect(behindWall(into, into.wallAt - 0.1)).toBe(true);
    expect(behindWall(into, into.wallAt + 0.3)).toBe(false);
    expect(behindWall(into, 0)).toBe(false);
  });

  it('eases from start to end, never going backwards, in a walk of a second or so', () => {
    for (const pass of [exitPass(left), entryPass(right)]) {
      expect(passOffset(pass, 0)).toBeCloseTo(pass.from);
      expect(passOffset(pass, 1)).toBeCloseTo(pass.to);
      let last = passOffset(pass, 0);
      for (let t = 0.05; t <= 1.0001; t += 0.05) {
        const v = passOffset(pass, t);
        expect(pass.to >= pass.from ? v >= last - 1e-9 : v <= last + 1e-9).toBe(true);
        last = v;
      }
      expect(pass.seconds).toBeGreaterThan(0.5);
      expect(pass.seconds).toBeLessThan(2);
    }
  });
});

describe('what to show when an agent changes room', () => {
  it('leaves through the door that faces the new room when it was in the shown room', () => {
    expect(classifyMove(rooms, 'b', 'b', 'c')).toEqual({ kind: 'leave', side: 'right' });
    expect(classifyMove(rooms, 'b', 'b', 'a')).toEqual({ kind: 'leave', side: 'left' });
    // a far room is the same door
    expect(classifyMove(rooms, 'a', 'a', 'd')).toEqual({ kind: 'leave', side: 'right' });
  });

  it('arrives through the door that faces the room it came from when it is in the shown room now', () => {
    expect(classifyMove(rooms, 'b', 'a', 'b')).toEqual({ kind: 'arrive', side: 'left' });
    expect(classifyMove(rooms, 'b', 'c', 'b')).toEqual({ kind: 'arrive', side: 'right' });
    expect(classifyMove(rooms, 'd', 'a', 'd')).toEqual({ kind: 'arrive', side: 'left' });
  });

  it('shows nothing for a move between rooms that are not on screen, no move, or an agent with no room', () => {
    expect(classifyMove(rooms, 'a', 'b', 'c')).toBeNull();
    expect(classifyMove(rooms, 'b', 'b', 'b')).toBeNull();
    expect(classifyMove(rooms, null, 'a', 'b')).toBeNull();
    expect(classifyMove(rooms, 'b', 'b', null)).toBeNull();
    expect(classifyMove(rooms, 'b', null, 'b')).toBeNull();
    // a room that is not in the row has no door to go through
    expect(classifyMove(rooms, 'b', 'b', 'zzz')).toBeNull();
    expect(classifyMove(rooms, 'b', 'zzz', 'b')).toBeNull();
  });
});
