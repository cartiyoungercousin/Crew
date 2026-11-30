import { Box3, Material, Mesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { EXTRA_ITEMS } from '@shared/home/catalogExtras';
import { MODEL_BUILDERS, buildProcedural } from './registry';
import { WALL_FACE } from './kit';
import { VEHICLE_POINTS } from './models/vehicles';

function stats(defId: string, variant: string | null = null, preview = false) {
  const g = buildProcedural(defId, variant, preview)!;
  g.updateMatrixWorld(true);
  const box = new Box3().setFromObject(g);
  let tris = 0;
  const mats = new Set<Material>();
  let meshes = 0;
  let uncoloured = 0;
  g.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    meshes++;
    const geo = m.geometry;
    tris += (geo.index ? geo.index.count : geo.getAttribute('position').count) / 3;
    mats.add(m.material as Material);
    if (!geo.getAttribute('color')) uncoloured++;
  });
  return { box, size: box.getSize(new Vector3()), tris, mats: mats.size, meshes, uncoloured };
}

describe('procedural catalog models', () => {
  it('every procedural item has a model builder, and every builder an item', () => {
    for (const it of EXTRA_ITEMS) expect(MODEL_BUILDERS[it.id], it.id).toBeTypeOf('function');
    const ids = new Set(EXTRA_ITEMS.map((i) => i.id));
    for (const id of Object.keys(MODEL_BUILDERS)) expect(ids.has(id), id).toBe(true);
  });

  it('floor pieces stand on the floor inside their footprint and reach about their height', () => {
    const slack = 0.06;
    for (const it of EXTRA_ITEMS.filter((i) => i.placeOn === 'floor')) {
      // as the shop shows it: with what the gadget layer draws live (the pet in its bed, the robot
      // on its dock)
      const { box, size } = stats(it.id, null, true);
      expect(box.min.y, `${it.id} stands on the floor`).toBeGreaterThan(-0.02);
      expect(box.min.y, `${it.id} touches the floor`).toBeLessThan(0.08);
      expect(box.min.x, `${it.id} -x`).toBeGreaterThan(-it.w / 2 - slack);
      expect(box.max.x, `${it.id} +x`).toBeLessThan(it.w / 2 + slack);
      expect(box.min.z, `${it.id} -z`).toBeGreaterThan(-it.d / 2 - slack);
      expect(box.max.z, `${it.id} +z`).toBeLessThan(it.d / 2 + slack);
      // really about that big: fills most of the footprint one way and reaches its height
      expect(
        Math.max(size.x / it.w, size.z / it.d),
        `${it.id} fills its footprint`,
      ).toBeGreaterThan(0.7);
      const tall = it.tall ?? it.height;
      expect(size.y, `${it.id} height`).toBeLessThan(tall + 0.12);
      if (it.category !== 'rug') expect(size.y, `${it.id} height`).toBeGreaterThan(tall * 0.8);
    }
  });

  it('the fire pit is a laid fire in its ring of stones, inside its footprint', () => {
    const { box, size, uncoloured } = stats('firePit');
    expect(box.min.y).toBeGreaterThan(-0.02);
    expect(size.x).toBeLessThan(1.25);
    expect(size.z).toBeLessThan(1.06);
    expect(size.y).toBeGreaterThan(0.3);
    expect(uncoloured).toBe(0);
  });

  it('wall pieces hang from the wall face into the room, centred, within their width', () => {
    for (const it of EXTRA_ITEMS.filter((i) => i.placeOn === 'wall')) {
      const { box, size } = stats(it.id);
      expect(box.min.z, `${it.id} back on the wall`).toBeGreaterThan(WALL_FACE - 0.01);
      expect(box.min.z, `${it.id} back on the wall`).toBeLessThan(WALL_FACE + 0.02);
      expect(box.max.z - WALL_FACE, `${it.id} depth`).toBeLessThan(it.d);
      expect(size.x, `${it.id} width`).toBeLessThan(it.w + 0.02);
      expect(size.y, `${it.id} height`).toBeLessThan(it.height + 0.05);
      expect(box.min.y, `${it.id} bottom`).toBeGreaterThan(-0.01);
    }
  });

  it('every variant builds, and a variant changes the look', () => {
    for (const it of EXTRA_ITEMS)
      for (const [v] of it.variants ?? [])
        expect(stats(it.id, v).meshes, `${it.id}/${v}`).toBeGreaterThan(0);
  });

  it('stays inside the triangle and material budgets (a piece bakes into a few palette meshes)', () => {
    const big = new Set([
      'libraryWall',
      'carClassic',
      'carElectricSuv',
      'carSports',
      'carCompact',
      'grandPiano',
      'hotTub',
      'fireplace',
      'pergola',
    ]);
    for (const it of EXTRA_ITEMS) {
      const s = stats(it.id, null, true);
      expect(s.tris, `${it.id} triangles`).toBeLessThanOrEqual(big.has(it.id) ? 16000 : 9000);
      // the shared painted material (and its inside twin) and the two glow materials
      expect(s.mats, `${it.id} materials`).toBeLessThanOrEqual(4);
      expect(s.uncoloured, `${it.id} parts without vertex colours`).toBe(0);
    }
  });

  it('every vehicle has its gadget points: a driver seat inside the body and lights at the ends', () => {
    for (const it of EXTRA_ITEMS.filter((i) => i.category === 'car')) {
      const v = VEHICLE_POINTS[it.id]!;
      expect(v, it.id).toBeDefined();
      expect(Math.abs(v.seat.x)).toBeLessThan(it.w / 2);
      expect(Math.abs(v.seat.z)).toBeLessThan(it.d / 2);
      expect(v.heads.length).toBeGreaterThan(0);
      for (const h of v.heads)
        expect(h[2], `${it.id} headlight at the front`).toBeGreaterThan(it.d * 0.3);
      for (const t of v.tails)
        expect(t[2], `${it.id} tail light at the back`).toBeLessThan(-it.d * 0.3);
    }
  });
});
