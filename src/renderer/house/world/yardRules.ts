import { LOT, isOutdoorKind, roomsOf, type Blueprint } from '@shared/home/blueprint';
import type { Rect } from '@shared/home/geometry';
import { degToYaw } from '@shared/home/geometry';
import { itemFootprint, type CatalogLookup } from '@shared/home/layout';
import { overlapDepth, type SolidBox } from '@shared/home/overlap';
import { isCar, parkingSpotOf, parkingSpotsOf } from '@shared/home/parking';
import {
  LOGS_REACH,
  MAZE_GROUND,
  TALL,
  hoopCourt,
  inFullView,
  overWater,
  viewLine,
  yardKeepClear,
  yardViews,
} from '@shared/home/yard';
import { worldToLot, type Lot } from '@shared/house/neighborhood';
import { driveCorridors } from './driveways';
import { PIECE_RADIUS, type GardenKind } from './garden';
import { FRONT_Z, porticoColumns, type GroundsPlan } from './grounds';
import { moduleInfo } from './moduleIndex';
import type { HousePlan, PlacedModule } from './plan';
import type { StreetPlan } from './streetPlan';

export interface YardIssue {
  rule:
    'overlap' | 'crowded' | 'way' | 'path' | 'gate' | 'parking' | 'view' | 'pool' | 'fire' | 'lot';
  text: string;
}

export interface YardThing extends SolidBox {
  id: string;
  kind: 'lamp' | 'bench' | 'light' | 'plant' | 'car' | 'edge' | 'other';
  // Who put it there: the user's layout, the lot's scenery, the house's dressing.
  from: 'item' | 'grounds' | 'house' | 'street';
  // High enough to hide the garden behind it.
  tall?: boolean;
}

const TALL_PIECE: ReadonlySet<GardenKind> = new Set(['treehouse', 'gazebo', 'swing', 'fountain']);

export const PIECE_BOX: Readonly<Record<GardenKind, readonly [number, number] | null>> = {
  pond: [4.3, 3],
  campfire: [3, 3],
  birdbath: [0.6, 0.6],
  swing: [3.4, 1.8],
  sandbox: [2, 2],
  doghouse: [0.9, 1.1],
  treehouse: [2.6, 2.8],
  gazebo: [3.8, 3.8],
  green: [4.4, 4.4],
  fountain: [0.9, 0.9],
  bench: [1.6, 0.7],
  chime: [0.3, 0.3],
  snowman: [0.9, 0.9],
  pumpkins: [0.9, 0.6],
  bed: null,
};

/** kit pieces that stand up from the ground (the paving, kerbs and light pools do not count) */
const SOLID_MODULE =
  /^(fence|hedge|planterWall|planterBox|planter\d|gardenPlot|lampPost|hydrant|postBox|bikeRack|aframe|porch(Post|Rail|Swing)|plantPot)/;
const PAVING = /^(pathSlab|sidewalk|driveway3|stepPaver)/;

const TREE = /^(tree|oakTree|pineTree)/;
const LEAST: Readonly<Record<string, number>> = { lamp: 4, bench: 2.5, light: 1.2 };

export interface YardInput {
  blueprint: Blueprint;
  plan: HousePlan;
  grounds: GroundsPlan;
  lot: Lot;
  catalog: CatalogLookup;
  street?: StreetPlan | null;
}

function moduleBox(m: PlacedModule, x: number, z: number, yawDeg: number): SolidBox {
  const info = m.key ? moduleInfo(m.key) : undefined;
  return {
    x,
    z,
    hx: ((info?.w ?? m.size.w) * (m.scale?.x ?? 1)) / 2,
    hz: ((info?.d ?? m.size.d) * (m.scale?.z ?? 1)) / 2,
    yaw: degToYaw(yawDeg),
  };
}

