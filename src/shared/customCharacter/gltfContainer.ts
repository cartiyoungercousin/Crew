import { CUSTOM_LIMITS } from './limits';
import { ModelError, MODEL_ERRORS } from './modelError';

export interface GltfNode {
  name?: string;
  children?: number[];
  mesh?: number;
  skin?: number;
  translation?: number[];
  rotation?: number[];
  scale?: number[];
  matrix?: number[];
  extras?: unknown;
}

export interface GltfAccessor {
  count: number;
  bufferView?: number;
  max?: number[];
  min?: number[];
}

export interface GltfPrimitive {
  mode?: number;
  indices?: number;
  attributes?: Record<string, number>;
  material?: number;
  extensions?: Record<string, unknown>;
}

export interface GltfMaterial {
  name?: string;
  alphaMode?: string;
  doubleSided?: boolean;
  pbrMetallicRoughness?: { baseColorFactor?: number[]; baseColorTexture?: { index: number } };
}

export interface GltfImage {
  uri?: string;
  mimeType?: string;
  bufferView?: number;
  name?: string;
}

export interface GltfBufferView {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
  byteStride?: number;
  target?: number;
  extensions?: Record<string, unknown>;
}

export interface GltfJson {
  asset?: { version?: string; generator?: string; copyright?: string; extras?: unknown };
  scene?: number;
  scenes?: { nodes?: number[]; name?: string; extras?: unknown }[];
  nodes?: GltfNode[];
  skins?: { joints: number[]; skeleton?: number }[];
  meshes?: { name?: string; primitives?: GltfPrimitive[] }[];
  accessors?: GltfAccessor[];
  bufferViews?: GltfBufferView[];
  buffers?: { byteLength: number; uri?: string }[];
  images?: GltfImage[];
  textures?: { source?: number; extensions?: Record<string, { source?: number }> }[];
  materials?: GltfMaterial[];
  animations?: {
    name?: string;
    channels?: { sampler: number; target: { node?: number; path: string } }[];
    samplers?: { input: number; output: number }[];
  }[];
  extensionsUsed?: string[];
  extensionsRequired?: string[];
  extensions?: Record<string, unknown>;
  extras?: unknown;
}

export interface GlbParts {
  json: GltfJson;
  bin: Uint8Array | null;
}

const MAGIC_GLB = 0x46546c67; // "glTF"
const CHUNK_JSON = 0x4e4f534a; // "JSON"
const CHUNK_BIN = 0x004e4942;

const decoder = new TextDecoder('utf-8', { fatal: false });
const encoder = new TextEncoder();

export function looksLikeGltfText(bytes: Uint8Array): boolean {
  for (let i = 0; i < Math.min(bytes.length, 64); i++) {
    const c = bytes[i] as number;
    if (c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09 || (i === 0 && c === 0xef)) continue; // space, newline, BOM start
    if (c === 0xbb || c === 0xbf) continue;
    return c === 0x7b;
  }
  return false;
}

function parseJsonText(text: string): GltfJson {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ModelError('bad-json', MODEL_ERRORS.badJson);
  }
  if (typeof json !== 'object' || json === null || Array.isArray(json)) {
    throw new ModelError('bad-json', MODEL_ERRORS.badJson);
  }
  return json as GltfJson;
}

function checkVersion(json: GltfJson): void {
  const version = json.asset?.version;
  if (typeof version === 'string' && version.startsWith('1')) {
    throw new ModelError('old-gltf', MODEL_ERRORS.oldGltf);
  }
  if (typeof version !== 'string' || !version.startsWith('2')) {
    throw new ModelError('not-a-model', MODEL_ERRORS.notAModel);
  }
}

