import { comparablePath } from './paths';
import { folderName } from './rooms';
import { ENGINE_INFO, type EngineKind } from './engines';
import type { DiscoveryMode } from './external';

/** One past or present session of one engine, reduced to what the lists show */
export interface CatalogSession {
  engine: EngineKind;
  sessionId: string;
  folder: string;
  // Its own title (/rename, the CLI's generated title, Gemini's summary) or a short first prompt;
  // never empty
  title: string;
  untitled: boolean;
  mtimeMs: number;
  turns: number | null;
  lastPrompt: string | null;
  // The first line of the last reply (cut short), or null.
  lastReply: string | null;
}

/** A project folder that recently had sessions, with every engine that ran there */
export interface FoundProject {
  folder: string;
  // The folder's own name ("shop").
  name: string;
  engines: EngineKind[];
  // titles of the newest one or two sessions.
  titles: string[];
  sessionCount: number;
  lastMs: number;
  hasRoom: boolean;
}

export const FOUND_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
export const FOUND_MAX = 40;
export const FOUND_SHOWN = 8;
export const PRETICK_MS = 24 * 60 * 60 * 1000;
// A session that changed this recently is "active now".
export const ACTIVE_NOW_MS = 5 * 60 * 1000;
export const STILL_OPEN_MS = 10 * 60 * 1000;
export const SESSIONS_PAGE = 30;

export const STILL_OPEN_WARNING =
  'This session is open in the Claude app or another window. Close it there first, or start a new Crew session from it (a copy; the original is not touched).';
// The same, for an engine whose sessions cannot be copied into a new one.
export const STILL_OPEN_CLOSE_FIRST =
  'This session is open in another window. Close it there first, then continue it in Crew.';

export function engineName(engine: EngineKind): string {
  return ENGINE_INFO[engine].label;
}

export function enginesLine(engines: readonly EngineKind[]): string {
  return engines
    .map((e) => (e === 'claude-cli' ? 'Claude Code' : ENGINE_INFO[e].short))
    .join(' · ');
}

export function isActiveNow(mtimeMs: number, now: number): boolean {
  return now - mtimeMs <= ACTIVE_NOW_MS;
}

// True when the user must confirm before Crew continues this session (it looks open somewhere
// else).
export function looksStillOpen(mtimeMs: number, now: number, liveInCrew = false): boolean {
  return liveInCrew || now - mtimeMs <= STILL_OPEN_MS;
}

const startOfDay = (ms: number): number => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

