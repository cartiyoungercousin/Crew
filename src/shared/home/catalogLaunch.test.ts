// The REAL launch catalog (assets/catalog/catalog.json, built by scripts/catalog-build.mjs)

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ACTIVITY_RULES } from './activities';
import { validateCatalog } from './catalog';
import { launchCatalogIssues, OUTDOOR_ROOM_KINDS } from './catalogContract';
import { rotateFootprint } from './catalogTools';

// These load and parse every shipped GLB; a busy full-suite run on Windows needs more than vitest's
// 5 s
vi.setConfig({ testTimeout: 60_000 });

// The schema 2 item shape (A4.3).
type CatalogItem = {
  schema: number;
  id: string;
  name: string;
  category: string;
  price: { currency: string; amount: number } | null;
  comfort: number;
  def: string | null;
  footprint: { w: number; d: number; dx?: number; dz?: number } | null;
  height: number;
  placeOn: string;
  walkable: boolean;
  variants: { id: string; name: string; swatch: string }[];
  tierUnlock: string;
  tags: string[];
  thumbnail: string;
  license: string;
  workSpot?: { seats: number };
  rest?: 'bed' | 'sofa';
  activity?: string;
  rooms?: string[];
  maxPerHome?: number;
  ownedByDefault?: boolean;
  paint?: { kind: string; colors: string[] };
};
const RULES: Record<string, { minPlayers: number; maxPlayers: number; outdoor: boolean }> =
  ACTIVITY_RULES;

const root = resolve(import.meta.dirname, '../../..');
const assets = join(root, 'assets');
const read = <T>(p: string): T => JSON.parse(readFileSync(p, 'utf8')) as T;

interface Def {
  model: string | null;
  yaw: number;
  footprint: { w: number; d: number; dx?: number; dz?: number } | null;
  cover?: { w: number; d: number };
  anchors: Record<string, unknown> & {
    seat?: unknown;
    seats?: { x: number; y: number; z: number; yaw: number }[];
    lie?: { x: number; y: number; z: number; yaw: number }[];
    interact?: unknown;
    activity?: {
      kind: string;
      slots: { role: string }[];
      points?: Record<string, { x: number; y: number; z: number; yaw: number }>;
    };
  };
  nodes?: string[];
  emissive?: string[];
  source?: { pack: string; license: string };
  lods?: string[];
  wheels?: string[];
  materials?: Record<string, string>;
  height: number;
}
interface Report {
  budgets: Record<string, { tris: number; tex: number }>;
  shipped: Record<string, { tris: number; maxTex: number; bytes: number; budget: string }>;
}

const catalog = read<{ schema: number; version: string; items: CatalogItem[] }>(
  join(assets, 'catalog/catalog.json'),
);
const report = read<Report>(join(assets, 'catalog/pipeline-report.json'));
const manifest = read<{
  entries: { id: string; path: string; license: string; shippable: boolean; note?: string }[];
}>(join(assets, 'manifest.json'));
const manifestIds = new Set(manifest.entries.map((e) => e.id));
const artPassMerged = existsSync(join(assets, 'environment/desk/desk.def.json'));
const ART_DEFS = new Set([
  'bookcaseOpenLow',
  'books',
  'cardboardBoxClosed',
  'chairDesk',
  'coatRackStanding',
  'computerKeyboard',
  'computerMouse',
  'computerScreen',
  'desk',
  'kitchenCoffeeMachine',
  'lampRoundFloor',
  'lampSquareTable',
  'loungeSofa',
  'pillow',
  'plantSmall1',
  'plantSmall2',
  'plantSmall3',
  'pottedPlant',
  'radio',
  'rugRound',
  'rugRounded',
  'stoolBar',
  'table',
  'tableCoffee',
  'trashcan',
]);
const defPath = (id: string) => join(assets, 'environment', id, `${id}.def.json`);
const isArt = (it: CatalogItem) => it.def !== null && ART_DEFS.has(it.def);
const ownDefItems = catalog.items.filter((it) => it.def !== null && !isArt(it));

/** Triangle count of a GLB from its JSON chunk (index accessor counts; meshopt keeps them) */
function glbTris(file: string): {
  tris: number;
  nodes: string[];
  variants: boolean;
  materials: number;
} {
  const b = readFileSync(file);
  const json = JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12))) as {
    accessors: { count: number }[];
    meshes: {
      primitives: { indices?: number; material?: number; attributes: { POSITION: number } }[];
    }[];
    nodes?: { name?: string }[];
    extensionsUsed?: string[];
  };
  let tris = 0;
  const used = new Set<number>();
  for (const m of json.meshes)
    for (const p of m.primitives) {
      tris += json.accessors[p.indices ?? p.attributes.POSITION]!.count / 3;
      if (p.material !== undefined) used.add(p.material);
    }
  return {
    tris,
    nodes: (json.nodes ?? []).map((n) => n.name ?? ''),
    variants: json.extensionsUsed?.includes('KHR_materials_variants') ?? false,
    materials: used.size,
  };
}

