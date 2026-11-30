// the vignette actors (assets/environment/vignettes/<id>/<id>.glb + <id>.actor.json + index.json)

import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NodeIO, type Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { AnimationMixer, Box3, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder as ThreeMeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { LICENSES, validateEntry, type Manifest } from './manifest';

// These load and parse every shipped GLB; a busy full-suite run on Windows needs more than vitest's
// 5 s.
vi.setConfig({ testTimeout: 60_000 });

const root = resolve(import.meta.dirname, '../../..');
const dir = join(root, 'assets', 'environment', 'vignettes');
const manifest = JSON.parse(
  readFileSync(join(root, 'assets', 'manifest.json'), 'utf8'),
) as Manifest;

interface IndexFile {
  schema: number;
  actors: {
    id: string;
    manifestId: string;
    model: string;
    actor: string;
    tris: number;
    clips: string[];
    variants: string[];
  }[];
}
interface ActorJson {
  schema: number;
  id: string;
  kind: string;
  model: string;
  manifestId: string;
  scale: number;
  engineSize: number;
  size: { w: number; h: number; d: number };
  worldSize: { w: number; h: number; d: number };
  deskRatio: number;
  forward: string;
  clips: Record<string, { duration: number; loop: boolean }>;
  nodes: Record<string, string | string[]>;
  emissive: {
    materials: string[];
    nodes: string[];
    lights: { material: string; at: number[]; color: string }[];
  };
  variants: { id: string; name: string; materials: Record<string, string> }[];
  budget: { tris: number; limit: number };
  license: string;
}

const index = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8')) as IndexFile;
const BUDGET = 1500;
const CAR_BUDGET = 2500;
const CARS = new Set([
  'car-sedan',
  'car-sports',
  'car-suv',
  'car-taxi',
  'van-delivery',
  'van-icecream',
  'bus',
]);
const readActor = (id: string) =>
  JSON.parse(readFileSync(join(dir, id, `${id}.actor.json`), 'utf8')) as ActorJson;

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const docs = new Map<string, Document>();
let ready = false;

function triangles(doc: Document): number {
  let n = 0;
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    for (const p of mesh.listPrimitives())
      n += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION')!.getCount()) / 3;
  }
  return n;
}

beforeAll(async () => {
  await MeshoptDecoder.ready;
  io.registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  for (const a of index.actors) docs.set(a.id, await io.read(join(dir, a.model)));
  ready = true;
});

describe('vignette index', () => {
  it('lists every actor folder once, with a GLB and an actor.json', () => {
    expect(index.schema).toBe(1);
    expect(index.actors.length).toBeGreaterThanOrEqual(30);
    const ids = index.actors.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const a of index.actors) {
      expect(a.model, a.id).toBe(`${a.id}/${a.id}.glb`);
      expect(a.actor, a.id).toBe(`${a.id}/${a.id}.actor.json`);
      expect(a.manifestId, a.id).toBe(`environment/vignettes/${a.id}/${a.id}`);
      expect(() => readActor(a.id), a.id).not.toThrow();
    }
  });

  it('has a manifest entry (status ok, shippable, allowed licence) for every actor GLB', () => {
    for (const a of index.actors) {
      const e = manifest.entries.find((x) => x.id === a.manifestId);
      expect(e, a.id).toBeTruthy();
      expect(e!.path).toBe(`environment/vignettes/${a.id}/${a.id}.glb`);
      expect(e!.status).toBe('ok');
      expect(e!.shippable).toBe(true);
      expect(Object.keys(LICENSES)).toContain(e!.license);
      expect(validateEntry(e!), a.id).toEqual([]);
      expect(e!.license, a.id).toBe(readActor(a.id).license);
    }
  });

  it('credits the CC0 sources and marks the procedural builds Crew-Original', () => {
    const own = [
      'giraffe',
      'elephant',
      'ducks',
      'whale',
      'toy-plane',
      'bridge',
      'tent',
      'ufo',
      'ferris-wheel',
      'train',
      'bus',
    ];
    for (const id of own) expect(readActor(id).license, id).toBe('Crew-Original');
    const e = (id: string) =>
      manifest.entries.find((x) => x.id === `environment/vignettes/${id}/${id}`)!;
    expect(e('marshal').license).toBe('CC0-1.0');
    expect(e('marshal').author).toBe('Quaternius');
    expect(e('marshal').note).toMatch(/^Derived work/);
    expect(e('cow').author).toBe('Quaternius');
    expect(e('car-sedan').author).toBe('Kenney');
    expect(e('car-sedan').note).toMatch(/^Derived work/);
    expect(e('giraffe').note).toMatch(/Crew project, all rights reserved/);
  });
});

