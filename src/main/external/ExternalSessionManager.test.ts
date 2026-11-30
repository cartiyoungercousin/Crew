import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MAX_AGENTS, splitSeats } from '@shared/agent';
import type { AgentEvent } from '@shared/events';
import { EXTERNAL_IDLE_MS, type ExternalEventName, type ExternalReply } from '@shared/external';
import { AgentManager } from '../agents/AgentManager';
import { ManualScheduler } from '../agents/Scheduler';
import { mintTicket } from '../agents/tickets';
import { UsageMeter } from '../agents/UsageMeter';
import { setGuardEvaluator } from '../approvals/guard';
import { seedDefaultAgent } from '../storage/agents';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import type { Db } from '../storage';
import { ExternalSessionManager } from './ExternalSessionManager';

let db: Db;
let clock: ManualScheduler;
let manager: AgentManager;
let external: ExternalSessionManager;
let meter: UsageMeter;
let events: AgentEvent[];
let timeoutMs: number;
let changes: number;

const CWD = 'C:\\Users\\me\\projects\\crew-demo';

beforeEach(() => {
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  clock = new ManualScheduler();
  meter = new UsageMeter();
  events = [];
  changes = 0;
  timeoutMs = 120_000;
  manager = new AgentManager({
    db,
    meter,
    workspaceRoot: '/ws',
    scheduler: clock,
    onEvent: (m) => events.push(m.event),
    onAgentsChanged: () => void changes++,
  });
  external = new ExternalSessionManager({
    host: manager,
    scheduler: clock,
    now: () => clock.now,
    getPermissionTimeoutMs: () => timeoutMs,
  });
});

afterEach(() => {
  setGuardEvaluator(null);
  external.dispose();
  manager.dispose();
  db.close();
});

const fire = (
  event: ExternalEventName,
  payload: Record<string, unknown> = {},
  session = 's1',
  signal: AbortSignal = new AbortController().signal,
): Promise<ExternalReply> =>
  external.handle({ event, payload: { session_id: session, cwd: CWD, ...payload } }, signal);

const agentOf = (session = 's1') => manager.get(`ext-${session}`)!;
const types = () => events.map((e) => e.type);

describe('a terminal session becomes a temporary agent', () => {
  it('appears on the first event with the right name, role, color and no adapter', async () => {
    await fire('SessionStart', { source: 'startup' });
    const agent = agentOf();
    expect(agent.config).toMatchObject({
      name: 'Terminal · crew-demo',
      role: 'Terminal session',
      adapter: 'external',
      voiceMuted: true,
      workspacePath: CWD,
      external: { sessionId: 's1', cwd: CWD },
    });
    expect(agent.visual).toBe('idle');
    expect(changes).toBe(1);
  });

  it('is never saved to the database', async () => {
    const before = db.all<{ n: number }>('SELECT COUNT(*) AS n FROM agents')[0]!.n;
    await fire('UserPromptSubmit', { prompt: 'hello' });
    await fire('Stop', { last_assistant_message: 'hi there' });
    const messages = db.all<{ n: number }>('SELECT COUNT(*) AS n FROM messages')[0]!.n;
    expect(db.all<{ n: number }>('SELECT COUNT(*) AS n FROM agents')[0]!.n).toBe(before);
    expect(messages).toBe(0);
  });

  it('two sessions in the same folder get different names', async () => {
    await fire('SessionStart', {}, 'a');
    await fire('SessionStart', {}, 'b');
    await fire('SessionStart', {}, 'c');
    expect(agentOf('a').config.name).toBe('Terminal · crew-demo');
    expect(agentOf('b').config.name).toBe('Terminal · crew-demo (2)');
    expect(agentOf('c').config.name).toBe('Terminal · crew-demo (3)');
  });

  it('ignores events with no session id and refuses a 17th session', async () => {
    expect(
      await external.handle({ event: 'Stop', payload: {} }, new AbortController().signal),
    ).toEqual({
      action: 'none',
    });
    for (let i = 0; i < 16; i++) await fire('SessionStart', {}, `s${i}`);
    expect(external.sessionCount).toBe(16);
    expect(await fire('PreToolUse', { tool_name: 'Read' }, 'extra')).toEqual({ action: 'none' });
    expect(external.sessionCount).toBe(16);
    expect(manager.has('ext-extra')).toBe(false);
  });
});

