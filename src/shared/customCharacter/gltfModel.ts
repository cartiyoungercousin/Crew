// What is inside a glTF, read from its JSON alone (no decoding, nothing executed)

import {
  imageBytesInBin,
  decodeDataUri,
  sniffImage,
  type GlbParts,
  type GltfJson,
  type GltfNode,
  type ImageHeader,
} from './gltfContainer';
import { stripControls } from './text';

export type Vec3 = readonly [number, number, number];

export interface NodeInfo {
  index: number;
  name: string;
  /** parent node index, or -1 for a root */
  parent: number;
  children: readonly number[];
  world: Vec3;
  isJoint: boolean;
  hasMesh: boolean;
  depth: number;
}

export interface ImageInfo {
  index: number;
  /** null for an external file that is not packed in */
  header: ImageHeader | null;
  bytes: number;
  inBin: boolean;
  usedByMaterial: boolean;
}

export interface VrmMeta {
  version: '0' | '1';
  title: string;
  author: string;
  licence: string;
  // The rest of the permission fields that matter for a reminder (commercial use,
  // redistribution...).
  notes: string[];
}

export interface ModelInfo {
  nodes: readonly NodeInfo[];
  joints: ReadonlySet<number>;
  skinCount: number;
  meshCount: number;
  meshInstances: number;
  triangles: number;
  images: readonly ImageInfo[];
  materials: readonly {
    name: string;
    color: Vec3 | null;
    alphaMode: string;
    doubleSided: boolean;
  }[];
  clips: readonly { name: string; duration: number }[];
  extensionsUsed: readonly string[];
  extensionsRequired: readonly string[];
  vrmBones: Readonly<Record<string, number>> | null;
  vrm: VrmMeta | null;
  hints: { title: string; author: string; licence: string; copyright: string };
  meshNames: readonly string[];
  crew: Record<string, unknown> | null;
}

type Mat = number[];

const IDENTITY: readonly number[] = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function mul(a: readonly number[], b: readonly number[]): Mat {
  const out = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += (a[k * 4 + r] as number) * (b[c * 4 + k] as number);
      out[c * 4 + r] = sum;
    }
  }
  return out;
}

function localMatrix(node: GltfNode): readonly number[] {
  const m = node.matrix;
  if (Array.isArray(m) && m.length === 16 && m.every((n) => Number.isFinite(n))) return m;
  const t = finite3(node.translation, 0);
  const s = finite3(node.scale, 1);
  const q = node.rotation;
  const [x, y, z, w] =
    Array.isArray(q) && q.length === 4 && q.every((n) => Number.isFinite(n))
      ? (q as [number, number, number, number])
      : [0, 0, 0, 1];
  const x2 = x + x;
  const y2 = y + y;
  const z2 = z + z;
  const xx = x * x2;
  const xy = x * y2;
  const xz = x * z2;
  const yy = y * y2;
  const yz = y * z2;
  const zz = z * z2;
  const wx = w * x2;
  const wy = w * y2;
  const wz = w * z2;
  return [
    (1 - (yy + zz)) * s[0],
    (xy + wz) * s[0],
    (xz - wy) * s[0],
    0,
    (xy - wz) * s[1],
    (1 - (xx + zz)) * s[1],
    (yz + wx) * s[1],
    0,
    (xz + wy) * s[2],
    (yz - wx) * s[2],
    (1 - (xx + yy)) * s[2],
    0,
    t[0],
    t[1],
    t[2],
    1,
  ];
}

function finite3(v: number[] | undefined, fallback: number): [number, number, number] {
  return Array.isArray(v) && v.length === 3 && v.every((n) => Number.isFinite(n))
    ? [v[0] as number, v[1] as number, v[2] as number]
    : [fallback, fallback, fallback];
}

const TRIANGLE_MODES = new Set([undefined, 4]);

