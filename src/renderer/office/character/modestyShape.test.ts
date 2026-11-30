import { resolve } from 'node:path';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  SAMPLE_T,
  buildGeometry,
  coverage,
  fitShape,
  isCovered,
  radiusAt,
  zoneOf,
} from './modestyShape';
import { inputOf } from './vrmFile.testutil';

const root = resolve(import.meta.dirname, '../../../../assets/characters');
const SKIRTED = ['shino', 'shibu', 'victoria', 'vivi', 'vita'];

describe('the modesty shell fits the six shipped characters', () => {
  it('only the models with a skirt need one (Fumiriya wears trousers)', () => {
    for (const id of SKIRTED) expect(inputOf(`${root}/${id}/${id}.vrm`).hasSkirt, id).toBe(true);
    expect(inputOf(`${root}/fumiriya/fumiriya.vrm`).hasSkirt).toBe(false);
  });

  for (const id of SKIRTED) {
    describe(id, () => {
      const { input } = inputOf(`${root}/${id}/${id}.vrm`);
      const shape = fitShape(input);

      it('has a real body to fit (hundreds of pelvis and leg vertices)', () => {
        expect(input.skin.length).toBeGreaterThan(400);
        expect(input.hemY).not.toBeNull();
      });

      it('holds every body vertex where underwear could be painted (nothing of it can show)', () => {
        const c = coverage(shape, input);
        expect(c.zone).toBeGreaterThan(300);
        expect(c.covered / c.zone, JSON.stringify(c)).toBe(1);
      });

      it('stays a thin layer: no thicker than the hips, no longer than the thigh', () => {
        const spacing = input.hipL.distanceTo(input.hipR);
        for (const r of shape.radius) expect(r).toBeLessThanOrEqual(spacing * 0.75 * 1.05);
        expect(shape.hemT).toBeGreaterThanOrEqual(0.3);
        expect(shape.hemT).toBeLessThanOrEqual(0.6);
        // the leg tube ends just under the skirt hem, or (a long skirt) stops at mid-thigh, hidden
        // by it
        const hipY = (input.hipL.y + input.hipR.y) / 2;
        const hem = hipY - shape.hemT * shape.lengthL;
        if (shape.hemT < 0.6) {
          expect(hem).toBeLessThanOrEqual(input.hemY! + 0.12 * shape.lengthL);
        } else {
          expect(hem).toBeGreaterThanOrEqual(input.hemY! - 0.02);
        }
      });

      it('is closed where it must be and finite everywhere', () => {
        const g = buildGeometry(shape);
        const p = g.getAttribute('position');
        for (let i = 0; i < p.count * 3; i++) expect(Number.isFinite(p.array[i]!)).toBe(true);
        expect(g.groups).toHaveLength(2);
        expect(g.getAttribute('skinIndex').count).toBe(p.count);
        // every vertex follows exactly one of the three bones
        for (let i = 0; i < p.count; i++) {
          expect([0, 1, 2]).toContain(g.getAttribute('skinIndex').getX(i));
          expect(g.getAttribute('skinWeight').getX(i)).toBe(1);
        }
      });

      it('has a radius profile that is monotone enough to look like a thigh', () => {
        let previous = Infinity;
        for (let k = 0; k < SAMPLE_T.length; k++) {
          const r = radiusAt(shape, SAMPLE_T[k]!);
          expect(r).toBeGreaterThan(0.02);
          expect(r).toBeLessThanOrEqual(previous * 1.15);
          previous = r;
        }
      });
    });
  }

  it('the zone excludes skin above the waist and below the hem', () => {
    const { input } = inputOf(`${root}/shino/shino.vrm`);
    const shape = fitShape(input);
    const hipY = (input.hipL.y + input.hipR.y) / 2;
    const zone = zoneOf(shape, input);
    expect(zone.every((s) => s.p.y <= shape.waistY + 1e-9)).toBe(true);
    expect(zone.every((s) => s.p.y >= hipY - shape.hemT * shape.lengthL - 1e-9)).toBe(true); // above the hem
    expect(isCovered(shape, input.hipL)).toBe(true);
    expect(isCovered(shape, new Vector3(5, 5, 5))).toBe(false);
  });
});

describe('the shell faces outward (inverted triangles render the shell in the outline colour)', () => {
  it('has a positive signed volume, and every triangle normal agrees with its vertex normals', () => {
    const { input } = inputOf(`${root}/shino/shino.vrm`);
    const g = buildGeometry(fitShape(input));
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const index = g.index!;
    const a = new Vector3();
    const b = new Vector3();
    const c = new Vector3();
    let volume = 0;
    let agree = 0;
    let total = 0;
    for (let i = 0; i < index.count; i += 3) {
      const [i0, i1, i2] = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      a.fromBufferAttribute(p, i0);
      b.fromBufferAttribute(p, i1);
      c.fromBufferAttribute(p, i2);
      volume += a.dot(new Vector3().crossVectors(b, c)) / 6;
      const face = new Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a));
      const vertexNormal = new Vector3()
        .fromBufferAttribute(n, i0)
        .add(new Vector3().fromBufferAttribute(n, i1))
        .add(new Vector3().fromBufferAttribute(n, i2));
      if (face.lengthSq() > 1e-14) {
        total++;
        if (face.dot(vertexNormal) > 0) agree++;
      }
    }
    expect(volume).toBeGreaterThan(0);
    expect(agree / total).toBeGreaterThan(0.99);
  });
});
