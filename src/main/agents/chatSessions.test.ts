// The chat's line stays true about the CLI session behind it

import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AgentConfigPatch } from '../storage/agents';
import { getSetting, seedDefaultAgent, setSessionId } from '../storage/agents';
import type { Db } from '../storage';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import { chatHome, chatHomeText } from '@shared/sessionHandoff';
import { AgentManager } from './AgentManager';
import { createFakeSpawn } from './cli/fakeCli';
import { mintTicket } from './tickets';
import { UsageMeter } from './UsageMeter';

const ROOT = process.platform === 'win32' ? 'C:\\Users\\me\\Projects' : '/home/me/Projects';
const PROJECT = join(ROOT, 'app');

let db: Db;
let id: string;
let manager: AgentManager;
let fake: ReturnType<typeof createFakeSpawn>;
const tick = () => new Promise((r) => setImmediate(r));
const make = () =>
  new AgentManager({
    db,
    meter: new UsageMeter(),
    workspaceRoot: '/ws',
    onEvent: () => {},
    ensureWorkspace: () => {},
    cli: { getCliPath: () => 'claude', spawn: fake.spawn, killTree: () => {} },
    engines: {
      getLaunch: () => ({ command: 'node', prefixArgs: ['codex.js'], path: 'codex' }),
    },
  });
const patch = (p: AgentConfigPatch) => {
  const r = manager.updateAgent(id, p);
  if (!r.ok) throw new Error(r.error);
};
// one whole turn, whose stream names the session.
const turn = async (lines: unknown[]) => {
  const started = manager.startTurn(id, 'hello', mintTicket('owner_message'));
  if (!started.ok) throw new Error(started.error);
  await tick();
  const child = fake.calls.at(-1)!.child;
  for (const l of lines) child.say(JSON.stringify(l) + '\n');
  await tick();
  child.exit(0);
  await tick();
  await tick();
};
const claudeTurn = (session: string) =>
  turn([
    { type: 'system', subtype: 'init', session_id: session, model: 'claude-haiku-5-5', tools: [] },
    { type: 'result', subtype: 'success', is_error: false, result: 'Hi', session_id: session },
  ]);
const codexTurn = (session: string) =>
  turn([
    { type: 'thread.started', thread_id: session },
    { type: 'turn.started' },
    { type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } },
  ]);
const line = () => chatHomeText(chatHome(manager.get(id)!)!);

beforeEach(() => {
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  id = seedDefaultAgent(db, '/ws')!.id;
  fake = createFakeSpawn();
  manager = make();
  patch({
    name: 'Ada',
    adapter: 'claude-cli',
    workspacePath: PROJECT,
    permissionProfile: 'read_only',
  });
});
afterEach(() => {
  manager.dispose();
  db.close();
});

describe('the name on the chat line', () => {
  it('stays the one the session started with after a rename, also after a restart', async () => {
    await claudeTurn('s-1');
    patch({ name: 'Grace' });
    expect(manager.get(id)!.config.name).toBe('Grace');
    expect(line()).toBe('Claude Code session “Ada” in Projects/app');
    await claudeTurn('s-1'); // the same session goes on
    expect(line()).toContain('“Ada”');
    manager.dispose();
    manager = make();
    expect(line()).toContain('“Ada”');
  });

  it('a new session carries the new name', async () => {
    await claudeTurn('s-1');
    patch({ name: 'Grace' });
    expect(manager.newSession(id).ok).toBe(true);
    await claudeTurn('s-2');
    // and Claude Code was told the new one
    const args = fake.calls.at(-1)!.args;
    expect(args[args.indexOf('--name') + 1]).toBe('Grace');
    expect(line()).toContain('“Grace”');
  });

  it('a session from before Crew remembered names keeps the name it had', () => {
    setSessionId(db, id, 'old-1');
    patch({ name: 'Grace' });
    expect(manager.get(id)!.chatSession?.name).toBe('Ada');
  });
});

describe('moving to another tool', () => {
  it('Claude Code to Codex: the old session is named with the command that opens it, and Codex gives its exact id', async () => {
    await claudeTurn('s-1');
    patch({ adapter: 'codex-cli', permissionProfile: 'read_only' });
    let home = chatHome(manager.get(id)!)!;
    expect(home.earlier?.text).toBe('Before this: Claude Code session “Ada” in Projects/app');
    expect(home.earlier?.resume).toMatch(/claude --resume s-1$/);
    expect(home.resume).toBeNull(); // no Codex session yet
    await codexTurn('t-9');
    home = chatHome(manager.get(id)!)!;
    expect(home.resume).toMatch(/codex resume t-9$/);
    expect(home.earlier?.resume).toMatch(/claude --resume s-1$/);
    // and back again: now the Codex one is the one before
    patch({ adapter: 'claude-cli' });
    home = chatHome(manager.get(id)!)!;
    expect(home.earlier?.text).toBe('Before this: Codex session in Projects/app');
    expect(home.earlier?.resume).toMatch(/codex resume t-9$/);
  });

  it('an agent that never spoke leaves nothing behind; a rename alone says nothing about another session', async () => {
    patch({ adapter: 'codex-cli', permissionProfile: 'read_only' });
    expect(manager.get(id)!.chatSession).toBeUndefined();
    patch({ name: 'Grace' });
    expect(manager.get(id)!.chatSession).toBeUndefined();
  });

  it('removing the agent forgets what was remembered', async () => {
    await claudeTurn('s-1');
    patch({ adapter: 'codex-cli', permissionProfile: 'read_only' });
    expect(getSetting(db, `session_before:${id}`)).not.toBeNull();
    manager.removeAgent(id);
    expect(getSetting(db, `session_before:${id}`)).toBeNull();
  });
});
