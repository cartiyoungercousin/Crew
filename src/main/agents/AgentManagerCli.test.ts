// AgentManager with Claude Code agents: settings changes, sessions, and the CLI adapter wiring

import { join, parse } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AgentState } from '@shared/agent';
import type { Db } from '../storage';
import { getSessionId, listAgents, seedDefaultAgent, setSessionId } from '../storage/agents';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import { ApprovalServer } from '../approvals/ApprovalServer';
import { AgentManager } from './AgentManager';
import { createFakeSpawn } from './cli/fakeCli';
import { UsageMeter } from './UsageMeter';
import { mintTicket } from './tickets';

const ABS =
  process.platform === 'win32' ? 'C:\\Users\\me\\Crew Workspaces' : '/home/me/Crew Workspaces';

const PROJECT = join(ABS, 'scout');

let db: Db;
let agentId: string;
let fake: ReturnType<typeof createFakeSpawn>;
let updated: AgentState[];
let ensured: string[];
let manager: AgentManager;
let cliPath: string | null;
let authProblems: number;
const approvalServer = new ApprovalServer({ token: 'test-token' });

const tick = () => new Promise((r) => setImmediate(r));
const line = (o: unknown) => JSON.stringify(o) + '\n';

beforeEach(() => {
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  agentId = seedDefaultAgent(db, '/ws')!.id;
  fake = createFakeSpawn();
  updated = [];
  ensured = [];
  cliPath = 'claude';
  authProblems = 0;
  manager = new AgentManager({
    db,
    meter: new UsageMeter(),
    workspaceRoot: '/ws',
    onEvent: () => {},
    onAgentUpdated: (a) => updated.push(a),
    ensureWorkspace: (p) => void ensured.push(p),
    cli: {
      getCliPath: () => cliPath,
      spawn: fake.spawn,
      killTree: () => {}, // never run a real taskkill against a fake pid
      onAuthProblem: () => void authProblems++,
      approvals: {
        registerTurn: (a, t, h) => approvalServer.registerTurn(a, t, h),
        url: 'http://127.0.0.1:1/hook',
        token: 'test-token',
        hookCommand: 'hook',
        settingsDir: '/tmp',
        writeFile: () => {},
        removeFile: () => {},
      },
    },
    newTurnId: (() => {
      let n = 0;
      return () => `turn-${++n}`;
    })(),
  });
});

afterEach(() => {
  manager.dispose();
  db.close();
});

const config = () => manager.get(agentId)!.config;

describe('updateAgent', () => {
  it('switching Scout to Claude Code needs a picked project folder (no default folder)', () => {
    const result = manager.updateAgent(agentId, { adapter: 'claude-cli', model: 'haiku' });
    expect(result).toMatchObject({
      ok: false,
      error: 'Pick a project folder for this agent first.',
    });
    expect(config().adapter).toBe('mock');
  });

  it('switching Scout to Claude Code with a picked folder uses it, creates it, and keeps asking first', () => {
    const result = manager.updateAgent(agentId, {
      adapter: 'claude-cli',
      model: 'haiku',
      workspacePath: PROJECT,
    });
    expect(result.ok).toBe(true);
    expect(config()).toMatchObject({
      adapter: 'claude-cli',
      model: 'haiku',
      permissionProfile: 'ask',
      workspacePath: join(ABS, 'scout'),
    });
    expect(ensured).toContain(join(ABS, 'scout'));
    expect(updated).toHaveLength(1);
    expect(updated[0]?.config.adapter).toBe('claude-cli');
    expect(listAgents(db, '/ws')[0]).toMatchObject({
      adapter: 'claude-cli',
      model: 'haiku',
      workspacePath: PROJECT,
    });
  });

  it('an explicit workspace wins over the default', () => {
    const chosen = join(ABS, 'mine');
    manager.updateAgent(agentId, { adapter: 'claude-cli', workspacePath: chosen });
    expect(config().workspacePath).toBe(chosen);
  });

  it('the read-only profile can be chosen without confirmation, and is saved', () => {
    manager.updateAgent(agentId, { adapter: 'claude-cli', workspacePath: PROJECT });
    expect(config().permissionProfile).toBe('ask');
    manager.updateAgent(agentId, { permissionProfile: 'read_only' });
    expect(config().permissionProfile).toBe('read_only');
    expect(listAgents(db, '/ws')[0]?.permissionProfile).toBe('read_only');
  });

  it('switching engine or workspace clears the session; model and profile changes keep it', () => {
    manager.updateAgent(agentId, { adapter: 'claude-cli', workspacePath: PROJECT });
    setSessionId(db, agentId, 'sess-A');
    manager.updateAgent(agentId, { model: 'opus' });
    manager.updateAgent(agentId, { permissionProfile: 'ask' });
    expect(getSessionId(db, agentId)).toBe('sess-A');

    manager.updateAgent(agentId, { workspacePath: join(ABS, 'other') });
    expect(getSessionId(db, agentId)).toBeNull();

    setSessionId(db, agentId, 'sess-B');
    manager.updateAgent(agentId, { workspacePath: join(ABS, 'other') });
    expect(getSessionId(db, agentId)).toBe('sess-B');
    manager.updateAgent(agentId, { adapter: 'mock' });
    expect(getSessionId(db, agentId)).toBeNull();
  });

  it('rejects changes while the agent is busy', () => {
    manager.updateAgent(agentId, { adapter: 'claude-cli', workspacePath: PROJECT });
    manager.startTurn(agentId, 'work', mintTicket('t'));
    expect(manager.updateAgent(agentId, { model: 'opus' })).toMatchObject({ ok: false });
    expect(config().model).toBeNull();
  });

  it('validates every field and rejects unknown ones', () => {
    const bad: unknown[] = [
      null,
      'x',
      [],
      { adapter: 'gpt' },
      { model: '--dangerously-skip-permissions' },
      { model: 5 },
      { permissionProfile: 'bypassPermissions' },
      { workspacePath: '' },
      { workspacePath: 5 },
      { workspacePath: 'relative/path' },
      { workspacePath: parse(ABS).root },
      { permission_profile: 'ask' }, // wrong key
      { adapter: 'mock', sessionId: 'x' },
    ];
    for (const patch of bad) {
      expect(manager.updateAgent(agentId, patch)).toMatchObject({ ok: false });
    }
    expect(config().adapter).toBe('mock');
    expect(updated).toEqual([]);
  });

  it('an unknown agent is rejected', () => {
    expect(manager.updateAgent('nope', { model: 'haiku' })).toMatchObject({ ok: false });
  });

  it('a model can be cleared back to the default with null', () => {
    manager.updateAgent(agentId, { model: 'opus' });
    manager.updateAgent(agentId, { model: null });
    expect(config().model).toBeNull();
  });

  it('never spawns anything just because settings changed', () => {
    manager.updateAgent(agentId, { adapter: 'claude-cli', model: 'haiku', workspacePath: PROJECT });
    manager.updateAgent(agentId, { permissionProfile: 'ask' });
    manager.newSession(agentId);
    expect(fake.calls).toHaveLength(0);
  });
});

