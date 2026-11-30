// Test fixtures for custom characters

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseGlb, writeGlb, type GlbParts, type GltfJson, type GltfNode } from './gltfContainer';

export const ASSETS = resolve(import.meta.dirname, '../../../assets/characters');

export function readRoster(
  id: string,
  ext: 'glb' | 'vrm' = 'glb',
): { bytes: Uint8Array; parts: GlbParts } {
  const buffer = readFileSync(resolve(ASSETS, id, `${id}.${ext}`));
  const bytes = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  return { bytes, parts: parseGlb(bytes) };
}

export function renameNodes(
  parts: GlbParts,
  rename: (name: string, index: number) => string,
): GlbParts {
  const json = JSON.parse(JSON.stringify(parts.json)) as GltfJson;
  (json.nodes ?? []).forEach((node, i) => {
    node.name = rename(node.name ?? '', i);
  });
  return { json, bin: parts.bin };
}

type Vec = [number, number, number];

export interface BoneSpec {
  key: string;
  parent: string | null;
  at: Vec;
}

// A person in a T-pose, facing +Z with its left at +X (the glTF convention), as a tree of keyed
// bones
export function personBones(): BoneSpec[] {
  const out: BoneSpec[] = [
    { key: 'hips', parent: null, at: [0, 1.0, 0] },
    { key: 'spine', parent: 'hips', at: [0, 1.1, 0] },
    { key: 'chest', parent: 'spine', at: [0, 1.22, 0] },
    { key: 'upperChest', parent: 'chest', at: [0, 1.34, 0] },
    { key: 'neck', parent: 'upperChest', at: [0, 1.46, 0] },
    { key: 'head', parent: 'neck', at: [0, 1.56, 0] },
    { key: 'headTop', parent: 'head', at: [0, 1.75, 0] },
  ];
  for (const [side, s] of [
    ['left', 1],
    ['right', -1],
  ] as const) {
    const k = (n: string): string => `${side}${n}`;
    out.push(
      { key: k('Shoulder'), parent: 'upperChest', at: [0.05 * s, 1.4, 0] },
      { key: k('UpperArm'), parent: k('Shoulder'), at: [0.2 * s, 1.4, 0] },
      { key: k('LowerArm'), parent: k('UpperArm'), at: [0.45 * s, 1.4, 0] },
      { key: k('Hand'), parent: k('LowerArm'), at: [0.7 * s, 1.4, 0] },
      { key: k('UpperLeg'), parent: 'hips', at: [0.1 * s, 0.95, 0] },
      { key: k('LowerLeg'), parent: k('UpperLeg'), at: [0.1 * s, 0.5, 0] },
      { key: k('Foot'), parent: k('LowerLeg'), at: [0.1 * s, 0.08, 0] },
      { key: k('Toes'), parent: k('Foot'), at: [0.1 * s, 0.02, 0.12] },
    );
    for (const f of ['Thumb', 'Index', 'Middle', 'Ring', 'Little']) {
      for (let i = 1; i <= 3; i++) {
        out.push({
          key: `${side}${f}${i}`,
          parent: i === 1 ? k('Hand') : `${side}${f}${i - 1}`,
          at: [
            (0.74 + 0.04 * i) * s,
            1.4,
            f === 'Thumb' ? 0.03 : 0.01 * (['Index', 'Middle', 'Ring', 'Little'].indexOf(f) - 1.5),
          ],
        });
      }
    }
  }
  return out;
}

