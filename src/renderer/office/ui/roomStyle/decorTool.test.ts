import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FreeAt } from '@shared/roomStyle/free';
import { freeTurnChoices, verdictFor } from '@shared/roomStyle/placement';
import { emptyStyle, moveFree, placeOwnedFree, removeFrom, type RoomStyle } from '@shared/roomStyle/style';
import type { OfficeController } from '../../OfficeController';
import { RoomDecor } from '../../scene/decor/RoomDecor';
import { layoutOffice } from '../../scene/deskLayout';
import { checkPlacement, resolveArrangement, type Ray3 } from '../../scene/freePlace';
import { ownedCards, shopCards, matchesQuery, categoriesOf } from './browseModel';
import { DecorController, DecorStore, hintFor, newKey } from './decorTool';
import { itemOf } from '@shared/roomStyle/shop';

function placeOwnedFreeOrThrow(style: RoomStyle, item: string, variant: string | null, at: FreeAt): RoomStyle {
  const r = placeOwnedFree(style, item, variant, at);
  if (!r.ok) throw new Error(`place refused: ${r.code}`);
  return r.style;
}
function moveFreeOrThrow(style: RoomStyle, from: string, at: FreeAt): RoomStyle {
  const r = moveFree(style, from, at);
  if (!r.ok) throw new Error(`move refused: ${r.code}`);
  return r.style;
}
function removeOrThrow(style: RoomStyle, key: string): RoomStyle {
  const r = removeFrom(style, key);
  if (!r.ok) throw new Error(`remove refused: ${r.code}`);
  return r.style;
}

// ---- the tool, driven the way the user drives it

function rayTo(x: number, y: number, z: number): Ray3 {
  const o = { x: x + 12, y: y + 14, z: z + 12 };
  const len = Math.hypot(x - o.x, y - o.y, z - o.z);
  return { ox: o.x, oy: o.y, oz: o.z, dx: (x - o.x) / len, dy: (y - o.y) / len, dz: (z - o.z) / len };
}

