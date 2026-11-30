import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { launchCatalogIssues, OFFICE_UTILITY_IDS, type LaunchItem } from './catalogContract';

const root = resolve(import.meta.dirname, '../../..');
const assets = join(root, 'assets');
const read = <T>(p: string): T => JSON.parse(readFileSync(p, 'utf8')) as T;

type Anchor = { x: number; y: number; z: number; yaw: number };
interface Def {
  anchors: {
    seats?: Anchor[];
    lie?: Anchor[];
    activity?: { kind: string; slots: { role: string; pose: string }[] };
    light?: unknown;
  };
  emissive?: string[];
  footprint: { w: number; d: number } | null;
}

const catalog = read<{ schema: number; items: LaunchItem[] }>(join(assets, 'catalog/catalog.json'));
const byId = new Map(catalog.items.map((i) => [i.id, i]));
const item = (id: string): LaunchItem => {
  const it = byId.get(id);
  if (!it) throw new Error(`catalog has no ${id}`);
  return it;
};
const defOf = (id: string): Def => {
  const it = item(id);
  const file = join(assets, 'environment', it.def!, `${it.def}.def.json`);
  return read<Def>(file);
};
const artMerged = existsSync(join(assets, 'environment/desk/desk.def.json'));
const ART = new Set(['desk', 'table', 'loungeSofa']);

describe('catalog schema 2 (the house)', () => {
  it('has no office utility items, no deskSlot and only house tiers', () => {
    expect(launchCatalogIssues(catalog)).toEqual([]);
    for (const id of OFFICE_UTILITY_IDS) {
      expect(byId.has(id), id).toBe(false);
      expect(existsSync(join(assets, 'catalog/items', `${id}.item.json`)), `${id} item file`).toBe(
        false,
      );
      expect(existsSync(join(assets, 'ui/catalog', `${id}.webp`)), `${id} thumbnail`).toBe(false);
    }
    expect(catalog.schema).toBe(2);
    expect(catalog.items.length).toBeGreaterThanOrEqual(127);
  });

  it('remaps the tier unlocks: Cottage / Family House / Villa, cars and the pool at the Villa', () => {
    const tiers = new Set(catalog.items.map((i) => i.tierUnlock));
    for (const t of tiers)
      expect(['cottage', 'house', 'villa', 'tower', 'skyscraper']).toContain(t);
    expect(item('basketballHoop').tierUnlock).toBe('cottage');
    expect(item('mailbox').tierUnlock).toBe('cottage');
    expect(item('arcadeCabinet').tierUnlock).toBe('house');
    expect(item('poolTable').tierUnlock).toBe('villa');
    for (const id of ['poolLounger', 'poolFloat', 'poolLights', 'carSedan', 'carRaceFuture'])
      expect(item(id).tierUnlock, id).toBe('villa');
  });
});

describe('work spots (anchors.seats)', () => {
  const expected: Record<string, number> = {
    desk: 1,
    deskCorner: 1,
    commandDesk: 1,
    benchDesk: 2,
    table: 2,
    tableCloth: 4,
    tableRound: 4,
    tableCross: 6,
    writingDesk: 1,
    workbench: 2,
    partnersDesk: 2,
    councilTable: 8,
    studioTable: 8,
    refectoryTable: 8,
  };
  it('lists desks 1, bench desks 2 and tables 2-8, on desk and table items only', () => {
    for (const [id, seats] of Object.entries(expected)) {
      expect(item(id).workSpot, id).toEqual({ seats });
      expect(['desk', 'table']).toContain(item(id).category);
    }
    for (const it of catalog.items.filter((i) => i.workSpot))
      expect(Object.keys(expected), it.id).toContain(it.id);
    // kitchen tables: at least one seats 4-6
    expect(
      catalog.items.filter((i) => i.category === 'table' && (i.workSpot?.seats ?? 0) >= 4).length,
    ).toBeGreaterThanOrEqual(3);
  });

  it('every own def carries exactly workSpot.seats seat anchors, finite and near the item', () => {
    for (const [id, seats] of Object.entries(expected)) {
      if (ART.has(id) && !artMerged) continue;
      const def = defOf(id);
      const a = def.anchors.seats ?? [];
      expect(a, id).toHaveLength(seats);
      const w = (def.footprint?.w ?? 2) + 2;
      for (const s of a) {
        for (const v of [s.x, s.y, s.z, s.yaw]) expect(Number.isFinite(v), id).toBe(true);
        expect(Math.abs(s.x), `${id} x`).toBeLessThan(w);
        expect(Math.abs(s.z), `${id} z`).toBeLessThan(w);
      }
      // seats are distinct places
      const keys = new Set(a.map((s) => `${s.x.toFixed(2)},${s.z.toFixed(2)}`));
      expect(keys.size, `${id} distinct seats`).toBe(seats);
    }
  });

  it('a table seats face the table: the sitter on +z looks toward -z', () => {
    const a = defOf('tableCross').anchors.seats!;
    const front = a.filter((s) => s.z > 0.3);
    const back = a.filter((s) => s.z < -0.3);
    expect(front.length).toBeGreaterThanOrEqual(2);
    for (const s of front) expect(Math.abs(Math.abs(s.yaw) - Math.PI)).toBeLessThan(0.01);
    for (const s of back) expect(Math.abs(s.yaw)).toBeLessThan(0.01);
  });
});

