import { describe, expect, it } from 'vitest';
import type { HomeView } from '@shared/home/ipc';
import type { HomeLayout, PlacedItem } from '@shared/home/layout';
import { BuildSession, UNDO_LIMIT, carriedWith } from './session';

const item = (
  uid: string,
  itemId: string,
  roomId: string,
  x: number,
  z: number,
  extra: Partial<PlacedItem> = {},
): PlacedItem => ({ uid, itemId, roomId, x, z, rot: 0, variant: null, ...extra });

function view(
  items: PlacedItem[] = [],
  inventory: HomeView['inventory'] = [],
): Pick<HomeView, 'layout' | 'inventory'> {
  const layout: HomeLayout = {
    schema: 2,
    tier: 'house',
    expansions: [],
    revision: 3,
    rooms: [
      {
        roomId: 'living',
        floorMat: null,
        wallMat: 'wallCream',
        items: items.filter((i) => i.roomId === 'living'),
      },
      {
        roomId: 'kitchen',
        floorMat: 'floorBirch',
        wallMat: null,
        items: items.filter((i) => i.roomId === 'kitchen'),
      },
    ],
  };
  return { layout, inventory };
}

const start = () =>
  new BuildSession(
    view(
      [
        item('desk1', 'desk', 'living', 17, 9),
        item('lap1', 'laptop', 'living', 17, 9, { on: 'desk1' }),
      ],
      [
        { uid: 'sofa1', itemId: 'loungeSofa', variant: null },
        { uid: 'lamp1', itemId: 'lampRoundFloor', variant: 'warm' },
      ],
    ),
  );

describe('a fresh session', () => {
  it('is clean and holds the saved house as the draft', () => {
    const s = start();
    expect(s.dirty).toBe(false);
    expect(s.changeCount()).toBe(0);
    expect(s.items().map((i) => i.uid)).toEqual(['desk1', 'lap1']);
    expect(s.inventory().map((i) => i.uid)).toEqual(['lamp1', 'sofa1']);
    expect(s.baseRevision).toBe(3);
    expect(s.canUndo).toBe(false);
    expect(s.saveInput()).toEqual({ revision: 3, rooms: [] });
  });
});

describe('placing from the inventory', () => {
  it('moves the item out of the inventory into its room and marks the session dirty', () => {
    const s = start();
    expect(s.place(item('sofa1', 'loungeSofa', 'kitchen', 18, 14), 'Placed the sofa')).toBe(true);
    expect(s.inventory().map((i) => i.uid)).toEqual(['lamp1']);
    expect(
      s
        .rooms()
        .find((r) => r.roomId === 'kitchen')!
        .items.map((i) => i.uid),
    ).toEqual(['sofa1']);
    expect(s.dirty).toBe(true);
    expect(s.undoLabel).toBe('Placed the sofa');
  });

  it('refuses an item the owner does not own, or under another item id', () => {
    const s = start();
    expect(s.place(item('ghost', 'loungeSofa', 'living', 18, 9))).toBe(false);
    expect(s.place(item('sofa1', 'desk', 'living', 18, 9))).toBe(false);
    expect(s.dirty).toBe(false);
  });

  it('placing the same spot again changes nothing', () => {
    const s = start();
    expect(s.place(item('desk1', 'desk', 'living', 17, 9))).toBe(false);
    expect(s.canUndo).toBe(false);
  });
});

