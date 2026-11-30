import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AgentEvent } from '@shared/events';
import type { DiscoveryMode } from '@shared/external';
import { AgentManager } from '../agents/AgentManager';
import { ManualScheduler } from '../agents/Scheduler';
import { UsageMeter } from '../agents/UsageMeter';
import { setGuardEvaluator } from '../approvals/guard';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import type { Db } from '../storage';
import { DiscoveryService } from './DiscoveryService';
import { ExternalSessionManager, HELPER_GONE_GRACE_MS } from './ExternalSessionManager';
import type { TranscriptSource, TranscriptWatchResult } from './TranscriptTailer';
import type { Activity, DiscoveredSession } from './transcriptDiscovery';
import type { TranscriptEvent } from './transcriptParser';

// Sessions found by reading their transcripts

class FakeSource implements TranscriptSource {
  watched: { key: string; path: string }[] = [];
  stopped: string[] = [];
  following = new Set<string>();
  listeners = new Map<string, (events: TranscriptEvent[], kind: 'seed' | 'live') => void>();
  watch(
    key: string,
    path: string,
    onEvents?: (events: TranscriptEvent[], kind: 'seed' | 'live') => void,
  ): Promise<TranscriptWatchResult> {
    this.watched.push({ key, path });
    this.following.add(key);
    if (onEvents) this.listeners.set(key, onEvents);
    return Promise.resolve({ ok: true });
  }
  stop(key: string): void {
    this.stopped.push(key);
    this.following.delete(key);
  }
  isWatching(key: string): boolean {
    return this.following.has(key);
  }
  lapse(key: string): void {
    this.following.delete(key);
  }
}

let db: Db;
let clock: ManualScheduler;
let manager: AgentManager;
let external: ExternalSessionManager;
let source: FakeSource;
let events: AgentEvent[];
let aliases: Record<string, string>;
let updates: number;

const CWD = 'C:\\Users\\me\\projects\\shop';

const session = (id: string, over: Partial<DiscoveredSession> = {}): DiscoveredSession => ({
  sessionId: id,
  transcriptPath: `C:\\Users\\me\\.claude\\projects\\shop\\${id}.jsonl`,
  cwd: CWD,
  mtimeMs: 0,
  meta: { cwd: CWD, entrypoint: 'cli', customTitle: null, aiTitle: null, firstPrompt: null },
  activity: { state: 'idle' },
  subagents: [],
  team: [],
  ...over,
});
const withMeta = (
  id: string,
  meta: Partial<DiscoveredSession['meta']>,
  over: Partial<DiscoveredSession> = {},
) => session(id, { ...over, meta: { ...session(id).meta, ...meta } });

const agentOf = (id: string) => manager.get(`ext-${id}`)!;
const types = () => events.map((e) => e.type);

beforeEach(() => {
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  clock = new ManualScheduler();
  events = [];
  source = new FakeSource();
  aliases = {};
  updates = 0;
  manager = new AgentManager({
    db,
    meter: new UsageMeter(),
    workspaceRoot: '/ws',
    scheduler: clock,
    onEvent: (m) => events.push(m.event),
    onAgentUpdated: () => void updates++,
    onExternalRename: (agentId, name) => external.renameSession(agentId, name),
  });
  external = new ExternalSessionManager({
    host: manager,
    scheduler: clock,
    now: () => clock.now,
    getPermissionTimeoutMs: () => 120_000,
    transcripts: source,
    getAliases: () => aliases,
    saveAlias: (id, alias) => {
      if (alias === null) delete aliases[id];
      else aliases[id] = alias;
    },
    lookupAgent: (_cwd, type) =>
      Promise.resolve(
        type === 'code-reviewer'
          ? { name: 'code-reviewer', description: 'Reviews diffs for bugs' }
          : null,
      ),
  });
});

afterEach(() => {
  setGuardEvaluator(null);
  external.dispose();
  manager.dispose();
  db.close();
});

