// A read-only look at Claude Code's own list of RUNNING sessions

import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { homedir, uptime } from 'node:os';
import { join } from 'node:path';
import type { SessionHolder } from '@shared/sessionHandoff';

const FILE_NAME = /^\d+\.json$/;
const MAX_FILE_BYTES = 256 * 1024;
const MAX_FILES = 500;
export const BOOT_SLACK_MS = 10 * 60 * 1000;
// Same shape Crew accepts for a session id anywhere else.
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;

export type LiveKind = 'interactive' | 'bg' | 'daemon' | 'daemon-worker';
export type LiveStatus = 'busy' | 'shell' | 'idle' | 'waiting';

export interface LiveSession {
  sessionId: string;
  kind: LiveKind;
  status: LiveStatus;
  pid: number;
  entrypoint: string | null;
}

export type RegistryRead = { ok: true; sessions: LiveSession[] } | { ok: false };

export interface LiveRegistryOptions {
  /** Claude Code's config folder. Default: `CLAUDE_CONFIG_DIR`, else `~/.claude`. */
  configDir?: string;
  env?: NodeJS.ProcessEnv;
  home?: string;
  isPidAlive?: (pid: number) => boolean;
  processStart?: (pid: number) => string | null;
  // when this computer started (ms since the epoch). Default: now minus the OS uptime.
  bootTimeMs?: number;
}

export function registryDir(options: LiveRegistryOptions = {}): string {
  if (options.configDir !== undefined) return join(options.configDir, 'sessions');
  const configured = (options.env ?? process.env).CLAUDE_CONFIG_DIR;
  const base =
    configured !== undefined && configured.trim() !== ''
      ? configured
      : join(options.home ?? homedir(), '.claude');
  return join(base, 'sessions');
}

function defaultIsPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function asKind(value: unknown): LiveKind {
  return value === 'bg' || value === 'daemon' || value === 'daemon-worker' ? value : 'interactive';
}

function asStatus(value: unknown): LiveStatus {
  return value === 'busy' || value === 'shell' || value === 'waiting' ? value : 'idle';
}

/** One file's content as a live session, or null when it does not look like one. Pure. */
export function parseEntry(
  text: string,
  fileName: string,
): { entry: LiveSession; procStart: string | null } | null {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof json !== 'object' || json === null || Array.isArray(json)) return null;
  const r = json as Record<string, unknown>;
  const pid = r.pid;
  if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) return null;
  // the file is named after its process id: a file that says another id is not one of Claude's
  if (`${pid}.json` !== fileName) return null;
  const sessionId = r.sessionId;
  if (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId)) return null;
  const procStart =
    typeof r.procStart === 'string' || typeof r.procStart === 'number' ? String(r.procStart) : null;
  return {
    entry: {
      sessionId,
      kind: asKind(r.kind),
      status: asStatus(r.status),
      pid,
      entrypoint:
        typeof r.entrypoint === 'string' && r.entrypoint.length <= 64 ? r.entrypoint : null,
    },
    procStart,
  };
}

export function readLiveSessions(options: LiveRegistryOptions = {}): RegistryRead {
  const dir = registryDir(options);
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return code === 'ENOENT' ? { ok: true, sessions: [] } : { ok: false };
  }
  const alive = options.isPidAlive ?? defaultIsPidAlive;
  const bootTime = options.bootTimeMs ?? Date.now() - uptime() * 1000;
  const sessions: LiveSession[] = [];
  for (const name of names.filter((n) => FILE_NAME.test(n)).slice(0, MAX_FILES)) {
    const path = join(dir, name);
    let text: string;
    try {
      const info = lstatSync(path);
      if (!info.isFile() || info.size > MAX_FILE_BYTES) continue;
      // From before this boot: its process is gone, and on Windows its id is soon given to some
      // other program.
      if (info.mtimeMs < bootTime - BOOT_SLACK_MS) continue;
      text = readFileSync(path, 'utf8');
    } catch {
      continue; // gone while we looked, or not readable
    }
    const parsed = parseEntry(text, name);
    if (!parsed) continue;
    if (!alive(parsed.entry.pid)) continue;
    const now = options.processStart?.(parsed.entry.pid) ?? null;
    if (now !== null && parsed.procStart !== null && now !== parsed.procStart) continue; // pid reused
    sessions.push(parsed.entry);
  }
  return { ok: true, sessions };
}

export interface HolderOptions {
  // Ignore processes that registered with these entrypoints (the yield check ignores Crew's own
  // `claude -p` runs)
  ignoreEntrypoints?: readonly string[];
}

export function holderFrom(
  read: RegistryRead,
  sessionId: string,
  options: HolderOptions = {},
): SessionHolder {
  if (!read.ok) return { state: 'unknown' };
  const ignore = options.ignoreEntrypoints ?? [];
  const hit = read.sessions.find(
    (s) => s.sessionId === sessionId && !(s.entrypoint !== null && ignore.includes(s.entrypoint)),
  );
  return hit ? { state: 'live', status: hit.status, pid: hit.pid } : { state: 'free' };
}

export function liveStatusMap(
  read: RegistryRead,
  ignoreEntrypoints: readonly string[] = ['sdk-cli'],
): Map<string, { status: LiveStatus }> {
  const out = new Map<string, { status: LiveStatus }>();
  if (!read.ok) return out;
  for (const s of read.sessions) {
    if (s.entrypoint !== null && ignoreEntrypoints.includes(s.entrypoint)) continue;
    out.set(s.sessionId, { status: s.status });
  }
  return out;
}

/** What the rest of Crew holds: ask about one session, or list the running ones */
export interface LiveRegistry {
  holderOf(sessionId: string, options?: HolderOptions): SessionHolder;
  list(): RegistryRead;
}

export function createLiveRegistry(options: LiveRegistryOptions = {}): LiveRegistry {
  return {
    holderOf: (sessionId, holderOptions) =>
      holderFrom(readLiveSessions(options), sessionId, holderOptions),
    list: () => readLiveSessions(options),
  };
}
