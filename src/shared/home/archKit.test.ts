import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

// These load and parse every shipped GLB; a busy full-suite run on Windows needs more than vitest's
// 5 s.
vi.setConfig({ testTimeout: 60_000 });

const root = resolve(import.meta.dirname, '../../..');
const assets = join(root, 'assets');
const kitDir = join(assets, 'architecture');
const read = <T>(p: string): T => JSON.parse(readFileSync(p, 'utf8')) as T;

interface Socket {
  id: string;
  kind: string;
  x: number;
  y: number;
  z: number;
}
interface Def {
  id: string;
  set: string;
  module: string;
  kind: string;
  class: 'module' | 'vertical' | 'pool' | 'facade' | 'large';
  model: string;
  lods?: string[];
  size: { w: number; h: number; d: number };
  bbox: { min: number[]; max: number[] };
  footprint: { w: number; d: number };
  grid: number;
  sockets: Socket[];
  anchors: Record<string, { x: number; y: number; z: number; yaw: number; virtual?: boolean }>;
  nodes?: string[];
  emissive?: string[];
  alpha?: Record<string, number>;
  materials: Record<string, string>;
  paint?: Record<string, string>;
  meta?: Record<string, unknown>;
  lists?: Record<string, { x: number; y: number; z: number }[]>;
  tris: number;
  budget: { class: string; tris: number; materials: number };
  source: { license: string };
}
interface Index {
  grid: number;
  floorToFloor: number;
  clearHeight: number;
  budgets: Record<string, { tris: number; materials: number }>;
  setTotalBudgets: Record<string, number>;
  sets: Record<string, { count: number; uniqueTris: number; modules: string[] }>;
  modules: Record<string, { tris: number; lods: number }>;
}

const index = read<Index>(join(kitDir, 'index.json'));
const manifest = read<{
  entries: { id: string; license: string; shippable: boolean; kind: string }[];
}>(join(assets, 'manifest.json'));
const manifestById = new Map(manifest.entries.map((e) => [e.id, e]));
const defs: Def[] = Object.keys(index.sets).flatMap((s) =>
  index.sets[s]!.modules.map((m) => read<Def>(join(kitDir, s, `${m}.def.json`))),
);
const byGid = new Map(defs.map((d) => [d.id, d]));
const get = (gid: string): Def => {
  const d = byGid.get(gid);
  if (!d) throw new Error(`the kit has no module ${gid}`);
  return d;
};

function glbInfo(file: string): {
  tris: number;
  nodes: string[];
  materials: number;
  alphaBlend: number;
} {
  const b = readFileSync(file);
  const json = JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12))) as {
    accessors: { count: number }[];
    meshes: { primitives: { indices?: number; attributes: { POSITION: number } }[] }[];
    nodes?: { name?: string }[];
    materials?: { alphaMode?: string }[];
  };
  let tris = 0;
  for (const m of json.meshes)
    for (const p of m.primitives)
      tris += json.accessors[p.indices ?? p.attributes.POSITION]!.count / 3;
  return {
    tris,
    nodes: (json.nodes ?? []).map((n) => n.name ?? ''),
    materials: (json.materials ?? []).length,
    alphaBlend: (json.materials ?? []).filter((m) => m.alphaMode === 'BLEND').length,
  };
}