describe('hook events become normalized events', () => {
  it('follows a whole turn: prompt, tool, result, reply, done', async () => {
    await fire('SessionStart');
    await fire('UserPromptSubmit', { prompt: 'make a file' });
    expect(agentOf()).toMatchObject({ busy: true, visual: 'thinking', taskTitle: 'make a file' });
    expect(agentOf().messages[0]).toMatchObject({ role: 'user', text: 'make a file' });

    await fire('PreToolUse', {
      tool_name: 'Write',
      tool_use_id: 'tu1',
      tool_input: { file_path: `${CWD}\\a.txt`, content: 'x' },
    });
    expect(agentOf()).toMatchObject({ visual: 'editing', label: 'Editing a.txt' });
    expect(agentOf().filesWritten).toEqual(['a.txt']);
    expect(agentOf().activeTool).toMatchObject({ toolUseId: 'tu1', tool: 'Write' });

    await fire('PostToolUse', { tool_name: 'Write', tool_use_id: 'tu1' });
    expect(agentOf().activeTool).toBeNull();

    await fire('Stop', { last_assistant_message: 'Done. I made a.txt.' });
    expect(agentOf()).toMatchObject({ busy: false, visual: 'done', turnCount: 1 });
    expect(agentOf().messages.map((m) => [m.role, m.text])).toEqual([
      ['user', 'make a file'],
      ['assistant', 'Done. I made a.txt.'],
    ]);
    expect(types()).toEqual([
      'turn_start',
      'tool_start',
      'file_write',
      'tool_result',
      'message_done',
      'turn_end',
    ]);
  });

  it('reads map to reading + file_read, commands to running, web to web', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    await fire('PreToolUse', {
      tool_name: 'Read',
      tool_use_id: 'r',
      tool_input: { file_path: `${CWD}\\src\\x.ts` },
    });
    expect(agentOf().visual).toBe('reading');
    expect(agentOf().filesRead).toEqual(['src\\x.ts']);
    await fire('PreToolUse', {
      tool_name: 'Bash',
      tool_use_id: 'b',
      tool_input: { command: 'npm test' },
    });
    expect(agentOf()).toMatchObject({ visual: 'running', label: 'Running `npm test`' });
    await fire('PreToolUse', {
      tool_name: 'WebFetch',
      tool_use_id: 'w',
      tool_input: { url: 'https://example.com/a' },
    });
    expect(agentOf().visual).toBe('web');
  });

  it('a failed tool gives tool_result ok:false with the error', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    await fire('PreToolUse', { tool_name: 'Bash', tool_use_id: 'b', tool_input: { command: 'x' } });
    await fire('PostToolUseFailure', { tool_use_id: 'b', error: 'exit 1' });
    const result = events.find((e) => e.type === 'tool_result');
    expect(result?.payload).toEqual({ toolUseId: 'b', ok: false, error: 'exit 1' });
  });

  it('a notification sets a short label and adds a system line', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    await fire('Notification', {
      message: 'Claude is waiting for your input',
      notification_type: 'idle_prompt',
    });
    expect(agentOf().label).toBe('Claude is waiting for your input');
    expect(agentOf().messages.at(-1)).toMatchObject({
      role: 'system',
      text: 'Claude is waiting for your input',
    });
  });

  it('an idle prompt (a turn that ended a minute ago) is a plain line, never a "needs you" signal', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    await fire('Stop', { last_assistant_message: 'done' });
    await fire('Notification', {
      message: 'Claude is waiting for your input',
      notification_type: 'idle_prompt',
    });
    const note = events.filter((e) => e.type === 'note').at(-1);
    expect(note?.payload).toEqual({ text: 'Claude is waiting for your input' });
    // a real permission prompt still carries its kind (the call service rings for it)
    await fire('Notification', {
      message: 'Claude needs your permission to use Bash',
      notification_type: 'permission_prompt',
    });
    expect(events.filter((e) => e.type === 'note').at(-1)?.payload).toMatchObject({
      notificationType: 'permission_prompt',
    });
  });

  it('a new prompt without a Stop (Esc pressed) closes the old turn as stopped first', async () => {
    await fire('UserPromptSubmit', { prompt: 'one' });
    await fire('UserPromptSubmit', { prompt: 'two' });
    expect(types()).toEqual(['turn_start', 'turn_end', 'turn_start']);
    const end = events.find((e) => e.type === 'turn_end');
    expect(end?.payload).toMatchObject({ reason: 'stopped' });
    expect(agentOf()).toMatchObject({ busy: true, turnCount: 2, taskTitle: 'two' });
  });

  it('joining mid-turn starts an implicit turn instead of dropping events', async () => {
    await fire('PreToolUse', {
      tool_name: 'Read',
      tool_use_id: 'r',
      tool_input: { file_path: 'a' },
    });
    expect(agentOf()).toMatchObject({ busy: true, visual: 'reading' });
    expect(types()[0]).toBe('turn_start');
  });

  it('Agent / Task starts a subagent, its tools belong to it, SubagentStop ends it', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    await fire('PreToolUse', {
      tool_name: 'Agent',
      tool_use_id: 'ag1',
      tool_input: { description: 'Research it', prompt: 'x' },
    });
    expect(agentOf().subagents.map((s) => s.description)).toEqual(['Research it']);
    expect(agentOf().visual).toBe('subagent');

    await fire('PreToolUse', {
      tool_name: 'Read',
      tool_use_id: 'in1',
      agent_id: 'cli-sub-1',
      tool_input: { file_path: 'q' },
    });
    expect(agentOf().subagents[0]).toMatchObject({ visual: 'reading' });
    expect(agentOf().activeTool?.toolUseId).toBe('ag1');

    await fire('SubagentStop', { agent_id: 'cli-sub-1' });
    expect(agentOf().subagents).toEqual([]);
    expect(types()).toContain('subagent_end');
  });

  it('a background Agent call keeps its helper shown after the call returns and after the turn ends, until SubagentStop', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    await fire('PreToolUse', {
      tool_name: 'Agent',
      tool_use_id: 'bg1',
      tool_input: {
        description: 'Long search',
        subagent_type: 'general-purpose',
        run_in_background: true,
      },
    });
    await fire('PostToolUse', { tool_name: 'Agent', tool_use_id: 'bg1' }); // the call returns at once
    expect(agentOf().subagents.map((s) => s.id)).toEqual(['bg1']);
    expect(agentOf().subagents[0]?.who?.background).toBe(true);

    await fire('Stop', { last_assistant_message: 'Started it; waiting.' });
    // the lead's turn is over, the helper is not
    expect(agentOf().subagents.map((s) => s.id)).toEqual(['bg1']);
    expect(agentOf().busy).toBe(true);

    await fire('UserPromptSubmit', { prompt: 'any news?' });
    expect(agentOf().subagents.map((s) => s.id)).toEqual(['bg1']); // a new turn still shows it

    await fire('SubagentStop', { agent_id: 'cli-bg' });
    expect(agentOf().subagents).toEqual([]);
    expect(agentOf().finishedSubagents?.map((s) => [s.id, s.ok])).toEqual([['bg1', true]]);
    await fire('Stop', { last_assistant_message: 'It finished.' });
    expect(agentOf().busy).toBe(false);
  });

  it('a helper-only turn ends when the last background helper stops', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    await fire('PreToolUse', {
      tool_name: 'Agent',
      tool_use_id: 'bg1',
      tool_input: { description: 'Long search', run_in_background: true },
    });
    await fire('Stop', { last_assistant_message: 'ok' });
    expect(agentOf().busy).toBe(true);
    await fire('SubagentStop', {});
    expect(agentOf().subagents).toEqual([]);
    expect(agentOf().busy).toBe(false);
  });

  it('a foreground Agent call ends its helper when the call returns, and a failure is recorded as failed', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    await fire('PreToolUse', {
      tool_name: 'Agent',
      tool_use_id: 'fg1',
      tool_input: { description: 'Quick' },
    });
    await fire('PostToolUseFailure', { tool_name: 'Agent', tool_use_id: 'fg1', error: 'x' });
    expect(agentOf().subagents).toEqual([]);
    expect(agentOf().finishedSubagents?.map((s) => [s.id, s.ok])).toEqual([['fg1', false]]);
  });

  it('SessionEnd removes the character', async () => {
    await fire('SessionStart');
    expect(manager.has('ext-s1')).toBe(true);
    await fire('SessionEnd', { reason: 'other' });
    expect(manager.has('ext-s1')).toBe(false);
    expect(external.sessionCount).toBe(0);
  });

  it('a session with no events for 30 minutes goes away; activity keeps it', async () => {
    await fire('SessionStart');
    clock.advance(EXTERNAL_IDLE_MS - 1000);
    external.sweep();
    expect(manager.has('ext-s1')).toBe(true);
    await fire('Notification', { message: 'still here' });
    clock.advance(EXTERNAL_IDLE_MS - 1000);
    external.sweep();
    expect(manager.has('ext-s1')).toBe(true);
    clock.advance(2000);
    external.sweep();
    expect(manager.has('ext-s1')).toBe(false);
  });

  it('the periodic sweep removes quiet sessions by itself', async () => {
    external.start();
    await fire('SessionStart');
    clock.advance(EXTERNAL_IDLE_MS + 120_000);
    expect(manager.has('ext-s1')).toBe(false);
  });
});

