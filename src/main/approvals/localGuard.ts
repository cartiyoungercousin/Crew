// Request checks shared by every localhost server Crew runs (UTILITY_PASS C3 / C4)

import { timingSafeEqual } from 'node:crypto';
import type { IncomingHttpHeaders, IncomingMessage } from 'node:http';

export type GuardResult = { ok: true } | { ok: false; status: number; reason: string };

// Reject browser-originated and rebinding requests. `port` is the port the server listens on.
export function checkOriginAndHost(headers: IncomingHttpHeaders, port: number): GuardResult {
  if (headers.origin !== undefined) {
    return { ok: false, status: 403, reason: 'Browser requests are not accepted.' };
  }
  if (headers.host !== `127.0.0.1:${port}`) {
    return { ok: false, status: 403, reason: 'Wrong host.' };
  }
  return { ok: true };
}

export function bearerMatches(header: string | undefined, token: string): boolean {
  const given = Buffer.from(header?.startsWith('Bearer ') ? header.slice(7) : '', 'utf8');
  const expected = Buffer.from(token, 'utf8');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export function readBody(req: IncomingMessage, maxBytes: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Request too large.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
