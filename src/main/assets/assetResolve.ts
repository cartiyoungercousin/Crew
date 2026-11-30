// Pure helpers for the crew-asset:// protocol

import { resolve, sep } from 'node:path';

export const ASSET_SCHEME = 'crew-asset';

export interface AssetRoots {
  // assets/ in dev, <resources>/assets when packaged.
  assets: string;
  user: string;
}

export type ResolveResult =
  | { ok: true; file: string; root: 'assets' | 'user' }
  | { ok: false; status: 400 | 403 | 404; reason: string };

/** Folders that must never be served from the assets root */
const BLOCKED_SEGMENTS = new Set(['incoming']);

const USER_ID = /^[a-z0-9][a-z0-9_-]{0,47}$/;
// A file in a character folder: the model, its definition or a portrait.
const USER_FILE = /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,119}\.(vrm|glb|json|png|jpg|jpeg|webp)$/;

function reject(status: 400 | 403 | 404, reason: string): ResolveResult {
  return { ok: false, status, reason };
}

export function isInside(root: string, file: string): boolean {
  const base = resolve(root);
  const target = resolve(file);
  return target !== base && target.startsWith(base.endsWith(sep) ? base : base + sep);
}

export function resolveAssetUrl(rawUrl: string, roots: AssetRoots): ResolveResult {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return reject(400, 'bad url');
  }
  if (url.protocol !== `${ASSET_SCHEME}:`) return reject(400, 'wrong scheme');
  if (url.username || url.password || url.port) return reject(400, 'bad url');

  // host + pathname, e.g. "audio" + "/music/x.mp3"
  let decoded: string;
  try {
    // chromium writes a host-only url (crew-asset://manifest.json) with a trailing "/" path.
    const pathname = url.pathname === '/' ? '' : url.pathname;
    decoded = decodeURIComponent(`${url.host}${pathname}`);
  } catch {
    return reject(400, 'bad escape');
  }
  if (decoded.includes('\0')) return reject(400, 'bad character');
  if (decoded.includes('\\')) return reject(403, 'backslash');

  const segments = decoded.split('/');
  // A single trailing slash or an empty path means "a directory": never served
  if (segments.length === 0 || segments[0] === '') return reject(404, 'empty path');
  for (const segment of segments) {
    if (segment === '' || segment === '.' || segment === '..') return reject(403, 'traversal');
    if (segment.startsWith('.')) return reject(403, 'hidden file');
    if (/^[a-zA-Z]:/.test(segment)) return reject(403, 'drive letter');
  }

  let rootName: 'assets' | 'user' = 'assets';
  let rest = segments;
  if (segments[0]?.toLowerCase() === 'user') {
    rootName = 'user';
    rest = segments.slice(1);
    if (rest.length === 0) return reject(404, 'empty path');
    if (
      rest.length !== 2 ||
      !USER_ID.test(rest[0] as string) ||
      !USER_FILE.test(rest[1] as string)
    ) {
      return reject(403, 'not a character file');
    }
  } else if (segments.some((s) => BLOCKED_SEGMENTS.has(s.toLowerCase()))) {
    return reject(403, 'not served');
  }

  const root = rootName === 'user' ? roots.user : roots.assets;
  const file = resolve(root, ...rest);
  if (!isInside(root, file)) return reject(403, 'outside root');
  return { ok: true, file, root: rootName };
}

const CONTENT_TYPES: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ktx2': 'image/ktx2',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.vrm': 'model/gltf-binary',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.bin': 'application/octet-stream',
};

export function contentTypeFor(file: string): string {
  const dot = file.lastIndexOf('.');
  const ext = dot >= 0 ? file.slice(dot).toLowerCase() : '';
  return CONTENT_TYPES[ext] ?? 'application/octet-stream';
}

export type RangeResult =
  { kind: 'none' } | { kind: 'range'; start: number; end: number } | { kind: 'unsatisfiable' };

export function parseRange(header: string | null | undefined, size: number): RangeResult {
  if (!header) return { kind: 'none' };
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return { kind: 'none' };
  const [, a = '', b = ''] = match;
  if (a === '' && b === '') return { kind: 'none' };
  let start: number;
  let end: number;
  if (a === '') {
    // Suffix range: the last N bytes.
    const n = Number(b);
    if (n === 0) return { kind: 'unsatisfiable' };
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(a);
    end = b === '' ? size - 1 : Math.min(Number(b), size - 1);
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) {
    return { kind: 'unsatisfiable' };
  }
  return { kind: 'range', start, end };
}
