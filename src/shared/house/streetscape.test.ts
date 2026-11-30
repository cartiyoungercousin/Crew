// The street and its dressing (Crew House C4)

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { catalogItems } from '../home/fixtures';
import { LOT } from '../home/blueprint';
import {
  generateCulDeSac,
  lotById,
  lotToWorld,
  lotWorldRect,
  worldToLot,
  type Lot,
} from './neighborhood';
import {
  BUILDING_PLOT,
  CROSSWALK_X,
  EMPTY_GATE_X,
  EMPTY_LOT,
  OWNER_GATE_X,
  STRAIGHT_END,
  STREET_ITEMS_USED,
  STREET_MODULES_USED,
  emptyLotZones,
  streetPieces,
  streetSummary,
  type StreetPiece,
} from './streetscape';

const root = resolve(import.meta.dirname, '../../..');
const kit = JSON.parse(readFileSync(join(root, 'assets/architecture/index.json'), 'utf8')) as {
  sets: { street: { modules: string[] } };
};

describe('the cul-de-sac street and its dressing', () => {
  const n = generateCulDeSac('crew');
  const pieces = streetPieces(n);
  const by = (role: StreetPiece['role']): StreetPiece[] => pieces.filter((p) => p.role === role);

  it('is deterministic for a seed, and the seed changes only the dressing', () => {
    expect(streetPieces(generateCulDeSac('crew'))).toEqual(pieces);
    const other = streetPieces(generateCulDeSac('other-seed'));
    expect(other).not.toEqual(pieces);
    const fixed = (ps: StreetPiece[]): StreetPiece[] =>
      ps.filter((p) =>
        ['road', 'curb', 'sidewalk', 'ring-road', 'island', 'lot-sign'].includes(p.role),
      );
    expect(fixed(other)).toEqual(fixed(pieces));
  });

  it('is a 120 m street: a straight road, a curb and a sidewalk on both sides, then the ring and its island', () => {
    expect(n.street.length).toBe(120);
    expect(by('road')).toHaveLength(STRAIGHT_END / 4);
    expect(by('road').every((p) => p.z === 0)).toBe(true);
    expect(by('curb').filter((p) => p.z > 0)).toHaveLength(STRAIGHT_END / 2);
    expect(by('curb').filter((p) => p.z < 0)).toHaveLength(STRAIGHT_END / 2);
    expect(by('sidewalk').filter((p) => p.z > 0)).toHaveLength(60); // the whole 120 m frontage of three lots
    expect(by('sidewalk').filter((p) => p.z < 0)).toHaveLength(60);
    for (const s of by('sidewalk')) expect(Math.abs(s.z)).toBe(5); // the 2 m strip between the curb and the lots
    expect(by('island')).toHaveLength(1);
    expect(by('island')[0]).toMatchObject({ x: n.turnaround.center.x, z: n.turnaround.center.z });
    expect(by('ring-road')).toHaveLength(21); // 24 arcs less the mouth of the street
    expect(by('ring-curb')).toHaveLength(21);
    expect(by('ring-sidewalk')).toHaveLength(21);
  });

  it('has twelve street lamps, six a side, the lamp head turned toward the road', () => {
    const lamps = by('lamp');
    expect(lamps).toHaveLength(12);
    expect(lamps.filter((l) => l.z > 0)).toHaveLength(6);
    expect(lamps.filter((l) => l.z < 0)).toHaveLength(6);
    for (const l of lamps) {
      expect(Math.abs(l.z)).toBeCloseTo(4.5, 9);
      expect(l.yaw).toBe(l.z > 0 ? 180 : 0);
    }
    const xs = lamps
      .filter((l) => l.z > 0)
      .map((l) => l.x)
      .sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) expect(xs[i]! - xs[i - 1]!).toBeGreaterThan(15);
  });

  it('puts a lot sign and a mailbox on each of the five empty lots and none on the owner lot', () => {
    const empty = n.lots.filter((l) => l.occupant.kind === 'empty');
    expect(empty).toHaveLength(5);
    expect(
      by('lot-sign')
        .map((p) => p.lot)
        .sort(),
    ).toEqual(empty.map((l) => l.id).sort());
    expect(
      by('mailbox')
        .map((p) => p.lot)
        .sort(),
    ).toEqual(empty.map((l) => l.id).sort());
    expect(
      pieces.some((p) => (p.role === 'lot-sign' || p.role === 'mailbox') && p.lot === 'lot-0'),
    ).toBe(false);
  });

  it('plants 2 or 3 trees on every lot, none of them inside the building plot of the owner lot', () => {
    for (const lot of n.lots) {
      const trees = by('tree').filter((p) => p.lot === lot.id);
      expect(trees.length, lot.id).toBeGreaterThanOrEqual(2);
      expect(trees.length, lot.id).toBeLessThanOrEqual(3);
      for (const t of trees) {
        const local = worldToLot(lot, { x: t.x, z: t.z });
        expect(local.x).toBeGreaterThanOrEqual(0);
        expect(local.x).toBeLessThanOrEqual(LOT.w);
        expect(local.z).toBeGreaterThan(5);
        expect(local.z).toBeLessThan(LOT.d);
        if (lot.occupant.kind === 'owner') {
          const inPlot =
            local.x > BUILDING_PLOT.minX &&
            local.x < BUILDING_PLOT.maxX &&
            local.z > BUILDING_PLOT.minZ &&
            local.z < BUILDING_PLOT.maxZ;
          expect(inPlot, `${t.id} at ${local.x},${local.z}`).toBe(false);
        }
      }
      for (let i = 0; i < trees.length; i++)
        for (let j = i + 1; j < trees.length; j++)
          expect(
            Math.hypot(trees[i]!.x - trees[j]!.x, trees[i]!.z - trees[j]!.z),
          ).toBeGreaterThanOrEqual(6);
    }
    expect(by('tree').filter((p) => !p.lot)).toHaveLength(5); // the island
  });

  it('every dressing piece stands on its own lot, and the lots keep their side of the street', () => {
    for (const p of pieces.filter((q) => q.lot)) {
      const lot = lotById(n, p.lot as string) as Lot;
      const r = lotWorldRect(lot);
      expect(p.x, `${p.id} ${p.lot}`).toBeGreaterThanOrEqual(r.minX);
      expect(p.x).toBeLessThanOrEqual(r.maxX);
      expect(p.z).toBeGreaterThanOrEqual(r.minZ);
      expect(p.z).toBeLessThanOrEqual(r.maxZ);
      expect(Math.sign(p.z)).toBe(lot.side === 'right' ? 1 : -1);
    }
  });

  it('is made only of street-kit modules that exist and catalog items that exist', () => {
    const modules = new Set(kit.sets.street.modules);
    for (const id of STREET_MODULES_USED) expect(modules.has(id), id).toBe(true);
    for (const id of STREET_ITEMS_USED)
      expect(
        catalogItems.some((c) => c.id === id),
        id,
      ).toBe(true);
    for (const p of pieces) {
      if (p.kind === 'module')
        expect(STREET_MODULES_USED as readonly string[], p.id).toContain(p.id);
      else expect(STREET_ITEMS_USED as readonly string[], p.id).toContain(p.id);
    }
    for (const id of STREET_MODULES_USED)
      expect(existsSync(join(root, 'assets/architecture/street', `${id}.glb`)), id).toBe(true);
  });

  it('the summary counts every role', () => {
    const s = streetSummary(pieces);
    expect(s.lamp).toBe(12);
    expect(Object.values(s).reduce((a, b) => a + b, 0)).toBe(pieces.length);
  });
});

