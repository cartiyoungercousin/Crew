import { describe, expect, it } from 'vitest';
import type { AgentConfig, PermissionProfile } from '@shared/agent';
import type { RawAgentEvent } from '@shared/events';
import type { HookHandler } from '../../approvals/ApprovalServer';
import {
  ClaudeCodeCLIAdapter,
  type ApprovalSupport,
  type ClaudeCliAdapterOptions,
} from './ClaudeCodeCLIAdapter';
import { createFakeSpawn, promptCalls } from './fakeCli';

const WS = 'C:\\Users\\me\\Crew Workspaces\\scout';
const config = (permissionProfile: PermissionProfile): AgentConfig => ({
  id: 'a1',
  name: 'Scout',
  role: 'Researcher',
  color: '#4f8cff',
  voice: null,
  voiceMuted: false,
  workspacePath: WS,
  model: 'haiku',
  adapter: 'claude-cli',
  permissionProfile,
});

const line = (o: unknown) => JSON.stringify(o) + '\n';
const initLine = () => line({ type: 'system', subtype: 'init', session_id: 'sess-1' });
const toolUse = (id: string, name: string, input: Record<string, unknown>) =>
  line({
    type: 'assistant',
    message: { id: 'msg_' + id, content: [{ type: 'tool_use', id, name, input }] },
    parent_tool_use_id: null,
  });
const toolResult = (id: string, content = 'ok', extra: Record<string, unknown> = {}) =>
  line({
    type: 'user',
    message: { content: [{ type: 'tool_result', tool_use_id: id, content, ...extra }] },
    parent_tool_use_id: null,
    ...(extra.task ? { tool_use_result: { task: extra.task } } : {}),
  });
const result = (extra: Record<string, unknown> = {}) =>
  line({
    type: 'result',
    subtype: 'success',
    is_error: false,
    usage: { input_tokens: 1, output_tokens: 2 },
    permission_denials: [],
    ...extra,
  });
const tick = () => new Promise((r) => setImmediate(r));

function setup(profile: PermissionProfile, extra: Partial<ClaudeCliAdapterOptions> = {}) {
  const { spawn, calls } = createFakeSpawn();
  const events: RawAgentEvent[] = [];
  const state = { session: null as string | null };
  const handlers = new Map<string, HookHandler>();
  const approvals: ApprovalSupport = {
    registerTurn: (agentId, _turnId, handler) => {
      handlers.set(agentId, handler);
      return () => void handlers.delete(agentId);
    },
    url: 'http://127.0.0.1:4242/hook',
    token: 'tok',
    hookCommand: 'hook',
    settingsDir: 'C:\\tmp',
    writeFile: () => {},
    removeFile: () => {},
    isAlwaysAllowed: () => false,
    addAlwaysAllow: () => {},
  };
  const adapter = new ClaudeCodeCLIAdapter(config(profile), (e) => events.push(e), {
    getCliPath: () => 'claude',
    getSessionId: () => state.session,
    onSessionId: (id) => void (state.session = id),
    clearSessionId: () => void (state.session = null),
    spawn,
    killTree: () => {},
    ensureDir: () => {},
    approvals,
    ...extra,
  });
  const of = <T extends RawAgentEvent['type']>(type: T) =>
    events.filter((e) => e.type === type).map((e) => e.payload) as unknown[];
  return {
    adapter,
    events,
    calls,
    state,
    of,
    child: () => calls.at(-1)!.child,
    hook: (tool: string, input: Record<string, unknown>, id: string) =>
      handlers.get('a1')!({
        hookInput: { tool_name: tool, tool_input: input, tool_use_id: id },
        signal: new AbortController().signal,
      }),
  };
}

// Run a whole turn: send, let the child say `output`, close it.
async function turn(ctx: ReturnType<typeof setup>, turnId: string, output: string) {
  ctx.adapter.send({ turnId, text: 'go' });
  ctx.child().say(output);
  await tick();
}

describe('the task list across turns (TaskCreate / TaskUpdate)', () => {
  const create = (id: string, subject: string) => toolUse(id, 'TaskCreate', { subject });

  it('a resumed session can update tasks created in an earlier turn', async () => {
    const ctx = setup('read_only');
    await turn(
      ctx,
      't1',
      initLine() +
        create('c1', 'Write it') +
        toolResult('c1', 'Task #1 created', { task: { id: '1' } }) +
        result(),
    );
    expect(ctx.state.session).toBe('sess-1');
    await turn(
      ctx,
      't2',
      initLine() + toolUse('u1', 'TaskUpdate', { taskId: '1', status: 'completed' }) + result(),
    );
    const lists = ctx.of('todos_update') as { todos: { content: string; status: string }[] }[];
    expect(lists.map((l) => l.todos.map((t) => t.status))).toEqual([['pending'], ['completed']]);
  });

  it('a new session starts with an empty list (an old id finds nothing)', async () => {
    const ctx = setup('read_only');
    await turn(
      ctx,
      't1',
      initLine() +
        create('c1', 'Write it') +
        toolResult('c1', 'Task #1 created', { task: { id: '1' } }) +
        result(),
    );
    ctx.state.session = null; // "New session" in Agent settings
    await turn(
      ctx,
      't2',
      initLine() + toolUse('u1', 'TaskUpdate', { taskId: '1', status: 'completed' }) + result(),
    );
    expect(ctx.of('todos_update')).toHaveLength(1);
  });
});