export function inspectModel(parts: GlbParts): ModelInfo {
  const { json, bin } = parts;
  const rawNodes = Array.isArray(json.nodes) ? json.nodes : [];
  const count = rawNodes.length;
  const parent = new Array<number>(count).fill(-1);
  rawNodes.forEach((node, i) => {
    for (const child of node.children ?? []) {
      if (Number.isInteger(child) && child >= 0 && child < count && child !== i) parent[child] = i;
    }
  });
  const joints = new Set<number>();
  for (const skin of json.skins ?? []) {
    for (const j of skin.joints ?? [])
      if (Number.isInteger(j) && j >= 0 && j < count) joints.add(j);
  }

  // world matrices, parents first (a node's parent is found by walking up with a loop guard)
  const world = new Array<Mat | null>(count).fill(null);
  const depth = new Array<number>(count).fill(0);
  const resolve = (index: number): Mat => {
    const cached = world[index];
    if (cached) return cached;
    const chain: number[] = [];
    let at = index;
    let guard = 0;
    while (at >= 0 && !world[at] && guard++ < count + 1) {
      chain.push(at);
      at = parent[at] as number;
    }
    let m: Mat = at >= 0 && world[at] ? (world[at] as Mat) : [...IDENTITY];
    let d = at >= 0 ? (depth[at] as number) + 1 : 0;
    for (let i = chain.length - 1; i >= 0; i--) {
      const node = chain[i] as number;
      m = mul(m, localMatrix(rawNodes[node] as GltfNode));
      world[node] = m;
      depth[node] = d++;
    }
    return world[index] as Mat;
  };

  const nodes: NodeInfo[] = rawNodes.map((node, index) => {
    const m = resolve(index);
    return {
      index,
      name: typeof node.name === 'string' ? node.name : '',
      parent: parent[index] as number,
      children: (node.children ?? []).filter((c) => Number.isInteger(c) && c >= 0 && c < count),
      world: [m[12] as number, m[13] as number, m[14] as number],
      isJoint: joints.has(index),
      hasMesh: node.mesh !== undefined,
      depth: depth[index] as number,
    };
  });

  // Triangles: every mesh instance counts (a mesh used by two nodes is drawn twice).
  const meshDefs = json.meshes ?? [];
  const accessors = json.accessors ?? [];
  const trianglesOf = (meshIndex: number): number => {
    let total = 0;
    for (const p of meshDefs[meshIndex]?.primitives ?? []) {
      const accessor =
        p.indices !== undefined
          ? accessors[p.indices]
          : p.attributes?.POSITION !== undefined
            ? accessors[p.attributes.POSITION]
            : undefined;
      const n = accessor && Number.isFinite(accessor.count) ? accessor.count : 0;
      if (TRIANGLE_MODES.has(p.mode)) total += Math.floor(n / 3);
      else if (p.mode === 5 || p.mode === 6) total += Math.max(0, n - 2);
    }
    return total;
  };
  let triangles = 0;
  let meshInstances = 0;
  const meshNames: string[] = [];
  rawNodes.forEach((node) => {
    if (node.mesh === undefined || !meshDefs[node.mesh]) return;
    meshInstances++;
    triangles += trianglesOf(node.mesh);
    meshNames.push(meshDefs[node.mesh]?.name ?? node.name ?? '');
  });

  // Images
  const usedByMaterial = new Set<number>();
  const textureSource = (t: number): number | undefined => {
    const tex = json.textures?.[t];
    return tex?.source ?? Object.values(tex?.extensions ?? {})[0]?.source;
  };
  const materialDefs = json.materials ?? [];
  for (const m of materialDefs) {
    const t = m.pbrMetallicRoughness?.baseColorTexture?.index;
    const source = t !== undefined ? textureSource(t) : undefined;
    if (source !== undefined) usedByMaterial.add(source);
  }
  const images: ImageInfo[] = (json.images ?? []).map((image, index) => {
    let bytes: Uint8Array | null = imageBytesInBin(json, bin, index);
    const inBin = bytes !== null;
    if (!bytes && typeof image.uri === 'string') bytes = decodeDataUri(image.uri)?.bytes ?? null;
    return {
      index,
      header: bytes ? sniffImage(bytes) : null,
      bytes: bytes?.length ?? 0,
      inBin,
      usedByMaterial: usedByMaterial.has(index),
    };
  });

  const materials = materialDefs.map((m) => {
    const c = m.pbrMetallicRoughness?.baseColorFactor;
    return {
      name: m.name ?? '',
      color: Array.isArray(c) && c.length >= 3 ? ([c[0], c[1], c[2]] as unknown as Vec3) : null,
      alphaMode: m.alphaMode ?? 'OPAQUE',
      doubleSided: m.doubleSided === true,
    };
  });

  const clips = (json.animations ?? []).map((a, i) => {
    let duration = 0;
    for (const s of a.samplers ?? []) {
      const max = accessors[s.input]?.max?.[0];
      if (typeof max === 'number' && Number.isFinite(max)) duration = Math.max(duration, max);
    }
    return { name: a.name ?? `clip${i}`, duration };
  });

  const vrm = readVrm(json);
  return {
    nodes,
    joints,
    skinCount: (json.skins ?? []).length,
    meshCount: meshDefs.length,
    meshInstances,
    triangles,
    images,
    materials,
    clips,
    extensionsUsed: json.extensionsUsed ?? [],
    extensionsRequired: json.extensionsRequired ?? [],
    vrmBones: vrm?.bones ?? null,
    vrm: vrm?.meta ?? null,
    hints: readHints(json, vrm?.meta ?? null),
    meshNames,
    crew: readCrewExtras(rawNodes),
  };
}

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max = 200): string =>
  typeof v === 'string' ? stripControls(v).trim().slice(0, max) : '';

