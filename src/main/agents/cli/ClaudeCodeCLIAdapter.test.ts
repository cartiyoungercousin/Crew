import type { ChildProcess } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentConfig } from '@shared/agent';
import type { RawAgentEvent } from '@shared/events';
import { ClaudeCodeCLIAdapter, type ClaudeCliAdapterOptions } from './ClaudeCodeCLIAdapter';
import { createFakeSpawn, promptCalls, type FakeChild } from './fakeCli';
import { AUTH_FAILURE_MESSAGE } from './streamParser';

const config: AgentConfig = {
  id: 'a1',
  name: 'Scout',
  role: 'Researcher',
  color: '#4f8cff',
  voice: null,
  voiceMuted: false,
  workspacePath: 'C:\\Users\\me\\Crew Workspaces\\scout',
  model: 'haiku',
  adapter: 'claude-cli',
  permissionProfile: 'read_only',
};

const line = (o: unknown) => JSON.stringify(o) + '\n';
const initLine = (id = 'sess-1') => line({ type: 'system', subtype: 'init', session_id: id });
const resultLine = (extra: Record<string, unknown> = {}) =>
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
  state: { session: string | null; cliPath: string | null };
  sessions: string[];
  authProblems: { count: number };
  killed: ChildProcess[];
  dirs: string[];
}

function setup(overrides: Partial<ClaudeCliAdapterOptions> = {}): Ctx {
  const { spawn, calls } = createFakeSpawn();
  const events: RawAgentEvent[] = [];
  const state = { session: null as string | null, cliPath: 'C:\\bin\\claude.exe' as string | null };
  const sessions: string[] = [];
  const authProblems = { count: 0 };
  const killed: ChildProcess[] = [];
  const dirs: string[] = [];
  const adapter = new ClaudeCodeCLIAdapter(config, (e) => events.push(e), {
    getCliPath: () => state.cliPath,
    getSessionId: () => state.session,
    onSessionId: (id) => {
      sessions.push(id);
      state.session = id;
    },
    clearSessionId: () => {
      state.session = null;
    },
    onAuthProblem: () => void authProblems.count++,
    spawn,
    killTree: (child) => void killed.push(child),
    ensureDir: (p) => void dirs.push(p),
    ...overrides,
  });
  return { adapter, events, calls, state, sessions, authProblems, killed, dirs };
}

const types = (events: RawAgentEvent[]) => events.map((e) => e.type);
const turnEnds = (events: RawAgentEvent[]) => events.filter((e) => e.type === 'turn_end');
const lastChild = (ctx: Ctx): FakeChild => ctx.calls.at(-1)!.child;
const tick = () => new Promise((r) => setImmediate(r));

describe('construction', () => {
  it('spawns nothing and emits nothing', () => {
    const ctx = setup();
    expect(ctx.calls).toHaveLength(0);
    expect(ctx.events).toEqual([]);
    expect(ctx.adapter.running).toBe(false);
  });

  it('approve() with nothing running is a harmless no-op', () => {
    const ctx = setup();
    ctx.adapter.approve('r1', 'allow_once');
    expect(ctx.calls).toHaveLength(0);
    expect(ctx.events).toEqual([]);
  });

  it('stop() with nothing running does nothing', () => {
    const ctx = setup();
    ctx.adapter.stop();
    expect(ctx.events).toEqual([]);
    expect(ctx.killed).toEqual([]);
  });
});

