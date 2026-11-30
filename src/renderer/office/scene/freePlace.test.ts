// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { growthMetres, MAX_ROOM_LEVEL } from '@shared/roomStyle/levels';
import { itemOf, OFFICE_ITEMS, fitProblem, type OfficeItem } from '@shared/roomStyle/shop';
import { slotInfo } from '@shared/roomStyle/slots';
import { ALL_THEMES } from '@shared/roomStyle/themes';
import { placed, supportMet, type PlacedDecor } from '@shared/roomStyle/style';
import type { FreeAt } from '@shared/roomStyle/free';
import { decorSpots, itemFloorRect, reachableSpots, standingSpots } from './decorSlots';
import { layoutOffice, MAX_TESTED_AGENTS, type OfficeLayout } from './deskLayout';
import {
  aimAt,
  checkPlacement,
  fitNear,
  floorRectOf,
  NAV_PAD,
  hasLegacyPieces,
  migrateDecor,
  placeWorld,
  resolveArrangement,
  shellBoxes,
  type Arrangement,
  type PlaceWorld,
  type Ray3,
} from './freePlace';
import { NavGrid } from './navGrid';

const item = (id: string): OfficeItem => {
  const i = itemOf(id);
  if (!i) throw new Error(`no item ${id}`);
  return i;
};
const layoutOf = (n: number, level: number): OfficeLayout =>
  layoutOffice(n, { grow: { x: growthMetres(level), z: growthMetres(level) } });
const NS = [0, 1, 2, 4, 6, 9, 12];
const LEVELS = Array.from({ length: MAX_ROOM_LEVEL }, (_, i) => i + 1);
const floorAt = (x: number, z: number, q = 0): FreeAt => ({ k: 'floor', x, z, q });
const arrOf = (world: PlaceWorld, decor: Record<string, PlacedDecor>, level = 10): Arrangement =>
  resolveArrangement(world, decor, level).arrangement;

/** A ray from the camera's side (looking in from +x, +z, down) through a point of the room */
function rayTo(x: number, y: number, z: number): Ray3 {
  const o = { x: x + 12, y: y + 14, z: z + 12 };
  const len = Math.hypot(x - o.x, y - o.y, z - o.z);
  return { ox: o.x, oy: o.y, oz: o.z, dx: (x - o.x) / len, dy: (y - o.y) / len, dz: (z - o.z) / len };
}

