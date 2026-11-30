import { beforeEach, describe, expect, it } from 'vitest';
import type { AgentConfig, PermissionProfile } from '@shared/agent';
import type { RawAgentEvent } from '@shared/events';
import { HOOK_ENV, type HookDecision } from '@shared/hook';
import { INSTRUCTIONS_ENV_URL } from '@shared/hook';
import type { HookHandler, TurnObservers } from '../../approvals/ApprovalServer';
import {
  ClaudeCodeCLIAdapter,
  type ApprovalSupport,
  type ClaudeCliAdapterOptions,
} from './ClaudeCodeCLIAdapter';
import { createFakeSpawn, promptCalls } from './fakeCli';

const WS = 'C:\\Users\\me\\Crew Workspaces\\scout';
const config = (permissionProfile: PermissionProfile = 'ask'): AgentConfig => ({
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
const toolUse = (id: string, name: string, input: Record<string, unknown>, parent?: string) =>
  line({
    type: 'assistant',
    message: {
      id: 'msg_' + id,
      role: 'assistant',
      content: [{ type: 'tool_use', id, name, input }],
    },
    ...(parent ? { parent_tool_use_id: parent } : {}),
  });
const toolResult = (id: string, isError = false) =>
  line({
    type: 'user',
    message: {
      content: [{ type: 'tool_result', tool_use_id: id, is_error: isError, content: 'x' }],
    },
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

interface Ctx {
  adapter: ClaudeCodeCLIAdapter;
  events: RawAgentEvent[];
  calls: ReturnType<typeof createFakeSpawn>['calls'];
  rules: Set<string>;
  files: Map<string, string>;
  removed: string[];
  handlers: Map<string, { turnId: string; handler: HookHandler; observers?: TurnObservers }>;
  // Simulate the InstructionsLoaded hook posting to the server (through the observer the adapter
  // registered).
  instructions: (hookInput: Record<string, unknown>) => void;
  // Simulate the hook script asking Crew about a tool call.
  hook: (
    tool: string,
    input: Record<string, unknown>,
    id: string,
    signal?: AbortSignal,
  ) => Promise<HookDecision>;
  types: () => string[];
  child: () => ReturnType<typeof createFakeSpawn>['calls'][number]['child'];
}

function setup(
  profile: PermissionProfile = 'ask',
  withApprovals = true,
  withInstructions = false,
  extra: Partial<ApprovalSupport> = {},
): Ctx {
  const { spawn, calls } = createFakeSpawn();
  const events: RawAgentEvent[] = [];
  const rules = new Set<string>();
  const files = new Map<string, string>();
  const removed: string[] = [];
  const handlers = new Map<
    string,
    { turnId: string; handler: HookHandler; observers?: TurnObservers }
  >();

  const approvals: ApprovalSupport = {
    ...(withInstructions
      ? {
          instructions: {
            command: 'C:/app/electron.exe "C:/app/out/main/hook/instructionsHook.js"',
            url: 'http://127.0.0.1:4242/instructions',
          },
        }
      : {}),
    registerTurn: (agentId, turnId, handler, observers) => {
      const entry = { turnId, handler, ...(observers ? { observers } : {}) };
      handlers.set(agentId, entry);
      return () => {
        if (handlers.get(agentId) === entry) handlers.delete(agentId);
      };
    },
    url: 'http://127.0.0.1:4242/hook',
    token: 'tok',
    hookCommand: 'C:/app/electron.exe "C:/app/out/main/hook/crewHook.js"',
    ...extra,
    settingsDir: 'C:\\tmp',
    writeFile: (path, text) => void files.set(path, text),
    removeFile: (path) => {
      removed.push(path);
      files.delete(path);
    },
    isAlwaysAllowed: (workspace, key) => workspace === WS && rules.has(key),
    addAlwaysAllow: (workspace, key) => {
      if (workspace === WS) rules.add(key);
    },
  };

  const options: ClaudeCliAdapterOptions = {
    getCliPath: () => 'claude',
    getSessionId: () => null,
    onSessionId: () => {},
    clearSessionId: () => {},
    spawn,
    killTree: () => {},
    ensureDir: () => {},
    ...(withApprovals ? { approvals } : {}),
  };
  const adapter = new ClaudeCodeCLIAdapter(config(profile), (e) => events.push(e), options);

  return {
    adapter,
    events,
    calls,
    rules,
    files,
    removed,
    handlers,
    instructions: (hookInput) => handlers.get('a1')?.observers?.instructionsLoaded?.(hookInput),
    hook: (tool, input, id, signal = new AbortController().signal) => {
      const entry = handlers.get('a1');
      if (!entry) return Promise.resolve({ decision: 'deny', reason: 'no turn' } as HookDecision);
      return entry.handler({
        hookInput: { tool_name: tool, tool_input: input, tool_use_id: id, session_id: 's' },
        signal,
      });
    },
    types: () => events.map((e) => e.type),
    child: () => calls.at(-1)!.child,
  };
}

const tick = () => new Promise((r) => setImmediate(r));
const ofType = <T extends RawAgentEvent['type']>(events: RawAgentEvent[], type: T) =>
  events.filter((e) => e.type === type) as Extract<RawAgentEvent, { type: T }>[];
const pendingRequest = (ctx: Ctx) => ofType(ctx.events, 'tool_request').at(-1)!;

let ctx: Ctx;
beforeEach(() => {
  ctx = setup();
});

describe('starting a turn in ask mode', () => {
  it('writes a per-run hook settings file and passes it with --settings', () => {
    ctx.adapter.send({ turnId: 't1', text: 'hi' });
    const call = ctx.calls[0]!;
    const index = call.args.indexOf('--settings');
    const path = call.args[index + 1]!;
    expect(path).toMatch(/crew-hook-a1-t1\.json$/);
    expect(call.args).toContain('default');
    expect(call.args).not.toContain('acceptEdits');
    expect(call.args).not.toContain('bypassPermissions');
    const settings = JSON.parse(ctx.files.get(path)!);
    expect(settings).toEqual({
      hooks: {
        PreToolUse: [
          {
            matcher: '*',
            hooks: [
              {
                type: 'command',
                command: 'C:/app/electron.exe "C:/app/out/main/hook/crewHook.js"',
                timeout: 86400,
                onFailure: 'block',
              },
            ],
          },
        ],
      },
    });
  });

  it('passes the connection details and Electron-as-Node in the child environment', () => {
    ctx.adapter.send({ turnId: 't1', text: 'hi' });
    const env = ctx.calls[0]!.options.env!;
    expect(env.ELECTRON_RUN_AS_NODE).toBe('1');
    expect(env[HOOK_ENV.url]).toBe('http://127.0.0.1:4242/hook');
    expect(env[HOOK_ENV.token]).toBe('tok');
    expect(env[HOOK_ENV.agentId]).toBe('a1');
    expect(env[HOOK_ENV.turnId]).toBe('t1');
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
  });

  it('does not put ELECTRON_RUN_AS_NODE in the CLI environment when the hook launcher sets it', () => {
    const prev = process.env.ELECTRON_RUN_AS_NODE;
    process.env.ELECTRON_RUN_AS_NODE = '1';
    try {
      const launched = setup('ask', true, false, { hookSetsRunAsNode: true });
      launched.adapter.send({ turnId: 't1', text: 'hi' });
      const env = launched.calls[0]!.options.env!;
      expect(env.ELECTRON_RUN_AS_NODE).toBeUndefined();
      expect(env[HOOK_ENV.token]).toBe('tok'); // the hook still gets its connection details
      // and a read-only agent never inherits it either
      const ro = setup('read_only');
      ro.adapter.send({ turnId: 't1', text: 'hi' });
      expect(ro.calls[0]!.options.env!.ELECTRON_RUN_AS_NODE).toBeUndefined();
    } finally {
      if (prev === undefined) delete process.env.ELECTRON_RUN_AS_NODE;
      else process.env.ELECTRON_RUN_AS_NODE = prev;
    }
  });

  it('read-only turns get no hook, no settings file and no extra environment', () => {
    const ro = setup('read_only');
    ro.adapter.send({ turnId: 't1', text: 'hi' });
    expect(ro.calls[0]!.args).not.toContain('--settings');
    expect(ro.files.size).toBe(0);
    expect(ro.handlers.size).toBe(0);
    expect(ro.calls[0]!.options.env!.ELECTRON_RUN_AS_NODE).toBeUndefined();
    expect(ro.calls[0]!.options.env![HOOK_ENV.token]).toBeUndefined();
    // and a tool_use in a read-only stream starts the tool right away, as before
    ro.child().say(toolUse('u1', 'Read', { file_path: WS + '\\a.txt' }));
    expect(ro.types()).toContain('tool_start');
  });

  it('refuses to run in ask mode when the approval service is missing (it never runs unchecked)', () => {
    const none = setup('ask', false);
    none.adapter.send({ turnId: 't1', text: 'hi' });
    expect(none.calls).toHaveLength(0);
    expect(none.types()).toEqual(['error', 'turn_end']);
    expect((ofType(none.events, 'error')[0]!.payload as { message: string }).message).toMatch(
      /approval service/,
    );
  });

  it('registers the turn with the approval server and unregisters it when the turn ends', async () => {
    ctx.adapter.send({ turnId: 't1', text: 'hi' });
    expect(ctx.handlers.get('a1')?.turnId).toBe('t1');
    ctx.child().say(result());
    await tick();
    expect(ctx.handlers.size).toBe(0);
    expect(ctx.removed).toHaveLength(1);
    expect(ctx.files.size).toBe(0);
  });

  it('deletes the settings file when the process dies, and when a stop happens', async () => {
    ctx.adapter.send({ turnId: 't1', text: 'hi' });
    ctx.child().exit(1);
    await tick();
    await tick();
    expect(ctx.files.size).toBe(0);

    ctx.adapter.send({ turnId: 't2', text: 'again' });
    expect(ctx.files.size).toBe(1);
    ctx.adapter.stop();
    expect(ctx.files.size).toBe(0);
    expect(ctx.handlers.size).toBe(0);
  });
});

describe('the InstructionsLoaded hook (off unless the support offers it)', () => {
  const loaded = {
    hook_event_name: 'InstructionsLoaded',
    file_path: 'C:/w/CLAUDE.md',
    memory_type: 'Project',
    load_reason: 'session_start',
  };

  it('is not in the settings, the environment or the registration by default', () => {
    ctx.adapter.send({ turnId: 't1', text: 'hi' });
    const path = ctx.calls[0]!.args[ctx.calls[0]!.args.indexOf('--settings') + 1]!;
    expect(Object.keys(JSON.parse(ctx.files.get(path)!).hooks)).toEqual(['PreToolUse']);
    expect(ctx.calls[0]!.options.env![INSTRUCTIONS_ENV_URL]).toBeUndefined();
    expect(ctx.handlers.get('a1')?.observers?.instructionsLoaded).toBeUndefined();
    ctx.instructions(loaded);
    expect(ctx.types()).not.toContain('instructions_loaded');
  });

  it('adds the hook next to PreToolUse, which keeps its exact fail-closed entry', () => {
    const on = setup('ask', true, true);
    on.adapter.send({ turnId: 't1', text: 'hi' });
    const path = on.calls[0]!.args[on.calls[0]!.args.indexOf('--settings') + 1]!;
    const hooks = JSON.parse(on.files.get(path)!).hooks;
    expect(Object.keys(hooks).sort()).toEqual(['InstructionsLoaded', 'PreToolUse']);
    expect(hooks.PreToolUse).toEqual([
      {
        matcher: '*',
        hooks: [
          {
            type: 'command',
            command: 'C:/app/electron.exe "C:/app/out/main/hook/crewHook.js"',
            timeout: 86400,
            onFailure: 'block',
          },
        ],
      },
    ]);
    expect(hooks.InstructionsLoaded[0].hooks[0]).not.toHaveProperty('onFailure');
    expect(on.calls[0]!.options.env![INSTRUCTIONS_ENV_URL]).toBe(
      'http://127.0.0.1:4242/instructions',
    );
  });

  it('turns what the hook reports into an instructions_loaded event, and nothing else', () => {
    const on = setup('ask', true, true);
    on.adapter.send({ turnId: 't1', text: 'hi' });
    on.instructions(loaded);
    on.instructions({ hook_event_name: 'PreToolUse', file_path: 'x' }); // not one: ignored
    on.instructions({ hook_event_name: 'InstructionsLoaded' }); // no path: ignored
    expect(ofType(on.events, 'instructions_loaded').map((e) => e.payload)).toEqual([
      { path: 'C:/w/CLAUDE.md', memory: 'Project', reason: 'session_start' },
    ]);
    expect(ofType(on.events, 'instructions_loaded')[0]!.turnId).toBe('t1');
    expect(on.types()).not.toContain('tool_request'); // it never asks the user anything
  });
});

describe('the stream no longer starts tools by itself (the hook decides)', () => {
  it('a tool_use line alone emits no tool_start / file events', () => {
    ctx.adapter.send({ turnId: 't1', text: 'hi' });
    ctx.child().say(toolUse('u1', 'Write', { file_path: WS + '\\a.txt', content: 'x' }));
    expect(ctx.events).toEqual([]);
  });
});

describe('auto-allowed requests', () => {
  it('reads inside the workspace are allowed at once, with tool_start + file_read and no card', async () => {
    ctx.adapter.send({ turnId: 't1', text: 'hi' });
    ctx.child().say(toolUse('u1', 'Read', { file_path: WS + '\\notes.md' }));
    const decision = await ctx.hook('Read', { file_path: WS + '\\notes.md' }, 'u1');
    expect(decision.decision).toBe('allow');
    expect(ctx.types()).toEqual(['tool_start', 'file_read']);
    expect(ctx.events[0]!.payload).toMatchObject({ toolUseId: 'u1', tool: 'Read', kind: 'read' });
    expect(ctx.events[1]!.payload).toEqual({ path: 'notes.md' });
  });

  it('a subagent tool call gets its parent from the stream', async () => {
    ctx.adapter.send({ turnId: 't1', text: 'hi' });
    ctx.child().say(toolUse('inner', 'Grep', { pattern: 'x' }, 'task1'));
    await ctx.hook('Grep', { pattern: 'x' }, 'inner');
    expect(ctx.events[0]).toMatchObject({ type: 'tool_start', parentId: 'task1' });
  });

  it('a request outside the workspace is not auto-allowed', async () => {
    ctx.adapter.send({ turnId: 't1', text: 'hi' });
    ctx.child().say(toolUse('u1', 'Read', { file_path: 'C:\\Users\\me\\.ssh\\id_rsa' }));
    void ctx.hook('Read', { file_path: 'C:\\Users\\me\\.ssh\\id_rsa' }, 'u1');
    expect(ctx.types()).toEqual(['tool_request']);
    expect(pendingRequest(ctx).payload).toMatchObject({
      alwaysAllowKey: null,
      dangerReason: 'Outside the workspace folder',
    });
  });

  it('a malformed request or one with no path is denied without a card', async () => {
    ctx.adapter.send({ turnId: 't1', text: 'hi' });
    const entry = ctx.handlers.get('a1')!;
    const signal = new AbortController().signal;
    expect((await entry.handler({ hookInput: {}, signal })).decision).toBe('deny');
    expect((await ctx.hook('Write', { content: 'x' }, 'u1')).decision).toBe('deny');
    expect(ctx.events).toEqual([]);
  });
});

describe('asking the owner', () => {
  const writeInput = { file_path: WS + '\\a.txt', content: 'x' };

  it('emits a tool_request with the exact target and waits (the hook stays open)', async () => {
    ctx.adapter.send({ turnId: 't1', text: 'make a.txt' });
    ctx.child().say(toolUse('u1', 'Write', writeInput));
    let answered = false;
    const decision = ctx.hook('Write', writeInput, 'u1').then((d) => {
      answered = true;
      return d;
    });
    await tick();
    expect(answered).toBe(false);
    expect(ctx.types()).toEqual(['tool_request']);
    expect(pendingRequest(ctx).payload).toEqual({
      requestId: 'a1:t1:req-1',
      toolUseId: 'u1',
      tool: 'Write',
      kind: 'edit',
      target: WS + '\\a.txt',
      workspace: WS,
      alwaysAllowKey: 'Write',
      detail: 'Writes 1 character:\nx',
    });

    ctx.adapter.approve('a1:t1:req-1', 'allow_once');
    expect((await decision).decision).toBe('allow');
    expect(ctx.types()).toEqual(['tool_request', 'approval_resolved', 'tool_start', 'file_write']);
    expect(ctx.events[1]!.payload).toEqual({ requestId: 'a1:t1:req-1', decision: 'allow_once' });
    expect(ctx.rules.size).toBe(0);
  });

  it('shows what an edit changes and what an unknown tool was given; a command has no extra detail', async () => {
    ctx.adapter.send({ turnId: 't1', text: 'work' });
    void ctx.hook(
      'Edit',
      { file_path: WS + '\\a.txt', old_string: 'one', new_string: 'two' },
      'u1',
    );
    await tick();
    expect(pendingRequest(ctx).payload.detail).toBe('Replace\none\n\nwith\ntwo');
    void ctx.hook('mcp__tracker__create_issue', { title: 'Fix the login' }, 'u2');
    await tick();
    expect(pendingRequest(ctx).payload).toMatchObject({ target: '', alwaysAllowKey: null });
    expect(pendingRequest(ctx).payload.detail).toContain('"title": "Fix the login"');
    void ctx.hook('Bash', { command: 'npm test' }, 'u3');
    await tick();
    expect(pendingRequest(ctx).payload).not.toHaveProperty('detail');
  });

  it('Deny answers the hook with the owner-denied reason and emits approval_resolved(deny), no tool_start', async () => {
    ctx.adapter.send({ turnId: 't1', text: 'make a.txt' });
    ctx.child().say(toolUse('u1', 'Write', writeInput));
    const decision = ctx.hook('Write', writeInput, 'u1');
    ctx.adapter.approve('a1:t1:req-1', 'deny');
    expect(await decision).toEqual({
      decision: 'deny',
      reason: 'The owner denied this in Crew. Stop and wait for further instructions.',
    });
    expect(ctx.types()).toEqual(['tool_request', 'approval_resolved']);
    expect(ctx.events[1]!.payload).toMatchObject({ decision: 'deny' });
  });

  it('a denied turn ends cleanly as denied, with no duplicate "Blocked" note', async () => {
    ctx.adapter.send({ turnId: 't1', text: 'make a.txt' });
    ctx.child().say(toolUse('u1', 'Write', writeInput));
    const decision = ctx.hook('Write', writeInput, 'u1');
    ctx.adapter.approve('a1:t1:req-1', 'deny');
    await decision;
    ctx.child().say(
      toolResult('u1', true) +
        result({
          permission_denials: [{ tool_name: 'Write', tool_use_id: 'u1', tool_input: writeInput }],
        }),
    );
    await tick();
    const end = ofType(ctx.events, 'turn_end');
    expect(end).toHaveLength(1);
    expect(end[0]!.payload).toMatchObject({ reason: 'denied' });
    expect(ctx.types()).not.toContain('message_done');
    expect(ctx.adapter.running).toBe(false);
  });

  it('Always allow stores the rule for this workspace, and the next call needs no card', async () => {
    ctx.adapter.send({ turnId: 't1', text: 'make files' });
    ctx.child().say(toolUse('u1', 'Write', writeInput));
    const first = ctx.hook('Write', writeInput, 'u1');
    ctx.adapter.approve('a1:t1:req-1', 'always_allow');
    expect((await first).decision).toBe('allow');
    expect([...ctx.rules]).toEqual(['Write']);
    expect(ctx.events[1]!.payload).toEqual({ requestId: 'a1:t1:req-1', decision: 'always_allow' });

    const before = ofType(ctx.events, 'tool_request').length;
    const second = { file_path: WS + '\\b.txt', content: 'y' };
    ctx.child().say(toolUse('u2', 'Write', second));
    const decision = await ctx.hook('Write', second, 'u2');
    expect(decision.decision).toBe('allow');
    expect(ofType(ctx.events, 'tool_request')).toHaveLength(before); // no new card
    expect(ctx.events.at(-2)).toMatchObject({ type: 'tool_start', payload: { toolUseId: 'u2' } });
    expect(ctx.events.at(-1)).toMatchObject({ type: 'file_write', payload: { path: 'b.txt' } });
  });

  it('a stored Write rule does not cover other tools or paths outside the workspace', async () => {
    ctx.rules.add('Write');
    ctx.adapter.send({ turnId: 't1', text: 'x' });
    ctx.child().say(toolUse('u1', 'Edit', { file_path: WS + '\\a.txt' }));
    void ctx.hook('Edit', { file_path: WS + '\\a.txt' }, 'u1');
    void ctx.hook('Write', { file_path: 'C:\\Windows\\x.txt', content: '' }, 'u2'); // outside: asks
    expect(ofType(ctx.events, 'tool_request')).toHaveLength(2);
  });

  it('dangerous commands always ask, even with a stored Bash rule, and cannot be always-allowed', async () => {
    ctx.rules.add('Bash');
    ctx.adapter.send({ turnId: 't1', text: 'clean up' });
    ctx.child().say(toolUse('u1', 'Bash', { command: 'del a.txt' }));
    const decision = ctx.hook('Bash', { command: 'del a.txt' }, 'u1');
    await tick();
    expect(pendingRequest(ctx).payload).toMatchObject({
      tool: 'Bash',
      target: 'del a.txt',
      alwaysAllowKey: null,
      dangerReason: 'Deletes files',
    });

    // Pressing "Always allow" anyway (the UI disables it) is only a one-off and stores nothing.
    ctx.adapter.approve('a1:t1:req-1', 'always_allow');
    expect((await decision).decision).toBe('allow');
    expect(ctx.events[1]!.payload).toMatchObject({ decision: 'allow_once' });
    expect([...ctx.rules]).toEqual(['Bash']);

    // An ordinary command is covered by the Bash rule
    ctx.child().say(toolUse('u2', 'Bash', { command: 'npm test' }));
    expect((await ctx.hook('Bash', { command: 'npm test' }, 'u2')).decision).toBe('allow');
    expect(ofType(ctx.events, 'tool_request')).toHaveLength(1);
    // And git push still asks
    void ctx.hook('Bash', { command: 'git push' }, 'u3');
    expect(ofType(ctx.events, 'tool_request')).toHaveLength(2);
  });

  it('a different workspace does not share rules (rules are per workspace)', () => {
    const other = setup();
    other.rules.add('Write');
    expect(ctx.rules.has('Write')).toBe(false);
  });

  it('several requests are asked one at a time as the hooks arrive; each can be answered on its own', async () => {
    ctx.adapter.send({ turnId: 't1', text: 'x' });
    const a = ctx.hook('Bash', { command: 'npm test' }, 'u1');
    const b = ctx.hook('WebFetch', { url: 'https://example.com/x', prompt: '' }, 'u2');
    expect(ofType(ctx.events, 'tool_request').map((e) => e.payload.requestId)).toEqual([
      'a1:t1:req-1',
      'a1:t1:req-2',
    ]);
    expect(ofType(ctx.events, 'tool_request')[1]!.payload.alwaysAllowKey).toBe(
      'WebFetch(example.com)',
    );
    ctx.adapter.approve('a1:t1:req-2', 'deny');
    expect((await b).decision).toBe('deny');
    ctx.adapter.approve('a1:t1:req-1', 'allow_once');
    expect((await a).decision).toBe('allow');
  });

  it('answers for unknown or already-answered requests are ignored', async () => {
    ctx.adapter.send({ turnId: 't1', text: 'x' });
    void ctx.hook('Write', writeInput, 'u1');
    const n = ctx.events.length;
    ctx.adapter.approve('nope', 'allow_once');
    ctx.adapter.approve('a1:t1:req-1', 'deny');
    ctx.adapter.approve('a1:t1:req-1', 'allow_once'); // too late
    expect(ctx.events.length).toBe(n + 1); // just the one approval_resolved
  });

  it('a request from inside a subagent carries the subagent as parent', async () => {
    ctx.adapter.send({ turnId: 't1', text: 'x' });
    ctx.child().say(toolUse('task1', 'Agent', { description: 'Research' }));
    void ctx.hook('Agent', { description: 'Research', prompt: 'p' }, 'task1');
    expect(pendingRequest(ctx)).toMatchObject({
      payload: { tool: 'Agent', kind: 'subagent', alwaysAllowKey: 'Agent', target: 'Research' },
    });
    expect(pendingRequest(ctx).parentId).toBeUndefined();
    ctx.adapter.approve('a1:t1:req-1', 'allow_once');
    expect(ctx.types().slice(-3)).toEqual(['approval_resolved', 'tool_start', 'subagent_start']);

    ctx.child().say(toolUse('inner', 'Bash', { command: 'ls' }, 'task1'));
    void ctx.hook('Bash', { command: 'ls' }, 'inner');
    expect(pendingRequest(ctx).parentId).toBe('task1');
    ctx.adapter.approve('a1:t1:req-2', 'deny');
    expect(ctx.events.at(-1)).toMatchObject({ type: 'approval_resolved', parentId: 'task1' });
  });
});

describe('permission modes: Accept edits and Auto are decided by Crew, never by the CLI', () => {
  it('both run the ask command line (default mode, the hook), never acceptEdits / auto / bypass', () => {
    for (const profile of ['accept_edits', 'auto'] as const) {
      const c = setup(profile);
      c.adapter.send({ turnId: 't1', text: 'x' });
      const args = c.calls[0]!.args;
      expect(args[args.indexOf('--permission-mode') + 1]).toBe('default');
      expect(args).toContain('--settings');
      expect(args.join(' ')).not.toMatch(/acceptEdits|bypass|dangerously|--permission-mode auto/);
    }
  });

  it('Accept edits allows an edit inside the folder without a card, and still asks for a command', async () => {
    const c = setup('accept_edits');
    c.adapter.send({ turnId: 't1', text: 'x' });
    c.child().say(toolUse('u1', 'Edit', { file_path: WS + '\\a.txt' }));
    const edit = await c.hook('Edit', { file_path: WS + '\\a.txt' }, 'u1');
    expect(edit).toMatchObject({
      decision: 'allow',
      reason: expect.stringMatching(/Accept edits/),
    });
    expect(ofType(c.events, 'tool_request')).toHaveLength(0);
    void c.hook('Bash', { command: 'npm test' }, 'u2');
    void c.hook('Write', { file_path: 'C:\\Windows\\x.txt', content: '' }, 'u3');
    void c.hook('Edit', { file_path: WS + '\\.git\\config' }, 'u4'); // protected folder: asks
    expect(ofType(c.events, 'tool_request').map((e) => e.payload.toolUseId)).toEqual([
      'u2',
      'u3',
      'u4',
    ]);
  });

  it('Auto allows edits and everyday commands, and still asks for deletes, git push, installs and the web', async () => {
    const c = setup('auto');
    c.adapter.send({ turnId: 't1', text: 'x' });
    expect((await c.hook('Write', { file_path: 'b.txt', content: '' }, 'u1')).decision).toBe(
      'allow',
    );
    expect((await c.hook('Bash', { command: 'npm test' }, 'u2')).decision).toBe('allow');
    void c.hook('Bash', { command: 'del a.txt' }, 'u3');
    void c.hook('Bash', { command: 'git push' }, 'u4');
    void c.hook('Bash', { command: 'npm install left-pad' }, 'u5');
    void c.hook('WebFetch', { url: 'https://example.com/' }, 'u6');
    void c.hook('WebSearch', { query: 'x' }, 'u7');
    void c.hook('Read', { file_path: 'C:\\Windows\\win.ini' }, 'u8');
    expect(ofType(c.events, 'tool_request').map((e) => e.payload.toolUseId)).toEqual([
      'u3',
      'u4',
      'u5',
      'u6',
      'u7',
      'u8',
    ]);
  });

  it('Ask first and Plan allow nothing by mode', async () => {
    const c = setup('ask');
    c.adapter.send({ turnId: 't1', text: 'x' });
    void c.hook('Edit', { file_path: WS + '\\a.txt' }, 'u1');
    expect(ofType(c.events, 'tool_request')).toHaveLength(1);
    // plan has no hook at all: only the read-only tools exist in that turn
    const p = setup('plan');
    p.adapter.send({ turnId: 't1', text: 'x' });
    expect(p.calls[0]!.args).not.toContain('--settings');
  });
});

describe('stop and cleanup while waiting', () => {
  const input = { file_path: WS + '\\a.txt', content: 'x' };

  it('Stop answers the waiting hook with deny, ends the turn once and cleans up', async () => {
    ctx.adapter.send({ turnId: 't1', text: 'x' });
    const decision = ctx.hook('Write', input, 'u1');
    ctx.adapter.stop();
    expect((await decision).decision).toBe('deny');
    expect(ofType(ctx.events, 'turn_end')).toHaveLength(1);
    expect(ofType(ctx.events, 'turn_end')[0]!.payload).toMatchObject({ reason: 'stopped' });
    expect(ctx.handlers.size).toBe(0);
    expect(ctx.files.size).toBe(0);
    expect(ctx.adapter.running).toBe(false);
  });

  it('a late answer after Stop is ignored; a late hook call is denied', async () => {
    ctx.adapter.send({ turnId: 't1', text: 'x' });
    void ctx.hook('Write', input, 'u1');
    const entry = ctx.handlers.get('a1')!;
    ctx.adapter.stop();
    const n = ctx.events.length;
    ctx.adapter.approve('a1:t1:req-1', 'allow_once');
    expect(ctx.events.length).toBe(n);
    const late = await entry.handler({
      hookInput: { tool_name: 'Read', tool_input: {}, tool_use_id: 'u9' },
      signal: new AbortController().signal,
    });
    expect(late.decision).toBe('deny');
  });

  it('the process exiting while a card is open answers deny and ends the turn as an error', async () => {
    ctx.adapter.send({ turnId: 't1', text: 'x' });
    const decision = ctx.hook('Write', input, 'u1');
    ctx.child().exit(1);
    expect((await decision).decision).toBe('deny');
    await tick();
    await tick();
    expect(ofType(ctx.events, 'turn_end')).toHaveLength(1);
    expect(ctx.handlers.size).toBe(0);
  });

  it('the hook connection dropping removes the card (approval_resolved deny)', async () => {
    ctx.adapter.send({ turnId: 't1', text: 'x' });
    const controller = new AbortController();
    const decision = ctx.hook('Write', input, 'u1', controller.signal);
    controller.abort();
    expect((await decision).decision).toBe('deny');
    expect(ctx.types()).toEqual(['tool_request', 'approval_resolved']);
    // ... and a late click on the dead card does nothing
    ctx.adapter.approve('a1:t1:req-1', 'allow_once');
    expect(ctx.types()).toEqual(['tool_request', 'approval_resolved']);
  });

  it('dispose() answers waiting hooks with deny and emits nothing', async () => {
    ctx.adapter.send({ turnId: 't1', text: 'x' });
    const decision = ctx.hook('Write', input, 'u1');
    const n = ctx.events.length;
    ctx.adapter.dispose();
    expect((await decision).decision).toBe('deny');
    expect(ctx.events.length).toBe(n);
    expect(ctx.files.size).toBe(0);
  });
});

describe('approvals never start a turn', () => {
  it('answering cards, hook calls and rules spawn nothing beyond the one turn process', async () => {
    ctx.adapter.send({ turnId: 't1', text: 'x' });
    expect(promptCalls(ctx.calls)).toHaveLength(1);
    void ctx.hook('Write', { file_path: WS + '\\a.txt', content: '' }, 'u1');
    ctx.adapter.approve('a1:t1:req-1', 'always_allow');
    await ctx.hook('Write', { file_path: WS + '\\b.txt', content: '' }, 'u2');
    void ctx.hook('Bash', { command: 'rm x' }, 'u3');
    ctx.adapter.approve('a1:t1:req-2', 'deny');
    ctx.adapter.stop();
    expect(ctx.calls).toHaveLength(1);
  });
});
