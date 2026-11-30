import { open, readdir, stat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { comparablePath } from '@shared/paths';
import { ENGINES, type EngineKind } from '@shared/engines';
import {
  FOUND_MAX,
  FOUND_WINDOW_MS,
  firstLine,
  groupFoundProjects,
  type CatalogSession,
  type FoundProject,
  type PreviewMessage,
  type SessionPreview,
  type SessionRef,
} from '@shared/sessionCatalog';
import { checkTranscriptPath, projectDirMayHold } from './transcriptPath';
import {
  NON_INTERACTIVE_ENTRYPOINTS,
  cleanPrompt,
  extractMeta,
  folderContains,
  linesOf,
  promptText,
  replyText,
} from './transcriptDiscovery';
import { CodexRolloutParser } from './engines/codexRollout';
import type { MonitorItem } from './engines/monitorTypes';

const HEAD_BYTES = 48 * 1024;
const TAIL_BYTES = 192 * 1024;
const CODEX_HEAD_BYTES = 128 * 1024;
const PREVIEW_TAIL_BYTES = 1024 * 1024;
// Most files of one engine read in one scan (the newest).
const DEFAULT_MAX_FILES = 150;
const MAX_PROJECT_DIRS = 600;
const PREVIEW_MESSAGES = 20;
const PREVIEW_TEXT = 4000;
const LIST_PROMPT = 140;

export interface CatalogRoots {
  claudeProjects: string;
  codexHome: string;
  desktopSessions?: readonly string[];
}

export interface CatalogOptions {
  roots: CatalogRoots;
  now: number;
  windowMs: number | null;
  folder: string | null;
  // Only these engines (default: all of them).
  engines?: readonly EngineKind[];
  isOwnSession?: (sessionId: string) => boolean;
  maxFiles?: number;
  stats?: CatalogStats;
}

const SKIPPED_FILES_FACTOR = 4;

export interface CatalogStats {
  claude: {
    /** `<config>/projects`: listed, not there, or there but not readable (a permission problem) */
    root: 'read' | 'missing' | 'unreadable' | 'not looked at';
    projectDirs: number;
    files: number;
    // Session files last changed before the time window (too old to list).
    tooOld: number;
    own: number;
    // Files whose real path is outside the projects folder.
    refused: number;
    noFolder: number;
    scripted: number;
    unreadable: number;
  };
  records: {
    files: number;
    // Records with no folder on this computer (remote and SSH sessions).
    notLocal: number;
    archived: number;
    tooOld: number;
    withTranscript: number;
    // Sessions listed from the record alone.
    listed: number;
  };
  sessions: number;
  excluded: number;
  foldersGone: number;
  foldersUnreadable: number;
  worktreesFolded: number;
  projects: number;
}

export const emptyCatalogStats = (): CatalogStats => ({
  claude: {
    root: 'not looked at',
    projectDirs: 0,
    files: 0,
    tooOld: 0,
    own: 0,
    refused: 0,
    noFolder: 0,
    scripted: 0,
    unreadable: 0,
  },
  records: { files: 0, notLocal: 0, archived: 0, tooOld: 0, withTranscript: 0, listed: 0 },
  sessions: 0,
  excluded: 0,
  foldersGone: 0,
  foldersUnreadable: 0,
  worktreesFolded: 0,
  projects: 0,
});

export function describeCatalogStats(s: CatalogStats): string {
  const c = s.claude;
  return (
    `Claude Code projects folder ${c.root}, ${c.projectDirs} project folders, ${c.files} recent session files ` +
    `(left out: ${c.tooOld} too old, ${c.own} Crew's own, ${c.scripted} run by scripts, ${c.noFolder} with no folder, ${c.refused} outside the folder, ` +
    `${c.unreadable} unreadable); Claude app session records ${s.records.files} ` +
    `(${s.records.withTranscript} already listed, ${s.records.listed} listed from the record alone, ${s.records.archived} archived, ` +
    `${s.records.notLocal} not on this computer, ${s.records.tooOld} too old); ${s.sessions} sessions in all, ${s.excluded} in temp or scratch folders, ` +
    `${s.foldersGone} folders gone, ${s.foldersUnreadable} folders not readable, ${s.worktreesFolded} from removed worktrees; ` +
    `${s.projects} projects shown`
  );
}

const errorCode = (error: unknown): string | undefined =>
  typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code?: unknown }).code)
    : undefined;

