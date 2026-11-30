import { seeded } from '@shared/house/neighborhood';
import type { Season } from '../../office/scene/backdrop/motion';

export const OUTDOOR_CENTER = { x: 82, z: 0 } as const;
/** The plate the street stands on (world/Terrain.ts WORLD): nothing of the horizon stands on it */
export const PLATE = { minX: -26, maxX: 190, minZ: -68, maxZ: 68 } as const;
export const PLATE_MARGIN = 8;

// A point on the outline of `rect` grown by `margin`, at `t` (0..1) of the way round (corners
// rounded off).
export function rectPoint(
  rect: { minX: number; maxX: number; minZ: number; maxZ: number },
  margin: number,
  t: number,
): { x: number; z: number } {
  const minX = rect.minX - margin;
  const maxX = rect.maxX + margin;
  const minZ = rect.minZ - margin;
  const maxZ = rect.maxZ + margin;
  const w = maxX - minX;
  const d = maxZ - minZ;
  let s = (((t % 1) + 1) % 1) * 2 * (w + d);
  if (s < w) return { x: minX + s, z: minZ };
  s -= w;
  if (s < d) return { x: maxX, z: minZ + s };
  s -= d;
  if (s < w) return { x: maxX - s, z: maxZ };
  s -= w;
  return { x: minX, z: maxZ - s };
}

export interface Hill {
  x: number;
  z: number;
  rx: number;
  rz: number;
  h: number;
  // 0 = the nearer ring, 1 = the far ring (a cooler colour).
  layer: 0 | 1;
}

export interface Tree {
  x: number;
  z: number;
  // Overall height (m).
  h: number;
  kind: 'cone' | 'round';
  /** 0..1, picks a shade within the season's palette */
  shade: number;
}

export interface Cloud {
  x: number;
  y: number;
  z: number;
  scale: number;
  speed: number;
}

export interface OutdoorsPlan {
  hills: Hill[];
  trees: Tree[];
  clouds: Cloud[];
}

export function outdoorsPlan(seed = 'crew-house-outdoors'): OutdoorsPlan {
  const rand = seeded(seed);
  const hills: Hill[] = [];
  for (const [layer, n, r0, r1, h0, h1] of [
    [0, 26, 210, 250, 18, 42],
    [1, 22, 290, 340, 34, 70],
  ] as const) {
    for (let i = 0; i < n; i++) {
      const a = ((i + rand() * 0.6) / n) * Math.PI * 2;
      const r = r0 + rand() * (r1 - r0);
      hills.push({
        x: OUTDOOR_CENTER.x + Math.cos(a) * r,
        z: OUTDOOR_CENTER.z + Math.sin(a) * r,
        rx: 40 + rand() * 50,
        rz: 34 + rand() * 40,
        h: h0 + rand() * (h1 - h0),
        layer,
      });
    }
  }
  const trees: Tree[] = [];
  const nTrees = 170;
  for (let i = 0; i < nTrees; i++) {
    const row = rand() < 0.6 ? 0 : 1;
    const m = PLATE_MARGIN + row * 14 + rand() * 14;
    const p = rectPoint(PLATE, m, (i + rand() * 0.8) / nTrees);
    trees.push({
      x: p.x,
      z: p.z,
      h: 7 + rand() * 9 + row * 3,
      kind: rand() < 0.45 ? 'cone' : 'round',
      shade: rand(),
    });
  }
  const clouds: Cloud[] = [];
  for (let i = 0; i < 11; i++) {
    const a = rand() * Math.PI * 2;
    const r = 160 + rand() * 220;
    clouds.push({
      x: OUTDOOR_CENTER.x + Math.cos(a) * r,
      y: 75 + rand() * 55,
      z: OUTDOOR_CENTER.z + Math.sin(a) * r,
      scale: 9 + rand() * 9,
      speed: 0.6 + rand() * 0.8,
    });
  }
  return { hills, trees, clouds };
}

export interface SeasonLook {
  hills: [string, string];
  round: readonly string[];
  cone: readonly string[];
  drift: {
    kind: 'petal' | 'seed' | 'leaf' | 'snow';
    colors: readonly string[];
    count: number;
  } | null;
  butterflies: number;
  fireflies: number;
}

export const SEASON_LOOKS: Readonly<Record<Season, SeasonLook>> = {
  spring: {
    hills: ['#9FCB8C', '#A7C7B0'],
    round: ['#8FC27A', '#A3CF83', '#F4B8C8', '#9BC98A', '#F7CAD6'],
    cone: ['#5E9C6E', '#6BA779'],
    drift: { kind: 'petal', colors: ['#F7C3D2', '#FBE0E8', '#FFFFFF'], count: 70 },
    butterflies: 1,
    fireflies: 0.4,
  },
  summer: {
    hills: ['#8FC07C', '#9DBFA6'],
    round: ['#78B266', '#86BD6C', '#6FA65E', '#93C474'],
    cone: ['#4F8F62', '#5C9A6B'],
    drift: { kind: 'seed', colors: ['#FFFFFF', '#FFF6DC'], count: 36 },
    butterflies: 1,
    fireflies: 1,
  },
  autumn: {
    hills: ['#B8B47A', '#B5B9A0'],
    round: ['#E39A4E', '#D9773F', '#EDC05A', '#C96A3D', '#A7B266'],
    cone: ['#5A8A62', '#668F64'],
    drift: { kind: 'leaf', colors: ['#E39A4E', '#D9773F', '#EDC05A', '#C9583A'], count: 60 },
    butterflies: 0.5,
    fireflies: 0,
  },
  winter: {
    hills: ['#BCC9BE', '#C9D3D6'],
    // frost on some round trees, bare winter branches on the others; the conifers stay green
    round: ['#E6ECEF', '#BFAE9B', '#DCE4E8', '#AE9C88'],
    cone: ['#4E7E66', '#5B8A70'],
    drift: { kind: 'snow', colors: ['#FFFFFF', '#F2F7FF'], count: 110 },
    butterflies: 0,
    fireflies: 0,
  },
};

export interface IndoorBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minY: number;
  maxY: number;
}

export function insideAny(boxes: readonly IndoorBox[], x: number, y: number, z: number): boolean {
  for (const b of boxes)
    if (x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ && y > b.minY && y < b.maxY)
      return true;
  return false;
}

export function driftMotion(kind: 'petal' | 'seed' | 'leaf' | 'snow'): {
  fall: number;
  sway: number;
  spin: number;
} {
  switch (kind) {
    case 'petal':
      return { fall: 0.45, sway: 0.9, spin: 1.6 };
    case 'seed':
      return { fall: 0.12, sway: 1.4, spin: 0.4 };
    case 'leaf':
      return { fall: 0.8, sway: 1.1, spin: 2.4 };
    case 'snow':
      return { fall: 0.6, sway: 0.5, spin: 0.6 };
  }
}

export function dayAmount(night: number): number {
  return Math.min(1, Math.max(0, 1 - night * 1.25));
}

export function nightAmount(night: number): number {
  return Math.min(1, Math.max(0, night * 1.25 - 0.25));
}
