// Claude Code's own list of running sessions in discovery

import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AgentManager } from '../agents/AgentManager';
import { ManualScheduler } from '../agents/Scheduler';
import { UsageMeter } from '../agents/UsageMeter';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import { DiscoveryService } from './DiscoveryService';
import { ExternalSessionManager } from './ExternalSessionManager';
import {
  refreshSession,
  scanTranscripts,
  withRegistryStatus,
  type DiscoveredSession,
} from './transcriptDiscovery';
import { encodeProjectDir } from './transcriptPath';

const j = (o: unknown) => JSON.stringify(o);
const NOW = Date.UTC(2026, 10, 18, 12, 0, 0);
let config: string;
let root: string;

beforeEach(() => {
  config = mkdtempSync(join(tmpdir(), 'crew-live-'));
  root = join(config, 'projects');
  mkdirSync(root, { recursive: true });
});
afterEach(() => rmSync(config, { recursive: true, force: true }));

function transcript(id: string, ageMin: number, extra: string[] = []): void {
  const cwd = 'C:\\proj\\app';
  const dir = join(root, encodeProjectDir(cwd));
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${id}.jsonl`);
  const first = j({
    type: 'user',
    cwd,
    entrypoint: 'claude-desktop',
    sessionId: id,
    message: { role: 'user', content: 'Start the work now' },
  });
  writeFileSync(file, [first, ...extra].join('\n') + '\n');
  const when = new Date(NOW - ageMin * 60_000);
  utimesSync(file, when, when);
}

const idleReply = j({
  type: 'assistant',
  message: {
    role: 'assistant',
    stop_reason: 'end_turn',
    content: [{ type: 'text', text: 'done' }],
  },
});
const pendingTool = j({
  type: 'assistant',
  message: {
    role: 'assistant',
    stop_reason: 'tool_use',
    content: [{ type: 'tool_use', id: 'tu1', name: 'Bash', input: { command: 'ls' } }],
  },
});

const base = () => ({ root, configDir: config, now: NOW, cap: 16, folders: null });

describe('scanTranscripts with the registry', () => {
  it('finds a running session however old its file is, first, and marks it live', async () => {
    transcript('quiet', 5 * 60, [idleReply]);
    transcript('gone', 5 * 60, [idleReply]); // just as old, but nobody holds it
    transcript('recent', 2, [idleReply]);
    const found = await scanTranscripts({
      ...base(),
      live: new Map([['quiet', { status: 'idle' as const }]]),
    });
    expect(found.map((s) => s.sessionId)).toEqual(['quiet', 'recent']);
    expect(found[0]?.live).toBe(true);
    expect(found[1]?.live).toBeUndefined();
  });

  it('keeps the 30-minute window when there is no registry', async () => {
    transcript('quiet', 5 * 60, [idleReply]);
    expect(await scanTranscripts(base())).toEqual([]);
  });

  it('shows a call that waits for the owner as needs-you when the registry says waiting', async () => {
    transcript('s', 0.05, [pendingTool]);
    const found = await scanTranscripts({
      ...base(),
      live: new Map([['s', { status: 'waiting' as const }]]),
    });
    expect(found[0]?.activity).toMatchObject({ state: 'waiting', tool: { name: 'Bash' } });
  });

  it('refreshing a followed session re-reads the registry status', async () => {
    transcript('s', 0.05, [pendingTool]);
    const [first] = await scanTranscripts({
      ...base(),
      live: new Map([['s', { status: 'busy' as const }]]),
    });
    expect(first?.activity.state).not.toBe('waiting');
    const next = await refreshSession(
      { root, configDir: config, now: NOW, live: new Map([['s', { status: 'waiting' as const }]]) },
      first!,
    );
    expect(next?.activity.state).toBe('waiting');
    expect(next?.live).toBe(true);
  });

  it('withRegistryStatus changes nothing but a running call that the registry says waits', () => {
    const tool = { id: 't', name: 'Bash', input: {} };
    expect(withRegistryStatus({ state: 'working', tool }, { status: 'waiting' }).state).toBe(
      'waiting',
    );
    expect(withRegistryStatus({ state: 'working', tool }, { status: 'busy' }).state).toBe(
      'working',
    );
    expect(withRegistryStatus({ state: 'working' }, { status: 'waiting' }).state).toBe('working');
    expect(withRegistryStatus({ state: 'idle' }, { status: 'waiting' }).state).toBe('idle');
    expect(withRegistryStatus({ state: 'working', tool }, undefined).state).toBe('working');
  });

  it('a call with no result at a prompt the registry calls idle is a finished turn, not waiting', () => {
    const tool = { id: 't', name: 'Bash', input: {} };
    expect(withRegistryStatus({ state: 'waiting', tool }, { status: 'idle' })).toEqual({
      state: 'idle',
    });
    // only the registry's own "idle" does that; busy or no registry leaves the transcript's view
    expect(withRegistryStatus({ state: 'waiting', tool }, { status: 'busy' }).state).toBe(
      'waiting',
    );
    expect(withRegistryStatus({ state: 'waiting', tool }, undefined).state).toBe('waiting');
    expect(withRegistryStatus({ state: 'working', tool }, { status: 'idle' }).state).toBe(
      'working',
    );
  });
});

describe('DiscoveryService with the registry', () => {
  it('hands the running sessions to every scan', async () => {
    const seen: (ReadonlyMap<string, unknown> | undefined)[] = [];
    const service = new DiscoveryService({
      scheduler: new ManualScheduler(),
      sink: {
        ingestDiscovered: async () => {},
        dropDiscovered: () => {},
        transcriptOnlyIds: () => [],
        isHooked: () => false,
      },
      getMode: () => 'on',
      getRoomFolders: () => [],
      root,
      configDir: config,
      now: () => NOW,
      liveSessions: () => new Map([['a', { status: 'busy' as const }]]),
      scan: async (options) => {
        seen.push(options.live);
        return [];
      },
    });
    await service.scanNow();
    expect([...(seen[0]?.keys() ?? [])]).toEqual(['a']);
    service.dispose();
  });
});

describe('a live session is not swept as idle', () => {
  const session = (live: boolean): DiscoveredSession => ({
    sessionId: 'old-live',
    transcriptPath: join(root, 'x.jsonl'),
    cwd: 'C:\\proj\\app',
    mtimeMs: 1_000,
    meta: {
      cwd: 'C:\\proj\\app',
      customTitle: null,
      aiTitle: null,
      firstPrompt: null,
      entrypoint: 'claude-desktop',
    } as never,
    activity: { state: 'idle' },
    subagents: [],
    team: [],
    ...(live ? { live: true } : {}),
  });

  for (const live of [true, false]) {
    it(`${live ? 'stays' : 'goes'} after the idle time when ${live ? '' : 'not '}held by Claude`, async () => {
      const db = openBetterSqlite(':memory:');
      runMigrations(db);
      const clock = new ManualScheduler();
      const manager = new AgentManager({
        db,
        meter: new UsageMeter(),
        workspaceRoot: root,
        scheduler: clock,
        onEvent: () => {},
      });
      const external = new ExternalSessionManager({
        host: manager,
        scheduler: clock,
        now: () => clock.now,
        getPermissionTimeoutMs: () => 1000,
      });
      clock.now = 40 * 60_000;
      await external.ingestDiscovered([session(live)]);
      expect(external.sessionCount).toBe(1);
      clock.now += 31 * 60_000;
      // the same scan comes round again while Claude still holds the session
      if (live) await external.ingestDiscovered([session(true)]);
      external.sweep();
      expect(external.sessionCount).toBe(live ? 1 : 0);
      external.dispose();
      manager.dispose();
      db.close();
    });
  }
});