/** A session plus where its file is. The path never leaves main. */
export interface CatalogEntry extends CatalogSession {
  file: string;
  recordOnly?: boolean;
}

async function readBytes(path: string, start: number, length: number): Promise<Buffer> {
  const handle = await open(path, 'r');
  try {
    const buffer = Buffer.alloc(length);
    let read = 0;
    while (read < length) {
      const { bytesRead } = await handle.read(buffer, read, length - read, start + read);
      if (bytesRead === 0) break;
      read += bytesRead;
    }
    return buffer.subarray(0, read);
  } finally {
    await handle.close();
  }
}

interface HeadTail {
  head: string[];
  /** the last lines. When `whole` is true this is every line of the file. */
  tail: string[];
  /** True when the file was small enough to be read completely */
  whole: boolean;
}

async function headAndTail(
  path: string,
  size: number,
  headBytes: number,
  tailBytes: number,
): Promise<HeadTail> {
  if (size <= Math.max(headBytes, tailBytes)) {
    const all = linesOf(await readBytes(path, 0, size), false, false);
    return { head: all, tail: all, whole: true };
  }
  const head = linesOf(await readBytes(path, 0, headBytes), false, true);
  const tail = linesOf(await readBytes(path, size - tailBytes, tailBytes), true, false);
  return { head, tail, whole: false };
}

function feed(parser: { push(text: string): MonitorItem[] }, ht: HeadTail): MonitorItem[] {
  const items = ht.whole ? [] : parser.push(ht.head.join('\n') + '\n');
  items.push(...parser.push(ht.tail.join('\n') + '\n'));
  return items;
}

const asRecord = (v: unknown): Record<string, unknown> | undefined =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : undefined;

function parseLine(line: string): Record<string, unknown> | undefined {
  if (line === '' || line.length > 2 * 1024 * 1024) return undefined;
  try {
    return asRecord(JSON.parse(line));
  } catch {
    return undefined;
  }
}

function pushMessage(list: PreviewMessage[], message: PreviewMessage): void {
  const last = list[list.length - 1];
  if (last && last.role === 'assistant' && message.role === 'assistant') {
    last.text = `${last.text}\n\n${message.text}`;
  } else list.push({ ...message });
}

export function claudeMessages(lines: readonly string[]): PreviewMessage[] {
  const out: PreviewMessage[] = [];
  for (const line of lines) {
    if (!line.includes('"user"') && !line.includes('"assistant"')) continue;
    const o = parseLine(line);
    if (!o || (o.type !== 'user' && o.type !== 'assistant')) continue;
    if (o.isSidechain === true || o.isMeta === true) continue;
    const content = asRecord(o.message)?.content;
    if (o.type === 'user') {
      const text = promptText(content);
      if (text !== null) pushMessage(out, { role: 'user', text });
    } else {
      const text = replyText(content);
      if (text !== null) pushMessage(out, { role: 'assistant', text });
    }
  }
  return out;
}

interface ItemSummary {
  sessionId: string | null;
  cwd: string | null;
  title: string | null;
  skip: boolean;
  messages: PreviewMessage[];
}

// what the Codex parser's items say about a session.
export function summarizeItems(items: readonly MonitorItem[]): ItemSummary {
  const out: ItemSummary = { sessionId: null, cwd: null, title: null, skip: false, messages: [] };
  for (const item of items) {
    if (item.kind === 'meta') {
      out.sessionId ??= item.sessionId ?? null;
      out.cwd ??= item.cwd ?? null;
      out.title ??= item.title ?? null;
      if (item.skip) out.skip = true;
    } else if (item.kind === 'turn_start') {
      if (!item.prompt.startsWith('(') && item.prompt.trim() !== '')
        pushMessage(out.messages, { role: 'user', text: item.prompt.trim() });
    } else if (item.kind === 'event' && item.event.type === 'message_done') {
      const text = item.event.payload.text;
      if (typeof text === 'string' && text.trim() !== '')
        pushMessage(out.messages, { role: 'assistant', text: text.trim() });
    }
  }
  return out;
}

const clipText = (text: string, max: number) =>
  text.length > max ? text.slice(0, max - 1).trimEnd() + '…' : text;

