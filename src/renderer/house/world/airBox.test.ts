// The air of a room is empty

import { Matrix4, Quaternion, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import shipped from '../../../../assets/catalog/catalog.json';
import { TIER_IDS, roomsOf, type Blueprint } from '@shared/home/blueprint';
import { seatsOf, type CatalogItem } from '@shared/home/catalog';
import { loadBlueprints } from '@shared/home/blueprints';
import { degToYaw } from '@shared/home/geometry';
import type { HomeLayout, PlacedItem } from '@shared/home/layout';
import { CEILING_HEIGHT } from './ceilings';
import { kitTris } from './kitTris.testutil';
import { buildPlan, levelY, type PlacedModule } from './plan';

vi.setConfig({ testTimeout: 120_000 });

const items = shipped.items as unknown as CatalogItem[];
const byId = new Map(items.map((i) => [i.id, i]));
const lookup = (id: string): CatalogItem | undefined => byId.get(id);
const bps = loadBlueprints({
  seatsOf: (id) => seatsOf(lookup(id)),
  knownItem: (id) => byId.has(id),
});

function layoutOf(bp: Blueprint, expansions: string[]): HomeLayout {
  const placed: PlacedItem[] = bp.starter.map((s) => ({
    uid: s.key,
    itemId: s.itemId,
    roomId: s.roomId,
    x: s.x,
    z: s.z,
    rot: s.rot,
    variant: s.variant ?? null,
  }));
  return {
    schema: 2,
    tier: bp.tier,
    expansions,
    revision: 0,
    rooms: roomsOf(bp, expansions).map((r) => ({
      roomId: r.id,
      floorMat: null,
      wallMat: null,
      items: placed.filter((i) => i.roomId === r.id),
    })),
  };
}

interface Box {
  c: [number, number, number];
  h: [number, number, number];
}

type V3 = [number, number, number];

export function triBox(box: Box, t: Float32Array, o: number): boolean {
  const vs: V3[] = [0, 3, 6].map(
    (k) => [t[o + k]! - box.c[0], t[o + k + 1]! - box.c[1], t[o + k + 2]! - box.c[2]] as V3,
  );
  const [hx, hy, hz] = box.h;
  const f: V3[] = [
    [vs[1]![0] - vs[0]![0], vs[1]![1] - vs[0]![1], vs[1]![2] - vs[0]![2]],
    [vs[2]![0] - vs[1]![0], vs[2]![1] - vs[1]![1], vs[2]![2] - vs[1]![2]],
    [vs[0]![0] - vs[2]![0], vs[0]![1] - vs[2]![1], vs[0]![2] - vs[2]![2]],
  ];
  // the three box axes
  for (let a = 0; a < 3; a++) {
    const lo = Math.min(vs[0]![a]!, vs[1]![a]!, vs[2]![a]!);
    const hi = Math.max(vs[0]![a]!, vs[1]![a]!, vs[2]![a]!);
    if (lo > box.h[a]! || hi < -box.h[a]!) return false;
  }
  // the nine edge cross products
  const axes: V3[] = [];
  for (const e of f) axes.push([0, -e[2], e[1]], [e[2], 0, -e[0]], [-e[1], e[0], 0]);
  for (const ax of axes) {
    const p = vs.map((v) => ax[0] * v[0] + ax[1] * v[1] + ax[2] * v[2]);
    const r = hx * Math.abs(ax[0]) + hy * Math.abs(ax[1]) + hz * Math.abs(ax[2]);
    if (Math.min(...p) > r || Math.max(...p) < -r) return false;
  }
  // the triangle's plane
  const nx = f[0]![1] * f[1]![2] - f[0]![2] * f[1]![1];
  const ny = f[0]![2] * f[1]![0] - f[0]![0] * f[1]![2];
  const nz = f[0]![0] * f[1]![1] - f[0]![1] * f[1]![0];
  const d = nx * vs[0]![0] + ny * vs[0]![1] + nz * vs[0]![2];
  const r = hx * Math.abs(nx) + hy * Math.abs(ny) + hz * Math.abs(nz);
  return Math.abs(d) <= r;
}

const EXEMPT_CLS = new Set(['door', 'window', 'stairs', 'rail', 'pool', 'floor']);
const EXEMPT_DRESS = new Set(['interior', 'mask']);
const WALL_INSET = 0.22;
const ROOF_INSET = 0.6;
const AIR_INSET = 0.15;

describe('the triangle / box test', () => {
  const box: Box = { c: [0, 0, 0], h: [1, 1, 1] };
  const tri = (...p: number[]): Float32Array => Float32Array.from(p);
  it('sees a triangle inside, one crossing a face, and one that spans the box without a vertex in it', () => {
    expect(triBox(box, tri(0, 0, 0, 0.2, 0, 0, 0, 0.2, 0), 0)).toBe(true);
    expect(triBox(box, tri(0.5, 0.5, 0.5, 3, 0.5, 0.5, 0.5, 3, 0.5), 0)).toBe(true);
    // a big ceiling-like sheet at y = 0.5 whose corners are all far outside the box
    expect(triBox(box, tri(-9, 0.5, -9, 9, 0.5, -9, 0, 0.5, 9), 0)).toBe(true);
  });
  it('misses a triangle above, beside and past the box', () => {
    expect(triBox(box, tri(-9, 1.2, -9, 9, 1.2, -9, 0, 1.2, 9), 0)).toBe(false);
    expect(triBox(box, tri(1.5, 0, 0, 3, 0, 0, 2, 1, 0), 0)).toBe(false);
    expect(triBox(box, tri(5, 5, 5, 6, 5, 5, 5, 6, 5), 0)).toBe(false);
  });
});

const variants = TIER_IDS.map((tier) => ({
  tier,
  expansions: (bps[tier] as Blueprint).expansionSlots.map((s) => s.id),
}));

describe.each(variants)('the air of the $tier house', ({ tier, expansions }) => {
  const bp = bps[tier] as Blueprint;
  const plan = buildPlan({ blueprint: bp, layout: layoutOf(bp, expansions), catalog: lookup });

  const airBoxes = (inset: number): Box[] => {
    const out: Box[] = [];
    for (const level of plan.levels)
      for (const room of roomsOf(bp, expansions, level)) {
        if (['yard', 'pool', 'terrace'].includes(room.kind)) continue;
        const r = room.rect;
        const y0 = levelY(level) + 0.05;
        const y1 = levelY(level) + CEILING_HEIGHT - 0.05;
        const hx = (r.maxX - r.minX) / 2 - inset;
        const hz = (r.maxZ - r.minZ) / 2 - inset;
        if (hx <= 0 || hz <= 0) continue;
        out.push({
          c: [(r.minX + r.maxX) / 2, (y0 + y1) / 2, (r.minZ + r.maxZ) / 2],
          h: [hx, (y1 - y0) / 2, hz],
        });
      }
    return out;
  };

  it('is empty: no roof, chimney, attachment or wall piece reaches into a room`s air box', async () => {
    const thin = airBoxes(AIR_INSET);
    const thick = airBoxes(WALL_INSET);
    const eaves = airBoxes(ROOF_INSET);
    const m = new Matrix4();
    const q = new Quaternion();
    const s = new Vector3();
    const p = new Vector3();
    const hits: string[] = [];
    const tested = new Set<string>();
    for (const placed of plan.modules as PlacedModule[]) {
      if (
        !placed.key ||
        EXEMPT_CLS.has(placed.cls) ||
        (placed.dress && EXEMPT_DRESS.has(placed.dress))
      )
        continue;
      // the plain wall that fills a window gap while a wall is cut is drawn in the cutaway only
      if (placed.when === 'cutOnly') continue;
      const tris = await kitTris(placed.key);
      if (!tris) continue;
      tested.add(placed.key);
      const boxes =
        placed.cls === 'wall' || placed.cls === 'corner'
          ? thick
          : placed.cls === 'roof' || placed.cls === 'parapet' || placed.dress === 'roof'
            ? eaves
            : thin;
      q.setFromAxisAngle(new Vector3(0, 1, 0), degToYaw(placed.yaw));
      s.set(placed.scale?.x ?? 1, placed.scale?.y ?? 1, placed.scale?.z ?? 1);
      m.compose(p.set(placed.x, placed.y, placed.z), q, s);
      // the module's bounding box in the world, to skip the boxes it cannot touch
      const lo = new Vector3(Infinity, Infinity, Infinity);
      const hi = new Vector3(-Infinity, -Infinity, -Infinity);
      for (const cx of [tris.min.x, tris.max.x])
        for (const cy of [tris.min.y, tris.max.y])
          for (const cz of [tris.min.z, tris.max.z]) {
            const w = new Vector3(cx, cy, cz).applyMatrix4(m);
            lo.min(w);
            hi.max(w);
          }
      const near = boxes.filter(
        (b) =>
          lo.x <= b.c[0] + b.h[0] &&
          hi.x >= b.c[0] - b.h[0] &&
          lo.y <= b.c[1] + b.h[1] &&
          hi.y >= b.c[1] - b.h[1] &&
          lo.z <= b.c[2] + b.h[2] &&
          hi.z >= b.c[2] - b.h[2],
      );
      if (near.length === 0) continue;
      const w = new Float32Array(9);
      const a = new Vector3();
      for (let o = 0; o + 8 < tris.v.length; o += 9) {
        for (let k = 0; k < 3; k++) {
          a.set(tris.v[o + k * 3]!, tris.v[o + k * 3 + 1]!, tris.v[o + k * 3 + 2]!).applyMatrix4(m);
          w[k * 3] = a.x;
          w[k * 3 + 1] = a.y;
          w[k * 3 + 2] = a.z;
        }
        const hit = near.find((b) => triBox(b, w, 0));
        if (hit) {
          hits.push(
            `${placed.key} (${placed.cls}${placed.dress ? '/' + placed.dress : ''}) at ${placed.x},${placed.y},${placed.z} enters the air of the room around ${hit.c.map((v) => v.toFixed(1)).join(',')}`,
          );
          break;
        }
      }
    }
    expect(tested.size).toBeGreaterThan(10);
    expect([...new Set(hits)].slice(0, 6), `${hits.length} intrusions`).toEqual([]);
  });
});