describe('the tool: free placement under the pointer', () => {
  const layout = layoutOffice(4, { grow: { x: 2, z: 2 } });
  let decor: RoomDecor;
  let style: RoomStyle;
  let calls: { name: string; args: Record<string, unknown> }[];
  let world: { x: number; y: number; z: number };
  let tool: DecorController;
  const store = new DecorStore();

  /** what main would answer to a call: the style after it */
  const answer = (next: RoomStyle) => {
    style = next;
    decor.apply(style.decor, style.level);
    return { ok: true as const, style, spent: 0 };
  };

  beforeEach(() => {
    vi.useFakeTimers();
    decor = new RoomDecor();
    decor.setLayout(layout);
    style = { ...emptyStyle(), level: 4, stash: { 'pottedPlant|': 2, 'rubberDuck|': 1, 'frameSquare|': 1, 'snakePlant|': 1, 'basilPot|': 1 } };
    decor.apply(style.decor, style.level);
    calls = [];
    world = { x: 8, y: 0, z: 8 };
    const office = {
      setDecorTool: () => undefined,
      scene: { decor, wake: () => undefined },
      decorRay: () => rayTo(world.x, world.y, world.z),
      decorPieceAt: () => null,
    } as unknown as OfficeController;
    const record =
      (name: string, make: (a: Record<string, unknown>) => RoomStyle) =>
      async (args: Record<string, unknown>) => {
        calls.push({ name, args });
        return answer(make(args));
      };
    (globalThis as unknown as { window: unknown }).window = {
      crew: {
        roomStyle: {
          place: record('place', (a) => placeOwnedFreeOrThrow(style, a.item as string, (a.variant ?? null) as string | null, a.at as FreeAt)),
          move: record('move', (a) => moveFreeOrThrow(style, a.from as string, a.at as FreeAt)),
          remove: record('remove', (a) => removeOrThrow(style, a.slotId as string)),
          restore: record('restore', (a) => ({ ...style, decor: a.decor as RoomStyle['decor'] })),
          turn: record('turn', () => style),
        },
      },
    };
    store.reset();
    tool = new DecorController({ office, roomId: () => 'room-a', style: () => style, beans: () => 100000, store });
  });
  afterEach(() => {
    tool.dispose();
    decor.dispose();
    vi.useRealTimers();
    delete (globalThis as unknown as { window?: unknown }).window;
  });

  const flush = async (): Promise<void> => {
    await vi.advanceTimersByTimeAsync(0);
  };
  // Point at a spot of the room's floor (or wall, or desk top) and let the tool work out what it
  // means
  const point = (x: number, y: number, z: number): void => {
    world = { x, y, z };
    tool.move(0, 0);
  };
  const openFloor = (id: string): { x: number; z: number } => {
    const w = decor.world!;
    const arr = decor.arrangement ?? resolveArrangement(w, {}, 10).arrangement;
    for (let x = 1.2; x < layout.width; x += 0.2)
      for (let z = 1.2; z < layout.depth; z += 0.2)
        if (checkPlacement(w, arr, itemOf(id)!, { k: 'floor', x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, q: 0 }).ok)
          return { x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10 };
    throw new Error('no open floor');
  };

  it('aims a plant at the open floor under the pointer: green, with the words that say how to place it', () => {
    tool.pick({ item: 'pottedPlant', variant: null, source: 'owned', from: null });
    const spot = openFloor('pottedPlant');
    point(spot.x, 0, spot.z);
    const st = tool.state;
    expect(st.aim?.verdict.ok).toBe(true);
    expect(st.aim?.at).toMatchObject({ k: 'floor', x: spot.x, z: spot.z });
    expect(hintFor(st)).toEqual({ text: 'Click to place · R to turn · Esc to cancel', tone: 'ok' });
    // the outline under it is drawn (the models are not loaded in this test, so there is no ghost
    // to tint)
    expect(decor.overlay.group.children.some((c) => c.visible)).toBe(true);
  });

  it('says why when the pointer is where it cannot stand: on a desk, outside the room, in the door lane', () => {
    tool.pick({ item: 'pottedPlant', variant: null, source: 'owned', from: null });
    const desk = layout.slots[0]!;
    point(desk.center.x, 0, desk.center.z);
    expect(tool.state.aim?.verdict.ok).toBe(false);
    expect(hintFor(tool.state)?.tone).toBe('no');
    expect(hintFor(tool.state)?.text).not.toMatch(/glowing/);
    point(layout.door.x, 0, 1.0);
    expect(tool.state.aim?.verdict.text).toBe('Keep the door clear.');
    // a click on a place it cannot go does nothing but say so
    expect(tool.click(0, 0)).toBe(true);
    expect(calls).toEqual([]);
    expect(tool.state.note).toBe('Keep the door clear.');
    point(-3, 0, 3);
    expect(tool.state.aim?.verdict.ok).toBe(false);
  });

  it('puts an owned piece down where the pointer is on a click, selects it, and can undo it', async () => {
    tool.pick({ item: 'pottedPlant', variant: null, source: 'owned', from: null });
    const spot = openFloor('pottedPlant');
    point(spot.x, 0, spot.z);
    expect(tool.click(0, 0)).toBe(true);
    await flush();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.name).toBe('place');
    expect(calls[0]!.args.at).toMatchObject({ k: 'floor', x: spot.x, z: spot.z });
    expect(tool.state.hand).toBeNull();
    expect(Object.keys(style.decor)).toHaveLength(1);
    expect(tool.state.selected).toBe(Object.keys(style.decor)[0]);
    expect(tool.state.undo?.label).toMatch(/Put down the potted plant/);
    await tool.undo();
    expect(calls.at(-1)!.name).toBe('restore');
    expect(Object.keys(style.decor)).toHaveLength(0);
  });

  it('puts the second piece beside the first, and refuses to put it on top', async () => {
    tool.pick({ item: 'pottedPlant', variant: null, source: 'owned', from: null });
    const spot = openFloor('pottedPlant');
    point(spot.x, 0, spot.z);
    void tool.click(0, 0);
    await flush();
    tool.pick({ item: 'pottedPlant', variant: null, source: 'owned', from: null });
    point(spot.x, 0, spot.z);
    expect(tool.state.aim?.verdict.text).toBe('Something is there already.');
  });

  it('hangs a picture on the wall under the pointer, with no turn control, and keeps it in the band', () => {
    tool.pick({ item: 'frameSquare', variant: null, source: 'owned', from: null });
    const w = decor.world!;
    const arr = decor.arrangement!;
    let x = 0;
    for (let c = 1; c < layout.width - 1; c += 0.1)
      if (checkPlacement(w, arr, itemOf('frameSquare')!, { k: 'wall', wall: 'z0', x: c, z: 0, y: 1.6, q: 0 }).ok) {
        x = c;
        break;
      }
    point(x, 1.6, 0);
    expect(tool.state.aim?.at).toMatchObject({ k: 'wall', wall: 'z0' });
    expect(tool.state.aim?.verdict.ok).toBe(true);
    expect(hintFor(tool.state)?.text).toBe('Click to place · Esc to cancel');
  });

  it('says where a small piece goes when the pointer is nowhere near a top', () => {
    tool.pick({ item: 'rubberDuck', variant: null, source: 'owned', from: null });
    point(layout.width - 0.3, 0, layout.depth - 0.3);
    expect(tool.state.aim).toBeNull();
    expect(hintFor(tool.state)).toEqual({ text: 'This goes on a desk, a shelf or a sill.', tone: 'no' });
  });

  it('turns the piece in hand a quarter at a time with R, and not a piece that looks the same every way', () => {
    tool.pick({ item: 'pottedPlant', variant: null, source: 'owned', from: null });
    const spot = openFloor('pottedPlant');
    point(spot.x, 0, spot.z);
    expect(tool.state.aim?.at.q).toBe(0);
    tool.onKey({ key: 'r', target: null } as unknown as KeyboardEvent);
    expect(tool.state.hand?.turn).toBe(1);
    expect(tool.state.aim?.at.q).toBe(1);
    tool.cancel();
    tool.pick({ item: 'basilPot', variant: null, source: 'owned', from: null });
    tool.rotate();
    expect(tool.state.note).toMatch(/same every way/);
  });

  it('moves a placed piece: it is lifted while carried, and put where the pointer is', async () => {
    tool.pick({ item: 'pottedPlant', variant: null, source: 'owned', from: null });
    const a = openFloor('pottedPlant');
    point(a.x, 0, a.z);
    void tool.click(0, 0);
    await flush();
    const key = tool.state.selected!;
    expect(key).toBeTruthy();
    tool.startMove();
    expect(tool.state.hand).toMatchObject({ source: 'move', from: key });
    // the piece itself is out of its own way: it may be put down on its own place again (that only
    // selects it)
    point(a.x, 0, a.z);
    expect(tool.state.aim?.verdict.ok).toBe(true);
    const b = openFloor('pottedPlant');
    const far = { x: a.x + 1.6, z: a.z + 0.2 };
    const target = checkPlacement(decor.world!, decor.arrangement!, itemOf('pottedPlant')!, { k: 'floor', x: far.x, z: far.z, q: 0 }).ok ? far : b;
    point(target.x, 0, target.z);
    expect(tool.state.aim?.verdict.ok).toBe(true);
    void tool.click(0, 0);
    await flush();
    expect(calls.at(-1)!.name).toBe('move');
    expect(calls.at(-1)!.args).toMatchObject({ from: key, at: { k: 'floor', x: target.x, z: target.z } });
    expect(style.decor[key]!.at).toMatchObject({ x: target.x, z: target.z });
    expect(tool.state.selected).toBe(key);
  });

  it('turns a selected piece in place', async () => {
    tool.pick({ item: 'pottedPlant', variant: null, source: 'owned', from: null });
    const a = openFloor('pottedPlant');
    point(a.x, 0, a.z);
    void tool.click(0, 0);
    await flush();
    const key = tool.state.selected!;
    tool.rotate();
    await flush();
    expect(style.decor[key]!.at?.q).toBe(1);
    // a round piece looks the same every way: no turn is offered
    expect(freeTurnChoices('snakePlant', 'floor')).toEqual([0]);
  });

  it('puts the selected piece in storage', async () => {
    tool.pick({ item: 'pottedPlant', variant: null, source: 'owned', from: null });
    const a = openFloor('pottedPlant');
    point(a.x, 0, a.z);
    void tool.click(0, 0);
    await flush();
    tool.putAway();
    await flush();
    expect(calls.at(-1)!.name).toBe('remove');
    expect(Object.keys(style.decor)).toHaveLength(0);
  });

  it('converts a room dressed the old way when Decorate opens, once, and does nothing to a room with nothing to convert', async () => {
    await tool.migrate();
    expect(calls).toEqual([]);
    style = { ...style, decor: { 'surf.desk-0': { item: 'rubberDuck', variant: null } } };
    await tool.migrate();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.name).toBe('restore');
    const moved = calls[0]!.args.decor as RoomStyle['decor'];
    expect(Object.keys(moved).every((k) => /^p\d+$/.test(k))).toBe(true);
    expect(Object.values(moved)[0]!.at).toMatchObject({ k: 'top', on: 'desk:0' });
    await tool.migrate();
    expect(calls).toHaveLength(1);
  });
});

