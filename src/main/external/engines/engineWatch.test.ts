// The instant pickup of new Codex / Gemini session files

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ManualScheduler, realScheduler } from '../../agents/Scheduler';
import { WATCH_DEBOUNCE_MS, WATCH_RETRY_MS, type WatchFn, type WatchHandle } from '../TranscriptWatcher';
import {
  EngineSessionMonitor,
  NOT_READY_RETRY_MS,
  geminiProjectHash,
  type MonitorFs,
} from './EngineSessionMonitor';
import { EngineWatchers, acceptCodexPath, acceptGeminiPath } from './engineWatch';

function fakeWatch() {
  const watches: { dir: string; emit: (type: string, name: string | null) => void; closed: boolean }[] = [];
  const state = { throwFor: new Set<string>() };
  const watchFn: WatchFn = (dir, listener) => {
    if (state.throwFor.has(dir)) throw new Error('ENOENT');
    const entry = { dir, emit: listener, closed: false };
    watches.push(entry);
    const handle: WatchHandle = { close: () => void (entry.closed = true), on: () => undefined };
    return handle;
  };
  return { watches, state, watchFn };
}
const norm = (p: string) => p.replace(/\\/g, '/');

describe('which created files mean a new Codex or Gemini session', () => {
  it('Codex: a rollout file or a date folder; not a rename of anything else', () => {
    expect(acceptCodexPath('2026/11/29/rollout-2026-11-29T10-00-00-abc.jsonl')).toBe(true);
    expect(acceptCodexPath('2026')).toBe(true);
    expect(acceptCodexPath('2026/11')).toBe(true);
    expect(acceptCodexPath('2026/11/29')).toBe(true);
    expect(acceptCodexPath('2026/11/29/notes.txt')).toBe(false);
    expect(acceptCodexPath('archived/old')).toBe(false);
  });

  it('Gemini: a project folder, its chats folder, or a session file; not the tool outputs and logs around them', () => {
    expect(acceptGeminiPath('abc123')).toBe(true);
    expect(acceptGeminiPath('abc123/chats')).toBe(true);
    expect(acceptGeminiPath('abc123/chats/session-2026-11-29T10-00-abcd.jsonl')).toBe(true);
    expect(acceptGeminiPath('abc123/chats/session-old.json')).toBe(true);
    expect(acceptGeminiPath('abc123/logs.json')).toBe(false);
    expect(acceptGeminiPath('abc123/tool-outputs/session-x/out.txt')).toBe(false);
    expect(acceptGeminiPath('abc123/chats/notes.txt')).toBe(false);
  });
});

