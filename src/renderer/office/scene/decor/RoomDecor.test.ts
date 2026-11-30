import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BoxGeometry, Group, Mesh, Vector3 } from 'three';

function plainBox(w: number, h: number, d: number): BoxGeometry {
  const g = new BoxGeometry(w, h, d);
  g.clearGroups();
  return g;
}
import { growthMetres } from '@shared/roomStyle/levels';
import { itemOf, recolorOf } from '@shared/roomStyle/shop';
import type { PlacedDecor } from '@shared/roomStyle/style';
import type { FreeAt } from '@shared/roomStyle/free';
import { decorSpots } from '../decorSlots';
import { layoutOffice, type OfficeLayout } from '../deskLayout';
import { checkPlacement, poseAt, resolveArrangement } from '../freePlace';
import type { EnvironmentKit, MakeOptions } from '../environment';
import { toonMaterial } from '../style/toon';
import { RoomDecor, SHADOW_BUDGET } from './RoomDecor';

function fakeKit(): { kit: EnvironmentKit; made: { model: string; options: MakeOptions }[] } {
  const made: { model: string; options: MakeOptions }[] = [];
  const kit = {
    make(model: string, options: MakeOptions = {}) {
      made.push({ model, options });
      const root = new Group();
      const body = new Mesh(plainBox(0.5, 0.8, 0.5), toonMaterial('#C99A68'));
      body.position.y = 0.4;
      const top = new Mesh(plainBox(0.4, 0.1, 0.4), toonMaterial('#EFE6D2'));
      top.position.y = 0.85;
      root.add(body, top);
      const group = new Group();
      group.add(root);
      return {
        def: { yaw: 0 },
        group,
        root,
        anchors: {},
        size: new Vector3(0.5, 0.9, 0.5),
      };
    },
  };
  return { kit: kit as unknown as EnvironmentKit, made };
}

const layout: OfficeLayout = layoutOffice(4, { grow: { x: 5, z: 5 } });
const spots = decorSpots(layout);
const corners = spots.filter((s) => s.kind === 'floor' && s.support === null);
const floorPlan = (n: number, item = 'fiddleFig', variant: string | null = 'sage') => {
  const out: Record<string, PlacedDecor> = {};
  corners.slice(0, n).forEach((s) => (out[s.id] = { item, variant }));
  return out;
};

