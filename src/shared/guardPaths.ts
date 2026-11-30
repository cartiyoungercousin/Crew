// Path normalization and glob matching for the guard rules (UTILITY_PASS C2)

export type GuardPlatform = 'win32' | 'posix';

export interface PathContext {
  platform: GuardPlatform;
  // letter case does not matter (Windows; also macOS volumes). Defaults to `platform === 'win32'`.
  caseInsensitive?: boolean;
  home?: string;
  realpath?: (absolute: string) => string | null;
  ownShares?: string[];
}

export interface NormalizedPath {
  /** Absolute, forward slashes, no trailing slash, `..` and `.` resolved. Letter case as written. */
  abs: string;
  key: string;
  real: string | null;
  /** Could not be resolved exactly (a variable, a drive-relative path, a short 8.3 name) */
  unresolved: boolean;
  shortNames: string[];
}

const insensitive = (ctx: PathContext): boolean => ctx.caseInsensitive ?? ctx.platform === 'win32';
const fold = (text: string, ctx: PathContext): string =>
  insensitive(ctx) ? text.toLowerCase() : text;

const DRIVE = /^[A-Za-z]:/;

// The root part of an absolute normalized path: `C:`, `//host/share` or `` (posix).
function rootOf(abs: string): string {
  const drive = DRIVE.exec(abs)?.[0];
  if (drive) return drive;
  const unc = /^\/\/[^/]+\/[^/]+/.exec(abs)?.[0];
  return unc ?? '';
}

interface Variables {
  text: string;
  unresolved: boolean;
}

function expandVariables(raw: string, ctx: PathContext): Variables {
  let unresolved = false;
  let text = raw;
  const home = ctx.home;
  const HOME_NAMES = /^(home|userprofile)$/i;
  const sub = (name: string): string => {
    if (home !== undefined && HOME_NAMES.test(name)) return home;
    unresolved = true;
    return `\0${name}`;
  };
  if (/^~(?=$|[\\/])/.test(text)) {
    if (home !== undefined) text = home + text.slice(1);
    else unresolved = true;
  }
  text = text
    .replace(/%([^%\\/:]+)%/g, (_m, name: string) => sub(name))
    .replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_m, name: string) => sub(name))
    .replace(/\$env:([A-Za-z_][A-Za-z0-9_]*)/gi, (_m, name: string) => sub(name))
    .replace(/\$([A-Za-z_][A-Za-z0-9_]*)/g, (_m, name: string) => sub(name))
    .replace(/\$\(/g, () => {
      unresolved = true;
      return '\0(';
    });
  if (text.includes('\0') && !text.includes('\0', 0)) unresolved = true;
  if (raw.includes('\0')) unresolved = true;
  return { text, unresolved: unresolved || text.includes('\0') };
}

/** A segment like `SECRET~1` or `PROGRA~1.TXT`: Windows short name. Returns its readable prefix. */
function shortNamePrefix(segment: string): string | null {
  const match = /^([^~]{1,6})~\d+(\.[^.]{0,3})?$/.exec(segment);
  return match ? match[1]! : null;
}

function resolveSegments(
  root: string,
  parts: string[],
  ctx: PathContext,
): { abs: string; shortNames: string[] } {
  const out: string[] = [];
  const shortNames: string[] = [];
  for (let part of parts) {
    if (ctx.platform === 'win32') {
      // NTFS: `name:stream` and `name::$DATA` are the file `name`; trailing dots and spaces are
      // dropped
      const colon = part.indexOf(':');
      if (colon > 0) part = part.slice(0, colon);
      if (part !== '.' && part !== '..') part = part.replace(/[. ]+$/, '');
    }
    if (part === '' || part === '.') continue;
    if (part === '..') {
      out.pop();
      continue;
    }
    if (ctx.platform === 'win32') {
      const prefix = shortNamePrefix(part);
      if (prefix !== null) shortNames.push(prefix);
    }
    out.push(part);
  }
  return { abs: out.length === 0 ? `${root}/` : `${root}/${out.join('/')}`, shortNames };
}

function withoutRealpath(ctx: PathContext): PathContext {
  const { realpath: _ignored, ...rest } = ctx;
  void _ignored;
  return rest;
}

