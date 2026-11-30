// what main does with a card picture the window drew

import { pngFileName, pngPath, readPng } from '@shared/wrapped/image';
import type { WrappedCopyResult, WrappedSaveResult } from '@shared/wrapped/ipc';

export interface SaveDeps {
  choosePath(suggestedName: string): Promise<string | null>;
  write(path: string, bytes: Uint8Array): void;
}

export interface CopyDeps {
  writeImage(png: Uint8Array): boolean | Promise<boolean>;
}

const plain = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Save the card where the user picks */
export async function saveCardImage(deps: SaveDeps, raw: unknown): Promise<WrappedSaveResult> {
  if (!plain(raw) || readPng(raw.png) === null) return { ok: false, code: 'bad_image' };
  const png = raw.png as Uint8Array;
  const picked = await deps.choosePath(pngFileName(raw.fileName));
  if (picked === null || picked.trim() === '') return { ok: false, code: 'cancelled' };
  const path = pngPath(picked);
  try {
    deps.write(path, png);
  } catch {
    return { ok: false, code: 'write_failed' };
  }
  return { ok: true, path };
}

/** Copy the card to the clipboard */
export async function copyCardImage(deps: CopyDeps, raw: unknown): Promise<WrappedCopyResult> {
  if (!plain(raw) || readPng(raw.png) === null) return { ok: false, code: 'bad_image' };
  try {
    return (await deps.writeImage(raw.png as Uint8Array))
      ? { ok: true }
      : { ok: false, code: 'unavailable' };
  } catch {
    return { ok: false, code: 'unavailable' };
  }
}
