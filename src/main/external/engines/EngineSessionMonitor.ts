import { promises as fsp } from 'node:fs';
import { join } from 'node:path';
import { TextDecoder } from 'node:util';
import * as zlib from 'node:zlib';
import type { AgentConfig } from '@shared/agent';
import { ENGINE_INFO, type OtherEngineKind } from '@shared/engines';
import {
  DISCOVERY_RECENT_MS,
  EXTERNAL_COLOR,
  EXTERNAL_ROLE,
  MAX_DISCOVERED_SESSIONS,
  MAX_SESSION_ALIAS,
  type DiscoveryFolder,
  type DiscoveryMode,
} from '@shared/external';
import type { RawAgentEvent } from '@shared/events';
import { comparablePath } from '@shared/paths';
import { EARLIER_PROMPT, FOUND_RUNNING_PROMPT } from '@shared/unseenPrompt';
import type { Scheduler } from '../../agents/Scheduler';
import type { DiscoveryAutoConnect } from '../DiscoveryService';
import type { ExternalHost } from '../ExternalSessionManager';
import { cleanPrompt, folderContains } from '../transcriptDiscovery';
import { newSessionStamp, terminalTurnId } from '../terminalTurnId';
import { sessionDayFolders } from '../../agents/engines/codexOwnLimits';
import { asString, parseJsonLine } from '../../agents/engines/normalize';
import { pickSessionName, uniqueName, type NameSource } from '../sessionName';
import { CodexRolloutParser } from './codexRollout';
import type { MonitorItem, MonitorParser } from './monitorTypes';

export const ENGINE_SCAN_MS = 30_000;
export const ENGINE_READ_MS = 3_000;
export const NOT_READY_RETRY_MS = 2_000;
const MAX_NOT_READY_RETRIES = 5;
// Whole-file read limit for the first look; bigger files are read from their last part.
const FIRST_READ_MAX = 8 * 1024 * 1024;
const TAIL_READ = 2 * 1024 * 1024;
const HEAD_READ = 64 * 1024;
const LIVE_READ_MAX = 1024 * 1024;
const MAX_FILES_PER_ENGINE = 12;
const MAX_FILES_LOOKED_AT = 100;
export const WAIT_KEEP_MS = 4 * 60 * 60_000;
/** The names file: only its newest part is read */
const INDEX_READ_MAX = 512 * 1024;
const MAX_TITLE = 200;
// Codex keeps one lock file per open session here (since mid-2026) and removes it when the session
// closes.
const LOCK_DIR = 'thread-writer-locks';

/** The read-only file operations the monitor uses (injectable for tests) */
export interface MonitorFs {
  readdir(path: string): Promise<string[]>;
  stat(path: string): Promise<{ mtimeMs: number; size: number; dir: boolean } | null>;
  read(path: string, from: number, length: number): Promise<Buffer>;
  // Whether another program holds a lock on the file; null (or no such method) = it cannot be told
  // here.
  locked?(path: string): Promise<boolean | null>;
}

export const realMonitorFs: MonitorFs = {
  readdir: (path) => fsp.readdir(path).catch(() => []),
  stat: async (path) => {
    try {
      const s = await fsp.stat(path);
      return { mtimeMs: s.mtimeMs, size: s.size, dir: s.isDirectory() };
    } catch {
      return null;
    }
  },
  read: async (path, from, length) => {
    const handle = await fsp.open(path, 'r');
    try {
      const buffer = Buffer.alloc(Math.max(0, length));
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, from);
      return buffer.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
  },
  // windows refuses to read a part of a file another program has locked.
  locked: async (path) => {
    if (process.platform !== 'win32') return null;
    try {
      await realMonitorFs.read(path, 0, 1);
      return false;
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === 'EBUSY' ? true : null;
    }
  },
};

export interface EngineSessionMonitorOptions {
  host: ExternalHost;
  scheduler: Scheduler;
  getMode: () => DiscoveryMode;
  getRoomFolders: () => string[];
  isOwnSession: (sessionId: string) => boolean;
  // `$CODEX_HOME` or ~/.codex.
  codexHome: string;
  getAliases?: () => Record<string, string>;
  saveAlias?: (sessionId: string, alias: string | null) => void;
  // The "add a room automatically for new project folders" setting, shared with the Claude Code
  // discovery.
  autoConnect?: DiscoveryAutoConnect;
  now?: () => number;
  fs?: MonitorFs;
  zstd?: ((bytes: Buffer) => Buffer) | null;
}

