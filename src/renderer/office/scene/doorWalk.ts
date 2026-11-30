// An agent walking through a side door (the connected rooms), as pure routes

import type { DoorSide } from '@shared/roomRow';
import { sideToward } from '@shared/roomRow';
import type { SideDoorPlacement } from './decorSlots';

export const PASS_BEYOND = 0.55;
/** How fast the scripted stretch walks (m/s), a little under the crowd's walk */
export const PASS_SPEED = 1.1;

// A scripted walk along a straight line
export interface DoorPass {
  dx: number;
  dz: number;
  from: number;
  to: number;
  seconds: number;
  // The offset at which the body is at the wall plane (past it, behind the wall, the labels are
  // hidden).
  wallAt: number;
  // True when the walk ends behind the wall (an exit: the character is hidden when it ends).
  endsHidden: boolean;
}

// The unit vector from the room into the wall at this door (from the stand toward the doorway).
export function intoWall(door: SideDoorPlacement): { dx: number; dz: number } {
  return door.slot.wall === 'z0' ? { dx: 0, dz: -1 } : { dx: -1, dz: 0 };
}

export function standDistance(door: SideDoorPlacement): number {
  return door.slot.wall === 'z0' ? door.stand.z : door.stand.x;
}

export function exitPass(door: SideDoorPlacement): DoorPass {
  const wall = standDistance(door);
  const { dx, dz } = intoWall(door);
  const to = wall + PASS_BEYOND;
  return { dx, dz, from: 0, to, seconds: to / PASS_SPEED, wallAt: wall, endsHidden: true };
}

export function entryPass(door: SideDoorPlacement): DoorPass {
  const wall = standDistance(door);
  const out = intoWall(door);
  const from = -(wall + PASS_BEYOND);
  // walking INTO the room: the opposite of the way out, so the offset runs from behind the wall up
  // to nothing
  return {
    dx: -out.dx,
    dz: -out.dz,
    from,
    to: 0,
    seconds: -from / PASS_SPEED,
    wallAt: -wall,
    endsHidden: false,
  };
}

export function behindWall(pass: DoorPass, offset: number): boolean {
  return pass.endsHidden ? offset > pass.wallAt - 0.05 : offset < pass.wallAt + 0.05;
}

export function passOffset(pass: DoorPass, t: number): number {
  const k = Math.min(1, Math.max(0, t));
  return pass.from + (pass.to - pass.from) * (k * k * (3 - 2 * k) * 0.35 + k * 0.65);
}

export type DoorMove = { kind: 'leave' | 'arrive'; side: DoorSide };

export function classifyMove(
  rooms: readonly { id: string }[],
  current: string | null,
  from: string | null,
  to: string | null,
): DoorMove | null {
  if (current === null || from === to) return null;
  if (from === current && to !== null) {
    const side = sideToward(rooms, current, to);
    return side ? { kind: 'leave', side } : null;
  }
  if (to === current && from !== null) {
    const side = sideToward(rooms, current, from);
    return side ? { kind: 'arrive', side } : null;
  }
  return null;
}
