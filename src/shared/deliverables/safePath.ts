export interface SplitPath {
  prefix: string;
  segments: string[];
}

// Folders that hold keys, logins or a repository's own plumbing: a deliverable is never read from
// inside one
export const SENSITIVE_SEGMENTS: ReadonlySet<string> = new Set([
  '.ssh',
  '.aws',
  '.gnupg',
  '.azure',
  '.kube',
  '.git',
  '.claude',
  '.codex',
  '.gemini',
  '.config',
  'node_modules',
]);

export function splitAbsolute(path: string): SplitPath | null {
  if (typeof path !== 'string' || path === '' || path.includes('\0')) return null;
  const text = path.replace(/\\/g, '/');
  let prefix: string;
  let rest: string;
  const drive = /^([A-Za-z]:)(\/|$)/.exec(text);
  if (drive) {
    prefix = drive[1]!.toLowerCase();
    rest = text.slice(drive[1]!.length);
  } else if (text.startsWith('//')) {
    const parts = text.slice(2).split('/').filter(Boolean);
    if (parts.length < 2) return null;
    prefix = `//${parts[0]}/${parts[1]}`.toLowerCase();
    rest = parts.slice(2).join('/');
  } else if (text.startsWith('/')) {
    prefix = '';
    rest = text;
  } else {
    return null;
  }
  const segments: string[] = [];
  for (const part of rest.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (segments.length === 0) return null; // above the root
      segments.pop();
      continue;
    }
    segments.push(part);
  }
  return { prefix, segments };
}

const same = (a: string, b: string, ci: boolean): boolean =>
  ci ? a.toLowerCase() === b.toLowerCase() : a === b;

export function relativeInside(root: string, file: string, ci: boolean): string | null {
  const r = splitAbsolute(root);
  const f = splitAbsolute(file);
  if (!r || !f) return null;
  if (r.prefix !== f.prefix) return null;
  if (f.segments.length <= r.segments.length) return null;
  for (let i = 0; i < r.segments.length; i++) {
    if (!same(r.segments[i]!, f.segments[i]!, ci)) return null;
  }
  return f.segments.slice(r.segments.length).join('/');
}

export interface PlacedFile {
  root: string;
  /** Relative to the root, with "/" */
  rel: string;
}

/** The folder that holds `file`: the deepest of `roots` that contains it. Null when none does. */
export function placeInRoots(
  roots: readonly string[],
  file: string,
  ci: boolean,
): PlacedFile | null {
  let best: PlacedFile | null = null;
  let bestDepth = -1;
  for (const root of roots) {
    const rel = relativeInside(root, file, ci);
    if (rel === null) continue;
    const depth = splitAbsolute(root)?.segments.length ?? 0;
    if (depth > bestDepth) {
      best = { root, rel };
      bestDepth = depth;
    }
  }
  return best;
}

export function hasSensitiveSegment(rel: string): boolean {
  return rel
    .split('/')
    .slice(0, -1)
    .some((s) => SENSITIVE_SEGMENTS.has(s.toLowerCase()));
}

export function isPlainPath(path: unknown): path is string {
  if (typeof path !== 'string' || path.length === 0 || path.length > 1024) return false;
  for (let i = 0; i < path.length; i++) if (path.charCodeAt(i) < 32) return false;
  return true;
}