describe('the floor: any open space, by the same rules as the old spots', () => {
  const layout = layoutOf(4, 1);
  const world = placeWorld(layout);
  const empty = arrOf(world, {});
  const plant = item('pottedPlant');

  it('refuses a place outside the room', () => {
    expect(checkPlacement(world, empty, plant, floorAt(-0.5, 3)).code).toBe('outside');
    expect(checkPlacement(world, empty, plant, floorAt(layout.width + 0.1, 3)).code).toBe('outside');
    expect(checkPlacement(world, empty, plant, floorAt(3, layout.depth - 0.1)).code).toBe('outside');
  });

  it('refuses a place on a desk or on the furniture', () => {
    const desk = layout.slots[0]!;
    expect(checkPlacement(world, empty, plant, floorAt(desk.center.x, desk.center.z)).ok).toBe(false);
    const sofa = layout.furniture.find((f) => f.kind === 'sofa' && f.footprint)!;
    const c = sofa.footprint!;
    const r = checkPlacement(world, empty, plant, floorAt((c.minX + c.maxX) / 2, (c.minZ + c.maxZ) / 2));
    expect(r.ok).toBe(false);
    expect(r.text.length).toBeGreaterThan(0);
  });

  it('keeps the lane in front of the door clear, with the words that say so', () => {
    const r = checkPlacement(world, empty, plant, floorAt(layout.door.x, 1.0));
    expect(r.ok).toBe(false);
    expect(r.code).toBe('door');
  });

  it('leaves open floor for a piece at every level and every desk count (Level 1 included)', () => {
    for (const level of LEVELS)
      for (const n of NS) {
        const l = layoutOf(n, level);
        const w = placeWorld(l);
        const arr = arrOf(w, {});
        let open = 0;
        for (let x = 0.3; x < l.width; x += 0.4)
          for (let z = 0.3; z < l.depth; z += 0.4)
            if (checkPlacement(w, arr, plant, floorAt(x, z)).ok) open++;
        expect(open, `Level ${level}, ${n} desks`).toBeGreaterThan(8);
      }
  }, 60000);

  it('refuses a piece that overlaps another, lets two touch, and lets a rug lie under a piece', () => {
    const w = world;
    // find an open spot for a plant
    let spot: FreeAt | null = null;
    for (let x = 0.4; x < layout.width && !spot; x += 0.2)
      for (let z = 0.4; z < layout.depth && !spot; z += 0.2)
        if (checkPlacement(w, empty, plant, floorAt(x, z)).ok) spot = floorAt(Math.round(x * 10) / 10, Math.round(z * 10) / 10);
    expect(spot).not.toBeNull();
    const arr = arrOf(w, { p1: placed('pottedPlant', null, 0, spot!) });
    expect(checkPlacement(w, arr, plant, spot!).code).toBe('piece');
    expect(checkPlacement(w, arr, plant, floorAt(spot!.x + 0.4, spot!.z)).code).not.toBe('piece');
    // a rug may lie under it
    const rug = item('rugSquare');
    expect(checkPlacement(w, arr, rug, spot!).code).not.toBe('piece');
  });

  it('keeps rugs off the desks and off each other, but lets one lie under furniture', () => {
    const rug = item('rugSquare');
    const desk = layout.slots[0]!;
    expect(checkPlacement(world, empty, rug, floorAt(desk.center.x, desk.center.z)).code).toBe('rug_desk');
    const sofa = layout.furniture.find((f) => f.kind === 'sofa' && f.footprint)!;
    const c = sofa.footprint!;
    // under the room's own sofa: fine (a rug lies under things)
    const underSofa = checkPlacement(world, empty, rug, floorAt((c.minX + c.maxX) / 2, (c.minZ + c.maxZ) / 2));
    expect(underSofa.code === 'ok' || underSofa.code === 'rug_desk' || underSofa.code === 'outside').toBe(true);
    let spot: FreeAt | null = null;
    for (let x = 1; x < layout.width - 1 && !spot; x += 0.2)
      for (let z = 1; z < layout.depth - 1 && !spot; z += 0.2)
        if (checkPlacement(world, empty, rug, floorAt(Math.round(x * 10) / 10, Math.round(z * 10) / 10)).ok)
          spot = floorAt(Math.round(x * 10) / 10, Math.round(z * 10) / 10);
    expect(spot, 'a rug has somewhere to lie').not.toBeNull();
    const arr = arrOf(world, { p1: placed('rugSquare', null, 0, spot!) });
    expect(checkPlacement(world, arr, rug, spot!).code).toBe('piece');
    // a piece may stand on the rug, and a rug under a piece
    expect(checkPlacement(world, arr, item('pottedPlant'), spot!).code).not.toBe('piece');
  });

  it('turns the footprint with the quarter turns (a bookcase turned stands on its other side)', () => {
    const b = item('bookcaseOpenLow');
    const a = floorRectOf(b, { x: 5, z: 5, q: 0 });
    const t = floorRectOf(b, { x: 5, z: 5, q: 1 });
    expect(a.maxX - a.minX).toBeCloseTo(0.8);
    expect(t.maxX - t.minX).toBeCloseTo(0.5);
    expect(t.maxZ - t.minZ).toBeCloseTo(0.8);
  });

  it('reads a room of a hundred pieces in a blink (once per edit, not once per pointer move)', () => {
    const l = layoutOf(6, 10);
    const w = placeWorld(l);
    const decor: Record<string, PlacedDecor> = {};
    let k = 0;
    let arr = arrOf(w, decor);
    for (let x = 0.4; x < l.width && k < 100; x += 0.5)
      for (let z = 0.4; z < l.depth && k < 100; z += 0.5) {
        const at = floorAt(Math.round(x * 10) / 10, Math.round(z * 10) / 10);
        if (!checkPlacement(w, arr, plant, at).ok) continue;
        decor[`p${++k}`] = placed('pottedPlant', null, 0, at);
        arr = arrOf(w, decor);
      }
    expect(k).toBeGreaterThan(40);
    const t0 = performance.now();
    const res = resolveArrangement(w, decor, 10);
    const ms = performance.now() - t0;
    expect(res.shown.length).toBe(k);
    expect(ms).toBeLessThan(150);
  });

  it('is cheap: a thousand checks over a twelve-desk room in well under a second', () => {
    const l = layoutOf(12, 1);
    const w = placeWorld(l);
    const arr = arrOf(w, {});
    const t0 = performance.now();
    let n = 0;
    for (let i = 0; i < 1000; i++) {
      checkPlacement(w, arr, plant, floorAt(0.3 + ((i * 37) % 100) * 0.1, 0.3 + (Math.floor(i / 10) % 100) * 0.1));
      n++;
    }
    const ms = performance.now() - t0;
    expect(n).toBe(1000);
    expect(ms).toBeLessThan(800);
  });
});