function build(
  engine: EngineKind,
  base: { sessionId: string; folder: string; mtimeMs: number; file: string },
  title: string | null,
  firstPrompt: string | null,
  messages: readonly PreviewMessage[],
  whole: boolean,
): CatalogEntry {
  const chosen = title ?? firstPrompt;
  const lastUser = [...messages].reverse().find((m) => m.role === 'user');
  const lastReply = [...messages].reverse().find((m) => m.role === 'assistant');
  return {
    engine,
    ...base,
    title: chosen ? clipText(chosen.replace(/\s+/g, ' ').trim(), 60) : 'Untitled session',
    untitled: !chosen,
    turns: whole ? messages.filter((m) => m.role === 'user').length : null,
    lastPrompt: lastUser ? clipText(lastUser.text.replace(/\s+/g, ' '), LIST_PROMPT) : null,
    lastReply: lastReply ? firstLine(lastReply.text, LIST_PROMPT) || null : null,
  };
}

async function claudeEntries(o: CatalogOptions): Promise<CatalogEntry[]> {
  const root = o.roots.claudeProjects;
  const stats = o.stats?.claude;
  let dirs: string[];
  try {
    dirs = (await readdir(root, { withFileTypes: true }))
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
  } catch (error) {
    if (stats) stats.root = errorCode(error) === 'ENOENT' ? 'missing' : 'unreadable';
    return [];
  }
  if (stats) {
    stats.root = 'read';
    stats.projectDirs = dirs.length;
  }
  const folder = o.folder;
  if (folder !== null) dirs = dirs.filter((d) => projectDirMayHold(d, folder));
  const candidates: { path: string; id: string; mtimeMs: number; size: number }[] = [];
  for (const dir of dirs.slice(0, MAX_PROJECT_DIRS)) {
    let files: string[];
    try {
      files = (await readdir(join(root, dir), { withFileTypes: true }))
        .filter((f) => f.isFile() && f.name.toLowerCase().endsWith('.jsonl'))
        .map((f) => f.name);
    } catch {
      continue;
    }
    for (const name of files) {
      const path = join(root, dir, name);
      try {
        const st = await stat(path);
        if (st.size === 0) continue;
        if (o.windowMs !== null && o.now - st.mtimeMs > o.windowMs) {
          if (stats) stats.tooOld++;
          continue;
        }
        candidates.push({
          path,
          id: name.replace(/\.jsonl$/i, ''),
          mtimeMs: st.mtimeMs,
          size: st.size,
        });
      } catch {
        // gone while we looked
      }
    }
  }
  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  if (stats) stats.files = candidates.length;
  const out: CatalogEntry[] = [];
  // The newest `max` sessions that are somebody's own.
  const max = o.maxFiles ?? DEFAULT_MAX_FILES;
  for (const c of candidates.slice(0, max * SKIPPED_FILES_FACTOR)) {
    if (out.length >= max) break;
    if (o.isOwnSession?.(c.id)) {
      if (stats) stats.own++;
      continue;
    }
    const checked = await checkTranscriptPath(c.path, root);
    if (!checked.ok) {
      if (stats) stats.refused++;
      continue;
    }
    try {
      const { head, tail, whole } = await headAndTail(c.path, c.size, HEAD_BYTES, TAIL_BYTES);
      const meta = extractMeta(head, tail);
      if (meta.cwd === null) {
        if (stats) stats.noFolder++;
        continue;
      }
      if (meta.entrypoint !== null && NON_INTERACTIVE_ENTRYPOINTS.has(meta.entrypoint)) {
        if (stats) stats.scripted++;
        continue;
      }
      if (folder !== null && !folderContains(folder, meta.cwd)) continue;
      const messages = claudeMessages(tail);
      out.push(
        build(
          'claude-cli',
          { sessionId: c.id, folder: meta.cwd, mtimeMs: c.mtimeMs, file: c.path },
          meta.customTitle ?? meta.aiTitle,
          meta.firstPrompt,
          messages,
          whole,
        ),
      );
    } catch {
      if (stats) stats.unreadable++; // unreadable: skipped
    }
  }
  return out;
}

