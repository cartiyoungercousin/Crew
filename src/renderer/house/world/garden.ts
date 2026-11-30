import type { Rect } from '@shared/home/geometry';
import { LOT } from '@shared/home/blueprint';
import { MAZE_GROUND } from '@shared/home/yard';
import type { Grounds, Style } from './grounds';

export type GardenKind =
  | 'pond'
  | 'campfire'
  | 'birdbath'
  | 'swing'
  | 'sandbox'
  | 'doghouse'
  | 'treehouse'
  | 'gazebo'
  | 'green'
  | 'fountain'
  | 'bench'
  | 'chime'
  | 'snowman'
  | 'pumpkins'
  | 'bed';

export interface GardenPiece {
  kind: GardenKind;
  id: string;
  x: number;
  z: number;
  yaw: number;
  w?: number;
  d?: number;
}

// How much room each set piece keeps clear of plants (m).
export const PIECE_RADIUS: Readonly<Record<GardenKind, number>> = {
  pond: 2.6,
  campfire: 2.3,
  birdbath: 0.7,
  swing: 2.1,
  sandbox: 1.5,
  doghouse: 0.9,
  treehouse: 2,
  gazebo: 2.5,
  green: 3,
  fountain: 1.1,
  bench: 1,
  chime: 0.5,
  snowman: 0.6,
  pumpkins: 0.6,
  bed: 0,
};

const MAZE_SMALL = [
  '####.####',
  '#.....#.#',
  '#.###.#.#',
  '#.#o..#.#',
  '#.#####.#',
  '#.......#',
  '#########',
];
const MAZE_LARGE = [
  '#####.#####',
  '#.........#',
  '#.###.###.#',
  '#.#.....#.#',
  '#.#.#o#.#.#',
  '#.#.#.#.#.#',
  '#...#...#.#',
  '#.#######.#',
  '###########',
];

export function winding(
  g: Grounds,
  a: readonly [number, number],
  c: readonly [number, number],
  b: readonly [number, number],
  modern: boolean,
): void {
  const at = (t: number): [number, number] => [
    (1 - t) * (1 - t) * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0],
    (1 - t) * (1 - t) * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1],
  ];
  // the curve's length, roughly
  let len = 0;
  let prev = at(0);
  for (let i = 1; i <= 20; i++) {
    const p = at(i / 20);
    len += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
    prev = p;
  }
  const n = Math.max(2, Math.round(len / 0.85));
  let lamp = 0;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const [x, z] = at(t);
    const [x2, z2] = at(Math.min(1, t + 0.02));
    const [x1, z1] = at(Math.max(0, t - 0.02));
    const yaw = (Math.atan2(x2 - x1, z2 - z1) * 180) / Math.PI;
    const wob = ((i * 37) % 9) - 4;
    // (a stone gives way to what the user put there)
    if (!g.free(x, z, -0.3)) continue;
    g.mod('villa', 'stepPaver', x + (i % 2 ? 0.08 : -0.08), z, yaw + 90 + wob);
    g.take(x, z, 0.6);
    if (i > 0 && i < n && i % 5 === 2) {
      // a lamp on alternate sides, 0.75 m off the path
      const nx = (z2 - z1) / Math.hypot(x2 - x1, z2 - z1);
      const nz = -(x2 - x1) / Math.hypot(x2 - x1, z2 - z1);
      const s = lamp++ % 2 ? 1 : -1;
      if (g.free(x + nx * 0.75 * s, z + nz * 0.75 * s, 0.2))
        g.bollard(x + nx * 0.75 * s, z + nz * 0.75 * s, modern);
    }
  }
}

function maze(g: Grounds, rows: readonly string[], at: Rect | undefined): boolean {
  // (never planted over something the user put there)
  if (!at || !g.freeRect(at)) return false;
  const { minX: x0, minZ: z0 } = at;
  rows.forEach((row, k) => {
    for (let i = 0; i < row.length; i++) {
      const ch = row[i];
      // row 0 is the near row (its entrance faces the house)
      const x = x0 + i + 0.5;
      const z = z0 + k + 0.5;
      if (ch === '#') g.mod('street', 'hedge100', x, z, 0, { scale: { x: 1, y: 1.35, z: 1.62 } });
      else if (ch === 'o') g.piece('fountain', x, z, 0, 0.6);
    }
  });
  const w = Math.max(...rows.map((r) => r.length));
  g.take(x0 + w / 2, z0 + rows.length / 2, Math.max(w, rows.length) / 2 + 0.4);
  return true;
}