describe('every place a person stands stays reachable, at every level and desk count', () => {
  function fill(layout: OfficeLayout): { decor: Record<string, PlacedDecor>; rects: ReturnType<typeof floorRectOf>[] } {
    const w = placeWorld(layout);
    const decor: Record<string, PlacedDecor> = {};
    const rects: ReturnType<typeof floorRectOf>[] = [];
    let arr = arrOf(w, decor);
    let k = 0;
    for (const id of ['loungeSofaLong', 'loungeDesignSofa', 'bookcaseOpen', 'fernBig', 'trunkTable', 'pottedPlant']) {
      const it = item(id);
      for (let q = 0; q < 2; q++)
        for (let x = 0.4; x < layout.width; x += 0.6)
          for (let z = 0.4; z < layout.depth; z += 0.6) {
            const at = floorAt(Math.round(x * 10) / 10, Math.round(z * 10) / 10, q);
            if (!checkPlacement(w, arr, it, at).ok) continue;
            decor[`p${++k}`] = placed(id, null, 0, at);
            rects.push(floorRectOf(it, at));
            arr = arrOf(w, decor);
          }
    }
    return { decor, rects };
  }

  for (const level of [1, 2, 4, 6, 8, 10])
    for (const n of NS) {
      it(`Level ${level}, ${n} desks`, () => {
        const layout = layoutOf(n, level);
        const { decor, rects } = fill(layout);
        const stops = standingSpots(layout);
        const base = reachableSpots(new NavGrid({ width: layout.width, depth: layout.depth, obstacles: layout.obstacles }), layout, stops);
        const after = reachableSpots(
          new NavGrid({ width: layout.width, depth: layout.depth, obstacles: [...layout.obstacles, ...rects.map((r) => ({ minX: r.minX - NAV_PAD, maxX: r.maxX + NAV_PAD, minZ: r.minZ - NAV_PAD, maxZ: r.maxZ + NAV_PAD }))] }),
          layout,
          stops,
        );
        stops.forEach((_, i) => {
          if (base[i]) expect(after[i], `stop ${i}`).toBe(true);
        });
        // and nothing stands on a desk, on the furniture or in a zone
        const w = placeWorld(layout);
        for (const r of rects) {
          expect(w.blockers.some((o) => o.minX < r.maxX - 0.01 && o.maxX > r.minX + 0.01 && o.minZ < r.maxZ - 0.01 && o.maxZ > r.minZ + 0.01)).toBe(false);
        }
        // the room reads back the same: nothing is hidden
        const res = resolveArrangement(w, decor, 10);
        expect(res.hidden).toEqual([]);
        expect(res.shown.length).toBe(Object.keys(decor).length);
      });
    }
});

