import {
  Mesh,
  type BufferGeometry,
  type Material,
  type Object3D,
  type Skeleton,
  type Texture,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils, type VRM } from '@pixiv/three-vrm';

export interface VrmLoadOptions {
  maxTextureSize?: number;
  /** Every other texture (face, eyes, hair, matcaps) is capped at this (default 512) */
  detailTextureSize?: number;
  /** Drop normal maps (default true) */
  dropNormalMaps?: boolean;
}

export interface VrmLoadStats {
  fileBytes: number;
  fetchMs: number;
  parseMs: number;
  /** removeUnnecessaryVertices / combineSkeletons / combineMorphs and the texture downscale */
  processMs: number;
  totalMs: number;
  materials: number;
  meshes: number;
  triangles: number;
  bones: number;
  textures: number;
  textureBytesRaw: number;
  textureBytes: number;
  maxTextureSize: number;
  detailTextureSize: number;
}

export interface ParsedVrm {
  vrm: VRM;
  stats: VrmLoadStats;
}

const TEXTURE_SLOTS = [
  'map',
  'emissiveMap',
  'normalMap',
  'shadeMultiplyTexture',
  'shadingShiftTexture',
  'matcapTexture',
  'rimMultiplyTexture',
  'outlineWidthMultiplyTexture',
  'uvAnimationMaskTexture',
] as const;

const now = (): number => performance.now();

function gpuBytes(width: number, height: number): number {
  return Math.round(width * height * 4 * (4 / 3));
}

function imageSize(texture: Texture): { width: number; height: number } {
  const image = texture.image as { width?: number; height?: number } | null;
  return { width: image?.width ?? 0, height: image?.height ?? 0 };
}

function materialsOf(root: Object3D): Material[] {
  const set = new Set<Material>();
  root.traverse((o) => {
    const m = (o as Mesh).material as Material | Material[] | undefined;
    if (Array.isArray(m)) for (const x of m) set.add(x);
    else if (m) set.add(m);
  });
  return [...set];
}

function texturesOf(material: Material): Texture[] {
  const out: Texture[] = [];
  const record = material as unknown as Record<string, unknown>;
  for (const slot of TEXTURE_SLOTS) {
    const t = record[slot] as Texture | null | undefined;
    if (t && (t as Texture).isTexture) out.push(t);
  }
  return out;
}

// A texture's image, shared by every Texture that uses the same source (counted once for memory).
function uniqueBySource(textures: Iterable<Texture>): Texture[] {
  const seen = new Set<unknown>();
  const out: Texture[] = [];
  for (const t of textures) {
    if (seen.has(t.source)) continue;
    seen.add(t.source);
    out.push(t);
  }
  return out;
}

async function downscale(texture: Texture, maxSize: number): Promise<void> {
  const { width, height } = imageSize(texture);
  if (width <= maxSize && height <= maxSize) return;
  const k = maxSize / Math.max(width, height);
  const w = Math.max(1, Math.round(width * k));
  const h = Math.max(1, Math.round(height * k));
  const source = texture.image as ImageBitmap | HTMLImageElement | HTMLCanvasElement;
  try {
    const resized = await createImageBitmap(source as ImageBitmap, {
      resizeWidth: w,
      resizeHeight: h,
      resizeQuality: 'high',
      premultiplyAlpha: 'none',
      colorSpaceConversion: 'none',
    });
    const old = texture.image as { close?: () => void };
    texture.image = resized;
    texture.needsUpdate = true;
    old.close?.();
  } catch {
    // Keep the full-size image: slower, but correct.
  }
}

/** Reduce a freshly parsed VRM and measure it. Mutates the model. */
async function slim(
  vrm: VRM,
  options: Required<VrmLoadOptions>,
): Promise<
  Pick<
    VrmLoadStats,
    'materials' | 'meshes' | 'triangles' | 'bones' | 'textures' | 'textureBytesRaw' | 'textureBytes'
  >
> {
  const materials = materialsOf(vrm.scene);
  const textures = new Set<Texture>();
  const all = new Set<Texture>();
  for (const m of materials) for (const t of texturesOf(m)) all.add(t);
  let rawBytes = 0;
  // Decide each image's target size from its ORIGINAL size: the big atlases keep more detail
  const target = new Map<unknown, number>();
  for (const t of uniqueBySource(all)) {
    const { width, height } = imageSize(t);
    rawBytes += gpuBytes(width, height);
    const big = Math.max(width, height) >= 2048;
    target.set(
      t.source,
      big ? options.maxTextureSize : Math.min(options.detailTextureSize, options.maxTextureSize),
    );
  }
  if (options.dropNormalMaps) {
    for (const m of materials) {
      const std = m as unknown as { normalMap?: Texture | null };
      if (std.normalMap) {
        std.normalMap = null;
        m.needsUpdate = true;
      }
    }
  }
  for (const m of materials) for (const t of texturesOf(m)) textures.add(t);
  // One resize per image: textures that share an image share its (downscaled) pixels.
  await Promise.all(
    uniqueBySource(textures).map((t) =>
      downscale(t, target.get(t.source) ?? options.maxTextureSize),
    ),
  );
  let bytes = 0;
  for (const t of uniqueBySource(textures)) {
    const { width, height } = imageSize(t);
    bytes += gpuBytes(width, height);
  }

  let meshes = 0;
  let triangles = 0;
  const skeletons = new Set<Skeleton>();
  vrm.scene.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    meshes++;
    const g = mesh.geometry as BufferGeometry;
    triangles += (g.index ? g.index.count : (g.attributes.position?.count ?? 0)) / 3;
    const skinned = o as unknown as { skeleton?: Skeleton };
    if (skinned.skeleton) skeletons.add(skinned.skeleton);
  });
  let bones = 0;
  for (const s of skeletons) bones += s.bones.length;
  return {
    materials: materials.length,
    meshes,
    triangles: Math.round(triangles),
    bones,
    textures: uniqueBySource(textures).length,
    textureBytesRaw: rawBytes,
    textureBytes: bytes,
  };
}

// Read a file over crew-asset:// (or any fetchable URL).
export async function fetchBytes(url: string): Promise<{ buffer: ArrayBuffer; ms: number }> {
  const t0 = now();
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not read ${url} (HTTP ${response.status}).`);
  const buffer = await response.arrayBuffer();
  return { buffer, ms: now() - t0 };
}

export async function parseVrm(
  buffer: ArrayBuffer,
  options: VrmLoadOptions = {},
  fetchMs = 0,
): Promise<ParsedVrm> {
  const opts: Required<VrmLoadOptions> = {
    maxTextureSize: options.maxTextureSize ?? 1024,
    detailTextureSize: options.detailTextureSize ?? 512,
    dropNormalMaps: options.dropNormalMaps ?? true,
  };
  const t0 = now();
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser, { autoUpdateHumanBones: true }));
  const gltf = await loader.parseAsync(buffer, '');
  const vrm = gltf.userData.vrm as VRM | undefined;
  if (!vrm) throw new Error('This file is a 3D model, but not a VRM character.');
  const t1 = now();

  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  VRMUtils.combineSkeletons(gltf.scene);
  VRMUtils.combineMorphs(vrm);
  const measured = await slim(vrm, opts);
  const t2 = now();

  return {
    vrm,
    stats: {
      fileBytes: buffer.byteLength,
      fetchMs,
      parseMs: t1 - t0,
      processMs: t2 - t1,
      totalMs: fetchMs + (t2 - t0),
      maxTextureSize: opts.maxTextureSize,
      detailTextureSize: opts.detailTextureSize,
      ...measured,
    },
  };
}