describe('moving, turning and putting away', () => {
  it('a surface item travels with its desk, in the same undo step', () => {
    const s = start();
    s.place(item('desk1', 'desk', 'kitchen', 19, 15), 'Moved the desk');
    const lap = s.item('lap1')!;
    expect(lap).toMatchObject({ roomId: 'kitchen', x: 19, z: 15, on: 'desk1' });
    s.undo();
    expect(s.item('lap1')).toMatchObject({ roomId: 'living', x: 17, z: 9 });
    expect(s.dirty).toBe(false);
  });

  it('turning a desk swings what stands on it round the desk', () => {
    const base = item('d', 'desk', 'living', 10, 10);
    const dep = item('l', 'laptop', 'living', 11, 10, { on: 'd' });
    const turned = carriedWith(dep, base, { ...base, rot: 90 });
    expect(turned).toMatchObject({ rot: 90, x: 10, z: 9 });
    const back = carriedWith(turned, { ...base, rot: 90 }, base);
    expect(back).toMatchObject({ rot: 0, x: 11, z: 10 });
    const s = start();
    s.rotate('desk1', false);
    expect(s.item('desk1')!.rot).toBe(90);
    expect(s.item('lap1')!.rot).toBe(90);
    s.rotate('desk1', true);
    expect(s.item('desk1')!.rot).toBe(105);
  });

  it('Del puts an item back in the inventory with what stands on it, never deleting it', () => {
    const s = start();
    expect(s.remove('desk1')).toBe(true);
    expect(s.items()).toEqual([]);
    expect(s.inventory().map((i) => i.uid)).toEqual(['desk1', 'lamp1', 'lap1', 'sofa1']);
    expect(s.remove('desk1')).toBe(false);
    s.undo();
    expect(
      s
        .items()
        .map((i) => i.uid)
        .sort(),
    ).toEqual(['desk1', 'lap1']);
  });

  it('a desk of desks: putting the bottom one away takes the whole stack', () => {
    const s = new BuildSession(
      view(
        [
          item('a', 'table', 'living', 10, 10),
          item('b', 'desk', 'living', 10, 10, { on: 'a' }),
          item('c', 'laptop', 'living', 10, 10, { on: 'b' }),
        ],
        [],
      ),
    );
    s.remove('a');
    expect(s.items()).toEqual([]);
    expect(s.undoLabel).toBe('Put an item away');
    s.undo();
    expect(s.items()).toHaveLength(3);
  });
});

describe('painting', () => {
  it('sets a room floor or wall paint and can be undone', () => {
    const s = start();
    expect(s.paint('kitchen', 'wallMat', 'wallMint')).toBe(true);
    expect(s.matOf('kitchen', 'wallMat')).toBe('wallMint');
    expect(s.paint('kitchen', 'wallMat', 'wallMint')).toBe(false);
    expect(s.paint('nowhere', 'wallMat', 'wallMint')).toBe(false);
    expect(s.changedRooms().map((r) => r.roomId)).toEqual(['kitchen']);
    s.undo();
    expect(s.matOf('kitchen', 'wallMat')).toBeNull();
    expect(s.dirty).toBe(false);
  });
});

describe('undo and redo', () => {
  it('walk back and forth over any mix of gestures', () => {
    const s = start();
    s.place(item('sofa1', 'loungeSofa', 'living', 18, 9), 'Placed the sofa');
    s.paint('living', 'floorMat', 'floorSage');
    s.rotate('sofa1', false);
    s.remove('lamp1');
    s.remove('desk1');
    const final = JSON.stringify([s.rooms(), s.inventory()]);
    expect(s.canUndo).toBe(true);
    let undone = 0;
    while (s.undo()) undone++;
    expect(undone).toBe(4);
    expect(s.dirty).toBe(false);
    expect(s.canRedo).toBe(true);
    let redone = 0;
    while (s.redo()) redone++;
    expect(redone).toBe(4);
    expect(JSON.stringify([s.rooms(), s.inventory()])).toBe(final);
  });

  it('a new edit after an undo clears the redo stack', () => {
    const s = start();
    s.place(item('sofa1', 'loungeSofa', 'living', 18, 9));
    s.undo();
    expect(s.canRedo).toBe(true);
    s.place(item('sofa1', 'loungeSofa', 'living', 19, 9));
    expect(s.canRedo).toBe(false);
    expect(s.redo()).toBeNull();
  });

  it('undo on an empty history is a no-op, and the history is bounded', () => {
    const s = start();
    expect(s.undo()).toBeNull();
    for (let i = 0; i < UNDO_LIMIT + 20; i++)
      s.place(item('sofa1', 'loungeSofa', 'living', 12 + (i % 2) * 0.25, 9));
    let n = 0;
    while (s.undo()) n++;
    expect(n).toBe(UNDO_LIMIT);
  });

  it('version moves with every change, undo and redo (the scene redraws on it)', () => {
    const s = start();
    const v0 = s.version;
    s.place(item('sofa1', 'loungeSofa', 'living', 18, 9));
    const v1 = s.version;
    s.undo();
    const v2 = s.version;
    s.redo();
    expect(v1).toBeGreaterThan(v0);
    expect(v2).toBeGreaterThan(v1);
    expect(s.version).toBeGreaterThan(v2);
  });
});

