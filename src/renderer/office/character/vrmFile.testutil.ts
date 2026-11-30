import { readFileSync } from 'node:fs';
import { Matrix4, Quaternion, Vector3 } from 'three';
import type { ShapeInput, SkinSample } from './modestyShape';

export interface Gltf {
  json: {
    nodes: {
      name?: string;
      children?: number[];
      translation?: number[];
      rotation?: number[];
      scale?: number[];
      mesh?: number;
      skin?: number;
    }[];
    meshes: {
      name?: string;
      primitives: { attributes: Record<string, number>; material?: number; indices?: number }[];
    }[];
    materials: { name?: string }[];
    accessors: {
      bufferView: number;
      byteOffset?: number;
      componentType: number;
      count: number;
      type: string;
      normalized?: boolean;
    }[];
    bufferViews: { byteOffset?: number; byteStride?: number }[];
    skins: { joints: number[] }[];
    extensions: { VRM: { humanoid: { humanBones: { bone: string; node: number }[] } } };
  };
  bin: Buffer;
}

export function readGlb(path: string): Gltf {
  const b = readFileSync(path);
  const jsonLength = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + jsonLength).toString('utf8')) as Gltf['json'];
  const bin = b.subarray(20 + jsonLength + 8);
  return { json, bin };
}

const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

export function readAccessor(g: Gltf, index: number): number[] {
  const acc = g.json.accessors[index]!;
  const view = g.json.bufferViews[acc.bufferView]!;
  const n = COMPONENTS[acc.type]!;
  const bytes = { 5126: 4, 5125: 4, 5123: 2, 5121: 1 }[acc.componentType]!;
  const stride = view.byteStride ?? n * bytes;
  const base = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const out: number[] = [];
  for (let i = 0; i < acc.count; i++) {
    for (let k = 0; k < n; k++) {
      const at = base + i * stride + k * bytes;
      let v: number;
      if (acc.componentType === 5126) v = g.bin.readFloatLE(at);
      else if (acc.componentType === 5125) v = g.bin.readUInt32LE(at);
      else if (acc.componentType === 5123) v = g.bin.readUInt16LE(at);
      else v = g.bin.readUInt8(at);
      if (acc.normalized) v /= acc.componentType === 5123 ? 65535 : 255;
      out.push(v);
    }
  }
  return out;
}

export function nodeWorld(g: Gltf): Matrix4[] {
  const parent = new Map<number, number>();
  g.json.nodes.forEach((n, i) => n.children?.forEach((c) => parent.set(c, i)));
  const local = g.json.nodes.map((n) =>
    new Matrix4().compose(
      new Vector3().fromArray(n.translation ?? [0, 0, 0]),
      new Quaternion().fromArray(n.rotation ?? [0, 0, 0, 1]),
      new Vector3().fromArray(n.scale ?? [1, 1, 1]),
    ),
  );
  const world: (Matrix4 | null)[] = g.json.nodes.map(() => null);
  const get = (i: number): Matrix4 => {
    if (world[i]) return world[i]!;
    const p = parent.get(i);
    world[i] = p === undefined ? local[i]!.clone() : get(p).clone().multiply(local[i]!);
    return world[i]!;
  };
  g.json.nodes.forEach((_, i) => get(i));
  return world as Matrix4[];
}

export function inputOf(file: string): { input: ShapeInput; hasSkirt: boolean } {
  const g = readGlb(file);
  const world = nodeWorld(g);
  const bones = new Map(g.json.extensions.VRM.humanoid.humanBones.map((b) => [b.bone, b.node]));
  const at = (bone: string) => new Vector3().setFromMatrixPosition(world[bones.get(bone)!]!);
  const hipsNode = bones.get('hips')!;
  const upperL = bones.get('leftUpperLeg')!;
  const upperR = bones.get('rightUpperLeg')!;

  const hasSkirt = g.json.nodes.some((n) => /skirt/i.test(n.name ?? ''));
  const skin: SkinSample[] = [];
  let hemY: number | null = null;
  g.json.nodes.forEach((node) => {
    if (node.mesh === undefined || node.skin === undefined) return;
    const joints = g.json.skins[node.skin]!.joints;
    for (const prim of g.json.meshes[node.mesh]!.primitives) {
      const material = g.json.materials[prim.material ?? 0]?.name ?? '';
      const isSkin = /skin/i.test(material) && /body/i.test(material);
      const isSkirt = /bottoms|onepi?e?ce?|skirt|dress/i.test(material);
      if (!isSkin && !isSkirt) continue;
      const pos = readAccessor(g, prim.attributes.POSITION!);
      // The primitives of one mesh share a vertex buffer: only the vertices this one draws count
      const used = [...new Set(prim.indices === undefined ? [] : readAccessor(g, prim.indices))];
      if (isSkirt) {
        // only cloth that follows a skirt bone (the one-piece dresses also hold leggings and
        // sleeves)
        const jointsOf = readAccessor(g, prim.attributes.JOINTS_0!);
        const weightsOf = readAccessor(g, prim.attributes.WEIGHTS_0!);
        let lowestCloth: number | null = null;
        for (const i of used) {
          let cloth = 0;
          for (let k = 0; k < 4; k++) {
            const name = g.json.nodes[joints[jointsOf[i * 4 + k]!]!]?.name ?? '';
            if (/skirt/i.test(name)) cloth += weightsOf[i * 4 + k]!;
          }
          if (cloth >= 0.5) lowestCloth = Math.min(lowestCloth ?? Infinity, pos[i * 3 + 1]!);
        }
        if (lowestCloth !== null) hemY = Math.min(hemY ?? Infinity, lowestCloth);
      }
      if (!isSkin) continue;
      const j = readAccessor(g, prim.attributes.JOINTS_0!);
      const w = readAccessor(g, prim.attributes.WEIGHTS_0!);
      for (const i of used) {
        const weights = [0, 0, 0];
        for (let k = 0; k < 4; k++) {
          const joint = joints[j[i * 4 + k]!];
          const slot = [hipsNode, upperL, upperR].indexOf(joint!);
          if (slot >= 0) weights[slot]! += w[i * 4 + k]!;
        }
        if (weights[0]! + weights[1]! + weights[2]! < 0.5) continue;
        skin.push({
          p: new Vector3(pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!),
          wHips: weights[0]!,
          wLeft: weights[1]!,
          wRight: weights[2]!,
        });
      }
    }
  });
  return {
    hasSkirt,
    input: {
      hipL: at('leftUpperLeg'),
      hipR: at('rightUpperLeg'),
      kneeL: at('leftLowerLeg'),
      kneeR: at('rightLowerLeg'),
      skin,
      hemY,
    },
  };
}

// Rest-pose world position of a humanoid bone (file coordinates: the model faces -Z).
export function bonePositions(file: string): Record<string, Vector3> {
  const g = readGlb(file);
  const world = nodeWorld(g);
  const out: Record<string, Vector3> = {};
  for (const b of g.json.extensions.VRM.humanoid.humanBones) {
    out[b.bone] = new Vector3().setFromMatrixPosition(world[b.node]!);
  }
  return out;
}