describe('the architecture kit', () => {
  it('has the ten sets and an index that matches the files on disk', () => {
    for (const s of [
      'interior',
      'vertical',
      'pool',
      'cottage',
      'house',
      'villa',
      'street',
      'tower',
      'skyscraper',
      'night',
    ])
      expect(index.sets[s]?.count, s).toBeGreaterThan(0);
    expect(index.grid).toBe(0.25);
    expect(index.floorToFloor).toBe(3.2);
    expect(index.clearHeight).toBe(3.0);
    for (const [s, v] of Object.entries(index.sets)) {
      const onDisk = readdirSync(join(kitDir, s)).filter((f) => f.endsWith('.def.json'));
      expect(onDisk.length, s).toBe(v.count);
    }
    expect(new Set(defs.map((d) => d.id)).size).toBe(defs.length);
    expect(defs.length).toBeGreaterThanOrEqual(120);
  });

  it('every module has a GLB, a manifest row (Crew-Original, shippable), sockets and anchors', () => {
    for (const d of defs) {
      expect(d.model, d.id).toBe(`architecture/${d.id}`);
      expect(existsSync(join(assets, `${d.model}.glb`)), `${d.id} glb`).toBe(true);
      const row = manifestById.get(d.model);
      expect(row, `${d.id} manifest`).toBeDefined();
      expect(row!.license, d.id).toBe('Crew-Original');
      expect(row!.shippable, d.id).toBe(true);
      expect(row!.kind, d.id).toBe('model');
      expect(d.source.license, d.id).toBe('Crew-Original');
      expect(d.sockets.length, `${d.id} sockets`).toBeGreaterThan(0);
      expect(Object.keys(d.anchors).length, `${d.id} anchors`).toBeGreaterThan(0);
      const ids = new Set(d.sockets.map((s) => s.id));
      expect(ids.size, `${d.id} socket ids are unique`).toBe(d.sockets.length);
      for (const s of d.sockets)
        for (const v of [s.x, s.y, s.z]) expect(Number.isFinite(v), `${d.id}.${s.id}`).toBe(true);
      expect(d.grid).toBe(0.25);
    }
  });

  it('keeps every module inside its budget: triangles and materials per class, set totals, LODs below their parent', () => {
    for (const d of defs) {
      const info = glbInfo(join(assets, `${d.model}.glb`));
      const b = index.budgets[d.class]!;
      expect(info.tris, `${d.id} tris`).toBe(d.tris);
      expect(info.tris, `${d.id} tris`).toBeLessThanOrEqual(b.tris);
      expect(info.materials, `${d.id} materials`).toBeLessThanOrEqual(b.materials);
      expect(Object.keys(d.materials).length, `${d.id} def materials`).toBeLessThanOrEqual(
        b.materials,
      );
      for (const lod of d.lods ?? []) {
        expect(existsSync(join(assets, `${lod}.glb`)), `${d.id} ${lod}`).toBe(true);
        expect(manifestById.get(lod)?.license, `${d.id} ${lod} manifest`).toBe('Crew-Original');
        expect(glbInfo(join(assets, `${lod}.glb`)).tris, `${d.id} ${lod}`).toBeLessThan(info.tris);
      }
      // facade and large modules above 400 triangles ship LOD1 and LOD2
      if ((d.class === 'facade' || d.class === 'large') && info.tris > 400)
        expect(d.lods?.length, `${d.id} LODs`).toBe(2);
    }
    for (const [s, cap] of Object.entries(index.setTotalBudgets)) {
      if (index.sets[s])
        expect(index.sets[s]!.uniqueTris, `${s} unique triangles`).toBeLessThanOrEqual(cap);
    }
    expect(index.sets.pool!.uniqueTris).toBeLessThanOrEqual(6000);
  });

  it('exports every non-virtual anchor and node as a node of the GLB; emissive and alpha materials are declared', () => {
    for (const d of defs) {
      const names = glbInfo(join(assets, `${d.model}.glb`)).nodes;
      for (const [a, v] of Object.entries(d.anchors))
        if (!v.virtual) expect(names, `${d.id} anchor ${a}`).toContain(a);
      for (const n of d.nodes ?? []) expect(names, `${d.id} node ${n}`).toContain(n);
      for (const m of d.emissive ?? [])
        expect(Object.keys(d.materials), `${d.id} emissive ${m}`).toContain(m);
      for (const m of Object.keys(d.alpha ?? {})) {
        expect(d.alpha![m]!, `${d.id} alpha ${m}`).toBeLessThan(1);
        expect(glbInfo(join(assets, `${d.model}.glb`)).alphaBlend, `${d.id} blend`).toBeGreaterThan(
          0,
        );
      }
      for (const m of Object.keys(d.paint ?? {}))
        expect(Object.keys(d.materials), `${d.id} paint ${m}`).toContain(m);
    }
  });
});