describe('the words under the pointer and the key a placement made', () => {
  const verdict = (ok: boolean, text = '') => ({ ok, code: ok ? ('ok' as const) : ('piece' as const), text });
  it('says how to place a piece, and what to do about a place that refuses it', () => {
    const hand = { item: 'pottedPlant', variant: null, source: 'owned' as const, from: null, turn: 0 };
    const at = { k: 'floor' as const, x: 1, z: 1, q: 0 };
    expect(hintFor({ hand, aim: { at, verdict: verdict(true) }, nowhere: null, hoverPiece: null })?.text).toBe('Click to place · R to turn · Esc to cancel');
    expect(hintFor({ hand, aim: { at, verdict: verdict(false, 'Something is there already.') }, nowhere: null, hoverPiece: null })).toEqual({ text: 'Something is there already.', tone: 'no' });
    expect(hintFor({ hand, aim: null, nowhere: 'Point at a wall to hang it.', hoverPiece: null })).toEqual({ text: 'Point at a wall to hang it.', tone: 'no' });
    expect(hintFor({ hand: null, aim: null, nowhere: null, hoverPiece: 'p1' })).toEqual({ text: 'Click to select', tone: 'plain' });
    expect(hintFor({ hand: null, aim: null, nowhere: null, hoverPiece: null })).toBeNull();
  });

  it('never tells the owner to look for a glowing spot: there are no fixed spots', () => {
    const hand = { item: 'frameSquare', variant: null, source: 'shop' as const, from: null, turn: 0 };
    expect(hintFor({ hand, aim: null, nowhere: null, hoverPiece: null })?.text).not.toMatch(/glowing/i);
  });

  it('finds the piece a placement made', () => {
    expect(newKey({ p1: { item: 'a', variant: null } }, { p1: { item: 'a', variant: null }, p2: { item: 'b', variant: null } })).toBe('p2');
    expect(newKey({}, {})).toBeNull();
  });
});

