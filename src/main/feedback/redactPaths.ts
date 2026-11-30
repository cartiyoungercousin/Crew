export interface PathRoot {
  path: string;
  /** what it becomes ("<data folder>", "~") */
  label: string;
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A pattern for one folder that matches both kinds of slash, repeated slashes and any letter case */
function rootPattern(path: string): RegExp | null {
  const parts = path.split(/[\\/]+/).filter((part) => part !== '');
  if (parts.length === 0) return null;
  const lead = /^[\\/]{2}/.test(path) ? '[\\\\/]{2}' : /^[\\/]/.test(path) ? '[\\\\/]' : '';
  const body = parts.map(escapeRegExp).join('[\\\\/]+');
  // Not in the middle of a longer name ("C:\Users\Ann" must not eat "C:\Users\Anna").
  return new RegExp(`${lead}${body}(?![A-Za-z0-9_-])`, 'gi');
}

const PATH_CHARS = '[^\\s"\'<>|*?,;()\\[\\]{}]';

function shorten(path: string): string {
  const parts = path.split(/[\\/]+/).filter((part) => part !== '' && part !== '~');
  const last = parts[parts.length - 1];
  if (last === undefined || /^[A-Za-z]:$/.test(last)) return '<path>';
  return `<path>/${last}`;
}

export function redactPaths(text: string, roots: readonly PathRoot[]): string {
  let out = text;
  // Longest first: a folder inside another one must win.
  const sorted = [...roots].sort((a, b) => b.path.length - a.path.length);
  for (const root of sorted) {
    const pattern = rootPattern(root.path);
    if (pattern) out = out.replace(pattern, root.label);
  }
  // file:///C:/Users/x/y.js -> keep the scheme, cut the path.
  out = out.replace(
    new RegExp(`(file:///)([A-Za-z]:[\\\\/]${PATH_CHARS}*)`, 'g'),
    (_m, scheme: string, path: string) => `${scheme}${shorten(path)}`,
  );
  // Network shares: \\server\share\folder\file
  out = out.replace(new RegExp(`\\\\\\\\${PATH_CHARS}+[\\\\/]${PATH_CHARS}*`, 'g'), shorten);
  // Drive letters: C:\... and C:/...
  out = out.replace(new RegExp(`(?<![A-Za-z0-9])[A-Za-z]:[\\\\/]${PATH_CHARS}*`, 'g'), shorten);
  // Home-relative: ~/x/y and ~\x\y (the label we put there ourselves, or a shell's)
  out = out.replace(new RegExp(`(?<![A-Za-z0-9_])~[\\\\/]${PATH_CHARS}*`, 'g'), shorten);
  // Unix: at the start of a word, two parts or more.
  out = out.replace(
    new RegExp(`(?<=^|[\\s"'(=\\[,])/(?:[^\\s"'/<>|*?,;()\\[\\]{}]+/)+${PATH_CHARS}*`, 'gm'),
    shorten,
  );
  return out;
}
