import { createHash } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import { basename, join } from 'node:path';
import { TextDecoder } from 'node:util';
import * as zlib from 'node:zlib';
import type { AgentConfig } from '@shared/agent';
import { ENGINE_INFO, type OtherEngineKind } from '@shared/engines';
import {
  DISCOVERY_RECENT_MS,
  EXTERNAL_COLOR,
  EXTERNAL_ROLE,
  MAX_DISCOVERED_SESSIONS,
  type DiscoveryFolder,
  type DiscoveryMode,
} from '@shared/external';
import type { RawAgentEvent } from '@shared/events';
import { comparablePath } from '@shared/paths';
import type { Scheduler } from '../../agents/Scheduler';
import type { DiscoveryAutoConnect } from '../DiscoveryService';
import type { ExternalHost } from '../ExternalSessionManager';
import { cleanPrompt, folderContains } from '../transcriptDiscovery';
import { pickSessionName, uniqueName } from '../sessionName';
import { CodexRolloutParser } from './codexRollout';
import { GeminiChatParser } from './geminiChat';
import type { MonitorItem, MonitorParser } from './monitorTypes';

export const ENGINE_SCAN_MS = 30_000;
export const ENGINE_READ_MS = 3_000;
export const NOT_READY_RETRY_MS = 2_000;
const MAX_NOT_READY_RETRIES = 5;
export const GEMINI_QUIET_MS = 8_000;
const FIRST_READ_MAX = 8 * 1024 * 1024;
const TAIL_READ = 2 * 1024 * 1024;
const HEAD_READ = 64 * 1024;
const LIVE_READ_MAX = 1024 * 1024;
const MAX_FILES_PER_ENGINE = 12;

const FOUND_RUNNING = '(Crew found this session already running, so the prompt was not seen.)';
const EARLIER = '(Earlier in the terminal.)';

/** The read-only file operations the monitor uses (injectable for tests) */
export interface MonitorFs {
  readdir(path: string): Promise<string[]>;
  stat(path: string): Promise<{ mtimeMs: number; size: number; dir: boolean } | null>;
  read(path: string, from: number, length: number): Promise<Buffer>;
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
};

export interface EngineSessionMonitorOptions {
  host: ExternalHost;
  scheduler: Scheduler;
  getMode: () => DiscoveryMode;
  getRoomFolders: () => string[];
  // Session ids of Crew's own Codex / Gemini agents: never shown as terminal sessions.
  isOwnSession: (sessionId: string) => boolean;
  codexHome: string;
  geminiHome: string;
  getAliases?: () => Record<string, string>;
  autoConnect?: DiscoveryAutoConnect;
  now?: () => number;
  fs?: MonitorFs;
  zstd?: ((bytes: Buffer) => Buffer) | null;
}

interface Watched {
  engine: OtherEngineKind;
  file: string;
  zst: boolean;
  legacy: boolean;
  parser: MonitorParser & { pushLegacy?: (text: string) => MonitorItem[] };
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
  turnId: string | null;
  turnSeq: number;
}

const defaultZstd = (): ((bytes: Buffer) => Buffer) | null => {
  const fn = (zlib as unknown as { zstdDecompressSync?: (b: Buffer) => Buffer }).zstdDecompressSync;
  return typeof fn === 'function' ? (b) => fn(b) : null;
};

