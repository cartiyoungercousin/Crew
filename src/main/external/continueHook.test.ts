// Regression: "PreToolUse:Read hook error: Crew is not running a turn for this agent." after
// Continue in Crew.

import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runHook, type HttpReply } from '../../hook/crewHook';
import { ApprovalServer } from '../approvals/ApprovalServer';
import { AgentManager } from '../agents/AgentManager';
import { createFakeSpawn, type SpawnCall } from '../agents/cli/fakeCli';
import { UsageMeter } from '../agents/UsageMeter';
import { mintTicket } from '../agents/tickets';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import { getSessionId } from '../storage/agents';
import type { Db } from '../storage';

const ORIGINAL = 'f1736fd5-12b9-48e2-8db0-00608536a30c'; // the terminal session's id
const line = (o: unknown) => JSON.stringify(o) + '\n';
const tick = () => new Promise((r) => setTimeout(r, 15));

// node:http, the same way the bundled hook script posts.
function post(url: string, headers: Record<string, string>, body: string): Promise<HttpReply> {
  return new Promise((resolve, reject) => {
    const req = request(url, { method: 'POST', headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () =>
        resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }),
      );
    });
    req.on('error', reject);
    req.end(body);
  });
}

let base: string;
let work: string;
let db: Db;
let server: ApprovalServer;
let manager: AgentManager;
let fake: ReturnType<typeof createFakeSpawn>;
let agentId: string;

beforeEach(async () => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'crew-continue-hook-')));
  work = join(base, 'shop');
  mkdirSync(work, { recursive: true });
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  server = new ApprovalServer({ token: 'tok' });
  await server.start();
  fake = createFakeSpawn();
  manager = new AgentManager({
    db,
    meter: new UsageMeter(),
    workspaceRoot: join(base, 'ws'),
    onEvent: () => {},
    ensureWorkspace: () => {},
    cli: {
      getCliPath: () => 'claude',
      spawn: fake.spawn,
      killTree: () => {},
      approvals: {
        registerTurn: (a, t, h, o) => server.registerTurn(a, t, h, o),
        url: server.url,
        token: server.token,
        hookCommand: 'hook',
        settingsDir: base,
        writeFile: () => {},
        removeFile: () => {},
      },
    },
    newTurnId: (() => {
      let n = 0;
      return () => `turn-${++n}`;
    })(),
  });
  const made = manager.createResumedAgent(
    {
      name: 'Checkout rewrite',
      role: 'Continued session',
      color: '#4f8cff',
      voice: null,
      adapter: 'claude-cli',
      model: null,
      permissionProfile: 'ask',
      workspacePath: work,
    },
    { sessionId: ORIGINAL, history: [] },
  );
  if (!made.ok) throw new Error(made.error);
  agentId = made.agent.config.id;
});

afterEach(async () => {
  manager.dispose();
  await server.close();
  db.close();
  rmSync(base, { recursive: true, force: true });
});

function ownerSends(): SpawnCall {
  const result = manager.startTurn(agentId, 'carry on', mintTicket('test'));
  expect(result.ok).toBe(true);
  const call = fake.calls.at(-1)!;
  expect(call.args[call.args.indexOf('--resume') + 1]).toBe(ORIGINAL);
  return call;
}

async function cliRunsHook(
  call: SpawnCall,
  hookInput: Record<string, unknown>,
  env: Record<string, string | undefined> = call.options.env ?? {},
): Promise<string[]> {
  const out: string[] = [];
  await runHook({
    env,
    readStdin: async () => JSON.stringify(hookInput),
    post,
    write: (text) => out.push(text),
  });
  return out;
}

const decision = (out: string[]) =>
  (
    JSON.parse(out[0]!) as {
      hookSpecificOutput: { permissionDecision: string; permissionDecisionReason: string };
    }
  ).hookSpecificOutput;

const readCall = (session: string) => ({
  session_id: session,
  hook_event_name: 'PreToolUse',
  tool_name: 'Read',
  tool_use_id: 'toolu_read1',
  tool_input: { file_path: join(work, 'cart.ts') },
});