interface Watched {
  engine: OtherEngineKind;
  file: string;
  zst: boolean;
  parser: MonitorParser;
  sessionId: string | null;
  cwd: string;
  title: string | null;
  firstPrompt: string | null;
  skip: boolean;
  offset: number;
  decoder: TextDecoder;
  mtimeMs: number;
  lastChange: number;
  agentId: string | null;
  name: string;
  nameSource: NameSource;
  turnId: string | null;
  turnSeq: number;
  stamp: string;
  // What is published now only shows what the session last said: marked as a replay (no history,
  // Wrapped, Beans).
  replay: boolean;
  waitId: string | null;
  lockSeen: boolean;
}

const defaultZstd = (): ((bytes: Buffer) => Buffer) | null => {
  const fn = (zlib as unknown as { zstdDecompressSync?: (b: Buffer) => Buffer }).zstdDecompressSync;
  return typeof fn === 'function' ? (b) => fn(b) : null;
};

export class EngineSessionMonitor {
  private readonly watched = new Map<string, Watched>();
  private scanTimer: unknown = null;
  private readTimer: unknown = null;
  private disposed = false;
  private inflight: Promise<void> | null = null;
  private rescan = false;
  private retryTimer: unknown = null;
  private retries = 0;
  private readonly offered = new Set<string>();
  // The names the user gave sessions in Codex itself (session_index.jsonl)
  private titles = new Map<string, string>();
  private titlesSeen = '';
  private readonly fs: MonitorFs;
  private readonly now: () => number;
  private readonly zstd: ((bytes: Buffer) => Buffer) | null;

  constructor(private readonly options: EngineSessionMonitorOptions) {
    this.fs = options.fs ?? realMonitorFs;
    this.now = options.now ?? Date.now;
    this.zstd = options.zstd === undefined ? defaultZstd() : options.zstd;
  }