describe('send', () => {
  it('spawns exactly one process, with the right command, args and options', () => {
    const ctx = setup();
    ctx.adapter.send({ turnId: 't1', text: 'hello' });
    expect(ctx.calls).toHaveLength(1);
    const call = ctx.calls[0]!;
    expect(call.command).toBe('C:\\bin\\claude.exe');
    expect(call.args).toEqual([
      '-p',
      '--output-format',
      'stream-json',
      '--verbose',
      '--include-partial-messages',
      '--permission-mode',
      'dontAsk',
      '--tools',
      'Read,Glob,Grep',
      '--restricted',
      '--strict-mcp-config',
      '--model',
      'haiku',
      '--name',
      'Scout',
    ]);
    expect(call.options).toMatchObject({
      cwd: config.workspacePath,
      windowsHide: true,
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    expect(ctx.dirs).toEqual([config.workspacePath]); // the workspace is created if missing
  });

  it('sends the prompt on stdin, then closes it, and never in argv', () => {
    const ctx = setup();
    const text = 'Create "hello.txt" with ünïcode ✓\nand a second line';
    ctx.adapter.send({ turnId: 't1', text });
    const child = lastChild(ctx);
    expect(child.stdinText()).toBe(text);
    expect(child.stdin.writableEnded).toBe(true);
    expect(ctx.calls[0]!.args.join('\u0000')).not.toContain('hello.txt');
  });

  it('resumes the stored session', () => {
    const ctx = setup();
    ctx.state.session = 'abc-123';
    ctx.adapter.send({ turnId: 't1', text: 'hi' });
    const args = ctx.calls[0]!.args;
    expect(args.slice(-2)).toEqual(['--resume', 'abc-123']);
  });

  it('removes ANTHROPIC_API_KEY from the child environment but keeps the rest', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-secret');
    vi.stubEnv('PATH', process.env.PATH ?? '/bin');
    try {
      const ctx = setup();
      ctx.adapter.send({ turnId: 't1', text: 'hi' });
      const env = ctx.calls[0]!.options.env!;
      expect(env.ANTHROPIC_API_KEY).toBeUndefined();
      expect(env.PATH).toBeDefined();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('removes the other ways to API billing too, and keeps them when the owner allows the key', () => {
    const names = [
      'ANTHROPIC_AUTH_TOKEN',
      'CLAUDE_CODE_USE_BEDROCK',
      'CLAUDE_CODE_USE_VERTEX',
      'CLAUDE_CODE_USE_FOUNDRY',
    ];
    for (const name of names) vi.stubEnv(name, '1');
    try {
      const off = setup();
      off.adapter.send({ turnId: 't1', text: 'hi' });
      for (const name of names) expect(off.calls[0]!.options.env![name]).toBeUndefined();
      const on = setup({ getAllowApiKey: () => true });
      on.adapter.send({ turnId: 't1', text: 'hi' });
      for (const name of names) expect(on.calls[0]!.options.env![name]).toBe('1');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('passes ANTHROPIC_API_KEY through unchanged when the owner allows it, and reads that at each turn', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-secret');
    try {
      let allow = true;
      const ctx = setup({ getAllowApiKey: () => allow });
      ctx.adapter.send({ turnId: 't1', text: 'hi' });
      expect(ctx.calls[0]!.options.env!.ANTHROPIC_API_KEY).toBe('sk-ant-secret');
      allow = false;
      const next = setup({ getAllowApiKey: () => allow });
      next.adapter.send({ turnId: 't1', text: 'hi' });
      expect(next.calls[0]!.options.env!.ANTHROPIC_API_KEY).toBeUndefined();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('refuses a second send while a turn is running', () => {
    const ctx = setup();
    ctx.adapter.send({ turnId: 't1', text: 'one' });
    expect(() => ctx.adapter.send({ turnId: 't2', text: 'two' })).toThrow(/already running/);
    expect(ctx.calls).toHaveLength(1);
  });

  it('with no CLI installed it fails the turn without spawning anything', () => {
    const ctx = setup();
    ctx.state.cliPath = null;
    ctx.adapter.send({ turnId: 't1', text: 'hi' });
    expect(ctx.calls).toHaveLength(0);
    expect(types(ctx.events)).toEqual(['error', 'turn_end']);
    expect(turnEnds(ctx.events)[0]).toMatchObject({ payload: { reason: 'error' } });
    expect(ctx.adapter.running).toBe(false);
  });

  it('a bad stored session id fails the turn without spawning anything', () => {
    const ctx = setup();
    ctx.state.session = '--evil';
    ctx.adapter.send({ turnId: 't1', text: 'hi' });
    expect(ctx.calls).toHaveLength(0);
    expect(types(ctx.events)).toEqual(['error', 'turn_end']);
  });

  it('a spawn that throws fails the turn', () => {
    const ctx = setup({
      spawn: () => {
        throw new Error('EACCES');
      },
    });
    ctx.adapter.send({ turnId: 't1', text: 'hi' });
    expect(types(ctx.events)).toEqual(['error', 'turn_end']);
    expect(JSON.stringify(ctx.events[0])).toContain('EACCES');
  });
});

describe('a normal turn', () => {
  it('translates output, stores the session, and ends once with the result', async () => {
    const ctx = setup();
    ctx.adapter.send({ turnId: 't1', text: 'go' });
    const child = lastChild(ctx);
    child.say(initLine('sess-9'));
    child.say(
      line({
        type: 'assistant',
        message: {
          id: 'm1',
          content: [
            {
              type: 'tool_use',
              id: 'u1',
              name: 'Write',
              input: { file_path: 'C:\\Users\\me\\Crew Workspaces\\scout\\hello.txt' },
            },
          ],
        },
      }),
    );
    child.say(
      line({ type: 'assistant', message: { id: 'm2', content: [{ type: 'text', text: 'done' }] } }),
    );
    child.say(resultLine());
    await tick();
    child.exit(0);
    await tick();
    await tick();

    expect(ctx.sessions).toEqual(['sess-9']);
    expect(types(ctx.events)).toEqual([
      'tool_start',
      'file_write',
      'message_delta',
      'message_done',
      'turn_end',
    ]);
    expect(ctx.events[0]).toMatchObject({ payload: { target: 'hello.txt' } });
    expect(turnEnds(ctx.events)).toHaveLength(1);
    expect(turnEnds(ctx.events)[0]).toMatchObject({ payload: { reason: 'done' } });
    expect(ctx.adapter.running).toBe(false);
    for (const e of ctx.events) expect(e.turnId).toBe('t1');
  });

  it('can run another turn afterwards, one process each', async () => {
    const ctx = setup();
    ctx.adapter.send({ turnId: 't1', text: 'one' });
    lastChild(ctx).say(initLine('s1') + resultLine());
    lastChild(ctx).exit(0);
    await tick();
    await tick();
    ctx.adapter.send({ turnId: 't2', text: 'two' });
    expect(ctx.calls).toHaveLength(2);
    expect(ctx.calls[1]!.args.slice(-2)).toEqual(['--resume', 's1']);
    expect(promptCalls(ctx.calls)).toHaveLength(2);
  });
});

describe('exit without a result', () => {
  it('reports an error with the stderr tail and ends the turn once', async () => {
    const ctx = setup();
    ctx.adapter.send({ turnId: 't1', text: 'go' });
    const child = lastChild(ctx);
    child.stderr.write('boom: something broke\n');
    await tick();
    child.exit(3);
    await tick();
    await tick();
    expect(types(ctx.events)).toEqual(['error', 'turn_end']);
    const message = (ctx.events[0]!.payload as { message: string }).message;
    expect(message).toContain('exit code 3');
    expect(message).toContain('boom: something broke');
    expect(turnEnds(ctx.events)[0]).toMatchObject({ payload: { reason: 'error' } });
    expect(ctx.adapter.running).toBe(false);
  });

  it('keeps only the last ~4KB of stderr', async () => {
    const ctx = setup();
    ctx.adapter.send({ turnId: 't1', text: 'go' });
    const child = lastChild(ctx);
    child.stderr.write('A'.repeat(10_000));
    child.stderr.write('THE-END');
    await tick();
    child.exit(1);
    await tick();
    await tick();
    const message = (ctx.events[0]!.payload as { message: string }).message;
    expect(message).toContain('THE-END');
    expect(message.length).toBeLessThan(700);
  });

  it('ends a half-streamed reply cleanly', async () => {
    const ctx = setup();
    ctx.adapter.send({ turnId: 't1', text: 'go' });
    const child = lastChild(ctx);
    child.say(
      line({ type: 'stream_event', event: { type: 'message_start', message: { id: 'm' } } }) +
        line({
          type: 'stream_event',
          event: { type: 'content_block_start', index: 0, content_block: { type: 'text' } },
        }) +
        line({
          type: 'stream_event',
          event: {
            type: 'content_block_delta',
            index: 0,
            delta: { type: 'text_delta', text: 'half' },
          },
        }),
    );
    await tick();
    child.exit(1);
    await tick();
    await tick();
    expect(types(ctx.events)).toEqual([
      'thinking',
      'message_delta',
      'message_done',
      'error',
      'turn_end',
    ]);
  });

  it('a spawn error (e.g. ENOENT) ends the turn once, even if close follows', async () => {
    const ctx = setup();
    ctx.adapter.send({ turnId: 't1', text: 'go' });
    const child = lastChild(ctx);
    child.emit('error', new Error('spawn claude.exe ENOENT'));
    child.emit('close', -4058);
    await tick();
    expect(types(ctx.events)).toEqual(['error', 'turn_end']);
    expect(JSON.stringify(ctx.events[0])).toContain('ENOENT');
    expect(ctx.adapter.running).toBe(false);
  });

  it('login problems in stderr give the clear message and flag the UI to re-check', async () => {
    const ctx = setup();
    ctx.adapter.send({ turnId: 't1', text: 'go' });
    const child = lastChild(ctx);
    child.stderr.write('Error: Not logged in · Please run /login');
    await tick();
    child.exit(1);
    await tick();
    await tick();
    expect(ctx.events[0]).toMatchObject({
      type: 'error',
      payload: { message: AUTH_FAILURE_MESSAGE },
    });
    expect(ctx.authProblems.count).toBe(1);
    expect(turnEnds(ctx.events)).toHaveLength(1);
  });

  it('a login failure reported in the stream flags the UI once', async () => {
    const ctx = setup();
    ctx.adapter.send({ turnId: 't1', text: 'go' });
    const child = lastChild(ctx);
    child.say(resultLine({ is_error: true, result: 'Not logged in · Please run /login' }));
    await tick();
    child.exit(1);
    await tick();
    await tick();
    expect(ctx.events.filter((e) => e.type === 'error')).toHaveLength(1);
    expect(ctx.authProblems.count).toBe(1);
    expect(turnEnds(ctx.events)).toHaveLength(1);
  });

  it('forgets a session the CLI says is gone', async () => {
    const ctx = setup();
    ctx.state.session = 'stale';
    ctx.adapter.send({ turnId: 't1', text: 'go' });
    const child = lastChild(ctx);
    child.say(
      resultLine({
        subtype: 'error_during_execution',
        is_error: true,
        result: 'No conversation found with session ID: stale',
      }),
    );
    await tick();
    child.exit(1);
    await tick();
    await tick();
    expect(ctx.state.session).toBeNull();
  });
});

describe('stop', () => {
  it('kills the process tree and emits turn_end(stopped) exactly once', async () => {
    const ctx = setup();
    ctx.adapter.send({ turnId: 't1', text: 'go' });
    const child = lastChild(ctx);
    ctx.adapter.stop();
    expect(ctx.killed).toEqual([child]);
    expect(turnEnds(ctx.events)).toHaveLength(1);
    expect(turnEnds(ctx.events)[0]).toMatchObject({ payload: { reason: 'stopped' } });
    expect(ctx.adapter.running).toBe(false);

    // The dying process may still write a result and close: nothing more is emitted
    child.say(resultLine());
    child.exit(1);
    await tick();
    await tick();
    ctx.adapter.stop(); // and a second Stop does nothing
    expect(turnEnds(ctx.events)).toHaveLength(1);
    expect(types(ctx.events)).toEqual(['turn_end']);
  });

  it('finishes a half-streamed reply and ends open subagents before turn_end', () => {
    const ctx = setup();
    ctx.adapter.send({ turnId: 't1', text: 'go' });
    const child = lastChild(ctx);
    child.say(
      line({
        type: 'assistant',
        message: {
          id: 'a',
          content: [
            { type: 'tool_use', id: 'task1', name: 'Task', input: { description: 'Look' } },
          ],
        },
      }) +
        line({
          type: 'stream_event',
          event: { type: 'content_block_start', index: 0, content_block: { type: 'text' } },
        }) +
        line({
          type: 'stream_event',
          event: {
            type: 'content_block_delta',
            index: 0,
            delta: { type: 'text_delta', text: 'partial' },
          },
        }),
    );
    // stdout 'data' is async: let the stream deliver first
    return tick().then(() => {
      ctx.adapter.stop();
      expect(types(ctx.events).slice(-3)).toEqual(['message_done', 'subagent_end', 'turn_end']);
    });
  });

  it('a new turn can start right after Stop', () => {
    const ctx = setup();
    ctx.adapter.send({ turnId: 't1', text: 'one' });
    ctx.adapter.stop();
    ctx.adapter.send({ turnId: 't2', text: 'two' });
    expect(ctx.calls).toHaveLength(2);
  });
});

describe('dispose', () => {
  it('kills a running process and emits nothing', () => {
    const ctx = setup();
    ctx.adapter.send({ turnId: 't1', text: 'go' });
    const child = lastChild(ctx);
    ctx.adapter.dispose();
    expect(ctx.killed).toEqual([child]);
    expect(ctx.events).toEqual([]);
    expect(ctx.adapter.running).toBe(false);
  });

  it('also ends a process whose turn already finished (result line) but that has not exited yet', async () => {
    const ctx = setup();
    ctx.adapter.send({ turnId: 't1', text: 'go' });
    const lingering = lastChild(ctx);
    lingering.say(initLine() + resultLine());
    await tick();
    expect(ctx.adapter.running).toBe(false);
    ctx.adapter.send({ turnId: 't2', text: 'again' });
    const done = lastChild(ctx);
    done.say(resultLine());
    done.exit(0);
    await tick();
    await tick();
    ctx.adapter.dispose(); // ...but Crew quits while the first process is still exiting
    expect(ctx.killed).toEqual([lingering]); // the one that exited is left alone
  });
});

describe('default process-tree kill', () => {
  let platform: PropertyDescriptor | undefined;
  beforeEach(() => {
    vi.useFakeTimers();
    platform = Object.getOwnPropertyDescriptor(process, 'platform');
  });
  afterEach(() => {
    vi.useRealTimers();
    if (platform) Object.defineProperty(process, 'platform', platform);
  });

  it('on Linux/macOS sends SIGTERM, then SIGKILL after 3 seconds if it is still alive', () => {
    Object.defineProperty(process, 'platform', { value: 'linux' });
    const { spawn, calls } = createFakeSpawn();
    const adapter = new ClaudeCodeCLIAdapter(config, () => {}, {
      getCliPath: () => '/usr/bin/claude',
      getSessionId: () => null,
      onSessionId: () => {},
      clearSessionId: () => {},
      spawn,
      ensureDir: () => {},
    });
    adapter.send({ turnId: 't1', text: 'go' });
    adapter.stop();
    const child = calls[0]!.child;
    expect(child.killedWith).toEqual(['SIGTERM']);
    vi.advanceTimersByTime(2999);
    expect(child.killedWith).toEqual(['SIGTERM']);
    vi.advanceTimersByTime(2);
    expect(child.killedWith).toEqual(['SIGTERM', 'SIGKILL']);
  });

  it('does not SIGKILL a process that already exited', () => {
    Object.defineProperty(process, 'platform', { value: 'linux' });
    const { spawn, calls } = createFakeSpawn();
    const adapter = new ClaudeCodeCLIAdapter(config, () => {}, {
      getCliPath: () => '/usr/bin/claude',
      getSessionId: () => null,
      onSessionId: () => {},
      clearSessionId: () => {},
      spawn,
      ensureDir: () => {},
    });
    adapter.send({ turnId: 't1', text: 'go' });
    adapter.stop();
    calls[0]!.child.exitCode = 0;
    vi.advanceTimersByTime(5000);
    expect(calls[0]!.child.killedWith).toEqual(['SIGTERM']);
  });
});

describe('process groups (macOS / Linux)', () => {
  let platform: PropertyDescriptor | undefined;
  beforeEach(() => {
    vi.useFakeTimers();
    platform = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { value: 'darwin' });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    if (platform) Object.defineProperty(process, 'platform', platform);
  });

  it('signals the whole group of a child Crew started detached, even after the leader exited', async () => {
    const { killProcessTree, markProcessGroup } = await import('./processTree');
    const signals: Array<[number, string]> = [];
    vi.spyOn(process, 'kill').mockImplementation((pid: number, sig?: string | number) => {
      signals.push([pid, String(sig)]);
      return true;
    });
    const child = {
      pid: 4242,
      exitCode: null,
      signalCode: null,
      kill: vi.fn(),
    } as never as import('node:child_process').ChildProcess;
    markProcessGroup(child);
    killProcessTree(child);
    (child as { exitCode: number | null }).exitCode = 0;
    vi.advanceTimersByTime(3001);
    expect(signals).toEqual([
      [-4242, 'SIGTERM'],
      [-4242, 'SIGKILL'],
    ]);
    expect(child.kill).not.toHaveBeenCalled();
  });
});
