// Door leaves (the user's "door handles don't move with the door")

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  Box3,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Raycaster,
  Vector3,
  type Object3D,
} from 'three';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { describe, expect, it } from 'vitest';
import archIndex from '../../../../assets/architecture/index.json';
import type { ModuleLibrary, ModulePart } from '../world/ModuleLibrary';
import { buildStandalone } from '../world/ModuleLibrary';
import { liftParts } from '../world/layerLift';
import type { DoorSpec } from './collisionPlan';
import { DoorLeaves, isPair, leafKeyCandidates, leafKeyFor } from './DoorLeaves';
import { measureOpening } from './doorFit';

const ROOT = join(__dirname, '..', '..', '..', '..', 'assets', 'architecture');
const STYLES = Object.keys((archIndex as { sets: Record<string, unknown> }).sets).filter(
  (s) => s !== 'interior' && s !== 'pool' && s !== 'street' && s !== 'vertical',
);

interface GltfNode {
  name?: string;
  mesh?: number;
  children?: number[];
}

function meshPaths(key: string): string[][] {
  const b = readFileSync(join(ROOT, `${key}.glb`));
  const json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8')) as {
    nodes: GltfNode[];
    scenes: { nodes: number[] }[];
  };
  const out: string[][] = [];
  const walk = (i: number, path: string[]): void => {
    const n = json.nodes[i] as GltfNode;
    const here = [...path, n.name ?? ''];
    if (n.mesh !== undefined) out.push(here);
    for (const c of n.children ?? []) walk(c, here);
  };
  for (const i of (json.scenes[0] as { nodes: number[] }).nodes) walk(i, []);
  return out;
}

async function verticesInOpening(key: string): Promise<number> {
  await MeshoptDecoder.ready;
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const doc = await io.read(join(ROOT, key + '.glb'));
  let n = 0;
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      const v = [0, 0, 0];
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, v);
        const x = m[0]! * v[0]! + m[4]! * v[1]! + m[8]! * v[2]! + m[12]!;
        const y = m[1]! * v[0]! + m[5]! * v[1]! + m[9]! * v[2]! + m[13]!;
        if (Math.abs(x) < 0.94 && y < 2.09) n++;
      }
    }
  }
  return n;
}

const ALL = Object.keys((archIndex as { modules: Record<string, unknown> }).modules);
const LEAF_KEYS = ALL.filter((k) => /\/(doorFront|doorModern|dl100|dl200)$/.test(k));
const DOORWAYS = ALL.filter((k) => /\/(d100|d200)$/.test(k));

function fakeLib(): ModuleLibrary {
  const mat = new MeshBasicMaterial();
  const box = new BoxGeometry(0.1, 0.1, 0.1);
  const parts = (key: string): ModulePart[] =>
    meshPaths(key).map(
      (path) => ({ path, geometry: box, material: mat, matrix: new Mesh().matrix }) as ModulePart,
    );
  const loaded = new Map<string, ModulePart[]>();
  for (const k of LEAF_KEYS) loaded.set(k, parts(k));
  return {
    get: (key: string) => (loaded.has(key) ? { key } : null),
    standalone: (key: string, filter?: (p: ModulePart) => boolean) =>
      loaded.has(key) ? buildStandalone(loaded.get(key) ?? [], filter) : null,
  } as unknown as ModuleLibrary;
}

const spec = (id: string, module: 'd100' | 'd200', exterior: boolean): DoorSpec => ({
  id,
  level: 0,
  x: 0,
  z: 0,
  yaw: 0,
  width: module === 'd200' ? 2 : 1,
  module,
  exterior,
  y: 0,
});