function orchard(
  g: Grounds,
  x0: number,
  z0: number,
  cols: number,
  rows: number,
  step: number,
): void {
  for (let i = 0; i < cols; i++)
    for (let k = 0; k < rows; k++)
      g.item(
        (i + k) % 2 ? 'treeDefault' : 'treeOak',
        x0 + i * step + (k % 2) * 0.6,
        z0 + k * step,
        (i * 61 + k * 23) % 360,
        { plant: 1.6 },
      );
}

function woodland(
  g: Grounds,
  from: readonly [number, number],
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  modern: boolean,
): void {
  const mid = (x0 + x1) / 2;
  g.piece('bench', mid, z0, 0, PIECE_RADIUS.bench, 'path-end');
  winding(g, from, [x0 + 0.2, z1 - 1], [mid, z0 + 1.2], modern);
  const kinds = ['treePine', 'treeCone', 'treeOak', 'treePine', 'treeDefault'];
  let i = 0;
  for (let z = z0 + 1; z <= z1 - 1; z += 2.6)
    for (const x of [x0 + 0.2, x1 - 0.2]) {
      g.item(
        kinds[i % kinds.length] as string,
        x + ((i * 7) % 3) * 0.3 - 0.3,
        z + (i % 2) * 0.9,
        (i * 47) % 360,
        {
          plant: 1.1,
        },
      );
      i++;
    }
  // ferns and flowers under the trees
  for (let z = z0 + 2; z <= z1 - 2; z += 3.4)
    g.item('fernBig', mid + (z % 2 ? 1.4 : -1.4), z, (z * 30) % 360, { plant: 0.4 });
}

// A wildflower meadow along the back fence (the kit's patches, between the border trees).
function meadow(g: Grounds, x0: number, x1: number, z: number): void {
  for (let x = x0; x <= x1; x += 2.4) {
    if (!g.clear(x, z, 0.9)) continue;
    g.mod('street', 'wildflowerPatch', x, z + ((x * 13) % 3) * 0.3, (x * 41) % 360);
  }
}

export function bed(
  g: Grounds,
  x: number,
  z: number,
  w: number,
  d: number,
  yawDeg = 0,
  plants: readonly string[] = ['bushLarge', 'bushFlowers', 'flowerPatch', 'fernBig', 'bushLarge'],
): void {
  if (!g.clear(x, z, Math.min(w, d) / 2 - 0.2)) return;
  g.piece('bed', x, z, yawDeg, 0, 'bed-' + x + '-' + z, { w, d });
  const rad = (yawDeg * Math.PI) / 180;
  let i = 0;
  for (let u = -w / 2 + 0.55; u <= w / 2 - 0.55; u += 0.95)
    for (let v = -d / 2 + 0.5; v <= d / 2 - 0.5; v += 0.85) {
      const ju = (((i * 37) % 7) / 7 - 0.5) * 0.3;
      const jv = (((i * 53) % 5) / 5 - 0.5) * 0.3;
      const uu = u + ju;
      const vv = v + jv;
      if ((uu / (w / 2)) ** 2 + (vv / (d / 2)) ** 2 > 0.8) continue;
      const px = x + Math.cos(rad) * uu + Math.sin(rad) * vv;
      const pz = z - Math.sin(rad) * uu + Math.cos(rad) * vv;
      g.item(plants[i % plants.length] as string, px, pz, (i * 71) % 360, { plant: 0.3 });
      i++;
    }
  g.take(x, z, Math.max(w, d) / 2);
}

