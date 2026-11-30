// The bought cars (the user

import {
  BoxGeometry,
  BufferAttribute,
  Color,
  Mesh,
  MeshStandardMaterial,
  Texture,
  type BufferGeometry,
  type Material,
  MeshToonMaterial,
  Vector3,
} from 'three';
import { describe, expect, it } from 'vitest';
import shipped from '../../../../../assets/catalog/catalog.json';
import { TIER_IDS, drivewaysOf, type Blueprint, type TierId } from '@shared/home/blueprint';
import { seatsOf, type CatalogItem } from '@shared/home/catalog';
import { EXTRA_BY_ID } from '@shared/home/catalogExtras';
import { loadBlueprints } from '@shared/home/blueprints';
import { rectContains, rectsOverlap } from '@shared/home/geometry';
import { itemFootprint, type PlacedItem } from '@shared/home/layout';
import { placementContextFor } from '@shared/home/migrate';
import { findPlacement } from '@shared/home/placement';
import { FURNITURE_DEFS } from '../../../office/scene/furnitureDefs';
import { toonify } from '../../../office/scene/style/toon';
import { PAL } from './kit';
import { buildProcedural } from './registry';

const items = shipped.items as unknown as CatalogItem[];
const byId = new Map(items.map((i) => [i.id, i]));
const lookup = (id: string): CatalogItem | undefined => byId.get(id);
const bps = loadBlueprints({
  seatsOf: (id) => seatsOf(lookup(id)),
  knownItem: (id) => byId.has(id),
});
const cars = items.filter((i) => i.category === 'car');
const fourWheelers = cars.filter((i) => !i.tags.includes('bike'));
const procedural = fourWheelers.filter((i) => FURNITURE_DEFS[i.def ?? '']?.model === null);
const kenney = fourWheelers.filter((i) => FURNITURE_DEFS[i.def ?? '']?.model);

/** Every vertex of a built piece (model frame): its vertex colour and position */
function vertices(defId: string, variant: string | null = null) {
  const g = buildProcedural(defId, variant)!;
  g.updateMatrixWorld(true);
  const out: { c: Color; x: number; y: number; z: number }[] = [];
  g.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    const geo: BufferGeometry = m.geometry;
    const pos = geo.getAttribute('position');
    const col = geo.getAttribute('color');
    for (let i = 0; i < pos.count; i++) {
      const v = { x: pos.getX(i), y: pos.getY(i), z: pos.getZ(i) };
      const p = m.localToWorld(new Vector3(v.x, v.y, v.z));
      out.push({ c: new Color(col.getX(i), col.getY(i), col.getZ(i)), x: p.x, y: p.y, z: p.z });
    }
  });
  return out;
}

/** Is a colour a plain white or grey (no hue to speak of, light)? */
function plain(c: Color): boolean {
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  return hsl.l > 0.82 && hsl.s < 0.2;
}

const close = (c: Color, to: Color): boolean =>
  Math.abs(c.r - to.r) + Math.abs(c.g - to.g) + Math.abs(c.b - to.b) < 0.08;

describe('every car has colour', () => {
  it('the cars built in code open in a painted colour (never pearl white), and the paint is on the body', () => {
    expect(procedural.length).toBeGreaterThanOrEqual(4);
    for (const it of procedural) {
      const vs = vertices(it.id);
      const first = EXTRA_BY_ID.get(it.id)?.variants?.[0];
      if (first) {
        const paint = new Color(first[2]);
        expect(plain(paint), `${it.id} default paint ${first[2]}`).toBe(false);
        // the vertex colours really carry that paint on a good share of the model
        const share = vs.filter((v) => close(v.c, paint)).length / vs.length;
        expect(share, `${it.id} paint share`).toBeGreaterThan(0.08);
      } else {
        // a cart without paint variants (white body, teal seats and stripes): a coloured part is
        // there
        const hsl = { h: 0, s: 0, l: 0 };
        const coloured =
          vs.filter((v) => (v.c.getHSL(hsl), hsl.s > 0.3 && hsl.l > 0.2)).length / vs.length;
        expect(coloured, `${it.id} coloured share`).toBeGreaterThan(0.05);
      }
    }
  });

  it('the Kenney cars say their colours live in their texture, and toonify keeps it (a plain colour turned them cream)', () => {
    expect(kenney.length).toBeGreaterThanOrEqual(5);
    for (const it of kenney)
      expect(FURNITURE_DEFS[it.def!]?.textured, `${it.id} textured`).toBe(true);
    const map = new Texture();
    const mat = new MeshStandardMaterial({ color: '#ffffff', map });
    mat.name = 'colormap';
    const geo = new BoxGeometry(1, 1, 1);
    geo.setAttribute(
      'color',
      new BufferAttribute(new Float32Array(geo.getAttribute('position').count * 4).fill(1), 4),
    );
    const mesh = new Mesh(geo, mat);
    toonify(mesh, { keepTextures: true });
    const out = mesh.material as MeshToonMaterial;
    expect(out.map).toBe(map);
    expect(out.vertexColors).toBe(true);
    // without the flag it is still the old flat colour (the other kit models)
    const flat = new Mesh(new BoxGeometry(1, 1, 1), mat);
    toonify(flat, {});
    expect((flat.material as Material & { map?: Texture | null }).map ?? null).toBeNull();
  });
});

