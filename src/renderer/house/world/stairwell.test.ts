import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import shipped from '../../../../assets/catalog/catalog.json';
import {
  TIER_IDS,
  connectorBlockRects,
  entryClearance,
  roomsOf,
  type Blueprint,
  type Connector,
} from '@shared/home/blueprint';
import { seatsOf, type CatalogItem } from '@shared/home/catalog';
import { loadBlueprints } from '@shared/home/blueprints';
import { degToYaw, type Rect } from '@shared/home/geometry';
import { itemFootprint, type HomeLayout, type PlacedItem } from '@shared/home/layout';
import { FLOOR_HEIGHT } from '@shared/house/moduleTable';
import { boardPlacement, BOARD_READING_DEPTH, BOARD_WIDTH } from '../board/boardPlacement';
import { kitTris, type KitTris } from './kitTris.testutil';
import {
  VOID_RAIL_SETBACK,
  buildPlan,
  levelY,
  railPieces,
  type HousePlan,
  type PlacedModule,
  type PlanConnector,
} from './plan';

vi.setConfig({ testTimeout: 120_000 });

const items = shipped.items as unknown as CatalogItem[];
const byId = new Map(items.map((i) => [i.id, i]));
const lookup = (id: string): CatalogItem | undefined => byId.get(id);
const bps = loadBlueprints({
  seatsOf: (id) => seatsOf(lookup(id)),
  knownItem: (id) => byId.has(id),
});

function layoutOf(bp: Blueprint): HomeLayout {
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
    expansions: [],
    revision: 0,
    rooms: roomsOf(bp).map((r) => ({
      roomId: r.id,
      floorMat: null,
      wallMat: null,
      items: placed.filter((i) => i.roomId === r.id),
    })),
  };
}

const STAIR_TIERS = TIER_IDS.filter((t) => bps[t].connectors.some((c) => c.kind === 'stairs'));
const plans = new Map<string, HousePlan>(
  STAIR_TIERS.map((t) => [
    t,
    buildPlan({ blueprint: bps[t], layout: layoutOf(bps[t]), catalog: lookup }),
  ]),
);

type V3 = [number, number, number];
interface Box {
  min: V3;
  max: V3;
  what: string;
}

function placedMatrix(p: {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale?: { x: number; y: number; z: number };
}): Matrix4 {
  return new Matrix4().compose(
    new Vector3(p.x, p.y, p.z),
    new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), degToYaw(p.yaw)),
    new Vector3(p.scale?.x ?? 1, p.scale?.y ?? 1, p.scale?.z ?? 1),
  );
}

/** The triangles of a kit module placed in the lot (flat x y z per vertex, 9 per triangle) */
function placeTris(tris: KitTris, m: Matrix4): Float32Array {
  const out = new Float32Array(tris.v.length);
  const a = new Vector3();
  for (let i = 0; i < tris.v.length; i += 3) {
    a.set(tris.v[i]!, tris.v[i + 1]!, tris.v[i + 2]!).applyMatrix4(m);
    out[i] = a.x;
    out[i + 1] = a.y;
    out[i + 2] = a.z;
  }
  return out;
}

function aabbOf(v: Float32Array): { min: V3; max: V3 } {
  const min: V3 = [Infinity, Infinity, Infinity];
  const max: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < v.length; i += 3)
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k]!, v[i + k]!);
      max[k] = Math.max(max[k]!, v[i + k]!);
    }
  return { min, max };
}

async function moduleBox(m: PlacedModule, shrink: number): Promise<Box | null> {
  if (!m.key) return null;
  const tris = await kitTris(m.key);
  if (!tris) return null;
  const mat = placedMatrix(m);
  const lo = new Vector3(Infinity, Infinity, Infinity);
  const hi = new Vector3(-Infinity, -Infinity, -Infinity);
  for (const cx of [tris.min.x, tris.max.x])
    for (const cy of [tris.min.y, tris.max.y])
      for (const cz of [tris.min.z, tris.max.z]) {
        const w = new Vector3(cx, cy, cz).applyMatrix4(mat);
        lo.min(w);
        hi.max(w);
      }
  return {
    min: [lo.x + shrink, lo.y + shrink, lo.z + shrink],
    max: [hi.x - shrink, hi.y - shrink, hi.z - shrink],
    what: `${m.key} (${m.cls}) level ${m.level} at ${m.x.toFixed(2)},${m.y.toFixed(2)},${m.z.toFixed(2)}`,
  };
}