  start(): void {
    if (this.scanTimer !== null || this.disposed) return;
    void this.scanNow();
    const scan = () => {
      this.scanTimer = this.options.scheduler.setTimeout(() => {
        void this.scanNow().finally(() => !this.disposed && scan());
      }, ENGINE_SCAN_MS);
    };
    const read = () => {
      this.readTimer = this.options.scheduler.setTimeout(() => {
        void this.readNow().finally(() => !this.disposed && read());
      }, ENGINE_READ_MS);
    };
    scan();
    read();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.scanTimer !== null) this.options.scheduler.clearTimeout(this.scanTimer);
    if (this.readTimer !== null) this.options.scheduler.clearTimeout(this.readTimer);
    if (this.retryTimer !== null) this.options.scheduler.clearTimeout(this.retryTimer);
    this.retryTimer = null;
    for (const w of this.watched.values()) this.drop(w);
    this.watched.clear();
  }

  countsFor(folders: readonly string[]): DiscoveryFolder[] {
    const out: DiscoveryFolder[] = [];
    const live = [...this.watched.values()].filter((w) => !w.skip && w.sessionId && w.cwd);
    for (const folder of folders) {
      const inside = live.filter(
        (w) =>
          folderContains(folder, w.cwd) &&
          !folders.some(
            (o) =>
              comparablePath(o).length > comparablePath(folder).length && folderContains(o, w.cwd),
          ),
      );
      if (inside.length === 0) continue;
      out.push({
        folder,
        count: inside.length,
        hooked: 0,
        names: inside.slice(0, 3).map((w) => this.nameFor(w, [])),
      });
    }
    return out;
  }

  shownAgentIds(): string[] {
    return [...this.watched.values()].flatMap((w) => (w.agentId ? [w.agentId] : []));
  }

  scanNow(): Promise<void> {
    if (this.disposed) return Promise.resolve();
    if (this.inflight) {
      this.rescan = true;
      return this.inflight;
    }
    const run = async (): Promise<void> => {
      do {
        this.rescan = false;
        await this.scanOnce();
      } while (this.rescan && !this.disposed);
    };
    this.inflight = run().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  private async scanOnce(): Promise<void> {
    let notReady = 0;
    try {
      const mode = this.options.getMode();
      if (mode === 'off') {
        for (const w of this.watched.values()) this.drop(w);
        this.watched.clear();
        return;
      }
      const found = await this.codexFiles();
      const seen = new Set<string>();
      let sessions = 0;
      for (const f of found) {
        if (this.disposed) return;
        if (sessions >= MAX_FILES_PER_ENGINE) break;
        if (!this.watched.has(f.file) && !(await this.firstLook(f))) notReady += 1;
        seen.add(f.file);
        const w = this.watched.get(f.file);
        if (w && !w.skip) sessions += 1;
      }
      for (const w of [...this.watched.values()]) {
        if (!seen.has(w.file) && !(await this.keepWaiting(w))) {
          this.drop(w);
          this.watched.delete(w.file);
        }
      }
      this.leaveOutOld(found);
      await this.readTitles();
      for (const w of this.watched.values()) {
        if (mode !== 'on') {
          if (w.agentId) this.drop(w);
          continue;
        }
        this.show(w);
        this.refreshName(w);
        await this.syncWait(w);
        await this.endIfClosed(w);
      }
      if (mode === 'on') await this.offerAutoConnect();
    } catch {
      // tried again at the next scan
    } finally {
      this.armRetry(notReady);
    }
  }

  private armRetry(notReady: number): void {
    if (notReady === 0) {
      this.retries = 0;
      return;
    }
    if (this.retryTimer !== null || this.disposed || this.retries >= MAX_NOT_READY_RETRIES) return;
    this.retries += 1;
    this.retryTimer = this.options.scheduler.setTimeout(() => {
      this.retryTimer = null;
      void this.scanNow();
    }, NOT_READY_RETRY_MS);
  }

  // sessions in folders no room holds go to the auto-connector (when the setting is on), once per
  // folder.
  private async offerAutoConnect(): Promise<void> {
    const auto = this.options.autoConnect;
    if (!auto || !auto.enabled()) return;
    const rooms = this.options.getRoomFolders();
    const folders: string[] = [];
    for (const w of this.watched.values()) {
      if (!w.agentId || !w.cwd || rooms.some((r) => folderContains(r, w.cwd))) continue;
      const key = comparablePath(w.cwd);
      if (this.offered.has(key) || folders.some((f) => comparablePath(f) === key)) continue;
      folders.push(w.cwd);
    }
    if (folders.length === 0) return;
    for (const f of folders) this.offered.add(comparablePath(f));
    try {
      await auto.connect(folders);
    } catch {
      // nothing to do: the chips still offer the folder
    }
  }

  private leaveOutOld(found: readonly { file: string; mtimeMs: number }[]): void {
    const changed = new Map(found.map((f) => [f.file, f.mtimeMs]));
    const at = (w: Watched): number => changed.get(w.file) ?? w.mtimeMs;
    const newest = new Map<string, Watched>();
    for (const w of this.watched.values()) {
      if (w.skip || !w.sessionId) continue;
      const other = newest.get(w.sessionId);
      const older = other && (at(other) > at(w) ? w : other);
      if (older !== w) newest.set(w.sessionId, w);
      for (const left of [older, this.options.isOwnSession(w.sessionId) ? w : undefined]) {
        if (!left) continue;
        left.skip = true;
        this.drop(left);
      }
    }
  }

  private async lockState(w: Watched): Promise<'open' | 'closed' | 'unknown'> {
    if (!w.sessionId) return 'unknown';
    const dir = join(this.options.codexHome, LOCK_DIR);
    const lock = join(dir, `${w.sessionId}.lock`);
    if (await this.fs.stat(lock)) {
      w.lockSeen = true;
      return (await this.fs.locked?.(lock)) === false ? 'closed' : 'open';
    }
    return (await this.fs.stat(dir)) ? 'closed' : 'unknown';
  }

  // A session closed in the middle of its turn writes no end: it stops being "working" once its
  // lock is gone
  private async endIfClosed(w: Watched): Promise<void> {
    if (!w.agentId || w.zst || !w.parser.inTurn) return;
    if ((await this.lockState(w)) !== 'closed' || !w.lockSeen || this.disposed) return;
    for (const item of w.parser.closeTurn('stopped')) this.publish(w, item);
  }

  // A session whose file went quiet because it waits for the user stays, as long as Codex has it
  // open.
  private async keepWaiting(w: Watched): Promise<boolean> {
    if (!w.waitId || this.now() - w.mtimeMs >= WAIT_KEEP_MS) return false;
    return (await this.lockState(w)) === 'open';
  }

  private async readTitles(): Promise<void> {
    const file = join(this.options.codexHome, 'session_index.jsonl');
    const s = await this.fs.stat(file);
    const stamp = s && !s.dir ? `${s.mtimeMs}|${s.size}` : '';
    if (stamp === this.titlesSeen) return;
    const next = new Map<string, string>();
    if (s && stamp !== '') {
      const from = Math.max(0, s.size - INDEX_READ_MAX);
      const bytes = await this.fs.read(file, from, s.size - from).catch(() => null);
      if (!bytes) return;
      const text = bytes.toString('utf8');
      // (a read from the middle starts inside a line, which then does not parse)
      for (const line of text.split('\n')) {
        const entry = parseJsonLine(line);
        const id = asString(entry?.id);
        const name = asString(entry?.thread_name)?.trim();
        if (id !== undefined && name) next.set(id, name.slice(0, MAX_TITLE));
      }
    }
    this.titles = next;
    this.titlesSeen = stamp;
  }

  private recent(mtimeMs: number): boolean {
    return this.now() - mtimeMs < DISCOVERY_RECENT_MS;
  }

  private async codexFiles(): Promise<
    { engine: OtherEngineKind; file: string; mtimeMs: number; size: number; cwd?: string }[]
  > {
    const root = join(this.options.codexHome, 'sessions');
    const out: { engine: OtherEngineKind; file: string; mtimeMs: number; size: number }[] = [];
    // The newest few day folders (YYYY/MM/DD) are enough for "changed in the last 30 minutes".
    const years = (await this.fs.readdir(root))
      .filter((n) => /^\d{4}$/.test(n))
      .sort()
      .slice(-2);
    const days: string[] = [];
    for (const y of years) {
      for (const m of (await this.fs.readdir(join(root, y)))
        .filter((n) => /^\d{2}$/.test(n))
        .sort()
        .slice(-2)) {
        for (const d of (await this.fs.readdir(join(root, y, m))).filter((n) =>
          /^\d{2}$/.test(n),
        )) {
          days.push(join(root, y, m, d));
        }
      }
    }
    const look = async (dir: string, wanted: (name: string) => boolean): Promise<void> => {
      for (const name of await this.fs.readdir(dir)) {
        if (!/^rollout-.*\.jsonl(\.zst)?$/.test(name) || !wanted(name)) continue;
        const file = join(dir, name);
        const s = await this.fs.stat(file);
        if (s && !s.dir && this.recent(s.mtimeMs))
          out.push({ engine: 'codex-cli', file, mtimeMs: s.mtimeMs, size: s.size });
      }
    };
    const newest = days.sort().slice(-3);
    for (const dir of newest) await look(dir, () => true);
    // A session stays in the folder of the day it began, however much later it goes on
    const locks = await this.fs.readdir(join(this.options.codexHome, LOCK_DIR));
    for (const lock of locks.filter((n) => n.endsWith('.lock')).slice(0, MAX_FILES_LOOKED_AT)) {
      const id = lock.slice(0, -'.lock'.length);
      for (const day of sessionDayFolders(id)) {
        const dir = join(root, day);
        if (!newest.includes(dir)) await look(dir, (name) => name.endsWith(`-${id}.jsonl`));
      }
    }
    return out.sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, MAX_FILES_LOOKED_AT);
  }

  private async firstLook(f: {
    engine: OtherEngineKind;
    file: string;
    mtimeMs: number;
    size: number;
    cwd?: string;
  }): Promise<boolean> {
    const zst = f.file.endsWith('.zst');
    if (zst && !this.zstd) return true;
    const w: Watched = {
      engine: f.engine,
      file: f.file,
      zst,
      parser: undefined as unknown as Watched['parser'],
      sessionId: null,
      cwd: f.cwd ?? '',
      title: null,
      firstPrompt: null,
      skip: false,
      offset: 0,
      decoder: new TextDecoder('utf-8'),
      mtimeMs: f.mtimeMs,
      lastChange: f.mtimeMs,
      agentId: null,
      name: '',
      nameSource: 'folder',
      turnId: null,
      turnSeq: 0,
      stamp: newSessionStamp(),
      replay: false,
      waitId: null,
      lockSeen: false,
    };
    w.parser = new CodexRolloutParser(() => w.cwd);
    let items: MonitorItem[];
    try {
      if (zst || f.size <= FIRST_READ_MAX) {
        if (f.size > (zst ? FIRST_READ_MAX / 4 : FIRST_READ_MAX)) return true;
        let bytes = await this.fs.read(f.file, 0, f.size);
        if (zst && this.zstd) bytes = this.zstd(bytes);
        const text = zst ? bytes.toString('utf8') : w.decoder.decode(bytes, { stream: true });
        items = w.parser.push(text);
      } else {
        // A big file: its first lines (who and where), then its recent part from a whole line.
        const head = (await this.fs.read(f.file, 0, HEAD_READ)).toString('utf8');
        items = w.parser.push(head.slice(0, head.lastIndexOf('\n') + 1));
        items.push(...w.parser.skipped());
        const tail = w.decoder.decode(await this.fs.read(f.file, f.size - TAIL_READ, TAIL_READ), {
          stream: true,
        });
        items.push(...w.parser.push(tail.slice(tail.indexOf('\n') + 1)));
      }
    } catch {
      return false;
    }
    w.offset = f.size;
    this.learn(w, items);
    // Nothing yet says who this is (the file was seen the moment it was created, before its first
    // line)
    if (!w.sessionId && !w.skip) return false;
    this.watched.set(f.file, w);
    if (!w.skip) (w as Watched & { pendingSummary?: MonitorItem[] }).pendingSummary = items;
    return true;
  }

  /** Who and where, from the meta items; the first prompt for the name */
  private learn(w: Watched, items: readonly MonitorItem[]): void {
    for (const item of items) {
      if (item.kind === 'meta') {
        if (item.sessionId) w.sessionId = item.sessionId;
        if (item.cwd && !w.cwd) w.cwd = item.cwd;
        if (item.title) w.title = item.title;
        if (item.skip) w.skip = true;
      } else if (
        item.kind === 'turn_start' &&
        w.firstPrompt === null &&
        !item.prompt.startsWith('(')
      ) {
        w.firstPrompt = cleanPrompt(item.prompt);
      }
    }
    if (w.sessionId && this.options.isOwnSession(w.sessionId)) w.skip = true;
  }

  async readNow(): Promise<void> {
    if (this.disposed || this.options.getMode() !== 'on') return;
    for (const w of [...this.watched.values()]) {
      if (this.disposed) return;
      if (!w.agentId || w.zst) continue;
      const s = await this.fs.stat(w.file);
      if (!s) continue;
      let moved = false;
      if (s.size > w.offset) {
        const length = Math.min(LIVE_READ_MAX, s.size - w.offset);
        let bytes: Buffer;
        try {
          bytes = await this.fs.read(w.file, w.offset, length);
        } catch {
          continue;
        }
        w.offset += bytes.length;
        w.mtimeMs = s.mtimeMs;
        w.lastChange = this.now();
        const items = w.parser.push(w.decoder.decode(bytes, { stream: true }));
        this.learn(w, items);
        if (w.skip) {
          this.drop(w);
          continue;
        }
        for (const item of items) this.publish(w, item);
        moved = items.length > 0;
        this.refreshName(w);
      } else if (s.size < w.offset) {
        w.offset = s.size; // truncated or rewritten: follow from here
        w.decoder = new TextDecoder('utf-8');
      }
      await this.syncWait(w, moved);
    }
  }

  private async syncWait(w: Watched, again = false): Promise<void> {
    if (!w.agentId || w.zst || this.disposed) return;
    let wait = w.parser.waiting(this.now());
    if (wait && (await this.lockState(w)) === 'closed') {
      // the window was closed at the prompt: nobody waits any more
      for (const item of w.parser.closeTurn('stopped')) this.publish(w, item);
      wait = null;
    }
    const agentId = w.agentId;
    if (!agentId || this.disposed) return;
    if (!wait) {
      if (w.waitId === null) return;
      w.waitId = null;
      if (w.turnId)
        this.publish(w, {
          kind: 'event',
          event: { type: 'terminal_wait', payload: { waiting: false } },
        });
      return;
    }
    if (w.waitId === wait.waitId && !again) return;
    w.waitId = wait.waitId;
    this.publish(w, {
      kind: 'event',
      event: { type: 'terminal_wait', payload: { waiting: true, ...wait } },
    });
  }

  private nameFor(w: Watched, taken: readonly string[]): string {
    return this.workOutName(w, taken).name;
  }

  private workOutName(w: Watched, taken: readonly string[]): { name: string; source: NameSource } {
    const alias = w.sessionId ? this.options.getAliases?.()[w.sessionId] : undefined;
    const picked = pickSessionName({
      alias,
      customTitle: (w.sessionId ? this.titles.get(w.sessionId) : undefined) ?? w.title,
      aiTitle: null,
      firstPrompt: w.firstPrompt,
      cwd: w.cwd,
    });
    const base =
      picked.source === 'folder'
        ? `${ENGINE_INFO[w.engine].short} · ${picked.base.replace(/^Terminal · /, '')}`
        : picked.base;
    return { name: uniqueName(base, taken), source: picked.source };
  }

  private otherNames(w: Watched): string[] {
    return [...this.watched.values()].filter((o) => o !== w && o.agentId).map((o) => o.name);
  }

  // The name again: a first prompt arrived, the user named it in Codex or in Crew.
  private refreshName(w: Watched): void {
    if (!w.agentId) return;
    const { name, source } = this.workOutName(w, this.otherNames(w));
    if (name === w.name && source === w.nameSource) return;
    w.name = name;
    w.nameSource = source;
    this.options.host.updateExternal?.(w.agentId, { name, external: { nameSource: source } });
  }

  /** The aliases setting changed: every name is worked out again */
  refreshNames(): void {
    for (const w of this.watched.values()) this.refreshName(w);
  }

  renameSession(agentId: string, name: string): { ok: true } | { ok: false; error: string } | null {
    const w = [...this.watched.values()].find((o) => o.agentId === agentId);
    if (!w?.sessionId) return null;
    const clean = name.replace(/\s+/g, ' ').trim();
    if (clean.length > MAX_SESSION_ALIAS) {
      return { ok: false, error: `Use ${MAX_SESSION_ALIAS} characters or fewer.` };
    }
    this.options.saveAlias?.(w.sessionId, clean === '' ? null : clean);
    this.refreshName(w);
    return { ok: true };
  }

  private show(w: Watched): void {
    if (w.agentId || w.skip || !w.sessionId) return;
    if (this.shownAgentIds().length >= MAX_DISCOVERED_SESSIONS) return;
    const agentId = `ext-codex-${w.sessionId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 60)}`;
    const { name, source } = this.workOutName(w, this.otherNames(w));
    w.name = name;
    w.nameSource = source;
    const config: AgentConfig = {
      id: agentId,
      name: w.name,
      role: EXTERNAL_ROLE, // the engine chip next to it says which tool
      color: EXTERNAL_COLOR,
      voice: null,
      voiceMuted: true,
      workspacePath: w.cwd,
      model: null,
      adapter: 'external',
      permissionProfile: 'read_only',
      external: {
        sessionId: w.sessionId,
        cwd: w.cwd,
        seen: 'transcript',
        engine: w.engine,
        nameSource: source,
      },
    };
    // Nothing can be answered from here: these tools never ask Crew.
    if (!this.options.host.addExternal(config, { approve: () => undefined })) return;
    w.agentId = agentId;
    const summary = (w as Watched & { pendingSummary?: MonitorItem[] }).pendingSummary ?? [];
    delete (w as Watched & { pendingSummary?: MonitorItem[] }).pendingSummary;
    this.showSummary(w, summary);
  }

  // The first picture of a session: what it is doing now (an open turn and its running tool), or
  // its last reply
  private showSummary(w: Watched, items: readonly MonitorItem[]): void {
    let lastPrompt: string | null = null;
    let lastReply: string | null = null;
    let model: string | null = null;
    let todos: MonitorItem | null = null;
    let limit: MonitorItem | null = null;
    let failure: MonitorItem | null = null;
    let ended: 'done' | 'stopped' | 'error' = 'done';
    const open = new Map<string, MonitorItem>();
    for (const item of items) {
      if (item.kind === 'turn_start') {
        lastPrompt = item.prompt;
        lastReply = null;
        failure = null;
        open.clear();
        todos = null;
      } else if (item.kind === 'event') {
        const e = item.event;
        if (e.type === 'message_done') lastReply = e.payload.text;
        else if (e.type === 'model_info') model = e.payload.model;
        else if (e.type === 'todos_update') todos = item;
        else if (e.type === 'usage_limit') limit = item;
        else if (e.type === 'error') failure = item;
        else if (e.type === 'tool_start') open.set(e.payload.toolUseId, item);
        else if (e.type === 'tool_result') open.delete(e.payload.toolUseId);
      } else if (item.kind === 'turn_end') {
        ended = item.reason;
        // work went on after that refusal
        if (ended === 'done' && limit?.kind === 'event' && limit.event.type === 'usage_limit')
          if (limit.event.payload.status === 'rejected') limit = null;
        open.clear();
      }
    }
    if (w.parser.inTurn) {
      this.publish(w, { kind: 'turn_start', prompt: lastPrompt ?? FOUND_RUNNING_PROMPT });
      if (model)
        this.publish(w, { kind: 'event', event: { type: 'model_info', payload: { model } } });
      if (todos) this.publish(w, todos);
      if (limit && this.limitHolds(limit)) this.publish(w, limit);
      for (const item of open.values()) this.publish(w, item);
      return;
    }
    // a turn that failed long ago is news no more once its limit has reset
    const refused = ended === 'error' && limit !== null && this.limitHolds(limit);
    const failed = ended === 'error' && failure !== null;
    if (lastReply || refused || failed) {
      // Crew only just looked: this turn is long over.
      w.replay = true;
      try {
        this.publish(w, { kind: 'turn_start', prompt: lastPrompt ?? EARLIER_PROMPT });
        if (model)
          this.publish(w, { kind: 'event', event: { type: 'model_info', payload: { model } } });
        if (lastReply)
          this.publish(w, {
            kind: 'event',
            event: { type: 'message_done', payload: { text: lastReply } },
          });
        if (failed && failure) this.publish(w, failure);
        if (limit && this.limitHolds(limit)) this.publish(w, limit);
        const reason = refused || failed ? 'error' : ended === 'done' ? 'done' : 'stopped';
        this.publish(w, { kind: 'turn_end', reason });
      } finally {
        w.replay = false;
      }
    }
  }

  private limitHolds(item: MonitorItem): boolean {
    if (item.kind !== 'event' || item.event.type !== 'usage_limit') return false;
    const at = item.event.payload.resetsAt;
    return at === undefined || at > this.now();
  }

  private publish(w: Watched, item: MonitorItem): void {
    const agentId = w.agentId;
    if (!agentId || item.kind === 'meta') return;
    const host = this.options.host;
    const replay = w.replay ? { replay: true as const } : {};
    if (item.kind === 'turn_start') {
      if (w.turnId)
        host.publishExternal({
          type: 'turn_end',
          agentId,
          turnId: w.turnId,
          payload: { reason: 'stopped' },
          ...replay,
        });
      w.turnId = terminalTurnId(agentId, w.stamp, ++w.turnSeq);
      host.publishExternal({
        type: 'turn_start',
        agentId,
        turnId: w.turnId,
        payload: { userMessage: item.prompt },
        ...replay,
      });
      return;
    }
    if (item.kind === 'turn_end') {
      if (!w.turnId) return;
      host.publishExternal({
        type: 'turn_end',
        agentId,
        turnId: w.turnId,
        payload: { reason: item.reason, ...(item.usage ? { usage: item.usage } : {}) },
        ...replay,
      });
      w.turnId = null;
      return;
    }
    if (!w.turnId) {
      w.turnId = terminalTurnId(agentId, w.stamp, ++w.turnSeq);
      host.publishExternal({
        type: 'turn_start',
        agentId,
        turnId: w.turnId,
        payload: { userMessage: FOUND_RUNNING_PROMPT },
        ...replay,
      });
    }
    host.publishExternal({ ...item.event, agentId, turnId: w.turnId, ...replay } as RawAgentEvent);
  }

  private drop(w: Watched): void {
    if (!w.agentId) return;
    this.options.host.removeExternal(w.agentId);
    w.agentId = null;
    w.turnId = null;
    w.waitId = null;
  }
}