function readVrm(json: GltfJson): { bones: Record<string, number>; meta: VrmMeta } | null {
  const ext = json.extensions;
  if (!isRec(ext)) return null;
  const v1 = ext.VRMC_vrm;
  if (isRec(v1)) {
    const bones: Record<string, number> = {};
    const table = isRec(v1.humanoid) && isRec(v1.humanoid.humanBones) ? v1.humanoid.humanBones : {};
    for (const [name, value] of Object.entries(table)) {
      if (isRec(value) && Number.isInteger(value.node)) bones[name] = value.node as number;
    }
    const meta = isRec(v1.meta) ? v1.meta : {};
    const authors = Array.isArray(meta.authors)
      ? meta.authors.map((a) => text(a, 80)).filter(Boolean)
      : [];
    const notes: string[] = [];
    if (typeof meta.avatarPermission === 'string')
      notes.push(`Avatar use: ${text(meta.avatarPermission, 40)}`);
    if (typeof meta.commercialUsage === 'string')
      notes.push(`Commercial use: ${text(meta.commercialUsage, 40)}`);
    if (typeof meta.creditNotation === 'string')
      notes.push(`Credit: ${text(meta.creditNotation, 40)}`);
    if (typeof meta.modification === 'string')
      notes.push(`Modification: ${text(meta.modification, 40)}`);
    return {
      bones,
      meta: {
        version: '1',
        title: text(meta.name, 80),
        author: authors.join(', '),
        licence: text(meta.licenseUrl, 200) || text(meta.otherLicenseUrl, 200),
        notes,
      },
    };
  }
  const v0 = ext.VRM;
  if (isRec(v0)) {
    const bones: Record<string, number> = {};
    const list =
      isRec(v0.humanoid) && Array.isArray(v0.humanoid.humanBones) ? v0.humanoid.humanBones : [];
    for (const entry of list) {
      if (isRec(entry) && typeof entry.bone === 'string' && Number.isInteger(entry.node)) {
        bones[vrm0BoneName(entry.bone)] = entry.node as number;
      }
    }
    const meta = isRec(v0.meta) ? v0.meta : {};
    const notes: string[] = [];
    if (typeof meta.allowedUserName === 'string')
      notes.push(`Who may use it: ${text(meta.allowedUserName, 40)}`);
    if (typeof meta.commercialUssageName === 'string')
      notes.push(`Commercial use: ${text(meta.commercialUssageName, 40)}`);
    if (typeof meta.violentUssageName === 'string' && meta.violentUssageName === 'Disallow')
      notes.push('No violent use');
    if (typeof meta.sexualUssageName === 'string' && meta.sexualUssageName === 'Disallow')
      notes.push('No sexual use');
    return {
      bones,
      meta: {
        version: '0',
        title: text(meta.title, 80),
        author: text(meta.author, 80),
        licence:
          text(meta.licenseName, 80) !== '' && text(meta.licenseName, 80) !== 'Other'
            ? text(meta.licenseName, 80)
            : text(meta.otherLicenseUrl, 200),
        notes,
      },
    };
  }
  return null;
}

function vrm0BoneName(bone: string): string {
  return bone
    .replace(/ThumbProximal$/, 'ThumbMetacarpal')
    .replace(/ThumbIntermediate$/, 'ThumbProximal');
}

function readHints(
  json: GltfJson,
  vrm: VrmMeta | null,
): { title: string; author: string; licence: string; copyright: string } {
  const extras = [json.asset?.extras, json.extras, json.scenes?.[json.scene ?? 0]?.extras].find(
    isRec,
  ) as Rec | undefined;
  const sketchfab = extras ?? {};
  return {
    title: vrm?.title || text(sketchfab.title, 80),
    author: vrm?.author || text(sketchfab.author, 80),
    licence: vrm?.licence || text(sketchfab.license, 120) || text(sketchfab.licence, 120),
    copyright: text(json.asset?.copyright, 160),
  };
}

function readCrewExtras(nodes: readonly GltfNode[]): Record<string, unknown> | null {
  for (const node of nodes) {
    if (!isRec(node.extras)) continue;
    const raw = node.extras.crew;
    try {
      const parsed: unknown = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (isRec(parsed)) return parsed;
    } catch {
      // a malformed block is the same as none
    }
  }
  return null;
}
