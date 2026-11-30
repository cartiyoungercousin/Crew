// Pure path helpers shared by main and both windows.

// Split on / and \, dropping empty parts: "C:\Users\me\Shop\frontend" -> [C:, Users, me, Shop,
// frontend]
export function pathSegments(path: string): string[] {
  return path.split(/[\\/]+/).filter((part) => part.length > 0);
}

export function shortWorkspace(path: string, segments = 2): string {
  const parts = pathSegments(path.trim());
  if (parts.length === 0) return path.trim();
  return parts.slice(-Math.max(1, segments)).join('/');
}

export function middleEllipsis(text: string, max: number): string {
  if (max < 1) return '';
  if (text.length <= max) return text;
  if (max < 3) return '…';
  const keep = max - 1;
  const tail = Math.ceil(keep * 0.55);
  const head = keep - tail;
  return `${text.slice(0, head)}…${text.slice(text.length - tail)}`;
}

export function comparablePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '').toLowerCase();
}

function isInside(child: string, parent: string): boolean {
  if (parent === '') return false;
  return child === parent || child.startsWith(parent + '/');
}

export interface WorkspaceRules {
  tmpdir: string | readonly (string | undefined | null)[];
  // the app's own data folder (an agent must work in the user's project, not in Crew's data).
  userData: string;
  allow?: readonly string[];
}

export function isDisallowedWorkspace(path: string, rules: WorkspaceRules): boolean {
  const target = comparablePath(path);
  if (target === '') return true;
  if (pathSegments(target).includes('scratchpad')) return true;
  const temps = Array.isArray(rules.tmpdir) ? rules.tmpdir : [rules.tmpdir];
  for (const temp of temps) {
    if (typeof temp === 'string' && isInside(target, comparablePath(temp))) return true;
  }
  for (const allowed of rules.allow ?? []) {
    if (isInside(target, comparablePath(allowed))) return false;
  }
  return isInside(target, comparablePath(rules.userData));
}
