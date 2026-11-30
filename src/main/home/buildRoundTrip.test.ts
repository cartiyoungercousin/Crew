// The build session against the real HomeService

import { describe, expect, it } from 'vitest';
import { layoutComfort } from '@shared/home/layoutComfort';
import { placementContextFor } from '@shared/home/migrate';
import { findPlacement } from '@shared/home/placement';
import { BuildSession } from '../../renderer/house/build/session';
import { placementVerdict } from '../../renderer/house/build/placer';
import { makeHome, realCatalog } from './testKit';

function rig() {
  return makeHome({ agents: ['a'], beans: 5000, catalog: realCatalog() });
}

describe('build session save round trip', () => {
  it('Done saves exactly the draft: a placed purchase, a desk put away, a paint, and the inventory follows', () => {
    const r = rig();
    const view0 = r.home.getHome();
    const session = new BuildSession(view0);

    // buy a plant stand and a wall paint, as the shop would, then let the session see the purchases
    const plant = r.home.buyItem({ itemId: 'plantStand' });
    const paint = r.home.buyItem({ itemId: 'wallSky' });
    expect(plant.ok && paint.ok).toBe(true);
    // (the revision does not move on a purchase, so the draft stays valid)
    expect(session.sync(r.home.getHome())).toBe(false);
    const bought = (plant as { uid: string }).uid;

    // place it somewhere legal in the first room that takes it
    const ctx = placementContextFor(view0.blueprint, view0.layout.expansions, r.catalog.lookup);
    const room = view0.layout.rooms.find((rl) => rl.roomId === 'living') ?? view0.layout.rooms[0]!;
    const base = {
      uid: bought,
      itemId: 'plantStand',
      roomId: room.roomId,
      x: 20,
      z: 7,
      rot: 0,
      variant: null,
    };
    const spot = findPlacement(base, session.items(), ctx)!;
    expect(spot).not.toBeNull();
    expect(placementVerdict(spot, session.items(), ctx).ok).toBe(true);
    expect(session.place(spot, 'Placed the plant stand')).toBe(true);

    // put a desk away
    const desk = session.items().find((i) => i.itemId === 'writingDesk')!;
    expect(session.remove(desk.uid)).toBe(true);
    // paint the room
    expect(session.paint(room.roomId, 'wallMat', 'wallSky')).toBe(true);
    expect(session.dirty).toBe(true);

    const result = r.home.saveLayout(session.saveInput());
    expect(result).toMatchObject({ ok: true });

    const after = r.home.getHome();
    expect(after.layout.revision).toBe(view0.layout.revision + 1);
    const byRoom = (rooms: { roomId: string; items: { uid: string }[] }[]) =>
      Object.fromEntries(rooms.map((x) => [x.roomId, x.items.map((i) => i.uid).sort()]));
    expect(byRoom(after.layout.rooms)).toEqual(byRoom(session.rooms()));
    expect(after.layout.rooms.find((x) => x.roomId === room.roomId)!.wallMat).toBe('wallSky');
    expect(after.inventory.map((i) => i.uid).sort()).toEqual(
      session
        .inventory()
        .map((i) => i.uid)
        .sort(),
    );
    expect(after.inventory.map((i) => i.uid)).toContain(desk.uid); // never deleted
    // the Comfort the meter showed while building is the Comfort main reports
    expect(
      layoutComfort({ rooms: session.rooms(), expansions: [] }, view0.blueprint, r.catalog.lookup),
    ).toEqual(after.comfort);
    expect(after.comfort.home).toBeGreaterThanOrEqual(view0.comfort.home);
  });

  it('a draft that sent nothing (Esc) leaves the house exactly as it was', () => {
    const r = rig();
    const before = JSON.stringify(r.home.getHome().layout);
    const session = new BuildSession(r.home.getHome());
    const desk = session.items().find((i) => i.itemId === 'writingDesk')!;
    session.remove(desk.uid);
    session.paint('living', 'wallMat', 'wallCream');
    expect(session.dirty).toBe(true);
    // Esc: the session is dropped without a save
    expect(JSON.stringify(r.home.getHome().layout)).toBe(before);
    // and undoing everything leaves nothing to send
    while (session.undo()) void 0;
    expect(session.dirty).toBe(false);
    expect(session.saveInput().rooms).toEqual([]);
  });

  it('a second window saving first makes the draft stale, and nothing is lost on either side', () => {
    const r = rig();
    const view = r.home.getHome();
    const draft = new BuildSession(view);
    const other = new BuildSession(view);
    const desk = other.items().find((i) => i.itemId === 'writingDesk')!;
    other.remove(desk.uid);
    expect(r.home.saveLayout(other.saveInput())).toMatchObject({ ok: true });
    const sofa = draft.items().find((i) => i.itemId === 'loungeSofa');
    if (sofa) draft.remove(sofa.uid);
    else draft.paint('living', 'wallMat', 'wallCream');
    const refused = r.home.saveLayout(draft.saveInput());
    expect(refused).toMatchObject({ ok: false, code: 'stale' });
    // the other window's save stands
    expect(r.home.getHome().inventory.map((i) => i.uid)).toContain(desk.uid);
    // and a session that sees the new view reports itself stale
    expect(draft.sync(r.home.getHome())).toBe(true);
  });

  it('a paint the owner does not own is refused with the item-free "invalid" answer', () => {
    const r = rig();
    const session = new BuildSession(r.home.getHome());
    session.paint('living', 'wallMat', 'wallLilac'); // costs Beans, not bought
    expect(r.home.saveLayout(session.saveInput())).toMatchObject({ ok: false, code: 'invalid' });
  });

  it('undone edits send nothing and redone edits send the same thing', () => {
    const r = rig();
    const session = new BuildSession(r.home.getHome());
    const desk = session.items().find((i) => i.itemId === 'writingDesk')!;
    session.remove(desk.uid);
    const first = JSON.stringify(session.saveInput());
    session.undo();
    expect(session.saveInput().rooms).toEqual([]);
    session.redo();
    expect(JSON.stringify(session.saveInput())).toBe(first);
  });
});