describe('the art-pass street: ground, crossings, furniture, lots and the empty-lot set', () => {
  const n = generateCulDeSac('crew');
  const pieces = streetPieces(n);
  const by = (role: StreetPiece['role'], lot?: string): StreetPiece[] =>
    pieces.filter((p) => p.role === role && (lot === undefined || p.lot === lot));
  const empty = n.lots.filter((l) => l.occupant.kind === 'empty');
  const localOf = (p: StreetPiece): { x: number; z: number } => {
    const lot = lotById(n, p.lot as string) as Lot;
    return worldToLot(lot, { x: p.x, z: p.z });
  };
  const lenOf = (id: string): number => Number(/(\d{3})$/.exec(id)?.[1]) / 100;

  it.skip('only places modules that are recipes of the street set (checked against street.py, not the published kit)', () => {
    const src = readFileSync(join(root, 'tools/blender/architecture/street.py'), 'utf8');
    for (const id of STREET_MODULES_USED)
      expect(id.startsWith('lawn8') || src.includes(`"${id}"`), id).toBe(true);
    for (const p of pieces)
      if (p.kind === 'module')
        expect(STREET_MODULES_USED as readonly string[], p.id).toContain(p.id);
  });

  it('paints every lot with 5 x 6 lawn tiles that never repeat the look of their left, upper or diagonal neighbour', () => {
    for (const lot of n.lots) {
      const tiles = by('lawn', lot.id);
      expect(tiles, lot.id).toHaveLength(30);
      const look = new Map<string, string>();
      for (const t of tiles) {
        const l = worldToLot(lot, { x: t.x, z: t.z });
        const i = Math.round((l.x - 4) / 8);
        const k = Math.round((l.z - 4) / 8);
        expect(Math.abs(l.x - (4 + 8 * i)), t.id).toBeLessThan(1e-6);
        expect(Math.abs(l.z - (4 + 8 * k)), t.id).toBeLessThan(1e-6);
        look.set(`${i},${k}`, `${t.id}@${t.yaw}`);
      }
      for (let k = 0; k < 6; k++)
        for (let i = 0; i < 5; i++)
          for (const [a, b] of [
            [i - 1, k],
            [i, k - 1],
            [i - 1, k - 1],
            [i + 1, k - 1],
          ] as const) {
            const other = look.get(`${a},${b}`);
            if (other)
              expect(look.get(`${i},${k}`), `${lot.id} ${i},${k} vs ${a},${b}`).not.toBe(other);
          }
    }
  });

  it('puts a picket fence along every frontage at z = 0.2 with a 1 m gate opening, posts at the gate, a path and hedges', () => {
    for (const lot of n.lots) {
      const gx = lot.occupant.kind === 'owner' ? OWNER_GATE_X : EMPTY_GATE_X;
      const fence = by('fence', lot.id);
      expect(
        fence.reduce((s, p) => s + lenOf(p.id), 0),
        lot.id,
      ).toBeCloseTo(LOT.w - 1, 9);
      for (const p of fence) expect(localOf(p).z).toBeCloseTo(0.2, 6);
      const gate = by('gate', lot.id);
      expect(gate).toHaveLength(1);
      expect(localOf(gate[0] as StreetPiece).x).toBeCloseTo(gx, 6);
      expect(gate[0]?.yaw).toBe(lot.yaw);
      for (const p of fence) {
        const x = localOf(p).x;
        const half = lenOf(p.id) / 2;
        const clear = x + half <= gx - 0.5 + 1e-6 || x - half >= gx + 0.5 - 1e-6;
        expect(clear, `${lot.id} ${p.id} ${x}`).toBe(true);
      }
      const posts = by('fence-post', lot.id).map((p) => localOf(p).x);
      expect(posts.some((x) => Math.abs(x - (gx - 0.5)) < 1e-6)).toBe(true);
      expect(posts.some((x) => Math.abs(x - (gx + 0.5)) < 1e-6)).toBe(true);
      const path = by('path', lot.id);
      expect(path.length).toBe(lot.occupant.kind === 'owner' ? 6 : 9); // to the door (z = 6) or the survey (z = 9)
      for (const p of path) expect(localOf(p).x).toBeCloseTo(gx, 6);
      expect(by('hedge', lot.id)).toHaveLength(6);
    }
  });

  it('opens the owner fence at the gate x it is given (the blueprint gate) and moves nothing else', () => {
    const at12 = streetPieces(n, 12);
    const lot0 = lotById(n, 'lot-0') as Lot;
    const gate = at12.find((p) => p.role === 'gate' && p.lot === 'lot-0') as StreetPiece;
    expect(worldToLot(lot0, { x: gate.x, z: gate.z }).x).toBeCloseTo(12, 6);
    expect(
      at12
        .filter((p) => p.role === 'path' && p.lot === 'lot-0')
        .every((p) => Math.abs(p.x - 12) < 1e-6),
    ).toBe(true);
    expect(at12.filter((p) => p.lot && p.lot !== 'lot-0')).toEqual(
      pieces.filter((p) => p.lot && p.lot !== 'lot-0'),
    );
    for (const t of at12.filter((p) => p.role === 'tree' && p.lot === 'lot-0')) {
      const l = worldToLot(lot0, { x: t.x, z: t.z });
      const inPlot =
        l.x > BUILDING_PLOT.minX &&
        l.x < BUILDING_PLOT.maxX &&
        l.z > BUILDING_PLOT.minZ &&
        l.z < BUILDING_PLOT.maxZ;
      expect(inPlot).toBe(false);
    }
  });

  it('draws the crossings: two zebra overlays on the road, a curb ramp at each end, manholes in the lanes, storm drains at the curbs', () => {
    expect(by('crosswalk').map((p) => p.x)).toEqual([...CROSSWALK_X]);
    expect(by('road')).toHaveLength(29); // overlays: no road piece is replaced
    expect(by('curb-ramp')).toHaveLength(4);
    for (const r of by('curb-ramp')) expect(Math.abs(Math.abs(r.z) - 4.075)).toBeLessThan(1e-9);
    expect(by('manhole')).toHaveLength(3);
    for (const m of by('manhole')) expect(Math.abs(m.z)).toBe(2);
    expect(by('drain')).toHaveLength(6);
  });

  it('closes the street mouth: the straight road, its curbs and sidewalks run on to the island curb', () => {
    expect(by('mouth-road').map((p) => p.x)).toEqual([STRAIGHT_END + 2, STRAIGHT_END + 6]);
    expect(by('mouth-curb')).toHaveLength(8);
    expect(by('mouth-sidewalk')).toHaveLength(4);
    expect(STRAIGHT_END + 8).toBe(n.turnaround.center.x - n.turnaround.islandRadius);
  });

  it('alternates tree grates with the lamps, keeps them off the gates and the bus stops, one bus stop a side', () => {
    expect(by('bus-stop')).toHaveLength(2);
    expect(by('bus-stop').filter((p) => p.z > 0)).toHaveLength(1);
    expect(by('tree-grate').length).toBeGreaterThanOrEqual(7);
    for (const g of by('tree-grate')) {
      expect(Math.abs(g.z)).toBe(5);
      for (const l of n.lamps.filter((q) => Math.sign(q.at.z) === Math.sign(g.z)))
        expect(Math.abs(l.at.x - g.x), `grate ${g.x} lamp ${l.at.x}`).toBeGreaterThanOrEqual(3);
      for (const lot of n.lots.filter((q) => (q.side === 'right' ? 1 : -1) === Math.sign(g.z))) {
        const gx = lot.occupant.kind === 'owner' ? OWNER_GATE_X : EMPTY_GATE_X;
        expect(Math.abs(lotToWorld(lot, { x: gx, z: 0 }).x - g.x)).toBeGreaterThan(2.2);
      }
      for (const b of by('bus-stop'))
        if (Math.sign(b.z) === Math.sign(g.z))
          expect(Math.abs(b.x - g.x)).toBeGreaterThanOrEqual(3.5);
    }
    expect(by('hydrant')).toHaveLength(2);
    expect(by('post-box')).toHaveLength(1);
    expect(by('bike-rack')).toHaveLength(2);
    expect(by('bench')).toHaveLength(4);
    expect(by('bin')).toHaveLength(4);
    for (const p of [...by('bench'), ...by('bin')]) {
      expect(p.kind).toBe('item');
      expect(
        catalogItems.some((c) => c.id === p.id),
        p.id,
      ).toBe(true);
    }
  });

  it('puts a fountain on the island with six ring benches, a light pool under every lamp, and keeps the island trees off the plaza', () => {
    const c = n.turnaround.center;
    expect(by('island-fountain')).toHaveLength(1);
    expect(by('island-fountain')[0]).toMatchObject({ x: c.x, z: c.z });
    expect(by('island-bench')).toHaveLength(6);
    expect(by('light-pool')).toHaveLength(12);
    const lamps = by('lamp');
    for (const p of by('light-pool'))
      expect(lamps.some((l) => Math.abs(l.z - p.z) < 1e-9 && Math.abs(l.x - p.x) < 0.5)).toBe(true);
    for (const t of by('tree').filter((q) => !q.lot))
      expect(Math.hypot(t.x - c.x, t.z - c.z)).toBeGreaterThan(6);
  });

  it('gives each empty lot a survey footprint, an invite sign, a garden, a picnic table and flower patches, and the owner lot none', () => {
    expect(by('lot-sign').every((p) => p.id === 'inviteSign')).toBe(true);
    const sv = EMPTY_LOT.survey;
    const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6;
    for (const lot of empty) {
      expect(by('survey-stake', lot.id), lot.id).toHaveLength(12);
      expect(by('survey-string', lot.id)).toHaveLength(12);
      expect(by('survey-mow', lot.id)).toHaveLength(12);
      expect(by('garden', lot.id)).toHaveLength(1);
      expect(by('picnic', lot.id)).toHaveLength(1);
      expect(by('wildflowers', lot.id)).toHaveLength(2);
      expect(by('clover', lot.id)).toHaveLength(2);
      for (const s of by('survey-stake', lot.id)) {
        const l = localOf(s);
        const onX = near(l.x, sv.minX) || near(l.x, sv.maxX);
        const onZ = near(l.z, sv.minZ) || near(l.z, sv.maxZ);
        expect(onX || onZ, `${lot.id} stake ${l.x},${l.z}`).toBe(true);
      }
      for (const t of by('tree', lot.id)) {
        const l = localOf(t);
        for (const zr of emptyLotZones()) {
          const dx = Math.max(zr.minX - l.x, 0, l.x - zr.maxX);
          const dz = Math.max(zr.minZ - l.z, 0, l.z - zr.maxZ);
          expect(Math.hypot(dx, dz)).toBeGreaterThanOrEqual(2.4 - 1e-9);
        }
      }
    }
    for (const role of ['survey-stake', 'survey-string', 'survey-mow', 'garden', 'picnic'] as const)
      expect(by(role, 'lot-0'), role).toHaveLength(0);
  });

  it('colours the mailboxes in the catalog accents and stays deterministic, gate argument included', () => {
    expect(new Set(by('mailbox').map((p) => p.variant))).toEqual(
      new Set(['coral', 'mint', 'butter']),
    );
    expect(streetPieces(generateCulDeSac('crew'), 17)).toEqual(
      streetPieces(generateCulDeSac('crew'), 17),
    );
    expect(streetPieces(generateCulDeSac('crew'), 17)).not.toEqual(pieces);
  });
});