describe('newSession', () => {
  it('clears the stored session', () => {
    setSessionId(db, agentId, 'sess-A');
    expect(manager.newSession(agentId)).toEqual({ ok: true });
    expect(getSessionId(db, agentId)).toBeNull();
    expect(manager.newSession('nope')).toMatchObject({ ok: false });
  });

  it('is rejected while busy', () => {
    manager.updateAgent(agentId, { adapter: 'claude-cli', workspacePath: PROJECT });
    setSessionId(db, agentId, 'sess-A');
    manager.startTurn(agentId, 'work', mintTicket('t'));
    expect(manager.newSession(agentId)).toMatchObject({ ok: false });
    expect(getSessionId(db, agentId)).toBe('sess-A');
  });
});

describe('Claude Code turns', () => {
  it('spawn one process with the saved profile, then store and reuse the session', async () => {
    manager.updateAgent(agentId, {
      adapter: 'claude-cli',
      model: 'haiku',
      permissionProfile: 'read_only',
      workspacePath: PROJECT,
    });
    expect(manager.startTurn(agentId, 'make a file', mintTicket('t'))).toMatchObject({ ok: true });
    expect(fake.calls).toHaveLength(1);
    const call = fake.calls[0]!;
    expect(call.args).toContain('dontAsk');
    expect(call.args).toContain('Read,Glob,Grep');
    expect(call.options.cwd).toBe(join(ABS, 'scout'));
    expect(call.child.stdinText()).toBe('make a file');

    call.child.say(
      line({ type: 'system', subtype: 'init', session_id: 'sess-A' }) +
        line({ type: 'result', subtype: 'success', is_error: false, permission_denials: [] }),
    );
    await tick();
    expect(getSessionId(db, agentId)).toBe('sess-A');
    expect(manager.get(agentId)?.busy).toBe(false);

    manager.startTurn(agentId, 'again', mintTicket('t'));
    expect(fake.calls).toHaveLength(2);
    expect(fake.calls[1]!.args.slice(-2)).toEqual(['--resume', 'sess-A']);
  });

  it('with no CLI installed fail cleanly and spawn nothing', () => {
    manager.updateAgent(agentId, { adapter: 'claude-cli', workspacePath: PROJECT });
    cliPath = null;
    manager.startTurn(agentId, 'hi', mintTicket('t'));
    expect(fake.calls).toHaveLength(0);
    expect(manager.get(agentId)).toMatchObject({ busy: false, visual: 'error' });
  });

  it('a login failure from the CLI asks for a setup re-check, once', async () => {
    manager.updateAgent(agentId, { adapter: 'claude-cli', workspacePath: PROJECT });
    manager.startTurn(agentId, 'hi', mintTicket('t'));
    fake.calls[0]!.child.say(
      line({
        type: 'result',
        subtype: 'success',
        is_error: true,
        result: 'Not logged in · Please run /login',
      }),
    );
    await tick();
    expect(authProblems).toBe(1);
    expect(manager.get(agentId)).toMatchObject({ busy: false, visual: 'error' });
  });

  it('Stop kills the turn and the agent is free again', () => {
    manager.updateAgent(agentId, { adapter: 'claude-cli', workspacePath: PROJECT });
    manager.startTurn(agentId, 'long task', mintTicket('t'));
    expect(manager.stop(agentId)).toEqual({ ok: true });
    expect(manager.get(agentId)).toMatchObject({ busy: false, visual: 'idle', label: 'Stopped' });
  });

  it('a denied tool ends the turn as blocked, with a note in the chat', async () => {
    manager.updateAgent(agentId, { adapter: 'claude-cli', workspacePath: PROJECT });
    manager.startTurn(agentId, 'run the tests', mintTicket('t'));
    fake.calls[0]!.child.say(
      line({
        type: 'result',
        subtype: 'success',
        is_error: false,
        permission_denials: [{ tool_name: 'Bash', tool_input: { command: 'npm test' } }],
      }),
    );
    await tick();
    const state = manager.get(agentId)!;
    expect(state.visual).toBe('blocked');
    expect(state.messages.at(-1)).toMatchObject({
      role: 'assistant',
      text: 'Blocked: Bash `npm test` (not approved)',
    });
  });
});