export function parseGlb(bytes: Uint8Array): GlbParts {
  if (bytes.byteLength < 20) throw new ModelError('not-a-model', MODEL_ERRORS.notAModel);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== MAGIC_GLB) {
    throw new ModelError('not-a-model', MODEL_ERRORS.notAModel);
  }
  if (view.getUint32(4, true) !== 2) throw new ModelError('old-gltf', MODEL_ERRORS.oldGltf);
  const total = view.getUint32(8, true);
  if (total > bytes.byteLength || total < 20)
    throw new ModelError('truncated', MODEL_ERRORS.truncated);

  let offset = 12;
  let jsonText: string | null = null;
  let bin: Uint8Array | null = null;
  while (offset + 8 <= total) {
    const length = view.getUint32(offset, true);
    const type = view.getUint32(offset + 4, true);
    const start = offset + 8;
    const end = start + length;
    if (end > total) throw new ModelError('truncated', MODEL_ERRORS.truncated);
    if (type === CHUNK_JSON && jsonText === null) {
      if (length > CUSTOM_LIMITS.maxJsonBytes) {
        throw new ModelError('too-complex', MODEL_ERRORS.tooComplex);
      }
      jsonText = decoder.decode(bytes.subarray(start, end));
    } else if (type === CHUNK_BIN && bin === null) {
      bin = bytes.subarray(start, end);
    }
    offset = end + ((4 - (length % 4)) % 4);
  }
  if (jsonText === null) throw new ModelError('not-a-model', MODEL_ERRORS.notAModel);
  const json = parseJsonText(jsonText);
  checkVersion(json);
  return { json, bin };
}

/** parse the text of a .gltf file */
export function parseGltfText(bytes: Uint8Array): GltfJson {
  if (bytes.byteLength > CUSTOM_LIMITS.maxJsonBytes) {
    throw new ModelError('too-complex', MODEL_ERRORS.tooComplex);
  }
  const json = parseJsonText(decoder.decode(bytes));
  checkVersion(json);
  return json;
}

export function writeGlb(json: GltfJson, bin: Uint8Array | null): Uint8Array {
  const jsonBytes = encoder.encode(JSON.stringify(json));
  const jsonPad = (4 - (jsonBytes.length % 4)) % 4;
  const binLength = bin ? bin.length : 0;
  const binPad = (4 - (binLength % 4)) % 4;
  const jsonChunk = jsonBytes.length + jsonPad;
  const binChunk = bin ? binLength + binPad : 0;
  const total = 12 + 8 + jsonChunk + (bin ? 8 + binChunk : 0);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, MAGIC_GLB, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonChunk, true);
  view.setUint32(16, CHUNK_JSON, true);
  out.set(jsonBytes, 20);
  out.fill(0x20, 20 + jsonBytes.length, 20 + jsonChunk);
  if (bin) {
    const at = 20 + jsonChunk;
    view.setUint32(at, binChunk, true);
    view.setUint32(at + 4, CHUNK_BIN, true);
    out.set(bin, at + 8);
  }
  return out;
}

export interface ImageHeader {
  mime: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/ktx2';
  width: number;
  height: number;
  alpha: boolean;
}

export function sniffImage(bytes: Uint8Array): ImageHeader | null {
  const u8 = bytes;
  if (u8.length >= 24 && u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4e && u8[3] === 0x47) {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const colourType = u8[25] ?? 0;
    return {
      mime: 'image/png',
      width: dv.getUint32(16),
      height: dv.getUint32(20),
      alpha: colourType === 4 || colourType === 6,
    };
  }
  if (u8.length >= 4 && u8[0] === 0xff && u8[1] === 0xd8) {
    let i = 2;
    while (i + 9 < u8.length) {
      if (u8[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = u8[i + 1] as number;
      if (marker === 0xff) {
        i++;
        continue;
      }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2;
        continue;
      }
      const length = ((u8[i + 2] as number) << 8) | (u8[i + 3] as number);
      const isFrame =
        marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isFrame) {
        return {
          mime: 'image/jpeg',
          height: ((u8[i + 5] as number) << 8) | (u8[i + 6] as number),
          width: ((u8[i + 7] as number) << 8) | (u8[i + 8] as number),
          alpha: false,
        };
      }
      i += 2 + length;
    }
    return null;
  }
  if (
    u8.length >= 30 &&
    u8[0] === 0x52 && // RIFF
    u8[1] === 0x49 &&
    u8[8] === 0x57 &&
    u8[9] === 0x45
  ) {
    const kind = String.fromCharCode(
      u8[12] as number,
      u8[13] as number,
      u8[14] as number,
      u8[15] as number,
    );
    if (kind === 'VP8X') {
      const w = 1 + ((u8[24] as number) | ((u8[25] as number) << 8) | ((u8[26] as number) << 16));
      const h = 1 + ((u8[27] as number) | ((u8[28] as number) << 8) | ((u8[29] as number) << 16));
      return { mime: 'image/webp', width: w, height: h, alpha: ((u8[20] as number) & 0x10) !== 0 };
    }
    if (kind === 'VP8 ') {
      const w = ((u8[26] as number) | ((u8[27] as number) << 8)) & 0x3fff;
      const h = ((u8[28] as number) | ((u8[29] as number) << 8)) & 0x3fff;
      return { mime: 'image/webp', width: w, height: h, alpha: false };
    }
    if (kind === 'VP8L') {
      const b = u8.subarray(21, 25);
      const bits =
        (b[0] as number) |
        ((b[1] as number) << 8) |
        ((b[2] as number) << 16) |
        ((b[3] as number) << 24);
      return {
        mime: 'image/webp',
        width: (bits & 0x3fff) + 1,
        height: ((bits >>> 14) & 0x3fff) + 1,
        alpha: true,
      };
    }
    return null;
  }
  // KTX2: «KTX 20»
  if (u8.length >= 24 && u8[0] === 0xab && u8[1] === 0x4b && u8[2] === 0x54 && u8[3] === 0x58) {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    return {
      mime: 'image/ktx2',
      width: dv.getUint32(20, true),
      height: dv.getUint32(24, true),
      alpha: false,
    };
  }
  return null;
}