describe('a continued session’s turn goes through the hook like any Crew agent’s turn', () => {
  it('lets a Read inside the folder through with no error (the call carries the ORIGINAL session id)', async () => {
    const call = ownerSends();
    expect(call.options.env).toMatchObject({ CREW_AGENT_ID: agentId, CREW_TURN_ID: 'turn-1' });
    call.child.say(
      line({ type: 'system', subtype: 'init', session_id: ORIGINAL, cwd: work, tools: ['Read'] }),
    );
    const out = await cliRunsHook(call, readCall(ORIGINAL));
    expect(out).toHaveLength(1);
    expect(decision(out).permissionDecision).toBe('allow');
    expect(JSON.stringify(out)).not.toMatch(/not running a turn/i);
  });

  it('still maps to the running turn when the CLI reports a NEW session id and the hook names the original', async () => {
    const call = ownerSends();
    call.child.say(line({ type: 'system', subtype: 'init', session_id: 'forked-session-2' }));
    await tick();
    expect(getSessionId(db, agentId)).toBe('forked-session-2'); // the saved id moved on
    expect(decision(await cliRunsHook(call, readCall(ORIGINAL))).permissionDecision).toBe('allow');
    expect(decision(await cliRunsHook(call, readCall('forked-session-2'))).permissionDecision).toBe(
      'allow',
    );
  });

  it('maps by the session even when the hook carries the wrong agent and turn id (the original failure)', async () => {
    const call = ownerSends();
    const wrong = {
      ...call.options.env,
      CREW_AGENT_ID: 'not-this-agent',
      CREW_TURN_ID: 'turn-404',
    };
    const out = await cliRunsHook(call, readCall(ORIGINAL), wrong);
    expect(decision(out).permissionDecision).toBe('allow');
  });

  it('shows an approval card for a Write and runs it only after the owner answers', async () => {
    const call = ownerSends();
    const write = {
      session_id: ORIGINAL,
      hook_event_name: 'PreToolUse',
      tool_name: 'Write',
      tool_use_id: 'toolu_write1',
      tool_input: { file_path: join(work, 'notes.md'), content: 'hi' },
    };
    const pending = cliRunsHook(call, write);
    await tick();
    const request = manager.get(agentId)!.pendingApprovals[0];
    expect(request).toMatchObject({ tool: 'Write' });
    manager.answerApproval(agentId, request!.requestId, 'allow_once');
    const out = await pending;
    expect(decision(out).permissionDecision).toBe('allow');
    expect(manager.get(agentId)!.pendingApprovals).toHaveLength(0);
  });

  it('a stray call that is not one of Crew’s running turns fails open quietly: nothing printed, nothing allowed, no card', async () => {
    const call = ownerSends();
    const stray = {
      ...call.options.env,
      CREW_AGENT_ID: 'some-agent-crew-never-ran',
      CREW_TURN_ID: 'x',
    };
    const out = await cliRunsHook(call, readCall('a-session-crew-does-not-run'), stray);
    expect(out).toEqual([]); // no hook output at all, so no red error in the chat
    expect(manager.get(agentId)!.pendingApprovals).toHaveLength(0);
  });

  it('after the turn ends the same call is no longer Crew’s to answer, and still allows nothing', async () => {
    const call = ownerSends();
    call.child.say(line({ type: 'result', subtype: 'success', is_error: false, usage: {} }));
    await tick();
    expect(manager.get(agentId)!.busy).toBe(false);
    const out = await cliRunsHook(call, readCall(ORIGINAL));
    expect(out.every((o) => !o.includes('"allow"'))).toBe(true);
    expect(JSON.stringify(out)).not.toMatch(/not running a turn/i);
  });
});

describe('a session continued from one that is open elsewhere starts as a copy', () => {
  const input = {
    name: 'Copy of a session',
    role: 'Continued session',
    color: '#ff8c4f',
    voice: null,
    adapter: 'claude-cli',
    model: null,
    permissionProfile: 'ask',
    workspacePath: '',
  };

  it('the first turn adds --fork-session (a new session id), later turns resume the copy plainly', async () => {
    const made = manager.createResumedAgent(
      { ...input, workspacePath: work },
      { sessionId: 'open-elsewhere', history: [], fork: true },
    );
    if (!made.ok) throw new Error(made.error);
    const id = made.agent.config.id;
    manager.startTurn(id, 'carry on', mintTicket('test'));
    const first = fake.calls.at(-1)!;
    const at = first.args.indexOf('--resume');
    expect(first.args.slice(at, at + 3)).toEqual(['--resume', 'open-elsewhere', '--fork-session']);
    // the CLI reports the copy's own id; the original is never written to again
    first.child.say(line({ type: 'system', subtype: 'init', session_id: 'the-copy' }));
    first.child.say(line({ type: 'result', subtype: 'success', is_error: false, usage: {} }));
    await tick();
    expect(getSessionId(db, id)).toBe('the-copy');
    manager.startTurn(id, 'and again', mintTicket('test'));
    const second = fake.calls.at(-1)!;
    expect(second.args).not.toContain('--fork-session');
    expect(second.args[second.args.indexOf('--resume') + 1]).toBe('the-copy');
  });

  it('a session continued in place is never forked', () => {
    const call = ownerSends();
    expect(call.args).not.toContain('--fork-session');
  });
});