describe('a session found in its transcript becomes a character', () => {
  it('is marked as seen from its transcript, named from its title, and follows the transcript', async () => {
    await external.ingestDiscovered([withMeta('a', { customTitle: 'Checkout rewrite' })]);
    const agent = agentOf('a');
    expect(agent.config).toMatchObject({
      name: 'Checkout rewrite',
      role: 'Terminal session',
      adapter: 'external',
      workspacePath: CWD,
      external: { sessionId: 'a', cwd: CWD, seen: 'transcript', nameSource: 'title' },
    });
    expect(source.watched).toEqual([{ key: 'a', path: session('a').transcriptPath }]);
    expect(external.transcriptOnlyIds()).toEqual(['a']);
  });

  it('is never saved to the database', async () => {
    const before = db.all<{ n: number }>('SELECT COUNT(*) AS n FROM agents')[0]!.n;
    await external.ingestDiscovered([withMeta('a', { customTitle: 'x' })]);
    expect(db.all<{ n: number }>('SELECT COUNT(*) AS n FROM agents')[0]!.n).toBe(before);
  });

  it('names in order: title, CLI title, first prompt, folder; two with one name are told apart', async () => {
    await external.ingestDiscovered([
      withMeta('t', { customTitle: 'Custom', aiTitle: 'Gen', firstPrompt: 'Prompt' }),
      withMeta('g', { aiTitle: 'Generated', firstPrompt: 'Prompt' }),
      withMeta('p', { firstPrompt: 'Fix the build' }),
      withMeta('f', {}),
      withMeta('f2', {}),
      withMeta('p2', { firstPrompt: 'Fix the build' }),
    ]);
    expect(agentOf('t').config.name).toBe('Custom');
    expect(agentOf('g').config.name).toBe('Generated');
    expect(agentOf('p').config.name).toBe('Fix the build');
    expect(agentOf('f').config.name).toBe('Terminal · shop');
    expect(agentOf('f2').config.name).toBe('Terminal · shop (2)');
    expect(agentOf('p2').config.name).toBe('Fix the build (2)');
    expect(agentOf('p').config.external?.nameSource).toBe('prompt');
    expect(agentOf('f').config.external?.nameSource).toBe('folder');
  });

  it('shows at most 8 such sessions, newest first, and the overall 16 cap still counts them', async () => {
    const many = Array.from({ length: 12 }, (_, i) => session(`s${i}`));
    await external.ingestDiscovered(many);
    expect(external.transcriptOnlyIds()).toHaveLength(8);
    expect(external.transcriptOnlyIds()).toEqual(many.slice(0, 8).map((s) => s.sessionId));
  });

  it('dropDiscovered removes only the transcript-only characters', async () => {
    await external.ingestDiscovered([session('a'), session('b')]);
    await external.handle(
      { event: 'SessionStart', payload: { session_id: 'b', cwd: CWD } },
      new AbortController().signal,
    );
    external.dropDiscovered();
    expect(manager.get('ext-a')).toBeUndefined();
    expect(manager.get('ext-b')).toBeDefined();
    expect(source.stopped).toContain('a');
  });

  it('a session that said SessionEnd is not brought back by the next scan of its still-recent file', async () => {
    const signal = new AbortController().signal;
    clock.advance(60_000);
    await external.handle(
      { event: 'SessionStart', payload: { session_id: 'a', cwd: CWD } },
      signal,
    );
    await external.handle({ event: 'SessionEnd', payload: { session_id: 'a', cwd: CWD } }, signal);
    expect(manager.get('ext-a')).toBeUndefined();
    clock.advance(30_000);
    // the file was last written just before the end: recent, but the session is over
    await external.ingestDiscovered([session('a', { mtimeMs: clock.now - 30_000 })]);
    expect(manager.get('ext-a')).toBeUndefined();
    // Claude Code's own list shows it running again (resumed): it comes back
    await external.ingestDiscovered([session('a', { mtimeMs: clock.now - 30_000, live: true })]);
    expect(manager.get('ext-a')).toBeDefined();
  });

  it('an ended session written to again well after its end, or hooked again, is shown', async () => {
    const signal = new AbortController().signal;
    clock.advance(60_000);
    await external.handle({ event: 'SessionEnd', payload: { session_id: 'a', cwd: CWD } }, signal);
    await external.handle({ event: 'SessionEnd', payload: { session_id: 'b', cwd: CWD } }, signal);
    clock.advance(5 * 60_000);
    await external.ingestDiscovered([session('a', { mtimeMs: clock.now - 1000 })]);
    expect(manager.get('ext-a')).toBeDefined();
    await external.handle(
      { event: 'SessionStart', payload: { session_id: 'b', cwd: CWD } },
      signal,
    );
    expect(manager.get('ext-b')).toBeDefined();
  });

  it('a transcript-only session whose follow ended after 30 quiet minutes is followed again when its file is written to', async () => {
    await external.ingestDiscovered([session('a', { mtimeMs: clock.now })]);
    expect(source.watched).toHaveLength(1);
    // a poll that finds nothing new does not start a second follow
    clock.advance(5000);
    await external.ingestDiscovered([session('a', { mtimeMs: clock.now - 5000, live: true })]);
    expect(source.watched).toHaveLength(1);
    // the follow ended by itself; the session is held by a live process, so it stays, and its file
    // is quiet
    source.lapse('a');
    clock.advance(40 * 60_000);
    await external.ingestDiscovered([
      session('a', { mtimeMs: clock.now - 5000 - 40 * 60_000, live: true }),
    ]);
    expect(source.watched).toHaveLength(1);
    // the file is written to: follow again, once
    await external.ingestDiscovered([session('a', { mtimeMs: clock.now, live: true })]);
    expect(source.watched).toHaveLength(2);
    expect(source.watched[1]).toMatchObject({ key: 'a', path: source.watched[0]!.path });
    await external.ingestDiscovered([session('a', { mtimeMs: clock.now + 1000, live: true })]);
    expect(source.watched).toHaveLength(2); // it is followed now
  });

  it('an old transcript-only session leaves after 30 quiet minutes', async () => {
    await external.ingestDiscovered([session('a', { mtimeMs: 0 })]);
    clock.advance(31 * 60_000);
    external.sweep();
    expect(manager.get('ext-a')).toBeUndefined();
  });
});

