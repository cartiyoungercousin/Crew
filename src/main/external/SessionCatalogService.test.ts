import { mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentConfig, AgentState } from '@shared/agent';
import { createAgentState } from '@shared/agentReducer';
import type { EngineKind } from '@shared/engines';
import { STILL_OPEN_CLOSE_FIRST, STILL_OPEN_WARNING } from '@shared/sessionCatalog';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import { getSessionId, loadRecentMessages, setSessionId } from '../storage/agents';
import type { Db } from '../storage';
import { AgentManager } from '../agents/AgentManager';
import type { AgentAdapter } from '../agents/AgentAdapter';
import { UsageMeter } from '../agents/UsageMeter';
import { buildArgs } from '../agents/cli/buildArgs';
import { buildCodexArgs } from '../agents/engines/codex';
import { buildGeminiArgs } from '../agents/engines/gemini';
import {
  SessionCatalogService,
  cleanFolder,
  historyFrom,
  parseSessionRef,
  type ResumeHost,
} from './SessionCatalogService';
import { geminiProjectHash } from './sessionCatalog';
import { encodeProjectDir } from './transcriptPath';

const j = (o: unknown) => JSON.stringify(o);
const MIN = 60_000;
const HOUR = 60 * MIN;
const NOW = Date.UTC(2026, 10, 24, 12, 0, 0);

let base: string;
let projects: string;
let shop: string;