async function codexEntries(o: CatalogOptions): Promise<CatalogEntry[]> {
  const root = join(o.roots.codexHome, 'sessions');
  const names = async (path: string, pattern: RegExp): Promise<string[]> => {
    try {
      return (await readdir(path, { withFileTypes: true }))
        .filter((d) => d.isDirectory() && pattern.test(d.name))
        .map((d) => d.name)
        .sort()
        .reverse();
    } catch {
      return [];
    }
  };
  const files: { path: string; name: string }[] = [];
  const limit = (o.maxFiles ?? DEFAULT_MAX_FILES) * 2;
  outer: for (const y of await names(root, /^\d{4}$/)) {
    for (const m of await names(join(root, y), /^\d{2}$/)) {
      for (const d of await names(join(root, y, m), /^\d{2}$/)) {
        const day = join(root, y, m, d);
        let list: string[];
        try {
          list = (await readdir(day, { withFileTypes: true }))
            .filter((f) => f.isFile() && /^rollout-.*\.jsonl$/.test(f.name))
            .map((f) => f.name);
        } catch {
          continue;
        }
        for (const name of list) files.push({ path: join(day, name), name });
        if (files.length >= limit) break outer;
      }
    }
  }
  files.sort((a, b) => b.name.localeCompare(a.name));
  const out: CatalogEntry[] = [];
  let reads = 0;
  for (const f of files) {
    if (reads >= (o.maxFiles ?? DEFAULT_MAX_FILES)) break;
    let st;
    try {
      st = await stat(f.path);
    } catch {
      continue;
    }
    if (st.size === 0) continue;
    if (o.windowMs !== null && o.now - st.mtimeMs > o.windowMs) continue;
    reads++;
    try {
      const { head, tail, whole } = await headAndTail(
        f.path,
        st.size,
        CODEX_HEAD_BYTES,
        TAIL_BYTES,
      );
      let cwd = '';
      const parser = new CodexRolloutParser(() => cwd);
      const sum = summarizeItems(feed(parser, { head, tail, whole }));
      cwd = sum.cwd ?? '';
      if (sum.skip || sum.sessionId === null || cwd === '') continue;
      if (o.folder !== null && !folderContains(o.folder, cwd)) continue;
      if (o.isOwnSession?.(sum.sessionId)) continue;
      const first = sum.messages.find((m) => m.role === 'user');
      out.push(
        build(
          'codex-cli',
          { sessionId: sum.sessionId, folder: cwd, mtimeMs: st.mtimeMs, file: f.path },
          sum.title,
          first ? cleanPrompt(first.text, 60) : null,
          sum.messages,
          whole,
        ),
      );
    } catch {
      // unreadable: skipped
    }
  }
  return out;
}

// Every session that matches, all engines merged, newest first.
export async function scanCatalog(options: CatalogOptions): Promise<CatalogEntry[]> {
  const wanted = options.engines ?? ENGINES;
  const run = async (engine: EngineKind, fn: () => Promise<CatalogEntry[]>) =>
    wanted.includes(engine) ? fn().catch(() => []) : [];
  const claude = await run('claude-cli', () => claudeEntries(options));
  const codex = await run('codex-cli', () => codexEntries(options));
  // sessions the Claude app knows about whose conversation file is not on this computer
  const have = new Set(claude.map((s) => s.sessionId));
  const records = await run('claude-cli', () => desktopRecordEntries(options, have));
  return [...claude, ...records, ...codex].sort((a, b) => b.mtimeMs - a.mtimeMs);
}

const RECORD_MAX_BYTES = 512 * 1024;
const MAX_RECORD_FILES = 400;

// A time the Claude app wrote: milliseconds, or a date in text. Null when it is neither.
function timeOf(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

export function parseDesktopRecord(
  text: string,
  recordName: string,
  absolute: (path: string) => boolean = isAbsolute,
): {
  sessionId: string;
  folder: string;
  title: string | null;
  lastMs: number | null;
  archived: boolean;
} | null {
  let o: Record<string, unknown> | undefined;
  try {
    o = asRecord(JSON.parse(text));
  } catch {
    return null;
  }
  if (!o) return null;
  const text1 = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
  const folder = text1(o.cwd) ?? text1(asRecord(o.folderPlace)?.cwd) ?? text1(o.originCwd);
  if (folder === null || folder.includes('://') || !absolute(folder)) return null;
  const id = text1(o.cliSessionId) ?? recordName.replace(/\.json$/i, '');
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(id)) return null;
  const title = text1(o.title);
  return {
    sessionId: id,
    folder,
    title: title === null ? null : cleanPrompt(title, 60),
    lastMs: timeOf(o.lastActivityAt) ?? timeOf(o.lastTurnEdgeAt) ?? timeOf(o.createdAt),
    archived: o.isArchived === true,
  };
}