describe('door leaf modules', () => {
  it('there are leaf modules to check', () => {
    expect(LEAF_KEYS.length).toBeGreaterThanOrEqual(8);
    expect(readdirSync(ROOT).length).toBeGreaterThan(5);
  });

  it('every part of every leaf module is under a leaf node (leaf, or leaf_l / leaf_r for a pair)', () => {
    for (const key of LEAF_KEYS) {
      const paths = meshPaths(key);
      expect(paths.length, key).toBeGreaterThan(0);
      const names = isPair(key) ? ['leaf_l', 'leaf_r'] : ['leaf'];
      for (const p of paths) expect(names, `${key}: ${p.join('/')}`).toContain(p[0]);
      // a pair has both of its leaves
      if (isPair(key))
        for (const n of names)
          expect(
            paths.some((p) => p[0] === n),
            `${key} ${n}`,
          ).toBe(true);
    }
  });

  it('no doorway module of any style carries a leaf (a stile or a handle would stand in the open door)', () => {
    expect(DOORWAYS.length).toBeGreaterThan(10);
    for (const key of DOORWAYS) {
      for (const p of meshPaths(key))
        expect(p.join('/'), key).not.toMatch(/leaf|handle|pull|knob|stile/i);
    }
  });

  it('every door of every style gets pivots holding all of its leaf parts, and nothing else', () => {
    const lib = fakeLib();
    for (const style of [...STYLES, 'interior']) {
      for (const module of ['d100', 'd200'] as const) {
        for (const exterior of [true, false]) {
          const key = leafKeyFor(style, { module, exterior });
          if (!key) continue;
          expect(leafKeyCandidates(style), `${style} ${module} ${exterior}`).toContain(key);
          const leaves = new DoorLeaves([spec('d', module, exterior)], lib, style);
          const door = leaves.group.children[0] as Group;
          expect(door, `${style} ${module} ${exterior}`).toBeTruthy();
          const pivots = door.children as Group[];
          expect(pivots.length).toBe(module === 'd200' ? 2 : 1);
          let meshes = 0;
          for (const pivot of pivots) {
            let n = 0;
            pivot.traverse((o: Object3D) => {
              if ((o as Mesh).isMesh) n++;
            });
            expect(n, `${key} pivot`).toBeGreaterThan(0);
            meshes += n;
          }
          // every mesh of the module is drawn exactly once per leaf it is a part of, none is left
          // outside a pivot
          const total = meshPaths(key).length;
          expect(meshes, key).toBe(module === 'd200' && !isPair(key) ? total * 2 : total);
          let outside = 0;
          door.traverse((o: Object3D) => {
            if ((o as Mesh).isMesh && !pivots.some((p) => p.getObjectById(o.id))) outside++;
          });
          expect(outside).toBe(0);
        }
      }
    }
  });

  it('a double door of a style with one leaf swings two mirrored leaves', () => {
    const lib = fakeLib();
    const leaves = new DoorLeaves([spec('d', 'd200', true)], lib, 'villa');
    const pivots = (leaves.group.children[0] as Group).children as Group[];
    expect(pivots).toHaveLength(2);
    const [l, r] = pivots.map((p) => (p.children[0] as Group).scale.x);
    expect(l).toBeGreaterThan(0);
    expect(r).toBeCloseTo(-(l as number), 6);
    expect((pivots[0] as Group).position.x).toBeLessThan(0);
    expect((pivots[1] as Group).position.x).toBeGreaterThan(0);
  });

  it('a double front door has its own surround where the style has a surround at all', async () => {
    for (const [set, single, double] of [
      ['house', 'doorSurround', 'doorSurround200'],
      ['villa', 'entrySurround', 'entrySurround200'],
    ] as const) {
      const w = (k: string): number => {
        const i = (archIndex as { modules: Record<string, { w: number }> }).modules[`${set}/${k}`];
        expect(i, `${set}/${k}`).toBeTruthy();
        return (i as { w: number }).w;
      };
      // the double one frames a 2 m opening: wider than the opening, and no sidelight block hangs
      // over a leaf
      expect(w(double)).toBeGreaterThan(2.1);
      expect(w(single)).toBeGreaterThan(0);
      // and nothing of it stands in the opening below the head (x within the 1.9 m clear width, y
      // under 2.1 m)
      expect(await verticesInOpening(`${set}/${double}`), double).toBe(0);
      // whereas the single door's surround has its sidelight or jamb there: it is for a 1 m door
      expect(await verticesInOpening(`${set}/${single}`), single).toBeGreaterThan(0);
    }
  });
});

