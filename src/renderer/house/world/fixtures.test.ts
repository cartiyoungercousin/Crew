// Lamps on walls and on hooks hang from what holds them

import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import shipped from '../../../../assets/catalog/catalog.json';
import { roomsOf, type Blueprint } from '@shared/home/blueprint';
import { seatsOf, type CatalogItem } from '@shared/home/catalog';
import { loadBlueprints } from '@shared/home/blueprints';
import { degToYaw } from '@shared/home/geometry';
import type { HomeLayout, PlacedItem } from '@shared/home/layout';
import { kitTris } from './kitTris.testutil';
import { buildPlan, type HousePlan, type PlacedModule } from './plan';

const root = resolve(import.meta.dirname, '../../../..');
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

const planOf = (tier: 'cottage' | 'villa' | 'tower' | 'skyscraper'): HousePlan => {
  const bp = bps[tier] as Blueprint;
  return buildPlan({ blueprint: bp, layout: layoutOf(bp), catalog: lookup });
};

/** The dominant outward vertical face of a facade module at lamp height (|z| in its frame */
async function outerFace(key: string): Promise<number> {
  const t = await kitTris(key);
  if (!t) throw new Error(`no GLB for ${key}`);
  const counts = new Map<number, number>();
  for (let o = 0; o + 8 < t.v.length; o += 9) {
    const z0 = t.v[o + 2] as number;
    if (z0 >= 0) continue;
    if (
      Math.abs((t.v[o + 5] as number) - z0) > 1e-4 ||
      Math.abs((t.v[o + 8] as number) - z0) > 1e-4
    )
      continue;
    const ys = [t.v[o + 1] as number, t.v[o + 4] as number, t.v[o + 7] as number];
    if (Math.min(...ys) < 1.4 || Math.max(...ys) > 2.5) continue;
    const k = Math.round(-z0 * 1000) / 1000;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0];
  if (!best) throw new Error(`no outward face at lamp height on ${key}`);
  return best[0];
}

// The unit vector a module placed with this yaw faces along (its +z).
const outward = (yawDeg: number): [number, number] => [
  Math.sin((yawDeg * Math.PI) / 180),
  Math.cos((yawDeg * Math.PI) / 180),
];

const nearest = (list: PlacedModule[], at: PlacedModule): PlacedModule =>
  list.reduce((a, b) =>
    Math.hypot(a.x - at.x, a.z - at.z) < Math.hypot(b.x - at.x, b.z - at.z) ? a : b,
  );

describe('lamps on walls and hooks hang from what holds them', () => {
  it('the Villa garage sconces: the plate is within 2 cm of the stucco face', async () => {
    const plan = planOf('villa');
    const doors = plan.modules.filter((m) => m.id === 'g300' && m.level === 0);
    const sconces = plan.modules.filter((m) => m.key === 'night/sconce');
    expect(doors.length).toBeGreaterThan(0);
    expect(sconces.length).toBeGreaterThan(0);
    const face = await outerFace('villa/wall2');
    for (const s of sconces) {
      const d = nearest(doors, s);
      const [ox, oz] = outward(s.yaw);
      const offset = (s.x - d.x) * ox + (s.z - d.z) * oz;
      expect(Math.abs(offset - face), `sconce at ${s.x},${s.z}`).toBeLessThanOrEqual(0.02);
    }
  });

  it('the Skyscraper lobby sconces: the wall socket is on the pier infill face', async () => {
    const plan = planOf('skyscraper');
    expect(plan.modules.filter((m) => m.key === 'skyscraper/sconce').length).toBeGreaterThan(0);
    const def = JSON.parse(
      readFileSync(join(root, 'assets', 'architecture', 'skyscraper', 'sconce.def.json'), 'utf8'),
    ) as { sockets: { id: string; z: number }[] };
    const socket = def.sockets.find((s) => s.id === 'wall') as { z: number };
    expect(
      Math.abs(Math.abs(socket.z) - (await outerFace('skyscraper/wall2'))),
    ).toBeLessThanOrEqual(0.02);
  });

  it('the Tower door lanterns: the plate is within 2 cm of the podium face', async () => {
    const plan = planOf('tower');
    const portals = plan.modules.filter((m) => m.id === 'portal200');
    const lanterns = plan.modules.filter((m) => m.key === 'night/lanternPorch');
    expect(lanterns.length).toBe(2);
    const face = await outerFace('tower/podiumW200');
    for (const l of lanterns) {
      const p = nearest(portals, l);
      const [ox, oz] = outward(l.yaw);
      const offset = (l.x - p.x) * ox + (l.z - p.z) * oz;
      expect(Math.abs(offset - face), `lantern at ${l.x},${l.z}`).toBeLessThanOrEqual(0.02);
    }
  });

  it('the Cottage porch lantern hangs on the porch roof`s own lantern socket', () => {
    const plan = planOf('cottage');
    const lantern = plan.modules.find((m) => m.key === 'cottage/porchLantern') as PlacedModule;
    expect(lantern).toBeDefined();
    const roofs = plan.modules.filter((m) => /^cottage\/porchRoof/.test(m.key ?? ''));
    const hooked = roofs.some((r) => {
      const def = JSON.parse(
        readFileSync(join(root, 'assets', 'architecture', `${r.key}.def.json`), 'utf8'),
      ) as { sockets: { id: string; x: number; y: number; z: number }[] };
      const s = def.sockets.find((q) => q.id === 'lantern');
      if (!s) return false;
      const rad = degToYaw(r.yaw);
      const dx = lantern.x - r.x;
      const dz = lantern.z - r.z;
      const lx = dx * Math.cos(rad) - dz * Math.sin(rad);
      const lz = dx * Math.sin(rad) + dz * Math.cos(rad);
      return (
        Math.abs(lx) <= 1.1 && Math.abs(lz - s.z) <= 0.02 && Math.abs(r.y + s.y - lantern.y) <= 0.02
      );
    });
    expect(hooked).toBe(true);
  });
});