export function wild(g: Grounds, minX: number, maxX: number, minZ: number, maxZ: number): void {
  const trees = ['treeOak', 'treePine', 'treeDefault', 'treeCone', 'treeOak', 'treeDefault'];
  let i = 0;
  for (let z = minZ + 1.2; z <= maxZ - 0.8; z += 2.6)
    for (let x = minX + 1.2 + ((i * 7) % 3) * 0.5; x <= maxX - 0.8; x += 2.8) {
      const big = trees[i % trees.length] === 'treeOak';
      g.item(
        trees[i % trees.length] as string,
        x + ((i * 13) % 5) * 0.2 - 0.4,
        z + ((i * 17) % 3) * 0.4 - 0.4,
        (i * 59) % 360,
        {
          plant: big ? 1.3 : 1,
        },
      );
      i++;
    }
  const under = ['bushLarge', 'fernBig', 'bushFlowers', 'fernBig', 'mushrooms'];
  for (let z = minZ + 0.6; z <= maxZ - 0.4; z += 1.2)
    for (let x = minX + 0.6 + (i % 2) * 0.6; x <= maxX - 0.4; x += 1.3) {
      g.item(under[i % under.length] as string, x, z, (i * 41) % 360, { plant: 0.4 });
      i++;
    }
  for (let z = minZ + 1; z <= maxZ - 1; z += 2.7)
    for (let x = minX + 1; x <= maxX - 1; x += 2.9)
      if (g.clear(x, z, 0.9)) {
        g.mod('street', 'wildflowerPatch', x, z, (x * 37 + z * 11) % 360);
        g.take(x, z, 0.9);
      }
}

export function sideBorders(g: Grounds, z0: number, z1: number, plants?: readonly string[]): void {
  const n = Math.max(1, Math.round((z1 - z0) / 7));
  const len = (z1 - z0) / n;
  for (let k = 0; k < n; k++)
    for (const x of [2.1, LOT.w - 2.1]) bed(g, x, z0 + len * (k + 0.5), len - 0.8, 2.3, 90, plants);
}

export function hedgeLine(
  g: Grounds,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  gaps: readonly (readonly [number, number])[] = [],
): void {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const yaw = (Math.atan2(-(z1 - z0), x1 - x0) * 180) / Math.PI;
  for (let t = 0.5; t <= len - 0.5 + 1e-6; t += 1) {
    if (gaps.some(([a, b]) => t > a - 0.5 && t < b + 0.5)) continue;
    const x = x0 + ((x1 - x0) * t) / len;
    const z = z0 + ((z1 - z0) * t) / len;
    if (!g.clear(x, z, 0.4)) continue;
    g.mod('street', 'hedge100', x, z, yaw, { scale: { x: 1.02, y: 0.78, z: 0.85 } });
    g.take(x, z, 0.5);
  }
}

function fireOrBench(g: Grounds, x: number, z: number, bench: readonly [number, number]): void {
  if (g.owns('firePit')) g.piece('bench', ...bench, 180, PIECE_RADIUS.bench, 'path-end');
  else g.piece('campfire', x, z, 0, PIECE_RADIUS.campfire);
}

