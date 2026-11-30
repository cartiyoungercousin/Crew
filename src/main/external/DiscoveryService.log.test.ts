import { describe, expect, it } from 'vitest';
import type { DiscoveryMode } from '@shared/external';
import { mergeSettings } from '@shared/settings';
import { ManualScheduler } from '../agents/Scheduler';
import { DiscoveryService, type DiscoverySink } from './DiscoveryService';
import type { DiscoveredSession } from './transcriptDiscovery';

// The log has to say what the look for running sessions did, or why it did nothing

const MAC_SCRATCH =
  '/Users/sam/Library/Application Support/Claude/scratch-workspaces/862dd7ad/8b4357b4/scratch-2026-12-01-7bd68e';

const session = (id: string, cwd: string): DiscoveredSession =>
  ({
    sessionId: id,
    transcriptPath: `T/${id}.jsonl`,
    cwd,
    mtimeMs: 1,
    meta: {},
    activity: { state: 'idle' },
    subagents: [],
    team: [],
  }) as unknown as DiscoveredSession;

function make(mode: () => DiscoveryMode, rooms: string[], found: DiscoveredSession[]) {
  const lines: string[] = [];
  const ingested: string[][] = [];
  const scans: (readonly string[] | null)[] = [];
  const sink: DiscoverySink = {
    ingestDiscovered: (list) => {
      ingested.push(list.map((s) => s.sessionId));
      return Promise.resolve();
    },
    dropDiscovered: () => {},
    transcriptOnlyIds: () => [],
    isHooked: () => false,
  };
  const service = new DiscoveryService({
    scheduler: new ManualScheduler(),
    sink,
    getMode: mode,
    getRoomFolders: () => rooms,
    root: '/Users/sam/.claude/projects',
    configDir: '/Users/sam/.claude',
    scan: (options) => {
      scans.push(options.folders);
      return Promise.resolve(found);
    },
    log: (line) => lines.push(line),
  });
  return { service, lines, ingested, scans };
}

describe('sessions show by themselves on a new install', () => {
  it('the setting starts on, and a choice the owner made is kept', () => {
    expect(mergeSettings({})['external.discoverTranscripts']).toBe('on');
    expect(
      mergeSettings({ 'external.discoverTranscripts': 'off' })['external.discoverTranscripts'],
    ).toBe('off');
    expect(
      mergeSettings({ 'external.discoverTranscripts': 'ask' })['external.discoverTranscripts'],
    ).toBe('ask');
  });

  it('with no room at all, a session opened in the Claude app becomes a character', async () => {
    const t = make(
      () => mergeSettings({})['external.discoverTranscripts'],
      [],
      [session('s1', MAC_SCRATCH), session('s2', '/Users/sam/Documents/My Shop')],
    );
    await t.service.scanNow();
    expect(t.scans).toEqual([null]);
    expect(t.ingested).toEqual([['s1', 's2']]);
  });
});

describe('what the log says about running sessions', () => {
  it('"ask" with no room: nothing is looked at, and the log says why', async () => {
    const t = make(() => 'ask', [], [session('s1', MAC_SCRATCH)]);
    await t.service.scanNow();
    await t.service.scanNow();
    expect(t.scans).toEqual([]);
    expect(t.ingested).toEqual([]);
    expect(t.lines).toHaveLength(1); // said once, not every 30 s
    expect(t.lines[0]).toMatch(/not looked for .*"ask".*no room yet/);
  });

  it('"on": a Claude app session on a Mac becomes a character wherever it runs, scratch workspace included', async () => {
    const t = make(() => 'on', [], [session('s1', MAC_SCRATCH)]);
    await t.service.scanNow();
    expect(t.scans).toEqual([null]);
    expect(t.ingested).toEqual([['s1']]);
    expect(t.lines[0]).toMatch(/1 found in \/Users\/sam\/\.claude\/projects \(any folder/);
    expect(t.lines.join('\n')).not.toContain('scratch-2026'); // counts only, no folder of a session
  });

  it('says so again when the setting changes', async () => {
    let mode: DiscoveryMode = 'off';
    const t = make(() => mode, ['/Users/sam/shop'], []);
    await t.service.scanNow();
    mode = 'ask';
    await t.service.scanNow();
    expect(t.lines).toHaveLength(2);
    expect(t.lines[0]).toMatch(/switched off/);
    expect(t.lines[1]).toMatch(/only the 1 room folders/);
  });
});