describe('every actor', () => {
  it('has a GLB with the clips, budgets, textures and node names its actor.json promises', () => {
    expect(ready).toBe(true);
    for (const a of index.actors) {
      const actor = readActor(a.id);
      const doc = docs.get(a.id)!;
      const names = new Set(
        doc
          .getRoot()
          .listNodes()
          .map((n) => n.getName()),
      );
      // clips: exactly the listed ones, with matching durations
      const anims = new Map(
        doc
          .getRoot()
          .listAnimations()
          .map((x) => [
            x.getName(),
            Math.max(...x.listSamplers().map((s) => s.getInput()!.getMax([0])[0])),
          ]),
      );
      expect([...anims.keys()].sort(), a.id).toEqual(Object.keys(actor.clips).sort());
      for (const [name, c] of Object.entries(actor.clips)) {
        expect(anims.get(name)!, `${a.id}/${name}`).toBeCloseTo(c.duration, 2);
        expect(c.duration, `${a.id}/${name}`).toBeGreaterThan(0);
      }
      // budgets: triangles, at most one 256 px texture
      const tris = triangles(doc);
      expect(tris, a.id).toBe(actor.budget.tris);
      expect(actor.budget.limit, a.id).toBe(CARS.has(a.id) ? CAR_BUDGET : BUDGET);
      expect(tris, `${a.id} triangles`).toBeLessThanOrEqual(actor.budget.limit);
      const textures = doc.getRoot().listTextures();
      expect(textures.length, `${a.id} textures`).toBeLessThanOrEqual(1);
      for (const t of textures)
        expect(Math.max(...(t.getSize() ?? [0, 0])), a.id).toBeLessThanOrEqual(256);
      // named nodes exist
      for (const [role, v] of Object.entries(actor.nodes)) {
        for (const n of Array.isArray(v) ? v : [v])
          expect(names.has(n), `${a.id}.nodes.${role} -> ${n}`).toBe(true);
      }
      // size and scale are the documented ones
      expect(actor.forward).toBe('+z');
      expect(actor.deskRatio, `${a.id} desk ratio`).toBeGreaterThanOrEqual(0.05);
      expect(actor.deskRatio, `${a.id} desk ratio`).toBeLessThanOrEqual(0.62);
      expect(actor.engineSize).toBeCloseTo(actor.scale / 0.32, 2);
      // baked AO (COLOR_0) on every mesh that has geometry
      for (const node of doc.getRoot().listNodes()) {
        const mesh = node.getMesh();
        if (mesh)
          for (const p of mesh.listPrimitives())
            expect(p.getAttribute('COLOR_0'), `${a.id}/${node.getName()} AO`).toBeTruthy();
      }
    }
  });

  it('keeps its night lights as separate emissive lit_* materials, with anchors', () => {
    for (const a of index.actors) {
      const actor = readActor(a.id);
      const doc = docs.get(a.id)!;
      const mats = new Map(
        doc
          .getRoot()
          .listMaterials()
          .map((m) => [m.getName(), m]),
      );
      for (const name of actor.emissive.materials) {
        expect(name.startsWith('lit_'), `${a.id}/${name}`).toBe(true);
        const m = mats.get(name);
        expect(m, `${a.id} has ${name}`).toBeTruthy();
        expect(Math.max(...m!.getEmissiveFactor()), `${a.id}/${name} glows`).toBeGreaterThan(0);
      }
      // every lit_* material in the file (the per-variant clones aside) is declared
      const declared = new Set(actor.emissive.materials);
      const clones = actor.variants.map((v) => `_${v.id}`);
      for (const name of mats.keys()) {
        if (name.startsWith('lit_') && !clones.some((c) => name.endsWith(c)))
          expect(declared.has(name), `${a.id} declares ${name}`).toBe(true);
      }
      for (const l of actor.emissive.lights) {
        expect(declared.has(l.material), a.id).toBe(true);
        expect(l.at).toHaveLength(3);
        expect(l.color).toMatch(/^#[0-9A-F]{6}$/);
      }
    }
  });

  it('has colour variants that recolour real materials and ship as KHR_materials_variants', () => {
    for (const a of index.actors) {
      const actor = readActor(a.id);
      const doc = docs.get(a.id)!;
      expect(actor.variants[0]!.id, a.id).toBe('default');
      expect(actor.variants.length, a.id).toBeGreaterThanOrEqual(2);
      const mats = new Set(
        doc
          .getRoot()
          .listMaterials()
          .map((m) => m.getName()),
      );
      for (const v of actor.variants) {
        for (const [m, hex] of Object.entries(v.materials)) {
          expect(mats.has(m), `${a.id}/${v.id} recolours ${m}`).toBe(true);
          expect(hex).toMatch(/^#[0-9A-Fa-f]{6}$/);
        }
      }
      const ext = doc
        .getRoot()
        .listExtensionsUsed()
        .map((e) => e.extensionName);
      expect(ext, a.id).toContain('KHR_materials_variants');
      expect(ext, a.id).toContain('EXT_meshopt_compression');
    }
  });
});

describe('the vignette engine contract (art-refine manifest ids)', () => {
  const need: Record<string, { clips?: string[]; nodes?: string[] }> = {
    giraffe: { clips: ['walk'] },
    elephant: { clips: ['walk'] },
    person: { clips: ['walk', 'run', 'wave'] },
    tent: {},
    juggler: { clips: ['juggle'] },
    'ferris-wheel': { clips: ['spin'] },
    sailboat: {},
    whale: { clips: ['breach'] },
    bridge: {},
    train: {},
    marshal: { clips: ['idle', 'wave'] },
    'toy-plane': { clips: ['prop'], nodes: ['prop'] },
    balloon: {},
    blimp: {},
    ufo: { nodes: ['beam'] },
    cow: { clips: ['walk'] },
  };
  it('has every id with the clip and node names the engine asks for', () => {
    for (const [id, want] of Object.entries(need)) {
      const actor = readActor(id);
      for (const c of want.clips ?? [])
        expect(Object.keys(actor.clips), `${id} clip ${c}`).toContain(c);
      const names = new Set(
        docs
          .get(id)!
          .getRoot()
          .listNodes()
          .map((n) => n.getName()),
      );
      for (const n of want.nodes ?? []) expect(names.has(n), `${id} node ${n}`).toBe(true);
    }
  });
});

describe('three.js GLTFLoader', () => {
  it('loads, clones and animates every actor (meshopt, skins, wrapped root)', async () => {
    const loader = new GLTFLoader().setMeshoptDecoder(ThreeMeshoptDecoder);
    for (const a of index.actors) {
      const buf = readFileSync(join(dir, a.model));
      const gltf = await loader.parseAsync(
        buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer,
        '',
      );
      const actor = readActor(a.id);
      expect(gltf.animations.map((x) => x.name).sort(), a.id).toEqual(
        Object.keys(actor.clips).sort(),
      );
      const obj = clone(gltf.scene);
      const mixer = new AnimationMixer(obj);
      for (const clip of gltf.animations) {
        const act = mixer.clipAction(clip);
        act.play();
        mixer.update(clip.duration * 0.4);
        act.stop();
      }
      obj.updateMatrixWorld(true);
      const size = new Box3().setFromObject(obj).getSize(new Vector3());
      expect(size.length(), a.id).toBeGreaterThan(0.1);
      expect(Number.isFinite(size.x + size.y + size.z), a.id).toBe(true);
    }
  });
});