describe('module dimensions match A3 (moduleTable.ts)', () => {
  const WALL: Record<string, number> = { wall025: 0.25, wall05: 0.5, wall1: 1, wall2: 2 };
  const OPENING: Record<string, { width: number; clear?: number; sill: number; head: number }> = {
    d100: { width: 1, clear: 0.9, sill: 0, head: 2.1 },
    d200: { width: 2, clear: 1.9, sill: 0, head: 2.1 },
    a100: { width: 1, clear: 1, sill: 0, head: 2.2 },
    a200: { width: 2, clear: 2, sill: 0, head: 2.6 },
    g300: { width: 3, clear: 3, sill: 0, head: 2.4 },
    w100: { width: 1, sill: 0.9, head: 2.2 },
    w150: { width: 1.5, sill: 0.9, head: 2.2 },
    w200: { width: 2, sill: 0.9, head: 2.2 },
    w300: { width: 3, sill: 0.9, head: 2.2 },
    f200: { width: 2, sill: 0, head: 2.6 },
    f300: { width: 3, sill: 0, head: 2.6 },
  };

  it('plain wall modules are 0.25 / 0.5 / 1 / 2 m long, 3.0 m clear, on a 0.15 core', () => {
    for (const set of ['interior', 'cottage', 'house', 'villa', 'tower', 'skyscraper'])
      for (const [id, len] of Object.entries(WALL)) {
        const d = get(`${set}/${id}`);
        expect(d.kind).toBe('wall');
        expect(d.size.w, `${d.id} length`).toBeCloseTo(len, 1);
        expect(d.size.h, `${d.id} height`).toBeCloseTo(3.0, 1);
        // thickness: the 0.15 core plus trims and a facade layer of at most 0.25 outward
        expect(d.size.d, `${d.id} depth`).toBeGreaterThanOrEqual(0.15);
        expect(d.size.d, `${d.id} depth`).toBeLessThanOrEqual(0.15 + 0.25 + 0.06);
        // origin on the wall line, bottom-centre: x symmetric, y from 0, the room side is +z
        expect(d.bbox.min[1]!, d.id).toBeCloseTo(0, 2);
        expect(d.bbox.min[0]! + d.bbox.max[0]!, `${d.id} centred`).toBeCloseTo(0, 2);
        expect(
          d.sockets.map((s) => s.id),
          d.id,
        ).toEqual(expect.arrayContaining(['end-', 'end+']));
      }
  });

  it('door, arch, garage and window modules are 1 / 1.5 / 2 / 3 m wide with the table clear widths and sills', () => {
    const where: Record<string, string[]> = {
      d100: ['interior', 'cottage', 'house', 'villa', 'tower', 'skyscraper'],
      d200: ['interior', 'cottage', 'house', 'villa', 'tower', 'skyscraper'],
      a100: ['interior'],
      a200: ['interior'],
      g300: ['villa'],
      w100: ['interior', 'cottage', 'house', 'villa', 'tower', 'skyscraper'],
      w150: ['cottage', 'house', 'villa', 'tower', 'skyscraper'],
      w200: ['interior', 'cottage', 'house', 'villa', 'tower', 'skyscraper'],
      w300: ['cottage', 'house', 'villa', 'tower', 'skyscraper'],
      f200: ['villa', 'skyscraper'],
      f300: ['villa', 'skyscraper'],
    };
    for (const [id, sets] of Object.entries(where))
      for (const set of sets) {
        const d = get(`${set}/${id}`);
        const o = OPENING[id]!;
        expect(d.size.w, `${d.id} width`).toBeCloseTo(o.width, 1);
        expect(d.size.h, `${d.id} height`).toBeGreaterThanOrEqual(3.0 - 0.02);
        const op = d.meta?.opening as { w: number; h: number; sill?: number } | undefined;
        expect(op, `${d.id} opening`).toBeDefined();
        if (o.clear !== undefined) expect(op!.w, `${d.id} clear`).toBeCloseTo(o.clear, 2);
        expect(
          (op!.sill ?? 0) + (id[0] === 'w' || id[0] === 'f' ? op!.h : op!.h),
          `${d.id} head`,
        ).toBeCloseTo(o.head, 1);
        expect(op!.sill ?? 0, `${d.id} sill`).toBeCloseTo(o.sill, 2);
      }
  });

  it('every tier facade has what the wall-run fitter asks for: walls, corners, openings, and the interior set its doors and arches', () => {
    for (const set of ['cottage', 'house', 'villa', 'tower', 'skyscraper']) {
      for (const id of [
        'wall2',
        'wall1',
        'wall05',
        'wall025',
        'cornerOuter',
        'cornerInner',
        'd100',
        'd200',
        'w100',
        'w150',
        'w200',
        'w300',
      ])
        expect(byGid.has(`${set}/${id}`), `${set}/${id}`).toBe(true);
    }
    for (const id of [
      'wall2',
      'wall1',
      'wall05',
      'wall025',
      'd100',
      'd200',
      'a100',
      'a200',
      'w100',
      'w200',
      'dl100',
      'dl200',
      'half100',
      'half200',
      'rail100',
      'rail200',
      'cornerL',
      'tee',
      'end',
    ])
      expect(byGid.has(`interior/${id}`), id).toBe(true);
    // the interior set has floor tiles in three finishes and four sizes, plus slabs
    for (const f of ['fWood', 'fTile', 'fCarpet'])
      for (const s of ['2', '1', '05', '025'])
        expect(byGid.has(`interior/${f}${s}`), `${f}${s}`).toBe(true);
    for (const s of ['200', '100', '050', '025'])
      expect(byGid.has(`interior/slab${s}`), `slab${s}`).toBe(true);
    // door leaves carry hinge nodes
    expect(get('interior/dl100').nodes).toContain('leaf');
    expect(get('interior/dl200').nodes).toEqual(expect.arrayContaining(['leaf_l', 'leaf_r']));
    expect(get('cottage/doorFront').nodes).toContain('leaf');
    expect(get('house/doorFront').nodes).toContain('leaf');
    expect(get('villa/g300').nodes).toContain('door');
  });

  it('floor tiles are 2 / 1 / 0.5 / 0.25 m squares with a 0.2 m slab under y = 0', () => {
    for (const [s, len] of [
      ['2', 2],
      ['1', 1],
      ['05', 0.5],
      ['025', 0.25],
    ] as const)
      for (const f of ['fWood', 'fTile', 'fCarpet']) {
        const d = get(`interior/${f}${s}`);
        expect(d.size.w, d.id).toBeCloseTo(len, 2);
        expect(d.size.d, d.id).toBeCloseTo(len, 2);
        expect(d.bbox.min[1]!, `${d.id} slab depth`).toBeCloseTo(-0.2, 2);
        expect(d.bbox.max[1]!, `${d.id} floor surface`).toBeCloseTo(0, 2);
        expect(d.paint, d.id).toHaveProperty('floorA');
      }
  });
});

