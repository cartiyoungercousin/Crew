import { execFile } from 'node:child_process';
import { homedir, userInfo } from 'node:os';
import { basename, join, posix } from 'node:path';

const START = '__CREW_PATH_START__';
const END = '__CREW_PATH_END__';
const TIMEOUT_MS = 4000;
const GRACE_MS = 1000;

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

// The PATH between the markers in the shell's output, or null.
export function parseShellPath(stdout: string): string | null {
  const start = stdout.lastIndexOf(START);
  if (start < 0) return null;
  const end = stdout.indexOf(END, start + START.length);
  if (end < 0) return null;
  const value = stdout.slice(start + START.length, end).trim();
  return value === '' ? null : value;
}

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

const accountShell = (): string | null => {
  try {
    return userInfo().shell ?? null;
  } catch {
    return null;
  }
};

export function loginShell(
  env: NodeJS.ProcessEnv,
  account: string | null = accountShell(),
): string {
  if (env.SHELL && env.SHELL.startsWith('/')) return env.SHELL;
  if (account && account.startsWith('/')) return account;
  return '/bin/zsh';
}

export function shellProbes(shell: string): string[][] {
  const print =
    basename(shell) === 'fish'
      ? `printf '%s%s%s' ${START} (string join : $PATH) ${END}`
      : `printf '%s' "${START}\${PATH}${END}"`;
  return [
    ['-ilc', print],
    ['-lc', print],
  ];
}

export type ProbeShell = (shell: string, args: string[], timeoutMs: number) => Promise<string>;

const runShell: ProbeShell = (shell, args, timeoutMs) =>
  new Promise((resolve) => {
    let done = false;
    const finish = (stdout: string) => {
      if (done) return;
      done = true;
      clearTimeout(giveUp);
      resolve(stdout);
    };
    // an interactive shell ignores the polite stop signal, so the timeout must kill, and this timer
    // covers the rest
    const giveUp = setTimeout(() => finish(''), timeoutMs + GRACE_MS);
    try {
      const child = execFile(
        shell,
        args,
        {
          timeout: timeoutMs,
          killSignal: 'SIGKILL',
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
        (_error, stdout) => finish(stdout ?? ''),
      );
      child.on('error', () => finish(''));
    } catch {
      finish('');
    }
  });

export async function readLoginShellPath(
  env: NodeJS.ProcessEnv = process.env,
  probe: ProbeShell = runShell,
): Promise<string | null> {
  const shell = loginShell(env);
  for (const args of shellProbes(shell)) {
    const found = parseShellPath(await probe(shell, args, TIMEOUT_MS).catch(() => ''));
    if (found !== null) return found;
  }
  return null;
}

let ready: Promise<void> | null = null;
let running = false;
let lastShellPath: string | null = null;

export function ensureShellPath(options: { refresh?: boolean } = {}): Promise<void> {
  if (process.platform === 'win32') return Promise.resolve();
  if (options.refresh && !running) ready = null;
  if (ready === null) {
    running = true;
    ready = readLoginShellPath()
      .catch(() => null)
      .then((shellPath) => {
        lastShellPath = shellPath;
        process.env.PATH = mergePath(shellPath, process.env.PATH, commonBinDirs(homedir()));
      })
      .finally(() => {
        running = false;
      });
  }
  return ready;
}

export function shellPathAnswered(): boolean {
  return lastShellPath !== null;
}

export function missingFromShellPath(
  file: string,
  deps: {
    platform?: NodeJS.Platform;
    shellPath?: string | null;
    home?: string;
    shell?: string;
  } = {},
): { dir: string; shell: string } | null {
  if ((deps.platform ?? process.platform) === 'win32') return null;
  const shellPath = deps.shellPath === undefined ? lastShellPath : deps.shellPath;
  const dir = posix.dirname(file);
  const clean = (d: string) => (d.length > 1 ? d.replace(/\/+$/, '') : d);
  if (shellPath !== null && shellPath.split(':').some((d) => clean(d.trim()) === dir)) return null;
  const home = clean(deps.home ?? homedir());
  return {
    dir: dir === home ? '~' : dir.startsWith(home + '/') ? `~${dir.slice(home.length)}` : dir,
    shell: basename(deps.shell ?? loginShell(process.env)),
  };
}
