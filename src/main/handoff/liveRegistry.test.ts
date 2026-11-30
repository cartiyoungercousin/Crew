import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BOOT_SLACK_MS,
  createLiveRegistry,
  holderFrom,
  type LiveSession,
  type RegistryRead,
  liveStatusMap,
  parseEntry,
  readLiveSessions,
  registryDir,
} from './liveRegistry';

let config: string;
let dir: string;

beforeEach(() => {
  config = mkdtempSync(join(tmpdir(), 'crew-registry-'));
  dir = join(config, 'sessions');
  mkdirSync(dir);
});
afterEach(() => rmSync(config, { recursive: true, force: true }));

const entry = (pid: number, over: Record<string, unknown> = {}) =>
  JSON.stringify({
    pid,
    sessionId: `sess-${pid}`,
    kind: 'interactive',
    status: 'idle',
    procStart: '100',
    entrypoint: 'claude-desktop',
    ...over,
  });
const put = (name: string, text: string) => writeFileSync(join(dir, name), text);
const alive = (...pids: number[]) => ({
  configDir: config,
  isPidAlive: (p: number) => pids.includes(p),
});

describe('readLiveSessions', () => {
  it('lists a running session with its kind, status and process id', () => {
    put('10.json', entry(10, { kind: 'bg', status: 'busy' }));
    const read = readLiveSessions(alive(10));
    expect(read).toEqual({
      ok: true,
      sessions: [
        { sessionId: 'sess-10', kind: 'bg', status: 'busy', pid: 10, entrypoint: 'claude-desktop' },
      ],
    });
  });

  it('never reads a peer-token file or anything else that is not <pid>.json', () => {
    put('10.json', entry(10));
    // a .key file named like the real ones, holding something that must never be looked at
    put(
      '10.b4699b5c28a0faf76473e5513598b494b5fa7ca17234202867f82aad6c421ae0.key',
      entry(10, { sessionId: 'from-key' }),
    );
    put('10.json.bak', entry(10, { sessionId: 'from-bak' }));
    put('notes.json', entry(11, { sessionId: 'from-notes' }));
    const read = readLiveSessions(alive(10, 11));
    expect(read.ok && read.sessions.map((s) => s.sessionId)).toEqual(['sess-10']);
  });

  it('skips a leftover whose process is gone', () => {
    put('10.json', entry(10));
    put('11.json', entry(11));
    const read = readLiveSessions(alive(11));
    expect(read.ok && read.sessions.map((s) => s.pid)).toEqual([11]);
  });

  it('skips a leftover whose process id was reused by another program (start time differs)', () => {
    put('10.json', entry(10, { procStart: '100' }));
    put('11.json', entry(11, { procStart: '100' }));
    const read = readLiveSessions({
      ...alive(10, 11),
      processStart: (pid) => (pid === 10 ? '999' : '100'),
    });
    expect(read.ok && read.sessions.map((s) => s.pid)).toEqual([11]);
  });

  it('skips a leftover from before this boot, even when its process id is in use again', () => {
    put('10.json', entry(10));
    put('11.json', entry(11));
    const old = new Date(Date.now() - 3 * 60 * 60_000);
    utimesSync(join(dir, '10.json'), old, old);
    // booted an hour ago; pid 10 now belongs to some other program
    const read = readLiveSessions({ ...alive(10, 11), bootTimeMs: Date.now() - 60 * 60_000 });
    expect(read.ok && read.sessions.map((s) => s.pid)).toEqual([11]);
    // a file written shortly before the computer's start time is still honoured (the clock may have
    // been corrected)
    const near = new Date(Date.now() - 60 * 60_000 - BOOT_SLACK_MS / 2);
    utimesSync(join(dir, '10.json'), near, near);
    const again = readLiveSessions({ ...alive(10, 11), bootTimeMs: Date.now() - 60 * 60_000 });
    expect(again.ok && again.sessions.map((s) => s.pid).sort()).toEqual([10, 11]);
  });

  it('keeps a session whose start time cannot be told here (it is treated as running)', () => {
    put('10.json', entry(10));
    const read = readLiveSessions({ ...alive(10), processStart: () => null });
    expect(read.ok && read.sessions).toHaveLength(1);
  });

  it('ignores garbage, a wrong shape and a file that names another process id', () => {
    put('10.json', 'not json {{{');
    put('11.json', '[1,2,3]');
    put('12.json', JSON.stringify({ pid: 12 })); // no session id
    put('13.json', JSON.stringify({ sessionId: 'x' })); // no pid
    put('14.json', entry(99));
    put('15.json', entry(15, { sessionId: '../../etc/passwd' })); // not a session id
    put('16.json', entry(16, { pid: '16' })); // pid is text
    const read = readLiveSessions(alive(10, 11, 12, 13, 14, 15, 16, 99));
    expect(read).toEqual({ ok: true, sessions: [] });
  });

  it('ignores an oversized file', () => {
    put('10.json', entry(10, { padding: 'x'.repeat(300 * 1024) }));
    expect(readLiveSessions(alive(10))).toEqual({ ok: true, sessions: [] });
  });

  it('answers unknown kinds and statuses with the plain ones, not by dropping a running session', () => {
    put('10.json', entry(10, { kind: 'brand-new', status: 'thinking-hard' }));
    const read = readLiveSessions(alive(10));
    expect(read.ok && read.sessions[0]).toMatchObject({ kind: 'interactive', status: 'idle' });
  });

  it('does not follow a link', () => {
    // a directory named like an entry is not a file
    mkdirSync(join(dir, '10.json'));
    expect(readLiveSessions(alive(10))).toEqual({ ok: true, sessions: [] });
  });

  it('says not-ok when the folder cannot be listed (a file where the folder should be)', () => {
    const other = mkdtempSync(join(tmpdir(), 'crew-registry-'));
    writeFileSync(join(other, 'sessions'), 'a file, not a folder');
    expect(readLiveSessions({ configDir: other })).toEqual({ ok: false });
    rmSync(other, { recursive: true, force: true });
  });

  it('a config folder with no sessions folder at all means nothing is registered', () => {
    const other = mkdtempSync(join(tmpdir(), 'crew-registry-'));
    expect(readLiveSessions({ configDir: other })).toEqual({ ok: true, sessions: [] });
    rmSync(other, { recursive: true, force: true });
  });
});