describe('what Done sends', () => {
  it('only the rooms that changed, against the starting revision', () => {
    const s = start();
    s.place(item('sofa1', 'loungeSofa', 'kitchen', 18, 14));
    const input = s.saveInput();
    expect(input.revision).toBe(3);
    expect(input.rooms.map((r) => r.roomId)).toEqual(['kitchen']);
    expect(input.rooms[0]!.items.map((i) => i.uid)).toEqual(['sofa1']);
  });

  it('an item moved between rooms changes both rooms; an item put away changes its room', () => {
    const s = start();
    s.place(item('desk1', 'desk', 'kitchen', 19, 15));
    expect(s.saveInput().rooms.map((r) => r.roomId)).toEqual(['living', 'kitchen']);
    const t = start();
    t.remove('desk1');
    const rooms = t.saveInput().rooms;
    expect(rooms.map((r) => r.roomId)).toEqual(['living']);
    expect(rooms[0]!.items).toEqual([]);
  });
});

describe('the house changing under the session', () => {
  it('a purchase joins the inventory; the draft survives', () => {
    const s = start();
    s.place(item('sofa1', 'loungeSofa', 'living', 18, 9));
    const next = view(
      [
        item('desk1', 'desk', 'living', 17, 9),
        item('lap1', 'laptop', 'living', 17, 9, { on: 'desk1' }),
      ],
      [
        { uid: 'sofa1', itemId: 'loungeSofa', variant: null },
        { uid: 'lamp1', itemId: 'lampRoundFloor', variant: 'warm' },
        { uid: 'new1', itemId: 'plantStand', variant: null },
      ],
    );
    expect(s.sync(next)).toBe(false);
    expect(s.inventory().map((i) => i.uid)).toContain('new1');
    expect(s.isPlaced('sofa1')).toBe(true);
    expect(s.dirty).toBe(true);
  });

  it('a newer saved revision is reported so the owner can be told', () => {
    const s = start();
    const next = view([], []);
    next.layout.revision = 4;
    expect(s.sync(next)).toBe(true);
  });
});

describe('buy, in hand, placed or stored', () => {
  it('a purchase is adopted at once (before its HomeView arrives) and can be placed straight away', () => {
    const s = start();
    const v0 = s.version;
    expect(s.adopt({ uid: 'otto1', itemId: 'loungeSofaOttoman', variant: null })).toBe(true);
    expect(s.version).toBeGreaterThan(v0);
    expect(s.inventory().map((i) => i.uid)).toContain('otto1');
    // the HomeView that follows changes nothing (already owned)
    const after = view(
      [
        item('desk1', 'desk', 'living', 17, 9),
        item('lap1', 'laptop', 'living', 17, 9, { on: 'desk1' }),
      ],
      [
        { uid: 'sofa1', itemId: 'loungeSofa', variant: null },
        { uid: 'lamp1', itemId: 'lampRoundFloor', variant: 'warm' },
        { uid: 'otto1', itemId: 'loungeSofaOttoman', variant: null },
      ],
    );
    const v1 = s.version;
    s.sync(after);
    expect(s.version).toBe(v1);
    expect(s.adopt({ uid: 'otto1', itemId: 'loungeSofaOttoman', variant: null })).toBe(false);
    // placed: out of storage
    expect(
      s.place(item('otto1', 'loungeSofaOttoman', 'living', 19, 10), 'Placed the ottoman'),
    ).toBe(true);
    expect(s.inventory().map((i) => i.uid)).not.toContain('otto1');
    expect(s.undoLabel).toBe('Placed the ottoman');
    // stored again: back in storage, nothing sold
    expect(s.remove('otto1', 'Put the ottoman away')).toBe(true);
    expect(s.inventory().map((i) => i.uid)).toContain('otto1');
    expect(s.isPlaced('otto1')).toBe(false);
  });

  it('a piece that is not owned cannot be placed, even after a purchase of something else', () => {
    const s = start();
    s.adopt({ uid: 'otto1', itemId: 'loungeSofaOttoman', variant: null });
    expect(s.place(item('otto1', 'loungeSofa', 'living', 19, 10))).toBe(false);
    expect(s.place(item('ghost9', 'loungeSofaOttoman', 'living', 19, 10))).toBe(false);
  });
});