export function recencyLabel(mtimeMs: number, now: number): string {
  if (now - mtimeMs <= ACTIVE_NOW_MS) return 'active now';
  const days = Math.round((startOfDay(now) - startOfDay(mtimeMs)) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  if (days < 365) return `${Math.floor(days / 30)} months ago`;
  const years = Math.floor(days / 365);
  return years <= 1 ? 'a year ago' : `${years} years ago`;
}

export function groupFoundProjects(
  sessions: readonly CatalogSession[],
  options: {
    now: number;
    windowMs?: number;
    exists: (folder: string) => boolean;
    hasRoom?: (folder: string) => boolean;
    max?: number;
  },
): FoundProject[] {
  const windowMs = options.windowMs ?? FOUND_WINDOW_MS;
  const byFolder = new Map<string, CatalogSession[]>();
  for (const s of sessions) {
    if (options.now - s.mtimeMs > windowMs) continue;
    const key = comparablePath(s.folder);
    if (key === '') continue;
    const list = byFolder.get(key);
    if (list) list.push(s);
    else byFolder.set(key, [s]);
  }
  const rows: FoundProject[] = [];
  for (const list of byFolder.values()) {
    list.sort((a, b) => b.mtimeMs - a.mtimeMs);
    const newest = list[0] as CatalogSession;
    if (!options.exists(newest.folder)) continue;
    const engines: EngineKind[] = [];
    for (const s of list) if (!engines.includes(s.engine)) engines.push(s.engine);
    const titles: string[] = [];
    for (const s of list) {
      if (s.untitled || titles.includes(s.title)) continue;
      titles.push(s.title);
      if (titles.length >= 2) break;
    }
    rows.push({
      folder: newest.folder,
      name: folderName(newest.folder),
      engines,
      titles,
      sessionCount: list.length,
      lastMs: newest.mtimeMs,
      hasRoom: options.hasRoom?.(newest.folder) ?? false,
    });
  }
  rows.sort((a, b) => b.lastMs - a.lastMs || a.folder.localeCompare(b.folder));
  return rows.slice(0, options.max ?? FOUND_MAX);
}

export function isPreticked(project: Pick<FoundProject, 'lastMs'>, now: number): boolean {
  return now - project.lastMs <= PRETICK_MS;
}

/** the folders ticked at the start, as a set of comparable paths */
export function initialTicks(projects: readonly FoundProject[], now: number): Set<string> {
  return new Set(projects.filter((p) => isPreticked(p, now)).map((p) => comparablePath(p.folder)));
}

export function connectLabel(ticked: readonly Pick<FoundProject, 'lastMs'>[], now: number): string {
  const n = ticked.length;
  if (n === 0) return 'Connect';
  const active = ticked.every((p) => isPreticked(p, now));
  return `Connect ${n} ${active ? 'active ' : ''}${n === 1 ? 'project' : 'projects'}`;
}

export function visibleProjects<T>(projects: readonly T[], showAll: boolean): T[] {
  return showAll ? [...projects] : projects.slice(0, FOUND_SHOWN);
}

export interface PreviewMessage {
  role: 'user' | 'assistant';
  text: string;
}

export interface SessionPreview {
  messages: PreviewMessage[];
  earlier: boolean;
}

export function firstLine(text: string, max = 140): string {
  const line =
    text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l !== '') ?? '';
  return line.length > max ? line.slice(0, max - 1).trimEnd() + '…' : line;
}

export interface SessionRef {
  engine: EngineKind;
  sessionId: string;
  folder: string;
}

export type ContinueSessionResult =
  | { ok: true; agentId: string; roomId: string | null; reused: boolean }
  | { ok: false; error: string; activeElsewhere?: true; canFork?: boolean };

export type ContinueStatus =
  | { found: false }
  | {
      found: true;
      open: boolean;
      canFork: boolean;
      lastActiveMs?: number;
      quietInMs?: number;
      continuedBy?: string;
    };

export interface SessionsPage {
  sessions: CatalogSession[];
  total: number;
}

export interface FoundResult {
  mode: DiscoveryMode;
  hooksInstalled: boolean;
  projects: FoundProject[];
  now: number;
}

export interface FolderSessions {
  sessions: CatalogSession[];
  now: number;
}

export function isClaudeScratchFolder(folder: string): boolean {
  const key = comparablePath(folder) + '/';
  return (
    key.includes('/scratch-workspaces/') &&
    /\/claude-data\/|\/application support\/claude\/|\/roaming\/claude\/|\/\.config\/claude\/|\/anthropicclaude\//.test(
      key,
    )
  );
}

// the first `pages` pages of a folder's sessions (a page is SESSIONS_PAGE long).
export function sessionsUpTo<T>(sessions: readonly T[], pages: number): T[] {
  return sessions.slice(0, Math.max(1, pages) * SESSIONS_PAGE);
}

export function turnsLabel(turns: number | null): string | null {
  if (turns === null || turns <= 0) return null;
  return `${turns} ${turns === 1 ? 'turn' : 'turns'}`;
}

export function exchangeLine(
  session: Pick<CatalogSession, 'lastPrompt' | 'lastReply'>,
): string | null {
  if (session.lastPrompt && session.lastReply)
    return `${session.lastPrompt}  →  ${session.lastReply}`;
  return session.lastPrompt ?? session.lastReply;
}
