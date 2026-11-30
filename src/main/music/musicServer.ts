// The request handler behind crew-music://lib/<id>

import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { extname } from 'node:path';
import { Readable } from 'node:stream';
import { isMusicTrackId, MUSIC_HOST, MUSIC_SCHEME } from '@shared/music/types';
import { parseRange } from '../assets/assetResolve';
import { isInsideFolder, isMusicExtension } from './musicScan';

export interface MusicLookup {
  (id: string): { file: string; root: string } | null;
}

const BASE: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges',
  'Accept-Ranges': 'bytes',
  'Cache-Control': 'no-cache',
  'X-Content-Type-Options': 'nosniff',
};

const MIME: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg; codecs=opus',
  '.flac': 'audio/flac',
  '.wav': 'audio/wav',
};

function plain(status: number, text: string, extra: Record<string, string> = {}): Response {
  return new Response(text, {
    status,
    headers: { ...BASE, 'Content-Type': 'text/plain; charset=utf-8', ...extra },
  });
}

export function trackIdOfUrl(rawUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol !== `${MUSIC_SCHEME}:`) return null;
  if (url.hostname !== MUSIC_HOST || url.username || url.password || url.port) return null;
  if (url.search !== '' && url.search !== '?') return null;
  const parts = url.pathname.split('/').filter((p) => p !== '');
  if (parts.length !== 1 || url.pathname.replace(/\/$/, '') !== `/${parts[0]}`) return null;
  const id = parts[0]!;
  return isMusicTrackId(id) ? id : null;
}

export type MusicHandler = (request: Request) => Promise<Response>;

export function createMusicHandler(lookup: MusicLookup): MusicHandler {
  return async (request) => {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: BASE });
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return plain(405, 'Method not allowed', { Allow: 'GET, HEAD, OPTIONS' });
    }
    const id = trackIdOfUrl(request.url);
    if (id === null) return plain(400, 'bad address');
    const known = lookup(id);
    if (!known) return plain(404, 'not found');

    let file: string;
    let size: number;
    let mtime: Date;
    try {
      const [real, root] = await Promise.all([realpath(known.file), realpath(known.root)]);
      if (!isInsideFolder(root, real)) return plain(403, 'outside the music folder');
      if (!isMusicExtension(extname(real))) return plain(415, 'not music');
      const info = await stat(real);
      if (!info.isFile()) return plain(404, 'not found');
      file = real;
      size = info.size;
      mtime = info.mtime;
    } catch {
      return plain(404, 'not found');
    }

    const headers: Record<string, string> = {
      ...BASE,
      'Content-Type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream',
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
