// the street and its dressing (Crew House C4): what stands on the cul-de-sac besides the houses.

import { LOT } from '../home/blueprint';
import type { Vec2 } from '../home/geometry';
import { botLotPieces, botZones } from './botLots';
import { seeded, lotToWorld, type Lot, type Neighborhood } from './neighborhood';

export type StreetRole =
  | 'road'
  | 'curb'
  | 'sidewalk'
  | 'ring-road'
  | 'ring-curb'
  | 'ring-sidewalk'
  | 'island'
  | 'lamp'
  | 'lot-sign'
  | 'tree'
  | 'bush'
  | 'mailbox'
  // ground
  | 'lawn'
  | 'edge'
  | 'fence-tufts'
  | 'wildflowers'
  | 'clover'
  // street dressing
  | 'crosswalk'
  | 'curb-ramp'
  | 'manhole'
  | 'drain'
  | 'tree-grate'
  | 'bus-stop'
  | 'hydrant'
  | 'bench'
  | 'bin'
  | 'bike-rack'
  | 'post-box'
  | 'mouth-road'
  | 'mouth-curb'
  | 'mouth-sidewalk'
  | 'light-pool'
  | 'island-fountain'
  | 'island-bench'
  // lots
  | 'fence'
  | 'fence-post'
  | 'gate'
  | 'path'
  | 'hedge'
  | 'survey-stake'
  | 'survey-string'
  | 'survey-mow'
  | 'garden'
  | 'picnic'
  // the bot houses' yards (botLots.ts)
  | 'driveway'
  | 'car'
  | 'hoop'
  | 'lounger'
  | 'umbrella'
  | 'weeds'
  | 'bench';

export interface StreetPiece {
  kind: 'module' | 'item';
  id: string;
  role: StreetRole;
  x: number;
  z: number;
  // Degrees, three.js rotation.y.
  yaw: number;
  // The lot a dressing piece belongs to (not set for the road, curbs, sidewalks and lamps).
  lot?: Lot['id'];
  variant?: string;
}

export const STREET_MODULES_USED = [
  'roadStraight4',
  'curb2',
  'sidewalk200',
  'roadArc15',
  'curbArc15',
  'sidewalkArc15',
  'islandDisc',
  'lampPost',
  'lotSign',
  // ground
  'lawn8a',
  'lawn8b',
  'lawn8c',
  'edgeStrip200',
  'tuftRow200',
  'mownLine4',
  'wildflowerPatch',
  'cloverPatch',
  'lightPool',
  // street dressing
  'roadCrosswalk8',
  'curbRampX',
  'manhole',
  'stormDrain',
  'treeGrate',
  'busStop',
  'hydrant',
  'bikeRack',
  'postBox',
  'islandFountain',
  'ringBench',
  // lots
  'fence200',
  'fence100',
  'fence050',
  'fencePost',
  'fenceGate100',
  'hedge200',
  'pathSlab100',
  'inviteSign',
  'driveway3',
  'surveyStake',
  'surveyString4',
  'gardenPlot',
  'picnicTable',
] as const;

export const STREET_ITEMS_USED = [
  'mailbox',
  'treeDefault',
  'treeOak',
  'treePine',
  'treeCone',
  'bushLarge',
  'bushFlowers',
  'parkBench',
  'trashcan',
  // the bot houses' yards
  'carSportsSedan',
  'carLuxurySuv',
  'basketballHoop',
  'poolLounger',
  'poolUmbrella',
  'pottedPlant',
  'fernBig',
  'flowerPatch',
] as const;

// The straight road stops where the turnaround ring begins.
export const STRAIGHT_END = 116;
export const ARC_COUNT = 24;
export const ARC_GAP: ReadonlySet<number> = new Set([11, 12, 13]);
const TREES = ['treeDefault', 'treeOak', 'treePine', 'treeCone'] as const;
const BUSHES = ['bushLarge', 'bushFlowers'] as const;
export const BUILDING_PLOT = { minX: 6, maxX: 36, minZ: 4, maxZ: 36 } as const;

export const EMPTY_GATE_X = 14;
export const OWNER_GATE_X = 20;
const MAILBOX_VARIANTS = ['coral', 'mint', 'butter'] as const;
export const CROSSWALK_X = [40, 80] as const;
export const EMPTY_LOT = {
  survey: { minX: 8, maxX: 20, minZ: 9, maxZ: 21 },
  garden: { x: 30, z: 14.5, w: 7, d: 3.8 },
  picnic: { x: 30, z: 24, w: 2, d: 2 },
  wildflowers: [
    { x: 5, z: 21 },
    { x: 36, z: 40 },
  ],
  clover: [
    { x: 26, z: 35 },
    { x: 8, z: 38 },
  ],
} as const;

