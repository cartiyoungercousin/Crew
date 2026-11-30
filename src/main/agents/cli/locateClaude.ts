// Finds the Claude Code executable the user already installed.

import { readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { runFile, type RunFile } from './runFile';

export interface LocateDeps {
  platform?: NodeJS.Platform;
  override?: string | null;
  exists?: (path: string) => boolean;
  list?: (dir: string) => string[];
  /** %LOCALAPPDATA% / %APPDATA% on Windows; PATH and the version managers' folders elsewhere */
  env?: NodeJS.ProcessEnv;
  run?: RunFile;
  home?: string;
}

const isWindowsShim = (path: string) => /\.(cmd|bat|ps1)$/i.test(path);
const isExe = (path: string) => /\.exe$/i.test(path);
const isAppBundle = (name: string) => /\.app$/i.test(name);

const isFileSync = (path: string): boolean => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

const safeList = (dir: string): string[] => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};

/** "2.1.330" before "2.1.99": compare dotted numbers; names that are not versions go last */
function byVersionDesc(a: string, b: string): number {
  const pa = a.split('.').map((n) => Number.parseInt(n, 10));
  const pb = b.split('.').map((n) => Number.parseInt(n, 10));
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = Number.isFinite(pa[i]) ? (pa[i] as number) : -1;
    const y = Number.isFinite(pb[i]) ? (pb[i] as number) : -1;
    if (x !== y) return y - x;
  }
  return 0;
}

export function desktopClaudeCandidates(deps: {
  platform: NodeJS.Platform;
  home: string;
  env: NodeJS.ProcessEnv;
  list: (dir: string) => string[];
}): string[] {
  const { platform, list } = deps;
  const exe = platform === 'win32' ? 'claude.exe' : 'claude';
  const roots = desktopDataDirs(deps);
  const inside = (dir: string, name: string): string =>
    isAppBundle(name) ? join(dir, name, 'Contents', 'MacOS', exe) : join(dir, name, exe);
  const out: string[] = [];
  for (const root of roots) {
    const base = join(root, 'claude-code');
    for (const version of list(base).sort(byVersionDesc)) {
      const dir = join(base, version);
      out.push(join(dir, exe));
      for (const build of list(dir)) {
        if (build.startsWith('.') || build === exe) continue;
        out.push(inside(dir, build));
        if (platform !== 'darwin' || isAppBundle(build)) continue;
        for (const name of list(join(dir, build))) {
          if (isAppBundle(name)) out.push(inside(join(dir, build), name));
        }
      }
    }
  }
  return out;
}

export function desktopDataDirs(deps: {
  platform: NodeJS.Platform;
  home: string;
  env: NodeJS.ProcessEnv;
  list: (dir: string) => string[];
}): string[] {
  const { platform, home, env, list } = deps;
  const roots: string[] = [];
  if (platform === 'darwin') {
    const support = join(home, 'Library', 'Application Support');
    roots.push(join(support, 'Claude'));
    for (const name of list(join(support, 'Claude-Data')))
      roots.push(join(support, 'Claude-Data', name));
    roots.push(join(support, 'Claude-Data'));
  } else if (platform === 'win32') {
    const local = env.LOCALAPPDATA ?? join(home, 'AppData', 'Local');
    const roaming = env.APPDATA ?? join(home, 'AppData', 'Roaming');
    for (const name of list(join(local, 'Claude-Data')))
      roots.push(join(local, 'Claude-Data', name));
    roots.push(join(roaming, 'Claude'), join(local, 'AnthropicClaude'));
  } else {
    roots.push(join(home, '.config', 'Claude'));
  }
  return roots;
}

export function desktopDataDirsHere(): string[] {
  return desktopDataDirs({
    platform: process.platform,
    home: homedir(),
    env: process.env,
    list: safeList,
  });
}