describe('vertical modules, pool, facades and street', () => {
  it('stairs: 16 risers of 0.2 m, 1.25 m wide, 4.25 m long, a 17-point walker path, entries on both levels; the L and U stairs and the elevator', () => {
    const s = get('vertical/stairStraight');
    const ramp = (
      s.meta!.ramp as { from: { y: number; z: number }; to: { y: number; z: number }; w: number }[]
    )[0]!;
    expect(ramp.w).toBe(1.25);
    expect(ramp.from.z - ramp.to.z).toBeCloseTo(4.25, 2);
    expect(ramp.to.y - ramp.from.y).toBeCloseTo(3.2, 2);
    expect(s.lists!.path).toHaveLength(17);
    expect(s.lists!.path![0]!.y).toBeCloseTo(0, 3);
    expect(s.lists!.path![16]!.y).toBeCloseTo(3.2, 3);
    expect(s.sockets.map((k) => k.id)).toEqual(
      expect.arrayContaining(['entry_bottom', 'entry_top', 'void']),
    );
    expect(s.class).toBe('vertical');
    // (the newels at the floors stand on the footprint's edge line, half outside it)
    expect(s.size.w).toBeLessThan(1.25 + 0.18);
    const u = get('vertical/stairU');
    expect(u.size.w).toBeGreaterThanOrEqual(2.75);
    expect(u.size.w).toBeLessThan(2.75 + 0.2);
    expect(u.size.d).toBeGreaterThanOrEqual(3.0);
    expect(u.size.d).toBeLessThan(3.0 + 0.4);
    const l = get('vertical/stairL');
    // (the stairs that turn walk round the newel on their landing: the path has the landing's
    // middle too)
    expect(l.lists!.path!.length).toBeGreaterThanOrEqual(17);
    expect(l.lists!.path!.at(-1)!.y).toBeCloseTo(3.2, 3);
    const e = get('vertical/elevator');
    expect(e.nodes).toEqual(
      expect.arrayContaining(['cab', 'cab_door_l', 'cab_door_r', 'door_l', 'door_r']),
    );
    expect(e.size.w).toBeLessThan(2.0 + 0.15);
    expect(e.size.h).toBeCloseTo(3.2, 2);
    expect(e.sockets.map((k) => k.id)).toEqual(expect.arrayContaining(['door', 'above', 'below']));
  });

  it('pool: 1 m cells 1.4 m deep with a 0.25 coping, a separate water mesh with its own material, steps, a ladder, decks', () => {
    for (const id of [
      'basinFloor',
      'basinEdge',
      'basinCorner',
      'basinSteps',
      'water',
      'ladder',
      'deck200',
      'deck100',
      'deck050',
      'deck025',
    ])
      expect(byGid.has(`pool/${id}`), id).toBe(true);
    const edge = get('pool/basinEdge');
    expect(edge.bbox.min[1]!).toBeCloseTo(-1.4, 2);
    expect(edge.size.w).toBeCloseTo(1, 2);
    expect(edge.bbox.max[2]! - edge.bbox.min[2]!, 'a cell plus the 0.25 coping').toBeCloseTo(
      1.25,
      1,
    );
    expect(edge.meta!.pool).toMatchObject({ depth: 1.4, coping: 0.25, cell: 1 });
    expect(get('pool/basinSteps').size.w).toBeCloseTo(2, 2);
    const water = get('pool/water');
    expect(water.nodes).toContain('water');
    expect(water.alpha).toHaveProperty('water');
    expect(Object.keys(water.materials)).toEqual(['water']);
    // swim anchors on the water cells, a perch on the coping, the ladder's climb point
    expect(get('pool/basinFloor').anchors.swim_a).toBeDefined();
    expect(get('pool/basinEdge').anchors.perch).toBeDefined();
    expect(get('pool/ladder').anchors.climb).toBeDefined();
    expect(index.sets.pool!.uniqueTris).toBeLessThanOrEqual(6000);
  });

  it('facades: Cottage has siding, a pitched roof with gable ends, porch, chimney and flower boxes; Villa has stucco, a flat roof, glass, a garage door', () => {
    for (const id of [
      'roofBay10',
      'gableEnd10',
      'chimney',
      'porchFloor200',
      'porchPost',
      'porchRail200',
      'porchSteps200',
      'porchRoof200',
      'flowerBox150',
      'shutters150',
      'plinth200',
      'doorFront',
    ])
      expect(byGid.has(`cottage/${id}`), id).toBe(true);
    for (const id of [
      'parapet200',
      'parapetCorner',
      'roofTile200',
      'roofDeck200',
      'glassRail200',
      'screen200',
      'canopy200',
      'doorModern',
      'f300',
      'g300',
    ])
      expect(byGid.has(`villa/${id}`), id).toBe(true);
    for (const s of [6, 8, 10, 12, 14]) {
      const bay = get(`cottage/roofBay${s}`);
      expect(bay.size.w, `roofBay${s}`).toBeCloseTo(2, 2);
      expect(bay.meta!.roof).toMatchObject({ span: s, pitchDeg: 32 });
      expect(bay.size.d).toBeGreaterThan(s);
      expect(byGid.has(`cottage/gableEnd${s}`)).toBe(true);
    }
    // night emissives: windows glow, lamps glow
    for (const id of [
      'cottage/w150',
      'cottage/doorFront',
      'villa/f300',
      'villa/w200',
      'street/lampPost',
      'vertical/elevator',
    ])
      expect(get(id).emissive?.length, id).toBeGreaterThan(0);
    // paint slots on every wall module's interior face
    expect(get('cottage/wall2').paint).toHaveProperty('wallA');
    expect(get('villa/wall2').paint).toHaveProperty('wainA');
    // the facade total stays under 40k unique triangles
    expect(index.sets.cottage!.uniqueTris).toBeLessThanOrEqual(40000);
    expect(index.sets.villa!.uniqueTris).toBeLessThanOrEqual(40000);
  });

  it('tower and skyscraper (C3b): brick and steel windows with ledges for the setbacks; a curtain wall with a lit crown and a lobby canopy', () => {
    for (const id of [
      'ledge200',
      'ledge100',
      'parapet200',
      'parapetCorner',
      'roofTile200',
      'roofDeck200',
      'glassRail200',
      'plinth200',
    ])
      expect(byGid.has(`tower/${id}`), `tower/${id}`).toBe(true);
    for (const id of [
      'ledge200',
      'parapet200',
      'parapetCorner',
      'canopyLobby200',
      'roofDeck200',
      'glassRail100',
      'plinth100',
    ])
      expect(byGid.has(`skyscraper/${id}`), `skyscraper/${id}`).toBe(true);
    expect(get('skyscraper/wall2').emissive).toContain('glass');
    expect(get('skyscraper/parapet200').emissive).toContain('glow');
    expect(get('tower/w150').emissive).toContain('glass');
    expect(index.sets.tower!.uniqueTris).toBeLessThanOrEqual(40000);
    expect(index.sets.skyscraper!.uniqueTris).toBeLessThanOrEqual(40000);
  });

  it('street: cul-de-sac ring and island, curbs, sidewalk, driveway, fence, gate, hedge, an emissive lamp and the lot sign', () => {
    for (const id of [
      'roadStraight4',
      'roadArc15',
      'islandDisc',
      'curb2',
      'curbArc15',
      'curbRamp3',
      'sidewalk200',
      'driveway3',
      'fence200',
      'fenceGate100',
      'hedge200',
      'lampPost',
      'lotSign',
    ])
      expect(byGid.has(`street/${id}`), id).toBe(true);
    expect(get('street/roadStraight4').size.w).toBeCloseTo(8, 2);
    expect(get('street/roadArc15').meta!.street).toMatchObject({
      innerRadius: 14,
      outerRadius: 22,
      segments: 24,
    });
    expect(get('street/islandDisc').meta!.street).toMatchObject({ radius: 14 });
    expect(get('street/lampPost').anchors.light).toBeDefined();
    expect(get('street/fenceGate100').nodes).toContain('gate');
    expect(get('street/lotSign').meta!.states).toEqual(['available', 'invite']);
  });
});

