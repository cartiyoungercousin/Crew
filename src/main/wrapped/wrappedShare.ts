// What main does when the user clicks Post to X, Post to LinkedIn or Share... on the Wrapped card.

import { join } from 'node:path';
import { pngFileName, readPng } from '@shared/wrapped/image';
import type { WrappedShareNativeResult, WrappedShareSiteResult } from '@shared/wrapped/ipc';
import { cleanShareText, isAllowedShareUrl, isShareTarget, shareUrl } from '@shared/wrapped/share';

const plain = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export interface ShareSiteDeps {
  writeImage(png: Uint8Array): boolean | Promise<boolean>;
  open(url: string): Promise<void>;
}

export async function shareToSite(
  deps: ShareSiteDeps,
  raw: unknown,
): Promise<WrappedShareSiteResult> {
  if (!plain(raw) || readPng(raw.png) === null) return { ok: false, code: 'bad_image' };
  if (!isShareTarget(raw.target)) return { ok: false, code: 'bad_link' };
  const url = shareUrl(raw.target, cleanShareText(raw.text));
  if (!isAllowedShareUrl(url)) return { ok: false, code: 'bad_link' };
  try {
    if (!(await deps.writeImage(raw.png as Uint8Array))) return { ok: false, code: 'unavailable' };
  } catch {
    return { ok: false, code: 'unavailable' };
  }
  try {
    await deps.open(url);
  } catch {
    return { ok: false, code: 'open_failed' };
  }
  return { ok: true };
}

export function shareFileFor(
  root: string,
  fileName: string,
  id: string,
): { folder: string; path: string } {
  const safeId = id.replace(/[^A-Za-z0-9_-]/g, '') || 'share';
  const folder = join(root, safeId);
  return { folder, path: join(folder, pngFileName(fileName)) };
}

export interface ShareNativeDeps {
  platform: string;
  writeTemp(fileName: string, png: Uint8Array): string;
  popup(path: string, done: () => void): void;
  // delete a file written by writeTemp (never throws).
  remove(path: string): void;
}

export function shareNatively(deps: ShareNativeDeps, raw: unknown): WrappedShareNativeResult {
  if (deps.platform !== 'darwin') return { ok: false, code: 'unsupported' };
  if (!plain(raw) || readPng(raw.png) === null) return { ok: false, code: 'bad_image' };
  let path: string;
  try {
    path = deps.writeTemp(pngFileName(raw.fileName), raw.png as Uint8Array);
  } catch {
    return { ok: false, code: 'failed' };
  }
  try {
    deps.popup(path, () => deps.remove(path));
  } catch {
    deps.remove(path);
    return { ok: false, code: 'failed' };
  }
  return { ok: true };
}