// The project-folder hash Gemini uses for `~/.gemini/tmp/<hash>` (sha256 of the project root path).
export function geminiProjectHash(folder: string): string {
  return createHash('sha256').update(folder).digest('hex');
}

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

  // For the "N sessions found" card in 'ask' mode: per room folder, how many Codex / Gemini
  // sessions are there.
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
      const found = [...(await this.codexFiles()), ...(await this.geminiFiles())];
      const seen = new Set(found.map((f) => f.file));
      for (const w of [...this.watched.values()]) {
        if (!seen.has(w.file)) {
          this.drop(w);
          this.watched.delete(w.file);
        }
      }
      for (const f of found) {
        if (this.disposed) return;
        if (!this.watched.has(f.file) && !(await this.firstLook(f))) notReady += 1;
      }
      for (const w of this.watched.values()) {
        if (mode === 'on') this.show(w);
        else if (w.agentId) this.drop(w);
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

  private recent(mtimeMs: number): boolean {
    return this.now() - mtimeMs < DISCOVERY_RECENT_MS;
  }

  private async codexFiles(): Promise<
    { engine: OtherEngineKind; file: string; mtimeMs: number; size: number; cwd?: string }[]
  > {
    const root = join(this.options.codexHome, 'sessions');
    const out: { engine: OtherEngineKind; file: string; mtimeMs: number; size: number }[] = [];
    // The newest few day folders (YYYY/MM/DD) are enough for "changed in the last 30 minutes"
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
    for (const dir of days.sort().slice(-3)) {
      for (const name of await this.fs.readdir(dir)) {
        if (!/^rollout-.*\.jsonl(\.zst)?$/.test(name)) continue;
        const file = join(dir, name);
        const s = await this.fs.stat(file);
        if (s && !s.dir && this.recent(s.mtimeMs))
          out.push({ engine: 'codex-cli', file, mtimeMs: s.mtimeMs, size: s.size });
      }
    }
    return out.sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, MAX_FILES_PER_ENGINE);
  }

  // `~/.gemini/tmp/<dir>` -> the project folder, from the room folders' hashes and Gemini's own
  // projects list.
  private async geminiProjects(): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    for (const folder of this.options.getRoomFolders()) {
      const spellings = new Set([
        folder,
        folder.replace(/^[a-z]:/, (d) => d.toUpperCase()),
        folder.replace(/^[A-Z]:/, (d) => d.toLowerCase()),
      ]);
      for (const s of spellings) map.set(geminiProjectHash(s), folder);
    }
    try {
      const path = join(this.options.geminiHome, '.gemini', 'projects.json');
      const s = await this.fs.stat(path);
      if (s && !s.dir && s.size < 256 * 1024) {
        const json = JSON.parse((await this.fs.read(path, 0, s.size)).toString('utf8')) as unknown;
        const projects = (json as { projects?: unknown } | null)?.projects;
        if (projects && typeof projects === 'object') {
          for (const [folder, name] of Object.entries(projects as Record<string, unknown>)) {
            if (typeof name === 'string') map.set(name, folder);
          }
        }
      }
    } catch {
      // no list: hashes only
    }
    return map;
  }

  private async geminiFiles(): Promise<
    { engine: OtherEngineKind; file: string; mtimeMs: number; size: number; cwd?: string }[]
  > {
    const root = join(this.options.geminiHome, '.gemini', 'tmp');
    const projects = await this.geminiProjects();
    const out: {
      engine: OtherEngineKind;
      file: string;
      mtimeMs: number;
      size: number;
      cwd?: string;
    }[] = [];
    for (const dir of (await this.fs.readdir(root)).slice(0, 400)) {
      const chats = join(root, dir, 'chats');
      for (const name of await this.fs.readdir(chats)) {
        if (!/^session-.*\.jsonl?$/.test(name)) continue;
        const file = join(chats, name);
        const s = await this.fs.stat(file);
        if (!s || s.dir || !this.recent(s.mtimeMs)) continue;
        const cwd = projects.get(dir);
        out.push({
          engine: 'gemini-cli',
          file,
          mtimeMs: s.mtimeMs,
          size: s.size,
          ...(cwd ? { cwd } : {}),
        });
      }
    }
    return out.sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, MAX_FILES_PER_ENGINE);
  }

  private async firstLook(f: {
    engine: OtherEngineKind;
    file: string;
    mtimeMs: number;
    size: number;
    cwd?: string;
  }): Promise<boolean> {
    const zst = f.file.endsWith('.zst');
    const legacy = f.engine === 'gemini-cli' && f.file.endsWith('.json');
    if (zst && !this.zstd) return true;
    const w: Watched = {
      engine: f.engine,
      file: f.file,
      zst,
      legacy,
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
      turnId: null,
      turnSeq: 0,
    };
    w.parser =
      f.engine === 'codex-cli'
        ? new CodexRolloutParser(() => w.cwd)
        : new GeminiChatParser(() => w.cwd);
    let items: MonitorItem[];
    try {
      if (zst || legacy || f.size <= FIRST_READ_MAX) {
        if (f.size > (zst ? FIRST_READ_MAX / 4 : FIRST_READ_MAX)) return true;
        let bytes = await this.fs.read(f.file, 0, f.size);
        if (zst && this.zstd) bytes = this.zstd(bytes);
        const text =
          zst || legacy ? bytes.toString('utf8') : w.decoder.decode(bytes, { stream: true });
        items = legacy && w.parser.pushLegacy ? w.parser.pushLegacy(text) : w.parser.push(text);
      } else {
        // A big file: its first lines (who and where), then its recent part from a whole line
        const head = (await this.fs.read(f.file, 0, HEAD_READ)).toString('utf8');
        items = w.parser.push(head.slice(0, head.lastIndexOf('\n') + 1));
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
    (w as Watched & { pendingSummary?: MonitorItem[] }).pendingSummary = items;
    return true;
  }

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
    if (w.engine === 'gemini-cli' && !w.sessionId && items.length > 0) {
      const m = basename(w.file).match(/^session-(.+)\.jsonl?$/);
      if (m) w.sessionId = m[1] ?? null;
    }
    if (w.sessionId && this.options.isOwnSession(w.sessionId)) w.skip = true;
  }

  async readNow(): Promise<void> {
    if (this.disposed || this.options.getMode() !== 'on') return;
    for (const w of [...this.watched.values()]) {
      if (this.disposed) return;
      if (!w.agentId || w.zst || w.legacy) continue;
      const s = await this.fs.stat(w.file);
      if (!s) continue;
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
      } else if (s.size < w.offset) {
        w.offset = s.size; // truncated or rewritten: follow from here
        w.decoder = new TextDecoder('utf-8');
      } else if (
        w.engine === 'gemini-cli' &&
        w.parser.looksIdle &&
        this.now() - w.lastChange >= GEMINI_QUIET_MS
      ) {
        for (const item of w.parser.closeTurn()) this.publish(w, item);
      }
    }
  }

  private nameFor(w: Watched, taken: readonly string[]): string {
    const alias = w.sessionId ? this.options.getAliases?.()[w.sessionId] : undefined;
    const picked = pickSessionName({
      alias,
      customTitle: w.title,
      aiTitle: null,
      firstPrompt: w.firstPrompt,
      cwd: w.cwd,
    });
    const base =
      picked.source === 'folder'
        ? `${ENGINE_INFO[w.engine].short} · ${picked.base.replace(/^Terminal · /, '')}`
        : picked.base;
    return uniqueName(base, taken);
  }

  private show(w: Watched): void {
    if (w.agentId || w.skip || !w.sessionId) return;
    if (this.shownAgentIds().length >= MAX_DISCOVERED_SESSIONS) return;
    const agentId = `ext-${w.engine === 'codex-cli' ? 'codex' : 'gemini'}-${w.sessionId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 60)}`;
    const others = [...this.watched.values()]
      .filter((o) => o !== w && o.agentId)
      .map((o) => o.name);
    w.name = this.nameFor(w, others);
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
        nameSource: w.title ? 'title' : w.firstPrompt ? 'prompt' : 'folder',
      },
    };
    // Nothing can be answered: these tools never ask Crew.
    if (!this.options.host.addExternal(config, { approve: () => undefined })) return;
    w.agentId = agentId;
    const summary = (w as Watched & { pendingSummary?: MonitorItem[] }).pendingSummary ?? [];
    delete (w as Watched & { pendingSummary?: MonitorItem[] }).pendingSummary;
    this.showSummary(w, summary);
  }

  private showSummary(w: Watched, items: readonly MonitorItem[]): void {
    let lastPrompt: string | null = null;
    let lastReply: string | null = null;
    let model: string | null = null;
    let todos: MonitorItem | null = null;
    const open = new Map<string, MonitorItem>();
    for (const item of items) {
      if (item.kind === 'turn_start') {
        lastPrompt = item.prompt;
        lastReply = null;
        open.clear();
        todos = null;
      } else if (item.kind === 'event') {
        const e = item.event;
        if (e.type === 'message_done') lastReply = e.payload.text;
        else if (e.type === 'model_info') model = e.payload.model;
        else if (e.type === 'todos_update') todos = item;
        else if (e.type === 'tool_start') open.set(e.payload.toolUseId, item);
        else if (e.type === 'tool_result') open.delete(e.payload.toolUseId);
      } else if (item.kind === 'turn_end') {
        open.clear();
      }
    }
    if (
      w.parser.inTurn &&
      !(
        w.engine === 'gemini-cli' &&
        w.parser.looksIdle &&
        this.now() - w.mtimeMs >= GEMINI_QUIET_MS
      )
    ) {
      this.publish(w, { kind: 'turn_start', prompt: lastPrompt ?? FOUND_RUNNING });
      if (model)
        this.publish(w, { kind: 'event', event: { type: 'model_info', payload: { model } } });
      if (todos) this.publish(w, todos);
      for (const item of open.values()) this.publish(w, item);
      return;
    }
    if (w.parser.inTurn) w.parser.closeTurn();
    if (lastReply) {
      this.publish(w, { kind: 'turn_start', prompt: lastPrompt ?? EARLIER });
      if (model)
        this.publish(w, { kind: 'event', event: { type: 'model_info', payload: { model } } });
      this.publish(w, {
        kind: 'event',
        event: { type: 'message_done', payload: { text: lastReply } },
      });
      this.publish(w, { kind: 'turn_end', reason: 'done' });
    }
  }

  private publish(w: Watched, item: MonitorItem): void {
    const agentId = w.agentId;
    if (!agentId || item.kind === 'meta') return;
    const host = this.options.host;
    if (item.kind === 'turn_start') {
      if (w.turnId)
        host.publishExternal({
          type: 'turn_end',
          agentId,
          turnId: w.turnId,
          payload: { reason: 'stopped' },
        });
      w.turnId = `${agentId}:t${++w.turnSeq}`;
      host.publishExternal({
        type: 'turn_start',
        agentId,
        turnId: w.turnId,
        payload: { userMessage: item.prompt },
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
      });
      w.turnId = null;
      return;
    }
    if (!w.turnId) {
      w.turnId = `${agentId}:t${++w.turnSeq}`;
      host.publishExternal({
        type: 'turn_start',
        agentId,
        turnId: w.turnId,
        payload: { userMessage: FOUND_RUNNING },
      });
    }
    host.publishExternal({ ...item.event, agentId, turnId: w.turnId } as RawAgentEvent);
  }

  private drop(w: Watched): void {
    if (!w.agentId) return;
    this.options.host.removeExternal(w.agentId);
    w.agentId = null;
    w.turnId = null;
  }
}
