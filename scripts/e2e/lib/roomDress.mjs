const P = {
  lowShelf: ['bookcaseOpenLow', null, 140, 2],
  bookcase: ['bookcaseOpen', 'walnut', 240, 6],
  cabinet: ['bookcaseClosedDoors', 'birch', 230, 6],
  coffee: ['kitchenCounterDressed', null, 150, 3],
  aquarium: ['aquarium', 'bronze', 525, 8],
  fern: ['fernBig', null, 75, 2],
  fig: ['fiddleFig', 'sage', 90, 2],
  petBed: ['quiltBasket', 'rose', 60, 8],
  stool: ['loungeSofaOttoman', null, 120, 5],
  chair: ['loungeChair', 'slate', 180, 5],
  chairSage: ['loungeChair', 'sage', 180, 5],
  relax: ['loungeChairRelax', 'plum', 260, 6],
  floorLamp: ['lampRoundFloor', 'brass', 115, 2],
  lampCabinet: ['nightstandLamp', null, 120, 2],
  sideTable: ['sideTable', null, 90, 5],
  sofa: ['loungeDesignSofa', 'navy', 420, 6],
  table: ['tableCoffee', null, 120, 6],
  cushions: ['floorCushions', 'mellow', 85, 5],
  corner: ['loungeSofaLong', 'terracotta', 520, 6],
  rugLounge: ['rugRectangle', 'slate', 160, 2],
  rugIsland: ['rugRectangle', null, 160, 2],
  mat: ['rugDoormat', null, 40, 2],
  shelfPlant: ['plantSmall1', 'terracotta', 20, 2],
  tableBooks: ['books', null, 20, 2],
  espresso: ['kitchenCoffeeMachine', 'steel', 120, 3],
  frameWide: ['frameWide', 'autumn', 55, 3],
  frameSquare: ['frameSquare', 'dusk', 35, 3],
  frameTall: ['frameTall', 'sky', 40, 3],
  wallShelf: ['wallShelf', 'dark', 60, 3],
  memo: ['memoBoard', 'mint', 40, 3],
  deskBooks: ['books', null, 20, 2],
  deskLaptop: ['laptop', null, 60, 2],
  deskLamp: ['lampSquareTable', 'steel', 45, 2],
};
// every floor, rug and surface spot, with the things it may be dressed with (the first the level
// opens)
const SPOT_PLAN = {
  'talk.chair-a': [P.chair],
  'talk.table': [P.table],
  'talk.chair-b': [P.chairSage],
  'ne.2': [P.coffee],
  'ne.3': [P.cabinet],
  'ne.4': [P.aquarium],
  'ne.5': [P.bookcase],
  'plaza.fern': [P.fern],
  'coffee.stool': [P.stool],
  'sw.2': [P.fig],
  'sw.3': [P.bookcase],
  'sw.4': [P.petBed],
  'sw.5': [P.cabinet],
  'read.chair': [P.relax, P.chair],
  'read.side': [P.floorLamp, P.sideTable],
  'island.sofa': [P.sofa],
  'island.table': [P.table],
  'island.chair-w': [P.chair],
  'island.chair-e': [P.chairSage],
  'island.lamp': [P.floorLamp],
  'island.pouf': [P.cushions, P.stool],
  'island.side': [P.lampCabinet, P.sideTable],
  'plaza.corner': [P.corner],
  'rug.lounge': [P.rugLounge],
  'rug.island': [P.rugIsland],
  'rug.talk': [P.rugIsland],
  'rug.door': [P.mat],
  'surf.shelf': [P.shelfPlant],
  'surf.table': [P.tableBooks],
  'surf.coffee': [P.espresso],
};
// the curated default dressing
const DEFAULT_SPOTS = [
  'rug.lounge',
  'rug.door',
  'surf.shelf',
  'ne.2',
  'surf.coffee',
  'sw.2',
  'coffee.stool',
  'read.chair',
  'read.side',
  'island.sofa',
  'island.table',
  'island.chair-w',
  'island.lamp',
  'rug.island',
  'ne.3',
  'sw.3',
  'island.chair-e',
  'island.pouf',
  'rug.talk',
  'talk.table',
  'talk.chair-a',
  'talk.chair-b',
  'sw.4',
  'ne.4',
  'ne.5',
  'plaza.corner',
  'plaza.fern',
];
const WALL_PLAN = [P.frameWide, P.frameSquare, P.wallShelf, P.frameTall, P.memo, P.frameSquare];
const DESK_PLAN = [P.deskBooks, P.deskLaptop, P.deskLamp];

export async function dress(api, rid, log, roomId, level, which) {
  const spots = (await api.spots()).filter((s) => s.minLevel <= level);
  const style = await api.style(roomId);
  const taken = new Set(Object.keys(style?.decor ?? {}));
  const want = [];
  const planFor = (spot) => {
    if (spot.kind === 'wall') return null;
    if (spot.id.startsWith('surf.desk-')) return DESK_PLAN;
    return SPOT_PLAN[spot.id] ?? null;
  };
  const floorAndSurfaces = spots.filter((s) => s.kind !== 'wall');
  if (which === 'default') {
    for (const id of DEFAULT_SPOTS) {
      const spot = spots.find((s) => s.id === id);
      if (spot) want.push([spot, SPOT_PLAN[id]]);
    }
  } else {
    floorAndSurfaces.forEach((spot, i) => {
      if (which === 'half' && i % 2 === 1) return;
      const plan = planFor(spot);
      if (!plan) return;
      if (spot.id.startsWith('surf.desk-'))
        want.push([spot, [DESK_PLAN[Number(spot.id.slice(10)) % DESK_PLAN.length]]]);
      else want.push([spot, plan]);
    });
  }
  // the walls: a few pictures in the default room, every other spot in half, every spot in full
  const walls = spots
    .filter((s) => s.kind === 'wall')
    .sort((a, b) => (a.wall + a.x + a.z).localeCompare(b.wall + b.x + b.z));
  walls.forEach((spot, i) => {
    if (which === 'default' && i % 3 !== 0) return;
    if (which === 'half' && i % 2 === 1) return;
    want.push([spot, [WALL_PLAN[i % WALL_PLAN.length]]]);
  });
  let placed = 0;
  let spent = 0;
  // a piece that belongs with another (a lamp by its sofa, a rug under its table) is bought after
  // it
  const filled = new Set(taken);
  const order = [];
  for (let moved = true; moved;) {
    moved = false;
    for (const entry of want) {
      const [spot, plan] = entry;
      if (order.includes(entry) || taken.has(spot.id)) continue;
      if (spot.support && !filled.has(spot.support.slot)) continue;
      if (!plan.some((p) => p[3] <= level)) continue;
      order.push(entry);
      filled.add(spot.id);
      moved = true;
    }
  }
  for (const [spot, plan] of order) {
    const choice = plan.find((p) => p[3] <= level);
    if (!choice) continue;
    const [item, look, price] = choice;
    const r = await api.buy(roomId, spot.id, item, look, price, rid());
    if (r.ok) {
      placed++;
      spent += r.spent;
    } else log('refused', spot.id, item, look, JSON.stringify(r));
  }
  return { placed, spent };
}
