import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Group, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { FLOOR_DECALS } from './attach';
import { ModuleLibrary, type ModuleDef } from './ModuleLibrary';
import { poolPeak, poolPixels, poolProfile } from './poolFalloff';

const root = resolve(import.meta.dirname, '../../../..');
const def = (key: string): ModuleDef =>
  JSON.parse(
    readFileSync(join(root, 'assets', 'architecture', `${key}.def.json`), 'utf8'),
  ) as ModuleDef;

interface Internals {
  materialFor(
    key: string,
    src: MeshBasicMaterial,
    def: ModuleDef,
  ): { material: MeshBasicMaterial; role: string };
  parts(
    key: string,
    root: Group,
    def: ModuleDef,
  ): { geometry: PlaneGeometry; material: MeshBasicMaterial }[];
  setNight(n: number): void;
}

describe('the light pool falloff', () => {
  it('is 1 at the centre, 0 at and past the rim, and falls monotonically with a soft tail', () => {
    expect(poolProfile(0)).toBe(1);
    expect(poolProfile(1)).toBe(0);
    expect(poolProfile(1.4)).toBe(0);
    let last = 1;
    for (let s = 0.05; s <= 1; s += 0.05) {
      const v = poolProfile(s);
      expect(v).toBeLessThanOrEqual(last);
      last = v;
    }
    // no hard step anywhere: neighbouring samples differ by little
    for (let s = 0; s < 1; s += 0.01)
      expect(Math.abs(poolProfile(s) - poolProfile(s + 0.01))).toBeLessThan(0.05);
    // the rim is already faint (the old rings' edges were steps of 0.07-0.15 alpha)
    expect(poolProfile(0.9)).toBeLessThan(0.01);
  });

  it('the alpha map is bright at the centre and black in the corners and along the rim', () => {
    const size = 64;
    const px = poolPixels(size);
    const g = (x: number, y: number) => px[(y * size + x) * 4 + 1]!;
    expect(g(size / 2, size / 2)).toBeGreaterThan(240);
    expect(g(0, 0)).toBe(0);
    expect(g(size - 1, size - 1)).toBe(0);
    expect(g(0, size / 2)).toBe(0);
    expect(g(size / 2, size - 1)).toBeLessThan(4);
  });

  it('a pool is never stronger than half opaque', () => {
    expect(poolPeak([0.26, 0.15, 0.07])).toBeCloseTo(0.364, 3);
    expect(poolPeak([1, 1])).toBe(0.5);
    expect(poolPeak([])).toBe(0.12);
  });
});

describe('FLOOR_DECALS materials', () => {
  const lib = new ModuleLibrary() as unknown as Internals;

  for (const key of FLOOR_DECALS) {
    it(`${key}: one translucent, radial-alpha-mapped, depth-write-free material that fades with the night`, () => {
      const d = def(key);
      const names = Object.keys(d.alpha ?? {});
      expect(names.length, key).toBeGreaterThan(0);
      const mats = new Set<MeshBasicMaterial>();
      for (const name of names) {
        const src = new MeshBasicMaterial();
        src.name = name;
        const r = lib.materialFor(key, src, d);
        expect(r.role, `${key} ${name}`).toBe('decal');
        mats.add(r.material);
      }
      expect(mats.size, key).toBe(1);
      const m = [...mats][0]!;
      expect(m.transparent).toBe(true);
      expect(m.depthWrite).toBe(false);
      expect(m.alphaMap, 'the radial alpha map').not.toBeNull();
      expect(m.alphaMap?.generateMipmaps).toBe(false);
      expect(m.polygonOffset).toBe(true);
      expect(m.polygonOffsetFactor).toBeLessThan(0);
      expect(m.toneMapped).toBe(false);
      // night only: by day the pool is hidden, and its opacity follows the night level
      lib.setNight(0);
      expect(m.visible).toBe(false);
      lib.setNight(1);
      expect(m.visible).toBe(true);
      expect(m.opacity).toBeGreaterThan(0);
      expect(m.opacity).toBeLessThanOrEqual(0.5);
      expect(m.opacity).toBeCloseTo(m.userData.alpha as number, 6);
      lib.setNight(0);
    });

    it(`${key}: its sheets get planar UVs spanning 0..1 over the pool's diameter`, () => {
      const d = def(key);
      const scene = new Group();
      const side = Math.max(d.size?.w ?? 1, d.size?.d ?? 1);
      const src = new MeshBasicMaterial();
      src.name = Object.keys(d.alpha ?? {})[0]!;
      scene.add(new Mesh(new PlaneGeometry(side, side).rotateX(-Math.PI / 2), src));
      const out = lib.parts(key, scene, d);
      expect(out).toHaveLength(1);
      const uv = out[0]!.geometry.getAttribute('uv');
      expect(uv, 'uv').toBeDefined();
      let lo = 1;
      let hi = 0;
      for (let i = 0; i < uv.count; i++) {
        lo = Math.min(lo, uv.getX(i), uv.getY(i));
        hi = Math.max(hi, uv.getX(i), uv.getY(i));
      }
      expect(lo).toBeCloseTo(0, 5);
      expect(hi).toBeCloseTo(1, 5);
    });
  }
});