export function garden(g: Grounds, style: Style, fp: Rect, tier = ''): void {
  const back = fp.maxZ;
  if (tier === 'cabin') {
    g.piece('pond', 9.5, 32, 10, PIECE_RADIUS.pond);
    g.piece('birdbath', 25.5, 30.5, 0, PIECE_RADIUS.birdbath);
    g.piece('chime', 14.2, back + 1.6, 0, PIECE_RADIUS.chime);
    g.piece('bench', LOT.w - 3.5, 44.5, 210, PIECE_RADIUS.bench, 'lookout');
    winding(g, [18.2, back + 1], [14, back + 8], [10.8, 29.4], false);
    g.piece('pumpkins', 15.3, 4.6, 20, PIECE_RADIUS.pumpkins, 'pumpkins-door');
    g.piece('snowman', 26, 34, 200, PIECE_RADIUS.snowman);
    g.anchor('lawn', 30, 38, 2);
    meadow(g, 12, 34, 43.4);
    return;
  }
  if (style === 'castle') {
    // Highmoor Castle: the lot is its walls and its moat, the ward inside is the blueprint's own
    // garden
    winding(g, [18.8, 3.0], [16.9, 2.9], [14.3, 3.4], false);
    // inside the ward: from the steps of the pool court to the fire
    winding(g, [20, 26.9], [20.2, 28.8], [20, 30.7], false);
    g.piece('snowman', 23.3, 4, 200, PIECE_RADIUS.snowman);
    g.piece('pumpkins', 22.1, 5.4, 20, PIECE_RADIUS.pumpkins, 'pumpkins-bridge');
    g.anchor('lawn', 11.6, 1.3, 0.8);
    return;
  }
  if (tier === 'estate') {
    // the Grand Estate's back lawn is already a garden (its own beds, fire pit, benches and trees)
    g.piece('pond', 25.2, 39.6, -8, PIECE_RADIUS.pond);
    winding(g, [20, 34.9], [19.8, 37], [23.2, 37.8], true);
    g.piece('pumpkins', 16.4, 2.4, 20, PIECE_RADIUS.pumpkins, 'pumpkins-door');
    g.piece('snowman', 9.6, 44.2, 200, PIECE_RADIUS.snowman);
    g.anchor('lawn', 34, 37, 1.4);
    bed(g, 21.5, 40.5, 3.4, 2);
    return;
  }
  switch (style) {
    case 'cottage': {
      g.piece('pond', 10, 31, 8, PIECE_RADIUS.pond);
      fireOrBench(g, 28, 34, [27.6, 32.9]);
      g.piece('birdbath', 14, 36.2, 0, PIECE_RADIUS.birdbath);
      g.piece('chime', 23.2, back + 1, 0, PIECE_RADIUS.chime);
      winding(g, [17.2, back + 4.5], [13.2, back + 6.3], [11.3, 28.6], false);
      winding(g, [21.6, back + 4.5], [25.6, back + 9], [27.1, 31.6], false);
      g.piece('pumpkins', 17.1, 4.5, 20, PIECE_RADIUS.pumpkins, 'pumpkins-door');
      g.piece('pumpkins', 11, 36.4, 200, PIECE_RADIUS.pumpkins, 'pumpkins-plot');
      g.piece('snowman', 24.6, 28.4, 200, PIECE_RADIUS.snowman);
      g.anchor('lawn', 31, 25.5, 2.4);
      g.anchor('lawn', 20, 39.5, 2.6);
      meadow(g, 12, 35, 43.4);
      break;
    }
    case 'house': {
      g.piece('swing', 6.6, 26, 90, PIECE_RADIUS.swing);
      g.piece('sandbox', 6.8, 31.8, 0, PIECE_RADIUS.sandbox);
      g.piece('treehouse', 33.4, 39.4, 210, PIECE_RADIUS.treehouse);
      g.piece('doghouse', 23.7, back + 2.1, 270, PIECE_RADIUS.doghouse);
      fireOrBench(g, 14.6, 38, [14.7, 36.6]);
      g.piece('birdbath', 25, 34, 0, PIECE_RADIUS.birdbath);
      g.piece('chime', 11.4, back + 1.3, 0, PIECE_RADIUS.chime);
      winding(g, [15.4, back + 4.4], [10.6, back + 5.6], [9.2, 29], false);
      winding(g, [18.6, back + 4.4], [16.6, back + 11], [15, 35.4], false);
      g.piece('pumpkins', 17.2, 3.8, 20, PIECE_RADIUS.pumpkins, 'pumpkins-door');
      g.piece('snowman', 25.8, 31.4, 200, PIECE_RADIUS.snowman);
      g.anchor('lawn', 21, 41.5, 2.4);
      hedgeLine(g, 10.8, 25.4, 10.8, 35.4);
      hedgeLine(g, 2.4, 35.6, 10.8, 35.6);
      bed(g, 24.4, 24.4, 3.4, 2.2, 15);
      wild(g, 27.5, 37.6, 33.5, 44);
      wild(g, 2.4, 10.8, 7.5, 17.5);
      wild(g, 27.5, 37.6, 7.5, 16.5);
      sideBorders(g, 20, 33);
      bed(g, 20.5, 31.5, 4.2, 2.4, -10, ['bushFlowers', 'flowerPatch', 'flowerRed', 'bushLarge']);
      meadow(g, 18, 30, 43.6);
      break;
    }
    case 'villa': {
      g.piece('gazebo', 34, 23.6, 0, PIECE_RADIUS.gazebo);
      g.piece('green', 5.8, 34.5, 0, PIECE_RADIUS.green);
      g.piece('bench', 3.6, 44.2, 135, PIECE_RADIUS.bench, 'lookout');
      winding(g, [30.6, 29.6], [33.6, 28.2], [33.9, 26.4], true);
      // from the steps of the pool deck to the pond
      winding(g, [20, 30.9], [19.2, 35.6], [15.4, 38.7], true);
      orchard(g, 23, 39.4, 4, 2, 3.4);
      g.piece('pumpkins', 14.9, 4.5, 20, PIECE_RADIUS.pumpkins, 'pumpkins-door');
      g.piece('snowman', 35.8, 37.6, 200, PIECE_RADIUS.snowman);
      g.piece('pond', 13.8, 41, -12, PIECE_RADIUS.pond);
      g.anchor('lawn', 15.4, 34.6, 1.8);
      wild(g, 2.4, 8.6, 21, 30.5);
      wild(g, 2.4, 9.2, 38.5, 46);
      bed(g, 34.5, 10.2, 5, 2.4);
      bed(g, 34.5, 16.6, 5, 2.4);
      hedgeLine(g, 31.2, 20.4, 31.2, 27);
      sideBorders(g, 31, 38);
      bed(g, 20.5, 35.4, 5, 2.4, 0, ['bushFlowers', 'flowerPatch', 'flowerRed', 'bushLarge']);
      meadow(g, 9, 21, 44);
      break;
    }
    case 'tower': {
      g.piece('gazebo', 34, 24, 0, PIECE_RADIUS.gazebo);
      if (!maze(g, MAZE_SMALL, MAZE_GROUND.tower))
        g.piece('bench', 14, 37.6, 180, PIECE_RADIUS.bench, 'maze-end');
      winding(g, [20, 30.9], [15.5, 32.5], [14, 36.8], false);
      woodland(g, [13.2, 36.2], 3, 8.6, 21.6, 37, false);
      fireOrBench(g, 34.4, 40.2, [34.4, 40.2]);
      g.piece('birdbath', 24.2, 41.6, 0, PIECE_RADIUS.birdbath);
      g.piece('pumpkins', 18.6, 4.4, 20, PIECE_RADIUS.pumpkins, 'pumpkins-door');
      g.piece('snowman', 24.6, 33.2, 200, PIECE_RADIUS.snowman);
      g.anchor('lawn', 5.6, 41.5, 2.2);
      // garden rooms: tree clusters in the side yards, a shrub bed by the east wall
      wild(g, 2.4, 12.2, 7.5, 19.2);
      bed(g, 32.5, 9.8, 6, 2.6);
      wild(g, 29.5, 37.8, 13, 20.2);
      sideBorders(g, 31, 37);
      bed(g, 19.5, 34.6, 5, 2.4, 0, ['bushFlowers', 'flowerPatch', 'flowerRed', 'bushLarge']);
      break;
    }
    case 'skyscraper': {
      if (!maze(g, MAZE_LARGE, MAZE_GROUND.skyscraper))
        g.piece('bench', 12.7, 35.4, 180, PIECE_RADIUS.bench, 'maze-end');
      winding(g, [20, 32.9], [15, 32.8], [12.7, 34.5], true);
      woodland(g, [11.8, 34.1], 3, 8.6, 19.6, 33.4, true);
      g.piece('gazebo', 34, 26.4, 0, PIECE_RADIUS.gazebo);
      g.piece('green', 34.5, 41.6, 0, PIECE_RADIUS.green);
      g.piece('pond', 24.2, 42.4, 0, PIECE_RADIUS.pond);
      g.piece('bench', LOT.w - 2.6, 45.2, 210, PIECE_RADIUS.bench, 'lookout');
      g.piece('pumpkins', 18.7, 4.9, 20, PIECE_RADIUS.pumpkins, 'pumpkins-door');
      g.piece('snowman', 36.4, 35.4, 200, PIECE_RADIUS.snowman);
      g.anchor('lawn', 36.2, 31.2, 1.8);
      wild(g, 2.4, 10.4, 7.5, 18.2);
      bed(g, 33.2, 10, 6, 2.6);
      bed(g, 33.2, 16.4, 6, 2.6);
      hedgeLine(g, 31.2, 22.4, 31.2, 30);
      bed(g, 30.5, 36.4, 4.2, 2.2, 0, ['bushFlowers', 'flowerPatch', 'flowerRed', 'bushLarge']);
      break;
    }
  }
}
