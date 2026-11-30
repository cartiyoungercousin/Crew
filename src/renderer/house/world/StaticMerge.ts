import {
  BufferAttribute,
  BufferGeometry,
  Matrix3,
  Matrix4,
  Mesh,
  type Material,
  type MeshBasicMaterial,
} from 'three';

export interface MergeInput {
  geometry: BufferGeometry;
  material: Material;
  matrices: readonly Matrix4[];
}

interface Bucket {
  material: Material;
  positions: number[][];
  normals: number[][];
  uvs: number[][];
  colors: number[][];
  indices: number[][];
  vertexCount: number;
  withUv: boolean;
  withColor: boolean;
}

const _p = new Matrix4();
const _n = new Matrix3();

function hasMap(material: Material): boolean {
  const m = material as MeshBasicMaterial;
  return !!m.map || !!m.alphaMap;
}

function usesVertexColors(material: Material): boolean {
  return (material as MeshBasicMaterial).vertexColors === true;
}

// bake parts into one mesh per material. The meshes are returned (the caller adds and disposes
// them).
export function mergeByMaterial(
  inputs: readonly MergeInput[],
  options: {
    castShadow: (material: Material) => boolean;
    receiveShadow: (material: Material) => boolean;
  },
): Mesh[] {
  const buckets = new Map<Material, Bucket>();
  for (const input of inputs) {
    const pos = input.geometry.getAttribute('position');
    if (!pos) continue;
    const nrm = input.geometry.getAttribute('normal');
    const uv = input.geometry.getAttribute('uv');
    const col = input.geometry.getAttribute('color');
    const index = input.geometry.getIndex();
    let b = buckets.get(input.material);
    if (!b) {
      b = {
        material: input.material,
        positions: [],
        normals: [],
        uvs: [],
        colors: [],
        indices: [],
        vertexCount: 0,
        withUv: hasMap(input.material),
        withColor: usesVertexColors(input.material),
      };
      buckets.set(input.material, b);
    }
    for (const matrix of input.matrices) {
      _p.copy(matrix);
      _n.getNormalMatrix(_p);
      const n = pos.count;
      const p = new Array<number>(n * 3);
      const q = new Array<number>(n * 3);
      for (let i = 0; i < n; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        const e = _p.elements;
        p[i * 3] = e[0]! * x + e[4]! * y + e[8]! * z + e[12]!;
        p[i * 3 + 1] = e[1]! * x + e[5]! * y + e[9]! * z + e[13]!;
        p[i * 3 + 2] = e[2]! * x + e[6]! * y + e[10]! * z + e[14]!;
        if (nrm) {
          const nx = nrm.getX(i);
          const ny = nrm.getY(i);
          const nz = nrm.getZ(i);
          const m = _n.elements;
          let tx = m[0]! * nx + m[3]! * ny + m[6]! * nz;
          let ty = m[1]! * nx + m[4]! * ny + m[7]! * nz;
          let tz = m[2]! * nx + m[5]! * ny + m[8]! * nz;
          const len = Math.hypot(tx, ty, tz) || 1;
          tx /= len;
          ty /= len;
          tz /= len;
          q[i * 3] = tx;
          q[i * 3 + 1] = ty;
          q[i * 3 + 2] = tz;
        } else {
          q[i * 3] = 0;
          q[i * 3 + 1] = 1;
          q[i * 3 + 2] = 0;
        }
      }
      b.positions.push(p);
      b.normals.push(q);
      if (b.withUv) {
        const u = new Array<number>(n * 2);
        for (let i = 0; i < n; i++) {
          u[i * 2] = uv ? uv.getX(i) : 0;
          u[i * 2 + 1] = uv ? uv.getY(i) : 0;
        }
        b.uvs.push(u);
      }
      if (b.withColor) {
        const c = new Array<number>(n * 3);
        for (let i = 0; i < n; i++) {
          c[i * 3] = col ? col.getX(i) : 1;
          c[i * 3 + 1] = col ? col.getY(i) : 1;
          c[i * 3 + 2] = col ? col.getZ(i) : 1;
        }
        b.colors.push(c);
      }
      const base = b.vertexCount;
      const idx: number[] = [];
      if (index) for (let i = 0; i < index.count; i++) idx.push(index.getX(i) + base);
      else for (let i = 0; i < n; i++) idx.push(i + base);
      // a mirrored instance (a negative determinant) flips its winding: restore it
      if (_p.determinant() < 0)
        for (let i = 0; i + 2 < idx.length; i += 3)
          [idx[i + 1], idx[i + 2]] = [idx[i + 2]!, idx[i + 1]!];
      b.indices.push(idx);
      b.vertexCount += n;
    }
  }
  const meshes: Mesh[] = [];
  for (const b of buckets.values()) {
    if (b.vertexCount === 0) continue;
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      'position',
      new BufferAttribute(Float32Array.from(b.positions.flat()), 3),
    );
    geometry.setAttribute('normal', new BufferAttribute(Float32Array.from(b.normals.flat()), 3));
    if (b.withUv)
      geometry.setAttribute('uv', new BufferAttribute(Float32Array.from(b.uvs.flat()), 2));
    if (b.withColor)
      geometry.setAttribute('color', new BufferAttribute(Float32Array.from(b.colors.flat()), 3));
    const flat = b.indices.flat();
    geometry.setIndex(
      new BufferAttribute(
        b.vertexCount > 65535 ? Uint32Array.from(flat) : Uint16Array.from(flat),
        1,
      ),
    );
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    const mesh = new Mesh(geometry, b.material);
    mesh.castShadow = options.castShadow(b.material);
    mesh.receiveShadow = options.receiveShadow(b.material);
    mesh.matrixAutoUpdate = false;
    mesh.frustumCulled = true;
    meshes.push(mesh);
  }
  return meshes;
}