describe('the wall: any free stretch, at a height in the band', () => {
  const layout = layoutOf(4, 3);
  const world = placeWorld(layout);
  const arr = arrOf(world, {});
  const print = item('frameSquare');

  function freeAlong(wall: 'z0' | 'x0', it: OfficeItem, a: Arrangement = arr, y = 1.6): FreeAt | null {
    const length = wall === 'z0' ? layout.width : layout.depth;
    for (let x = 0.3; x < length; x += 0.05) {
      const at: FreeAt = { k: 'wall', wall, x: Math.round(x * 100) / 100, z: 0, y, q: 0 };
      if (checkPlacement(world, a, it, at).ok) return at;
    }
    return null;
  }

  it('finds free wall on both walls', () => {
    expect(freeAlong('z0', print)).not.toBeNull();
    expect(freeAlong('x0', print)).not.toBeNull();
  });

  it('refuses the window (and its curtains), the door and what already hangs there', () => {
    const zc = layout.windows[0]!;
    expect(checkPlacement(world, arr, print, { k: 'wall', wall: 'x0', x: zc, z: 0, y: 1.6, q: 0 }).code).toBe('window');
    expect(checkPlacement(world, arr, print, { k: 'wall', wall: 'z0', x: layout.door.x, z: 0, y: 1.6, q: 0 }).ok).toBe(false);
    const at = freeAlong('z0', print)!;
    const withOne = arrOf(world, { p1: placed('frameSquare', null, 0, at) });
    expect(checkPlacement(world, withOne, print, at).code).toBe('piece');
    // beside it, touching, is fine
    expect(checkPlacement(world, withOne, print, { ...at, x: at.x + 0.5 }).code).not.toBe('piece');
  });

  it('keeps a piece in the band pictures hang in, and inside the wall', () => {
    const at = freeAlong('z0', print)!;
    expect(checkPlacement(world, arr, print, { ...at, y: 0.7 }).code).toBe('too_low');
    expect(checkPlacement(world, arr, print, { ...at, y: 2.5 }).code).toBe('too_high');
    expect(checkPlacement(world, arr, print, { ...at, x: -0.2 }).code).toBe('outside');
    expect(checkPlacement(world, arr, print, { ...at, x: layout.width + 0.2 }).code).toBe('outside');
  });

  it('hangs coat hooks only by the door', () => {
    const hooks = item('coatHooks');
    expect(checkPlacement(world, arr, hooks, { k: 'wall', wall: 'x0', x: 1.2, z: 0, y: 1.5, q: 0 }).code).toBe('wrong_wall');
  });

  it('keeps off the pieces the theme hangs on the wall', () => {
    const theme = ALL_THEMES.find((t) => shellBoxes(layout, t).length > 0);
    expect(theme, 'some theme hangs something thick on a wall').toBeDefined();
    const boxes = shellBoxes(layout, theme!);
    const b = boxes[0]!;
    const along = (b.from + b.to) / 2;
    const y = (b.y0 + b.y1) / 2;
    const at: FreeAt = { k: 'wall', wall: b.wall, x: along, z: 0, y: Math.min(2.2, Math.max(1.3, y)), q: 0 };
    const without = checkPlacement(world, arr, print, at);
    const withShell = checkPlacement(world, arr, print, at, { shell: boxes });
    if (without.ok) expect(withShell.code).toBe('wall_busy');
  });

  it('is not hung where a tall piece stands against the wall', () => {
    const tall = item('bookcaseOpen');
    // against a wall, anywhere free
    let at: FreeAt | null = null;
    let wall: 'z0' | 'x0' = 'z0';
    for (let x = 1; x < layout.width - 1 && !at; x += 0.1) {
      const t = floorAt(Math.round(x * 10) / 10, 0.03 + 0.25);
      if (checkPlacement(world, arr, tall, t).ok) at = t;
    }
    for (let z = 1; z < layout.depth - 1 && !at; z += 0.1) {
      const t = floorAt(0.03 + 0.25, Math.round(z * 10) / 10, 1);
      if (checkPlacement(world, arr, tall, t).ok) {
        at = t;
        wall = 'x0';
      }
    }
    expect(at, 'a bookcase can stand against the wall').not.toBeNull();
    const along = wall === 'z0' ? at!.x : at!.z;
    const withCase = arrOf(world, { p1: placed('bookcaseOpen', null, 0, at!) });
    const over = checkPlacement(world, withCase, print, { k: 'wall', wall, x: along, z: 0, y: 1.2, q: 0 });
    expect(over.ok).toBe(false);
    // above it is fine (the case is 1.7 m)
    const above = checkPlacement(world, withCase, print, { k: 'wall', wall, x: along, z: 0, y: 2.2, q: 0 });
    expect(above.code).not.toBe('piece');
  });
});