describe('its status comes from the transcript', () => {
  const act = (activity: Activity) => session('a', { activity });

  it('working: a turn is open (marked as found running) and the tool call is shown', async () => {
    await external.ingestDiscovered([
      act({ state: 'working', tool: { id: 't1', name: 'Bash', input: { command: 'npm test' } } }),
    ]);
    const agent = agentOf('a');
    expect(agent.busy).toBe(true);
    expect(agent.activeTool).toMatchObject({ toolUseId: 't1', tool: 'Bash', kind: 'command' });
    expect(agent.label).toContain('npm test');
    expect(agent.messages[0]?.text).toMatch(/already running when Crew found it/);
  });

  it('the "already running when Crew found it" line is ONE chat message, not added again when the session turns busy again', async () => {
    const working = (id: string) =>
      act({ state: 'working', tool: { id, name: 'Bash', input: { command: 'npm test' } } });
    const idle = act({ state: 'idle', lastText: 'All green.' });
    const found = () =>
      agentOf('a').messages.filter((m) => /already running when Crew found it/.test(m.text));
    await external.ingestDiscovered([working('t1')]);
    await external.ingestDiscovered([idle]);
    await external.ingestDiscovered([working('t2')]); // a new burst of work: a new turn, no second note
    await external.ingestDiscovered([idle]);
    await external.ingestDiscovered([working('t3')]);
    expect(found()).toHaveLength(1);
    expect(agentOf('a').busy).toBe(true);
    expect(agentOf('a').activeTool).toMatchObject({ toolUseId: 't3' });
    expect(agentOf('a').messages.some((m) => m.role === 'user' && m.text === '')).toBe(false);
  });

  it('the line is not repeated when the session leaves after a quiet half hour and comes back', async () => {
    await external.ingestDiscovered([
      act({ state: 'working', tool: { id: 't1', name: 'Bash', input: { command: 'ls' } } }),
    ]);
    clock.advance(31 * 60_000);
    external.sweep();
    expect(manager.get('ext-a')).toBeUndefined();
    await external.ingestDiscovered([
      act({ state: 'working', tool: { id: 't9', name: 'Bash', input: { command: 'ls' } } }),
    ]);
    expect(
      agentOf('a').messages.filter((m) => /already running when Crew found it/.test(m.text)),
    ).toHaveLength(0);
  });

  it('waiting adds a note; an answer in the terminal (a new tool) moves on; idle ends the turn with the last reply', async () => {
    await external.ingestDiscovered([
      act({ state: 'working', tool: { id: 't1', name: 'Edit', input: { file_path: 'a.ts' } } }),
    ]);
    await external.ingestDiscovered([
      act({ state: 'waiting', tool: { id: 't1', name: 'Edit', input: { file_path: 'a.ts' } } }),
    ]);
    expect(events.filter((e) => e.type === 'note')).toHaveLength(1);
    await external.ingestDiscovered([
      act({ state: 'waiting', tool: { id: 't1', name: 'Edit', input: { file_path: 'a.ts' } } }),
    ]);
    expect(events.filter((e) => e.type === 'note')).toHaveLength(1); // once per wait
    await external.ingestDiscovered([
      act({ state: 'working', tool: { id: 't2', name: 'Read', input: { file_path: 'b.ts' } } }),
    ]);
    expect(agentOf('a').activeTool?.toolUseId).toBe('t2');
    await external.ingestDiscovered([act({ state: 'idle', lastText: 'Finished the edit.' })]);
    const agent = agentOf('a');
    expect(agent.busy).toBe(false);
    expect(agent.activeTool).toBeNull();
    expect(
      agent.messages.some((m) => m.role === 'assistant' && m.text === 'Finished the edit.'),
    ).toBe(true);
    // the same idle state again publishes nothing more
    const count = events.length;
    await external.ingestDiscovered([act({ state: 'idle', lastText: 'Finished the edit.' })]);
    expect(events.length).toBe(count);
  });

  it('found idle: no turn is left open, the last reply is shown once', async () => {
    await external.ingestDiscovered([act({ state: 'idle', lastText: 'Hello.' })]);
    await external.ingestDiscovered([act({ state: 'idle', lastText: 'Hello.' })]);
    expect(agentOf('a').busy).toBe(false);
    expect(events.filter((e) => e.type === 'message_done')).toHaveLength(1);
  });

  it('no approval card can exist for a session seen only in its transcript', async () => {
    await external.ingestDiscovered([
      act({ state: 'waiting', tool: { id: 't', name: 'Bash', input: { command: 'rm x' } } }),
    ]);
    expect(agentOf('a').pendingApprovals).toEqual([]);
    expect(types()).not.toContain('tool_request');
  });
});

describe('merging with a hook session', () => {
  const fire = (
    event: 'SessionStart' | 'UserPromptSubmit' | 'PreToolUse' | 'Stop',
    payload: Record<string, unknown>,
    id = 'a',
  ) =>
    external.handle(
      { event, payload: { session_id: id, cwd: CWD, ...payload } },
      new AbortController().signal,
    );

  it('a hook event for a discovered session reuses the same character (no duplicate) and marks it hooked', async () => {
    await external.ingestDiscovered([withMeta('a', { customTitle: 'Checkout rewrite' })]);
    const id = agentOf('a').config.id;
    await fire('UserPromptSubmit', { prompt: 'continue' });
    expect(manager.list().filter((x) => x.config.adapter === 'external')).toHaveLength(1);
    expect(agentOf('a').config.id).toBe(id);
    expect(agentOf('a').config.external?.seen).toBe('hook');
    expect(agentOf('a').config.name).toBe('Checkout rewrite');
    expect(external.isHooked('a')).toBe(true);
    expect(external.transcriptOnlyIds()).toEqual([]);
  });

  it('after the merge the hooks drive the status: a later scan does not move it', async () => {
    await external.ingestDiscovered([session('a', { activity: { state: 'idle' } })]);
    await fire('UserPromptSubmit', { prompt: 'go' });
    await fire('PreToolUse', {
      tool_name: 'Bash',
      tool_input: { command: 'ls' },
      tool_use_id: 'u1',
    });
    expect(agentOf('a').busy).toBe(true);
    await external.ingestDiscovered([
      session('a', { activity: { state: 'idle', lastText: 'stale' } }),
    ]);
    expect(agentOf('a').busy).toBe(true); // hooks say it works
    expect(agentOf('a').activeTool?.toolUseId).toBe('u1');
  });

  it('a hook session found by a scan only has its title and team refreshed', async () => {
    await fire('SessionStart', {});
    expect(agentOf('a').config.name).toBe('Terminal · shop');
    await external.ingestDiscovered([
      withMeta('a', { customTitle: 'Billing' }, { team: [{ name: 'lead' }] }),
    ]);
    expect(agentOf('a').config.name).toBe('Billing');
    expect(agentOf('a').config.external?.team).toEqual([{ name: 'lead' }]);
    expect(agentOf('a').config.external?.seen).toBe('hook');
    expect(source.watched).toEqual([]); // no second tail from the scan
  });

  it('a hook session reads its title from its own transcript (once a minute at most)', async () => {
    let reads = 0;
    external.dispose();
    external = new ExternalSessionManager({
      host: manager,
      scheduler: clock,
      now: () => clock.now,
      getPermissionTimeoutMs: () => 120_000,
      transcripts: source,
      describe: () => {
        reads++;
        return Promise.resolve({
          meta: {
            cwd: CWD,
            entrypoint: 'cli',
            customTitle: 'From file',
            aiTitle: null,
            firstPrompt: null,
          },
          team: [],
        });
      },
    });
    await fire('SessionStart', { transcript_path: 'C:\\x\\a.jsonl' });
    await Promise.resolve();
    await Promise.resolve();
    expect(agentOf('a').config.name).toBe('From file');
    await fire('UserPromptSubmit', { prompt: 'x', transcript_path: 'C:\\x\\a.jsonl' });
    expect(reads).toBe(1);
    clock.advance(61_000);
    await fire('UserPromptSubmit', { prompt: 'y', transcript_path: 'C:\\x\\a.jsonl' });
    expect(reads).toBe(2);
  });
});