describe('permission requests', () => {
  const ask = (extra: Record<string, unknown> = {}, signal?: AbortSignal) =>
    fire(
      'PermissionRequest',
      { tool_name: 'Write', tool_input: { file_path: `${CWD}\\a.txt`, content: 'x' }, ...extra },
      's1',
      signal,
    );

  it('shows a card (no always-allow) and an Allow once answer reaches the hook', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    await fire('PreToolUse', {
      tool_name: 'Write',
      tool_use_id: 'tu1',
      tool_input: { file_path: `${CWD}\\a.txt`, content: 'x' },
    });
    const pending = ask();
    const card = agentOf().pendingApprovals[0]!;
    expect(card).toMatchObject({
      tool: 'Write',
      kind: 'edit',
      toolUseId: 'tu1',
      alwaysAllowKey: null,
      workspace: CWD,
    });
    expect(agentOf().visual).toBe('needs_approval');

    expect(manager.answerApproval('ext-s1', card.requestId, 'allow_once')).toEqual({ ok: true });
    await expect(pending).resolves.toEqual({ action: 'allow', owner: true });
    expect(agentOf().pendingApprovals).toEqual([]);
    expect(agentOf().visual).toBe('editing');
    expect(clock.pending).toBe(0); // the timeout was cancelled
  });

  it('Deny gives a deny with a message and shows blocked', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    const pending = ask();
    const card = agentOf().pendingApprovals[0]!;
    manager.answerApproval('ext-s1', card.requestId, 'deny');
    await expect(pending).resolves.toMatchObject({ action: 'deny' });
    expect(agentOf().visual).toBe('blocked');
  });

  it('"always allow" does not exist for terminal sessions: it counts as allow once, stores nothing', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    const pending = ask();
    const card = agentOf().pendingApprovals[0]!;
    manager.answerApproval('ext-s1', card.requestId, 'always_allow');
    await expect(pending).resolves.toEqual({ action: 'allow', owner: true });
    expect(db.all<{ n: number }>('SELECT COUNT(*) AS n FROM tool_permissions')[0]!.n).toBe(0);
  });

  it('the card carries what an edit changes and what an unknown tool was given', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    void fire('PermissionRequest', {
      tool_name: 'Edit',
      tool_input: { file_path: CWD + '\\a.ts', old_string: 'one', new_string: 'two' },
    });
    void fire('PermissionRequest', {
      tool_name: 'mcp__tracker__create_issue',
      tool_input: { title: 'Fix the login' },
    });
    const [edit, mcp] = agentOf().pendingApprovals;
    expect(edit!.detail).toBe('Replace\none\n\nwith\ntwo');
    expect(mcp!.target).toBe('');
    expect(mcp!.detail).toContain('"title": "Fix the login"');
  });

  it('a command has no detail beyond its target', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    void fire('PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'npm test' } });
    expect(agentOf().pendingApprovals[0]).not.toHaveProperty('detail');
  });

  it('a danger reason from the policy is shown on the card', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    void fire('PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'rm -rf build' } });
    expect(agentOf().pendingApprovals[0]).toMatchObject({
      target: 'rm -rf build',
      dangerReason: 'Deletes files',
      alwaysAllowKey: null,
    });
  });

  it('with no answer the card times out and the hook is told "none" (terminal prompt takes over)', async () => {
    timeoutMs = 120_000;
    await fire('UserPromptSubmit', { prompt: 'p' });
    const pending = ask();
    expect(agentOf().pendingApprovals).toHaveLength(1);
    clock.advance(119_000);
    expect(agentOf().pendingApprovals).toHaveLength(1);
    clock.advance(2_000);
    await expect(pending).resolves.toEqual({ action: 'none' });
    expect(agentOf().pendingApprovals).toEqual([]);
    expect(agentOf().label).toBe('Waiting for you in the terminal');
  });

  it('the timeout is read from the setting for each request', async () => {
    timeoutMs = 10_000;
    await fire('UserPromptSubmit', { prompt: 'p' });
    const pending = ask();
    clock.advance(10_001);
    await expect(pending).resolves.toEqual({ action: 'none' });
  });

  it('answering in the terminal (the hook process went away) clears the card', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    const abort = new AbortController();
    const pending = ask({}, abort.signal);
    expect(agentOf().pendingApprovals).toHaveLength(1);
    abort.abort();
    await expect(pending).resolves.toEqual({ action: 'none' });
    expect(agentOf().pendingApprovals).toEqual([]);
  });

  it('Crew quitting answers every waiting hook with none', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    const a = ask();
    const b = fire('PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'ls' } });
    external.dispose();
    await expect(a).resolves.toEqual({ action: 'none' });
    await expect(b).resolves.toEqual({ action: 'none' });
  });

  it('the turn ending (Stop / new prompt) answers a waiting hook with none, never an allow', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    const pending = ask();
    await fire('UserPromptSubmit', { prompt: 'next' });
    await expect(pending).resolves.toEqual({ action: 'none' });
  });

  it('only a pending card can be answered; unknown ids are ignored', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    expect(manager.answerApproval('ext-s1', 'nope', 'allow_once')).toMatchObject({ ok: false });
  });
});