describe('moving a piece to another floor', () => {
  // two rooms on two floors
  it('is one gesture, changes both rooms, and undo puts it back downstairs with what stood on it', () => {
    const s = start();
    const before = s.item('desk1')!;
    expect(s.place({ ...before, roomId: 'kitchen', x: 18, z: 14, rot: 90 }, 'Moved the desk')).toBe(
      true,
    );
    expect(s.item('desk1')!.roomId).toBe('kitchen');
    // the laptop travelled with it, turned with it
    expect(s.item('lap1')!.roomId).toBe('kitchen');
    expect(s.item('lap1')!.rot).toBe(90);
    expect(
      s
        .changedRooms()
        .map((r) => r.roomId)
        .sort(),
    ).toEqual(['kitchen', 'living']);
    s.undo();
    expect(s.item('desk1')).toEqual(before);
    expect(s.item('lap1')!.roomId).toBe('living');
    expect(s.dirty).toBe(false);
    s.redo();
    expect(s.item('desk1')!.roomId).toBe('kitchen');
  });
});

describe('renaming rooms in the draft', () => {
  it('a rename is one undoable gesture; the draft is dirty and Done sends only the rename', () => {
    const s = start();
    expect(s.nameOf('kitchen')).toBeNull();
    expect(s.rename('kitchen', '  Bean lab ', 'Kitchen', 'Renamed the kitchen to Bean lab')).toBe(
      true,
    );
    expect(s.nameOf('kitchen')).toBe('Bean lab');
    expect(s.roomNames()).toEqual({ kitchen: 'Bean lab' });
    expect(s.dirty).toBe(true);
    expect(s.changeCount()).toBe(1);
    expect(s.undoLabel).toBe('Renamed the kitchen to Bean lab');
    expect(s.saveInput()).toEqual({ revision: 3, rooms: [], roomNames: { kitchen: 'Bean lab' } });
    s.undo();
    expect(s.nameOf('kitchen')).toBeNull();
    expect(s.dirty).toBe(false);
    expect(s.saveInput()).toEqual({ revision: 3, rooms: [] });
    s.redo();
    expect(s.nameOf('kitchen')).toBe('Bean lab');
  });

  it('starts from the saved names; empty or the default name sends a reset (null)', () => {
    const v = view();
    v.layout.roomNames = { living: 'Den', gone: 'Not a room here' };
    const s = new BuildSession(v);
    expect(s.nameOf('living')).toBe('Den');
    expect(s.nameOf('gone')).toBeNull();
    expect(s.dirty).toBe(false);
    expect(s.rename('living', '', 'Living room')).toBe(true);
    expect(s.saveInput().roomNames).toEqual({ living: null });
    s.undo();
    expect(s.rename('living', 'Living room', 'Living room')).toBe(true);
    expect(s.nameOf('living')).toBeNull();
    expect(s.saveInput().roomNames).toEqual({ living: null });
  });

  it('renaming back to the saved name is no change at all', () => {
    const v = view();
    v.layout.roomNames = { living: 'Den' };
    const s = new BuildSession(v);
    expect(s.rename('living', 'Snug', 'Living room')).toBe(true);
    expect(s.rename('living', 'Den', 'Living room')).toBe(true);
    expect(s.dirty).toBe(false);
    expect(s.changeCount()).toBe(0);
    expect(s.saveInput().roomNames).toBeUndefined();
  });

  it('refuses unknown rooms, bad names and no-op renames (nothing goes on the undo stack)', () => {
    const s = start();
    expect(s.rename('attic', 'Loft', 'Attic')).toBe(false);
    expect(s.rename('kitchen', 'x'.repeat(33), 'Kitchen')).toBe(false);
    expect(s.rename('kitchen', 'two\nlines', 'Kitchen')).toBe(false);
    expect(s.rename('kitchen', 'Kitchen', 'Kitchen')).toBe(false);
    expect(s.rename('kitchen', null, 'Kitchen')).toBe(false);
    expect(s.canUndo).toBe(false);
    expect(s.dirty).toBe(false);
  });

  it('a rename and a paint in the same session undo one at a time, newest first', () => {
    const s = start();
    s.paint('kitchen', 'wallMat', 'wallMint', 'Painted the kitchen walls');
    s.rename('kitchen', 'Bean lab', 'Kitchen', 'Renamed the kitchen to Bean lab');
    expect(s.changeCount()).toBe(2);
    expect(s.saveInput()).toMatchObject({
      rooms: [{ roomId: 'kitchen', wallMat: 'wallMint' }],
      roomNames: { kitchen: 'Bean lab' },
    });
    expect(s.undo()?.label).toBe('Renamed the kitchen to Bean lab');
    expect(s.matOf('kitchen', 'wallMat')).toBe('wallMint');
    expect(s.nameOf('kitchen')).toBeNull();
    expect(s.undo()?.label).toBe('Painted the kitchen walls');
    expect(s.dirty).toBe(false);
  });
});
