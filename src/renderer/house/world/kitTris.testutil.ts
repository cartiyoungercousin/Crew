import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { BufferAttribute, BufferGeometry, Matrix4, Vector3 } from 'three';
import { liftParts } from './layerLift';

const root = resolve(import.meta.dirname, '../../../..');

export interface KitTris {
  v: Float32Array;
  mats: string[];
  min: Vector3;
  max: Vector3;
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const cache = new Map<string, Promise<KitTris | null>>();
let ready: Promise<void> | null = null;

export async function kitTris(
  key: string,
  hidden: readonly string[] = [],
  lifted = false,
): Promise<KitTris | null> {
  ready ??= MeshoptDecoder.ready.then(() => {
    io.registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  });
  await ready;
  const cacheKey = [key, String(lifted), ...hidden].join('|');
  let p = cache.get(cacheKey);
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
      const mats: string[] = [];
      const m = new Matrix4();
      const a = new Vector3();
      for (const node of doc.getRoot().listNodes()) {
        const mesh = node.getMesh();
        if (!mesh) continue;
        if (hidden.length > 0) {
          let n: typeof node | null = node;
          while (n && !hidden.includes(n.getName())) n = n.getParentNode();
          if (n) continue;
        }
        m.fromArray(node.getWorldMatrix());
        for (const prim of mesh.listPrimitives()) {
          const pos = prim.getAttribute('POSITION');
          if (!pos) continue;
          const idx = prim.getIndices();
          const n = idx ? idx.getCount() : pos.getCount();
          const e = [0, 0, 0];
          const mat = prim.getMaterial()?.getName() ?? '';
          for (let k = 0; k + 2 < n; k += 3) {
            mats.push(mat);
            for (let t = 0; t < 3; t++) {
              const vi = idx ? (idx.getScalar(k + t) as number) : k + t;
              pos.getElement(vi, e);
              a.set(e[0] as number, e[1] as number, e[2] as number).applyMatrix4(m);
              out.push(a.x, a.y, a.z);
            }
          }
        }
      }
      let v: Float32Array = Float32Array.from(out);
      if (lifted) {
        const g = new BufferGeometry().setAttribute('position', new BufferAttribute(v, 3));
        const [part] = liftParts(key, [{ geometry: g, matrix: new Matrix4() }]);
        v = part!.geometry.getAttribute('position').array as Float32Array;
      }
      const min = new Vector3(Infinity, Infinity, Infinity);
      const max = new Vector3(-Infinity, -Infinity, -Infinity);
      for (let i = 0; i < v.length; i += 3) {
        min.min(a.set(v[i] as number, v[i + 1] as number, v[i + 2] as number));
        max.max(a);
      }
      return { v, mats, min, max };
    })();
    cache.set(cacheKey, p);
  }
  return p;
}
