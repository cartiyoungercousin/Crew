const slashes = (p: string): string => p.replace(/\\/g, '/');

export function rootPrefix(root: string | null | undefined): string | null {
  if (!root) return null;
  const clean = slashes(root.trim()).replace(/\/+$/, '');
  return /^(?:[A-Za-z]:|\/)/.test(clean) && clean.length > 1 ? clean : null;
}

const HOME = /^(?:[A-Za-z]:\/Users\/[^/]+|\/Users\/[^/]+|\/home\/[^/]+)(?=\/|$)/i;

// One path: relative to the project folder when it is inside it, else with the home folder written
// as "~"
export function relativePath(path: string, root: string | null | undefined): string {
  let p = slashes(path.trim()).replace(/^\.\//, '');
  const prefix = rootPrefix(root);
  if (prefix) {
    if (p.toLowerCase() === prefix.toLowerCase()) return '.';
    if (p.toLowerCase().startsWith(`${prefix.toLowerCase()}/`)) return p.slice(prefix.length + 1);
  }
  p = p.replace(HOME, '~');
  return p;
}

export function relativeText(text: string, root: string | null | undefined): string {
  let out = slashes(text);
  const prefix = rootPrefix(root);
  if (prefix) {
    const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`${escaped}(/|(?![\\w.-]))`, 'gi'), (_m, slash: string) =>
      slash === '/' ? '' : '.',
    );
  }
  return out.replace(
    /(?:[A-Za-z]:\/Users\/[^/\s]+|\/Users\/[^/\s]+|\/home\/[^/\s]+)(?=\/|\s|$)/gi,
    '~',
  );
}

/** The last segment of a path */
export function fileName(path: string): string {
  const p = slashes(path).replace(/\/+$/, '');
  const cut = p.lastIndexOf('/');
  return cut >= 0 ? p.slice(cut + 1) || p : p;
}

export function shortNames(paths: readonly string[]): string[] {
  const counts = new Map<string, number>();
  for (const p of paths) counts.set(fileName(p), (counts.get(fileName(p)) ?? 0) + 1);
  return paths.map((p) => {
    const name = fileName(p);
    if ((counts.get(name) ?? 0) < 2) return name;
    const parts = slashes(p).split('/').filter(Boolean);
    return parts.slice(-2).join('/');
  });
}