describe('the placing state', () => {
  it('tells listeners when it changes and resets', () => {
    const store = new DecorStore();
    let n = 0;
    const off = store.subscribe(() => n++);
    store.set({ selected: 'ne.3' });
    expect(store.get().selected).toBe('ne.3');
    store.set({ note: 'x' });
    expect(n).toBe(2);
    store.reset();
    expect(store.get().selected).toBeNull();
    expect(n).toBe(3);
    off();
    store.set({ selected: 'a' });
    expect(n).toBe(3);
  });
});

describe('browsing the shop and what is owned', () => {
  const style = { ...emptyStyle(), level: 6 };

  it('finds a piece by name, tag, category or what it is, every word of it', () => {
    const duck = itemOf('rubberDuck')!;
    expect(matchesQuery(duck, 'duck')).toBe(true);
    expect(matchesQuery(duck, 'DUCK  tech')).toBe(true);
    expect(matchesQuery(duck, 'duck lamp')).toBe(false);
    expect(matchesQuery(duck, '')).toBe(true);
    expect(matchesQuery(itemOf('stockings')!, 'winter')).toBe(true);
  });

  it('lists what the level has opened before what it has not, and filters by category', () => {
    const all = shopCards(style, { owned: {} }, { category: null, query: '' });
    const firstLocked = all.findIndex((c) => c.lockedUntil !== null);
    expect(firstLocked).toBeGreaterThan(0);
    for (const c of all.slice(0, firstLocked)) expect(c.item.minLevel).toBeLessThanOrEqual(6);
    for (const c of all.slice(firstLocked)) expect(c.lockedUntil).toBeGreaterThan(6);
    const plants = shopCards(style, { owned: {} }, { category: 'plants', query: '' });
    expect(plants.length).toBeGreaterThan(5);
    expect(plants.every((c) => c.item.category === 'plants')).toBe(true);
    expect(categoriesOf(all.map((c) => c.item))).toContain('seasonal');
    expect(shopCards(style, { owned: {} }, { category: null, query: 'zzzzz' })).toEqual([]);
  });

  it('shows how many of a piece are owned in the shop, and every owned look with its copies free to put down here', () => {
    const account = { owned: { 'fiddleFig|sage': 2, 'books|': 1 } };
    const room = {
      decor: { 'ne.3': { item: 'fiddleFig', variant: 'sage' } },
      stash: { 'fiddleFig|sage': 1, 'books|': 1 },
    };
    const shop = shopCards(style, account, { category: null, query: 'fiddle' });
    expect(shop[0]?.owned).toBe(2);
    const owned = ownedCards(room, account, { category: null, query: '' });
    expect(owned.map((o) => [o.item.id, o.owned, o.here, o.free])).toEqual([
      ['books', 1, 0, 1],
      ['fiddleFig', 2, 1, 1],
    ]);
    // a look that all stands in this room has nothing free: it is offered as a purchase of another
    const full = ownedCards({ decor: room.decor, stash: {} }, { owned: { 'fiddleFig|sage': 1 } }, { category: null, query: '' });
    expect(full[0]).toMatchObject({ owned: 1, here: 1, free: 0, lookName: expect.any(String) });
  });

  it('agrees with the rules about which spots a piece in hand may take', () => {
    expect(verdictFor({ ...style, decor: {} }, 'sw.2', 'pottedPlant', null).ok).toBe(true);
  });
});