export function imageBytesInBin(
  json: GltfJson,
  bin: Uint8Array | null,
  index: number,
): Uint8Array | null {
  const image = json.images?.[index];
  if (!image || image.bufferView === undefined || !bin) return null;
  const view = json.bufferViews?.[image.bufferView];
  if (!view) return null;
  const start = view.byteOffset ?? 0;
  const end = start + view.byteLength;
  if (start < 0 || end > bin.length) return null;
  return bin.subarray(start, end);
}

const DATA_URI = /^data:([^;,]*)(;base64)?,/;

/** Decode a `data:` URI to bytes (null when it is not one) */
export function decodeDataUri(uri: string): { bytes: Uint8Array; mime: string } | null {
  const m = DATA_URI.exec(uri);
  if (!m) return null;
  const body = uri.slice(m[0].length);
  const mime = m[1] || 'application/octet-stream';
  if (m[2]) {
    const raw = atob(body.replace(/\s/g, ''));
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return { bytes: out, mime };
  }
  return { bytes: encoder.encode(decodeURIComponent(body)), mime };
}

export function isSafeRelativeUri(uri: string): boolean {
  if (uri === '' || uri.length > 512) return false;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(uri)) return false;
  if (uri.startsWith('/') || uri.startsWith('\\') || uri.includes('\\') || uri.includes('\0'))
    return false;
  let decoded: string;
  try {
    decoded = decodeURIComponent(uri);
  } catch {
    return false;
  }
  if (decoded.includes('\\') || decoded.includes('\0')) return false;
  return decoded.split('/').every((s) => s !== '' && s !== '.' && s !== '..');
}

const align4 = (n: number): number => (n + 3) & ~3;

export function packGltf(
  json: GltfJson,
  read: (uri: string) => Uint8Array | null,
  maxBytes: number = CUSTOM_LIMITS.maxFileBytes,
): Uint8Array {
  const parts: Uint8Array[] = [];
  let size = 0;
  const push = (bytes: Uint8Array): number => {
    const at = size;
    parts.push(bytes);
    size += bytes.length;
    const pad = align4(size) - size;
    if (pad > 0) {
      parts.push(new Uint8Array(pad));
      size += pad;
    }
    if (size > maxBytes) throw new ModelError('too-big', MODEL_ERRORS.tooBig(size, maxBytes));
    return at;
  };
  const fetchUri = (uri: string): Uint8Array => {
    const data = decodeDataUri(uri);
    if (data) return data.bytes;
    if (!isSafeRelativeUri(uri)) throw new ModelError('unsafe-path', MODEL_ERRORS.unsafePath);
    const bytes = read(uri);
    if (!bytes) throw new ModelError('external', MODEL_ERRORS.external(uri));
    return bytes;
  };

  const out: GltfJson = { ...json };
  const bufferOffsets: number[] = [];
  (json.buffers ?? []).forEach((buffer, i) => {
    if (buffer.uri === undefined) {
      // A .gltf may leave the first buffer to a .glb's binary chunk; as a .gltf it must have a uri
      throw new ModelError('external', MODEL_ERRORS.external(`buffer ${i}`));
    }
    const bytes = fetchUri(buffer.uri);
    bufferOffsets[i] = push(bytes);
  });
  const views = (json.bufferViews ?? []).map((v) => ({
    ...v,
    buffer: 0,
    byteOffset: (bufferOffsets[v.buffer] ?? 0) + (v.byteOffset ?? 0),
  }));
  const images = (json.images ?? []).map((image) => {
    const { uri, ...rest } = image;
    if (uri === undefined) return image;
    const bytes = fetchUri(uri);
    const header = sniffImage(bytes);
    if (!header) throw new ModelError('not-a-model', MODEL_ERRORS.notAModel);
    const at = push(bytes);
    views.push({ buffer: 0, byteOffset: at, byteLength: bytes.length });
    return { ...rest, bufferView: views.length - 1, mimeType: header.mime };
  });
  out.bufferViews = views;
  out.images = images;
  const bin = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    bin.set(part, at);
    at += part.length;
  }
  out.buffers = [{ byteLength: size }];
  return writeGlb(out, size > 0 ? bin : null);
}