describe('the owner renames a session', () => {
  it('keeps the alias in Crew only, shows it, and removes it again with an empty name', async () => {
    await external.ingestDiscovered([withMeta('a', { customTitle: 'From the CLI' })]);
    const result = manager.updateAgent('ext-a', { name: '  My own   name ' });
    expect(result).toMatchObject({ ok: true });
    expect(aliases).toEqual({ a: 'My own name' });
    expect(agentOf('a').config.name).toBe('My own name');
    expect(agentOf('a').config.external?.nameSource).toBe('alias');
    manager.updateAgent('ext-a', { name: '' });
    expect(aliases).toEqual({});
    expect(agentOf('a').config.name).toBe('From the CLI');
  });

  it('refuses a long name and anything but a name for a terminal session', async () => {
    await external.ingestDiscovered([session('a')]);
    expect(manager.updateAgent('ext-a', { name: 'n'.repeat(41) })).toMatchObject({ ok: false });
    expect(manager.updateAgent('ext-a', { role: 'Boss' })).toMatchObject({ ok: false });
    expect(manager.updateAgent('ext-a', { name: 'x', role: 'y' })).toMatchObject({ ok: false });
    expect(aliases).toEqual({});
  });

  it('an alias saved in settings is used when the session shows up again (stable names across restarts)', async () => {
    aliases = { a: 'Saved name' };
    await external.ingestDiscovered([withMeta('a', { customTitle: 'CLI title' })]);
    expect(agentOf('a').config.name).toBe('Saved name');
    aliases = {};
    external.refreshNames();
    expect(agentOf('a').config.name).toBe('CLI title');
  });
});