describe('every four-wheeler shows four wheels', () => {
  it('four tyres, one under each corner, standing proud of the hull', () => {
    for (const it of procedural) {
      const vs = vertices(it.id);
      // the tyres are the kit's rubber: one at each corner, tall enough to be a wheel
      const rubber = new Color(PAL.rubber);
      const tyres = vs.filter((v) => close(v.c, rubber));
      const corners = new Set(tyres.map((v) => `${Math.sign(v.x)}${v.z > 0 ? '+' : '-'}`));
      expect(corners.size, `${it.id} wheels at four corners`).toBe(4);
      expect(Math.max(...tyres.map((v) => v.y)), `${it.id} wheel height`).toBeGreaterThan(0.4);
      // a tyre stands proud of the hull's side and stays inside the footprint
      const reach = Math.max(...tyres.map((v) => Math.abs(v.x)));
      expect(reach, `${it.id} tyre reach`).toBeLessThan(it.footprint!.w / 2 + 0.01);
      const first = EXTRA_BY_ID.get(it.id)?.variants?.[0];
      if (first) {
        const paint = new Color(first[2]);
        const hull = Math.max(
          ...vs.filter((v) => close(v.c, paint) && v.y < 0.5).map((v) => Math.abs(v.x)),
        );
        expect(reach, `${it.id} tyres beside a hull of ${hull.toFixed(2)}`).toBeGreaterThan(
          hull + 0.04,
        );
      }
    }
  });

  it('the Kenney cars carry the four named wheels', () => {
    for (const it of kenney)
      expect((FURNITURE_DEFS[it.def!] as { wheels?: string[] } | undefined)?.wheels, it.id).toEqual(
        ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'],
      );
  });
});

describe('a parked fleet', () => {
  const tiers = TIER_IDS.filter(
    (t) => bps[t] && drivewaysOf(bps[t] as Blueprint).some((d) => d.size === 'car'),
  ) as TierId[];
  const starter = (bp: Blueprint): PlacedItem[] =>
    bp.starter.map((s) => ({
      uid: s.key,
      itemId: s.itemId,
      roomId: s.roomId,
      x: s.x,
      z: s.z,
      rot: s.rot,
      variant: s.variant ?? null,
    }));

  it('has a spot of its own each: footprints apart and on the paving', () => {
    expect(tiers.length).toBeGreaterThanOrEqual(3);
    for (const t of tiers) {
      const bp = bps[t] as Blueprint;
      const ctx = placementContextFor(bp, [], lookup);
      const bays = drivewaysOf(bp).filter((d) => d.size === 'car');
      const placed: PlacedItem[] = starter(bp).filter((i) => lookup(i.itemId)?.category !== 'car');
      const parked: PlacedItem[] = [];
      // one car per bay, whichever the user buys, each asked for the middle of its bay
      for (const [k, bay] of bays.entries()) {
        const model = fourWheelers[k % fourWheelers.length]!;
        const want: PlacedItem = {
          uid: `fleet-${k}`,
          itemId: model.id,
          roomId: 'frontyard',
          x: (bay.rect.minX + bay.rect.maxX) / 2,
          z: (bay.rect.minZ + bay.rect.maxZ) / 2,
          rot: bay.rot,
          variant: null,
        };
        const at = findPlacement(want, [...placed, ...parked], ctx, {
          maxRadius: 0.5,
          rotations: [bay.rot],
        });
        expect(at, `${t} ${bay.id} ${model.id}`).not.toBeNull();
        parked.push(at!);
        expect(
          rectContains(bay.rect, itemFootprint(at!, model)!),
          `${t} ${bay.id} ${model.id} on the pad`,
        ).toBe(true);
      }
      const rects = parked.map((p) => itemFootprint(p, lookup(p.itemId))!);
      for (let a = 0; a < rects.length; a++)
        for (let b = a + 1; b < rects.length; b++)
          expect(rectsOverlap(rects[a]!, rects[b]!), `${t} cars ${a} and ${b} overlap`).toBe(false);
      // a bay's car stays inside its own bay (a neighbour never reaches over)
      for (const [k, bay] of bays.entries())
        for (const [j, other] of bays.entries())
          if (k !== j)
            expect(rectsOverlap(rects[k]!, other.rect), `${t} car ${k} reaches bay ${j}`).toBe(
              false,
            );
    }
  });
});