export function normalizePath(raw: string, base: string, ctx: PathContext): NormalizedPath {
  const expanded = expandVariables(raw.trim().replace(/^["']|["']$/g, ''), ctx);
  let unresolved = expanded.unresolved;
  let text = expanded.text;
  const win = ctx.platform === 'win32';
  if (win) {
    text = text.replace(/\\/g, '/');
    // \\?\C:\x \\.\C:\x \\?\UNC\host\share
    text = text.replace(/^\/\/[?.]\/UNC\//i, '//').replace(/^\/\/[?.]\//, '');
  }

  let root: string;
  let rest: string;
  const baseNorm = base === '' ? null : normalizeBase(base, ctx);
  if (win && DRIVE.test(text) && text[2] !== '/') {
    // `C:foo`: relative to the current folder of drive C: (unknowable).
    unresolved = true;
    root = text.slice(0, 2);
    rest = text.slice(2);
  } else if (win && DRIVE.test(text)) {
    root = text.slice(0, 2);
    rest = text.slice(2);
  } else if (win && text.startsWith('//')) {
    const unc = /^\/\/([^/]+)\/([^/]+)/.exec(text);
    if (unc) {
      root = `//${unc[1]}/${unc[2]}`;
      rest = text.slice(root.length);
    } else {
      unresolved = true;
      root = '//';
      rest = text.slice(2);
    }
  } else if (text.startsWith('/')) {
    // On Windows a rooted path means the root of the current drive.
    root = win && baseNorm ? rootOf(baseNorm) : '';
    rest = text;
  } else {
    // relative: start from the base folder
    const b = baseNorm ?? (win ? 'C:/' : '/');
    root = rootOf(b);
    rest = `${b.slice(root.length)}/${text}`;
  }
  const resolved = resolveSegments(root, rest.split('/'), ctx);
  const abs = resolved.abs;
  let real: string | null = null;
  const foreignShare =
    win &&
    abs.startsWith('//') &&
    !(ctx.ownShares ?? []).some((s) => fold(s, ctx) === fold(rootOf(abs), ctx));
  if (ctx.realpath && !foreignShare) {
    try {
      const r = ctx.realpath(abs);
      if (r !== null) {
        const asNorm = normalizePath(r, '', withoutRealpath(ctx)).abs;
        if (fold(asNorm, ctx) !== fold(abs, ctx)) real = asNorm;
      }
    } catch {
      unresolved = true;
    }
  }
  return {
    abs,
    key: fold(abs, ctx),
    real,
    unresolved: unresolved || resolved.shortNames.length > 0,
    shortNames: resolved.shortNames,
  };
}

/** The `//host/share` a Windows path is on, or null for a path on a drive */
export function networkShareOf(path: string): string | null {
  const text = path.replace(/\\/g, '/').replace(/^\/\/[?.]\/UNC\//i, '//');
  return /^\/\/[^/?.][^/]*\/[^/]+/.exec(text)?.[0] ?? null;
}

function normalizeBase(base: string, ctx: PathContext): string {
  const win = ctx.platform === 'win32';
  let text = win ? base.replace(/\\/g, '/') : base;
  if (win) text = text.replace(/^\/\/[?.]\/UNC\//i, '//').replace(/^\/\/[?.]\//, '');
  let root = '';
  if (win && DRIVE.test(text)) root = text.slice(0, 2);
  else if (win && text.startsWith('//')) {
    const unc = /^\/\/([^/]+)\/([^/]+)/.exec(text);
    root = unc ? `//${unc[1]}/${unc[2]}` : '//';
  }
  return resolveSegments(root, text.slice(root.length).split('/'), ctx).abs;
}

export function isInsideKey(rootKey: string, candidateKey: string): boolean {
  if (candidateKey === rootKey) return true;
  const prefix = rootKey.endsWith('/') ? rootKey : `${rootKey}/`;
  return candidateKey.startsWith(prefix);
}

export function isInsideWorkspace(
  path: NormalizedPath,
  workspace: NormalizedPath,
  ctx: PathContext,
): boolean {
  if (path.unresolved) return false;
  if (!isInsideKey(workspace.key, path.key)) return false;
  if (path.real !== null) {
    const realRoot = workspace.real ?? workspace.abs;
    return isInsideKey(fold(realRoot, ctx), fold(path.real, ctx));
  }
  return true;
}

function splitAlternatives(body: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of body) {
    if (ch === '{') depth++;
    if (ch === '}') depth--;
    if (ch === ',' && depth === 0) {
      parts.push(current);
      current = '';
    } else current += ch;
  }
  parts.push(current);
  return parts;
}

const escapeRegex = (c: string): string => c.replace(/[.+^${}()|[\]\\]/g, '\\$&');

export function globSource(glob: string): string {
  let out = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!;
    if (c === '*') {
      if (glob[i + 1] === '*') {
        i++;
        const atEnd = i === glob.length - 1;
        if (glob[i + 1] === '/') {
          i++;
          out += '(?:.*/)?'; // `**/` = zero or more folders
        } else if (atEnd && out.endsWith('/')) {
          out = out.slice(0, -1) + '(?:/.*)?'; // `x/**` also matches `x` itself
        } else out += '.*';
      } else out += '[^/]*';
    } else if (c === '?') out += '[^/]';
    else if (c === '[') {
      const end = glob.indexOf(']', i + 2);
      if (end < 0) out += '\\[';
      else {
        let cls = glob.slice(i + 1, end);
        if (cls.startsWith('!')) cls = `^${cls.slice(1)}`;
        out += `[${cls.replace(/\\/g, '\\\\')}]`;
        i = end;
      }
    } else if (c === '{') {
      let depth = 0;
      let end = -1;
      for (let j = i; j < glob.length; j++) {
        if (glob[j] === '{') depth++;
        if (glob[j] === '}' && --depth === 0) {
          end = j;
          break;
        }
      }
      if (end < 0) out += '\\{';
      else {
        out += `(?:${splitAlternatives(glob.slice(i + 1, end))
          .map(globSource)
          .join('|')})`;
        i = end;
      }
    } else out += escapeRegex(c);
  }
  return out;
}

/** Does `glob` match the whole `text` (a `/`-separated string)? */
export function globMatches(glob: string, text: string, caseInsensitive: boolean): boolean {
  return new RegExp(`^${globSource(glob)}$`, caseInsensitive ? 'i' : '').test(text);
}

function literalPrefixes(glob: string): string[] {
  return glob
    .replace(/\\/g, '/')
    .split('/')
    .map((segment) => /^[^*?[{]+/.exec(segment)?.[0] ?? '')
    .map((s) => s.replace(/^\./, '').toLowerCase())
    .filter((s) => s.length > 0);
}

export type GlobAnchor = 'floating' | 'workspace' | 'absolute';

export function anchorOf(glob: string): GlobAnchor {
  const g = glob.replace(/\\/g, '/');
  if (g.startsWith('./')) return 'workspace';
  if (/^[A-Za-z]:\//.test(g) || g.startsWith('//') || g.startsWith('~')) return 'absolute';
  return g.startsWith('/') ? 'absolute' : 'floating';
}

export function pathMatchesGlob(
  glob: string,
  path: NormalizedPath,
  workspace: NormalizedPath,
  ctx: PathContext,
): boolean {
  const ci = insensitive(ctx);
  const anchor = anchorOf(glob);
  const spellings = [path.abs, ...(path.real !== null ? [path.real] : [])];

  const test = (abs: string): boolean => {
    // every prefix of the path, so a glob naming a folder protects what is inside it
    const root = rootOf(abs);
    const segments = abs
      .slice(root.length)
      .split('/')
      .filter((s) => s !== '');
    const prefixes: string[] = [];
    for (let n = 1; n <= segments.length; n++) {
      prefixes.push(`${root}/${segments.slice(0, n).join('/')}`);
    }
    if (prefixes.length === 0) prefixes.push(root || '/');
    for (const prefix of prefixes) {
      if (anchor === 'floating') {
        if (
          new RegExp(`(?:^|/)${globSource(glob.replace(/\\/g, '/'))}$`, ci ? 'i' : '').test(prefix)
        ) {
          return true;
        }
      } else if (anchor === 'workspace') {
        if (!isInsideKey(workspace.key, fold(abs, ctx))) return false;
        const rel = prefix.slice(workspace.abs.length).replace(/^\//, '');
        const pattern = glob.replace(/\\/g, '/').replace(/^\.?\//, '');
        if (globMatches(pattern, rel, ci)) return true;
      } else {
        const absGlob = normalizePath(glob.replace(/\\/g, '/'), '', withoutRealpath(ctx));
        // normalizePath collapses wildcards like any text; globs survive because it only touches
        // `..`/`.`
        if (globMatches(absGlob.abs, prefix, ci)) return true;
      }
    }
    return false;
  };

  if (spellings.some(test)) return true;

  // A Windows 8.3 short name cannot be resolved here
  if (path.shortNames.length > 0) {
    const literals = literalPrefixes(glob);
    for (const prefix of path.shortNames) {
      const p = prefix.replace(/^\./, '').toLowerCase();
      if (p !== '' && literals.some((l) => l.startsWith(p))) return true;
    }
  }
  return false;
}
