import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { Matrix4, Vector3 } from 'three';

const root = resolve(import.meta.dirname, '../../../..');

export interface KitTris {
  // x y z of the three vertices of every triangle, in the module's frame.
  v: Float32Array;
  min: Vector3;
  max: Vector3;
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const cache = new Map<string, Promise<KitTris | null>>();
let ready: Promise<void> | null = null;

export async function kitTris(key: string): Promise<KitTris | null> {
  ready ??= MeshoptDecoder.ready.then(() => {
    io.registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  });
  await ready;
  let p = cache.get(key);
  if (!p) {
    p = (async () => {
      let doc;
      try {
        doc = await io.readBinary(
          new Uint8Array(readFileSync(join(root, 'assets', 'architecture', `${key}.glb`))),
        );
      } catch {
        return null;
      }
      const out: number[] = [];
      const m = new Matrix4();
      const a = new Vector3();
      for (const node of doc.getRoot().listNodes()) {
        const mesh = node.getMesh();
        if (!mesh) continue;
        m.fromArray(node.getWorldMatrix());
        for (const prim of mesh.listPrimitives()) {
          const pos = prim.getAttribute('POSITION');
          if (!pos) continue;
          const idx = prim.getIndices();
          const n = idx ? idx.getCount() : pos.getCount();
          const e = [0, 0, 0];
          for (let k = 0; k + 2 < n; k += 3)
            for (let t = 0; t < 3; t++) {
              const vi = idx ? (idx.getScalar(k + t) as number) : k + t;
              pos.getElement(vi, e);
              a.set(e[0] as number, e[1] as number, e[2] as number).applyMatrix4(m);
              out.push(a.x, a.y, a.z);
            }
        }
      }
      const v = Float32Array.from(out);
      const min = new Vector3(Infinity, Infinity, Infinity);
      const max = new Vector3(-Infinity, -Infinity, -Infinity);
      for (let i = 0; i < v.length; i += 3) {
        min.min(a.set(v[i] as number, v[i + 1] as number, v[i + 2] as number));
        max.max(a);
      }
      return { v, min, max };
    })();
    cache.set(key, p);
  }
  return p;
}