export const NAMERS: Record<string, (key: string) => string> = {
  mixamo: (key) => {
    const m = /^(left|right)(.*)$/.exec(key);
    const side = m?.[1] === 'left' ? 'Left' : 'Right';
    const rest = m?.[2] ?? '';
    const table: Record<string, string> = {
      hips: 'Hips',
      spine: 'Spine',
      chest: 'Spine1',
      upperChest: 'Spine2',
      neck: 'Neck',
      head: 'Head',
      headTop: 'HeadTop_End',
      Shoulder: 'Shoulder',
      UpperArm: 'Arm',
      LowerArm: 'ForeArm',
      Hand: 'Hand',
      UpperLeg: 'UpLeg',
      LowerLeg: 'Leg',
      Foot: 'Foot',
      Toes: 'ToeBase',
    };
    if (table[key]) return `mixamorig:${table[key]}`;
    if (m && table[rest]) return `mixamorig:${side}${table[rest]}`;
    const f = /^(Thumb|Index|Middle|Ring|Little)(\d)$/.exec(rest);
    if (m && f) return `mixamorig:${side}Hand${f[1] === 'Little' ? 'Pinky' : f[1]}${f[2]}`;
    return key;
  },
  unreal: (key) => {
    const m = /^(left|right)(.*)$/.exec(key);
    const s = m?.[1] === 'left' ? 'l' : 'r';
    const rest = m?.[2] ?? '';
    const table: Record<string, string> = {
      hips: 'pelvis',
      spine: 'spine_01',
      chest: 'spine_02',
      upperChest: 'spine_03',
      neck: 'neck_01',
      head: 'head',
      headTop: 'head_end',
    };
    const side: Record<string, string> = {
      Shoulder: 'clavicle',
      UpperArm: 'upperarm',
      LowerArm: 'lowerarm',
      Hand: 'hand',
      UpperLeg: 'thigh',
      LowerLeg: 'calf',
      Foot: 'foot',
      Toes: 'ball',
    };
    if (table[key]) return table[key] as string;
    if (m && side[rest]) return `${side[rest]}_${s}`;
    const f = /^(Thumb|Index|Middle|Ring|Little)(\d)$/.exec(rest);
    if (m && f)
      return `${f[1] === 'Little' ? 'pinky' : (f[1] as string).toLowerCase()}_0${f[2]}_${s}`;
    return key;
  },
  rigify: (key) => {
    const m = /^(left|right)(.*)$/.exec(key);
    const s = m?.[1] === 'left' ? 'L' : 'R';
    const rest = m?.[2] ?? '';
    // Rigify calls the hips "spine" and the head "spine.006"; the neck is spine.004 and .005
    const table: Record<string, string> = {
      hips: 'DEF-spine',
      spine: 'DEF-spine.001',
      chest: 'DEF-spine.002',
      upperChest: 'DEF-spine.003',
      neck: 'DEF-spine.004',
      head: 'DEF-spine.006',
      headTop: 'DEF-spine.006_end',
    };
    const side: Record<string, string> = {
      Shoulder: 'DEF-shoulder',
      UpperArm: 'DEF-upper_arm',
      LowerArm: 'DEF-forearm',
      Hand: 'DEF-hand',
      UpperLeg: 'DEF-thigh',
      LowerLeg: 'DEF-shin',
      Foot: 'DEF-foot',
      Toes: 'DEF-toe',
    };
    if (table[key]) return table[key] as string;
    if (m && side[rest]) return `${side[rest]}.${s}`;
    const f = /^(Thumb|Index|Middle|Ring|Little)(\d)$/.exec(rest);
    if (m && f)
      return `DEF-${f[1] === 'Thumb' ? 'thumb' : `f_${f[1] === 'Little' ? 'pinky' : (f[1] as string).toLowerCase()}`}.0${f[2]}.${s}`;
    return key;
  },
  daz: (key) => {
    const m = /^(left|right)(.*)$/.exec(key);
    const s = m?.[1] === 'left' ? 'l' : 'r';
    const rest = m?.[2] ?? '';
    const table: Record<string, string> = {
      hips: 'hip',
      spine: 'abdomenLower',
      chest: 'abdomenUpper',
      upperChest: 'chestUpper',
      neck: 'neckLower',
      head: 'head',
      headTop: 'head_end',
    };
    const side: Record<string, string> = {
      Shoulder: 'Collar',
      UpperArm: 'ShldrBend',
      LowerArm: 'ForearmBend',
      Hand: 'Hand',
      UpperLeg: 'ThighBend',
      LowerLeg: 'Shin',
      Foot: 'Foot',
      Toes: 'Toe',
    };
    if (table[key]) return table[key] as string;
    if (m && side[rest]) return `${s}${side[rest]}`;
    const f = /^(Thumb|Index|Middle|Ring|Little)(\d)$/.exec(rest);
    if (m && f) return `${s}${f[1]}${f[2]}`;
    return key;
  },
  biped: (key) => {
    const m = /^(left|right)(.*)$/.exec(key);
    const s = m?.[1] === 'left' ? 'L' : 'R';
    const rest = m?.[2] ?? '';
    const table: Record<string, string> = {
      hips: 'Bip01 Pelvis',
      spine: 'Bip01 Spine',
      chest: 'Bip01 Spine1',
      upperChest: 'Bip01 Spine2',
      neck: 'Bip01 Neck',
      head: 'Bip01 Head',
      headTop: 'Bip01 HeadNub',
    };
    const side: Record<string, string> = {
      Shoulder: 'Clavicle',
      UpperArm: 'UpperArm',
      LowerArm: 'Forearm',
      Hand: 'Hand',
      UpperLeg: 'Thigh',
      LowerLeg: 'Calf',
      Foot: 'Foot',
      Toes: 'Toe0',
    };
    if (table[key]) return table[key] as string;
    if (m && side[rest]) return `Bip01 ${s} ${side[rest]}`;
    return key;
  },
};

