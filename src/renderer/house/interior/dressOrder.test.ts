import { describe, expect, it } from 'vitest';
import { TIER_IDS, type TierId } from '@shared/home/blueprint';
import { loadBlueprints } from '@shared/home/blueprints';
import type { Rect } from '@shared/home/geometry';
import { RoomFloor, isInterior } from '@shared/home/interiorRules';
import type { PlacedItem } from '@shared/home/layout';
import { placementContextFor } from '@shared/home/migrate';
import { boardObstacles, boardPlacement } from '../board/boardPlacement';
import { catalogLookup } from '../data/houseCatalog';
import { dressInputs } from './dressInputs.testutil';
import {
  dressRooms,
  floorBox,
  itemBox,
  overlaps,
  type DressItem,
  type DressPiece,
} from './dressPlan';

const bps = loadBlueprints();
const HUNG: Partial<Record<DressPiece['kind'], [number, number]>> = {
  art: [0, 0.45],
  clock: [0.2, 0.2],
  shelf: [0.5, 0.2],
  mirror: [0.3, 0.5],
  sconce: [0.12, 0.2],
  towelRail: [0.35, 0.2],
  barShelf: [0.6, 0.4],
  toolboard: [0.65, 0.4],
};
const TALL: readonly DressPiece['kind'][] = [
  'woodStove',
  'grandClock',
  'citrusTree',
  'wineRack',
  'telescope',
  'piano',
];

const ABOVE = 0.4;

function hungBox(p: DressPiece): Rect | null {
  const h = HUNG[p.kind];
  if (!h) return null;
  const half = p.kind === 'art' ? (p.width ?? 0.6) / 2 : h[0];
  const c = Math.abs(Math.cos(p.yaw)) > 0.5;
  return c
    ? { minX: p.x - half, maxX: p.x + half, minZ: p.z - 0.05, maxZ: p.z + 0.05 }
    : { minX: p.x - 0.05, maxX: p.x + 0.05, minZ: p.z - half, maxZ: p.z + half };
}
const grow = (r: Rect, by: number): Rect => ({
  minX: r.minX - by,
  maxX: r.maxX + by,
  minZ: r.minZ - by,
  maxZ: r.maxZ + by,
});
const rugBox = (p: DressPiece): Rect => {
  const along = Math.abs(Math.sin(p.yaw)) > 0.5;
  const w = (along ? (p.length ?? 1) : (p.width ?? 1)) / 2;
  const d = (along ? (p.width ?? 1) : (p.length ?? 1)) / 2;
  return { minX: p.x - w, maxX: p.x + w, minZ: p.z - d, maxZ: p.z + d };
};

// everything wrong with a house as it is drawn.
function troubles(tier: TierId): string[] {
  const bp = bps[tier];
  const { rooms, items, openings, blocks } = dressInputs(tier);
  const placed: PlacedItem[] = bp.starter.map((s) => ({ ...s, uid: s.key, variant: null }));
  const out: string[] = [];
  const spot = boardPlacement(bp, boardObstacles(bp, placed, catalogLookup));
  if (!spot) return ['no wall for the board'];
  const board: DressItem = {
    uid: 'board',
    itemId: 'boardScreen',
    category: 'decor',
    roomId: spot.roomId,
    level: 0,
    x: spot.x,
    z: spot.z,
    yaw: (spot.rot * Math.PI) / 180,
    w: spot.width,
    d: 0.1,
    dx: 0,
    dz: 0,
    height: 2,
    placeOn: 'wall',
    work: false,
  };
  const all = [...items, board];
  const pieces = dressRooms(rooms, all, openings, blocks);
  const ctx = placementContextFor(bp, [], catalogLookup);
  for (const room of ctx.rooms.filter((r) => isInterior(r))) {
    const mine = all.filter((i) => i.roomId === room.id);
    const dressed = pieces.filter((p) => p.roomId === room.id);
    const walls = [
      ...mine
        .filter((i) => i.placeOn === 'wall')
        .map((i) => ({ id: i.uid, box: itemBox(i), dress: false, foot: 0 })),
      ...dressed.flatMap((p) => {
        const box = hungBox(p);
        return box ? [{ id: p.id, box, dress: true, foot: p.y - ABOVE }] : [];
      }),
    ];
    const tall = [
      ...mine
        .filter((i) => i.placeOn === 'floor' && i.height > 1.3)
        .map((i) => ({ id: i.uid, box: itemBox(i), dress: false, top: i.height })),
      ...dressed
        .filter((p) => TALL.includes(p.kind))
        .map((p) => ({ id: p.id, box: floorBox(p) as Rect, dress: true, top: 3 })),
    ];
    for (const [n, a] of walls.entries()) {
      for (const b of walls.slice(n + 1))
        if (overlaps(grow(a.box, 0.02), b.box)) out.push(`${a.id} hangs over ${b.id}`);
      for (const t of tall)
        if ((a.dress || t.dress) && a.foot < t.top && overlaps(grow(a.box, 0.15), t.box))
          out.push(`${a.id} hangs behind ${t.id}`);
    }
    const rugs = [
      ...mine
        .filter((i) => i.category === 'rug' || /^(gameNook|readingNook)$/.test(i.itemId))
        .map((i) => ({ id: i.uid, box: itemBox(i), dress: false })),
      ...dressed
        .filter((p) => p.kind === 'areaRug' || p.kind === 'runner')
        .map((p) => ({ id: p.id, box: rugBox(p), dress: true })),
    ];
    for (const [n, a] of rugs.entries())
      for (const b of rugs.slice(n + 1))
        if ((a.dress || b.dress) && overlaps(grow(a.box, -0.02), b.box))
          out.push(`${a.id} lies on ${b.id}`);
    // the ways through the room, with the dressing standing in it
    const floor = new RoomFloor(room, ctx);
    const furniture = mine
      .filter(
        (i) => i.placeOn === 'floor' && i.category !== 'rug' && !/^(chair|stoolBar)/.test(i.itemId),
      )
      .map((i) => itemBox(i));
    const before = floor.missing(furniture).length;
    const stood = dressed.flatMap((p) => floorBox(p) ?? []);
    if (floor.missing([...furniture, ...stood]).length > before)
      out.push(`the dressing of ${room.id} narrows a way through`);
  }
  return out;
}

describe('the rooms as they are drawn', () => {
  for (const tier of TIER_IDS)
    it(`${tier}: nothing hangs over or behind anything, no rug lies on another, the ways stay open`, () => {
      expect(troubles(tier)).toEqual([]);
    });
});