describe('subagents get their type, given name and the project definition', () => {
  it('a subagent seen in a hook Task / Agent call carries its type and, once looked up, its definition', async () => {
    const fire = (event: 'UserPromptSubmit' | 'PreToolUse', payload: Record<string, unknown>) =>
      external.handle(
        { event, payload: { session_id: 'h', cwd: CWD, ...payload } },
        new AbortController().signal,
      );
    await fire('UserPromptSubmit', { prompt: 'review it' });
    await fire('PreToolUse', {
      tool_name: 'Agent',
      tool_use_id: 'tu1',
      tool_input: {
        subagent_type: 'code-reviewer',
        description: 'Review the diff',
        name: 'Rita',
        prompt: 'p',
      },
    });
    expect(agentOf('h').subagents[0]).toMatchObject({
      id: 'tu1',
      description: 'Review the diff',
      who: { agentType: 'code-reviewer', name: 'Rita' },
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(agentOf('h').subagents[0]?.who?.definition).toEqual({
      name: 'code-reviewer',
      description: 'Reviews diffs for bugs',
    });
    expect(agentOf('h').subagents).toHaveLength(1); // merged, not added twice
  });

  it('an undefined type has no definition and nothing breaks', async () => {
    await external.handle(
      {
        event: 'PreToolUse',
        payload: {
          session_id: 'h',
          cwd: CWD,
          tool_name: 'Task',
          tool_use_id: 't',
          tool_input: { subagent_type: 'Explore', description: 'look' },
        },
      },
      new AbortController().signal,
    );
    await new Promise((r) => setTimeout(r, 0));
    expect(agentOf('h').subagents[0]?.who).toEqual({ agentType: 'Explore' });
  });

  it('subagents found in a transcript session folder start and end with it, with definitions', async () => {
    const working: Activity = {
      state: 'working',
      tool: { id: 'tu', name: 'Agent', input: { subagent_type: 'code-reviewer' } },
    };
    await external.ingestDiscovered([
      session('a', {
        activity: working,
        subagents: [
          { id: 'tu', agentType: 'code-reviewer', description: 'Review the diff' },
          { id: 'tu2', name: 'Sam' },
        ],
      }),
    ]);
    const subs = agentOf('a').subagents;
    expect(subs.map((s) => s.id)).toEqual(['tu', 'tu2']);
    expect(subs[0]?.who).toEqual({
      agentType: 'code-reviewer',
      definition: { name: 'code-reviewer', description: 'Reviews diffs for bugs' },
    });
    expect(subs[1]?.who).toEqual({ name: 'Sam' });
    const starts = events.filter((e) => e.type === 'subagent_start').length;
    await external.ingestDiscovered([
      session('a', {
        activity: working,
        subagents: [{ id: 'tu', agentType: 'code-reviewer', description: 'Review the diff' }],
      }),
    ]);
    expect(events.filter((e) => e.type === 'subagent_end')).toHaveLength(0);
    clock.now += HELPER_GONE_GRACE_MS + 1;
    await external.ingestDiscovered([
      session('a', {
        activity: working,
        subagents: [{ id: 'tu', agentType: 'code-reviewer', description: 'Review the diff' }],
      }),
    ]);
    expect(events.filter((e) => e.type === 'subagent_end')).toHaveLength(1);
    expect(events.filter((e) => e.type === 'subagent_start').length).toBe(starts);
    expect(agentOf('a').subagents.map((s) => s.id)).toEqual(['tu']);
  });

  // The user's real case
  const idleLead: Activity = {
    state: 'idle',
    lastText: 'Everything is progressing; nothing is stuck.',
  };
  const runner = {
    id: 'toolu_017X',
    agentType: 'general-purpose',
    description: 'R1: loose-family request-game engine',
    model: 'fable',
    startedAt: 1_000,
    background: true,
  };

  it('background subagents of an idle lead stay shown (the turn is over, the helpers are not)', async () => {
    await external.ingestDiscovered([session('a', { activity: idleLead, subagents: [runner] })]);
    const subs = agentOf('a').subagents;
    expect(subs.map((x) => x.id)).toEqual(['toolu_017X']);
    expect(subs[0]).toMatchObject({
      description: 'R1: loose-family request-game engine',
      who: { agentType: 'general-purpose', model: 'fable', startedAt: 1_000, background: true },
    });
    expect(agentOf('a').visual).toBe('subagent');
    // the same scan again changes nothing (the quick refresh runs every 3 s)
    const starts = events.filter((e) => e.type === 'subagent_start').length;
    await external.ingestDiscovered([session('a', { activity: idleLead, subagents: [runner] })]);
    await external.ingestDiscovered([session('a', { activity: idleLead, subagents: [runner] })]);
    expect(events.filter((e) => e.type === 'subagent_start').length).toBe(starts);
    expect(agentOf('a').subagents).toHaveLength(1);
  });

  it('when the last background subagent finishes the character goes back to idle', async () => {
    await external.ingestDiscovered([session('a', { activity: idleLead, subagents: [runner] })]);
    await external.ingestDiscovered([session('a', { activity: idleLead, subagents: [] })]);
    expect(agentOf('a').busy).toBe(true); // one empty read could be a read that raced a write
    clock.now += HELPER_GONE_GRACE_MS + 1;
    await external.ingestDiscovered([session('a', { activity: idleLead, subagents: [] })]);
    expect(agentOf('a').subagents).toEqual([]);
    expect(agentOf('a').busy).toBe(false);
    expect(agentOf('a').visual).not.toBe('subagent');
  });

  it('a helper missing from one read stays shown, and the lead never reads as idle meanwhile', async () => {
    const many = [1, 2, 3, 4, 5].map((n) => ({ ...runner, id: `h${n}`, agentId: `a${n}` }));
    await external.ingestDiscovered([session('a', { activity: idleLead, subagents: many })]);
    expect(agentOf('a').subagents).toHaveLength(5);
    expect(agentOf('a').label).toBe('Waiting on 5 helpers');
    await external.ingestDiscovered([session('a', { activity: idleLead, subagents: [] })]);
    expect(agentOf('a').subagents).toHaveLength(5);
    expect(agentOf('a').busy).toBe(true);
    await external.ingestDiscovered([session('a', { activity: idleLead, subagents: many })]);
    clock.now += HELPER_GONE_GRACE_MS + 1;
    await external.ingestDiscovered([session('a', { activity: idleLead, subagents: many })]);
    expect(agentOf('a').subagents).toHaveLength(5);
    expect(events.filter((e) => e.type === 'subagent_end')).toHaveLength(0);
  });

  it('a lead that ended its turn with only a background command running is working, not idle', async () => {
    const task = { id: 'bg1', description: 'long build', startedAt: 5, taskId: 'b1' };
    await external.ingestDiscovered([session('a', { activity: idleLead, background: [task] })]);
    expect(agentOf('a').busy).toBe(true);
    expect(agentOf('a').label).toBe('Waiting on a background command');
    await external.ingestDiscovered([session('a', { activity: idleLead, background: [] })]);
    expect(agentOf('a').busy).toBe(false);
  });

  it('a helper that appears while the lead is idle is shown, and one that comes back after leaving is shown again', async () => {
    await external.ingestDiscovered([session('a', { activity: idleLead })]);
    expect(agentOf('a').subagents).toEqual([]);
    await external.ingestDiscovered([session('a', { activity: idleLead, subagents: [runner] })]);
    expect(agentOf('a').subagents).toHaveLength(1);
    await external.ingestDiscovered([session('a', { activity: idleLead })]);
    await external.ingestDiscovered([session('a', { activity: idleLead, subagents: [runner] })]);
    expect(agentOf('a').subagents).toHaveLength(1);
  });

  it('two background subagents (one nested) are both shown', async () => {
    await external.ingestDiscovered([
      session('a', {
        activity: idleLead,
        subagents: [runner, { id: 'nest', agentType: 'web-fetch', description: 'Fetch a page' }],
      }),
    ]);
    expect(agentOf('a').subagents.map((x) => x.id)).toEqual(['toolu_017X', 'nest']);
  });

  it('a nested helper names its parent, and a helper that ends is remembered as finished', async () => {
    const parent = { ...runner, agentId: 'a8ec' };
    const child = {
      id: 'nest',
      agentId: 'a2e5',
      parentAgentId: 'a8ec',
      agentType: 'web-fetch',
      description: 'Fetch a page',
    };
    await external.ingestDiscovered([
      session('a', { activity: idleLead, subagents: [parent, child] }),
    ]);
    const subs = agentOf('a').subagents;
    expect(subs.find((x) => x.id === 'nest')?.who?.parentId).toBe('toolu_017X');
    expect(subs.find((x) => x.id === 'toolu_017X')?.who?.parentId).toBeUndefined();
    await external.ingestDiscovered([session('a', { activity: idleLead, subagents: [parent] })]);
    clock.now += HELPER_GONE_GRACE_MS + 1;
    await external.ingestDiscovered([session('a', { activity: idleLead, subagents: [parent] })]);
    const state = agentOf('a');
    expect(state.subagents.map((x) => x.id)).toEqual(['toolu_017X']);
    expect(state.finishedSubagents?.map((x) => [x.id, x.ok])).toEqual([['nest', true]]);
  });

  it('a helper shows what its own transcript says it does (its tool, then thinking), once per change', async () => {
    const reading = {
      ...runner,
      activity: {
        state: 'working' as const,
        tool: { id: 'tR', name: 'Read', input: { file_path: `${CWD}\\src\\app.ts` } },
      },
    };
    await external.ingestDiscovered([session('a', { activity: idleLead, subagents: [reading] })]);
    let sub = agentOf('a').subagents[0]!;
    expect(sub.visual).toBe('reading');
    expect(sub.label).toContain('app.ts');
    // the lead itself is not moved by its helper's tool
    expect(agentOf('a').activeTool).toBeNull();
    const before = events.filter((e) => e.type === 'tool_start').length;
    await external.ingestDiscovered([session('a', { activity: idleLead, subagents: [reading] })]);
    expect(events.filter((e) => e.type === 'tool_start').length).toBe(before);
    await external.ingestDiscovered([
      session('a', {
        activity: idleLead,
        subagents: [{ ...runner, activity: { state: 'working' as const } }],
      }),
    ]);
    sub = agentOf('a').subagents[0]!;
    expect(sub.visual).toBe('thinking');
    const toolEvent = events.find((e) => e.type === 'tool_start');
    expect(toolEvent?.parentId).toBe('toolu_017X');
  });

  it('background shell commands are carried on the character, and cleared when they end', async () => {
    const tasks = [
      { id: 't1', description: 'Bisect Theorem 6.4 by stage', startedAt: 5, taskId: 'bfhy02trl' },
    ];
    await external.ingestDiscovered([session('a', { activity: idleLead, background: tasks })]);
    expect(agentOf('a').config.external?.background).toEqual([
      { id: 't1', description: 'Bisect Theorem 6.4 by stage', startedAt: 5 },
    ]);
    await external.ingestDiscovered([session('a', { activity: idleLead, background: [] })]);
    expect(agentOf('a').config.external?.background).toEqual([]);
  });

  it('where the session runs (its entrypoint) is carried on the character', async () => {
    await external.ingestDiscovered([withMeta('a', { entrypoint: 'claude-desktop' })]);
    expect(agentOf('a').config.external?.entrypoint).toBe('claude-desktop');
  });

  it("team members are carried on the character's info", async () => {
    await external.ingestDiscovered([
      session('a', { team: [{ name: 'lead', agentType: 'team-lead' }, { name: 'researcher' }] }),
    ]);
    expect(agentOf('a').config.external?.team).toEqual([
      { name: 'lead', agentType: 'team-lead' },
      { name: 'researcher' },
    ]);
  });
});

describe('DiscoveryService', () => {
  let mode: DiscoveryMode;
  let folders: string[];
  let scans: { folders: readonly string[] | null }[];
  let found: DiscoveredSession[];
  let service: DiscoveryService;

  beforeEach(() => {
    mode = 'on';
    folders = [CWD];
    scans = [];
    found = [
      withMeta('a', { customTitle: 'Checkout' }),
      withMeta('b', { firstPrompt: 'Fix tests' }, { cwd: `${CWD}\\api` }),
    ];
    service = new DiscoveryService({
      scheduler: clock,
      sink: external,
      getMode: () => mode,
      getRoomFolders: () => folders,
      root: 'R',
      configDir: 'C',
      now: () => clock.now,
      scan: (options) => {
        scans.push({ folders: options.folders });
        return Promise.resolve(found);
      },
    });
  });
  afterEach(() => service.dispose());

  it("'on' scans every folder and makes characters; 'ask' scans the rooms' folders and only counts", async () => {
    await service.scanNow();
    expect(scans.at(-1)?.folders).toBeNull();
    expect(external.transcriptOnlyIds()).toEqual(['a', 'b']);
    mode = 'ask';
    await service.scanNow();
    expect(scans.at(-1)?.folders).toEqual([CWD]);
    expect(external.transcriptOnlyIds()).toEqual([]);
    expect(manager.list().filter((x) => x.config.adapter === 'external')).toHaveLength(0);
    expect(service.summary()).toMatchObject({
      mode: 'ask',
      folders: [{ folder: CWD, count: 2, hooked: 0, names: ['Checkout', 'Fix tests'] }],
    });
  });

  it("'off' scans nothing and removes the characters", async () => {
    await service.scanNow();
    mode = 'off';
    const before = scans.length;
    await service.scanNow();
    expect(scans.length).toBe(before);
    expect(external.transcriptOnlyIds()).toEqual([]);
  });

  it("'ask' with no rooms scans nothing", async () => {
    mode = 'ask';
    folders = [];
    await service.scanNow();
    expect(scans).toEqual([]);
    expect(service.summary().folders).toEqual([]);
  });

  it('the summary counts a session once, under the deepest room folder, and counts hooked ones', async () => {
    mode = 'ask';
    folders = [CWD, `${CWD}\\api`];
    await service.scanNow();
    const summary = service.summary();
    expect(summary.folders.find((f) => f.folder === CWD)?.count).toBe(1);
    expect(summary.folders.find((f) => f.folder === `${CWD}\\api`)?.count).toBe(1);
    await external.handle(
      { event: 'SessionStart', payload: { session_id: 'a', cwd: CWD } },
      new AbortController().signal,
    );
    expect(service.summary().folders.find((f) => f.folder === CWD)?.hooked).toBe(1);
  });

  it('polls on the scheduler (a full scan every 30 s) and stops when disposed', async () => {
    service.start();
    await new Promise((r) => setTimeout(r, 0));
    const first = scans.length;
    clock.advance(30_000);
    await new Promise((r) => setTimeout(r, 0));
    expect(scans.length).toBeGreaterThan(first);
    service.dispose();
    const after = scans.length;
    clock.advance(120_000);
    await new Promise((r) => setTimeout(r, 0));
    expect(scans.length).toBe(after);
    expect(clock.pending).toBeLessThanOrEqual(1);
  });

  it('a failing scan is swallowed and retried', async () => {
    const failing = new DiscoveryService({
      scheduler: clock,
      sink: external,
      getMode: () => 'on',
      getRoomFolders: () => [],
      root: 'R',
      configDir: 'C',
      scan: () => Promise.reject(new Error('boom')),
    });
    await expect(failing.scanNow()).resolves.toBeUndefined();
    failing.dispose();
  });

  it('the quick refresh updates the shown sessions from their files', async () => {
    const refreshed: string[] = [];
    const quick = new DiscoveryService({
      scheduler: clock,
      sink: external,
      getMode: () => 'on',
      getRoomFolders: () => [CWD],
      root: 'R',
      configDir: 'C',
      now: () => clock.now,
      scan: () =>
        Promise.resolve([
          session('q', {
            activity: {
              state: 'working',
              tool: { id: 't', name: 'Bash', input: { command: 'x' } },
            },
          }),
        ]),
      refresh: (_o, s) => {
        refreshed.push(s.sessionId);
        return Promise.resolve({
          ...s,
          activity: { state: 'idle', lastText: 'Done by refresh.' } as Activity,
        });
      },
    });
    quick.start();
    await new Promise((r) => setTimeout(r, 0));
    expect(agentOf('q').busy).toBe(true);
    clock.advance(3_000);
    await new Promise((r) => setTimeout(r, 0));
    expect(refreshed).toEqual(['q']);
    expect(agentOf('q').busy).toBe(false);
    quick.dispose();
  });
});

describe('a hook session also follows its helpers and background work from the transcript folder', () => {
  const fire = (
    event: 'SessionStart' | 'UserPromptSubmit' | 'PreToolUse' | 'PostToolUse' | 'Stop',
    payload: Record<string, unknown>,
  ) =>
    external.handle(
      { event, payload: { session_id: 'proof-lead', cwd: CWD, ...payload } },
      new AbortController().signal,
    );
  const idle: Activity = { state: 'idle', lastText: 'Started the scouts.' };
  const scout = (n: string, over: Record<string, unknown> = {}) => ({
    id: `toolu_${n}`,
    agentId: `cli${n}`,
    agentType: 'general-purpose',
    description: `Scout ${n}`,
    background: true,
    ...over,
  });
  const scan = (subagents: ReturnType<typeof scout>[], over: Partial<DiscoveredSession> = {}) =>
    session('proof-lead', { activity: idle, subagents, ...over });
  const turnStarts = () => events.filter((e) => e.type === 'turn_start').length;
  const lastToolStart = () =>
    events.filter((e) => e.type === 'tool_start').at(-1) as unknown as { parentId?: string };

  it('helpers that started before Crew opened are shown, and the lead is waiting, not idle', async () => {
    await fire('SessionStart', {});
    await fire('Stop', { last_assistant_message: 'Started the scouts.' });
    expect(agentOf('proof-lead').busy).toBe(false);
    await external.ingestDiscovered([scan([scout('a'), scout('b'), scout('c')])]);
    const a = agentOf('proof-lead');
    expect(a.subagents.map((s) => s.id)).toEqual(['toolu_a', 'toolu_b', 'toolu_c']);
    expect(a.busy).toBe(true);
    expect(a.label).toBe('Waiting on 3 helpers');
    expect(a.config.external?.seen).toBe('hook');
    // no reply is posted from the transcript for a hook session
    expect(events.filter((e) => e.type === 'message_done')).toHaveLength(1);
  });

  it('a Stop hook while helpers run says "Waiting on 2 helpers", and idle comes when they finish', async () => {
    await fire('UserPromptSubmit', { prompt: 'go' });
    await external.ingestDiscovered([
      scan([scout('a'), scout('b')], { activity: { state: 'working' } }),
    ]);
    expect(agentOf('proof-lead').subagents).toHaveLength(2);
    await fire('Stop', { last_assistant_message: 'Done for now.' });
    await new Promise((r) => setTimeout(r, 0));
    expect(agentOf('proof-lead').busy).toBe(true);
    expect(agentOf('proof-lead').label).toBe('Waiting on 2 helpers');
    expect(agentOf('proof-lead').subagents).toHaveLength(2);
    // one finishes
    await external.ingestDiscovered([scan([scout('a')])]);
    clock.now += HELPER_GONE_GRACE_MS + 1;
    await external.ingestDiscovered([scan([scout('a')])]);
    expect(agentOf('proof-lead').label).toBe('Waiting on a helper');
    // the last one finishes
    await external.ingestDiscovered([scan([])]);
    clock.now += HELPER_GONE_GRACE_MS + 1;
    await external.ingestDiscovered([scan([])]);
    expect(agentOf('proof-lead').subagents).toEqual([]);
    expect(agentOf('proof-lead').busy).toBe(false);
  });

  it('a background command alone keeps a stopped hook session waiting', async () => {
    await fire('SessionStart', {});
    const task = { id: 'bg1', description: 'long build', startedAt: 5, taskId: 'b1' };
    await external.ingestDiscovered([scan([], { background: [task] })]);
    expect(agentOf('proof-lead').label).toBe('Waiting on a background command');
    await external.ingestDiscovered([scan([], { background: [] })]);
    expect(agentOf('proof-lead').busy).toBe(false);
  });

  it('a helper known from hooks and from the transcript is one helper (by tool call id or by CLI agent id)', async () => {
    await fire('UserPromptSubmit', { prompt: 'go' });
    await fire('PreToolUse', {
      tool_name: 'Agent',
      tool_use_id: 'toolu_a',
      tool_input: { description: 'Scout a', run_in_background: true },
    });
    await fire('PreToolUse', {
      tool_name: 'Agent',
      tool_use_id: 'toolu_z',
      tool_input: { description: 'Scout z', run_in_background: true },
    });
    // a call from a helper the hooks never saw start; the transcript later names it by the same CLI
    // agent id
    await fire('PreToolUse', {
      tool_name: 'Read',
      tool_use_id: 'u9',
      tool_input: { file_path: 'x.ts' },
      agent_id: 'clic',
    });
    await external.ingestDiscovered([
      scan([scout('a'), scout('c', { id: 'toolu_other' })], { activity: { state: 'working' } }),
    ]);
    const ids = agentOf('proof-lead').subagents.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('toolu_a');
    expect(ids).toContain('toolu_z');
    expect(ids).toContain('toolu_other');
    expect(ids).toHaveLength(3);
    expect(ids.filter((id) => id === 'toolu_a')).toHaveLength(1);
  });

  it("a hook call from a helper the hooks never saw start is the helper's, and the lead stays idle", async () => {
    await fire('SessionStart', {});
    await fire('Stop', { last_assistant_message: 'Waiting on scouts.' });
    await external.ingestDiscovered([scan([scout('a')])]);
    const before = turnStarts();
    await fire('PreToolUse', {
      tool_name: 'Bash',
      tool_use_id: 'ub1',
      tool_input: { command: 'ls' },
      agent_id: 'clia',
    });
    const a = agentOf('proof-lead');
    expect(a.subagents.map((s) => s.id)).toEqual(['toolu_a']); // matched to the transcript helper, not a new one
    expect(turnStarts()).toBe(before);
    expect(a.label).toBe('Waiting on a helper');
    expect(lastToolStart().parentId).toBe('toolu_a');
  });

  it('a helper call with a never-listed agent id while the lead is stopped shows a helper, not the lead working', async () => {
    await fire('SessionStart', {});
    await fire('PreToolUse', {
      tool_name: 'Read',
      tool_use_id: 'ur',
      tool_input: { file_path: 'a.ts' },
      agent_id: 'clix',
    });
    expect(agentOf('proof-lead').subagents.map((s) => s.id)).toEqual(['agent-clix']);
    expect(lastToolStart().parentId).toBe('agent-clix');
    await external.handle(
      { event: 'SubagentStop', payload: { session_id: 'proof-lead', cwd: CWD, agent_id: 'clix' } },
      new AbortController().signal,
    );
    expect(agentOf('proof-lead').subagents).toEqual([]);
    expect(agentOf('proof-lead').busy).toBe(false);
  });

  it('the quick refresh re-reads hook sessions too', async () => {
    await fire('SessionStart', {});
    let reads = 0;
    const svc = new DiscoveryService({
      scheduler: clock,
      sink: external,
      getMode: () => 'on',
      getRoomFolders: () => [CWD],
      root: 'R',
      configDir: 'C',
      now: () => clock.now,
      scan: () => Promise.resolve([scan([scout('a')])]),
      refresh: (_o, s) => {
        reads++;
        return Promise.resolve({ ...s, subagents: [] });
      },
    });
    svc.start();
    await new Promise((r) => setTimeout(r, 0));
    expect(agentOf('proof-lead').subagents).toHaveLength(1);
    clock.advance(3_000);
    await new Promise((r) => setTimeout(r, 0));
    expect(reads).toBe(1);
    svc.dispose();
  });

  it("in 'ask' mode a hook session still gets its helpers, and no other session becomes a character", async () => {
    await fire('SessionStart', {});
    let reads = 0;
    const svc = new DiscoveryService({
      scheduler: clock,
      sink: external,
      getMode: () => 'ask',
      getRoomFolders: () => [CWD],
      root: 'R',
      configDir: 'C',
      now: () => clock.now,
      scan: () => Promise.resolve([scan([scout('a'), scout('b')]), session('other-session')]),
      refresh: (_o, s) => {
        reads++;
        return Promise.resolve(s);
      },
    });
    svc.start();
    await new Promise((r) => setTimeout(r, 0));
    expect(agentOf('proof-lead').subagents).toHaveLength(2);
    expect(agentOf('proof-lead').label).toBe('Waiting on 2 helpers');
    expect(external.followedIds()).toEqual(['proof-lead']);
    clock.advance(3_000);
    await new Promise((r) => setTimeout(r, 0));
    expect(reads).toBe(1);
    svc.dispose();
  });
});

describe('a hook that arrives while a transcript read is still looking up a helper', () => {
  it('does not get the old reply posted into, or its new turn ended by, the stale read', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const slow = new ExternalSessionManager({
      host: manager,
      scheduler: clock,
      now: () => clock.now,
      getPermissionTimeoutMs: () => 120_000,
      transcripts: source,
      lookupAgent: () => gate.then(() => null),
    });
    try {
      const reading = slow.ingestDiscovered([
        session('r', {
          activity: { state: 'idle', lastText: 'The old reply.' },
          subagents: [{ id: 'tu', agentType: 'code-reviewer', description: 'Review' }],
        }),
      ]);
      await slow.handle(
        { event: 'UserPromptSubmit', payload: { session_id: 'r', cwd: CWD, prompt: 'New work' } },
        new AbortController().signal,
      );
      const before = events.length;
      release();
      await reading;
      const after = events.slice(before);
      expect(after.filter((e) => e.type === 'message_done')).toHaveLength(0);
      expect(after.filter((e) => e.type === 'turn_end')).toHaveLength(0);
      expect(manager.get('ext-r')?.busy).toBe(true);
    } finally {
      slow.dispose();
    }
  });
});

describe('a turn that did not finish', () => {
  const signal = new AbortController().signal;
  const hook = (event: 'UserPromptSubmit' | 'Stop', extra: Record<string, unknown> = {}) =>
    external.handle({ event, payload: { session_id: 'a', cwd: CWD, ...extra } }, signal);
  const broken = (at: number, over: Record<string, unknown> = {}): Partial<DiscoveredSession> => ({
    activity: { state: 'idle', ended: { reason: 'error', at, message: 'API Error: 500', ...over } },
  });

  it('seen in its transcript: an error is an error, a stop is a stop, never "Done"', async () => {
    const working = session('a', { activity: { state: 'working' } });
    await external.ingestDiscovered([working]);
    await external.ingestDiscovered([session('a', broken(1))]);
    expect(agentOf('a')).toMatchObject({ visual: 'error', busy: false });
    expect(types()).not.toContain('message_done');
    await external.ingestDiscovered([session('a', broken(1))]);
    expect(types().filter((t) => t === 'error')).toHaveLength(1);

    await external.ingestDiscovered([working]);
    await external.ingestDiscovered([
      session('a', { activity: { state: 'idle', ended: { reason: 'stopped', at: 2 } } }),
    ]);
    expect(agentOf('a')).toMatchObject({ visual: 'idle', label: 'Stopped', busy: false });
  });

  it('a plan limit keeps its own words, with the reset time', async () => {
    await external.ingestDiscovered([session('a', { activity: { state: 'working' } })]);
    const limit = { status: 'rejected' as const, resetsAt: clock.now + 3_600_000 };
    await external.ingestDiscovered([session('a', broken(1, { limit }))]);
    expect(agentOf('a')).toMatchObject({ visual: 'error', busy: false, limit });
    expect(agentOf('a').label).toMatch(/^Usage limit reached · resets/);
  });

  it('a session with hooks: Esc or a failed request ends its turn, though no Stop hook ever comes', async () => {
    clock.advance(1000);
    await hook('UserPromptSubmit', { prompt: 'go' });
    expect(agentOf('a').busy).toBe(true);
    // what the transcript still says about the turn before
    await external.ingestDiscovered([session('a', broken(clock.now - 500))]);
    expect(agentOf('a').busy).toBe(true);
    const failed = session('a', broken(clock.now + 500));
    clock.advance(1000);
    await external.ingestDiscovered([failed]);
    expect(agentOf('a')).toMatchObject({ visual: 'error', busy: false });
    await external.ingestDiscovered([failed]);
    expect(types().filter((t) => t === 'error')).toHaveLength(1);
    await hook('Stop', { last_assistant_message: 'half a reply' });
    expect(agentOf('a').visual).toBe('error');
    await hook('UserPromptSubmit', { prompt: 'again' });
    await external.ingestDiscovered([failed]);
    expect(agentOf('a').busy).toBe(true);
  });
});
