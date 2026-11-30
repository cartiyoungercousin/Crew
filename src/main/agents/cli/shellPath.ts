import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';

const START = '__CREW_PATH_START__';
const END = '__CREW_PATH_END__';
const TIMEOUT_MS = 4000;

export function commonBinDirs(home: string): string[] {
  return [
    join(home, '.local', 'bin'),
    join(home, '.claude', 'local'),
    join(home, '.npm-global', 'bin'),
    join(home, '.bun', 'bin'),
    join(home, '.volta', 'bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ];
}

export function parseShellPath(stdout: string): string | null {
  const start = stdout.lastIndexOf(START);
  if (start < 0) return null;
  const end = stdout.indexOf(END, start + START.length);
  if (end < 0) return null;
  const value = stdout.slice(start + START.length, end).trim();
  return value === '' ? null : value;
}

// the shell's entries first (that is the order the user's terminal uses)
export function mergePath(
  shellPath: string | null,
  current: string | undefined,
  extra: string[],
): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of [...(shellPath ?? '').split(':'), ...(current ?? '').split(':'), ...extra]) {
    const dir = part.trim();
    if (dir === '' || seen.has(dir)) continue;
    seen.add(dir);
    out.push(dir);
  }
  return out.join(':');
}

function readLoginShellPath(): Promise<string | null> {
  const shell =
    process.env.SHELL && process.env.SHELL.startsWith('/') ? process.env.SHELL : '/bin/zsh';
  return new Promise((resolve) => {
    try {
      execFile(
        shell,
        ['-ilc', `printf '%s' "${START}\${PATH}${END}"`],
        {
          timeout: TIMEOUT_MS,
          encoding: 'utf8',
          maxBuffer: 1024 * 1024,
          // oh-my-zsh and similar: no update check, no tmux auto-start, while Crew asks
          env: {
            ...process.env,
            DISABLE_AUTO_UPDATE: 'true',
            ZSH_TMUX_AUTOSTARTED: 'true',
            ZSH_TMUX_AUTOSTART: 'false',
          },
        },
        (_error, stdout) => resolve(parseShellPath(stdout ?? '')),
      );
    } catch {
      resolve(null);
    }
  });
}

let ready: Promise<void> | null = null;

export function ensureShellPath(): Promise<void> {
  if (process.platform === 'win32') return Promise.resolve();
  ready ??= readLoginShellPath()
    .catch(() => null)
    .then((shellPath) => {
      process.env.PATH = mergePath(shellPath, process.env.PATH, commonBinDirs(homedir()));
    });
  return ready;
}