describe('tops: any free spot on a desk, a table, a shelf or a sill', () => {
  const layout = layoutOf(4, 2);
  const world = placeWorld(layout);
  const empty = arrOf(world, {});
  const mug = item('rubberDuck');

  it('finds a free spot on a desk, away from the monitor and the keyboard', () => {
    let found: FreeAt | null = null;
    for (let x = -0.4; x <= 0.4 && !found; x += 0.05)
      for (let z = -0.85; z <= 0.85 && !found; z += 0.05) {
        const at: FreeAt = { k: 'top', on: 'desk:0', x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100, q: 0 };
        if (checkPlacement(world, empty, mug, at).ok) found = at;
      }
    expect(found).not.toBeNull();
    // the middle of the desk is the monitor's
    expect(checkPlacement(world, empty, mug, { k: 'top', on: 'desk:0', x: -0.2, z: 0, q: 0 }).code).toBe('piece');
  });

  it('keeps a piece on its top (nothing hangs over an edge) and says so', () => {
    expect(checkPlacement(world, empty, mug, { k: 'top', on: 'desk:0', x: 0.6, z: 0.4, q: 0 }).code).toBe('off_top');
    expect(checkPlacement(world, empty, item('laptop'), { k: 'top', on: 'sill:0', x: 0, z: 0, q: 0 }).ok).toBe(false);
  });

  it('keeps two small things on a desk from overlapping, and lets them touch', () => {
    const at: FreeAt = { k: 'top', on: 'desk:0', x: -0.1, z: 0.6, q: 0 };
    expect(checkPlacement(world, empty, mug, at).ok).toBe(true);
    const arr = arrOf(world, { p1: placed('rubberDuck', null, 0, at) });
    expect(checkPlacement(world, arr, mug, at).code).toBe('piece');
    expect(checkPlacement(world, arr, mug, { ...at, x: at.x - 0.2 }).code).not.toBe('piece');
  });

  it('puts a sill thing on a window sill, and refuses it on a desk', () => {
    const herb = item('basilPot');
    // (a piece on a sill faces into the room: a quarter turn, so its depth is along the ledge's)
    expect(checkPlacement(world, empty, herb, { k: 'top', on: 'sill:0', x: 0, z: -0.2, q: 1 }).ok).toBe(true);
    expect(checkPlacement(world, empty, herb, { k: 'top', on: 'desk:0', x: -0.1, z: 0.6, q: 0 }).code).toBe('no_surface');
  });

  it('stands a small piece on the top of a table the owner put out, and follows the table when it moves', () => {
    const table = item('tableCoffee');
    let spot: FreeAt | null = null;
    for (let x = 0.6; x < layout.width - 1 && !spot; x += 0.2)
      for (let z = 0.6; z < layout.depth - 1 && !spot; z += 0.2)
        if (checkPlacement(world, empty, table, floorAt(Math.round(x * 10) / 10, Math.round(z * 10) / 10)).ok)
          spot = floorAt(Math.round(x * 10) / 10, Math.round(z * 10) / 10);
    expect(spot).not.toBeNull();
    const decor: Record<string, PlacedDecor> = { p1: placed('tableCoffee', null, 0, spot!) };
    const withTable = arrOf(world, decor);
    const onTop: FreeAt = { k: 'top', on: 'p1', x: 0, z: 0, q: 0 };
    expect(checkPlacement(world, withTable, mug, onTop).ok).toBe(true);
    decor.p2 = placed('rubberDuck', null, 0, onTop);
    const a = resolveArrangement(world, decor, 10);
    const duck = a.shown.find((r) => r.key === 'p2')!;
    expect(duck.spot.x).toBeCloseTo(spot!.x);
    expect(duck.spot.y).toBeCloseTo(table.top ?? table.height);
    // the table moves: the duck goes with it
    decor.p1 = placed('tableCoffee', null, 0, { ...spot!, x: spot!.x + 0.4 });
    const b = resolveArrangement(world, decor, 10);
    expect(b.shown.find((r) => r.key === 'p2')!.spot.x).toBeCloseTo(spot!.x + 0.4);
    // and without the table it is not shown
    delete decor.p1;
    const c = resolveArrangement(world, decor, 10);
    expect(c.shown.find((r) => r.key === 'p2')).toBeUndefined();
    expect(c.hidden.find((h) => h.key === 'p2')?.why).toBe('support');
  });
});