describe('registryDir', () => {
  it('honours CLAUDE_CONFIG_DIR, else uses ~/.claude', () => {
    expect(registryDir({ env: { CLAUDE_CONFIG_DIR: join('x', 'cfg') } })).toBe(
      join('x', 'cfg', 'sessions'),
    );
    expect(registryDir({ env: { CLAUDE_CONFIG_DIR: '  ' }, home: 'h' })).toBe(
      join('h', '.claude', 'sessions'),
    );
    expect(registryDir({ env: {}, home: 'h' })).toBe(join('h', '.claude', 'sessions'));
  });
});

describe('holderFrom', () => {
  const sessions: LiveSession[] = [
    { sessionId: 'a', kind: 'interactive', status: 'waiting', pid: 1, entrypoint: 'cli' },
    { sessionId: 'b', kind: 'interactive', status: 'busy', pid: 2, entrypoint: 'sdk-cli' },
  ];
  const read: RegistryRead = { ok: true, sessions };

  it('free, live or unknown', () => {
    expect(holderFrom(read, 'nobody')).toEqual({ state: 'free' });
    expect(holderFrom(read, 'a')).toEqual({ state: 'live', status: 'waiting', pid: 1 });
    expect(holderFrom({ ok: false }, 'a')).toEqual({ state: 'unknown' });
  });

  it("can leave out print-mode runs (the yield check ignores Crew's own claude -p)", () => {
    expect(holderFrom(read, 'b').state).toBe('live');
    expect(holderFrom(read, 'b', { ignoreEntrypoints: ['sdk-cli'] })).toEqual({ state: 'free' });
  });
});

describe('createLiveRegistry and liveStatusMap', () => {
  it('asks the folder each time', () => {
    const registry = createLiveRegistry(alive(10));
    expect(registry.holderOf('sess-10')).toEqual({ state: 'free' });
    put('10.json', entry(10, { status: 'waiting' }));
    expect(registry.holderOf('sess-10')).toEqual({ state: 'live', status: 'waiting', pid: 10 });
  });

  it('maps live sessions for discovery, without print-mode runs', () => {
    put('10.json', entry(10, { status: 'waiting' }));
    put('11.json', entry(11, { entrypoint: 'sdk-cli' }));
    const map = liveStatusMap(readLiveSessions(alive(10, 11)));
    expect([...map.keys()]).toEqual(['sess-10']);
    expect(map.get('sess-10')).toEqual({ status: 'waiting' });
    expect(liveStatusMap({ ok: false }).size).toBe(0);
  });
});

describe('parseEntry', () => {
  it('needs the file name to match the process id', () => {
    expect(parseEntry(entry(5), '5.json')?.entry.pid).toBe(5);
    expect(parseEntry(entry(5), '6.json')).toBeNull();
  });
});