export function knownClaudePaths(deps: {
  platform: NodeJS.Platform;
  home: string;
  env: NodeJS.ProcessEnv;
  list: (dir: string) => string[];
}): string[] {
  const { platform, home, env, list } = deps;
  if (platform === 'win32') return [join(home, '.local', 'bin', 'claude.exe')];
  const set = (name: string): string | null => {
    const value = env[name]?.trim();
    return value && value.startsWith('/') ? value : null;
  };
  const under = (base: string | null, ...rest: string[]): string | null =>
    base === null ? null : join(base, ...rest);
  const dataHome = set('XDG_DATA_HOME') ?? join(home, '.local', 'share');
  const out: string[] = [join(home, '.local', 'bin', 'claude')];
  // the native installer keeps each version as one file here; ~/.local/bin/claude is a link to the
  // newest
  const versions = join(dataHome, 'claude', 'versions');
  for (const version of list(versions).sort(byVersionDesc)) {
    if (!version.startsWith('.')) out.push(join(versions, version));
  }
  out.push(join(home, '.claude', 'local', 'claude'), join(home, '.claude', 'bin', 'claude'));
  const bins: (string | null)[] = [
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/opt/local/bin',
    platform === 'linux' ? '/home/linuxbrew/.linuxbrew/bin' : null,
    under(set('NPM_CONFIG_PREFIX'), 'bin'),
    join(home, '.npm-global', 'bin'),
    join(home, '.npm-packages', 'bin'),
    set('NVM_BIN'),
    under(set('VOLTA_HOME'), 'bin'),
    join(home, '.volta', 'bin'),
    under(set('BUN_INSTALL'), 'bin'),
    join(home, '.bun', 'bin'),
    set('PNPM_HOME'),
    platform === 'darwin' ? join(home, 'Library', 'pnpm') : null,
    join(dataHome, 'pnpm'),
    join(home, '.yarn', 'bin'),
    join(home, '.asdf', 'shims'),
    join(dataHome, 'mise', 'shims'),
    join(home, 'n', 'bin'),
  ];
  for (const bin of bins) if (bin) out.push(join(bin, 'claude'));
  // Node version managers keep one folder per Node version; npm's global programs sit in each one's
  // bin
  const perVersion: [string, string[]][] = [
    [join(set('NVM_DIR') ?? join(home, '.nvm'), 'versions', 'node'), ['bin']],
    [join(dataHome, 'fnm', 'node-versions'), ['installation', 'bin']],
    [join(home, '.fnm', 'node-versions'), ['installation', 'bin']],
  ];
  if (platform === 'darwin') {
    perVersion.push([
      join(home, 'Library', 'Application Support', 'fnm', 'node-versions'),
      ['installation', 'bin'],
    ]);
  }
  const plain = (name: string) => name.replace(/^v/, '');
  for (const [base, rest] of perVersion) {
    for (const version of list(base).sort((a, b) => byVersionDesc(plain(a), plain(b)))) {
      if (!version.startsWith('.')) out.push(join(base, version, ...rest, 'claude'));
    }
  }
  return [...new Set(out)];
}

export interface CheckedPlace {
  place: string;
  found: boolean;
}

export interface LocateReport {
  candidates: string[];
  checked: CheckedPlace[];
}

export async function locateClaudeReport(deps: LocateDeps = {}): Promise<LocateReport> {
  const platform = deps.platform ?? process.platform;
  const exists = deps.exists ?? isFileSync;
  const run = deps.run ?? runFile;
  const home = deps.home ?? homedir();
  const env = deps.env ?? process.env;
  const list = deps.list ?? safeList;
  const windows = platform === 'win32';
  const checked: CheckedPlace[] = [];

  // 1. The user's explicit choice.
  const override = deps.override?.trim();
  if (override) {
    const there = exists(override);
    checked.push({ place: `The path chosen in Settings: ${override}`, found: there });
    if (there) return { candidates: [override], checked };
  }

  // 2. PATH lookup.
  const found: string[] = [];
  const lookup = windows
    ? await run('where.exe', ['claude'], { timeoutMs: 5000 })
    : await run('which', ['claude'], { timeoutMs: 5000 });
  if (lookup.code === 0) {
    for (const line of lookup.stdout.split(/\r?\n/)) {
      const path = line.trim();
      if (path && exists(path)) found.push(path);
    }
  }
  checked.push({ place: 'The folders on PATH', found: found.length > 0 });

  // 3. The places the installers use, by full path.
  for (const path of knownClaudePaths({ platform, home, env, list })) {
    const there = exists(path);
    checked.push({ place: path, found: there });
    if (there) found.push(path);
  }

  // 4. The desktop app's own copies, after every real install.
  const desktopAll = desktopClaudeCandidates({ platform, home, env, list });
  const desktop = desktopAll.filter((p) => exists(p));
  if (desktopAll.length === 0) {
    checked.push({
      place: 'The Claude desktop app’s copy (it has not downloaded one)',
      found: false,
    });
  }
  for (const path of desktopAll) checked.push({ place: path, found: desktop.includes(path) });

  const ordered = windows
    ? [
        ...found.filter(isExe),
        ...desktop,
        ...found.filter(isWindowsShim),
        ...found.filter((p) => !isExe(p) && !isWindowsShim(p)),
      ]
    : [...found, ...desktop];
  const seen = new Set<string>();
  const candidates = ordered.filter((p) => {
    const key = windows ? p.toLowerCase() : p;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { candidates, checked };
}

export async function locateClaudeCandidates(deps: LocateDeps = {}): Promise<string[]> {
  return (await locateClaudeReport(deps)).candidates;
}

export async function locateClaude(deps: LocateDeps = {}): Promise<string | null> {
  return (await locateClaudeCandidates(deps))[0] ?? null;
}