export function skeletonGltf(
  bones: BoneSpec[],
  name: (key: string) => string,
  options: { turn?: number; mirrorNames?: boolean } = {},
): GlbParts {
  const nodes: GltfNode[] = [];
  const index = new Map<string, number>();
  const parentOf = new Map<string, string | null>();
  for (const b of bones) parentOf.set(b.key, b.parent);
  const at = new Map(bones.map((b) => [b.key, b.at] as const));
  const swap = (key: string): string =>
    options.mirrorNames
      ? key
          .replace(/^left/, 'TMP')
          .replace(/^right/, 'left')
          .replace(/^TMP/, 'right')
      : key;
  const turn = ((options.turn ?? 0) * Math.PI) / 180;
  const rotate = (p: Vec): Vec => [
    p[0] * Math.cos(turn) + p[2] * Math.sin(turn),
    p[1],
    -p[0] * Math.sin(turn) + p[2] * Math.cos(turn),
  ];
  for (const b of bones) {
    index.set(b.key, nodes.length);
    const parentPos: Vec = b.parent ? (at.get(b.parent) as Vec) : [0, 0, 0];
    const world = rotate(b.at);
    const parentWorld = b.parent ? rotate(parentPos) : ([0, 0, 0] as Vec);
    nodes.push({
      name: name(swap(b.key)),
      translation: [
        world[0] - parentWorld[0],
        world[1] - parentWorld[1],
        world[2] - parentWorld[2],
      ],
      children: [],
    });
  }
  for (const b of bones) {
    if (b.parent)
      (nodes[index.get(b.parent) as number] as GltfNode).children?.push(index.get(b.key) as number);
  }
  const root = index.get(bones[0]!.key) as number;
  const meshNode = nodes.length;
  nodes.push({ name: 'Body', mesh: 0, skin: 0 });
  const json: GltfJson = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [root, meshNode] }],
    nodes,
    skins: [{ joints: bones.map((b) => index.get(b.key) as number) }],
    meshes: [{ name: 'Body', primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ count: 3 }],
  };
  return { json, bin: null };
}

/** The same person bones but laid out as a four-legged animal */
export function animalBones(options: { naming?: 'bones' | 'plain' } = {}): {
  bones: BoneSpec[];
  names: Record<string, string>;
} {
  const bones: BoneSpec[] = [
    { key: 'hips', parent: null, at: [0, 0.6, -0.4] },
    { key: 'spine1', parent: 'hips', at: [0, 0.65, -0.1] },
    { key: 'spine2', parent: 'spine1', at: [0, 0.7, 0.2] },
    { key: 'neck', parent: 'spine2', at: [0, 0.85, 0.45] },
    { key: 'head', parent: 'neck', at: [0, 1.0, 0.65] },
    { key: 'headTip', parent: 'head', at: [0, 0.95, 0.85] },
    { key: 'tail1', parent: 'hips', at: [0, 0.65, -0.6] },
    { key: 'tail2', parent: 'tail1', at: [0, 0.7, -0.8] },
    { key: 'tail3', parent: 'tail2', at: [0, 0.75, -0.95] },
    { key: 'ikFL', parent: null, at: [0.15, 0.02, 0.35] },
  ];
  for (const [side, s] of [
    ['L', 1],
    ['R', -1],
  ] as const) {
    bones.push(
      { key: `fCollar${side}`, parent: 'spine2', at: [0.1 * s, 0.7, 0.3] },
      { key: `fUpper${side}`, parent: `fCollar${side}`, at: [0.15 * s, 0.55, 0.3] },
      { key: `fLower${side}`, parent: `fUpper${side}`, at: [0.15 * s, 0.3, 0.3] },
      { key: `fPaw${side}`, parent: `fLower${side}`, at: [0.15 * s, 0.06, 0.3] },
      { key: `fToe${side}`, parent: `fPaw${side}`, at: [0.15 * s, 0.01, 0.36] },
      { key: `bUpper${side}`, parent: 'hips', at: [0.15 * s, 0.5, -0.4] },
      { key: `bLower${side}`, parent: `bUpper${side}`, at: [0.15 * s, 0.3, -0.45] },
      { key: `bPaw${side}`, parent: `bLower${side}`, at: [0.15 * s, 0.06, -0.4] },
      { key: `bToe${side}`, parent: `bPaw${side}`, at: [0.15 * s, 0.01, -0.34] },
    );
  }
  const names: Record<string, string> = {};
  for (const b of bones) {
    names[b.key] =
      options.naming === 'plain'
        ? `Bone.${String(bones.indexOf(b)).padStart(3, '0')}`
        : b.key
            .replace(/^f(Collar|Upper|Lower|Paw|Toe)([LR])$/, 'Front_$1.$2')
            .replace(/^b(Upper|Lower|Paw|Toe)([LR])$/, 'Back_$1.$2')
            .replace(
              /^(spine\d|hips|neck|head|headTip|tail\d)$/,
              (m) => m.charAt(0).toUpperCase() + m.slice(1),
            )
            .replace(/^ikFL$/, 'IK_FL');
  }
  return { bones, names };
}

export function glbBytes(parts: GlbParts): Uint8Array {
  return writeGlb(parts.json, parts.bin);
}
