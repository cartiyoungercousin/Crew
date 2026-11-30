import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { downloadVerified } from './downloader';

const sha1 = (b: Uint8Array) => createHash('sha1').update(b).digest('hex');
const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

function fakeFetch(
  body: Uint8Array,
  options: {
    status?: number;
    chunk?: number;
    contentLength?: number | null;
    failAfter?: number;
  } = {},
): typeof fetch {
  const chunk = options.chunk ?? 4;
  return ((_url: string, init?: { signal?: AbortSignal | null }) => {
    const signal = init?.signal ?? undefined;
    let offset = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (signal?.aborted) {
          controller.error(new DOMException('aborted', 'AbortError'));
          return;
        }
        if (options.failAfter !== undefined && offset >= options.failAfter) {
          controller.error(new Error('connection reset'));
          return;
        }
        if (offset >= body.length) {
          controller.close();
          return;
        }
        controller.enqueue(body.subarray(offset, offset + chunk));
        offset += chunk;
      },
    });
    const headers: Record<string, string> = {};
    const length = options.contentLength === undefined ? body.length : options.contentLength;
    if (length !== null) headers['content-length'] = String(length);
    return Promise.resolve(
      new Response(options.status && options.status >= 400 ? null : stream, {
        status: options.status ?? 200,
        headers,
      }),
    );
  }) as unknown as typeof fetch;
}

describe('downloadVerified', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'crew-download-test-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const data = new TextEncoder().encode('0123456789abcdefghij');
  const asset = (over: Record<string, unknown> = {}) => ({
    url: 'https://example.test/file.bin',
    bytes: data.length,
    sha1: sha1(data),
    sha256: sha256(data),
    ...over,
  });

  it('downloads, reports progress up to the full size, verifies and renames into place', async () => {
    const dest = join(dir, 'file.bin');
    const progress: number[] = [];
    const result = await downloadVerified(asset(), dest, {
      fetch: fakeFetch(data),
      onProgress: (received, total) => {
        expect(total).toBe(20);
        progress.push(received);
      },
    });
    expect(result).toEqual({ ok: true, bytes: 20 });
    expect(readFileSync(dest)).toEqual(Buffer.from(data));
    expect(progress[0]).toBe(4);
    expect(progress.at(-1)).toBe(20);
    expect([...progress].sort((a, b) => a - b)).toEqual(progress); // never goes backwards
    expect(readdirSync(dir)).toEqual(['file.bin']); // no .part left
  });

  it('fails and deletes the file on a SHA-1 mismatch', async () => {
    const dest = join(dir, 'file.bin');
    const result = await downloadVerified(asset({ sha1: 'a'.repeat(40) }), dest, {
      fetch: fakeFetch(data),
    });
    expect(result).toMatchObject({ ok: false, code: 'hash' });
    expect(existsSync(dest)).toBe(false);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('fails and deletes the file on a SHA-256 mismatch', async () => {
    const dest = join(dir, 'file.bin');
    const result = await downloadVerified(asset({ sha256: 'b'.repeat(64) }), dest, {
      fetch: fakeFetch(data),
    });
    expect(result).toMatchObject({ ok: false, code: 'hash' });
    expect(readdirSync(dir)).toEqual([]);
  });

  it('does not touch an existing good file when a new download fails', async () => {
    const dest = join(dir, 'file.bin');
    await downloadVerified(asset(), dest, { fetch: fakeFetch(data) });
    const bad = new TextEncoder().encode('XXXXXXXXXXXXXXXXXXXX');
    const result = await downloadVerified(asset(), dest, { fetch: fakeFetch(bad) });
    expect(result).toMatchObject({ ok: false, code: 'hash' });
    expect(readFileSync(dest)).toEqual(Buffer.from(data));
  });

  it('rejects a wrong Content-Length before saving anything', async () => {
    const result = await downloadVerified(asset(), join(dir, 'f'), {
      fetch: fakeFetch(data, { contentLength: 999 }),
    });
    expect(result).toMatchObject({ ok: false, code: 'size' });
    expect(readdirSync(dir)).toEqual([]);
  });

  it('rejects a body that is longer or shorter than expected', async () => {
    const longer = new TextEncoder().encode('0123456789abcdefghijKLMN');
    expect(
      await downloadVerified(asset(), join(dir, 'f'), {
        fetch: fakeFetch(longer, { contentLength: null }),
      }),
    ).toMatchObject({ ok: false, code: 'size' });
    const shorter = data.subarray(0, 10);
    expect(
      await downloadVerified(asset(), join(dir, 'f'), {
        fetch: fakeFetch(shorter, { contentLength: null }),
      }),
    ).toMatchObject({ ok: false, code: 'size' });
    expect(readdirSync(dir)).toEqual([]);
  });

  it('reports HTTP errors and network failures without leaving files', async () => {
    expect(
      await downloadVerified(asset(), join(dir, 'f'), { fetch: fakeFetch(data, { status: 404 }) }),
    ).toMatchObject({ ok: false, code: 'http' });
    const down = (() => Promise.reject(new Error('offline'))) as unknown as typeof fetch;
    expect(await downloadVerified(asset(), join(dir, 'f'), { fetch: down })).toMatchObject({
      ok: false,
      code: 'network',
    });
    expect(
      await downloadVerified(asset(), join(dir, 'f'), {
        fetch: fakeFetch(data, { failAfter: 8 }),
      }),
    ).toMatchObject({ ok: false, code: 'network' });
    expect(readdirSync(dir)).toEqual([]);
  });

  it('only allows https', async () => {
    let called = false;
    const spy = (() => {
      called = true;
      return Promise.reject(new Error('should not be called'));
    }) as unknown as typeof fetch;
    const result = await downloadVerified(asset({ url: 'http://example.test/x' }), join(dir, 'f'), {
      fetch: spy,
    });
    expect(result).toMatchObject({ ok: false, code: 'url' });
    expect(called).toBe(false);
  });

  it('aborts mid-download and cleans up', async () => {
    const controller = new AbortController();
    const result = await downloadVerified(asset(), join(dir, 'f'), {
      fetch: fakeFetch(data, { chunk: 2 }),
      signal: controller.signal,
      onProgress: (received) => {
        if (received >= 6) controller.abort();
      },
    });
    expect(result).toMatchObject({ ok: false, code: 'aborted' });
    expect(readdirSync(dir)).toEqual([]);
  });

  it('does not even fetch when already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    let called = false;
    const spy = (() => {
      called = true;
      return Promise.reject(new Error('no'));
    }) as unknown as typeof fetch;
    const result = await downloadVerified(asset(), join(dir, 'f'), {
      fetch: spy,
      signal: controller.signal,
    });
    expect(result).toMatchObject({ ok: false, code: 'aborted' });
    expect(called).toBe(false);
  });
});
