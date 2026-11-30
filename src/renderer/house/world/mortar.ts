import { BufferAttribute, Vector3, type BufferGeometry, type Matrix4 } from 'three';

/** A strip is at most this tall and this deep (module metres) */
const MAX_HEIGHT = 0.012;
const MAX_DEPTH = 0.004;

export function softenMortar(
  geometry: BufferGeometry,
  matrix: Matrix4,
  factor = 0.32,
): BufferGeometry {
  const pos = geometry.getAttribute('position');
  const color = geometry.getAttribute('color');
  const index = geometry.getIndex();
  if (!pos || !color || !index) return geometry;
  const v = new Vector3();
  const strips: number[] = [];
  for (let i = 0; i + 2 < index.count; i += 3) {
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let k = 0; k < 3; k++) {
      v.fromBufferAttribute(pos, index.getX(i + k)).applyMatrix4(matrix);
      minY = Math.min(minY, v.y);
      maxY = Math.max(maxY, v.y);
      minZ = Math.min(minZ, v.z);
      maxZ = Math.max(maxZ, v.z);
    }
    if (maxY - minY <= MAX_HEIGHT && maxZ - minZ <= MAX_DEPTH) strips.push(i);
  }
  if (strips.length === 0) return geometry;
  // one copy of each vertex a strip uses
  const copyOf = new Map<number, number>();
  for (const i of strips)
    for (let k = 0; k < 3; k++) {
      const old = index.getX(i + k);
      if (!copyOf.has(old)) copyOf.set(old, pos.count + copyOf.size);
    }
  const out = geometry.clone();
  const total = pos.count + copyOf.size;
  // The kit's files are meshopt-compressed and quantized
  for (const name of Object.keys(geometry.attributes)) {
    const src = geometry.getAttribute(name);
    const n = src.itemSize;
    const data = new Float32Array(total * n);
    const read = (i: number): number[] => {
      const r = [src.getX(i)];
      if (n > 1) r.push(src.getY(i));
      if (n > 2) r.push(src.getZ(i));
      if (n > 3) r.push(src.getW(i));
      return r;
    };
    for (let i = 0; i < pos.count; i++) data.set(read(i), i * n);
    for (const [old, fresh] of copyOf) {
      const values = read(old);
      if (name === 'color')
        for (let c = 0; c < Math.min(3, n); c++) values[c] = (values[c] as number) * factor;
      data.set(values, fresh * n);
    }
    out.setAttribute(name, new BufferAttribute(data, n));
  }
  const idx = new Uint32Array(index.count);
  for (let i = 0; i < index.count; i++) idx[i] = index.getX(i);
  for (const i of strips)
    for (let k = 0; k < 3; k++) idx[i + k] = copyOf.get(index.getX(i + k)) as number;
  out.setIndex(new BufferAttribute(idx, 1));
  return out;
}
