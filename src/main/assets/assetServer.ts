import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import {
  contentTypeFor,
  isInside,
  parseRange,
  resolveAssetUrl,
  type AssetRoots,
} from './assetResolve';

const BASE_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges',
  'Accept-Ranges': 'bytes',
  'Cache-Control': 'no-cache',
  'X-Content-Type-Options': 'nosniff',
};

function plain(status: number, text: string, extra: Record<string, string> = {}): Response {
  return new Response(text, {
    status,
    headers: { ...BASE_HEADERS, 'Content-Type': 'text/plain; charset=utf-8', ...extra },
  });
}

export type AssetHandler = (request: Request) => Promise<Response>;

export function createAssetHandler(roots: AssetRoots): AssetHandler {
  return async (request) => {
    if (request.method === 'OPTIONS')
      return new Response(null, { status: 204, headers: BASE_HEADERS });
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return plain(405, 'Method not allowed', { Allow: 'GET, HEAD, OPTIONS' });
    }

    const resolved = resolveAssetUrl(request.url, roots);
    if (!resolved.ok) return plain(resolved.status, resolved.reason);

    const root = resolved.root === 'user' ? roots.user : roots.assets;
    let file: string;
    let size: number;
    let mtime: Date;
    try {
      // Resolve symlinks and check again: a link inside assets/ must not lead outside it
      const [realFile, realRoot] = await Promise.all([realpath(resolved.file), realpath(root)]);
      if (!isInside(realRoot, realFile)) return plain(403, 'outside root');
      const info = await stat(realFile);
      if (!info.isFile()) return plain(404, 'not found');
      file = realFile;
      size = info.size;
      mtime = info.mtime;
    } catch {
      return plain(404, 'not found');
    }

    const headers: Record<string, string> = {
      ...BASE_HEADERS,
      'Content-Type': contentTypeFor(file),
      'Last-Modified': mtime.toUTCString(),
    };

    const range = parseRange(request.headers.get('range'), size);
    if (range.kind === 'unsatisfiable') {
      return plain(416, 'range not satisfiable', { 'Content-Range': `bytes */${size}` });
    }

    let status = 200;
    let start = 0;
    let end = size - 1;
    if (range.kind === 'range') {
      status = 206;
      start = range.start;
      end = range.end;
      headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    }
    const length = size === 0 ? 0 : end - start + 1;
    headers['Content-Length'] = String(length);

    if (request.method === 'HEAD' || length === 0) return new Response(null, { status, headers });

    const stream = createReadStream(file, { start, end });
    return new Response(Readable.toWeb(stream) as unknown as ReadableStream, { status, headers });
  };
}