const r2 = (v: number): number => Math.round(v * 100) / 100;

export function fenceRun(
  a: number,
  b: number,
): { id: 'fence200' | 'fence100' | 'fence050'; at: number }[] {
  const out: { id: 'fence200' | 'fence100' | 'fence050'; at: number }[] = [];
  let x = a;
  for (const [id, len] of [
    ['fence200', 2],
    ['fence100', 1],
    ['fence050', 0.5],
  ] as const) {
    while (b - x >= len - 1e-6) {
      out.push({ id, at: x + len / 2 });
      x += len;
    }
  }
  return out;
}

interface Zone {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** A point's distance to a rectangle (0 inside) */
function distToRect(p: Vec2, r: Zone): number {
  const dx = Math.max(r.minX - p.x, 0, p.x - r.maxX);
  const dz = Math.max(r.minZ - p.z, 0, p.z - r.maxZ);
  return Math.hypot(dx, dz);
}

export function emptyLotZones(): Zone[] {
  const e = EMPTY_LOT;
  const box = (x: number, z: number, w: number, d: number): Zone => ({
    minX: x - w / 2,
    maxX: x + w / 2,
    minZ: z - d / 2,
    maxZ: z + d / 2,
  });
  return [
    { ...e.survey },
    box(e.garden.x, e.garden.z, e.garden.w, e.garden.d),
    box(e.picnic.x, e.picnic.z, e.picnic.w, e.picnic.d),
    ...e.wildflowers.map((p) => box(p.x, p.z, 2.2, 2.2)),
    ...e.clover.map((p) => box(p.x, p.z, 1.6, 1.6)),
  ];
}

// Where a lot's gate stands on its frontage
export function gateXOf(lot: Lot, ownerGateX: number = OWNER_GATE_X): number {
  const o = lot.occupant;
  return o.kind === 'owner'
    ? ownerGateX
    : o.kind === 'bot' || o.kind === 'friend'
      ? o.gateX
      : EMPTY_GATE_X;
}

export function streetPieces(
  n: Neighborhood,
  ownerGateX: number = OWNER_GATE_X,
  opts: { inviteSign?: boolean } = {},
): StreetPiece[] {
  const inviteSign = opts.inviteSign ?? true;
  const out: StreetPiece[] = [];
  const half = n.street.width / 2;

  // ---- the straight road, curbs and sidewalks (z = 0 is the centreline, +x runs toward the
  // turnaround)
  for (let i = 0; i * 4 < STRAIGHT_END; i++)
    out.push({ kind: 'module', id: 'roadStraight4', role: 'road', x: 2 + 4 * i, z: 0, yaw: 90 });
  for (const side of [1, -1] as const) {
    for (let i = 0; i * 2 < STRAIGHT_END; i++) {
      out.push({
        kind: 'module',
        id: 'curb2',
        role: 'curb',
        x: 1 + 2 * i,
        z: side * (half + 0.075),
        yaw: side === 1 ? 270 : 90,
      });
    }
    for (let i = 0; i * 2 < n.street.length; i++) {
      out.push({
        kind: 'module',
        id: 'sidewalk200',
        role: 'sidewalk',
        x: 1 + 2 * i,
        z: side * (half + n.street.sidewalk / 2),
        yaw: 0,
      });
    }
  }

  for (const x of [STRAIGHT_END + 2, STRAIGHT_END + 6])
    out.push({ kind: 'module', id: 'roadStraight4', role: 'mouth-road', x, z: 0, yaw: 90 });
  for (const side of [1, -1] as const) {
    for (const x of [STRAIGHT_END + 1, STRAIGHT_END + 3, STRAIGHT_END + 5, STRAIGHT_END + 7])
      out.push({
        kind: 'module',
        id: 'curb2',
        role: 'mouth-curb',
        x,
        z: side * (half + 0.075),
        yaw: side === 1 ? 270 : 90,
      });
    for (const x of [n.street.length + 1, n.street.length + 3])
      out.push({
        kind: 'module',
        id: 'sidewalk200',
        role: 'mouth-sidewalk',
        x,
        z: side * (half + n.street.sidewalk / 2),
        yaw: 0,
      });
  }

  // ---- street dressing
  for (const x of CROSSWALK_X) {
    out.push({ kind: 'module', id: 'roadCrosswalk8', role: 'crosswalk', x, z: 0, yaw: 90 });
    for (const side of [1, -1] as const)
      out.push({
        kind: 'module',
        id: 'curbRampX',
        role: 'curb-ramp',
        x,
        z: side * (half + 0.075),
        yaw: side === 1 ? 270 : 90,
      });
  }
  for (const [x, lane] of [
    [22, 2],
    [58, -2],
    [94, 2],
  ] as const)
    out.push({ kind: 'module', id: 'manhole', role: 'manhole', x, z: lane, yaw: 0 });
  for (const x of [34, 74, 110])
    for (const side of [1, -1] as const)
      out.push({
        kind: 'module',
        id: 'stormDrain',
        role: 'drain',
        x,
        z: side * (half + 0.075),
        yaw: side === 1 ? 270 : 90,
      });

  // ---- the turnaround: a ring road with its curb and sidewalk, around a grass island
  const c = n.turnaround.center;
  out.push({ kind: 'module', id: 'islandDisc', role: 'island', x: c.x, z: c.z, yaw: 0 });
  // the centrepiece: a fountain on the plaza and six ring benches (36 degrees each, centred every
  // 60)
  out.push({
    kind: 'module',
    id: 'islandFountain',
    role: 'island-fountain',
    x: c.x,
    z: c.z,
    yaw: 0,
  });
  for (let k = 0; k < 6; k++)
    out.push({
      kind: 'module',
      id: 'ringBench',
      role: 'island-bench',
      x: c.x,
      z: c.z,
      yaw: r2(-k * 60),
    });
  for (let k = 0; k < ARC_COUNT; k++) {
    if (ARC_GAP.has(k)) continue;
    const yaw = r2(-k * 15);
    out.push({ kind: 'module', id: 'roadArc15', role: 'ring-road', x: c.x, z: c.z, yaw });
    out.push({ kind: 'module', id: 'curbArc15', role: 'ring-curb', x: c.x, z: c.z, yaw });
    out.push({ kind: 'module', id: 'sidewalkArc15', role: 'ring-sidewalk', x: c.x, z: c.z, yaw });
  }

  // ---- lamps (generateCulDeSac decides where): the head faces the road
  for (const lamp of n.lamps)
    out.push({
      kind: 'module',
      id: 'lampPost',
      role: 'lamp',
      x: r2(lamp.at.x),
      z: r2(lamp.at.z),
      yaw: lamp.at.z > 0 ? 180 : 0,
    });

  for (const lamp of n.lamps)
    out.push({
      kind: 'module',
      id: 'lightPool',
      role: 'light-pool',
      x: r2(lamp.at.x + (lamp.at.z > 0 ? -0.38 : 0.38)),
      z: r2(lamp.at.z),
      yaw: 0,
    });

  // ---- sidewalk dressing
  const gateWorldXs = (side: 1 | -1): number[] =>
    n.lots
      .filter((lot) => (lot.side === 'right' ? 1 : -1) === side)
      .map((lot) => lotToWorld(lot, { x: gateXOf(lot, ownerGateX), z: 0 }).x);
  const roadYaw = (side: 1 | -1): number => (side === 1 ? 180 : 0); // the front of a street prop faces the road
  const busAt = { '1': 100, '-1': 60 } as const;
  for (const side of [1, -1] as const) {
    const gates = gateWorldXs(side);
    const lampXs = n.lamps.filter((l) => Math.sign(l.at.z) === side).map((l) => l.at.x);
    const busX = busAt[String(side) as '1' | '-1'];
    for (const x of [2, 20, 60, 100, 118]) {
      if (Math.abs(x - busX) < 3.5) continue; // the bus stop stands here
      if (gates.some((g) => Math.abs(g - x) < 2.2)) continue;
      if (lampXs.some((lx) => Math.abs(lx - x) < 3)) continue;
      out.push({ kind: 'module', id: 'treeGrate', role: 'tree-grate', x, z: side * 5.0, yaw: 0 });
    }
    out.push({
      kind: 'module',
      id: 'busStop',
      role: 'bus-stop',
      x: busX,
      z: side * 5.1,
      yaw: roadYaw(side),
    });
  }
  out.push({ kind: 'module', id: 'postBox', role: 'post-box', x: 5, z: 4.55, yaw: 180 });
  for (const [x, side] of [
    [16.5, 1],
    [67, -1],
  ] as const)
    out.push({
      kind: 'module',
      id: 'hydrant',
      role: 'hydrant',
      x,
      z: side * 4.55,
      yaw: roadYaw(side),
    });
  for (const [x, side] of [
    [46, 1],
    [106, 1],
    [74, -1],
    [14, -1],
  ] as const) {
    out.push({
      kind: 'item',
      id: 'parkBench',
      role: 'bench',
      x,
      z: side * 5.45,
      yaw: roadYaw(side),
    });
    out.push({
      kind: 'item',
      id: 'trashcan',
      role: 'bin',
      x: x + 1.5,
      z: side * 5.1,
      yaw: roadYaw(side),
    });
  }
  for (const [x, side] of [
    [36, 1],
    [84, -1],
  ] as const)
    out.push({ kind: 'module', id: 'bikeRack', role: 'bike-rack', x, z: side * 5.1, yaw: 90 });

  // ---- the island's trees (the disc reuses the catalog's trees and bushes)
  const islandRand = seeded(`${n.seed}:island`);
  for (let k = 0; k < 5; k++) {
    const a = ((k + islandRand() * 0.6) / 5) * Math.PI * 2;
    const radius = 6.4 + islandRand() * 4.2;
    out.push({
      kind: 'item',
      id: TREES[Math.floor(islandRand() * TREES.length)] as string,
      role: 'tree',
      x: r2(c.x + Math.cos(a) * radius),
      z: r2(c.z + Math.sin(a) * radius),
      yaw: Math.floor(islandRand() * 24) * 15,
    });
  }

  // ---- the lots: a sign and a mailbox on every empty one, trees and bushes on all of them
  for (const lot of n.lots) {
    const rand = seeded(`${n.seed}:${lot.id}:${lot.decor.seed}`);
    const owner = lot.occupant.kind === 'owner';
    const bot = lot.occupant.kind === 'bot' ? lot.occupant : null;
    // a friend's house stands on the lot (their own garden is drawn from their snapshot's lot
    const friend = lot.occupant.kind === 'friend';
    const world = (p: Vec2): Vec2 => {
      const w = lotToWorld(lot, p);
      return { x: r2(w.x), z: r2(w.z) };
    };
    const gateX = gateXOf(lot, ownerGateX);
    const zones = owner || friend ? [] : bot ? botZones(bot) : emptyLotZones();
    if (!owner) {
      const sign = world({ x: gateX + 1.6, z: 1.3 });
      if (!bot && !friend && inviteSign)
        out.push({
          kind: 'module',
          id: 'inviteSign',
          role: 'lot-sign',
          ...sign,
          yaw: (lot.yaw + 180) % 360,
          lot: lot.id,
        });
      const box = world({ x: LOT.w - 4.5, z: 1.0 });
      out.push({
        kind: 'item',
        id: 'mailbox',
        role: 'mailbox',
        ...box,
        yaw: (lot.yaw + 270) % 360,
        variant: MAILBOX_VARIANTS[
          (Number(lot.id.slice(-1)) - 1) % MAILBOX_VARIANTS.length
        ] as string,
        lot: lot.id,
      });
    }
    // trees: 2 or 3 spread over the lot; on the user's lot they keep out of the building plot
    const trees = 2 + Math.floor(rand() * 2);
    const placed: Vec2[] = [];
    for (let k = 0, tries = 0; k < trees && tries < 60; tries++) {
      const p = { x: 3 + rand() * (LOT.w - 6), z: 7 + rand() * (LOT.d - 10) };
      const inPlot =
        p.x > BUILDING_PLOT.minX &&
        p.x < BUILDING_PLOT.maxX &&
        p.z > BUILDING_PLOT.minZ &&
        p.z < BUILDING_PLOT.maxZ;
      if ((owner || bot || friend) && inPlot) continue;
      if (zones.some((zr) => distToRect(p, zr) < 2.4)) continue; // the survey, garden and picnic keep their sky
      if (placed.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 6)) continue;
      placed.push(p);
      k++;
      out.push({
        kind: 'item',
        id: TREES[Math.floor(rand() * TREES.length)] as string,
        role: 'tree',
        ...world({ x: Math.round(p.x * 4) / 4, z: Math.round(p.z * 4) / 4 }),
        yaw: Math.floor(rand() * 24) * 15,
        lot: lot.id,
      });
    }
    // a hedge-like row of bushes along the front corners, off the user's gate path
    for (const x of [3.5, LOT.w - 9]) {
      out.push({
        kind: 'item',
        id: BUSHES[Math.floor(rand() * BUSHES.length)] as string,
        role: 'bush',
        ...world({ x, z: 2.2 }),
        yaw: 0,
        lot: lot.id,
      });
    }

    const ground = seeded(`${n.seed}:${lot.id}:ground`);
    const looks = new Map<string, string>();
    for (let k = 0; k < 6; k++)
      for (let i = 0; i < 5; i++) {
        const bad = new Set(
          [
            [i - 1, k],
            [i, k - 1],
            [i - 1, k - 1],
            [i + 1, k - 1],
          ].map(([a, b]) => looks.get(`${a},${b}`)),
        );
        const options: string[] = [];
        for (let v = 0; v < 3; v++)
          for (let t = 0; t < 4; t++) if (!bad.has(`${v}${t}`)) options.push(`${v}${t}`);
        const pick = options[Math.floor(ground() * options.length)] as string;
        looks.set(`${i},${k}`, pick);
        out.push({
          kind: 'module',
          id: `lawn8${'abc'[Number(pick[0])]}`,
          role: 'lawn',
          ...world({ x: 4 + 8 * i, z: 4 + 8 * k }),
          yaw: (lot.yaw + 90 * Number(pick[1])) % 360,
          lot: lot.id,
        });
      }
    // a bot lot's driveway crosses the frontage: no fence, edge strip, hedge or tuft row there
    const drive = bot?.driveway ?? null;
    const inDrive = (x: number, pad = 0): boolean =>
      drive !== null && x > drive.x0 - pad && x < drive.x1 + pad;
    for (let i = 0; i * 2 < LOT.w; i++) {
      const x = 1 + 2 * i;
      if (Math.abs(x - gateX) < 1.7) continue; // the path crosses the strip here
      if (inDrive(x, 1)) continue;
      out.push({
        kind: 'module',
        id: 'edgeStrip200',
        role: 'edge',
        ...world({ x, z: 0 }),
        yaw: lot.yaw,
        lot: lot.id,
      });
    }

    // the lot's property lines
    for (let k = 0; k * 2 < LOT.d; k++)
      out.push({
        kind: 'module',
        id: 'edgeStrip200',
        role: 'edge',
        ...world({ x: 0.1, z: 1 + 2 * k }),
        yaw: (lot.yaw + 90) % 360,
        lot: lot.id,
      });
    for (let i = 0; i * 2 < LOT.w; i++)
      out.push({
        kind: 'module',
        id: 'edgeStrip200',
        role: 'edge',
        ...world({ x: 1 + 2 * i, z: LOT.d - 0.1 }),
        yaw: (lot.yaw + 180) % 360,
        lot: lot.id,
      });

    const ZF = 0.2;
    const gx = Math.round(gateX * 2) / 2;
    const runs: [number, number][] = [];
    for (const [a, b] of [
      [0, gx - 0.5],
      [gx + 0.5, LOT.w],
    ] as const) {
      if (drive && drive.x0 > a && drive.x1 < b) {
        runs.push([a, drive.x0], [drive.x1, b]);
      } else runs.push([a, b]);
    }
    for (const [a, b] of runs) {
      for (const f of fenceRun(a, b))
        out.push({
          kind: 'module',
          id: f.id,
          role: 'fence',
          ...world({ x: f.at, z: ZF }),
          yaw: lot.yaw,
          lot: lot.id,
        });
      // tufts along the fence line, behind it, in 2 m pieces over the same run
      for (let x = a + 1; x <= b - 1 + 1e-6; x += 2)
        out.push({
          kind: 'module',
          id: 'tuftRow200',
          role: 'fence-tufts',
          ...world({ x, z: ZF + 0.18 }),
          yaw: lot.yaw,
          lot: lot.id,
        });
    }
    const postXs = new Set<number>([0.1, LOT.w - 0.1, gx - 0.5, gx + 0.5]); // the end posts stand 10 cm inside the lot line
    for (let x = 4; x < LOT.w; x += 4) if (Math.abs(x - gx) > 1 && !inDrive(x, 0.05)) postXs.add(x);
    if (drive) {
      postXs.add(drive.x0);
      postXs.add(drive.x1);
    }
    for (const x of [...postXs].sort((p, q) => p - q))
      out.push({
        kind: 'module',
        id: 'fencePost',
        role: 'fence-post',
        ...world({ x, z: ZF }),
        yaw: lot.yaw,
        lot: lot.id,
      });
    out.push({
      kind: 'module',
      id: 'fenceGate100',
      role: 'gate',
      ...world({ x: gx, z: ZF }),
      yaw: lot.yaw,
      lot: lot.id,
    });
    // the path from the gate: 1 m flagstones up to the door (the user's house stands at z = 6) or
    // the survey (z = 9)
    const pathEnd = owner || bot || friend ? 6 : EMPTY_LOT.survey.minZ;
    for (let k = 0; k + 0.5 < pathEnd; k++)
      out.push({
        kind: 'module',
        id: 'pathSlab100',
        role: 'path',
        ...world({ x: gx, z: 0.5 + k }),
        yaw: (lot.yaw + (k % 2) * 180) % 360,
        lot: lot.id,
      });
    // hedges: two 6 m runs flanking the gate behind the fence
    for (const [a, b] of [
      [gx - 9, gx - 3],
      [gx + 3, gx + 9],
    ] as const)
      for (let x = a + 1; x < b; x += 2) {
        if (inDrive(x, 1.1)) continue;
        out.push({
          kind: 'module',
          id: 'hedge200',
          role: 'hedge',
          ...world({ x, z: 0.85 }),
          yaw: lot.yaw,
          lot: lot.id,
        });
      }

    // ---- a bot house's yard (the car, the hoop, the loungers, the weeds): shared/house/botLots.ts
    if (bot) out.push(...botLotPieces(lot, bot));

    // ---- an empty lot's set: the survey footprint, a community garden, a picnic table, flower
    // patches
    if (!owner && !bot && !friend) {
      const sv = EMPTY_LOT.survey;
      const stakes: Vec2[] = [];
      for (const [x0, z0, x1, z1] of [
        [sv.minX, sv.minZ, sv.maxX, sv.minZ],
        [sv.maxX, sv.minZ, sv.maxX, sv.maxZ],
        [sv.maxX, sv.maxZ, sv.minX, sv.maxZ],
        [sv.minX, sv.maxZ, sv.minX, sv.minZ],
      ] as const) {
        const len = Math.hypot(x1 - x0, z1 - z0);
        const dx = (x1 - x0) / len;
        const dz = (z1 - z0) / len;
        const yaw = Math.abs(dx) > 0.5 ? lot.yaw : (lot.yaw + 90) % 360;
        for (let s = 0; s * 4 < len - 1e-6; s++) {
          stakes.push({ x: x0 + dx * 4 * s, z: z0 + dz * 4 * s });
          const mid = { x: x0 + dx * (4 * s + 2), z: z0 + dz * (4 * s + 2) };
          out.push({
            kind: 'module',
            id: 'mownLine4',
            role: 'survey-mow',
            ...world(mid),
            yaw,
            lot: lot.id,
          });
          out.push({
            kind: 'module',
            id: 'surveyString4',
            role: 'survey-string',
            ...world(mid),
            yaw,
            lot: lot.id,
          });
        }
      }
      for (const p of stakes)
        out.push({
          kind: 'module',
          id: 'surveyStake',
          role: 'survey-stake',
          ...world(p),
          yaw: lot.yaw,
          lot: lot.id,
        });
      out.push({
        kind: 'module',
        id: 'gardenPlot',
        role: 'garden',
        ...world({ x: EMPTY_LOT.garden.x, z: EMPTY_LOT.garden.z }),
        yaw: lot.yaw,
        lot: lot.id,
      });
      out.push({
        kind: 'module',
        id: 'picnicTable',
        role: 'picnic',
        ...world({ x: EMPTY_LOT.picnic.x, z: EMPTY_LOT.picnic.z }),
        yaw: lot.yaw,
        lot: lot.id,
      });
      for (const p of EMPTY_LOT.wildflowers)
        out.push({
          kind: 'module',
          id: 'wildflowerPatch',
          role: 'wildflowers',
          ...world(p),
          yaw: lot.yaw,
          lot: lot.id,
        });
      for (const p of EMPTY_LOT.clover)
        out.push({
          kind: 'module',
          id: 'cloverPatch',
          role: 'clover',
          ...world(p),
          yaw: lot.yaw,
          lot: lot.id,
        });
    }
  }
  return out;
}

export function streetSummary(pieces: readonly StreetPiece[]): Record<StreetRole, number> {
  const counts = {} as Record<StreetRole, number>;
  for (const p of pieces) counts[p.role] = (counts[p.role] ?? 0) + 1;
  return counts;
}
