/** Where each piece goes on the Villa (lot metres, near which it is placed */
export const VILLA_PLAN = [
  // the living room: a fireside corner
  ['fireplace', 'living', 14.5, 11.5, 180],
  ['persianRug', 'living', 14.75, 9.75, 0],
  ['chesterfieldSofa', 'living', 14.5, 8.25, 0],
  ['arcLamp', 'living', 13.75, 7, 90],
  ['eggChair', 'living', 16.75, 10, 270],
  ['velvetPouf', 'living', 16.25, 8.75, 0],
  ['abstractCanvas', 'living', 19, 10.25, 270, 1.3],
  ['grandfatherClock', 'living', 18.5, 9.25, 270],
  ['monstera', 'living', 13.5, 6.5, 0],
  ['globeBar', 'living', 18.25, 6.75, 0],
  // the kitchen: coffee, snacks, music, the pets and the fish
  ['espressoBar', 'kitchen', 14.25, 19.5, 180],
  ['retroFridge', 'kitchen', 15.75, 19.5, 180],
  ['jukebox', 'kitchen', 18.25, 19.5, 180],
  ['aquarium', 'kitchen', 13.5, 16, 90],
  ['robotVacuum', 'kitchen', 18.5, 13, 270],
  ['catBed', 'kitchen', 16, 15.5, 0],
  ['dogBed', 'kitchen', 17.5, 16.5, 0],
  // the den: the piano, the claw machine, the library and the command desk
  ['grandPiano', 'den', 20.75, 15, 0],
  ['clawMachine', 'den', 19.75, 12.75, 0],
  ['libraryWall', 'den', 22.75, 16, 270],
  ['galleryTrio', 'den', 19, 13.75, 90, 1.4],
  ['commandDesk', 'den', 21, 19.25, 180],
  ['shagRug', 'den', 20.75, 18.25, 0],
  ['holidayTree', 'den', 22.25, 12.75, 0],
  // the lounge: the canopy bed and a bath corner
  ['canopyBed', 'lounge', 27.75, 17, 270],
  ['clawfootTub', 'lounge', 24.25, 15, 0],
  ['rainShower', 'lounge', 23.75, 19.25, 0],
  ['ribbonSculpture', 'lounge', 28.5, 19.5, 0],
  ['oliveTree', 'lounge', 28.5, 14.5, 0],
  ['pumpkinTrio', 'lounge', 25, 17.5, 0],
  ['neonSign', 'lounge', 28, 14, 0, 1.5],
  ['marbleBust', 'lounge', 23.5, 17, 0],
  // the office (its starter desks stay): the status board
  ['statusBoard', 'office', 21, 12, 180, 1.25],
  ['telescope', 'yard', 35.5, 33, 180],
  ['bonsai', 'office', 19.5, 6.5, 0],
  // the back garden
  ['pergola', 'yard', 8, 36, 0],
  ['hotTub', 'yard', 14, 36, 0],
  ['fountain', 'yard', 20, 38, 0],
  ['hammock', 'yard', 27, 36, 0],
  ['festoonPosts', 'yard', 20, 33.5, 0],
  ['adirondackPair', 'yard', 32, 38, 180],
  ['kettleGrill', 'yard', 10, 41, 0],
  ['gnomeSet', 'yard', 24, 41, 0],
  ['birdbath', 'yard', 17, 42, 0],
  ['snowman', 'yard', 34, 43, 0],
  // the drive and the garage
  ['carCompact', 'frontyard', 25, 2.75, 0],
  ['carSports', 'frontyard', 28, 2.75, 0],
  ['golfCart', 'frontyard', 33, 3, 0],
  ['bicycle', 'frontyard', 6.5, 3, 0],
  ['moped', 'frontyard', 8, 3, 0],
  ['carClassic', 'garage', 24.75, 10.5, 180],
  ['carElectricSuv', 'garage', 28.25, 10.25, 180],
];

export const CLEAR_ROOMS = ['living', 'kitchen', 'den', 'lounge'];

export async function furnishExtras({ j, log }, { clear = true, only = null } = {}) {
  const H = 'window.__house';
  const plan = only ? VILLA_PLAN.filter((p) => only.includes(p[0])) : VILLA_PLAN;
  // buy what is not owned yet
  const owned = await j(`${H}.getHome().inventory.map(i=>i.itemId)`);
  const bought = [];
  for (const [itemId] of plan) {
    if (owned.includes(itemId)) continue;
    const r = await j(`window.crew.buyItem({ itemId: ${JSON.stringify(itemId)} })`);
    if (!r.ok) log('buy failed', itemId, r.code);
    else bought.push(itemId);
  }
  // wait for the home view to carry the new inventory
  for (let i = 0; i < 40; i++) {
    const inv = await j(`${H}.getHome().inventory.map(i=>i.itemId)`);
    if (plan.every(([id]) => inv.includes(id))) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  const inv = await j(
    `${H}.getHome().inventory.map(i=>({uid:i.uid,itemId:i.itemId,variant:i.variant}))`,
  );
  const wants = [];
  for (const [itemId, roomId, x, z, rot, mountY] of plan) {
    const it = inv.find((i) => i.itemId === itemId && !wants.some((w) => w.uid === i.uid));
    if (!it) continue;
    wants.push({
      uid: it.uid,
      itemId,
      roomId,
      x,
      z,
      rot,
      variant: it.variant,
      ...(mountY ? { mountY } : {}),
    });
  }
  const arranged = await j(
    `${H}.gadgets.arrange(${H}.getHome(), ${JSON.stringify(wants)}, ${JSON.stringify(clear ? CLEAR_ROOMS : [])})`,
  );
  if (arranged.failed.length) log('no valid spot for', arranged.failed.join(', '));
  const revision = await j(`${H}.getHome().layout.revision`);
  let rooms = arranged.rooms;
  let saved = await j(`window.crew.saveLayout(${JSON.stringify({ revision, rooms })})`);
  // a piece that blocks a seat, a door or the way up: drop it and save the rest
  for (let tries = 0; !saved.ok && tries < 6; tries++) {
    log('save refused', JSON.stringify(saved).slice(0, 400));
    const blocking = new Set((saved.blocked ?? []).flatMap((b) => b.blockers ?? []));
    // an invalid piece: the issue path names it (rooms[i].items[k])
    for (const issue of saved.issues ?? []) {
      const m = /rooms\[(\d+)\]\.items\[(\d+)\]/.exec(issue.path ?? '');
      const uid = m ? rooms[Number(m[1])]?.items[Number(m[2])]?.uid : null;
      if (uid) blocking.add(uid);
    }
    if (blocking.size === 0) break;
    rooms = rooms.map((r) => ({ ...r, items: r.items.filter((i) => !blocking.has(i.uid)) }));
    const rev = await j(`${H}.getHome().layout.revision`);
    saved = await j(`window.crew.saveLayout(${JSON.stringify({ revision: rev, rooms })})`);
  }
  log(
    'furnished',
    saved.ok ? 'ok' : 'REFUSED',
    'placed',
    arranged.placed.length,
    'bought',
    bought.length,
  );
  return { saved: saved.ok, placed: arranged.placed, failed: arranged.failed, result: saved };
}