async function transcriptIds(projects: string): Promise<Set<string>> {
  const ids = new Set<string>();
  try {
    const dirs = (await readdir(projects, { withFileTypes: true })).filter((d) => d.isDirectory());
    for (const dir of dirs.slice(0, MAX_PROJECT_DIRS)) {
      try {
        for (const name of await readdir(join(projects, dir.name))) {
          if (name.toLowerCase().endsWith('.jsonl')) ids.add(name.slice(0, -'.jsonl'.length));
        }
      } catch {
        // unreadable: skipped
      }
    }
  } catch {
    // no projects folder: no ids
  }
  return ids;
}

async function desktopRecordEntries(
  o: CatalogOptions,
  have: ReadonlySet<string>,
): Promise<CatalogEntry[]> {
  const stats = o.stats?.records;
  const out: CatalogEntry[] = [];
  const names = async (dir: string): Promise<{ name: string; dir: boolean }[]> => {
    try {
      return (await readdir(dir, { withFileTypes: true })).map((d) => ({
        name: d.name,
        dir: d.isDirectory(),
      }));
    } catch {
      return [];
    }
  };
  let looked = 0;
  let onDisk: Set<string> | null = null;
  for (const root of o.roots.desktopSessions ?? []) {
    for (const a of (await names(root)).filter((d) => d.dir)) {
      for (const b of (await names(join(root, a.name))).filter((d) => d.dir)) {
        const dir = join(root, a.name, b.name);
        for (const f of await names(dir)) {
          if (f.dir || !/^local_[A-Za-z0-9_.-]+\.json$/i.test(f.name)) continue;
          if (++looked > MAX_RECORD_FILES) return out;
          if (stats) stats.files++;
          const path = join(dir, f.name);
          try {
            const st = await stat(path);
            if (!st.isFile() || st.size === 0 || st.size > RECORD_MAX_BYTES) continue;
            const record = parseDesktopRecord(
              (await readBytes(path, 0, st.size)).toString('utf8'),
              f.name,
            );
            if (record === null) {
              if (stats) stats.notLocal++;
              continue;
            }
            if (record.archived) {
              if (stats) stats.archived++;
              continue;
            }
            onDisk ??= await transcriptIds(o.roots.claudeProjects);
            if (
              have.has(record.sessionId) ||
              onDisk.has(record.sessionId) ||
              out.some((e) => e.sessionId === record.sessionId)
            ) {
              if (stats) stats.withTranscript++;
              continue;
            }
            if (o.isOwnSession?.(record.sessionId)) continue;
            const mtimeMs = record.lastMs ?? st.mtimeMs;
            if (o.windowMs !== null && o.now - mtimeMs > o.windowMs) {
              if (stats) stats.tooOld++;
              continue;
            }
            if (o.folder !== null && !folderContains(o.folder, record.folder)) continue;
            if (stats) stats.listed++;
            out.push({
              ...build(
                'claude-cli',
                { sessionId: record.sessionId, folder: record.folder, mtimeMs, file: path },
                record.title,
                null,
                [],
                false,
              ),
              recordOnly: true,
            });
          } catch {
            // unreadable: skipped
          }
        }
      }
    }
  }
  return out;
}

export type FolderState = 'there' | 'gone' | 'unreadable';

export async function folderState(
  path: string,
  statFn: (path: string) => Promise<{ isDirectory(): boolean }> = stat,
): Promise<FolderState> {
  try {
    return (await statFn(path)).isDirectory() ? 'there' : 'gone';
  } catch (error) {
    const code = errorCode(error);
    return code === 'EPERM' || code === 'EACCES' ? 'unreadable' : 'gone';
  }
}

export function worktreeProject(folder: string): string | null {
  const m = folder.match(/^(.+?)[\\/]\.claude[\\/]worktrees[\\/][^\\/]+/);
  return m ? (m[1] as string) : null;
}

