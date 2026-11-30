// May this file be read for the user, right now?

import { hasSensitiveSegment, placeInRoots } from '@shared/deliverables/safePath';
import { fileTypeOf, type FileType } from '@shared/deliverables/kinds';
import type { FileOps } from './fileOps';

export interface SafeContext {
  roots: readonly string[];
  /** Crew's own folder for saved replies */
  repliesDir: string;
  fs: FileOps;
  // Compare names without case (Windows, macOS).
  caseInsensitive: boolean;
}

export type Servable =
  | { ok: true; file: string; size: number; mtimeMs: number; type: FileType }
  | { ok: false; code: 'missing' | 'blocked' };

export interface ServeTarget {
  source: 'file' | 'reply';
  path: string;
  name: string;
}

export function resolveServable(target: ServeTarget, ctx: SafeContext): Servable {
  const type = fileTypeOf(target.name);
  if (!type) return { ok: false, code: 'blocked' };
  const allowed = target.source === 'reply' ? [ctx.repliesDir] : ctx.roots;

  // 1. by its path as written
  const written = placeInRoots(allowed, target.path, ctx.caseInsensitive);
  if (!written || hasSensitiveSegment(written.rel)) return { ok: false, code: 'blocked' };

  // 2. after every link is resolved
  const real = ctx.fs.realpath(target.path);
  if (real === null) return { ok: false, code: 'missing' };
  const realRoots = allowed
    .map((root) => ctx.fs.realpath(root))
    .filter((r): r is string => r !== null);
  const inside = placeInRoots(realRoots, real, ctx.caseInsensitive);
  if (!inside || hasSensitiveSegment(inside.rel)) return { ok: false, code: 'blocked' };
  // the type is judged again on the real name: a link called "x.png" that leads to "x.sh" is not a
  // picture
  if (!fileTypeOf(real)) return { ok: false, code: 'blocked' };

  const info = ctx.fs.stat(real);
  if (!info || !info.isFile) return { ok: false, code: 'missing' };
  return { ok: true, file: real, size: info.size, mtimeMs: info.mtimeMs, type };
}