describe('the context window across turns', () => {
  const message = (id: string) =>
    line({
      type: 'assistant',
      message: { id, content: [{ type: 'text', text: 'x' }], usage: { input_tokens: 100 } },
      parent_tool_use_id: null,
    });

  it('the next turn starts from the window the CLI reported (default 200,000 until then)', async () => {
    const ctx = setup('read_only');
    await turn(
      ctx,
      't1',
      message('m1') + result({ modelUsage: { m: { contextWindow: 1_000_000 } } }),
    );
    const first = ctx.of('context_usage') as { used: number; window: number }[];
    expect(first[0]).toEqual({ used: 100, window: 200_000 });
    expect(first.at(-1)).toEqual({ used: 100, window: 1_000_000 }); // corrected at the result
    await turn(ctx, 't2', message('m2'));
    expect((ctx.of('context_usage') as { window: number }[]).at(-1)?.window).toBe(1_000_000);
  });
});

describe('the owner’s test command (ask profile)', () => {
  it('uses the configured command, read when the turn starts', async () => {
    let configured = 'make check';
    const ctx = setup('ask', { getTestCommand: () => configured });
    ctx.adapter.send({ turnId: 't1', text: 'go' });
    ctx.child().say(initLine() + toolUse('b1', 'Bash', { command: 'make check' }));
    await tick();
    const pending = ctx.hook('Bash', { command: 'make check' }, 'b1');
    const request = ctx.events.find((e) => e.type === 'tool_request');
    expect(request).toBeDefined();
    ctx.adapter.approve(
      (request as { payload: { requestId: string } }).payload.requestId,
      'allow_once',
    );
    await pending;
    ctx.child().say(toolResult('b1', 'all good') + result());
    await tick();
    expect(ctx.of('test_result')).toEqual([
      { toolUseId: 'b1', command: 'make check', passed: true },
    ]);

    // A later change of the setting applies to the next turn
    configured = 'make verify';
    ctx.adapter.send({ turnId: 't2', text: 'again' });
    ctx.child().say(toolUse('b2', 'Bash', { command: 'npm test' }));
    await tick();
    const pending2 = ctx.hook('Bash', { command: 'npm test' }, 'b2');
    const request2 = ctx.events.filter((e) => e.type === 'tool_request').at(-1) as {
      payload: { requestId: string };
    };
    ctx.adapter.approve(request2.payload.requestId, 'allow_once');
    await pending2;
    ctx.child().say(toolResult('b2', 'ok') + result());
    await tick();
    expect(ctx.of('test_result')).toHaveLength(1); // "npm test" is not "make verify"
  });

  it('a test the owner denied is not reported as a failed test', async () => {
    const ctx = setup('ask');
    ctx.adapter.send({ turnId: 't1', text: 'go' });
    ctx.child().say(toolUse('b1', 'Bash', { command: 'npm test' }));
    await tick();
    const pending = ctx.hook('Bash', { command: 'npm test' }, 'b1');
    const request = ctx.events.find((e) => e.type === 'tool_request') as {
      payload: { requestId: string };
    };
    ctx.adapter.approve(request.payload.requestId, 'deny');
    await pending;
    ctx.child().say(toolResult('b1', 'denied', { is_error: true }) + result());
    await tick();
    expect(ctx.of('test_result')).toEqual([]);
  });

  it('TodoWrite needs no card (it only keeps notes) and is reported once allowed', async () => {
    const ctx = setup('ask');
    ctx.adapter.send({ turnId: 't1', text: 'go' });
    const input = { todos: [{ content: 'A', status: 'in_progress' }] };
    ctx.child().say(toolUse('t1', 'TodoWrite', input));
    await tick();
    expect(ctx.of('todos_update')).toEqual([]); // the hook has not decided yet
    await ctx.hook('TodoWrite', input, 't1');
    expect(ctx.of('todos_update')).toEqual([{ todos: [{ content: 'A', status: 'in_progress' }] }]);
  });
});

describe('a usage limit ends the turn and starts nothing', () => {
  it('shows a clear limit state, no raw error, and never spawns again', async () => {
    const ctx = setup('read_only');
    ctx.adapter.send({ turnId: 't1', text: 'go' });
    ctx.child().say(
      initLine() +
        line({
          type: 'rate_limit_event',
          rate_limit_info: { status: 'rejected', resetsAt: 1795428000, rateLimitType: 'five_hour' },
        }) +
        result({ is_error: true, api_error_status: 429, result: "You've hit your limit" }),
    );
    await tick();
    expect(ctx.of('usage_limit')).toEqual([
      { status: 'rejected', resetsAt: 1795428000000, limitType: 'five_hour' },
    ]);
    expect(ctx.of('error')).toEqual([]);
    expect(ctx.events.at(-1)).toMatchObject({ type: 'turn_end', payload: { reason: 'error' } });
    expect(ctx.adapter.running).toBe(false);

    await new Promise((r) => setTimeout(r, 30));
    expect(promptCalls(ctx.calls)).toHaveLength(1); // no retry, ever
  });
});
