// Finds the Claude Code executable the user already installed.

import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { runFile, type RunFile } from './runFile';

export interface LocateDeps {
  platform?: NodeJS.Platform;
  // Value of the stored "claude_cli_path" setting, if any.
  override?: string | null;
  exists?: (path: string) => boolean;
  /** Folder listing (names only); for the desktop app's copy */
  list?: (dir: string) => string[];
  env?: NodeJS.ProcessEnv;
  run?: RunFile;
  home?: string;
}

const isWindowsShim = (path: string) => /\.(cmd|bat|ps1)$/i.test(path);
const isExe = (path: string) => /\.exe$/i.test(path);

const safeList = (dir: string): string[] => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};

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
  const { platform, home, env, list } = deps;
  const exe = platform === 'win32' ? 'claude.exe' : 'claude';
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
  const out: string[] = [];
  for (const root of roots) {
    const base = join(root, 'claude-code');
    for (const version of list(base).sort(byVersionDesc)) {
      const dir = join(base, version);
      out.push(join(dir, exe));
      for (const build of list(dir)) out.push(join(dir, build, exe));
    }
  }
  return out;
}

export async function locateClaudeCandidates(deps: LocateDeps = {}): Promise<string[]> {
  const platform = deps.platform ?? process.platform;
  const exists = deps.exists ?? existsSync;
  const run = deps.run ?? runFile;
  const home = deps.home ?? homedir();
  const windows = platform === 'win32';

  // 1. The user's explicit choice.
  const override = deps.override?.trim();
  if (override && exists(override)) return [override];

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

  // 3. The standard install location.
  const standard = windows
    ? join(home, '.local', 'bin', 'claude.exe')
    : join(home, '.local', 'bin', 'claude');
  if (exists(standard)) found.push(standard);
  if (!windows) {
    for (const extra of ['/usr/local/bin/claude', '/opt/homebrew/bin/claude']) {
      if (exists(extra)) found.push(extra);
    }
  }

  // 4. The desktop app's own copies, after every real install.
  const desktop = desktopClaudeCandidates({
    platform,
    home,
    env: deps.env ?? process.env,
    list: deps.list ?? safeList,
  }).filter((p) => exists(p));

  const ordered = windows
    ? [
        ...found.filter(isExe),
        ...desktop,
        ...found.filter(isWindowsShim),
        ...found.filter((p) => !isExe(p) && !isWindowsShim(p)),
      ]
    : [...found, ...desktop];
  const seen = new Set<string>();
  return ordered.filter((p) => {
    const key = windows ? p.toLowerCase() : p;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The best place to start Claude Code from, or null */
export async function locateClaude(deps: LocateDeps = {}): Promise<string | null> {
  return (await locateClaudeCandidates(deps))[0] ?? null;
}