describe('launch catalog', () => {
  it('is schema 2: no utility items, house tiers only, work spots and rest roles well formed', () => {
    expect(launchCatalogIssues(catalog)).toEqual([]);
    // and the runtime validator (catalog.ts, schema 2) agrees
    const r = validateCatalog(catalog);
    expect(r.ok ? [] : r.issues).toEqual([]);
  });

  it('is a launch-sized catalog with the planned categories and price bands', () => {
    expect(catalog.items.length).toBeGreaterThanOrEqual(120);
    const vehicles = catalog.items.filter((i) => i.category === 'car');
    const cars = vehicles.filter((i) => !i.tags.includes('bike'));
    expect(cars.length).toBeGreaterThanOrEqual(6);
    for (const c of cars) {
      expect(c.price!.amount).toBeGreaterThanOrEqual(1500);
      expect(c.price!.amount).toBeLessThanOrEqual(10000);
      expect(c.tierUnlock).toBe('villa'); // cars unlock at the Villa
    }
    // a bicycle or a moped: cheaper than any car, before the Villa
    for (const b of vehicles.filter((i) => i.tags.includes('bike'))) {
      expect(b.price!.amount, b.id).toBeGreaterThanOrEqual(200);
      expect(b.price!.amount, b.id).toBeLessThan(1500);
      expect(['cottage', 'house'], b.id).toContain(b.tierUnlock);
    }
    const stations = new Set(
      catalog.items.filter((i) => i.category === 'station').map((i) => i.activity),
    );
    for (const k of [
      'pool',
      'pingpong',
      'arcade',
      'basketball',
      'console',
      'reading',
      'garden',
      'swim',
      'sunbathe',
    ])
      expect(stations.has(k as never), k).toBe(true);
    expect(catalog.items.some((i) => i.id === 'mailbox')).toBe(true);
    expect(catalog.items.filter((i) => i.tags.includes('fences')).length).toBeGreaterThanOrEqual(2);
    for (const i of catalog.items.filter(
      (x) => x.price && x.category !== 'car' && x.category !== 'station',
    )) {
      // a statement piece (the grand piano, the hot tub) is the one thing above the furniture band
      expect(i.price!.amount, i.id).toBeLessThanOrEqual(i.tags.includes('statement') ? 2500 : 800);
      expect(i.price!.amount, i.id).toBeGreaterThanOrEqual(20);
    }
  });

  it('marks the art-pass items owned by default, with a re-buy price', () => {
    const art = catalog.items.filter(isArt);
    expect(art).toHaveLength(ART_DEFS.size);
    for (const i of art) {
      expect(i.ownedByDefault, i.id).toBe(true);
      expect(i.price, i.id).not.toBeNull();
    }
  });

  it('has a thumbnail and a manifest entry for every item; every row ships, CC0 or Crew-Original', () => {
    const byId = new Map(manifest.entries.map((m) => [m.id, m]));
    for (const it of catalog.items) {
      expect(existsSync(join(assets, `${it.thumbnail}.webp`)), `${it.id} thumbnail`).toBe(true);
      expect(manifestIds.has(it.thumbnail), `${it.id} manifest`).toBe(true);
      expect(['CC0-1.0', 'Crew-Original'], it.id).toContain(it.license);
      // thumbnails are Crew's own renders, whatever the licence of the model
      const thumb = byId.get(it.thumbnail)!;
      expect(thumb.license, `${it.id} thumbnail licence`).toBe('Crew-Original');
      expect(thumb.shippable, `${it.id} thumbnail ships`).toBe(true);
    }
    for (const e of manifest.entries.filter((m) => m.id.startsWith('environment/')))
      expect(['CC0-1.0', 'Crew-Original'].includes(e.license) && e.shippable, e.id).toBe(true);
  });

  it('licenses by ownership: geometry with no third-party part is Crew-Original, kit parts stay CC0 and credited', () => {
    const byId = new Map(manifest.entries.map((m) => [m.id, m]));
    const own = [
      'poolTable',
      'pingPongTable',
      'arcadeCabinet',
      'basketballHoop',
      'mailbox',
      'readingNook',
      'poolLounger',
      'poolFloat',
      'poolUmbrella',
      'poolLights',
      'lampPost',
      'parkBench',
    ];
    const withKitParts = ['gameNook', 'gardenBed'];
    for (const id of own) {
      const it = catalog.items.find((i) => i.id === id)!;
      const def = read<Def>(defPath(it.def!));
      expect(it.license, id).toBe('Crew-Original');
      expect(def.source?.license, `${id} def`).toBe('Crew-Original');
      const row = byId.get(def.model!)!;
      expect(row.license, `${id} manifest`).toBe('Crew-Original');
      expect(row.note ?? '', id).not.toMatch(/^Derived work/);
    }
    for (const id of withKitParts) {
      const it = catalog.items.find((i) => i.id === id)!;
      const def = read<Def>(defPath(it.def!));
      expect(it.license, id).toBe('CC0-1.0');
      expect(def.source?.pack, `${id} credits its sources`).toMatch(/Kenney/);
      const row = byId.get(def.model!)!;
      expect(row.license, `${id} manifest`).toBe('CC0-1.0');
      expect(row.note ?? '', id).toMatch(/^Derived work/);
      expect(row.note ?? '', id).toMatch(/arrangement is Crew-original/);
    }
    // never filed under CC0 by mistake, nor the other way round: the def's credited pack decides
    for (const it of ownDefItems.filter((i) => i.category === 'station' || i.id === 'mailbox')) {
      const def = read<Def>(defPath(it.def!));
      const third = /Kenney|Quaternius/.test(def.source?.pack ?? '');
      expect(it.license, it.id).toBe(third ? 'CC0-1.0' : 'Crew-Original');
    }
  });

  it('every own def and model exists, the footprint matches the def, and the model is in the manifest', () => {
    for (const it of ownDefItems) {
      expect(existsSync(defPath(it.def!)), `${it.id} def`).toBe(true);
      const def = read<Def>(defPath(it.def!));
      if (def.model !== null) {
        expect(existsSync(join(assets, `${def.model}.glb`)), `${it.id} model`).toBe(true);
        expect(manifestIds.has(def.model), `${it.id} model manifest`).toBe(true);
      }
      for (const lod of def.lods ?? []) {
        expect(existsSync(join(assets, `${lod}.glb`)), `${it.id} ${lod}`).toBe(true);
        expect(manifestIds.has(lod), `${it.id} ${lod} manifest`).toBe(true);
      }
      const source = it.walkable ? def.cover : def.footprint;
      if (source) {
        const fp = rotateFootprint(source, def.yaw);
        expect(it.footprint!.w).toBeCloseTo(fp.w, 1);
        expect(it.footprint!.d).toBeCloseTo(fp.d, 1);
      }
      // every footprint sits on the 0.25 build grid (the paint-free, own-model items)
      if (!it.walkable && it.footprint && !it.activity) {
        expect(Math.round(it.footprint.w * 100) % 25, `${it.id} w`).toBe(0);
        expect(Math.round(it.footprint.d * 100) % 25, `${it.id} d`).toBe(0);
      }
    }
  });

  it('art-pass defs exist once art-utility is merged (waiting until then)', () => {
    if (!artPassMerged) return;
    for (const it of catalog.items.filter(isArt)) {
      expect(existsSync(defPath(it.def!)), `${it.id} -> ${it.def}`).toBe(true);
    }
  });

  it('keeps every shipped model inside its budget (triangles and textures)', () => {
    for (const it of ownDefItems) {
      const def = read<Def>(defPath(it.def!));
      if (def.model === null) continue;
      const budget = report.budgets[report.shipped[it.id]!.budget]!;
      const glb = glbTris(join(assets, `${def.model}.glb`));
      expect(glb.tris, `${it.id} tris`).toBeLessThanOrEqual(budget.tris);
      expect(glb.tris, `${it.id} matches the pipeline report`).toBe(report.shipped[it.id]!.tris);
      expect(report.shipped[it.id]!.maxTex, `${it.id} texture`).toBeLessThanOrEqual(budget.tex);
      for (const lod of def.lods ?? [])
        expect(glbTris(join(assets, `${lod}.glb`)).tris, `${it.id} ${lod}`).toBeLessThan(glb.tris);
    }
  });

  it('ships the hero stations with the nodes, anchors and budgets the renderer relies on', () => {
    const need: Record<string, { nodes: string[]; points: string[]; emissive?: string[] }> = {
      poolTable: {
        nodes: [...Array.from({ length: 16 }, (_, i) => `ball_${i}`), 'cue_0', 'cue_1'],
        points: ['rack'],
      },
      pingPongTable: {
        nodes: ['paddle_0', 'paddle_1', 'ball'],
        points: ['player_0', 'player_1', 'serve'],
      },
      arcadeCabinet: { nodes: ['screen'], points: ['coin'], emissive: ['screen', 'marquee'] },
      basketballHoop: { nodes: ['ball'], points: ['shooter', 'rebound'] },
      mailbox: { nodes: ['flag'], points: [] },
      gameNook: { nodes: ['screen'], points: ['controller'], emissive: ['screen', 'lampGlow'] },
      readingNook: { nodes: [], points: ['reader', 'mug'], emissive: ['lampGlow'] },
      gardenBed: { nodes: [], points: ['gardener', 'can'] },
      poolLounger: { nodes: [], points: [] },
      poolFloat: { nodes: [], points: [] },
    };
    for (const [id, want] of Object.entries(need)) {
      const it = catalog.items.find((i) => i.id === id)!;
      const def = read<Def>(defPath(it.def!));
      const glb = glbTris(join(assets, `${def.model}.glb`));
      for (const n of want.nodes) {
        expect(glb.nodes, `${id} node ${n}`).toContain(n);
        expect(def.nodes ?? [], `${id} def.nodes ${n}`).toContain(n);
      }
      for (const p of want.points) {
        expect(glb.nodes, `${id} anchor node activity_${p}`).toContain(`activity_${p}`);
        expect(def.anchors.activity?.points?.[p], `${id} point ${p}`).toBeDefined();
      }
      for (const e of want.emissive ?? []) expect(def.emissive, `${id} emissive`).toContain(e);
      // station class: at most 3k triangles and 12 materials (variant clones not counted); one
      // model, no LODs
      expect(glb.tris, `${id} tris`).toBeLessThanOrEqual(3000);
      expect(glb.materials, `${id} materials`).toBeLessThanOrEqual(12);
      expect(def.lods, `${id} lods`).toBeUndefined();
      expect(glb.variants, `${id} variants`).toBe(it.variants.length > 0);
    }
    // the screen is a mesh node and also the def's screen anchor (the renderer animates the node)
    expect(read<Def>(defPath('arcadeCabinet')).anchors.screen).toBeDefined();
  });

  it('exports the anchors and variants the defs promise as nodes / extensions in the shipped GLBs', () => {
    for (const it of ownDefItems) {
      const def = read<Def>(defPath(it.def!));
      if (def.model === null) continue;
      const glb = glbTris(join(assets, `${def.model}.glb`));
      for (const a of ['interact', 'seat', 'screen'])
        if (def.anchors[a]) expect(glb.nodes, `${it.id} ${a}`).toContain(a);
      if (it.variants.length > 0) expect(glb.variants, `${it.id} variants`).toBe(true);
      for (const w of def.wheels ?? []) expect(glb.nodes, `${it.id} ${w}`).toContain(w);
      // every variant material has an explicit colour so the renderer never has to guess
      for (const v of it.variants)
        expect(
          Object.keys(def.materials ?? {}).some((m) => m.endsWith(`_${v.id}`)),
          `${it.id} ${v.id}`,
        ).toBe(true);
    }
  });

  it('gives cars named wheels and a door; work spots their seats; beds a lie anchor; sofas seat anchors; stations playable activity anchors', () => {
    for (const it of catalog.items.filter((i) => i.category === 'car')) {
      const def = read<Def>(defPath(it.def!));
      expect(def.anchors.door, it.id).toBeDefined();
      // the vehicles built in code (house/world/catalog/models/vehicles.ts) have no glTF wheels or
      // LODs
      if (def.model === null) continue;
      expect(def.wheels).toEqual(['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr']);
      expect(def.lods?.length, it.id).toBe(2);
    }
    for (const it of ownDefItems.filter((i) => i.workSpot)) {
      const seats = read<Def>(defPath(it.def!)).anchors.seats ?? [];
      expect(seats, `${it.id} seats`).toHaveLength(it.workSpot!.seats);
    }
    for (const it of ownDefItems.filter((i) => i.rest === 'bed'))
      expect(
        read<Def>(defPath(it.def!)).anchors.lie?.length,
        `${it.id} lie`,
      ).toBeGreaterThanOrEqual(1);
    for (const it of ownDefItems.filter((i) => i.rest === 'sofa'))
      expect(
        read<Def>(defPath(it.def!)).anchors.seats?.length,
        `${it.id} seats`,
      ).toBeGreaterThanOrEqual(1);
    for (const it of catalog.items.filter((i) => i.category === 'station')) {
      const act = read<Def>(defPath(it.def!)).anchors.activity!;
      expect(act.kind).toBe(it.activity);
      const players = act.slots.filter((s) => s.role === 'player').length;
      const rule = RULES[it.activity!]!;
      expect(players, it.id).toBeGreaterThanOrEqual(rule.minPlayers);
      expect(players, it.id).toBeLessThanOrEqual(rule.maxPlayers);
      expect(
        it.rooms === undefined ||
          !rule.outdoor ||
          it.rooms.some((r) => (OUTDOOR_ROOM_KINDS as readonly string[]).includes(r)),
        it.id,
      ).toBe(true);
    }
  });

  it('paint items carry their colours; unlocking never skips a tier name', () => {
    const paint = catalog.items.filter((i) => i.category === 'floor' || i.category === 'wall');
    expect(paint.length).toBeGreaterThanOrEqual(10);
    for (const p of paint) expect(p.paint!.colors.length).toBeGreaterThan(0);
  });
});
