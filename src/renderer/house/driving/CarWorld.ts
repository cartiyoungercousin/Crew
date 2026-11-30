// What a driven car runs into (Crew House driving), taken from the player's collision world

import { OUTDOOR_KINDS, roomsOf, type Blueprint } from '@shared/home/blueprint';
import { rotateY, type Rect } from '@shared/home/geometry';
import type { Solid } from '../player/collisionPlan';
import type { CollisionWorld } from '../player/CollisionWorld';
import { TERRAIN_Y } from '../world/moduleIndex';
import type { Box, Disc, DriveWorld } from './carMotion';

const CELL = 5;
const TOP = 2.6;
/** Nothing whose top is under this is in a car's way (a cellar's walls, a flat stone) */
const BOTTOM = -0.12;

// The rooms of the ground floor a car may not enter (world rectangles): everything indoors but the
// garage.
export function closedRooms(
  bp: Blueprint,
  expansions: readonly string[],
  frame: { x: number; z: number; yaw: number },
): Rect[] {
  return roomsOf(bp, expansions, 0)
    .filter((r) => !OUTDOOR_KINDS.includes(r.kind) && r.kind !== 'garage')
    .map(({ rect }) => {
      const a = rotateY(rect.minX, rect.minZ, frame.yaw);
      const b = rotateY(rect.maxX, rect.maxZ, frame.yaw);
      return {
        minX: frame.x + Math.min(a.x, b.x),
        maxX: frame.x + Math.max(a.x, b.x),
        minZ: frame.z + Math.min(a.z, b.z),
        maxZ: frame.z + Math.max(a.z, b.z),
      };
    });
}

export class CarWorld implements DriveWorld {
  readonly bounds: Rect;
  private readonly grid = new Map<number, Box[]>();
  /** the people and the small things on the floor, set by whoever knows where they are */
  people: readonly Disc[] = [];
  self: string | null = null;
  garagesOpen = false;

  constructor(
    solids: readonly Solid[],
    private readonly collision: CollisionWorld,
    closed: readonly Rect[] = [],
    posts: readonly { x: number; z: number }[] = [],
  ) {
    this.bounds = collision.bounds;
    for (const s of solids) if (s.y1 > BOTTOM && s.y0 < TOP) this.put(s);
    for (const p of posts)
      this.put({ x: p.x, z: p.z, hx: 0.08, hz: 0.08, yaw: 0, y0: TERRAIN_Y, y1: TERRAIN_Y + 0.8 });
    for (const r of closed)
      this.put({
        x: (r.minX + r.maxX) / 2,
        z: (r.minZ + r.maxZ) / 2,
        hx: (r.maxX - r.minX) / 2,
        hz: (r.maxZ - r.minZ) / 2,
        yaw: 0,
        y0: -0.3,
        y1: TOP,
      });
  }

  private put(b: Box): void {
    const c = Math.abs(Math.cos(b.yaw));
    const s = Math.abs(Math.sin(b.yaw));
    const ex = b.hx * c + b.hz * s;
    const ez = b.hx * s + b.hz * c;
    for (let i = Math.floor((b.x - ex) / CELL); i <= Math.floor((b.x + ex) / CELL); i++)
      for (let k = Math.floor((b.z - ez) / CELL); k <= Math.floor((b.z + ez) / CELL); k++) {
        const key = i * 4096 + k;
        const list = this.grid.get(key);
        if (list) list.push(b);
        else this.grid.set(key, [b]);
      }
  }

  *boxes(x: number, z: number, r: number): Generator<Box> {
    const i0 = Math.floor((x - r) / CELL);
    const i1 = Math.floor((x + r) / CELL);
    const k0 = Math.floor((z - r) / CELL);
    const k1 = Math.floor((z + r) / CELL);
    // (a long fence is in several cells: seen twice it costs a second look, no more)
    for (let i = i0; i <= i1; i++)
      for (let k = k0; k <= k1; k++) yield* this.grid.get(i * 4096 + k) ?? [];
    for (const g of this.collision.gates.values()) {
      if (g.id === this.self) continue;
      // a garage door or the drawbridge lets a car through when it is open; a house door never does
      if (!g.closed && /^(garage|castle-gate|car):/.test(g.id)) continue;
      if (this.garagesOpen && g.id.startsWith('garage:')) continue;
      const b = g.solid;
      if (b.y1 <= BOTTOM || b.y0 >= TOP) continue;
      if (Math.hypot(b.x - x, b.z - z) > r + Math.hypot(b.hx, b.hz)) continue;
      yield b;
    }
  }

  discs(): readonly Disc[] {
    return this.people;
  }

  ground(x: number, z: number, y: number): number | null {
    return this.collision.groundHeight(x, z, y, 0.14);
  }
}
