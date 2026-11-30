import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ExternalEventName, ExternalReply } from '@shared/external';
import { AgentManager } from '../agents/AgentManager';
import { ManualScheduler } from '../agents/Scheduler';
import { UsageMeter } from '../agents/UsageMeter';
import { setSessionId } from '../storage/agents';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import type { Db } from '../storage';
import { ExternalSessionManager } from './ExternalSessionManager';

let db: Db;
let clock: ManualScheduler;
let root: string;
let manager: AgentManager;
let external: ExternalSessionManager;
let ownId: string;

beforeEach(() => {
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  root = mkdtempSync(join(tmpdir(), 'crew-own-'));
  clock = new ManualScheduler();
  manager = new AgentManager({
    db,
    meter: new UsageMeter(),
    workspaceRoot: root,
    scheduler: clock,
    onEvent: () => {},
    onSessionCopied: (sessionId) => external.releaseSession(sessionId),
  });
  const made = manager.createAgent({
    name: 'Scout',
    role: 'Helper',
    color: '#2fbf71',
    voice: null,
    adapter: 'claude-cli',
    model: null,
    permissionProfile: 'read_only',
    workspacePath: root,
  });
  if (!made.ok) throw new Error(made.error);
  ownId = made.agent.config.id;
  setSessionId(db, ownId, 'own-1');
  external = new ExternalSessionManager({
    host: manager,
    scheduler: clock,
    now: () => clock.now,
    getPermissionTimeoutMs: () => 120_000,
    ownAgentFor: (sessionId) => manager.hookOwnerOf(sessionId)?.config.id ?? null,
  });
});

afterEach(() => {
  external.dispose();
  manager.dispose();
  db.close();
  rmSync(root, { recursive: true, force: true });
});

const fire = (
  event: ExternalEventName,
  payload: Record<string, unknown> = {},
  session = 'own-1',
): Promise<ExternalReply> =>
  external.handle(
    { event, payload: { session_id: session, cwd: root, ...payload } },
    new AbortController().signal,
  );

describe("hooks for one of Crew's own sessions", () => {
  it('leave the agent alone once it goes on in a copy, also in the middle of a turn in Claude', async () => {
    await fire('UserPromptSubmit', { prompt: 'work on it' });
    expect(manager.get(ownId)?.busy).toBe(true);
    // Claude's own turn is no reason to refuse the copy, and stops showing on the agent
    expect(manager.makeCopy(ownId)).toEqual({ ok: true });
    expect(manager.get(ownId)?.busy).toBe(false);
    await fire('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'ls' } });
    await fire('UserPromptSubmit', { prompt: 'more, in the original' });
    expect(manager.get(ownId)?.busy).toBe(false);
    expect(manager.list().some((a) => a.config.id.startsWith('ext-'))).toBe(true);
    expect(manager.ownCliSessionIds().has('own-1')).toBe(false);
    // the way back from the session list still finds the agent
    expect(manager.findAgentBySession('own-1')?.config.id).toBe(ownId);
  });

  it('draw no second character', async () => {
    const before = manager.list().length;
    await fire('SessionStart');
    await fire('UserPromptSubmit', { prompt: 'work on it' });
    await fire('PreToolUse', { tool_name: 'Read', tool_input: { file_path: join(root, 'a.txt') } });
    expect(manager.list()).toHaveLength(before);
    expect(manager.list().some((a) => a.config.id.startsWith('ext-'))).toBe(false);
  });

  it('show the agent working, then done', async () => {
    await fire('UserPromptSubmit', { prompt: 'work on it' });
    expect(manager.get(ownId)?.busy).toBe(true);
    await fire('Stop', { last_assistant_message: 'all done' });
    const agent = manager.get(ownId)!;
    expect(agent.busy).toBe(false);
    // what Claude said is Claude's own conversation: it is not copied into Crew's chat
    expect(agent.messages.some((m) => m.text === 'all done')).toBe(false);
  });

  it('print nothing: every reply is "none" unless the owner clicked', async () => {
    expect(await fire('UserPromptSubmit', { prompt: 'x' })).toEqual({ action: 'none' });
    expect(
      await fire('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'rm -rf /' } }),
    ).toEqual({
      action: 'none',
    });
    expect(await fire('PostToolUse', { tool_name: 'Bash', tool_input: {} })).toEqual({
      action: 'none',
    });
    expect(await fire('Stop')).toEqual({ action: 'none' });
  });

  it('do not step in at all in Bypass permissions mode', async () => {
    const reply = await fire('PermissionRequest', {
      tool_name: 'Bash',
      tool_input: { command: 'ls' },
      permission_mode: 'bypassPermissions',
    });
    expect(reply).toEqual({ action: 'none' });
    expect(manager.get(ownId)?.pendingApprovals ?? []).toHaveLength(0);
  });

  it("answer a permission card only with the owner's click", async () => {
    const waiting = fire('PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'ls' } });
    const card = manager.get(ownId)!.pendingApprovals[0]!;
    expect(card).toBeDefined();
    expect(manager.answerApproval(ownId, card.requestId, 'allow_once')).toEqual({ ok: true });
    expect(await waiting).toEqual({ action: 'allow', owner: true });
  });

  it('answer "none" when the owner never clicks (Claude\'s own prompt carries on)', async () => {
    const waiting = fire('PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'ls' } });
    expect(manager.get(ownId)!.pendingApprovals).toHaveLength(1);
    clock.advance(121_000);
    expect(await waiting).toEqual({ action: 'none' });
    expect(manager.get(ownId)!.pendingApprovals).toHaveLength(0);
  });

  it('end with the session: the agent stays, the turn and cards close', async () => {
    await fire('UserPromptSubmit', { prompt: 'x' });
    void fire('PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'ls' } });
    await fire('SessionEnd');
    expect(manager.has(ownId)).toBe(true);
    expect(manager.get(ownId)?.busy).toBe(false);
    expect(manager.get(ownId)?.pendingApprovals).toHaveLength(0);
    expect(external.sessionCount).toBe(0);
  });

  it('a session Crew does not own still becomes a terminal character', async () => {
    await fire('SessionStart', {}, 'someone-elses');
    expect(manager.get('ext-someone-elses')?.config.adapter).toBe('external');
  });
});