export function yardThings(input: YardInput): YardThing[] {
  const { plan, grounds, lot, catalog } = input;
  const out: YardThing[] = [];
  const at = (p: { x: number; z: number }): { x: number; z: number } => worldToLot(lot, p);
  const lotYaw = degToYaw(lot.yaw);
  for (const p of plan.items) {
    if (p.level !== 0 || !(['yard', 'pool'].includes(p.roomKind) || isCar(p.cat))) continue;
    const r = itemFootprint(p.item, p.cat);
    if (!r) continue;
    out.push({
      id: p.cat.id,
      from: 'item',
      kind: isCar(p.cat)
        ? 'car'
        : p.cat.id === 'lampPost'
          ? 'lamp'
          : p.cat.id === 'parkBench'
            ? 'bench'
            : p.cat.category === 'plant'
              ? 'plant'
              : 'other',
      x: (r.minX + r.maxX) / 2,
      z: (r.minZ + r.maxZ) / 2,
      hx: (r.maxX - r.minX) / 2,
      hz: (r.maxZ - r.minZ) / 2,
      yaw: 0,
      tall: p.cat.height >= TALL,
    });
  }
  // what is built into the yard (the castle's well, its archery butts)
  const yards = roomsOf(input.blueprint, [], 0)
    .filter((r) => isOutdoorKind(r.kind))
    .map((r) => r.rect);
  for (const f of input.blueprint.fixtures ?? []) {
    const c = boxRect(f.rect);
    if (f.level !== 0) continue;
    if (yards.some((r) => c.x > r.minX && c.x < r.maxX && c.z > r.minZ && c.z < r.maxZ))
      out.push({ ...c, id: `fixture ${f.kind}`, from: 'grounds', kind: 'other' });
  }
  const planted = (input.street?.items ?? []).filter((p) => {
    const w = at(p);
    return p.cat.category === 'plant' && w.x > 0 && w.x < LOT.w && w.z > 0 && w.z < LOT.d;
  });
  for (const p of [...grounds.items, ...planted]) {
    const w = at(p);
    const f = catalog(p.cat.id)?.footprint ?? { w: 1, d: 1 };
    // a tree is its trunk to what stands under it, a bush most of its width
    const k = /^tree/i.test(p.cat.id) ? 0.35 : 0.7;
    out.push({
      id: p.cat.id,
      from: 'grounds',
      kind: 'plant',
      ...w,
      hx: (f.w * k) / 2,
      hz: (f.d * k) / 2,
      yaw: p.yaw - lotYaw,
      tall: p.cat.height >= TALL,
    });
  }
  for (const p of grounds.garden) {
    const box = PIECE_BOX[p.kind];
    if (!box) continue;
    out.push({
      id: `garden ${p.kind}`,
      from: 'grounds',
      kind: p.kind === 'bench' ? 'bench' : 'other',
      ...at(p),
      hx: box[0] / 2,
      hz: box[1] / 2,
      yaw: p.yaw - lotYaw,
      tall: TALL_PIECE.has(p.kind),
    });
  }
  for (const k of grounds.kit) {
    if (k.kind === 'portico') {
      const w = at(k);
      for (const u of porticoColumns(k.w))
        out.push({
          id: 'portico column',
          from: 'grounds',
          kind: 'other',
          x: w.x + u,
          z: w.z - k.d + 0.3,
          hx: 0.32,
          hz: 0.32,
          yaw: 0,
          tall: true,
        });
      continue;
    }
    if (k.kind === 'bollard' || k.kind === 'pier') {
      const r = k.kind === 'pier' ? 0.26 : 0.11;
      out.push({
        id: k.kind,
        from: 'grounds',
        kind: k.kind === 'pier' ? 'edge' : 'light',
        ...at(k),
        hx: r,
        hz: r,
        yaw: 0,
      });
    } else if (k.kind === 'railing') {
      const a = at({ x: k.x0, z: k.z0 });
      const b = at({ x: k.x1, z: k.z1 });
      out.push({
        id: 'railing',
        from: 'grounds',
        kind: 'edge',
        x: (a.x + b.x) / 2,
        z: a.z,
        hx: Math.abs(b.x - a.x) / 2,
        hz: 0.15,
        yaw: 0,
      });
    }
  }
  const life: Record<string, readonly [number, number]> = {
    bins: [2, 0.7],
    bike: [1.7, 0.5],
    tools: [1, 0.4],
    barrow: [1.3, 0.7],
  };
  for (const p of grounds.life.props) {
    const box = p.kind === 'washing' ? ([p.len, 0.6] as const) : life[p.kind];
    if (!box) continue;
    out.push({
      id: p.kind,
      from: 'grounds',
      kind: 'other',
      ...at(p),
      hx: box[0] / 2,
      hz: box[1] / 2,
      yaw: ('yaw' in p ? p.yaw : 0) - lotYaw,
    });
  }
  for (const m of grounds.modules) {
    if (!SOLID_MODULE.test(m.id)) continue;
    const w = at(m);
    out.push({
      ...moduleBox(m, w.x, w.z, m.yaw - lot.yaw),
      id: m.id,
      from: w.z < 0 ? 'street' : 'grounds',
      kind: m.id === 'lampPost' ? 'lamp' : /^(fence|hedge)/.test(m.id) ? 'edge' : 'other',
    });
  }
  // the dressing in front of the house (what hangs or stands on the walls themselves is the house's
  // own business)
  const indoor = plan.indoor.get(0) ?? [];
  for (const m of plan.modules) {
    if (m.level !== 0 || !SOLID_MODULE.test(m.id)) continue;
    if (/^porchPost/.test(m.id) || (m.y > 1 && m.id !== 'porchSwing')) continue;
    if (indoor.some((r) => m.x > r.minX && m.x < r.maxX && m.z > r.minZ && m.z < r.maxZ)) continue;
    out.push({
      ...moduleBox(m, m.x, m.z, m.yaw),
      id: m.id,
      from: 'house',
      kind: /^(fence|porchRail)/.test(m.id) ? 'edge' : 'other',
    });
  }
  return out;
}

