// The second set of built-in models (procModels.ts)
import { Box3, Mesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { ModelLibrary, PROC_IDS } from './models';
import { EXTRA_PROC } from './procModels';

const lib = new ModelLibrary();
const IDS = [...Object.keys(EXTRA_PROC).map((k) => `proc:${k}`), 'proc:cyclist-courier'];
const CLIP: Record<string, string> = {
  helicopter: 'fly',
  goose: 'flap',
  bat: 'flap',
  butterfly: 'flap',
  'butterfly-b': 'flap',
  'butterfly-c': 'flap',
  swan: 'glide',
  rowboat: 'fish',
  kayak: 'paddle',
  'kayak-b': 'paddle',
  parachute: 'sway',
  'umbrella-walker': 'walk',
  'umbrella-walker-b': 'walk',
  'umbrella-walker-c': 'walk',
  campfire: 'burn',
  'cyclist-courier': 'pedal',
};

function box(id: string): Box3 {
  const m = lib.make(id)!;
  m.root.updateMatrixWorld(true);
  return new Box3().setFromObject(m.root);
}

describe('the second set of built-in models', () => {
  it('are all known to the library and build', () => {
    for (const id of IDS) {
      expect(PROC_IDS, id).toContain(id);
      expect(lib.status(id), id).toBe('ready');
      expect(lib.make(id), id).not.toBeNull();
    }
  });

  it('are about the size of what they are, in person units (a person is about 1 tall)', () => {
    const size = new Vector3();
    for (const id of IDS) {
      box(id).getSize(size);
      // (a butterfly's wings are laid flat: it is thin until it flaps)
      expect(Math.max(size.x, size.y, size.z), id).toBeGreaterThan(0.3);
      expect(Math.max(size.x, size.y, size.z), id).toBeLessThan(3.2);
      expect(Number.isFinite(size.x + size.y + size.z), id).toBe(true);
    }
    // a helicopter is longer than a person is tall, a butterfly is smaller than a hand-span of
    // person
    box('proc:helicopter').getSize(size);
    expect(size.z).toBeGreaterThan(1.5);
    box('proc:butterfly').getSize(size);
    expect(Math.max(size.x, size.z)).toBeLessThan(0.8);
  });

  it('stand on the ground or float on the water: their lowest point is at the origin (a little below for a hull or a boot)', () => {
    for (const id of IDS) {
      if (/helicopter|goose|bat|butterfly|parachute/.test(id)) continue; // flyers hang in the air
      const min = box(id).min.y;
      expect(min, id).toBeLessThan(0.12);
      expect(min, id).toBeGreaterThan(-0.2);
    }
  });

  it('have their clip, and run it at any time without throwing or leaving the model misshapen', () => {
    for (const id of IDS) {
      const m = lib.make(id)!;
      const name = CLIP[id.slice(5)];
      // (a paper boat has no clip: it only floats)
      if (!name) continue;
      expect(Object.keys(m.procClips), id).toContain(name);
      const before = new Box3().setFromObject(m.root).getSize(new Vector3());
      for (const t of [0, 0.1, 0.37, 1.2, 3.9, 17.7, 123.4]) {
        expect(() => m.procClips[name]!(t), `${id} at ${t}`).not.toThrow();
        m.root.updateMatrixWorld(true);
        const size = new Box3().setFromObject(m.root).getSize(new Vector3());
        expect(Number.isFinite(size.x + size.y + size.z), `${id} at ${t}`).toBe(true);
        expect(size.length(), `${id} at ${t}`).toBeLessThan(before.length() * 1.6 + 0.5);
      }
    }
  });

  it('hold the umbrella over the walker\'s head, the hand on the handle', () => {
    const size = new Vector3();
    for (const id of ['proc:umbrella-walker', 'proc:umbrella-walker-b', 'proc:umbrella-walker-c']) {
      const b = box(id);
      b.getSize(size);
      // taller than a person (the umbrella is above the head), and the canopy is wider than the
      // body
      expect(b.max.y, id).toBeGreaterThan(1.5);
      expect(size.x, id).toBeGreaterThan(0.8);
      // the fist: a small skin-coloured sphere at the handle, within reach of the shoulder
      const fists: Mesh[] = [];
      lib.make(id)!.root.traverse((o) => {
        const mesh = o as Mesh;
        if (mesh.isMesh && mesh.geometry.type === 'SphereGeometry' && Math.abs(mesh.position.y - 0.9) < 0.01) fists.push(mesh);
      });
      expect(fists.length, id).toBeGreaterThan(0);
      expect(Math.hypot(fists[0]!.position.x - 0.17, fists[0]!.position.y - 0.84), id).toBeLessThan(0.3);
    }
  });

  it('own their geometry, so it is freed with the run, and never share a mesh between copies', () => {
    for (const id of IDS) {
      const a = lib.make(id)!;
      const b = lib.make(id)!;
      const geometries = new Set<unknown>();
      let owned = 0;
      let meshes = 0;
      for (const m of [a, b])
        m.root.traverse((o) => {
          const mesh = o as Mesh;
          if (!mesh.isMesh) return;
          meshes++;
          if (mesh.userData.ownGeometry === true) owned++;
          geometries.add(mesh.geometry);
        });
      expect(owned, id).toBe(meshes);
      expect(geometries.size, id).toBe(meshes);
    }
  });

  it('keeps a campfire\'s flames lit by day too (unlit material: it glows at night without a light)', () => {
    const fire = lib.make('proc:campfire')!;
    const kinds = new Set<string>();
    fire.root.traverse((o) => {
      const mesh = o as Mesh;
      if (mesh.isMesh) kinds.add((mesh.material as { type: string }).type);
    });
    expect(kinds.has('MeshBasicMaterial')).toBe(true);
    expect(kinds.has('MeshToonMaterial')).toBe(true);
  });
});