describe('the pointer: where a ray means a piece goes', () => {
  const layout = layoutOf(4, 2);
  const world = placeWorld(layout);
  const arr = arrOf(world, {});

  it('puts a floor piece under the ray, snapped to the grid', () => {
    const r = aimAt(world, arr, item('pottedPlant'), rayTo(7.03, 0, 6.97), 0);
    expect('aim' in r).toBe(true);
    if ('aim' in r) {
      expect(r.aim.at.k).toBe('floor');
      expect(r.aim.at.x).toBeCloseTo(7.0);
      expect(r.aim.at.z).toBeCloseTo(7.0);
    }
  });

  it('draws a piece up against a wall it is close to, facing into the room', () => {
    const left = aimAt(world, arr, item('bookcaseOpenLow'), rayTo(0.1, 0, 6.2), 0);
    expect('aim' in left && left.aim.at.q).toBe(1);
    if ('aim' in left) expect(floorRectOf(item('bookcaseOpenLow'), left.aim.at).minX).toBeCloseTo(0.03, 2);
    const right = aimAt(world, arr, item('bookcaseOpenLow'), rayTo(6.4, 0, 0.1), 0);
    expect('aim' in right && right.aim.at.q).toBe(0);
    if ('aim' in right) expect(floorRectOf(item('bookcaseOpenLow'), right.aim.at).minZ).toBeCloseTo(0.03, 2);
  });

  it('adds the owner’s turn to the way the place faces', () => {
    const r = aimAt(world, arr, item('bookcaseOpenLow'), rayTo(0.1, 0, 6.2), 1);
    expect('aim' in r && r.aim.at.q).toBe(2);
  });

  it('hangs a wall piece where the ray meets the wall, in steps, inside the band', () => {
    const r = aimAt(world, arr, item('frameSquare'), rayTo(6.012, 1.57, 0), 0);
    expect('aim' in r).toBe(true);
    if ('aim' in r) {
      expect(r.aim.at.k).toBe('wall');
      expect(r.aim.at.wall).toBe('z0');
      expect(r.aim.at.x).toBeCloseTo(6.0, 1);
      expect(r.aim.at.y).toBeCloseTo(1.6, 5);
    }
    // pointing near the floor of a wall lifts it into the band
    const low = aimAt(world, arr, item('frameSquare'), rayTo(6, 0.1, 0), 0);
    if ('aim' in low) expect(low.aim.at.y).toBeGreaterThanOrEqual(0.85 + 0.55 / 2 - 1e-6);
  });

  it('goes to the nearest top that takes the piece, and to none when there is none near', () => {
    const desk = layout.slots[0]!;
    const r = aimAt(world, arr, item('rubberDuck'), rayTo(desk.center.x, 0.6, desk.center.z), 0);
    expect('aim' in r && r.aim.at.on).toBe('desk:0');
    const far = aimAt(world, arr, item('rubberDuck'), rayTo(layout.width - 0.5, 0, 0.5), 0);
    // (nothing within reach there, or a desk top a long way off: either way a place or an honest
    // "none")
    expect('aim' in far || far.none === 'no_surface').toBe(true);
  });

  it('lets a round piece stand on a window sill: it takes the sill’s own facing, which is the one its footprint was measured for', () => {
    const sill = world.surfaces.find((s) => s.id === 'sill:0')!;
    const pot = item('basilPot');
    expect(pot.round).toBe(true);
    const r = aimAt(world, arr, pot, rayTo(sill.cx, sill.y, sill.cz - 0.2), 2);
    expect('aim' in r).toBe(true);
    if ('aim' in r) {
      expect(r.aim.at).toMatchObject({ k: 'top', on: 'sill:0', q: sill.natural });
      expect(checkPlacement(world, arr, pot, r.aim.at).ok).toBe(true);
    }
  });

  it('finds the nearest place that works when a piece is turned in place', () => {
    const b = item('bookcaseOpenLow');
    // a bookcase flush against the left wall, turned: it would stick into the wall, so it is nudged
    // out
    const flush: FreeAt = { k: 'floor', x: 0.03 + 0.25, z: 6.2, q: 1 };
    const turned: FreeAt = { ...flush, q: 0 };
    const w = world;
    const near = fitNear(w, arr, b, turned, 0.6);
    if (checkPlacement(w, arr, b, turned).ok) expect(near).toEqual(turned);
    else if (near) expect(checkPlacement(w, arr, b, near).ok).toBe(true);
  });
});