describe('a shut door fills its doorway', () => {
  const parts = new Map<string, ModulePart[]>();
  /** A shipped module as the library loads it */
  async function load(key: string): Promise<void> {
    if (parts.has(key) || !ALL.includes(key)) return;
    await MeshoptDecoder.ready;
    const io = new NodeIO()
      .registerExtensions(ALL_EXTENSIONS)
      .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
    const doc = await io.read(join(ROOT, key + '.glb'));
    const out: ModulePart[] = [];
    for (const node of doc.getRoot().listNodes()) {
      const path: string[] = [];
      for (let n: typeof node | null = node; n; n = n.getParentNode()) path.unshift(n.getName());
      for (const prim of node.getMesh()?.listPrimitives() ?? []) {
        const pos = prim.getAttribute('POSITION');
        if (!pos) continue;
        const pts = new Float32Array(pos.getCount() * 3);
        const v = [0, 0, 0];
        for (let i = 0; i < pos.getCount(); i++) pts.set(pos.getElement(i, v), i * 3);
        const geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(pts, 3));
        const index = prim.getIndices();
        if (index) geometry.setIndex([...(index.getArray() as ArrayLike<number> as number[])]);
        out.push({
          name: prim.getMaterial()?.getName() ?? '',
          geometry,
          material: new MeshBasicMaterial({ side: DoubleSide }),
          matrix: new Matrix4().fromArray(node.getWorldMatrix()),
          path,
        } as unknown as ModulePart);
      }
    }
    parts.set(key, liftParts(key, out));
  }

  const lib = {
    get: (key: string) => (parts.has(key) ? { lods: [parts.get(key)] } : undefined),
    standalone: (key: string, filter?: (p: ModulePart) => boolean) =>
      parts.has(key) ? buildStandalone(parts.get(key) as ModulePart[], filter) : null,
  } as unknown as ModuleLibrary;

  for (const key of DOORWAYS)
    it(`${key}: no light at the jambs, over the head or between the leaves`, async () => {
      const [set, id] = key.split('/') as [string, 'd100' | 'd200'];
      // an inside doorway gets the leaves of whichever house it is in; the kit's own stand for all
      // but the Castle's
      const inside = set === 'interior' || key === 'castle/id100';
      const spec: DoorSpec = {
        id: 'd',
        level: 0,
        x: 0,
        z: 0,
        yaw: 0,
        width: id === 'd200' ? 2 : 1,
        module: id,
        key,
        exterior: !inside,
        y: 0,
      };
      const style = set === 'interior' ? 'villa' : set;
      await load(key);
      await load(leafKeyFor(style, spec) as string);
      const doors = new DoorLeaves([spec], lib, style);
      const scene = new Group();
      scene.add(doors.group, buildStandalone(parts.get(key) as ModulePart[]));
      scene.updateMatrixWorld(true);
      expect(doors.group.children).toHaveLength(1);

      const o = measureOpening(parts.get(key) as ModulePart[], spec.width);
      const ray = new Raycaster();
      const gaps: string[] = [];
      const w = spec.width / 2 - 0.005;
      for (let x = -w; x <= w; x += 0.0045)
        for (const y of [0.05, 0.4, 1.0, 1.55, 1.95]) {
          ray.set(new Vector3(x, y, 1), new Vector3(0, 0, -1));
          if (ray.intersectObject(scene, true).length === 0) gaps.push(`${x.toFixed(3)}, ${y}`);
        }
      for (let y = o.sill + 0.01; y < 2.4; y += 0.0045)
        for (const x of [-0.31, 0.02, 0.33].map((f) => f * spec.width)) {
          ray.set(new Vector3(x, y, 1), new Vector3(0, 0, -1));
          if (ray.intersectObject(scene, true).length === 0)
            gaps.push(`${x.toFixed(3)}, ${y.toFixed(3)}`);
        }
      expect(gaps).toEqual([]);

      // and it is not wider or taller than its frame: it stands inside the opening, a hair into the
      // jambs
      const box = new Box3().setFromObject(doors.group);
      expect(box.min.x).toBeGreaterThan(o.left - 0.01);
      expect(box.max.x).toBeLessThan(o.right + 0.01);
      expect(box.max.y).toBeLessThan(o.head + 0.01);
      expect(box.min.y).toBeGreaterThan(o.sill);
      expect(box.min.y - o.sill).toBeLessThan(0.012);
    });
});