const boxRect = (r: Rect): SolidBox => ({
  x: (r.minX + r.maxX) / 2,
  z: (r.minZ + r.maxZ) / 2,
  hx: (r.maxX - r.minX) / 2,
  hz: (r.maxZ - r.minZ) / 2,
  yaw: 0,
});
const where = (t: { x: number; z: number }): string => `${t.x.toFixed(2)}, ${t.z.toFixed(2)}`;

export function yardIssues(input: YardInput): YardIssue[] {
  const { blueprint: bp, plan, grounds, lot, catalog } = input;
  const out: YardIssue[] = [];
  const say = (rule: YardIssue['rule'], text: string): void => void out.push({ rule, text });
  const things = yardThings(input);

  // overlap and crowding
  things.forEach((a, i) => {
    for (const b of things.slice(i + 1)) {
      if (a.kind === 'plant' && b.kind === 'plant') {
        // (two trees keep apart; a bush may grow under one)
        const apart = Math.hypot(a.x - b.x, a.z - b.z);
        if (TREE.test(a.id) && TREE.test(b.id) && apart < 1.8)
          say('crowded', `${a.id} at ${where(a)} grows into ${b.id} at ${where(b)}`);
        continue;
      }
      if (a.kind === 'edge' && b.kind === 'edge') continue;
      const least = a.kind === b.kind ? LEAST[a.kind] : undefined;
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      if (least !== undefined && d < least)
        say(
          'crowded',
          `${a.id} at ${where(a)} and ${b.id} at ${where(b)} are ${d.toFixed(2)} m apart`,
        );
      else if (overlapDepth(a, b) > 0.03)
        say('overlap', `${a.id} at ${where(a)} stands in ${b.id} at ${where(b)}`);
    }
  });

  // the ways in
  const drives = driveCorridors(bp);
  const clear = yardKeepClear(bp);
  const gx = Math.round(bp.gate.at.x * 2) / 2;
  const spots = parkingSpotsOf(bp);
  const porch = plan.porch;
  for (const t of things) {
    if (t.kind === 'car' || t.from === 'house' || t.kind === 'edge') continue;
    for (const r of clear) {
      // path lights stand along the path's edge: only the paving itself is closed to them
      const zone = t.kind === 'light' || t.kind === 'plant' ? shrink(r, 0.5) : r;
      if (overlapDepth(t, boxRect(zone)) > 0.03) {
        say('way', `${t.id} at ${where(t)} stands in the way (${zoneText(r)})`);
        break;
      }
    }
  }

  // out of the back doors: the garden, not the back of something
  const views = yardViews(bp);
  for (const v of views)
    for (const t of things)
      if (t.tall && t.id !== 'basketballHoop' && overlapDepth(t, boxRect(viewLine(v))) > 0.03)
        say('view', `${t.id} at ${where(t)} stands in the view from the door at ${where(v)}`);
  for (const p of plan.items) {
    if (p.cat.id !== 'basketballHoop' || p.level !== 0) continue;
    const hoop = p.item;
    for (const v of views)
      if (inFullView(hoop, v))
        say('view', `the hoop at ${where(hoop)} fills the view from the door at ${where(v)}`);
    if (Math.cos(degToYaw(hoop.rot)) > 0.5) say('view', 'the hoop turns its back to the house');
    const court = hoopCourt(hoop);
    if (court.minX < 0.5 || court.maxX > LOT.w - 0.5 || court.maxZ > LOT.d - 0.5)
      say('view', `the hoop at ${where(hoop)} faces the fence`);
    for (const r of clear)
      if (overlapDepth(boxRect(r), boxRect(court)) > 0.03)
        say('view', `the hoop at ${where(hoop)} plays across the way in (${zoneText(r)})`);
    const stones = grounds.modules
      .filter((m) => PAVING.test(m.id))
      .map((m) => ({ ...worldToLot(lot, m), id: m.id, hx: 0.3, hz: 0.3, yaw: 0 }));
    for (const t of [...things.filter((t) => t.id !== 'basketballHoop'), ...stones])
      if (overlapDepth(t, boxRect(court)) > 0.03)
        say('view', `${t.id} at ${where(t)} stands before the hoop's board`);
  }

  // the pool: boards, coping and water side by side
  if (plan.pool) {
    const { room, basin, water } = plan.pool;
    const boards = plan.modules
      .filter((m) => m.level === 0 && m.y === 0 && /^deck\d/.test(m.id))
      .map((m) => ({ ...moduleBox(m, m.x, m.z, m.yaw), id: m.id }));
    const cells = plan.modules
      .filter((m) => /^basin(Corner|Edge|Floor)$/.test(m.id))
      .map((m) => ({ x: m.x, z: m.z, hx: 0.5, hz: 0.5, yaw: 0, id: m.id }));
    const inWater = (x: number, z: number): boolean =>
      Math.abs(x - water.x) < water.w / 2 && Math.abs(z - water.z) < water.d / 2;
    for (const c of cells)
      if (![-0.4, 0.4].every((a) => [-0.4, 0.4].every((b) => inWater(c.x + a, c.z + b))))
        say('pool', `the pool runs on past its water at ${where(c)}`);
    const coping = {
      minX: basin.minX - 0.25,
      maxX: basin.maxX + 0.25,
      minZ: basin.minZ - 0.25,
      maxZ: basin.maxZ + 0.25,
    };
    for (const b of boards)
      if (overlapDepth(b, boxRect(coping)) > 0.01)
        say('pool', `the deck at ${where(b)} lies over the pool's edge`);
    // (the coping's corners are rounded: a lower board closes the notch)
    for (const x of [basin.minX - 0.125, basin.maxX + 0.125])
      for (const z of [basin.minZ - 0.125, basin.maxZ + 0.125])
        if (
          !plan.modules.some(
            (m) => m.id === 'deck025' && m.y < 0 && Math.hypot(m.x - x, m.z - z) < 0.01,
          )
        )
          say('pool', `the lawn shows at the pool's corner ${where({ x, z })}`);
    let bare = 0;
    for (let x = room.minX + 0.0625; x < room.maxX; x += 0.125)
      for (let z = room.minZ + 0.0625; z < room.maxZ; z += 0.125) {
        if (x > coping.minX && x < coping.maxX && z > coping.minZ && z < coping.maxZ) {
          if (x > basin.minX && x < basin.maxX && z > basin.minZ && z < basin.maxZ)
            bare += inWater(x, z) ? 0 : 1;
        } else if (!boards.some((b) => Math.abs(b.x - x) < b.hx && Math.abs(b.z - z) < b.hz))
          bare++;
      }
    if (bare) say('pool', `${bare} bare patches between the deck and the water`);
    for (const m of grounds.modules) {
      const at = worldToLot(lot, m);
      if (
        PAVING.test(m.id) &&
        overlapDepth(moduleBox(m, at.x, at.z, m.yaw - lot.yaw), boxRect(room)) > 0.03
      )
        say('pool', `${m.id} at ${where(at)} lies under the deck`);
    }
    for (const p of plan.items) {
      const fp = p.level === 0 ? itemFootprint(p.item, p.cat) : null;
      if (!fp) continue;
      const box = boxRect(fp);
      if (/^(pathStones|stepStones|driveway)$/.test(p.cat.id)) {
        if (overlapDepth(box, boxRect(room)) > 0.03)
          say('pool', `${p.cat.id} at ${where(p.item)} lies under the deck`);
      } else if (p.cat.activity === 'swim') {
        if (
          fp.minX < basin.minX ||
          fp.maxX > basin.maxX ||
          fp.minZ < basin.minZ ||
          fp.maxZ > basin.maxZ
        )
          say('pool', `${p.cat.id} at ${where(p.item)} lies over the pool's edge`);
      } else if (overWater(p.cat.id, fp, basin))
        say('pool', `${p.cat.id} at ${where(p.item)} hangs over the water`);
    }
  }

  // what belongs to a fire stands by it
  const fires = plan.items.filter((p) => p.cat.id === 'firePit' && p.level === 0);
  if (fires.length)
    for (const p of plan.items) {
      const reach = p.cat.id === 'logStack' ? LOGS_REACH : p.cat.id === 'stumpSeat' ? 3 : 0;
      if (p.level !== 0 || !reach) continue;
      if (!fires.some((f) => Math.hypot(f.item.x - p.item.x, f.item.z - p.item.z) <= reach))
        say('fire', `${p.cat.id} at ${where(p.item)} stands away from the fire`);
    }

  // paving that came with a house this is not leads nowhere
  for (const p of plan.items)
    if (
      /^(pathStones|stepStones|driveway)$/.test(p.cat.id) &&
      !bp.starter.some((s) => s.itemId === p.cat.id && s.roomId === p.item.roomId)
    )
      say('path', `${p.cat.id} at ${where(p.item)} is left over from another house`);

  // the front path: paving all the way from the lot line to the steps, under the middle of the door
  const front = bp.floors
    .find((f) => f.level === 0)
    ?.doors.filter((d) => d.axis === 'z' && d.at < 10 && Math.abs(d.center - gx) < 6)
    .sort((a, b) => a.at - b.at)[0];
  const doorX = porch?.doorX ?? front?.center ?? gx;
  const steps = plan.modules.find(
    (m) => m.level === 0 && /^(porchSteps200|entryStoop200)$/.test(m.id),
  );
  const stepDepth = steps?.key ? (moduleInfo(steps.key)?.d ?? 0) : 0;
  const end = porch ? porch.zFront - stepDepth : (front?.at ?? 6) - 1.3;
  const paving: SolidBox[] = grounds.modules
    .filter((m) => PAVING.test(m.id))
    .map((m) => {
      const w = worldToLot(lot, m);
      return moduleBox(m, w.x, w.z, m.yaw - lot.yaw);
    });
  if (Math.abs(doorX - gx) > 0.3) say('path', `the gate is at ${gx}, the front door at ${doorX}`);
  let gap = 0;
  for (let z = 0.05; z <= end; z += 0.05) {
    const on = paving.some((b) => overlapDepth(b, { x: gx, z, hx: 0.3, hz: 0.01, yaw: 0 }) > 0);
    gap = on ? 0 : gap + 0.05;
    if (gap > 0.14) {
      say(
        'path',
        `the front path breaks off at z ${z.toFixed(2)} (the way in is at ${end.toFixed(2)})`,
      );
      break;
    }
  }
  const lights = things.filter((t) => t.kind === 'light' && t.z < end && Math.abs(t.x - gx) < 1.8);
  for (const l of lights)
    if (!lights.some((o) => Math.abs(o.x + l.x - 2 * gx) < 0.1 && Math.abs(o.z - l.z) < 0.1))
      say('path', `the path light at ${where(l)} has no partner across the path`);

  // the steps down from the pool deck meet a path
  const outdoor = new Map(roomsOf(bp).map((r) => [r.id, r.kind]));
  for (const d of bp.floors.find((f) => f.level === 0)?.doors ?? []) {
    if (d.axis !== 'z' || outdoor.get(d.rooms[0]) !== 'pool' || outdoor.get(d.rooms[1]) !== 'yard')
      continue;
    const stones = plan.items
      .filter((p) => /^(pathStones|stepStones)$/.test(p.cat.id))
      .map((p) => ({ x: p.x, z: p.z }));
    if (
      ![...paving, ...stones].some(
        (p) => Math.abs(p.x - d.center) < 1.2 && p.z > d.at && p.z < d.at + 2,
      )
    )
      say('path', `the deck's steps at ${d.center}, ${d.at} lead onto bare lawn`);
  }

  // both ends of every stepping-stone path stand at something: a door, a bench, a pond, another
  // path
  const pavers = grounds.modules.filter((m) => m.id === 'stepPaver').map((m) => worldToLot(lot, m));
  const near = (a: { x: number; z: number }, b: { x: number; z: number }, d: number): boolean =>
    Math.hypot(a.x - b.x, a.z - b.z) < d;
  const runs: (typeof pavers)[] = [];
  for (const s of pavers) {
    const last = runs[runs.length - 1];
    if (last && near(last[last.length - 1]!, s, 2.2)) last.push(s);
    else runs.push([s]);
  }
  // ...and nothing the house came with stands across one
  for (let k = 1; k < runs.length; k++) {
    const [a, b] = [runs[k - 1]!.at(-1)!, runs[k]![0]!];
    if (!near(a, b, 4.5)) continue;
    const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    for (const t of things)
      if (t.from === 'item' && t.kind !== 'plant' && near(t, mid, 1.2))
        say('path', `${t.id} at ${where(t)} breaks the stepping stones`);
  }
  const marks = [
    ...things
      .filter((t) => t.kind !== 'plant' && t.kind !== 'light')
      .map((t) => ({ x: t.x, z: t.z, r: Math.max(t.hx, t.hz) })),
    ...grounds.garden.map((p) => ({ ...worldToLot(lot, p), r: PIECE_RADIUS[p.kind] })),
    ...grounds.modules
      .filter((m) => /^(pathSlab|sidewalk)/.test(m.id))
      .map((m) => {
        const w = worldToLot(lot, m);
        const box = moduleBox(m, w.x, w.z, m.yaw - lot.yaw);
        return { ...w, r: Math.max(box.hx, box.hz) };
      }),
  ];
  const walls = [...(plan.indoor.get(0) ?? []), ...(plan.pool ? [plan.pool.room] : [])];
  for (const run of runs)
    for (const end of [run[0]!, run[run.length - 1]!]) {
      const meets =
        marks.some((m) => near(m, end, m.r + 1.6)) ||
        walls.some(
          (r) =>
            end.x > r.minX - 1.6 &&
            end.x < r.maxX + 1.6 &&
            end.z > r.minZ - 1.6 &&
            end.z < r.maxZ + 1.6,
        ) ||
        runs.some((o) => o !== run && o.some((s) => near(s, end, 1.6)));
      if (!meets) say('path', `the stepping stones stop at ${where(end)} on bare lawn`);
    }

  // the maze's entrance (the gap in its near row of hedge) is open
  const maze = MAZE_GROUND[bp.tier];
  const row = maze
    ? things
        .filter((t) => t.id === 'hedge100' && Math.abs(t.z - maze.minZ - 0.5) < 0.1)
        .map((t) => t.x)
        .sort((a, b) => a - b)
    : [];
  for (let k = 1; maze && k < row.length; k++) {
    if (row[k]! - row[k - 1]! < 1.5) continue;
    const x = (row[k]! + row[k - 1]!) / 2;
    const way = { minX: x - 0.5, maxX: x + 0.5, minZ: maze.minZ - 1.2, maxZ: maze.minZ };
    for (const t of things)
      if (t.kind !== 'light' && overlapDepth(t, boxRect(way)) > 0.03)
        say('way', `${t.id} at ${where(t)} stands before the maze's entrance`);
  }

  // the frontage: closed the whole width but for the gate and the car drives
  if (bp.style !== 'skyscraper') {
    const line = things.filter(
      (t) => t.kind === 'edge' && t.from === 'grounds' && Math.abs(t.z - FRONT_Z) < 0.8,
    );
    const gates = grounds.gates.map((g) => {
      const h = worldToLot(lot, g);
      const dir = Math.cos(g.yaw - degToYaw(lot.yaw)) > 0 ? 1 : -1;
      return [Math.min(h.x, h.x + dir * g.width), Math.max(h.x, h.x + dir * g.width)] as const;
    });
    let open: number | null = null;
    for (let x = 0.3; x <= LOT.w - 0.3; x += 0.1) {
      const shut =
        line.some((t) => Math.abs(t.x - x) <= t.hx + 0.2) ||
        gates.some(([a, b]) => x > a - 0.2 && x < b + 0.2) ||
        drives.some((d) => x > d.oa - 0.8 && x < d.ob + 0.8);
      if (!shut) open ??= x;
      if ((shut || x > LOT.w - 0.4) && open !== null) {
        if (x - open > 0.25)
          say(
            'gate',
            `the frontage is open from ${open.toFixed(1)} to ${x.toFixed(1)} with no gate`,
          );
        open = null;
      }
    }
    if (!gates.some(([a, b]) => gx > a - 0.2 && gx < b + 0.2)) say('gate', `no gate at the path`);
  }

  // cars
  const used = new Map<string, string>();
  for (const p of plan.items) {
    if (!isCar(p.cat)) continue;
    const s = parkingSpotOf(p.item, p.cat, spots);
    if (!s) say('parking', `${p.cat.id} at ${where(p.item)} is not in a parking spot`);
    else if (used.has(s.id)) say('parking', `${p.cat.id} shares ${s.id} with ${used.get(s.id)}`);
    else used.set(s.id, p.cat.id);
  }

  // the lot
  for (const t of things) {
    if (t.x < 0 || t.x > LOT.w || t.z > LOT.d || (t.z < 0 && t.from !== 'street'))
      say('lot', `${t.id} at ${where(t)} is off the lot`);
  }
  void catalog;
  return out;
}

function shrink(r: Rect, by: number): Rect {
  const c = { x: (r.minX + r.maxX) / 2, z: (r.minZ + r.maxZ) / 2 };
  const hx = Math.max(0.2, (r.maxX - r.minX) / 2 - by);
  return { minX: c.x - hx, maxX: c.x + hx, minZ: r.minZ, maxZ: r.maxZ };
}
const zoneText = (r: Rect): string =>
  `x ${r.minX.toFixed(1)}..${r.maxX.toFixed(1)}, z ${r.minZ.toFixed(1)}..${r.maxZ.toFixed(1)}`;