describe('EngineWatchers', () => {
  const make = (extra: { codexHome?: string } = {}) => {
    const clock = new ManualScheduler();
    const rig = fakeWatch();
    let scans = 0;
    const watchers = new EngineWatchers({
      codexHome: extra.codexHome ?? '/home/me/.codex',
      geminiHome: '/home/me',
      scheduler: clock,
      onChange: () => scans++,
      watchFn: rig.watchFn,
    });
    return { clock, rig, watchers, scans: () => scans };
  };
  const at = (rig: ReturnType<typeof fakeWatch>, suffix: string) =>
    rig.watches.find((w) => norm(w.dir).endsWith(suffix));

  it('watches <codex home>/sessions (the CODEX_HOME folder when set) and ~/.gemini/tmp', () => {
    const a = make();
    a.watchers.start();
    expect(a.rig.watches.map((w) => norm(w.dir))).toEqual(['/home/me/.codex/sessions', '/home/me/.gemini/tmp']);
    a.watchers.dispose();
    const b = make({ codexHome: '/data/custom-codex' });
    b.watchers.start();
    expect(b.rig.watches.map((w) => norm(w.dir))[0]).toBe('/data/custom-codex/sessions');
    b.watchers.dispose();
  });

  it('a new Codex session triggers one scan after the debounce, even when it arrives with its day folder', () => {
    const { clock, rig, watchers, scans } = make();
    watchers.start();
    const codex = at(rig, '.codex/sessions')!;
    codex.emit('rename', '2026\\11\\30');
    clock.advance(200);
    codex.emit('rename', '2026\\11\\30\\rollout-2026-11-30T10-00-00-abc.jsonl');
    clock.advance(WATCH_DEBOUNCE_MS - 1);
    expect(scans()).toBe(0);
    clock.advance(2);
    expect(scans()).toBe(1);
    watchers.dispose();
  });

  it('a new Gemini session triggers a scan; appends and unrelated files do not', () => {
    const { clock, rig, watchers, scans } = make();
    watchers.start();
    const gemini = at(rig, '.gemini/tmp')!;
    for (let i = 0; i < 40; i++) gemini.emit('change', 'abc/chats/session-live.jsonl');
    gemini.emit('rename', 'abc/shell_history');
    gemini.emit('rename', 'abc/tool-outputs/x/out.txt');
    clock.advance(5_000);
    expect(scans()).toBe(0);
    gemini.emit('rename', 'abc/chats/session-2026-11-29T10-00-abcd.jsonl');
    clock.advance(WATCH_DEBOUNCE_MS + 1);
    expect(scans()).toBe(1);
    watchers.dispose();
  });

  it('appends to a running Codex rollout never scan', () => {
    const { clock, rig, watchers, scans } = make();
    watchers.start();
    for (let i = 0; i < 40; i++) at(rig, '.codex/sessions')!.emit('change', '2026/11/29/rollout-live.jsonl');
    clock.advance(5_000);
    expect(scans()).toBe(0);
    watchers.dispose();
  });

  it('a folder that cannot be watched (no ~/.gemini yet) falls back to the slow scan quietly and is retried', () => {
    const { clock, rig, watchers } = make();
    rig.state.throwFor.add('/home/me/.gemini/tmp'.replace(/\//g, process.platform === 'win32' ? '\\' : '/'));
    expect(() => watchers.start()).not.toThrow();
    expect(watchers.codex.watching).toBe(true);
    expect(watchers.gemini.watching).toBe(false);
    rig.state.throwFor.clear();
    clock.advance(WATCH_RETRY_MS + 1);
    expect(watchers.gemini.watching).toBe(true);
    watchers.dispose();
  });

  it('dispose closes both watches and nothing fires afterwards', () => {
    const { clock, rig, watchers, scans } = make();
    watchers.start();
    at(rig, '.codex/sessions')!.emit('rename', '2026/11/29/rollout-a.jsonl');
    watchers.dispose();
    clock.advance(10_000);
    expect(scans()).toBe(0);
    expect(rig.watches.every((w) => w.closed)).toBe(true);
    expect(clock.pending).toBe(0);
  });
});

describe('EngineWatchers on real temp folders', () => {
  it('sees a new Codex rollout and a new Gemini chat file appear (create events only)', async () => {
    const root = mkdtempSync(join(tmpdir(), 'crew-engine-watch-'));
    try {
      const codexHome = join(root, 'codex');
      const geminiHome = join(root, 'home');
      mkdirSync(join(codexHome, 'sessions'), { recursive: true });
      mkdirSync(join(geminiHome, '.gemini', 'tmp'), { recursive: true });
      let scans = 0;
      const watchers = new EngineWatchers({
        codexHome,
        geminiHome,
        scheduler: realScheduler,
        onChange: () => scans++,
        debounceMs: 50,
      });
      watchers.start();
      if (!watchers.codex.watching || !watchers.gemini.watching) {
        watchers.dispose();
        return;
      }
      const waitScans = async (n: number) => {
        for (let i = 0; i < 60 && scans < n; i++) await new Promise((r) => setTimeout(r, 50));
      };
      const day = join(codexHome, 'sessions', '2026', '11', '29');
      mkdirSync(day, { recursive: true });
      writeFileSync(join(day, 'rollout-2026-11-29T10-00-00-abc.jsonl'), '{}\n');
      await waitScans(1);
      expect(scans).toBeGreaterThanOrEqual(1);
      const before = scans;
      const chats = join(geminiHome, '.gemini', 'tmp', 'abc123', 'chats');
      mkdirSync(chats, { recursive: true });
      writeFileSync(join(chats, 'session-2026-11-29T10-00-abcd.jsonl'), '{}\n');
      await waitScans(before + 1);
      expect(scans).toBeGreaterThan(before);
      watchers.dispose();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

function memoryFs(files: Map<string, { text: string; mtimeMs: number }>, hold?: { gate: Promise<void> | null }): MonitorFs {
  return {
    readdir: async (dir) => {
      if (hold?.gate) await hold.gate;
      const prefix = norm(dir).replace(/\/$/, '') + '/';
      const names = new Set<string>();
      for (const path of files.keys()) {
        const p = norm(path);
        if (p.startsWith(prefix)) names.add(p.slice(prefix.length).split('/')[0] as string);
      }
      return [...names];
    },
    stat: async (path) => {
      const file = [...files.entries()].find(([p]) => norm(p) === norm(path));
      if (file) return { mtimeMs: file[1].mtimeMs, size: Buffer.byteLength(file[1].text), dir: false };
      const prefix = norm(path) + '/';
      return [...files.keys()].some((p) => norm(p).startsWith(prefix))
        ? { mtimeMs: 0, size: 0, dir: true }
        : null;
    },
    read: async (path, from, length) => {
      const file = [...files.entries()].find(([p]) => norm(p) === norm(path));
      return Buffer.from(file?.[1].text ?? '').subarray(from, from + length);
    },
  };
}

const jl = (...records: unknown[]) => records.map((r) => JSON.stringify(r)).join('\n') + '\n';
const codexMeta = (id: string, cwd: string) => ({
  type: 'session_meta',
  payload: { id, cwd, source: 'cli' },
});
const codexTurn = [
  { type: 'event_msg', payload: { type: 'task_started' } },
  { type: 'event_msg', payload: { type: 'user_message', message: 'hello' } },
];

function monitorRig(opts: { rooms?: string[]; autoEnabled?: boolean } = {}) {
  const now = { t: Date.parse('2026-11-29T10:05:00Z') };
  const files = new Map<string, { text: string; mtimeMs: number }>();
  const hold: { gate: Promise<void> | null } = { gate: null };
  const added: string[] = [];
  const connected: string[][] = [];
  const scheduler = new ManualScheduler();
  const monitor = new EngineSessionMonitor({
    host: {
      addExternal: (config) => {
        added.push(config.id);
        return true;
      },
      removeExternal: () => undefined,
      publishExternal: () => undefined,
    },
    scheduler,
    getMode: () => 'on',
    getRoomFolders: () => opts.rooms ?? ['C:\\work\\demo'],
    isOwnSession: () => false,
    codexHome: '/home/me/.codex',
    geminiHome: '/home/me',
    now: () => now.t,
    fs: memoryFs(files, hold),
    zstd: null,
    autoConnect: {
      enabled: () => opts.autoEnabled ?? false,
      connect: async (folders) => void connected.push(folders),
    },
  });
  const codexPath = (name: string) => `/home/me/.codex/sessions/2026/11/29/${name}`;
  return { monitor, files, hold, added, connected, scheduler, now, codexPath };
}

describe('EngineSessionMonitor and the instant pickup', () => {
  it('a scan asked while another is running runs once more, so a brand-new file is never missed', async () => {
    const r = monitorRig();
    let open!: () => void;
    r.hold.gate = new Promise<void>((resolve) => (open = resolve));
    const first = r.monitor.scanNow();
    // the new session file lands and the watcher asks for a scan while the first one is still
    // looking
    r.files.set(r.codexPath('rollout-a.jsonl'), {
      text: jl(codexMeta('sess-a', 'C:\\work\\demo'), ...codexTurn),
      mtimeMs: r.now.t,
    });
    const second = r.monitor.scanNow();
    r.hold.gate = null;
    open();
    await Promise.all([first, second]);
    expect(r.added).toEqual(['ext-codex-sess-a']);
  });

  it('a file seen before its first line was written is read again after a moment, not after 30 s', async () => {
    const r = monitorRig();
    const path = r.codexPath('rollout-new.jsonl');
    r.files.set(path, { text: '', mtimeMs: r.now.t });
    await r.monitor.scanNow();
    expect(r.added).toEqual([]);
    r.files.get(path)!.text = jl(codexMeta('sess-new', 'C:\\work\\demo'), ...codexTurn);
    r.scheduler.advance(NOT_READY_RETRY_MS + 1);
    for (let i = 0; i < 5; i++) await Promise.resolve();
    await r.monitor.scanNow();
    expect(r.added).toEqual(['ext-codex-sess-new']);
    r.monitor.dispose();
  });

  it('a Gemini file with no content yet is not shown with an empty folder', async () => {
    const r = monitorRig();
    const hash = geminiProjectHash('C:\\work\\demo');
    const path = `/home/me/.gemini/tmp/${hash}/chats/session-2026-11-29T10-00-abcd.jsonl`;
    r.files.set(path, { text: '', mtimeMs: r.now.t });
    await r.monitor.scanNow();
    expect(r.added).toEqual([]);
    r.files.get(path)!.text = jl({ $set: { sessionId: 'g-new' } }, { id: 'u1', type: 'user', content: 'hi' });
    await r.monitor.scanNow();
    expect(r.added).toEqual(['ext-gemini-g-new']);
    r.monitor.dispose();
  });
});

describe('Codex and Gemini sessions and "+ folder" rooms', () => {
  it('with the setting on, a session in a folder no room holds is offered to the auto-connector once', async () => {
    const r = monitorRig({ autoEnabled: true });
    r.files.set(r.codexPath('rollout-a.jsonl'), {
      text: jl(codexMeta('sess-a', 'C:\\work\\new-app'), ...codexTurn),
      mtimeMs: r.now.t,
    });
    r.files.set(r.codexPath('rollout-b.jsonl'), {
      text: jl(codexMeta('sess-b', 'C:\\work\\demo\\sub'), ...codexTurn),
      mtimeMs: r.now.t,
    });
    await r.monitor.scanNow();
    expect(r.connected).toEqual([['C:\\work\\new-app']]);
    await r.monitor.scanNow();
    expect(r.connected).toHaveLength(1);
  });

  it('with the setting off nothing is offered (the chips still show the folder)', async () => {
    const r = monitorRig({ autoEnabled: false });
    r.files.set(r.codexPath('rollout-a.jsonl'), {
      text: jl(codexMeta('sess-a', 'C:\\work\\new-app'), ...codexTurn),
      mtimeMs: r.now.t,
    });
    await r.monitor.scanNow();
    expect(r.added).toEqual(['ext-codex-sess-a']);
    expect(r.connected).toEqual([]);
  });
});