describe('a room dressed the old way', () => {
  // Every open spot of the layout filled with a piece the old rules allow.
  function dressed(n: number, level: number): Record<string, PlacedDecor> {
    const layout = layoutOf(n, level);
    const decor: Record<string, PlacedDecor> = {};
    const spots = decorSpots(layout).filter((s) => (slotInfo(s.id)?.minLevel ?? 99) <= level);
    // fill from the anchors out
    for (let pass = 0; pass < 6; pass++)
      for (const spot of spots) {
        if (decor[spot.id]) continue;
        const info = slotInfo(spot.id)!;
        if (!supportMet(info.support, decor)) continue;
        const wantRole = info.support?.role ?? null;
        void wantRole;
        const pick = OFFICE_ITEMS.find(
          (i) =>
            !i.retired &&
            i.minLevel <= level &&
            fitProblem(i, info) === null &&
            // the espresso machine needs the coffee station under it
            (spot.id !== 'ne.2' || i.role === 'coffee'),
        );
        if (pick) decor[spot.id] = placed(pick.id, null);
      }
    return decor;
  }

  for (const level of [2, 4, 6, 8, 10])
    for (const n of [0, 1, 2, 4, 6, 9, 12]) {
      it(`Level ${level}, ${n} desks: migrating changes nothing anyone can see, loses nothing, and is idempotent`, () => {
        const layout = layoutOf(n, level);
        const world = placeWorld(layout);
        const decor = dressed(n, level);
        const before = resolveArrangement(world, decor, level);
        expect(before.hidden.length, 'the old room shows what it showed').toBe(0);
        const m = migrateDecor(world, decor, level);
        expect(m.left).toEqual([]);
        expect(hasLegacyPieces(m.decor)).toBe(false);
        expect(Object.keys(m.decor).length).toBe(Object.keys(decor).length);
        const after = resolveArrangement(world, m.decor, level);
        expect(after.hidden, 'nothing hides after the move to free places').toEqual([]);
        const sig = (r: { item: OfficeItem; spot: { x: number; z: number; y: number; yaw: number } }): string =>
          `${r.item.id}|${r.spot.x.toFixed(3)}|${r.spot.z.toFixed(3)}|${r.spot.y.toFixed(3)}|${(((r.spot.yaw % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)).toFixed(3)}`;
        expect(after.shown.map(sig).sort()).toEqual(before.shown.map(sig).sort());
        // idempotent
        const again = migrateDecor(world, m.decor, level);
        expect(again.changed).toBe(false);
        expect(again.decor).toEqual(m.decor);
        // every floor piece took the same floor
        const rects = (res: typeof after): string[] =>
          res.shown.filter((r) => r.rect).map((r) => `${r.item.id}:${r.rect!.minX.toFixed(3)},${r.rect!.minZ.toFixed(3)},${r.rect!.maxX.toFixed(3)},${r.rect!.maxZ.toFixed(3)}`).sort();
        expect(rects(after)).toEqual(rects(before));
      });
    }

  it('moves a piece of the old layout where its spot was, exactly (the floor an item takes there)', () => {
    const layout = layoutOf(2, 6);
    const world = placeWorld(layout);
    const spot = decorSpots(layout).find((s) => s.id === 'island.sofa')!;
    const sofa = OFFICE_ITEMS.find((i) => i.role === 'sofa' && !i.retired)!;
    const table = OFFICE_ITEMS.find((i) => i.role === 'table' && !i.retired && i.minLevel <= 6)!;
    const rug = OFFICE_ITEMS.find((i) => i.role === 'rug' && !i.retired && i.minLevel <= 6 && fitProblem(i, slotInfo('rug.island')!) === null)!;
    const m = migrateDecor(world, { 'rug.island': placed(rug.id, null), 'island.table': placed(table.id, null), 'island.sofa': placed(sofa.id, null) }, 6);
    const [key, d] = Object.entries(m.decor).find(([, v]) => v.item === sofa.id)!;
    expect(/^p\d+$/.test(key)).toBe(true);
    const r = floorRectOf(sofa, d.at!);
    const expected = itemFloorRect(spot, sofa.size!);
    expect([r.minX, r.maxX, r.minZ, r.maxZ].map((v) => Math.round(v * 1000))).toEqual(
      [expected.minX, expected.maxX, expected.minZ, expected.maxZ].map((v) => Math.round(v * 1000)),
    );
  });

  it('leaves a piece whose spot this room has no place for, and keeps what stood on a piece that moved', () => {
    const layout = layoutOf(1, 2);
    const world = placeWorld(layout);
    const m = migrateDecor(world, { 'nowhere.1': placed('pottedPlant', null), 'surf.desk-0': placed('rubberDuck', null) }, 2);
    expect(m.left).toContain('nowhere.1');
    expect(m.decor['nowhere.1']).toBeDefined();
    const duck = Object.values(m.decor).find((d) => d.item === 'rubberDuck')!;
    expect(duck.at?.k).toBe('top');
    expect(duck.at?.on).toBe('desk:0');
  });

  it('reads a free piece and a legacy one side by side', () => {
    const layout = layoutOf(4, 4);
    const world = placeWorld(layout);
    const res = resolveArrangement(world, { 'surf.desk-0': placed('rubberDuck', null), p1: placed('pottedPlant', null, 0, floorAt(7, 7)) }, 4);
    expect(res.shown.length).toBe(2);
    expect(res.shown.find((r) => r.legacy)?.item.id).toBe('rubberDuck');
  });
});

