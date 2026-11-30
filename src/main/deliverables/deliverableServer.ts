import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import { DELIVERABLE_SCHEME, isDeliverableId } from '@shared/deliverables/ipc';
import type { Servable } from './safeFile';
import { parseRange } from '../assets/assetResolve';

export type ServableLookup = (id: string) => Servable | { ok: false; code: 'unknown' };

const BASE: Record<string, string> = {
  'Accept-Ranges': 'bytes',
  'Cache-Control': 'no-cache',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-site',
};

const LOCKED_DOCUMENT =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; base-uri 'none'; form-action 'none'; sandbox";

function plain(status: number, text: string): Response {
  return new Response(text, {
    status,
    headers: { ...BASE, 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

export type DeliverableHandler = (request: Request) => Promise<Response>;

/** The id an address names, or null when it is not an address of this route */
export function idOfUrl(rawUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol !== `${DELIVERABLE_SCHEME}:`) return null;
  if (url.username || url.password || url.port) return null;
  const id = url.hostname.toLowerCase();
  if (!isDeliverableId(id)) return null;
  // one decorative name after the id and nothing deeper (the name is never used to find a file: the
  // id is)
  const parts = url.pathname.split('/').filter((p) => p !== '');
  return parts.length > 1 ? null : id;
}

export function createDeliverableHandler(lookup: ServableLookup): DeliverableHandler {
  return async (request) => {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: BASE });
    if (request.method !== 'GET' && request.method !== 'HEAD')
      return plain(405, 'Method not allowed');

    const id = idOfUrl(request.url);
    if (id === null) return plain(400, 'bad address');
    const found = lookup(id);
    if (!found.ok) return plain(found.code === 'blocked' ? 403 : 404, found.code);
    if (!found.type.served) return plain(415, 'not served here');

    const headers: Record<string, string> = {
      ...BASE,
      'Content-Type': found.type.mime,
      'Last-Modified': new Date(found.mtimeMs).toUTCString(),
    };
    if (found.type.viewer === 'html' || found.type.mime === 'image/svg+xml') {
      headers['Content-Security-Policy'] = LOCKED_DOCUMENT;
    }
    if (found.type.viewer === 'pdf') headers['Content-Disposition'] = 'inline';

    const size = found.size;
    const range = parseRange(request.headers.get('range'), size);
    if (range.kind === 'unsatisfiable') {
      return new Response('range not satisfiable', {
        status: 416,
        headers: {
          ...BASE,
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Range': `bytes */${size}`,
        },
      });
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
    const stream = createReadStream(found.file, { start, end });
    return new Response(Readable.toWeb(stream) as unknown as ReadableStream, { status, headers });
  };
}