function claude(id: string, ageMs: number, title = 'Checkout rewrite'): void {
  const dir = join(projects, encodeProjectDir(shop));
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${id}.jsonl`);
  writeFileSync(
    file,
    [
      j({
        type: 'user',
        cwd: shop,
        entrypoint: 'cli',
        message: { role: 'user', content: 'Add a cart' },
      }),
      j({
        type: 'assistant',
        message: {
          role: 'assistant',
          stop_reason: 'end_turn',
          content: [{ type: 'text', text: 'Cart added.' }],
        },
      }),
      j({ type: 'custom-title', customTitle: title }),
    ].join('\n') + '\n',
  );
  const t = new Date(NOW - ageMs);
  utimesSync(file, t, t);
}

function service(over: { mode?: 'off' | 'ask' | 'on'; live?: (id: string) => boolean } = {}) {
  return new SessionCatalogService({
    roots: {
      claudeProjects: projects,
      codexHome: join(base, 'codex'),
      geminiHome: join(base, 'home'),
    },
    getMode: () => over.mode ?? 'ask',
    hooksInstalled: () => false,
    getRoomFolders: () => [],
    isOwnSession: () => false,
    exclude: () => false,
    ...(over.live ? { isLiveInCrew: over.live } : {}),
    now: () => NOW,
  });
}

function fakeHost() {
  const created: {
    raw: Record<string, unknown>;
    resume: { sessionId: string; history: unknown[]; fork?: boolean };
  }[] = [];
  const existing = new Map<string, AgentState>();
  const host: ResumeHost = {
    findAgentBySession: (id) => existing.get(id) ?? null,
    createResumedAgent: (raw, resume) => {
      created.push({ raw: raw as Record<string, unknown>, resume });
      const config = {
        ...(raw as object),
        id: 'new-1',
        roomId: 'room-1',
      } as unknown as AgentConfig;
      return { ok: true, agent: createAgentState(config) };
    },
    list: () => [],
  };
  return { host, created, existing };
}

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'crew-catsvc-')));
  projects = join(base, 'claude', 'projects');
  shop = join(base, 'work', 'shop');
  mkdirSync(shop, { recursive: true });
  mkdirSync(projects, { recursive: true });
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

describe('the requests from the window are checked', () => {
  it('accepts a folder only when it is a plain absolute path', () => {
    expect(cleanFolder(shop)).toBe(shop);
    expect(cleanFolder('relative/path')).toBeNull();
    expect(cleanFolder('')).toBeNull();
    expect(cleanFolder(`${shop}\0x`)).toBeNull();
    expect(cleanFolder(42)).toBeNull();
  });

  it('accepts a session reference only with a known engine, a plain id and a folder', () => {
    const ok = { engine: 'claude-cli', sessionId: 'abc-123', folder: shop };
    expect(parseSessionRef(ok)).toEqual(ok);
    expect(parseSessionRef({ ...ok, engine: 'mock' })).toBeNull();
    expect(parseSessionRef({ ...ok, sessionId: '../../etc/passwd' })).toBeNull();
    expect(parseSessionRef({ ...ok, sessionId: 'a b' })).toBeNull();
    expect(parseSessionRef({ ...ok, folder: 'nope' })).toBeNull();
    expect(parseSessionRef({ ...ok, file: 'C:\\x.jsonl' })).toEqual(ok); // a path is never carried
    expect(parseSessionRef(null)).toBeNull();
  });
});

describe('Continue in Crew (the service)', () => {
  const ref = (engine: EngineKind = 'claude-cli', sessionId = 's1') => ({
    engine,
    sessionId,
    folder: shop,
  });

  it('REFUSES to continue in place a session that changed in the last ten minutes: no override, nothing made', async () => {
    claude('s1', 3 * MIN);
    const { host, created } = fakeHost();
    const refused = await service().continueSession(host, { ref: ref() });
    expect(refused).toEqual({
      ok: false,
      error: STILL_OPEN_WARNING,
      activeElsewhere: true,
      canFork: true,
    });
    expect(STILL_OPEN_WARNING).toMatch(/open in the Claude app/);
    expect(STILL_OPEN_WARNING).toMatch(/Close it there first, or start a new Crew session from it/);
    // the old "continue anyway" flag no longer does anything
    const stillRefused = await service().continueSession(host, { ref: ref(), confirmed: true });
    expect(stillRefused).toMatchObject({ ok: false, activeElsewhere: true });
    expect(created).toHaveLength(0);
  });

  it('starts a NEW session from a copy (--fork-session) only on the explicit second step, and says so in the chat', async () => {
    claude('s1', 3 * MIN);
    const { host, created } = fakeHost();
    const done = await service().continueSession(host, { ref: ref(), fork: true });
    expect(done.ok).toBe(true);
    expect(created).toHaveLength(1);
    expect(created[0]?.resume).toMatchObject({ sessionId: 's1', fork: true });
    const history = created[0]!.resume.history as { role: string; text: string }[];
    expect(history[0]?.text).toMatch(/new Crew session started from/);
    expect(history[0]?.text).toMatch(/original, still open elsewhere, is not touched/);
  });

  it('continueStatus says beforehand what a click would do, and makes nothing', async () => {
    claude('s1', 3 * MIN);
    claude('s2', 2 * HOUR, 'Old work');
    const { host, created } = fakeHost();
    // still open: not in place; a copy is possible; it counts as closed in seven more minutes
    expect(await service().continueStatus(host, ref())).toEqual({
      found: true,
      open: true,
      canFork: true,
      lastActiveMs: NOW - 3 * MIN,
      quietInMs: 7 * MIN,
    });
    // closed: the same conversation carries on
    expect(await service().continueStatus(host, ref('claude-cli', 's2'))).toMatchObject({
      found: true,
      open: false,
    });
    // reporting through the hooks: open until it ends, no countdown
    const live = await service({ live: (id) => id === 's2' }).continueStatus(
      host,
      ref('claude-cli', 's2'),
    );
    expect(live).toMatchObject({ found: true, open: true });
    expect(live).not.toHaveProperty('quietInMs');
    expect(await service().continueStatus(host, ref('claude-cli', 'nope'))).toEqual({
      found: false,
    });
    expect(await service().continueStatus(host, { bad: true })).toEqual({ found: false });
    expect(created).toHaveLength(0);
  });

  it('a quiet session is continued in place, never forked, even if a fork is asked for', async () => {
    claude('s1', 2 * HOUR);
    const { host, created } = fakeHost();
    await service().continueSession(host, { ref: ref(), fork: true });
    expect(created[0]?.resume.fork).toBe(false);
    const { host: host2, created: created2 } = fakeHost();
    await service().continueSession(host2, { ref: ref() });
    expect(created2[0]?.resume.fork).toBe(false);
  });

  it('refuses a session that reports to Crew through its hooks right now, however old its file is', async () => {
    claude('s1', 5 * HOUR);
    const { host, created } = fakeHost();
    const refused = await service({ live: (id) => id === 's1' }).continueSession(host, {
      ref: ref(),
    });
    expect(refused).toMatchObject({ ok: false, activeElsewhere: true, canFork: true });
    expect(created).toHaveLength(0);
  });

  it('an open Gemini session can only be closed first: no fork exists for it, even when asked', async () => {
    const dir = join(base, 'home', '.gemini', 'tmp', geminiProjectHash(shop), 'chats');
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'session-g1.jsonl'),
      [
        j({ $set: { sessionId: 'g1', directories: [shop] } }),
        j({ id: 'm1', timestamp: 't', type: 'user', content: [{ text: 'Explain the build' }] }),
        j({ id: 'm2', timestamp: 't', type: 'gemini', content: 'It builds with vite.' }),
      ].join('\n') + '\n',
    );
    const t = new Date(NOW - 2 * MIN);
    utimesSync(join(dir, 'session-g1.jsonl'), t, t);
    const { host, created } = fakeHost();
    const gemini = { engine: 'gemini-cli' as EngineKind, sessionId: 'g1', folder: shop };
    for (const fork of [false, true]) {
      const refused = await service().continueSession(host, { ref: gemini, fork });
      expect(refused).toEqual({
        ok: false,
        error: STILL_OPEN_CLOSE_FIRST,
        activeElsewhere: true,
        canFork: false,
      });
    }
    expect(created).toHaveLength(0);
  });

  it('needs no confirmation for a session that has been quiet for a while', async () => {
    claude('s1', 2 * HOUR);
    const { host, created } = fakeHost();
    const result = await service().continueSession(host, { ref: ref() });
    expect(result).toMatchObject({ ok: true, agentId: 'new-1', roomId: 'room-1', reused: false });
    expect(created[0]?.resume.sessionId).toBe('s1');
  });

  it("binds the agent to the session in the session's own folder, named after its title, with the safe default profile", async () => {
    claude('s1', 2 * HOUR, 'Prime gaps proof sketch');
    const { host, created } = fakeHost();
    await service().continueSession(host, { ref: ref() });
    expect(created[0]?.raw).toMatchObject({
      name: 'Prime gaps proof sketch',
      adapter: 'claude-cli',
      workspacePath: shop,
      permissionProfile: 'ask',
    });
    const history = created[0]!.resume.history as { role: string; text: string }[];
    expect(history.map((m) => m.role)).toEqual(['system', 'user', 'assistant']);
    expect(history[1]?.text).toBe('Add a cart');
    expect(history[2]?.text).toBe('Cart added.');
  });

  it('reuses the agent that already continues the session instead of making a second one', async () => {
    claude('s1', 2 * HOUR);
    const { host, created, existing } = fakeHost();
    existing.set(
      's1',
      createAgentState({
        id: 'old-1',
        roomId: 'room-9',
        adapter: 'claude-cli',
      } as unknown as AgentConfig),
    );
    const result = await service().continueSession(host, { ref: ref() });
    expect(result).toMatchObject({ ok: true, agentId: 'old-1', roomId: 'room-9', reused: true });
    expect(created).toHaveLength(0);
  });

  it('two Continue clicks at once make ONE agent; the second finds and reuses it', async () => {
    claude('s1', 2 * HOUR);
    const { host, created, existing } = fakeHost();
    const create = host.createResumedAgent;
    host.createResumedAgent = (raw, resume) => {
      const made = create(raw, resume);
      if (made.ok) existing.set(resume.sessionId, made.agent);
      return made;
    };
    const svc = service();
    const [a, b] = await Promise.all([
      svc.continueSession(host, { ref: ref() }),
      svc.continueSession(host, { ref: ref() }),
    ]);
    expect(created).toHaveLength(1);
    expect([a, b].map((r) => (r.ok ? r.reused : null)).sort()).toEqual([false, true]);
  });

  it('says so when the session is gone, and refuses when reading sessions is switched off', async () => {
    const { host, created } = fakeHost();
    expect(
      await service().continueSession(host, { ref: ref('claude-cli', 'missing') }),
    ).toMatchObject({
      ok: false,
    });
    claude('s1', 2 * HOUR);
    expect(await service({ mode: 'off' }).continueSession(host, { ref: ref() })).toMatchObject({
      ok: false,
    });
    expect(
      await service().continueSession(host, {
        ref: { engine: 'claude-cli', sessionId: '../x', folder: shop },
      }),
    ).toEqual({
      ok: false,
      error: 'Bad request.',
    });
    expect(created).toHaveLength(0);
  });

  it('lists and previews nothing when session reading is off', async () => {
    claude('s1', 2 * HOUR);
    expect((await service({ mode: 'off' }).found()).projects).toEqual([]);
    expect((await service({ mode: 'off' }).list(shop)).sessions).toEqual([]);
    expect(await service({ mode: 'off' }).preview(ref())).toBeNull();
    expect((await service().list(shop)).sessions.map((s) => s.sessionId)).toEqual(['s1']);
    expect((await service().list(shop)).sessions[0]).not.toHaveProperty('file');
  });

  it('works for Codex and Gemini sessions the same way', async () => {
    const dir = join(base, 'home', '.gemini', 'tmp', geminiProjectHash(shop), 'chats');
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'session-g1.jsonl'),
      [
        j({ $set: { sessionId: 'g1', directories: [shop] } }),
        j({ id: 'm1', timestamp: 't', type: 'user', content: [{ text: 'Explain the build' }] }),
        j({ id: 'm2', timestamp: 't', type: 'gemini', content: 'It builds with vite.' }),
      ].join('\n') + '\n',
    );
    const t = new Date(NOW - 5 * HOUR);
    utimesSync(join(dir, 'session-g1.jsonl'), t, t);
    const { host, created } = fakeHost();
    const result = await service().continueSession(host, {
      ref: { engine: 'gemini-cli', sessionId: 'g1', folder: shop },
    });
    expect(result.ok).toBe(true);
    expect(created[0]?.raw).toMatchObject({ adapter: 'gemini-cli', workspacePath: shop });
  });
});

describe('the history shown above the new messages', () => {
  it('starts with a line saying where it came from, then the conversation in order', () => {
    const history = historyFrom(
      { engine: 'codex-cli', sessionId: 'abc123', mtimeMs: NOW, title: 'Fix tests' },
      {
        messages: [
          { role: 'user', text: 'Hi' },
          { role: 'assistant', text: 'Hello' },
        ],
        earlier: true,
      },
    );
    expect(history.map((m) => m.role)).toEqual(['system', 'user', 'assistant']);
    expect(history[0]?.text).toContain('Fix tests');
    expect(history[0]?.text).toContain('Codex');
    expect(new Set(history.map((m) => m.id)).size).toBe(3);
    expect(history.map((m) => m.ts)).toEqual([...history.map((m) => m.ts)].sort((a, b) => a - b));
    expect(history.every((m) => m.ts < NOW)).toBe(true);
  });

  it('says plainly when the earlier messages could not be read', () => {
    const [note] = historyFrom(
      { engine: 'claude-cli', sessionId: 's', mtimeMs: NOW, title: 'T' },
      { messages: [], earlier: false },
    );
    expect(note?.text).toContain('could not read');
  });
});

describe('the agent made by Continue (AgentManager.createResumedAgent)', () => {
  let db: Db;
  let manager: AgentManager;
  const spy = { send: vi.fn(), approve: vi.fn(), stop: vi.fn(), dispose: vi.fn() };

  beforeEach(() => {
    Object.values(spy).forEach((fn) => fn.mockReset());
    db = openBetterSqlite(':memory:');
    runMigrations(db);
    manager = new AgentManager({
      db,
      meter: new UsageMeter(),
      workspaceRoot: join(base, 'ws'),
      onEvent: () => {},
      ensureWorkspace: () => {},
      adapterFactory: (): AgentAdapter => spy,
    });
  });
  afterEach(() => {
    manager.dispose();
    db.close();
  });

  const input = (adapter: string, folder: string) => ({
    name: 'Continued',
    role: 'Continued session',
    color: '#4f8cff',
    voice: null,
    adapter,
    model: null,
    permissionProfile: 'ask',
    workspacePath: folder,
  });
  const history = [
    { id: 'h0', role: 'system' as const, text: 'Continuing', ts: 1 },
    { id: 'h1', role: 'user' as const, text: 'Earlier question', ts: 2 },
    { id: 'h2', role: 'assistant' as const, text: 'Earlier answer', ts: 3 },
  ];

  it('saves the session id, puts the history in the chat and starts nothing', () => {
    const made = manager.createResumedAgent(input('claude-cli', shop), {
      sessionId: 'sess-1',
      history,
    });
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    const id = made.agent.config.id;
    expect(getSessionId(db, id)).toBe('sess-1');
    expect(made.agent.messages.map((m) => m.text)).toEqual([
      'Continuing',
      'Earlier question',
      'Earlier answer',
    ]);
    expect(loadRecentMessages(db, id, 10).map((m) => m.text)).toEqual(
      made.agent.messages.map((m) => m.text),
    );
    expect(made.agent.busy).toBe(false);
    expect(made.agent.config.workspacePath).toBe(shop);
    expect(spy.send).not.toHaveBeenCalled();
    expect(manager.findAgentBySession('sess-1')?.config.id).toBe(id);
    expect(manager.findAgentBySession('other')).toBeNull();
  });

  it('still finds the agent by the original session after a turn moved its saved session id on', () => {
    const made = manager.createResumedAgent(input('claude-cli', shop), {
      sessionId: 'sess-1',
      history,
    });
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    setSessionId(db, made.agent.config.id, 'sess-2'); // what the CLI's next reply does
    expect(manager.findAgentBySession('sess-1')?.config.id).toBe(made.agent.config.id);
    expect(manager.findAgentBySession('sess-2')?.config.id).toBe(made.agent.config.id);
  });

  it('refuses a mock agent and an id the CLI would not accept', () => {
    expect(manager.createResumedAgent(input('mock', shop), { sessionId: 's', history }).ok).toBe(
      false,
    );
    expect(
      manager.createResumedAgent(input('claude-cli', shop), { sessionId: '--bad id', history }).ok,
    ).toBe(false);
    expect(manager.list()).toHaveLength(0);
  });

  it('gives each engine its own resume flag on the next turn (and none before)', () => {
    const profile = { model: null, permissionProfile: 'ask' as const };
    const claudeArgs = buildArgs(profile, 'sess-1', { hookSettingsPath: 'hook.json' });
    expect(claudeArgs).toContain('--resume');
    expect(claudeArgs[claudeArgs.indexOf('--resume') + 1]).toBe('sess-1');
    const codexArgs = buildCodexArgs(profile, 'sess-1');
    expect(codexArgs.slice(codexArgs.indexOf('resume'), codexArgs.indexOf('resume') + 2)).toEqual([
      'resume',
      'sess-1',
    ]);
    expect(codexArgs.indexOf('exec')).toBeLessThan(codexArgs.indexOf('resume'));
    const geminiArgs = buildGeminiArgs(profile, 'sess-1');
    expect(geminiArgs[geminiArgs.indexOf('--resume') + 1]).toBe('sess-1');
    for (const args of [
      buildArgs(profile, null, { hookSettingsPath: 'h' }),
      buildCodexArgs(profile, null),
      buildGeminiArgs(profile, null),
    ]) {
      expect(args).not.toContain('--resume');
      expect(args).not.toContain('resume');
    }
  });
});

describe('the service code starts nothing', () => {
  it('has no ticket, no turn, no spawn and no write', async () => {
    const { readFileSync } = await import('node:fs');
    const code = readFileSync(join(__dirname, 'SessionCatalogService.ts'), 'utf8')
      .replace(/^[ \t]*\/\/.*$/gm, '')
      .replace(/^[ \t]*\/\*[\s\S]*?\*\//gm, '');
    expect(code).not.toMatch(
      /mintTicket|spendTicket|startTurn|\.send\(|spawn|child_process|fetch\(|writeFile|appendFile|from 'node:fs/,
    );
  });
});