describe('the art pass (docs/HOUSE_ART_REVIEW.md)', () => {
  it('the Family House has its own facade set: lap siding walls, double-hung windows, a bay, a porch, hip roof pieces, dormer, chimney', () => {
    for (const id of [
      'bay300',
      'porchFloor200',
      'porchPost',
      'porchRoof200',
      'porchSteps200',
      'dormer120',
      'chimney',
      'shutters150',
      'flowerBox150',
      'plinth200',
    ])
      expect(byGid.has(`house/${id}`), id).toBe(true);
    for (const s of [6, 8, 10, 12, 14]) {
      expect(byGid.has(`house/hipEnd${s}`), `hipEnd${s}`).toBe(true);
      expect(byGid.has(`house/hipRidge${s}`), `hipRidge${s}`).toBe(true);
    }
    expect(get('house/chimney').meta?.plant).toBeDefined();
    expect(get('house/w150').emissive).toContain('glass');
    expect(index.sets.house!.uniqueTris).toBeLessThanOrEqual(40000);
  });

  it('the interior dressing kit: curtains for every window width, pendants, a nameplate with an accent slot, a lamp pool', () => {
    for (const id of [
      'curtain100',
      'curtain150',
      'curtain200',
      'curtain300',
      'curtainF200',
      'curtainF300',
      'pendant',
      'pendantGlobe',
      'nameplate',
      'lampPool',
    ])
      expect(byGid.has(`interior/${id}`), id).toBe(true);
    expect(get('interior/pendant').anchors.light).toBeDefined();
    expect(get('interior/pendant').emissive?.length).toBeGreaterThan(0);
    expect(get('interior/lampPool').emissive?.length).toBeGreaterThan(0);
  });

  it('the night kit: four window masks (emissive, scaled to the opening), a lantern, a sconce, string lights and a light pool', () => {
    for (const id of ['maskLit', 'maskCurtain', 'maskPlant', 'maskBlind']) {
      const d = get(`night/${id}`);
      expect(d.emissive?.length, id).toBeGreaterThan(0);
      expect((d.meta as { mask?: boolean }).mask, id).toBe(true);
    }
    for (const id of ['lanternPorch', 'sconce', 'stringLights4', 'stringLights2', 'lightPool'])
      expect(byGid.has(`night/${id}`), id).toBe(true);
    expect(get('night/lanternPorch').emissive?.length).toBeGreaterThan(0);
  });

  it('the ground and the street dressing: painted lawn tiles, edge strips, blob shadows, crosswalk, planters, bus stop, empty-lot set', () => {
    for (const id of [
      'lawn8a',
      'lawn8b',
      'lawn8c',
      'edgeStrip200',
      'blobAO',
      'wildflowerPatch',
      'roadCrosswalk8',
      'treeGrate',
      'busStop',
      'hydrant',
      'bikeRack',
      'postBox',
      'islandFountain',
      'inviteSign',
      'surveyStake',
      'gardenPlot',
      'picnicTable',
    ])
      expect(byGid.has(`street/${id}`), id).toBe(true);
    expect(get('street/inviteSign').emissive?.length).toBeGreaterThan(0);
  });

  it('the Tower and Skyscraper have their podium, crown and roof pieces; the Villa its roof gear', () => {
    for (const id of [
      'podium200',
      'podiumW150',
      'portal200',
      'shopfront400',
      'cornice200',
      'fireEscapeA',
      'waterTower',
      'bulkhead',
      'hotTub',
      'greenhouse',
    ])
      expect(byGid.has(`tower/${id}`), id).toBe(true);
    for (const id of [
      'balcony200',
      'terrace200',
      'marquee',
      'antenna',
      'crownGarden',
      'lobbyPortal',
    ])
      expect(byGid.has(`skyscraper/${id}`), id).toBe(true);
    for (const id of [
      'skylight',
      'solarArray',
      'acUnit',
      'roofHatch',
      'pergola',
      'briseF300',
      'planterWall200',
    ])
      expect(byGid.has(`villa/${id}`), id).toBe(true);
    expect(get('skyscraper/marquee').emissive?.length).toBeGreaterThan(0);
    expect(get('skyscraper/antenna').emissive?.length).toBeGreaterThan(0);
  });
});

describe.skip('visual proof', () => {
  it('the contact sheet and the assembled houses are in docs/screenshots/house', () => {
    for (const f of [
      'kit-contact-sheet.png',
      'cottage-exterior.png',
      'cottage-cutaway.png',
      'villa-exterior.png',
      'villa-cutaway.png',
    ])
      expect(existsSync(join(root, 'docs/screenshots/house', f)), f).toBe(true);
    for (const s of Object.keys(index.sets))
      expect(existsSync(join(root, 'docs/screenshots/house/kit', `${s}.png`)), `${s} sheet`).toBe(
        true,
      );
  });
});