describe('rest roles', () => {
  it('beds carry rest "bed" with one lie anchor per sleeper', () => {
    expect(item('bedSingle').rest).toBe('bed');
    expect(item('bedDouble').rest).toBe('bed');
    expect(defOf('bedSingle').anchors.lie).toHaveLength(1);
    expect(defOf('bedDouble').anchors.lie).toHaveLength(2);
    for (const id of ['bedSingle', 'bedDouble'])
      for (const l of defOf(id).anchors.lie!) {
        expect(l.y, id).toBeGreaterThan(0.3);
        expect(l.y, id).toBeLessThan(0.8);
      }
  });

  it('sofas and benches carry rest "sofa" with a seat per 0.7 m of width (1-4)', () => {
    const sofas = [
      'loungeDesignSofa',
      'loungeDesignSofaCorner',
      'loungeSofaLong',
      'benchCushion',
      'parkBench',
      'loungeSofa',
    ];
    for (const id of sofas) {
      expect(item(id).rest, id).toBe('sofa');
      if (ART.has(id) && !artMerged) continue;
      const def = defOf(id);
      const want = Math.max(1, Math.min(4, Math.round((def.footprint?.w ?? 0.7) / 0.7)));
      expect(def.anchors.seats?.length, id).toBeGreaterThanOrEqual(want);
    }
    // the items that are neither: chairs and stools never carry a rest role
    for (const id of ['chair', 'stoolBarSquare', 'loungeChair'])
      expect(item(id).rest, id).toBeUndefined();
  });
});

describe('the pool and the street (new items)', () => {
  it('the lounger is the sunbathe station: one slot and a lie anchor; the float is the swim station for up to four', () => {
    const lounger = item('poolLounger');
    expect(lounger.category).toBe('station');
    expect(lounger.activity).toBe('sunbathe');
    expect(lounger.rooms).toEqual(expect.arrayContaining(['pool']));
    const ld = defOf('poolLounger');
    expect(ld.anchors.activity?.kind).toBe('sunbathe');
    expect(ld.anchors.activity?.slots).toHaveLength(1);
    expect(ld.anchors.lie).toHaveLength(1);
    const float = item('poolFloat');
    expect(float.activity).toBe('swim');
    const fd = defOf('poolFloat');
    expect(fd.anchors.activity?.kind).toBe('swim');
    expect(fd.anchors.activity?.slots.length).toBeGreaterThanOrEqual(1);
    expect(fd.anchors.activity?.slots.length).toBeLessThanOrEqual(4);
  });

  it('poolLights exists under exactly that id (the swim night rule looks for it) and glows', () => {
    const it = item('poolLights');
    expect(it.category).toBe('light');
    expect(it.rooms).toEqual(expect.arrayContaining(['pool']));
    expect(defOf('poolLights').emissive).toEqual(expect.arrayContaining(['glow']));
  });

  it('street props: a lamp post with a light anchor and an emissive lantern, a park bench that seats two', () => {
    const lamp = defOf('lampPost');
    expect(lamp.emissive).toContain('glow');
    expect(lamp.anchors.light).toBeDefined();
    expect(item('lampPost').rooms).toContain('yard');
    expect(defOf('parkBench').anchors.seats).toHaveLength(2);
    expect(item('mailbox').rooms).toContain('yard');
  });
});
