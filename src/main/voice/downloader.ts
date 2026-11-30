// Downloads one pinned file with progress, a size check and SHA hash checks.

import { createHash } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import type { VoiceAsset } from '@shared/voice';

export type DownloadFailure = 'aborted' | 'network' | 'http' | 'size' | 'hash' | 'disk' | 'url';

export type DownloadResult =
  { ok: true; bytes: number } | { ok: false; code: DownloadFailure; error: string };

export interface DownloadOptions {
  fetch: typeof fetch;
  signal?: AbortSignal;
  /** Called as bytes arrive (the caller throttles what it shows) */
  onProgress?: (received: number, total: number) => void;
}

type Expected = Pick<VoiceAsset, 'url' | 'bytes' | 'sha1' | 'sha256'>;

export async function downloadVerified(
  asset: Expected,
  destPath: string,
  options: DownloadOptions,
): Promise<DownloadResult> {
  const part = `${destPath}.part`;
  const fail = async (code: DownloadFailure, error: string): Promise<DownloadResult> => {
    await fsp.rm(part, { force: true }).catch(() => undefined);
    return { ok: false, code, error };
  };

  if (!asset.url.startsWith('https://')) return fail('url', 'Only https downloads are allowed.');
  if (options.signal?.aborted) return fail('aborted', 'The download was cancelled.');

  let handle: fsp.FileHandle | null = null;
  try {
    let response: Response;
    try {
      response = await options.fetch(asset.url, { signal: options.signal ?? null });
    } catch (error) {
      if (options.signal?.aborted) return fail('aborted', 'The download was cancelled.');
      return fail('network', `Could not reach the download server: ${message(error)}`);
    }
    if (!response.ok || !response.body) {
      return fail(
        'http',
        `The download server answered ${response.status} ${response.statusText}.`,
      );
    }
    const declared = Number(response.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > 0 && declared !== asset.bytes) {
      return fail('size', 'The file on the server is not the size we expected. Nothing was saved.');
    }

    try {
      handle = await fsp.open(part, 'w');
    } catch (error) {
      return fail('disk', `Could not write the file: ${message(error)}`);
    }

    const sha1 = asset.sha1 ? createHash('sha1') : null;
    const sha256 = asset.sha256 ? createHash('sha256') : null;
    let received = 0;
    const reader = response.body.getReader();
    for (;;) {
      let chunk: Awaited<ReturnType<typeof reader.read>>;
      try {
        chunk = await reader.read();
      } catch (error) {
        await handle.close().catch(() => undefined);
        handle = null;
        if (options.signal?.aborted) return fail('aborted', 'The download was cancelled.');
        return fail('network', `The download was interrupted: ${message(error)}`);
      }
      if (chunk.done) break;
      const data = chunk.value;
      received += data.byteLength;
      if (received > asset.bytes) {
        await reader.cancel().catch(() => undefined);
        await handle.close().catch(() => undefined);
        handle = null;
        return fail('size', 'The file is bigger than expected. Nothing was saved.');
      }
      sha1?.update(data);
      sha256?.update(data);
      try {
        await handle.write(data);
      } catch (error) {
        await reader.cancel().catch(() => undefined);
        await handle.close().catch(() => undefined);
        handle = null;
        return fail('disk', `Could not write the file: ${message(error)}`);
      }
      options.onProgress?.(received, asset.bytes);
    }
    await handle.close();
    handle = null;

    if (options.signal?.aborted) return fail('aborted', 'The download was cancelled.');
    if (received !== asset.bytes) {
      return fail('size', 'The download ended early. Nothing was saved.');
    }
    if (sha1 && sha1.digest('hex') !== asset.sha1) {
      return fail('hash', 'The file did not match its SHA-1 checksum, so it was deleted.');
    }
    if (sha256 && sha256.digest('hex') !== asset.sha256) {
      return fail('hash', 'The file did not match its SHA-256 checksum, so it was deleted.');
    }
    try {
      await fsp.rm(destPath, { force: true });
      await fsp.rename(part, destPath);
    } catch (error) {
      return fail('disk', `Could not save the file: ${message(error)}`);
    }
    options.onProgress?.(received, asset.bytes);
    return { ok: true, bytes: received };
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