export interface ImageReplacement {
  bytes: Uint8Array;
  mime: 'image/png' | 'image/jpeg' | 'image/webp';
}

interface MeshoptBlock {
  buffer?: number;
  byteOffset?: number;
  byteLength: number;
  fallback?: boolean;
}
const meshoptOf = (view: GltfBufferView): MeshoptBlock | undefined =>
  (view.extensions as Record<string, MeshoptBlock> | undefined)?.EXT_meshopt_compression;

export function replaceImageData(
  parts: GlbParts,
  replacements: ReadonlyMap<number, ImageReplacement>,
): GlbParts {
  const { json, bin } = parts;
  const views = json.bufferViews ?? [];
  if (!bin || replacements.size === 0) return parts;
  const key = (start: number, length: number): string => `${start}:${length}`;
  const ranges = new Map<string, { start: number; length: number }>();
  const add = (start: number, length: number): void => {
    if (start < 0 || length < 0 || start + length > bin.length)
      throw new RangeError('range outside the binary chunk');
    ranges.set(key(start, length), { start, length });
  };
  try {
    for (const view of views) {
      const ext = meshoptOf(view);
      const extData = ext !== undefined && ext.buffer === 0;
      if (view.buffer === 0) add(view.byteOffset ?? 0, view.byteLength);
      else if (!extData) return parts;
      if (extData && ext) add(ext.byteOffset ?? 0, ext.byteLength);
    }
  } catch {
    return parts;
  }
  const replaced = new Map<string, Uint8Array>();
  (json.images ?? []).forEach((image, i) => {
    const r = replacements.get(i);
    const view = image.bufferView !== undefined ? views[image.bufferView] : undefined;
    if (r && view && view.buffer === 0)
      replaced.set(key(view.byteOffset ?? 0, view.byteLength), r.bytes);
  });
  if (replaced.size === 0) return parts;
  // New positions, in the old order.
  const chunks: Uint8Array[] = [];
  const moved = new Map<string, { at: number; length: number }>();
  let size = 0;
  for (const [k, range] of [...ranges].sort((a, b) => a[1].start - b[1].start)) {
    const bytes = replaced.get(k) ?? bin.subarray(range.start, range.start + range.length);
    const at = align4(size);
    if (at > size) chunks.push(new Uint8Array(at - size));
    chunks.push(bytes);
    size = at + bytes.length;
    moved.set(k, { at, length: bytes.length });
  }
  const total = align4(size);
  if (total > size) chunks.push(new Uint8Array(total - size));
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  const nextViews = views.map((view) => {
    const next: GltfBufferView = { ...view };
    if (view.buffer === 0) {
      const m = moved.get(key(view.byteOffset ?? 0, view.byteLength));
      if (m) {
        next.byteOffset = m.at;
        next.byteLength = m.length;
      }
    }
    const ext = meshoptOf(view);
    if (ext && ext.buffer === 0) {
      const m = moved.get(key(ext.byteOffset ?? 0, ext.byteLength));
      if (m) {
        next.extensions = {
          ...view.extensions,
          EXT_meshopt_compression: { ...ext, byteOffset: m.at, byteLength: m.length },
        };
      }
    }
    return next;
  });
  const nextImages = (json.images ?? []).map((image, i) => {
    const r = replacements.get(i);
    return r ? { ...image, mimeType: r.mime } : image;
  });
  const buffers = (json.buffers ?? []).map((b, i) => (i === 0 ? { ...b, byteLength: total } : b));
  return { json: { ...json, bufferViews: nextViews, images: nextImages, buffers }, bin: out };
}