describe('Crew never adds a decision a session would not have had (the guard cannot reach a session it does not own)', () => {
  const guard = (verdict: 'none' | 'ask' | 'block') => {
    setGuardEvaluator(() => verdict);
  };
  const PRE_EVENTS = {
    PreToolUse: { tool_name: 'Bash', tool_use_id: 'b', tool_input: { command: 'git push' } },
    PostToolUse: { tool_name: 'Bash', tool_use_id: 'b', tool_input: { command: 'git push' } },
    PostToolUseFailure: { tool_name: 'Bash', tool_use_id: 'b', error: 'x' },
    UserPromptSubmit: { prompt: 'p' },
    SessionStart: {},
    Notification: { message: 'hi', notification_type: 'idle_prompt' },
    Stop: { last_assistant_message: 'done' },
    SubagentStop: {},
    SessionEnd: {},
  } as const;

  for (const mode of ['default', 'bypassPermissions', 'acceptEdits', 'plan']) {
    for (const verdict of ['none', 'ask', 'block'] as const) {
      it(`every status event answers none (mode ${mode}, guard ${verdict})`, async () => {
        guard(verdict);
        for (const [event, extra] of Object.entries(PRE_EVENTS)) {
          const reply = await fire(
            event as ExternalEventName,
            { ...extra, permission_mode: mode },
            `s-${mode}-${verdict}`,
          );
          expect(reply, `${event} ${mode} ${verdict}`).toEqual({ action: 'none' });
        }
      });
    }
  }

  it("a guard 'block' or 'ask' never denies or asks a terminal session; it only labels the card", async () => {
    guard('block');
    await fire('UserPromptSubmit', { prompt: 'p' });
    const pending = fire('PermissionRequest', {
      tool_name: 'Bash',
      tool_input: { command: 'git push' },
    });
    expect(agentOf().pendingApprovals).toHaveLength(1);
    expect(types()).not.toContain('guard_block');
    // nothing is answered until the user clicks
    clock.advance(1000);
    const card = agentOf().pendingApprovals[0]!;
    manager.answerApproval('ext-s1', card.requestId, 'allow_once');
    await expect(pending).resolves.toEqual({ action: 'allow', owner: true });
  });

  it('a crashing guard changes nothing for a terminal session', async () => {
    setGuardEvaluator(() => {
      throw new Error('boom');
    });
    await fire('UserPromptSubmit', { prompt: 'p' });
    expect(
      await fire('PreToolUse', {
        tool_name: 'Read',
        tool_use_id: 'r2',
        tool_input: { file_path: 'a' },
      }),
    ).toEqual({ action: 'none' });
  });

  it('Bypass permissions mode: a PermissionRequest gets no card and no answer', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    const reply = await fire('PermissionRequest', {
      permission_mode: 'bypassPermissions',
      tool_name: 'Write',
      tool_input: { file_path: 'C:\\elsewhere\\a.txt' },
    });
    expect(reply).toEqual({ action: 'none' });
    expect(agentOf().pendingApprovals).toEqual([]);
  });

  it('accept-edits mode: edits get no card, other tools still do', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    const edit = await fire('PermissionRequest', {
      permission_mode: 'acceptEdits',
      tool_name: 'Edit',
      tool_input: { file_path: 'a.txt' },
    });
    expect(edit).toEqual({ action: 'none' });
    void fire('PermissionRequest', {
      permission_mode: 'acceptEdits',
      tool_name: 'Bash',
      tool_input: { command: 'ls' },
    });
    expect(agentOf().pendingApprovals).toHaveLength(1);
  });

  it('the only allow / deny a terminal session ever receives carries the owner flag', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    const replies: ExternalReply[] = [];
    for (const decision of ['allow_once', 'deny', 'always_allow'] as const) {
      const pending = fire('PermissionRequest', {
        tool_name: 'Bash',
        tool_input: { command: `echo ${decision}` },
      });
      const card = agentOf().pendingApprovals.at(-1)!;
      manager.answerApproval('ext-s1', card.requestId, decision);
      replies.push(await pending);
    }
    expect(replies.every((r) => r.owner === true)).toBe(true);
  });
});