const boxesTouch = (a: { min: V3; max: V3 }, b: { min: V3; max: V3 }): boolean =>
  a.min[0] <= b.max[0] &&
  a.max[0] >= b.min[0] &&
  a.min[1] <= b.max[1] &&
  a.max[1] >= b.min[1] &&
  a.min[2] <= b.max[2] &&
  a.max[2] >= b.min[2];

function triBox(min: V3, max: V3, t: Float32Array, o: number): boolean {
  const c = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const h = [(max[0] - min[0]) / 2, (max[1] - min[1]) / 2, (max[2] - min[2]) / 2];
  if (h[0]! <= 0 || h[1]! <= 0 || h[2]! <= 0) return false;
  const v = [0, 1, 2].map((k) => [
    t[o + k * 3]! - c[0]!,
    t[o + k * 3 + 1]! - c[1]!,
    t[o + k * 3 + 2]! - c[2]!,
  ]) as [V3, V3, V3];
  for (let k = 0; k < 3; k++) {
    const lo = Math.min(v[0][k]!, v[1][k]!, v[2][k]!);
    const hi = Math.max(v[0][k]!, v[1][k]!, v[2][k]!);
    if (lo > h[k]! || hi < -h[k]!) return false;
  }
  const e = [0, 1, 2].map((i) => {
    const a = v[i]!;
    const b = v[(i + 1) % 3]!;
    return [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as V3;
  });
  const cross = (a: V3, b: V3): V3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const axes: V3[] = [];
  for (const ed of e)
    for (const u of [[1, 0, 0] as V3, [0, 1, 0] as V3, [0, 0, 1] as V3]) axes.push(cross(u, ed));
  axes.push(cross(e[0]!, e[1]!));
  for (const ax of axes) {
    if (Math.abs(ax[0]) + Math.abs(ax[1]) + Math.abs(ax[2]) < 1e-12) continue;
    const p = v.map((q) => dot(q, ax));
    const r = h[0]! * Math.abs(ax[0]) + h[1]! * Math.abs(ax[1]) + h[2]! * Math.abs(ax[2]);
    if (Math.min(...p) > r || Math.max(...p) < -r) return false;
  }
  return true;
}

interface PlacedStair {
  pc: PlanConnector;
  v: Float32Array;
  min: V3;
  max: V3;
}

async function stairsOf(plan: HousePlan): Promise<PlacedStair[]> {
  const out: PlacedStair[] = [];
  for (const pc of plan.connectors) {
    if (pc.connector.kind !== 'stairs' || !pc.key) continue;
    const tris = await kitTris(pc.key, pc.hidden);
    if (!tris) continue;
    const v = placeTris(tris, placedMatrix({ x: pc.x, y: pc.y, z: pc.z, yaw: pc.connector.yaw }));
    out.push({ pc, v, ...aabbOf(v) });
  }
  return out;
}

const defOf = (
  module: string,
): {
  meta: { connector: { rise: number; risers: number } };
  lists: { path: { x: number; y: number; z: number }[] };
} =>
  JSON.parse(
    readFileSync(
      resolve(import.meta.dirname, `../../../../assets/architecture/vertical/${module}.def.json`),
      'utf8',
    ),
  );

const overlapArea = (a: Rect, b: Rect): number => {
  const w = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  const d = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
  return w > 0 && d > 0 ? w * d : 0;
};
const area = (r: Rect): number => (r.maxX - r.minX) * (r.maxZ - r.minZ);
const grow = (r: Rect, g: number): Rect => ({
  minX: r.minX - g,
  maxX: r.maxX + g,
  minZ: r.minZ - g,
  maxZ: r.maxZ + g,
});
const rectsHit = (a: Rect, b: Rect): boolean =>
  a.minX < b.maxX - 1e-6 &&
  a.maxX > b.minX + 1e-6 &&
  a.minZ < b.maxZ - 1e-6 &&
  a.maxZ > b.minZ + 1e-6;

function tileSize(id: string): number {
  const n = /(\d+)$/.exec(id)?.[1] ?? '1';
  return (
    ({ '2': 2, '200': 2, '1': 1, '100': 1, '05': 0.5, '050': 0.5 } as Record<string, number>)[n] ??
    0.25
  );
}

function tileRects(plan: HousePlan, level: number): Rect[] {
  return plan.modules
    .filter((m) => (m.cls === 'floor' || m.cls === 'deck') && m.level === level)
    .map((m) => {
      const s = tileSize(m.id);
      return { minX: m.x - s / 2, maxX: m.x + s / 2, minZ: m.z - s / 2, maxZ: m.z + s / 2 };
    });
}

describe('stairs and wells, every tier with stairs', () => {
  it('there are tiers with stairs, and the Tower and Skyscraper stack U stairs in one core', () => {
    expect(STAIR_TIERS).toEqual(expect.arrayContaining(['house', 'villa', 'tower', 'skyscraper']));
    for (const t of ['tower', 'skyscraper'] as const) {
      const rects = new Set(
        bps[t].connectors.filter((c) => c.kind === 'stairs').map((c) => JSON.stringify(c.rect)),
      );
      expect(rects.size, t).toBe(1);
    }
  });

  it.each(STAIR_TIERS)(
    '%s: every stair rises exactly one storey, from its lower floor to the upper one',
    async (tier) => {
      const plan = plans.get(tier)!;
      for (const s of await stairsOf(plan)) {
        const c = s.pc.connector;
        const lo = Math.min(...c.levels);
        const hi = Math.max(...c.levels);
        expect(hi - lo, c.id).toBe(1);
        expect(s.pc.y, `${tier} ${c.id} stands on its lower floor`).toBeCloseTo(levelY(lo), 6);
        const def = defOf(c.module);
        expect(def.meta.connector.rise, c.module).toBeCloseTo(FLOOR_HEIGHT, 6);
        expect(def.lists.path[0]!.y).toBeCloseTo(0, 6);
        expect(def.lists.path.at(-1)!.y).toBeCloseTo(FLOOR_HEIGHT, 6);
        // the bottom flight starts on the floor: nothing below it, and its foot is at the floor
        // line
        expect(s.min[1], `${tier} ${c.id} lowest point`).toBeGreaterThanOrEqual(levelY(lo) - 1e-3);
        expect(s.min[1]).toBeLessThanOrEqual(levelY(lo) + 1e-3);
      }
    },
  );

  it.each(STAIR_TIERS)(
    '%s: no stair triangle enters a slab, wall, ceiling or balustrade (no rail across treads, no tread through a slab)',
    async (tier) => {
      const plan = plans.get(tier)!;
      const stairs = await stairsOf(plan);
      const hits: string[] = [];
      for (const s of stairs) {
        const near: Box[] = [];
        for (const m of plan.modules) {
          if (!['floor', 'wall', 'corner', 'ceiling', 'roof', 'rail', 'deck'].includes(m.cls))
            continue;
          if (m.when === 'cutOnly') continue;
          const b = await moduleBox(m, 0.004);
          // a terrace deck's boards lie 4.5 cm over the floor line (the top newels stand on them)
          if (b && m.cls === 'deck') b.max[1] = Math.min(b.max[1], levelY(m.level) - 0.004);
          if (b && boxesTouch(b, s)) near.push(b);
        }
        for (let o = 0; o + 8 < s.v.length; o += 9) {
          const hit = near.find((b) => triBox(b.min, b.max, s.v, o));
          if (hit) {
            hits.push(`${s.pc.connector.id} enters ${hit.what}`);
          }
        }
      }
      expect([...new Set(hits)].slice(0, 8), `${new Set(hits).size} intrusions`).toEqual([]);
    },
  );

  it.each(STAIR_TIERS)(
    '%s: the balustrade round each well is complete, outside the void, open only where the stair arrives',
    (tier) => {
      const bp = bps[tier];
      const plan = plans.get(tier)!;
      for (const c of bp.connectors.filter((x) => x.kind === 'stairs')) {
        const hi = Math.max(...c.levels);
        const r = c.rect;
        const cx = (r.minX + r.maxX) / 2;
        const cz = (r.minZ + r.maxZ) / 2;
        const underRoof = !roomsOf(bp, [], hi).some(
          (room) =>
            !['yard', 'pool', 'terrace', 'frontyard'].includes(room.kind) &&
            cx > room.rect.minX &&
            cx < room.rect.maxX &&
            cz > room.rect.minZ &&
            cz < room.rect.maxZ,
        );
        const rails = plan.modules.filter(
          (m) =>
            m.cls === 'rail' &&
            m.level === hi &&
            m.id !== 'railPost' &&
            m.x > r.minX - 0.5 &&
            m.x < r.maxX + 0.5 &&
            m.z > r.minZ - 0.5 &&
            m.z < r.maxZ + 0.5,
        );
        if (underRoof) {
          // a roof terrace: the head-house's walls guard the opening
          expect(rails, `${tier} ${c.id}`).toEqual([]);
          continue;
        }
        const top = c.entries.find((e) => e.level === hi)!;
        const s = VOID_RAIL_SETBACK;
        const sides = [
          { side: 'minZ', line: r.minZ - s, along: 'x' as const, from: r.minX, to: r.maxX },
          { side: 'maxZ', line: r.maxZ + s, along: 'x' as const, from: r.minX, to: r.maxX },
          { side: 'minX', line: r.minX - s, along: 'z' as const, from: r.minZ, to: r.maxZ },
          { side: 'maxX', line: r.maxX + s, along: 'z' as const, from: r.minZ, to: r.maxZ },
        ];
        const openSide =
          top.at.z > r.maxZ
            ? 'maxZ'
            : top.at.z < r.minZ
              ? 'minZ'
              : top.at.x > r.maxX
                ? 'maxX'
                : 'minX';
        for (const sd of sides) {
          const on = rails.filter((m) =>
            sd.along === 'x'
              ? Math.abs(m.z - sd.line) < 1e-6 && m.yaw === 0
              : Math.abs(m.x - sd.line) < 1e-6 && m.yaw === 90,
          );
          if (sd.side === openSide) {
            // the way on; at the top of a core of U stairs the half over the first flight is
            // railed, up to the middle newel
            const goesOn = bp.connectors.some(
              (o) =>
                o.kind === 'stairs' &&
                Math.min(...o.levels) === hi &&
                JSON.stringify(o.rect) === JSON.stringify(r),
            );
            const mid = sd.along === 'x' ? cx : cz;
            const arrives = (sd.along === 'x' ? top.at.x : top.at.z) - mid;
            if (goesOn || Math.abs(arrives) < 0.3) {
              expect(on, `${tier} ${c.id} ${sd.side} is the way on`).toEqual([]);
              continue;
            }
            expect(
              on.length,
              `${tier} ${c.id}: the drop beside the arrival is railed`,
            ).toBeGreaterThan(0);
            for (const m of on) {
              const at = (sd.along === 'x' ? m.x : m.z) - mid;
              expect(at * arrives, `${tier} ${c.id}: the arrival is open`).toBeLessThan(0);
              expect(Math.abs(at) - m.size.w / 2).toBeGreaterThanOrEqual(0.08 - 1e-6);
            }
            const covered = on.reduce((a, m) => a + m.size.w, 0);
            // (from the middle newel's face to inside the corner post)
            expect(covered).toBeCloseTo((sd.to - sd.from) / 2 - 0.08 + 0.02, 6);
            continue;
          }
          // the pieces cover the whole side (each piece's centre +- half its width), with no gap
          // and no overlap
          const spans = on
            .map((m) => {
              const mid = sd.along === 'x' ? m.x : m.z;
              return [mid - m.size.w / 2, mid + m.size.w / 2] as [number, number];
            })
            .sort((a, b) => a[0] - b[0]);
          expect(spans.length, `${tier} ${c.id} ${sd.side} has a balustrade`).toBeGreaterThan(0);
          expect(
            spans[0]![0],
            `${tier} ${c.id} ${sd.side} starts at the corner`,
          ).toBeLessThanOrEqual(sd.from + 1e-6);
          expect(
            spans.at(-1)![1],
            `${tier} ${c.id} ${sd.side} reaches the corner`,
          ).toBeGreaterThanOrEqual(sd.to - 1e-6);
          for (let i = 1; i < spans.length; i++)
            expect(
              Math.abs(spans[i]![0] - spans[i - 1]![1]),
              `${tier} ${c.id} ${sd.side} gap`,
            ).toBeLessThan(1e-6);
        }
      }
    },
  );

  it('railPieces fills any length exactly', () => {
    for (const len of [0.5, 1, 2, 2.75, 2.89, 3.14, 4.25, 5]) {
      const p = railPieces(len);
      expect(
        p.reduce((a, q) => a + q.size, 0),
        `${len}`,
      ).toBeCloseTo(len, 6);
      expect(p.at(-1)!.at + p.at(-1)!.size / 2).toBeCloseTo(len, 6);
    }
  });

  it.each(STAIR_TIERS)(
    '%s: head room over every flight (2 m clear over the walking line)',
    async (tier) => {
      const plan = plans.get(tier)!;
      const stairs = await stairsOf(plan);
      const slabs: Box[] = [];
      for (const m of plan.modules) {
        if (!['floor', 'ceiling', 'roof'].includes(m.cls)) continue;
        const b = await moduleBox(m, 0.004);
        if (b) slabs.push(b);
      }
      const bad: string[] = [];
      for (const s of stairs) {
        const c = s.pc.connector;
        const yaw = degToYaw(c.yaw);
        for (const p of defOf(c.module).lists.path) {
          const o = {
            x: p.x * Math.cos(yaw) + p.z * Math.sin(yaw),
            z: -p.x * Math.sin(yaw) + p.z * Math.cos(yaw),
          };
          const x = s.pc.x + o.x;
          const z = s.pc.z + o.z;
          const y = s.pc.y + p.y;
          // (from half a metre over the tread: the next steps rise 0.2 m per 0.283 m, clear of a
          // 0.15 m column)
          const min: V3 = [x - 0.15, y + 0.5, z - 0.15];
          const max: V3 = [x + 0.15, y + 2.0, z + 0.15];
          for (const other of stairs) {
            if (!boxesTouch({ min, max }, other)) continue;
            for (let k = 0; k + 8 < other.v.length; k += 9)
              if (triBox(min, max, other.v, k)) {
                bad.push(`${c.id} at y ${y.toFixed(1)} under ${other.pc.connector.id}`);
                break;
              }
          }
          for (const b of slabs)
            if (boxesTouch({ min, max }, b))
              bad.push(`${c.id} at y ${y.toFixed(1)} under ${b.what}`);
        }
      }
      expect([...new Set(bad)].slice(0, 6)).toEqual([]);
    },
  );

  it.each(STAIR_TIERS)(
    '%s: the slab is whole under every stair foot and landing; open only over a stair from below',
    (tier) => {
      const bp = bps[tier];
      const plan = plans.get(tier)!;
      for (const c of bp.connectors.filter((x) => x.kind === 'stairs')) {
        for (const level of c.levels) {
          const tiles = tileRects(plan, level);
          const voids = plan.voids.get(level) ?? [];
          const covered = (r: Rect): number =>
            tiles.reduce((a, t) => a + overlapArea(t, r), 0) +
            voids.reduce((a, v) => a + overlapArea(v, r), 0);
          // the landing in front of each entry is floor
          for (const e of c.entries.filter((x) => x.level === level)) {
            const land = entryClearance(c, e);
            expect(
              tiles.reduce((a, t) => a + overlapArea(t, land), 0),
              `${tier} ${c.id} landing ${level}`,
            ).toBeCloseTo(area(land), 6);
          }
          // the footprint on the lower level: floor, or the well of the stair below it
          if (level === Math.min(...c.levels))
            expect(covered(c.rect), `${tier} ${c.id} foot on ${level}`).toBeCloseTo(
              area(c.rect),
              6,
            );
        }
      }
    },
  );

  it.each(STAIR_TIERS)(
    "%s: the well plugs close exactly the voids, in the room's floor",
    (tier) => {
      const plan = plans.get(tier)!;
      for (const [level, voids] of plan.voids) {
        for (const v of voids) {
          const plug = (plan.wellPlugs ?? []).find(
            (p) => p.level === level && JSON.stringify(p.rect) === JSON.stringify(v),
          );
          const bp = bps[tier];
          const terraceTop = !roomsOf(bp, [], level).some(
            (r) =>
              !['yard', 'pool', 'terrace'].includes(r.kind) &&
              (v.minX + v.maxX) / 2 > r.rect.minX &&
              (v.minX + v.maxX) / 2 < r.rect.maxX &&
              (v.minZ + v.maxZ) / 2 > r.rect.minZ &&
              (v.minZ + v.maxZ) / 2 < r.rect.maxZ,
          );
          if (terraceTop) {
            expect(plug, `${tier} ${level}`).toBeUndefined();
            continue;
          }
          expect(plug, `${tier} level ${level}`).toBeDefined();
          const sum = plug!.modules.reduce((a, m) => a + tileSize(m.id) ** 2, 0);
          expect(sum).toBeCloseTo(area(v), 6);
          for (const m of plug!.modules) {
            expect(m.key, m.id).not.toBeNull();
            expect(m.y).toBeCloseTo(levelY(level), 6);
          }
        }
      }
    },
  );

  it.each(STAIR_TIERS)('%s: no furniture on a stair, its landings or its balustrade', (tier) => {
    const bp = bps[tier];
    const plan = plans.get(tier)!;
    const bad: string[] = [];
    for (const it of plan.items) {
      if (it.cat.placeOn !== 'floor') continue;
      const fp = itemFootprint(it.item, it.cat);
      if (!fp) continue;
      for (const c of bp.connectors)
        for (const r of connectorBlockRects(c as Connector, it.level))
          if (rectsHit(fp, c.kind === 'stairs' ? grow(r, VOID_RAIL_SETBACK + 0.05) : r))
            bad.push(`${it.item.itemId} (${it.item.roomId}) on ${c.id}`);
    }
    expect(bad).toEqual([]);
  });

  it.each(STAIR_TIERS)("%s: the house board's wall has no stair in front of it", (tier) => {
    const bp = bps[tier];
    const s = boardPlacement(bp);
    if (!s) return;
    const alongX = s.side === 'minZ' || s.side === 'maxZ';
    const half = BOARD_WIDTH / 2;
    const into = s.side === 'minX' || s.side === 'minZ' ? 1 : -1;
    const D = BOARD_READING_DEPTH;
    const reading: Rect = alongX
      ? {
          minX: s.x - half,
          maxX: s.x + half,
          minZ: Math.min(s.z, s.z + into * D),
          maxZ: Math.max(s.z, s.z + into * D),
        }
      : {
          minX: Math.min(s.x, s.x + into * D),
          maxX: Math.max(s.x, s.x + into * D),
          minZ: s.z - half,
          maxZ: s.z + half,
        };
    for (const c of bp.connectors.filter((x) => x.kind === 'stairs'))
      for (const r of connectorBlockRects(c, 0))
        expect(rectsHit(reading, grow(r, VOID_RAIL_SETBACK + 0.05)), `${tier} ${c.id}`).toBe(false);
  });
});

describe('the elevator', () => {
  const def = JSON.parse(
    readFileSync(
      resolve(import.meta.dirname, '../../../../assets/architecture/vertical/elevator.def.json'),
      'utf8',
    ),
  ) as { anchors: Record<string, { x: number; y: number; z: number }> };
  const DOOR_HALF = 0.5;

  it('the call panel is on the shaft face beside the landing door, at hand height, on every served level', async () => {
    const a = def.anchors.call!;
    expect(Math.abs(a.x) - DOOR_HALF, 'beside the door').toBeGreaterThan(0);
    expect(Math.abs(a.x) - DOOR_HALF, 'within 0.4 m of the door edge').toBeLessThanOrEqual(0.4);
    expect(a.y).toBeGreaterThanOrEqual(1.0);
    expect(a.y).toBeLessThanOrEqual(1.3);
    // flush: the panel's geometry sits within 4 cm in front of the shaft's front face (z = 1.0)
    const tris = (await kitTris('vertical/elevator'))!;
    let front = -Infinity;
    for (let i = 0; i < tris.v.length; i += 3) {
      const x = tris.v[i]!;
      const y = tris.v[i + 1]!;
      const z = tris.v[i + 2]!;
      if (Math.abs(x - a.x) < 0.08 && Math.abs(y - a.y) < 0.15 && z > 0.9)
        front = Math.max(front, z);
    }
    expect(front, 'call panel face').toBeGreaterThan(1.0);
    expect(front).toBeLessThanOrEqual(1.0 + 0.045);
    // every served level gets its own shaft piece (and with it, its call panel)
    for (const t of TIER_IDS)
      for (const c of bps[t].connectors.filter((x) => x.kind === 'elevator'))
        expect(c.levels.length, `${t} ${c.id}`).toBeGreaterThanOrEqual(2);
  });

  it('the car panel is on the front wall beside the door, facing into the car, at hand height', async () => {
    const a = def.anchors.cab_panel!;
    expect(Math.abs(a.x) - DOOR_HALF, 'beside the door').toBeGreaterThan(0);
    expect(Math.abs(a.x) - DOOR_HALF, 'within 0.4 m of the door edge').toBeLessThanOrEqual(0.4);
    expect(a.y).toBeGreaterThanOrEqual(1.0);
    expect(a.y).toBeLessThanOrEqual(1.4);
    const tris = (await kitTris('vertical/elevator', [
      'cab_door_l',
      'cab_door_r',
      'door_l',
      'door_r',
    ]))!;
    let face = Infinity;
    let wall = Infinity;
    for (let o = 0; o + 8 < tris.v.length; o += 9) {
      const xs = [0, 3, 6].map((k) => tris.v[o + k]!);
      const ys = [1, 4, 7].map((k) => tris.v[o + k]!);
      const zs = [2, 5, 8].map((k) => tris.v[o + k]!);
      if (Math.min(...zs) < 0.4 || Math.max(...zs) - Math.min(...zs) > 1e-3) continue;
      if (Math.max(...xs) < a.x - 0.05 || Math.min(...xs) > a.x + 0.05) continue;
      if (Math.max(...ys) < a.y - 0.2 || Math.min(...ys) > a.y + 0.2) continue;
      if (Math.max(...ys) - Math.min(...ys) > 1) wall = Math.min(wall, zs[0]!);
      else face = Math.min(face, zs[0]!);
    }
    expect(wall - face, 'the plate stands proud of the wall').toBeGreaterThan(0.01);
    expect(wall - face).toBeLessThanOrEqual(0.04);
    expect(Math.abs(face - a.z), 'the anchor is on the plate').toBeLessThan(0.005);
  });

  it('the car fills the shaft: one floor from the landing into the car, no gap to look down', async () => {
    const tris = (await kitTris('vertical/elevator'))!;
    // straight through the door along the middle
    for (let z = -0.8; z < 0.995; z += 0.02) {
      let best = -Infinity;
      for (let o = 0; o + 8 < tris.v.length; o += 9) {
        const t = [0, 1, 2].map((k) => [
          tris.v[o + k * 3]!,
          tris.v[o + k * 3 + 1]!,
          tris.v[o + k * 3 + 2]!,
        ]);
        if (t.some((p) => p[1]! > 0.05)) continue;
        const e = (p: number[], q: number[]): number =>
          (q[0]! - p[0]!) * (z - p[2]!) - (q[2]! - p[2]!) * (0.013 - p[0]!);
        const s0 = e(t[0]!, t[1]!);
        const s1 = e(t[1]!, t[2]!);
        const s2 = e(t[2]!, t[0]!);
        if ((s0 > 0 && s1 > 0 && s2 > 0) || (s0 < 0 && s1 < 0 && s2 < 0))
          best = Math.max(best, t[0]![1]!, t[1]![1]!, t[2]![1]!);
      }
      if (Math.abs(z - 0.8775) < 0.006) continue; // the running clearance between the car and the sill (5 mm)
      expect(best, `floor at z ${z.toFixed(2)}`).toBeGreaterThan(-0.001);
      expect(best).toBeLessThan(0.02);
    }
  });
});

describe('the Tower water tower', () => {
  // Islands of triangles that share vertices (each box, tube, ring is one).
  function islands(v: Float32Array): number[][] {
    const n = v.length / 9;
    const parent = Array.from({ length: n }, (_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
    const key = (o: number): string =>
      `${Math.round(v[o]! * 2000)},${Math.round(v[o + 1]! * 2000)},${Math.round(v[o + 2]! * 2000)}`;
    const owner = new Map<string, number>();
    for (let t = 0; t < n; t++)
      for (let k = 0; k < 3; k++) {
        const kk = key(t * 9 + k * 3);
        const o = owner.get(kk);
        if (o === undefined) owner.set(kk, t);
        else parent[find(t)] = find(o);
      }
    const groups = new Map<number, number[]>();
    for (let t = 0; t < n; t++) groups.set(find(t), [...(groups.get(find(t)) ?? []), t]);
    return [...groups.values()];
  }

  function pointTri(p: V3, v: Float32Array, o: number): number {
    const a = new Vector3(v[o]!, v[o + 1]!, v[o + 2]!);
    const b = new Vector3(v[o + 3]!, v[o + 4]!, v[o + 5]!);
    const c = new Vector3(v[o + 6]!, v[o + 7]!, v[o + 8]!);
    const q = new Vector3(...p);
    // closest point on triangle (Ericson)
    const ab = b.clone().sub(a);
    const ac = c.clone().sub(a);
    const ap = q.clone().sub(a);
    const d1 = ab.dot(ap);
    const d2 = ac.dot(ap);
    if (d1 <= 0 && d2 <= 0) return q.distanceToSquared(a);
    const bp = q.clone().sub(b);
    const d3 = ab.dot(bp);
    const d4 = ac.dot(bp);
    if (d3 >= 0 && d4 <= d3) return q.distanceToSquared(b);
    const vc = d1 * d4 - d3 * d2;
    if (vc <= 0 && d1 >= 0 && d3 <= 0)
      return q.distanceToSquared(a.clone().addScaledVector(ab, d1 / (d1 - d3)));
    const cp = q.clone().sub(c);
    const d5 = ab.dot(cp);
    const d6 = ac.dot(cp);
    if (d6 >= 0 && d5 <= d6) return q.distanceToSquared(c);
    const vb = d5 * d2 - d1 * d6;
    if (vb <= 0 && d2 >= 0 && d6 <= 0)
      return q.distanceToSquared(a.clone().addScaledVector(ac, d2 / (d2 - d6)));
    const va = d3 * d6 - d5 * d4;
    if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0)
      return q.distanceToSquared(
        b.clone().addScaledVector(c.clone().sub(b), (d4 - d3) / (d4 - d3 + (d5 - d6))),
      );
    const denom = 1 / (va + vb + vc);
    return q.distanceToSquared(
      a
        .clone()
        .addScaledVector(ab, vb * denom)
        .addScaledVector(ac, vc * denom),
    );
  }

  it('is one structure standing on the deck: every leg, brace, bracket, rail and rung touches something that leads to the ground', async () => {
    const tris = (await kitTris('tower/waterTower'))!;
    const v = tris.v;
    const groups = islands(v);
    const boxes = groups.map((g) => {
      const min: V3 = [Infinity, Infinity, Infinity];
      const max: V3 = [-Infinity, -Infinity, -Infinity];
      for (const t of g)
        for (let k = 0; k < 9; k++) {
          const ax = k % 3;
          min[ax] = Math.min(min[ax]!, v[t * 9 + k]!);
          max[ax] = Math.max(max[ax]!, v[t * 9 + k]!);
        }
      return { min, max };
    });
    const TOUCH = 0.006;
    const touches = (i: number, j: number): boolean => {
      const a = boxes[i]!;
      const b = boxes[j]!;
      const ga = { min: a.min.map((x) => x - TOUCH) as V3, max: a.max.map((x) => x + TOUCH) as V3 };
      if (!boxesTouch(ga, b)) return false;
      // a vertex of one within TOUCH of a triangle of the other (either way)
      for (const [p, q] of [
        [i, j],
        [j, i],
      ] as const)
        for (const t of groups[p]!)
          for (let k = 0; k < 3; k++) {
            const pt: V3 = [v[t * 9 + k * 3]!, v[t * 9 + k * 3 + 1]!, v[t * 9 + k * 3 + 2]!];
            if (
              !boxesTouch(
                { min: pt, max: pt },
                {
                  min: boxes[q]!.min.map((x) => x - TOUCH) as V3,
                  max: boxes[q]!.max.map((x) => x + TOUCH) as V3,
                },
              )
            )
              continue;
            for (const u of groups[q]!) if (pointTri(pt, v, u * 9) <= TOUCH * TOUCH) return true;
          }
      return false;
    };
    const grounded = new Set<number>();
    const queue: number[] = [];
    boxes.forEach((b, i) => {
      if (b.min[1] <= 1e-3) {
        grounded.add(i);
        queue.push(i);
      }
    });
    while (queue.length) {
      const i = queue.shift()!;
      for (let j = 0; j < groups.length; j++) {
        if (grounded.has(j) || !touches(i, j)) continue;
        grounded.add(j);
        queue.push(j);
      }
    }
    const floating = boxes
      .map((b, i) => ({ b, i }))
      .filter(({ i }) => !grounded.has(i))
      .map(
        ({ b }) =>
          `${b.min.map((x) => x.toFixed(2)).join(',')} .. ${b.max.map((x) => x.toFixed(2)).join(',')}`,
      );
    expect(floating.slice(0, 8), `${floating.length} floating pieces of ${groups.length}`).toEqual(
      [],
    );
  });

  it('publishes its ladder for the movement code: from the deck up to a railed catwalk', () => {
    const def = JSON.parse(
      readFileSync(
        resolve(import.meta.dirname, '../../../../assets/architecture/tower/waterTower.def.json'),
        'utf8',
      ),
    ) as {
      meta: {
        ladder: {
          axis: string;
          bottom: { x: number; y: number; z: number };
          top: { x: number; y: number; z: number };
          platform: { y: number; r0: number; r1: number; rail: number };
        };
      };
      anchors: Record<string, { x: number; y: number; z: number }>;
    };
    const l = def.meta.ladder;
    expect(l.axis).toBe('y');
    expect(l.bottom.y).toBe(0);
    expect(l.top.y).toBeCloseTo(l.platform.y, 6);
    expect(l.platform.rail).toBeGreaterThanOrEqual(0.9);
    // the ladder stands at the catwalk's rim (it reaches the deck it leads to)
    expect(Math.hypot(l.top.x, l.top.z)).toBeLessThanOrEqual(l.platform.r1 + 0.02);
    expect(Math.hypot(l.top.x, l.top.z)).toBeGreaterThan(l.platform.r1 - 0.1);
    expect(def.anchors.ladder_bottom).toBeDefined();
    expect(def.anchors.ladder_top!.y).toBeCloseTo(l.platform.y, 6);
  });
});