describe('a layout that changes under free pieces', () => {
  it('hides a piece a new desk stands on, keeps it in the arrangement, and shows it again when the desk is gone', () => {
    const small = placeWorld(layoutOf(1, 4));
    // find a place that is open with one desk
    const plant = item('pottedPlant');
    const arr = arrOf(small, {});
    const l1 = small.layout;
    let spot: FreeAt | null = null;
    const bigWorld = placeWorld(layoutOf(12, 4));
    for (let x = 0.4; x < l1.width && !spot; x += 0.2)
      for (let z = 0.4; z < l1.depth && !spot; z += 0.2) {
        const at = floorAt(Math.round(x * 10) / 10, Math.round(z * 10) / 10);
        if (checkPlacement(small, arr, plant, at).ok && !checkPlacement(bigWorld, arrOf(bigWorld, {}), plant, at).ok) spot = at;
      }
    expect(spot, 'a place that a bigger crew takes').not.toBeNull();
    const decor = { p1: placed('pottedPlant', null, 0, spot!) };
    expect(resolveArrangement(small, decor, 4).shown.length).toBe(1);
    const grown = resolveArrangement(bigWorld, decor, 4);
    expect(grown.shown.length).toBe(0);
    expect(grown.hidden.map((h) => h.key)).toEqual(['p1']);
    expect(resolveArrangement(small, decor, 4).shown.length).toBe(1);
  });

  it('covers every desk count the layout supports', () => {
    expect(MAX_TESTED_AGENTS).toBeGreaterThanOrEqual(12);
  });
});

describe('a pod table', () => {
  it('keeps the owner’s pieces off the pod’s lamp, and the lounge table free as it was', () => {
    const world = placeWorld(layoutOffice(12));
    const pods = world.surfaces.filter((s) => s.id.startsWith('furn:pod-table-'));
    expect(pods).toHaveLength(2);
    for (const s of pods) {
      expect(s.props).toHaveLength(1);
      const lamp = s.props[0]!;
      // the lamp stands on the table top
      expect(lamp.minX).toBeGreaterThanOrEqual(-s.hw);
      expect(lamp.maxX).toBeLessThanOrEqual(s.hw);
      expect(lamp.minZ).toBeGreaterThanOrEqual(-s.hd);
      expect(lamp.maxZ).toBeLessThanOrEqual(s.hd);
    }
    const lounge = world.surfaces.find((s) => s.id === 'furn:coffee-table');
    expect(lounge?.props).toEqual([]);
  });
});