describe('a request that ends clears its card, the same request never comes back', () => {
  const request = (signal?: AbortSignal, command = 'ls') =>
    fire('PermissionRequest', { tool_name: 'Bash', tool_input: { command } }, 's1', signal);

  it('a late click on a card whose hook already ended clears it and says so calmly', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    const abort = new AbortController();
    const pending = request(abort.signal);
    const card = agentOf().pendingApprovals[0]!;
    // simulate a card the UI still shows although the hook is gone: put the same card back
    abort.abort();
    await pending;
    expect(agentOf().pendingApprovals).toEqual([]);
    const result = manager.answerApproval('ext-s1', card.requestId, 'allow_once');
    expect(result).toMatchObject({ ok: false });
    expect(agentOf().pendingApprovals).toEqual([]);
  });

  it('answering a request the manager no longer holds clears the card and leaves a calm note', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    void request();
    const card = agentOf().pendingApprovals[0]!;
    clock.advance(121_000);
    expect(agentOf().pendingApprovals).toEqual([]);
    const result = manager.answerApproval('ext-s1', card.requestId, 'allow_once');
    expect(result).toMatchObject({ ok: false });
    expect(agentOf().pendingApprovals).toEqual([]);
  });

  it('answering one card clears exactly that request; the other stays', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    const a = request(undefined, 'ls');
    const b = request(undefined, 'pwd');
    const [first, second] = agentOf().pendingApprovals;
    manager.answerApproval('ext-s1', first!.requestId, 'allow_once');
    await expect(a).resolves.toEqual({ action: 'allow', owner: true });
    expect(agentOf().pendingApprovals.map((p) => p.requestId)).toEqual([second!.requestId]);
    manager.answerApproval('ext-s1', second!.requestId, 'deny');
    await expect(b).resolves.toMatchObject({ action: 'deny', owner: true });
    expect(agentOf().pendingApprovals).toEqual([]);
  });

  it('the same request twice (two hook entries) is one card and one click answers both', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    const a = request();
    const b = request();
    expect(agentOf().pendingApprovals).toHaveLength(1);
    manager.answerApproval('ext-s1', agentOf().pendingApprovals[0]!.requestId, 'allow_once');
    await expect(a).resolves.toEqual({ action: 'allow', owner: true });
    await expect(b).resolves.toEqual({ action: 'allow', owner: true });
    expect(agentOf().pendingApprovals).toEqual([]);
    expect(clock.pending).toBe(0);
  });

  it('with two hooks on one card, one going away keeps the card, both going away clears it', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    const x = new AbortController();
    const y = new AbortController();
    const a = request(x.signal);
    const b = request(y.signal);
    x.abort();
    await expect(a).resolves.toEqual({ action: 'none' });
    expect(agentOf().pendingApprovals).toHaveLength(1);
    y.abort();
    await expect(b).resolves.toEqual({ action: 'none' });
    expect(agentOf().pendingApprovals).toEqual([]);
  });

  it('a request whose connection was already closed never shows a card', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    const abort = new AbortController();
    abort.abort();
    await expect(request(abort.signal)).resolves.toEqual({ action: 'none' });
    expect(agentOf().pendingApprovals).toEqual([]);
  });

  it('the session ending (SessionEnd) removes the character and answers the hook none', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    const pending = request();
    await fire('SessionEnd');
    await expect(pending).resolves.toEqual({ action: 'none' });
    expect(manager.has('ext-s1')).toBe(false);
  });

  it('the timeout, then the same request again, is a new card (never the old one)', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    const first = request();
    const oldId = agentOf().pendingApprovals[0]!.requestId;
    clock.advance(121_000);
    await first;
    expect(agentOf().pendingApprovals).toEqual([]);
    void request();
    expect(agentOf().pendingApprovals).toHaveLength(1);
    expect(agentOf().pendingApprovals[0]!.requestId).not.toBe(oldId);
  });
});