export async function scanFoundProjects(options: {
  roots: CatalogRoots;
  now: number;
  isOwnSession?: (sessionId: string) => boolean;
  exclude?: (folder: string) => boolean;
  hasRoom?: (folder: string) => boolean;
  windowMs?: number;
  stats?: CatalogStats;
  folderState?: (folder: string) => Promise<FolderState>;
}): Promise<FoundProject[]> {
  const windowMs = options.windowMs ?? FOUND_WINDOW_MS;
  const stats = options.stats;
  const look = options.folderState ?? ((folder: string) => folderState(folder));
  const sessions = await scanCatalog({
    roots: options.roots,
    now: options.now,
    windowMs,
    folder: null,
    ...(options.isOwnSession ? { isOwnSession: options.isOwnSession } : {}),
    ...(stats ? { stats } : {}),
  });
  const allowed = sessions.filter((s) => !options.exclude?.(s.folder));
  const states = new Map<string, FolderState>();
  const stateOf = async (folder: string): Promise<FolderState> => {
    const key = comparablePath(folder);
    let state = states.get(key);
    if (state === undefined) {
      state = await look(folder);
      states.set(key, state);
    }
    return state;
  };
  const kept: CatalogEntry[] = [];
  let folded = 0;
  for (const s of allowed) {
    if ((await stateOf(s.folder)) !== 'gone') {
      kept.push(s);
      continue;
    }
    // a removed worktree: the session belongs to the project the worktree was made from
    const project = worktreeProject(s.folder);
    if (project === null || options.exclude?.(project)) continue;
    if ((await stateOf(project)) === 'gone') continue;
    kept.push({ ...s, folder: project });
    folded++;
  }
  const projects = groupFoundProjects(kept, {
    now: options.now,
    windowMs,
    exists: (f) => states.get(comparablePath(f)) !== 'gone',
    ...(options.hasRoom ? { hasRoom: options.hasRoom } : {}),
    max: FOUND_MAX,
  });
  if (stats) {
    const all = [...states.values()];
    stats.sessions = sessions.length;
    stats.excluded = sessions.length - allowed.length;
    stats.foldersGone = all.filter((s) => s === 'gone').length;
    stats.foldersUnreadable = all.filter((s) => s === 'unreadable').length;
    stats.worktreesFolded = folded;
    stats.projects = projects.length;
  }
  return projects;
}

export async function scanFolderSessions(options: {
  roots: CatalogRoots;
  now: number;
  folder: string;
  isOwnSession?: (sessionId: string) => boolean;
}): Promise<CatalogEntry[]> {
  return scanCatalog({
    roots: options.roots,
    now: options.now,
    windowMs: null,
    folder: options.folder,
    maxFiles: 400,
    ...(options.isOwnSession ? { isOwnSession: options.isOwnSession } : {}),
  });
}

// Find one listed session again by what the window knows (never a path).
export async function findCatalogSession(
  options: { roots: CatalogRoots; now: number },
  ref: SessionRef,
): Promise<CatalogEntry | null> {
  const all = await scanCatalog({
    roots: options.roots,
    now: options.now,
    windowMs: null,
    folder: ref.folder,
    engines: [ref.engine],
    maxFiles: 400,
  });
  return all.find((s) => s.engine === ref.engine && s.sessionId === ref.sessionId) ?? null;
}

export async function readSessionPreview(entry: CatalogEntry): Promise<SessionPreview> {
  // known only from the Claude app's record: there is no conversation to read, and the record is
  // not one
  if (entry.recordOnly) return { messages: [], earlier: false };
  try {
    const size = (await stat(entry.file)).size;
    let messages: PreviewMessage[] = [];
    let earlier = false;
    if (entry.engine === 'claude-cli') {
      const ht = await headAndTail(entry.file, size, 0, PREVIEW_TAIL_BYTES);
      messages = claudeMessages(ht.tail);
      earlier = !ht.whole && size > PREVIEW_TAIL_BYTES;
    } else if (entry.engine === 'codex-cli') {
      const ht = await headAndTail(entry.file, size, CODEX_HEAD_BYTES, PREVIEW_TAIL_BYTES);
      messages = summarizeItems(feed(new CodexRolloutParser(() => entry.folder), ht)).messages;
      earlier = !ht.whole;
    }
    if (messages.length > PREVIEW_MESSAGES) {
      messages = messages.slice(-PREVIEW_MESSAGES);
      earlier = true;
    }
    return {
      messages: messages.map((m) => ({ role: m.role, text: clipText(m.text, PREVIEW_TEXT) })),
      earlier,
    };
  } catch {
    return { messages: [], earlier: false };
  }
}