describe('RoomDecor', () => {
  let decor: RoomDecor;
  let made: ReturnType<typeof fakeKit>['made'];

  beforeEach(() => {
    vi.useFakeTimers();
    const k = fakeKit();
    made = k.made;
    decor = new RoomDecor();
    decor.setKit(k.kit);
    decor.setLayout(layout);
  });
  afterEach(() => {
    decor.dispose();
    vi.useRealTimers();
  });

  it('knows the room it is in, and shows nothing until it is given decor', () => {
    expect(decor.world?.layout).toBe(layout);
    expect(decor.stats()).toMatchObject({ items: 0, meshes: 0, triangles: 0 });
    expect(decor.bounds()).toBeNull();
  });

  it('builds only the items that changed (an edit never rebuilds the others)', () => {
    decor.apply(floorPlan(6), 10);
    expect(decor.stats().items).toBe(6);
    expect(made).toHaveLength(6);
    // the same decor again: nothing is built
    decor.apply(floorPlan(6), 10);
    expect(made).toHaveLength(6);
    // one more item: exactly one more is built
    decor.apply(floorPlan(7), 10);
    expect(made).toHaveLength(7);
    // a swap in one slot: exactly one more
    const plan = floorPlan(7);
    plan[corners[0]!.id] = { item: 'pottedPlant', variant: 'cream' };
    decor.apply(plan, 10);
    expect(made).toHaveLength(8);
    expect(made[7]!.model).toBe('pottedPlant');
  });

  it('repaints by the look the owner picked, through shared materials (so same-colour pieces can merge)', () => {
    decor.apply({ [corners[0]!.id]: { item: 'fiddleFig', variant: 'sage' } }, 10);
    const call = made[0]!;
    expect(call.options.noOutline).toBe(true);
    expect(call.options.shareColours).toBe(true);
    expect(call.options.recolor).toMatchObject(recolorOf(itemOf('fiddleFig')!, 'sage'));
  });

  it('removes what is no longer wanted, and ignores a spot the layout has no space for or the level has not opened', () => {
    decor.apply(floorPlan(3), 10);
    expect(decor.stats().items).toBe(3);
    decor.apply({}, 10);
    expect(decor.stats().items).toBe(0);
    decor.apply(
      {
        [corners[0]!.id]: { item: 'fiddleFig', variant: null },
        'nope.slot': { item: 'fiddleFig', variant: null },
      },
      10,
    );
    expect(decor.stats().items).toBeLessThanOrEqual(1);
    decor.apply(floorPlan(3), 1); // level 1 opens nothing
    expect(decor.stats().items).toBe(0);
  });

  it('merges across items once the edit has been quiet, and shows the items again on the next edit', () => {
    decor.apply(floorPlan(8), 10);
    const loose = decor.stats();
    expect(loose.settled).toBe(false);
    expect(loose.meshes).toBe(16); // two meshes per item
    vi.advanceTimersByTime(800);
    const merged = decor.stats();
    expect(merged.settled).toBe(true);
    expect(merged.meshes).toBe(2);
    expect(merged.triangles).toBe(loose.triangles); // the same picture
    // an edit shows the loose meshes at once (no merge to wait for) ..
    decor.apply(floorPlan(9), 10);
    expect(decor.stats().settled).toBe(false);
    expect(decor.stats().meshes).toBe(18);
    // ... and merges again later
    vi.advanceTimersByTime(800);
    expect(decor.stats()).toMatchObject({ settled: true, meshes: 2, items: 9 });
  });

  it('leaves a handful of items unmerged (not worth the merge)', () => {
    decor.apply(floorPlan(2), 10);
    vi.advanceTimersByTime(800);
    expect(decor.stats().settled).toBe(false);
    expect(decor.stats().meshes).toBe(4);
  });

  it('never puts more than a budget of meshes in the shadow pass', () => {
    decor.apply(floorPlan(20, 'fiddleFig', 'sage'), 10);
    expect(decor.stats().casters).toBeLessThanOrEqual(SHADOW_BUDGET + 1);
    expect(decor.stats().casters).toBeGreaterThan(0);
    // a rug and a picture never cast
    const rug = spots.find((s) => s.kind === 'rug')!;
    const wall = spots.find((s) => s.kind === 'wall')!;
    decor.apply(
      {
        [rug.id]: { item: 'rugRectangle', variant: null },
        [wall.id]: { item: 'frameWide', variant: null },
      },
      10,
    );
    expect(decor.stats().casters).toBe(0);
  });

  it("frees a removed item's shadow budget", () => {
    decor.apply(floorPlan(20), 10);
    decor.apply({}, 10);
    decor.apply(floorPlan(2), 10);
    expect(decor.stats().casters).toBeGreaterThan(0);
  });

  it('reports the floor the decor takes, for the home view', () => {
    const far = corners[corners.length - 1]!;
    decor.apply({ [far.id]: { item: 'fiddleFig', variant: null } }, 10);
    const b = decor.bounds()!;
    expect(b.minX).toBeLessThanOrEqual(far.x);
    expect(b.maxX).toBeGreaterThanOrEqual(far.x);
    expect(b.minZ).toBeLessThanOrEqual(far.z);
    expect(b.maxZ).toBeGreaterThanOrEqual(far.z);
    // a second item widens it
    const near = corners[0]!;
    decor.apply(
      {
        [far.id]: { item: 'fiddleFig', variant: null },
        [near.id]: { item: 'fiddleFig', variant: null },
      },
      10,
    );
    const wider = decor.bounds()!;
    expect(wider.maxX - wider.minX).toBeGreaterThanOrEqual(b.maxX - b.minX);
    expect(wider.maxZ - wider.minZ).toBeGreaterThanOrEqual(b.maxZ - b.minZ);
  });

  it('gives the nav grid the floor its standing pieces take, and nothing for rugs, pictures or desk things', () => {
    const rug = spots.find((s) => s.kind === 'rug')!;
    const wall = spots.find((s) => s.kind === 'wall')!;
    const desk = spots.find((s) => s.id === 'surf.desk-0')!;
    decor.apply(
      {
        ...floorPlan(3),
        [rug.id]: { item: 'rugRectangle', variant: null },
        [wall.id]: { item: 'frameWide', variant: null },
        [desk.id]: { item: 'books', variant: null },
      },
      10,
    );
    const rects = decor.floorRects();
    expect(rects).toHaveLength(3);
    // each is the footprint of a piece, a hand's breadth fatter
    for (const r of rects) {
      expect(r.maxX).toBeGreaterThan(r.minX);
      expect(
        corners.slice(0, 3).some((s) => {
          const f = decor.placeOf(s.id)!.rect!;
          return Math.abs(f.minX - 0.03 - r.minX) < 1e-9 && Math.abs(f.minZ - 0.03 - r.minZ) < 1e-9;
        }),
      ).toBe(true);
    }
    decor.apply({}, 10);
    expect(decor.floorRects()).toEqual([]);
  });

  const poseOfAt = (id: string, at: FreeAt) => {
    const world = decor.world!;
    const arr = resolveArrangement(world, {}, 10).arrangement;
    return poseAt(world, arr, '', itemOf(id)!, at)!;
  };
  /** A floor position the room lets a plant stand on */
  const openFloor = (): FreeAt => {
    const world = decor.world!;
    const arr = resolveArrangement(world, {}, 10).arrangement;
    for (let x = 1; x < layout.width; x += 0.2)
      for (let z = 1; z < layout.depth; z += 0.2) {
        const at: FreeAt = { k: 'floor', x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, q: 0 };
        if (checkPlacement(world, arr, itemOf('fiddleFig')!, at).ok) return at;
      }
    throw new Error('no open floor');
  };

  it('shows a translucent ghost of an item where it would stand without placing it, and takes it away', () => {
    const spot = poseOfAt('fiddleFig', openFloor());
    decor.setGhost({ spot, item: 'fiddleFig', variant: 'sage', ok: true });
    expect(decor.stats().items).toBe(0);
    expect(decor.stats().meshes).toBe(0); // and not counted as decor
    expect(decor.animating).toBe(true);
    let ghosts = 0;
    decor.group.traverse((o) => {
      const m = o as Mesh;
      if (
        m.isMesh &&
        (m.material as { transparent?: boolean }).transparent &&
        (m.material as { opacity: number }).opacity < 1
      )
        ghosts++;
    });
    expect(ghosts).toBeGreaterThan(0);
    // the same ghost again builds nothing; another one is cached for the next hover
    const before = made.length;
    decor.setGhost({ spot, item: 'fiddleFig', variant: 'sage', ok: true });
    expect(made).toHaveLength(before);
    // the same ghost moving builds nothing: it is only moved
    const moved = poseOfAt('fiddleFig', { ...openFloor(), x: openFloor().x + 0.2 });
    decor.setGhost({ spot: moved, item: 'fiddleFig', variant: 'sage', ok: true });
    expect(made).toHaveLength(before);
    decor.setGhost(null);
    expect(decor.animating).toBe(false);
    decor.setGhost({ spot, item: 'fiddleFig', variant: 'sage', ok: true });
    expect(made).toHaveLength(before);
  });

  it('tints the ghost green where the piece may stand and red where it may not, and draws an outline under it', () => {
    const spot = poseOfAt('fiddleFig', openFloor());
    const colours = (): string[] => {
      const out: string[] = [];
      decor.group.traverse((o) => {
        const m = o as Mesh;
        const mat = m.material as { transparent?: boolean; opacity?: number; color?: { getHexString(): string } } | undefined;
        if (m.isMesh && mat?.transparent && (mat.opacity ?? 1) < 1 && mat.color && o.parent?.name !== 'PlacementOverlay') out.push(mat.color.getHexString());
      });
      return out;
    };
    decor.setGhost({ spot, item: 'fiddleFig', variant: 'sage', ok: true });
    const ok = colours();
    decor.setGhost({ spot, item: 'fiddleFig', variant: 'sage', ok: false });
    const no = colours();
    expect(ok.length).toBeGreaterThan(0);
    expect(no).toHaveLength(ok.length);
    expect(no).not.toEqual(ok);
    // the outline is drawn (and shows red), and goes with the ghost
    const frame = decor.overlay.group.children.find((c) => (c as Mesh).material !== undefined && c.visible);
    expect(frame).toBeDefined();
    decor.setGhost(null);
    expect(decor.overlay.group.children.some((c) => c.visible)).toBe(false);
  });

  it('ghosts nothing for an item that does not exist', () => {
    decor.setGhost({ spot: poseOfAt('fiddleFig', openFloor()), item: 'ghost', variant: null, ok: true });
    expect(decor.animating).toBe(false);
  });

  it('marks the selected piece (pulsing) and the one under the pointer, and shows the guides of a piece in hand', () => {
    const at = openFloor();
    decor.apply({ p1: { item: 'fiddleFig', variant: null, at } }, 10);
    decor.setMarkers({ visible: true, selected: null });
    expect(decor.animating).toBe(false); // nothing selected, nothing pulses
    decor.setMarkers({ visible: true, selected: 'p1' });
    expect(decor.animating).toBe(true);
    decor.setMarkers({ visible: true, selected: null, hover: 'p1' });
    expect(decor.animating).toBe(false);
    // a hung piece in hand: the taken stretches of wall are tinted
    decor.setMarkers({ visible: true, selected: null, guides: 'wall' });
    expect(decor.overlay.group.children.some((c) => c.name === 'PlacementWalls' && c.visible)).toBe(true);
    decor.setMarkers({ visible: true, selected: null, guides: null });
    expect(decor.overlay.group.children.some((c) => c.name === 'PlacementWalls' && c.visible)).toBe(false);
    decor.setMarkers({ visible: false, selected: 'p1' });
    expect(decor.animating).toBe(false);
  });

  it('forgets everything when the room is rebuilt (the controller gives the decor again)', () => {
    decor.apply(floorPlan(8), 10);
    vi.advanceTimersByTime(800);
    decor.setLayout(layoutOffice(4, { grow: { x: growthMetres(10), z: growthMetres(10) } }));
    expect(decor.stats()).toMatchObject({ items: 0, meshes: 0, settled: false });
  });

  it('builds the aquarium in code, with the fish left out of the merge so they can swim', () => {
    const spot = corners[0]!;
    decor.apply({ [spot.id]: { item: 'aquarium', variant: 'bronze' } }, 10);
    expect(decor.stats().items).toBe(1);
    expect(decor.animating).toBe(true);
    const y0 = (() => {
      let first = 0;
      decor.group.traverse((o) => {
        if (first === 0 && o.userData.keep && o.parent?.parent?.name === 'Aquarium')
          first = o.position.y;
      });
      return first;
    })();
    expect(y0).toBeGreaterThanOrEqual(0);
    decor.update(1.3, false);
    decor.update(2.9, false);
    expect(() => decor.update(4, true)).not.toThrow();
  });

  it('stands a piece against its wall with its back on the wall, whatever its depth', () => {
    const placed = (decor as unknown as { placed: Map<string, { built: { group: Group } }> })
      .placed;
    // a run cell on the right wall (z = 0)
    decor.apply({ 'ne.3': { item: 'bookcaseOpen', variant: null } }, 10);
    const shelf = itemOf('bookcaseOpen')!;
    const cell = spots.find((s) => s.id === 'ne.3')!;
    expect(cell.flush).toBe('z0');
    const p = placed.get('ne.3')!.built.group.position;
    expect(p.z).toBeCloseTo(0.03 + shelf.size!.d / 2, 5);
    expect(p.x).toBeCloseTo(cell.x, 5);
    // a shallower piece (a low shelf) is flush too: it does not float at the middle of the cell
    decor.apply({ 'ne.3': { item: 'bookcaseOpenLow', variant: null } }, 10);
    expect(placed.get('ne.3')!.built.group.position.z).toBeCloseTo(
      0.03 + itemOf('bookcaseOpenLow')!.size!.d / 2,
      5,
    );
    // and on the left wall (x = 0) the same, along x
    decor.apply({ 'sw.3': { item: 'bookcaseOpen', variant: null } }, 10);
    expect(placed.get('sw.3')!.built.group.position.x).toBeCloseTo(0.03 + shelf.size!.d / 2, 5);
    // a piece that is not against a wall stands on the centre of its spot
    decor.apply(
      {
        'rug.island': { item: 'rugRectangle', variant: null },
        'island.table': { item: 'tableCoffee', variant: null },
      },
      10,
    );
    const table = spots.find((s) => s.id === 'island.table')!;
    const t = placed.get('island.table')!.built.group.position;
    expect([t.x, t.z]).toEqual([table.x, table.z]);
  });

  it('shows the espresso machine only while the coffee station stands under it', () => {
    decor.apply({ 'surf.coffee': { item: 'kitchenCoffeeMachine', variant: null } }, 10);
    expect(decor.stats().items).toBe(0);
    decor.apply(
      {
        'surf.coffee': { item: 'kitchenCoffeeMachine', variant: null },
        'ne.2': { item: 'bookcaseOpenLow', variant: null },
      },
      10,
    );
    expect(decor.stats().items).toBe(1); // the cell is shelved: the machine stays out
    decor.apply(
      {
        'surf.coffee': { item: 'kitchenCoffeeMachine', variant: null },
        'ne.2': { item: 'kitchenCounterDressed', variant: null },
      },
      10,
    );
    expect(decor.stats().items).toBe(2);
    const placed = (decor as unknown as { placed: Map<string, { built: { group: Group } }> })
      .placed;
    expect(placed.get('surf.coffee')!.built.group.position.y).toBeCloseTo(1.11, 5);
  });

  it('shows a group from its rug out: the table on the rug, the sofa facing the table, the lamp by the sofa', () => {
    const rug = { item: 'rugRectangle', variant: null };
    const table = { item: 'tableCoffee', variant: null };
    const sofa = { item: 'loungeSofa', variant: null };
    const lamp = { item: 'lampRoundFloor', variant: null };
    // the pieces in a heap: only the ones whose anchors stand are shown
    decor.apply({ 'island.lamp': lamp, 'island.sofa': sofa, 'island.table': table }, 10);
    expect(decor.stats().items).toBe(0);
    decor.apply({ 'rug.island': rug, 'island.lamp': lamp, 'island.sofa': sofa }, 10);
    expect(decor.stats().items).toBe(1);
    decor.apply({ 'rug.island': rug, 'island.table': table, 'island.lamp': lamp }, 10);
    expect(decor.stats().items).toBe(2); // the rug and the table
    decor.apply(
      { 'rug.island': rug, 'island.table': table, 'island.sofa': sofa, 'island.lamp': lamp },
      10,
    );
    expect(decor.stats().items).toBe(4);
  });

  it('does not reach the kit for an item that is not in the shop', () => {
    decor.apply({ [corners[0]!.id]: { item: 'ghost', variant: null } }, 10);
    expect(made).toHaveLength(0);
    expect(decor.stats().items).toBe(0);
  });

  describe('placing (Cosmetics v2)', () => {
    const internals = () =>
      (decor as unknown as { placed: Map<string, { turn: number; y: number; built: { group: Group } }> })
        .placed;

    it('stands a small piece on the top of the piece under it, at that piece’s own top', () => {
      decor.apply(
        {
          'rug.island': { item: 'rugRectangle', variant: null },
          'island.table': { item: 'tableCoffee', variant: null },
          'top.island-table': { item: 'books', variant: null },
        },
        10,
      );
      expect(decor.stats().items).toBe(3);
      expect(internals().get('top.island-table')!.built.group.position.y).toBeCloseTo(
        itemOf('tableCoffee')!.height,
        5,
      );
      // without the table the top is not shown
      decor.apply(
        {
          'rug.island': { item: 'rugRectangle', variant: null },
          'top.island-table': { item: 'books', variant: null },
        },
        10,
      );
      expect(decor.stats().items).toBe(1);
    });

    it('turns a piece without building it again, and turns it by quarters on top of the way the spot faces', () => {
      const desk = spots.find((s) => s.id === 'surf.desk-0')!;
      decor.apply({ [desk.id]: { item: 'books', variant: null } }, 10);
      const built = made.length;
      const before = internals().get(desk.id)!.built.group.rotation.y;
      // (a full turn is the same way: compared by where it faces, not by the angle's number)
      const facing = (): [number, number] => {
        const y = internals().get(desk.id)!.built.group.rotation.y;
        return [Math.round(Math.sin(y) * 1e4) / 1e4, Math.round(Math.cos(y) * 1e4) / 1e4];
      };
      const face = (extra: number): [number, number] => [
        Math.round(Math.sin(before + extra) * 1e4) / 1e4,
        Math.round(Math.cos(before + extra) * 1e4) / 1e4,
      ];
      decor.apply({ [desk.id]: { item: 'books', variant: null, turn: 1 } }, 10);
      expect(made).toHaveLength(built); // only moved
      expect(facing()).toEqual(face(Math.PI / 2));
      decor.apply({ [desk.id]: { item: 'books', variant: null, turn: 3 } }, 10);
      expect(facing()).toEqual(face((3 * Math.PI) / 2));
    });

    it('lifts pieces out of the room while one is carried, and puts them back, keeping them out of the merge', () => {
      decor.apply(floorPlan(8), 10);
      const ids = Object.keys(floorPlan(8));
      decor.setLifted([ids[0]!]);
      expect(internals().get(ids[0]!)!.built.group.visible).toBe(false);
      vi.advanceTimersByTime(800); // the merge happens, without the lifted piece
      const merged = decor.stats();
      expect(merged.settled).toBe(true);
      expect(internals().get(ids[0]!)!.built.group.visible).toBe(false);
      decor.setLifted([]);
      expect(internals().get(ids[0]!)!.built.group.visible).toBe(true);
      expect(decor.stats().settled).toBe(false); // the merge is undone and done again later
      vi.advanceTimersByTime(800);
      expect(decor.stats().settled).toBe(true);
    });

    it('gives the lights a soft shadow under every standing piece, and a pool of light under a lamp that throws one', () => {
      const lampSpot = spots.find((s) => s.id === 'island.lamp')!;
      decor.apply(
        {
          'rug.island': { item: 'rugRectangle', variant: null },
          'island.table': { item: 'tableCoffee', variant: null },
          'island.sofa': { item: 'loungeSofa', variant: null },
          [lampSpot.id]: { item: 'tripodLamp', variant: null },
          'sw.2': { item: 'pottedPlant', variant: null },
        },
        10,
      );
      const plan = decor.lightPlan();
      expect(plan.footprints.length).toBeGreaterThanOrEqual(3);
      for (const f of plan.footprints) {
        expect(f.hx).toBeGreaterThan(0);
        expect(f.strength).toBeGreaterThan(0);
        expect(f.strength).toBeLessThanOrEqual(0.6);
      }
      expect(plan.pools).toHaveLength(1);
      expect(plan.pools[0]!.rx).toBeCloseTo(itemOf('tripodLamp')!.light!.pool!, 5);
      // a lifted lamp throws nothing
      decor.setLifted([lampSpot.id]);
      expect(decor.lightPlan().pools).toHaveLength(0);
    });

    it('tells the scene when the decor changed, so the soft shadows follow', () => {
      let told = 0;
      decor.onLights = () => told++;
      decor.apply(floorPlan(2), 10);
      expect(told).toBe(1);
      decor.apply(floorPlan(2), 10); // nothing changed
      expect(told).toBe(1);
      decor.apply({}, 10);
      expect(told).toBe(2);
    });

    it('moves the animated pieces with motion on and sets them to rest once with motion off', () => {
      const spot = corners.find((s) => s.kind === 'floor')!;
      decor.apply({ [spot.id]: { item: 'aquarium', variant: 'bronze' } }, 10);
      expect(() => {
        decor.update(1, 'full');
        decor.update(2, 'lean');
        decor.update(3, 'still');
        decor.update(4, 'still');
        decor.update(5, true);
        decor.update(6, false);
      }).not.toThrow();
    });
  });

  describe('free placement', () => {
    const internals = () =>
      (decor as unknown as { placed: Map<string, { built: { group: Group } }> }).placed;
    const world = () => decor.world!;
    const free = (at: FreeAt, item = 'fiddleFig', variant: string | null = null): PlacedDecor => ({ item, variant, at });
    const open = (id = 'fiddleFig', from = 1): FreeAt => {
      const arr = resolveArrangement(world(), {}, 10).arrangement;
      for (let x = from; x < layout.width; x += 0.2)
        for (let z = from; z < layout.depth; z += 0.2) {
          const at: FreeAt = { k: 'floor', x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, q: 0 };
          if (checkPlacement(world(), arr, itemOf(id)!, at).ok) return at;
        }
      throw new Error('no open floor');
    };

    it('builds a piece where its position says, and moves it without building it again', () => {
      const at = open();
      decor.apply({ p1: free(at) }, 10);
      expect(decor.stats().items).toBe(1);
      const p = internals().get('p1')!.built.group.position;
      expect([p.x, p.z]).toEqual([at.x, at.z]);
      const built = made.length;
      decor.apply({ p1: free({ ...at, x: at.x + 0.4 }) }, 10);
      expect(made).toHaveLength(built);
      expect(internals().get('p1')!.built.group.position.x).toBeCloseTo(at.x + 0.4, 5);
      // turned: it faces the way the quarter turns say
      decor.apply({ p1: free({ ...at, q: 2 }) }, 10);
      expect(internals().get('p1')!.built.group.rotation.y).toBeCloseTo(Math.PI, 5);
    });

    it('hangs a wall piece on its wall at its height, and stands a small piece on a desk where it was put', () => {
      const arr = resolveArrangement(world(), {}, 10).arrangement;
      let wall: FreeAt | null = null;
      for (let x = 1; x < layout.width - 1 && !wall; x += 0.05) {
        const at: FreeAt = { k: 'wall', wall: 'z0', x: Math.round(x * 100) / 100, z: 0, y: 1.6, q: 0 };
        if (checkPlacement(world(), arr, itemOf('frameSquare')!, at).ok) wall = at;
      }
      expect(wall, 'a free stretch of wall').not.toBeNull();
      const onDesk: FreeAt = { k: 'top', on: 'desk:0', x: -0.2, z: 0.7, q: 1 };
      expect(checkPlacement(world(), arr, itemOf('rubberDuck')!, onDesk).ok).toBe(true);
      decor.apply({ p1: free(wall!, 'frameSquare'), p2: free(onDesk, 'rubberDuck') }, 10);
      const frame = internals().get('p1')!.built.group;
      expect([frame.position.x, frame.position.y]).toEqual([wall!.x, 1.6]);
      expect(frame.position.z).toBeCloseTo(0.03, 5);
      const duck = internals().get('p2')!.built.group;
      expect(duck.position.y).toBeCloseTo(0.6, 5); // the desk top
      const desk = layout.slots[0]!;
      expect(Math.hypot(duck.position.x - desk.center.x, duck.position.z - desk.center.z)).toBeLessThan(1.2);
    });

    it('keeps a piece in the arrangement but unseen when the room has no place for it, and shows it again when it has', () => {
      const small = layoutOffice(1, { grow: { x: growthMetres(10), z: growthMetres(10) } });
      const at = open();
      const decorOf = { p1: free(at) };
      decor.apply(decorOf, 10);
      expect(decor.stats().items).toBe(1);
      // a room that is far smaller than the place: nothing there to stand on
      decor.setLayout(layoutOffice(4, { grow: { x: 0, z: 0 } }));
      decor.apply({ p1: free({ k: 'floor', x: 40, z: 40, q: 0 }) }, 10);
      expect(decor.stats().items).toBe(0);
      expect(decor.hidden.map((h) => h.key)).toEqual(['p1']);
      decor.setLayout(small);
      decor.apply({ p1: free(open()) }, 10);
      expect(decor.stats().items).toBe(1);
      expect(decor.hidden).toEqual([]);
    });

    it('stands a piece on a table the owner put out, and carries it when the table moves', () => {
      // an open place for the table with open floor 0.6 m east of it too (where it moves to)
      const arr = resolveArrangement(world(), {}, 10).arrangement;
      const fits = (p: FreeAt): boolean => checkPlacement(world(), arr, itemOf('tableCoffee')!, p).ok;
      let at = open('tableCoffee');
      for (let from = 1; !fits({ ...at, x: at.x + 0.6 } as FreeAt) && from < layout.width; from += 0.5)
        at = open('tableCoffee', from);
      const duck = (on: string): PlacedDecor => free({ k: 'top', on, x: 0, z: 0, q: 0 }, 'rubberDuck');
      decor.apply({ p1: free(at, 'tableCoffee'), p2: duck('p1') }, 10);
      expect(decor.stats().items).toBe(2);
      expect(internals().get('p2')!.built.group.position.x).toBeCloseTo(at.x, 5);
      decor.apply({ p1: free({ ...at, x: at.x + 0.6 }, 'tableCoffee'), p2: duck('p1') }, 10);
      expect(internals().get('p2')!.built.group.position.x).toBeCloseTo(at.x + 0.6, 5);
      decor.apply({ p2: duck('p1') }, 10);
      expect(decor.stats().items).toBe(0); // no table, no duck
    });

    it('gives the lights and the nav grid the free pieces, not the room’s old spots', () => {
      const at = open('fiddleFig');
      decor.apply({ p1: free(at) }, 10);
      expect(decor.lightPlan().footprints).toHaveLength(1);
      const r = decor.floorRects();
      expect(r).toHaveLength(1);
      expect((r[0]!.minX + r[0]!.maxX) / 2).toBeCloseTo(at.x, 5);
      expect(decor.bounds()).not.toBeNull();
    });
  });
});
