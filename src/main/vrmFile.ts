// Reading .vrm files from disk (pure fs, no Electron, so it can be unit-tested)

import { readFile, stat } from 'node:fs/promises';
import { basename } from 'node:path';
import type { VrmFile } from '@shared/ipc';

export const MAX_VRM_BYTES = 150 * 1024 * 1024;

export function isVrmPath(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 4096 &&
    !value.includes('\0') &&
    value.toLowerCase().endsWith('.vrm')
  );
}

export async function readVrmFile(path: string, maxBytes = MAX_VRM_BYTES): Promise<VrmFile> {
  if (!isVrmPath(path)) throw new Error('That is not a .vrm file.');
  const info = await stat(path);
  if (!info.isFile()) throw new Error('That is not a file.');
  if (info.size > maxBytes) {
    throw new Error(
      `That model is ${Math.round(info.size / 1048576)} MB; the limit is ${Math.round(maxBytes / 1048576)} MB.`,
    );
  }
  const buffer = await readFile(path);
  // send exactly the file's bytes (a Buffer can be a view into a larger shared pool)
  const data =
    buffer.byteOffset === 0 && buffer.byteLength === buffer.buffer.byteLength
      ? new Uint8Array(buffer.buffer, 0, buffer.byteLength)
      : new Uint8Array(buffer);
  return { path, name: basename(path), data };
}