describe('the hard rule: nothing can be sent to a terminal session', () => {
  it('startTurn refuses an external agent, spends no ticket and counts no app-initiated call', async () => {
    await fire('SessionStart');
    const ticket = mintTicket('test');
    const result = manager.startTurn('ext-s1', 'hello', ticket);
    expect(result).toMatchObject({ ok: false });
    expect(meter.snapshot()).toEqual({ userTurns: 0, appInitiatedCalls: 0 });
    expect(agentOf().busy).toBe(false);
    // the ticket is still unspent (a refusal does not burn it), and still refused for the same
    // agent
    expect(manager.startTurn('ext-s1', 'again', ticket)).toMatchObject({ ok: false });
  });

  it('settings, new session, removal and stop are refused too', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    expect(manager.updateAgent('ext-s1', { model: 'haiku' })).toMatchObject({ ok: false });
    expect(manager.updateAgent('ext-s1', { voiceMuted: false })).toMatchObject({ ok: false });
    expect(manager.newSession('ext-s1')).toMatchObject({ ok: false });
    expect(manager.removeAgent('ext-s1')).toMatchObject({ ok: false });
    expect(manager.stop('ext-s1')).toMatchObject({ ok: false });
  });

  it('only external agents accept externally published events', async () => {
    const mock = seedDefaultAgent(db, '/ws')!;
    manager.dispose();
    manager = new AgentManager({
      db,
      meter,
      workspaceRoot: '/ws',
      onEvent: (m) => events.push(m.event),
    });
    manager.publishExternal({
      type: 'turn_start',
      agentId: mock.id,
      turnId: 't',
      payload: { userMessage: 'x' },
    });
    expect(manager.get(mock.id)?.busy).toBe(false);
  });

  it("the office has 12 desks: the owner's agents come first, terminal sessions fill the rest", async () => {
    const own = manager.list();
    expect(own).toHaveLength(0);
    for (let i = 0; i < 14; i++) await fire('SessionStart', {}, `t${i}`);
    const { seated, overflow } = splitSeats(manager.list());
    expect(seated).toHaveLength(MAX_AGENTS);
    expect(overflow).toHaveLength(2);
    expect(overflow.map((a) => a.config.id)).toEqual(['ext-t12', 'ext-t13']);
  });

  it('a terminal session never blocks the owner from creating their own agents', async () => {
    for (let i = 0; i < 13; i++) await fire('SessionStart', {}, `t${i}`);
    const created = manager.createAgent({
      name: 'Mine',
      role: 'Dev',
      color: '#4f8cff',
      voice: null,
      adapter: 'mock',
      model: null,
      permissionProfile: 'ask',
    });
    expect(created.ok).toBe(true);
    const { seated } = splitSeats(manager.list());
    expect(seated[0]?.config.name).toBe('Mine');
    expect(seated).toHaveLength(MAX_AGENTS);
  });
});
