import { describe, expect, it } from 'vitest';
import type { AgentConfig } from '@shared/agent';
import { createAgentState, reduceAgent } from '@shared/agentReducer';
import type { AgentEvent, RawAgentEvent } from '@shared/events';
import { sessionDayFolders } from '../../agents/engines/codexOwnLimits';
import { ManualScheduler } from '../../agents/Scheduler';
import { CodexRolloutParser } from './codexRollout';
import { scriptCalls, scriptResult } from './codexScript';
import { askPolicy, possibleWait } from './codexWaits';
import { EngineSessionMonitor, WAIT_KEEP_MS, type MonitorFs } from './EngineSessionMonitor';
import type { MonitorItem } from './monitorTypes';

const T0 = Date.parse('2026-12-21T15:00:00.000Z');
const at = (s: number) => new Date(T0 + s * 1000).toISOString();
const line = (s: number, type: string, payload: unknown) =>
  JSON.stringify({ timestamp: at(s), type, payload }) + '\n';
const ID = '01a30000-0000-7000-8000-000000000001';
const meta = line(0, 'session_meta', {
  id: ID,
  cwd: 'C:\\work\\demo',
  originator: 'codex_cli_rs',
  source: 'cli',
});
const started = (s: number) => line(s, 'event_msg', { type: 'task_started' });
const prompt = (s: number, message: string) =>
  line(s, 'event_msg', { type: 'user_message', message });
const context = (extra: Record<string, unknown> = {}) =>
  line(1, 'turn_context', {
    model: 'gpt-6-sol',
    approval_policy: 'on-request',
    approvals_reviewer: 'user',
    ...extra,
  });
const call = (s: number, name: string, args: unknown, id = 'c1') =>
  line(s, 'response_item', {
    type: 'function_call',
    name,
    arguments: JSON.stringify(args),
    call_id: id,
  });
const script = (s: number, input: string, id = 'c1') =>
  line(s, 'response_item', { type: 'custom_tool_call', name: 'exec', input, call_id: id });
const output = (s: number, text: string, id = 'c1') =>
  line(s, 'response_item', { type: 'function_call_output', call_id: id, output: text });
const scriptOutput = (s: number, status: string, body = '', id = 'c1') =>
  line(s, 'response_item', {
    type: 'custom_tool_call_output',
    call_id: id,
    output: [
      { type: 'input_text', text: `${status}\nWall time 1.0 seconds\nOutput:\n` },
      ...(body ? [{ type: 'input_text', text: body }] : []),
    ],
  });
const open = meta + started(0.5) + context() + prompt(1, 'Ship it');
const parserWith = (text: string) => {
  const parser = new CodexRolloutParser(() => 'C:\\work\\demo');
  return { parser, items: parser.push(text) };
};
const waitAt = (text: string, s: number) => parserWith(text).parser.waiting(T0 + s * 1000);

const ESCALATED = `const r = await tools.exec_command({cmd: "npm publish", sandbox_permissions: "require_escalated", justification: "Allow publishing the package to npm?"});\ntext(r.output);`;

describe('reading a script', () => {
  it('finds the calls and their literal arguments, and runs nothing', () => {
    const calls = scriptCalls(
      `// @exec: {"yield_time_ms": 10000}
       const out = await Promise.all([
         tools.exec_command({ cmd: 'git status', yield_time_ms: 1_000, tty: false }),
         tools["exec_command"]({ "cmd": \`echo "tools.nope(1)" \${name}\`, workdir: dir, }),
       ]);
       await tools.update_plan({plan: [{step: "One", status: "completed"}, {step: 'Two', status: 'pending'}]});
       await tools.message_user__request_user_input({questions: qs});
       await tools.mcp__github__get_issue({ n: -2.5, ok: true, none: null });`,
    );
    expect(calls).toEqual([
      { name: 'exec_command', args: { cmd: 'git status', yield_time_ms: 1000, tty: false } },
      { name: 'exec_command', args: { cmd: 'echo "tools.nope(1)" …' } },
      {
        name: 'update_plan',
        args: {
          plan: [
            { step: 'One', status: 'completed' },
            { step: 'Two', status: 'pending' },
          ],
        },
      },
      { name: 'request_user_input', args: {} },
      { name: 'mcp__github__get_issue', args: { n: -2.5, ok: true, none: null } },
    ]);
  });

  it('never claims half a value, and survives anything', () => {
    expect(scriptCalls('tools.exec_command({cmd: "rm " + target, tty: true})')).toEqual([
      { name: 'exec_command', args: { tty: true } },
    ]);
    for (const bad of [
      'tools.x({',
      'tools.x("',
      'tools.x({a:[{b:',
      'tools.x({:::})',
      'tools.x(\\',
      'tools.x([,,,',
      'tools.x({a:)})',
      'tools.x(`${`',
      '',
    ]) {
      expect(() => scriptCalls(bad)).not.toThrow();
    }
    // random text from the alphabet that matters: always ends, never throws
    let seed = 7;
    const next = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff);
    const bits = [
      'tools.a(',
      '{',
      '}',
      '[',
      ']',
      '(',
      ')',
      '"',
      "'",
      '`',
      '${',
      ',',
      ':',
      '\\',
      'k',
      '1',
      '\n',
      '//',
      '/*',
      ' ',
    ];
    for (let i = 0; i < 3000; i++) {
      let text = 'tools.a(';
      for (let n = 0; n < 24; n++) text += bits[next() % bits.length];
      scriptCalls(text);
    }
  });

  it('reads the status line Codex puts over the output', () => {
    expect(
      scriptResult('Script running with cell ID 3\nWall time 30.0 seconds\nOutput:\nhalf'),
    ).toEqual({ status: 'running', cell: '3', body: 'half' });
    expect(scriptResult('Script completed\nWall time 0.1 seconds\nOutput:\n')).toEqual({
      status: 'completed',
      cell: null,
      body: '',
    });
    expect(scriptResult('Script terminated\n')?.status).toBe('failed');
    expect(scriptResult('step 1 of 3')).toBeNull();
  });
});

describe('who answers', () => {
  it('only a session that asks its owner waits for approvals', () => {
    const command = {
      name: 'exec_command',
      args: { cmd: 'x', sandbox_permissions: 'require_escalated' },
    };
    const waits = (c: Record<string, unknown>) => possibleWait(command, askPolicy(c)!) !== null;
    expect(waits({ approval_policy: 'on-request' })).toBe(true); // an older session does not name a reviewer
    expect(waits({ approval_policy: 'untrusted', approvals_reviewer: 'user' })).toBe(true);
    expect(waits({ approval_policy: 'never', approvals_reviewer: 'user' })).toBe(false);
    expect(waits({ approval_policy: 'on-request', approvals_reviewer: 'auto_review' })).toBe(false);
    expect(waits({ approval_policy: { granular: { sandbox_approval: true } } })).toBe(true);
    expect(waits({ approval_policy: { granular: { sandbox_approval: false, rules: true } } })).toBe(
      false,
    );
    expect(askPolicy({ model: 'x' })).toBeNull();
  });
});

describe('when a session waits', () => {
  it('a question waits at once, until it is answered', () => {
    const ask =
      open +
      call(2, 'request_user_input', {
        questions: [
          { id: 'db', header: 'Database', question: 'Which database should I use?', options: [] },
          { id: 'b', question: 'B?' },
        ],
      });
    expect(waitAt(ask, 2)).toEqual({
      waitId: 'c1',
      kind: 'question',
      text: 'Which database should I use? (+1 more)',
      since: T0 + 2000,
    });
    expect(waitAt(ask + output(90, '{"answers":{}}'), 91)).toBeNull();
    // also when Codex itself reviews approvals, and when it is asked from a script
    const auto =
      meta + started(0.5) + context({ approvals_reviewer: 'auto_review' }) + prompt(1, 'x');
    expect(
      waitAt(
        auto +
          script(2, 'await tools.message_user__request_user_input({questions:[{question:"Ok?"}]})'),
        3,
      )?.text,
    ).toBe('Ok?');
    // a question that does not block is not a wait
    expect(waitAt(open + call(2, 'request_user_input_async', { questions: [] }), 600)).toBeNull();
  });

  it('a script that wants out of the sandbox waits once a running command would have reported back', () => {
    const text = open + script(2, ESCALATED);
    expect(waitAt(text, 16)).toBeNull(); // it may simply run (an approval rule it already has)
    expect(waitAt(text, 18)).toMatchObject({
      kind: 'approval',
      text: 'Allow publishing the package to npm?',
      since: T0 + 2000,
    });
  });

  it('a script that came back was answered: it works on, and waits again only when a poll goes silent', () => {
    // Codex holds "Script running" back while a prompt is open, so this one had its yes by then
    const moved = open + script(2, ESCALATED) + scriptOutput(32, 'Script running with cell ID 7');
    expect(waitAt(moved, 33)).toBeNull();
    const polled =
      moved +
      call(34, 'wait', { cell_id: '7' }, 'w1') +
      output(44, 'Script running with cell ID 7\nWall time 10.0 seconds\nOutput:\n', 'w1') +
      call(45, 'wait', { cell_id: '7', yield_time_ms: 60000 }, 'w2');
    expect(waitAt(polled, 100)).toBeNull();
    expect(waitAt(polled, 111)).toMatchObject({ waitId: 'w2', since: T0 + 45_000 });
    expect(
      waitAt(
        polled +
          output(112, 'Script completed\nWall time 5.0 seconds\nOutput:\n+ demo@1.0.0', 'w2'),
        113,
      ),
    ).toBeNull();
    // the user sees the same work all along, not a tool called "wait"
    const tools = parserWith(polled).items.flatMap((i) =>
      i.kind === 'event' && i.event.type === 'tool_start' ? [i.event.payload.target] : [],
    );
    expect(tools).toEqual(['npm publish', 'npm publish', 'npm publish']);
  });

  it('the time of the commands before it counts', () => {
    const both = `await tools.exec_command({cmd:"npm test", yield_time_ms: 30000}); ${ESCALATED}`;
    const text = open + script(2, `// @exec: {"yield_time_ms": 90000}\n${both}`);
    expect(waitAt(text, 40)).toBeNull();
    expect(waitAt(text, 48)?.kind).toBe('approval');
    // but a script reports back after 30 s when nothing else is said, so its silence tells sooner
    expect(waitAt(open + script(2, both), 37)).toBeNull();
    expect(waitAt(open + script(2, both), 38)?.kind).toBe('approval');
  });

  it('what a script does after its yes is work: a loop, a longer poll, a build', () => {
    const slow = (code: string) => open + script(2, `// @exec: {"yield_time_ms": 300000}\n${code}`);
    for (const after of [
      'while (r.session_id) await tools.write_stdin({session_id: r.session_id, chars: ""});',
      'await tools.mcp__browser__open({url: "x"});',
      'await Promise.all(files.map((f) => tools.exec_command({cmd: f})));',
    ])
      expect(waitAt(slow(`${ESCALATED}\n${after}`), 200)).toBeNull();
    expect(waitAt(slow(`${ESCALATED}\nawait tools.exec_command({cmd:"npm run build"});`), 26)).toBe(
      null,
    );
    // a question it already got its answer to
    const asked = 'await tools.request_user_input({questions:[{question:"Ok?"}]}); await build();';
    expect(
      waitAt(open + script(2, asked) + scriptOutput(60, 'Script running with cell ID 3'), 61),
    ).toBeNull();
  });

  it('a script that ended with an error does not wait for the rest of the turn', () => {
    const failed =
      open +
      script(2, ESCALATED) +
      line(3, 'response_item', {
        type: 'custom_tool_call_output',
        call_id: 'c1',
        output: 'exec pragma must be valid JSON with supported fields',
      }) +
      line(3, 'event_msg', { type: 'token_count', info: null, rate_limits: null });
    expect(waitAt(failed, 60)).toBeNull();
    expect(parserWith(failed).items).toContainEqual({
      kind: 'event',
      event: { type: 'tool_result', payload: { toolUseId: 'c1', ok: false } },
    });
  });

  it('a call behind a slower one says nothing: its answer is written after that one', () => {
    const escalated = { cmd: 'git push', sandbox_permissions: 'require_escalated' };
    const beside =
      open +
      call(2, 'mcp__browser__open', {}, 'slow') +
      call(2, 'exec_command', escalated, 'push') +
      line(2, 'response_item', {
        type: 'custom_tool_call',
        name: 'apply_patch',
        input: '*** Begin Patch',
        call_id: 'patch',
      });
    expect(waitAt(beside, 300)).toBeNull();
    expect(waitAt(beside + output(300, 'ok', 'slow'), 301)).toMatchObject({ waitId: 'push' });
    // a question is still seen at once
    expect(waitAt(beside + call(3, 'request_user_input', {}, 'q'), 4)?.waitId).toBe('q');
  });

  it('commands that ask without saying so: a project that is not trusted, a dangerous one', () => {
    const plain = call(2, 'exec_command', { cmd: 'rm -rf dist' });
    const untrusted =
      meta + started(0.5) + context({ approval_policy: 'untrusted' }) + prompt(1, 'x');
    expect(waitAt(untrusted + plain, 16)).toBeNull();
    expect(waitAt(untrusted + plain, 18)).toMatchObject({ kind: 'approval', text: 'rm -rf dist' });
    expect(waitAt(open + plain, 30)).toBeNull();
    expect(waitAt(open + plain, 33)).toMatchObject({ kind: 'approval', text: 'rm -rf dist' });
    const inScript = script(2, 'text(await tools.exec_command({cmd:"rm -rf dist"}))');
    // (a script may be silent for 30 s: a build in it is not a wait)
    expect(waitAt(open + inScript, 52)).toBeNull();
    expect(waitAt(open + inScript, 54)?.text).toBe('rm -rf dist');
    const loop = `for (const f of files) { ${ESCALATED} }`;
    expect(waitAt(open + script(2, loop), 37)).toBeNull();
    expect(waitAt(open + script(2, loop), 39)?.kind).toBe('approval');
    // one with a time limit runs to that limit
    const limited = { cmd: 'npm run build', timeout_ms: 600_000 };
    expect(waitAt(open + call(2, 'exec_command', limited), 600)).toBeNull();
    expect(
      waitAt(
        open + call(2, 'exec_command', { ...limited, sandbox_permissions: 'require_escalated' }),
        600,
      ),
    ).toBeNull();
  });

  it('direct calls (older models): an escalated command, permissions, a patch', () => {
    expect(
      waitAt(
        open +
          call(2, 'exec_command', { cmd: 'git push', sandbox_permissions: 'require_escalated' }),
        18,
      )?.text,
    ).toBe('git push');
    expect(
      waitAt(
        open +
          call(2, 'shell', { command: ['bash', '-lc', 'npm i'], with_escalated_permissions: true }),
        18,
      )?.text,
    ).toBe('npm i');
    expect(
      waitAt(
        open + call(2, 'request_permissions', { reason: 'Read the logs folder', permissions: {} }),
        6,
      )?.text,
    ).toBe('Read the logs folder');
    const patch = line(2, 'response_item', {
      type: 'custom_tool_call',
      name: 'apply_patch',
      input: '*** Begin Patch',
      call_id: 'c1',
    });
    expect(waitAt(open + patch, 8)).toBeNull();
    expect(waitAt(open + patch, 13)?.kind).toBe('approval');
  });

  it('long work is never a wait: a slow command, an MCP tool, a helper, a poll', () => {
    for (const [name, args] of [
      ['shell', { command: 'cargo build' }],
      ['mcp__browser__open', {}],
      ['wait_agent', {}],
      ['write_stdin', { session_id: 1, yield_time_ms: 300000 }],
    ] as const)
      expect(waitAt(open + call(2, name, args), 600)).toBeNull();
    const build =
      open +
      call(2, 'exec_command', { cmd: 'npm run build' }) +
      output(12, 'Process running with session ID 4\nOutput:\n');
    expect(waitAt(build, 600)).toBeNull();
    expect(
      waitAt(build + call(13, 'write_stdin', { session_id: 4, yield_time_ms: 300000 }, 'p'), 600),
    ).toBeNull();
  });

  it('nothing waits once the turn is over', () => {
    const text =
      open +
      script(2, ESCALATED) +
      line(20, 'event_msg', { type: 'turn_aborted', reason: 'interrupted' });
    expect(waitAt(text, 60)).toBeNull();
  });
});

describe('what scripts did', () => {
  it('shows the command, the changed files and the plan, not the program', () => {
    const { items } = parserWith(
      open +
        script(
          2,
          'await tools.update_plan({plan:[{step:"Fix",status:"in_progress"}]}); const p = `*** Begin Patch\n*** Update File: src/a.ts\n@@\n-x\n+y\n*** End Patch`; text(await tools.apply_patch(p));',
        ) +
        line(3, 'event_msg', {
          type: 'patch_apply_end',
          call_id: 'nested-1',
          success: true,
          changes: { 'C:\\work\\demo\\src\\a.ts': { type: 'update' } },
        }) +
        scriptOutput(3, 'Script completed', 'done'),
    );
    const events = items.flatMap((i) => (i.kind === 'event' ? [i.event] : []));
    expect(events.find((e) => e.type === 'tool_start')?.payload).toMatchObject({
      tool: 'Edit',
      target: 'src/a.ts',
    });
    expect(events.filter((e) => e.type === 'file_write').map((e) => e.payload)).toEqual([
      { path: 'src\\a.ts' },
    ]);
    expect(events.find((e) => e.type === 'todos_update')?.payload).toEqual({
      todos: [{ content: 'Fix', status: 'in_progress' }],
    });
  });

  it('a test passes or fails only when the output says so', () => {
    const run = (body: string, status = 'Script completed') =>
      parserWith(
        open +
          script(2, 'text(await tools.exec_command({cmd:"npm test"}))') +
          scriptOutput(9, status, body),
      ).items.flatMap((i) =>
        i.kind === 'event' && i.event.type === 'test_result' ? [i.event.payload.passed] : [],
      );
    expect(run('{"output":"1 failed","exit_code":1}')).toEqual([false]);
    expect(run('{"output":"ok","exit_code": 0}')).toEqual([true]);
    expect(run('ran some tests')).toEqual([]);
    expect(run('', 'Script running with cell ID 2')).toEqual([]);
    // a direct command that still runs has no result yet either (it used to count as passed)
    const direct = parserWith(
      open +
        call(2, 'exec_command', { cmd: 'npm test' }) +
        output(12, 'Wall time: 10.0 seconds\nProcess running with session ID 4\nOutput:\n'),
    ).items;
    expect(direct.some((i) => i.kind === 'event' && i.event.type === 'test_result')).toBe(false);
  });

  it("a script's own progress note does not end it", () => {
    const text =
      open +
      script(2, ESCALATED) +
      line(5, 'response_item', {
        type: 'custom_tool_call_output',
        call_id: 'c1',
        output: 'step 1 of 3',
      });
    expect(waitAt(text, 20)?.kind).toBe('approval');
  });
});

const tokens = (
  s: number,
  percent: number,
  opts: { weekly?: number; reached?: string | null; resets?: number } = {},
) =>
  line(s, 'event_msg', {
    type: 'token_count',
    info: null,
    rate_limits: {
      limit_id: 'codex',
      primary: {
        used_percent: percent,
        window_minutes: 300,
        resets_at: opts.resets ?? T0 / 1000 + 7200,
      },
      secondary: {
        used_percent: opts.weekly ?? 10,
        window_minutes: 10080,
        resets_at: T0 / 1000 + 400000,
      },
      rate_limit_reached_type: opts.reached ?? null,
    },
  });
const limitsOf = (items: MonitorItem[]) =>
  items.flatMap((i) =>
    i.kind === 'event' && i.event.type === 'usage_limit' ? [i.event.payload] : [],
  );
const endsOf = (items: MonitorItem[]) =>
  items.flatMap((i) => (i.kind === 'turn_end' ? [i.reason] : []));

describe('plan limits in a session file', () => {
  it('warns once per window from 90%, also when the reset time wobbles', () => {
    const { items } = parserWith(
      open +
        tokens(2, 80) +
        tokens(3, 91) +
        tokens(4, 93, { resets: T0 / 1000 + 7203 }) +
        tokens(5, 95, { weekly: 97 }),
    );
    expect(limitsOf(items)).toEqual([
      { status: 'warning', resetsAt: T0 + 7_200_000, limitType: 'five_hour' },
      { status: 'warning', resetsAt: T0 + 400_000_000, limitType: 'seven_day' },
    ]);
  });

  it('a turn the limit ended is a refusal with the reset time, and not "Done"', () => {
    const { items } = parserWith(
      open +
        tokens(3, 100, { reached: 'rate_limit_reached' }) +
        line(4, 'event_msg', {
          type: 'task_complete',
          last_agent_message: null,
          error: {
            message: 'You’ve hit your usage limit.',
            codex_error_info: 'usage_limit_exceeded',
          },
        }),
    );
    expect(limitsOf(items).at(-1)).toEqual({
      status: 'rejected',
      resetsAt: T0 + 7_200_000,
      limitType: 'five_hour',
    });
    expect(endsOf(items)).toEqual(['error']);
  });

  it('an older Codex that says nothing at the end is understood too; one that went on is not refused', () => {
    const done = (last: string | null) =>
      line(4, 'event_msg', { type: 'task_complete', last_agent_message: last });
    expect(
      endsOf(
        parserWith(open + tokens(3, 100, { reached: 'rate_limit_reached' }) + done(null)).items,
      ),
    ).toEqual(['error']);
    const paid = parserWith(
      open + tokens(3, 100, { reached: 'rate_limit_reached' }) + done('Finished.'),
    ).items;
    expect(endsOf(paid)).toEqual(['done']);
    expect(limitsOf(paid).map((l) => l.status)).toEqual(['warning']);
  });

  it('out of credits: a refusal with no made-up time; another error is an error', () => {
    const credits = parserWith(
      open +
        tokens(3, 40, { reached: 'workspace_member_credits_depleted' }) +
        line(4, 'event_msg', {
          type: 'task_complete',
          error: {
            message: 'Your workspace is out of credits.',
            codex_error_info: 'usage_limit_exceeded',
          },
        }),
    ).items;
    expect(limitsOf(credits).at(-1)).toEqual({ status: 'rejected' });
    const other = parserWith(
      open +
        line(4, 'event_msg', {
          type: 'task_complete',
          error: {
            message: 'stream disconnected',
            codex_error_info: { response_stream_disconnected: {} },
          },
        }),
    ).items;
    expect(limitsOf(other)).toEqual([]);
    expect(endsOf(other)).toEqual(['error']);
    expect(other).toContainEqual({
      kind: 'event',
      event: { type: 'error', payload: { message: 'stream disconnected' } },
    });
  });
});

function rig(first: string, extra: Record<string, string> = {}) {
  const now = { t: T0 + 3000 };
  const root = '/home/me/.codex';
  const file = `${root}/sessions/2026/12/21/rollout-2026-12-21T10-00-00-${ID}.jsonl`;
  const files = new Map<string, { text: string; mtimeMs: number }>([
    [file, { text: first, mtimeMs: now.t }],
  ]);
  for (const [name, text] of Object.entries(extra))
    files.set(`${root}/${name}`, { text, mtimeMs: now.t });
  const norm = (p: string) => p.replace(/\\/g, '/');
  const unreadable = new Set<string>();
  const leftover = new Set<string>();
  const fs: MonitorFs = {
    readdir: async (dir) => [
      ...new Set(
        [...files.keys()]
          .filter((p) => p.startsWith(norm(dir) + '/'))
          .map((p) => p.slice(norm(dir).length + 1).split('/')[0] as string),
      ),
    ],
    stat: async (path) => {
      const f = files.get(norm(path));
      if (f) return { mtimeMs: f.mtimeMs, size: Buffer.byteLength(f.text), dir: false };
      return [...files.keys()].some((p) => p.startsWith(norm(path) + '/'))
        ? { mtimeMs: 0, size: 0, dir: true }
        : null;
    },
    read: async (path, from, length) => {
      if (unreadable.has(norm(path))) throw new Error('EBUSY');
      return Buffer.from(files.get(norm(path))?.text ?? '').subarray(from, from + length);
    },
    locked: async (path) => !leftover.has(norm(path)),
  };
  const events: RawAgentEvent[] = [];
  const removed: string[] = [];
  let state: ReturnType<typeof createAgentState> | null = null;
  let aliases: Record<string, string> = {};
  let seq = 0;
  const monitor = new EngineSessionMonitor({
    host: {
      addExternal: (config: AgentConfig) => {
        state = createAgentState(config, [], 0);
        return true;
      },
      removeExternal: (id) => void removed.push(id),
      publishExternal: (e) => {
        events.push(e);
        state = reduceAgent(state!, { ...e, seq: ++seq, ts: now.t } as AgentEvent);
      },
      updateExternal: (_id, patch) => {
        if (patch.name !== undefined)
          state = { ...state!, config: { ...state!.config, name: patch.name } };
      },
    },
    scheduler: new ManualScheduler(),
    getMode: () => 'on',
    getRoomFolders: () => [],
    isOwnSession: () => false,
    codexHome: root,
    getAliases: () => aliases,
    saveAlias: (id, alias) => (aliases = alias === null ? {} : { [id]: alias }),
    now: () => now.t,
    fs,
    zstd: null,
  });
  const write = (text: string) => {
    const f = files.get(file)!;
    f.text += text;
    f.mtimeMs = now.t;
  };
  return {
    monitor,
    files,
    file,
    root,
    events,
    removed,
    unreadable,
    leftover,
    now,
    write,
    state: () => state!,
    to: (s: number) => (now.t = T0 + s * 1000),
  };
}
const waits = (events: RawAgentEvent[]) =>
  events
    .filter((e) => e.type === 'terminal_wait')
    .map((e) => (e.payload as { waiting: boolean }).waiting);

describe('a watched Codex session', () => {
  it('raises its hand while it is silent at a prompt, once, and lowers it when it goes on', async () => {
    const r = rig(open + script(2, ESCALATED));
    await r.monitor.scanNow();
    expect(r.state().visual).toBe('running');
    r.to(19);
    await r.monitor.readNow(); // nothing new was written
    expect(r.state()).toMatchObject({
      visual: 'needs_approval',
      label: expect.stringMatching(/^Approve: Allow publishing/),
      pendingApprovals: [],
    });
    expect(r.state().terminalWait?.ts).toBe(T0 + 2000);
    r.to(25);
    await r.monitor.readNow();
    await r.monitor.scanNow();
    expect(waits(r.events)).toEqual([true]);
    r.to(33);
    r.write(
      scriptOutput(32, 'Script running with cell ID 7') + call(33, 'wait', { cell_id: '7' }, 'w1'),
    );
    await r.monitor.readNow();
    expect(r.state()).toMatchObject({ visual: 'running', terminalWait: null });
    r.to(40);
    r.write(output(39, 'Script completed\nWall time 6.0 seconds\nOutput:\nok', 'w1'));
    await r.monitor.readNow();
    expect(r.state().terminalWait ?? null).toBeNull();
    expect(r.state().visual).not.toBe('needs_approval');
    expect(r.events.some((e) => e.type === 'tool_request')).toBe(false); // never a card Crew could not answer
  });

  it('shows a question it finds already waiting', async () => {
    const r = rig(
      open + call(2, 'request_user_input', { questions: [{ question: 'Postgres or SQLite?' }] }),
    );
    await r.monitor.scanNow();
    expect(r.state().label).toBe('Asks: Postgres or SQLite?');
  });

  it('a session waiting for hours stays while Codex holds it open, and leaves when it is closed', async () => {
    const lock = `thread-writer-locks/${ID}.lock`;
    const ask = open + call(2, 'request_user_input', { questions: [{ question: 'Go?' }] });
    const r = rig(ask, { [lock]: '', 'thread-writer-locks/.coordination.lock': '' });
    await r.monitor.scanNow();
    r.now.t += 2 * 60 * 60_000;
    await r.monitor.scanNow();
    expect(r.removed).toEqual([]);
    expect(r.state().visual).toBe('needs_approval');
    // the window is closed at the prompt: no hand stays up
    r.files.delete(`${r.root}/${lock}`);
    await r.monitor.readNow();
    expect(r.state()).toMatchObject({ visual: 'idle', busy: false });
    await r.monitor.scanNow();
    expect(r.removed).toHaveLength(1);
    // and never longer than the cap
    const long = rig(ask, { [lock]: '' });
    await long.monitor.scanNow();
    long.now.t += WAIT_KEEP_MS + 60_000;
    await long.monitor.scanNow();
    expect(long.removed).toHaveLength(1);
  });

  it('a refused turn found at start shows the limit; one whose limit has reset does not', async () => {
    const refused =
      open +
      tokens(3, 100, { reached: 'rate_limit_reached' }) +
      line(4, 'event_msg', {
        type: 'task_complete',
        error: {
          message: 'You’ve hit your usage limit.',
          codex_error_info: 'usage_limit_exceeded',
        },
      });
    const r = rig(refused);
    await r.monitor.scanNow();
    expect(r.state()).toMatchObject({
      visual: 'error',
      busy: false,
      limit: { status: 'rejected', resetsAt: T0 + 7_200_000 },
    });
    expect(r.state().label).toMatch(/^Usage limit reached · resets/);
    const late = rig(refused);
    late.now.t = T0 + 7_300_000;
    late.files.get(late.file)!.mtimeMs = late.now.t;
    await late.monitor.scanNow();
    expect(late.state().visual).toBe('idle');
  });

  it("takes the owner's name from Codex, then from Crew, and gives the derived one back", async () => {
    const r = rig(open);
    await r.monitor.scanNow();
    const id = r.state().config.id;
    expect(r.state().config.name).toBe('Ship it');
    r.files.set(`${r.root}/session_index.jsonl`, {
      text: `{"id":"${ID}","thread_name":"Old","updated_at":"x"}\n{"id":"${ID}","thread_name":"Release work","updated_at":"y"}\n`,
      mtimeMs: r.now.t,
    });
    await r.monitor.scanNow();
    expect(r.state().config.name).toBe('Release work');
    expect(r.monitor.renameSession(id, '  Shipping ')).toEqual({ ok: true });
    expect(r.state().config.name).toBe('Shipping');
    expect(r.monitor.renameSession(id, 'x'.repeat(41))).toMatchObject({ ok: false });
    expect(r.monitor.renameSession(id, '')).toEqual({ ok: true });
    expect(r.state().config.name).toBe('Release work');
    expect(r.monitor.renameSession('ext-claude', 'x')).toBeNull();
  });
});

describe('which file is which session', () => {
  const other = (id: string, extra: Record<string, unknown> = {}) =>
    line(0, 'session_meta', {
      id,
      cwd: 'C:\\work\\demo',
      originator: 'codex_cli_rs',
      source: 'cli',
      ...extra,
    });
  const shownId = (r: ReturnType<typeof rig>) => r.state().config.external?.sessionId;

  it('a fork is its own session, not the one it was copied from', async () => {
    // the parent's first line is copied behind the fork's own; here the parent was a headless run
    const parent = other('01a2ffff-0000-7000-8000-000000000009', { source: 'exec' });
    const r = rig(meta + parent + started(0.5) + context() + prompt(1, 'Ship it'));
    await r.monitor.scanNow();
    expect(shownId(r)).toBe(ID);
  });

  it('a session that began weeks ago and goes on today is found by its lock', async () => {
    const old = '019a0000-0000-7000-8000-000000000005';
    const day = sessionDayFolders(old)[0]!.replace(/\\/g, '/');
    const r = rig(line(0, 'session_meta', { id: 'x', source: 'exec' }), {
      [`sessions/${day}/rollout-2025-10-19T10-00-00-${old}.jsonl`]: other(old) + prompt(1, 'Go on'),
      [`thread-writer-locks/${old}.lock`]: '',
    });
    for (const d of ['18', '19', '20'])
      r.files.set(`${r.root}/sessions/2026/12/${d}/x`, { text: '', mtimeMs: 0 });
    await r.monitor.scanNow();
    expect(shownId(r)).toBe(old);
  });

  it('many helpers at work do not push their session out', async () => {
    const helpers = Object.fromEntries(
      Array.from({ length: 20 }, (_, i) => [
        `sessions/2026/12/21/rollout-2026-12-21T10-01-${10 + i}-h${i}.jsonl`,
        other(`h${i}`, { source: { subagent: { thread_spawn: {} } } }),
      ]),
    );
    const r = rig(open, helpers);
    r.files.get(r.file)!.mtimeMs -= 60_000;
    await r.monitor.scanNow();
    expect(shownId(r)).toBe(ID);
    await r.monitor.scanNow();
    expect(r.removed).toEqual([]);
  });

  it('a second file under the same id takes over from the first', async () => {
    const r = rig(open + call(2, 'request_user_input', {}));
    await r.monitor.scanNow();
    expect(r.state().visual).toBe('needs_approval');
    r.to(60);
    r.files.set(`${r.root}/sessions/2026/12/21/rollout-2026-12-21T10-01-00-${ID}.jsonl`, {
      text: meta + started(50) + context() + prompt(50, 'Another way'),
      mtimeMs: r.now.t,
    });
    await r.monitor.scanNow();
    expect(r.removed).toHaveLength(1);
    expect(r.state()).toMatchObject({ busy: true, config: { name: 'Another way' } });
    await r.monitor.scanNow();
    expect(r.monitor.shownAgentIds()).toHaveLength(1);
  });
});

describe('a session that is closed', () => {
  const lock = `thread-writer-locks/${ID}.lock`;

  it('in the middle of its turn: it is not "working" any more', async () => {
    const r = rig(open, { [lock]: '' });
    await r.monitor.scanNow();
    expect(r.state().busy).toBe(true);
    r.files.delete(`${r.root}/${lock}`);
    r.files.set(`${r.root}/thread-writer-locks/.coordination.lock`, { text: '', mtimeMs: 0 });
    await r.monitor.scanNow();
    expect(r.state()).toMatchObject({ busy: false, label: 'Stopped' });
    // one Codex never locked (an older Codex beside a newer one) is not judged by that
    const older = rig(open, { 'thread-writer-locks/.coordination.lock': '' });
    await older.monitor.scanNow();
    await older.monitor.scanNow();
    expect(older.state().busy).toBe(true);
  });

  it('by closing its window at the prompt: the lock file stays behind, and nobody is waited for', async () => {
    const r = rig(open + call(2, 'request_user_input', {}), { [lock]: '' });
    await r.monitor.scanNow();
    expect(r.state().visual).toBe('needs_approval');
    r.leftover.add(`${r.root}/${lock}`);
    await r.monitor.readNow();
    expect(r.state()).toMatchObject({ busy: false, visual: 'idle' });
  });
});

describe('what a file says when Crew finds it', () => {
  it('a big file: a question from the part that was skipped is not still open', async () => {
    const filler = line(3, 'world_state', { text: 'x'.repeat(1000) }).repeat(9000);
    const r = rig(
      open +
        call(2, 'request_user_input', { questions: [{ question: 'Old?' }] }) +
        filler +
        line(5, 'response_item', { type: 'reasoning' }),
    );
    await r.monitor.scanNow();
    expect(r.state()).toMatchObject({ busy: true });
    expect(r.state().terminalWait ?? null).toBeNull();
  });

  it('a turn the owner stopped is not "Done"', async () => {
    const r = rig(
      open +
        line(2, 'response_item', {
          type: 'message',
          role: 'assistant',
          content: [{ text: 'Half' }],
        }) +
        line(3, 'event_msg', { type: 'turn_aborted', reason: 'interrupted' }),
    );
    await r.monitor.scanNow();
    expect(r.state()).toMatchObject({ visual: 'idle', label: 'Stopped' });
  });

  it('a turn stopped by an error says so', () => {
    const { items } = parserWith(
      open +
        line(3, 'event_msg', {
          type: 'turn_aborted',
          reason: 'interrupted',
          error: { message: 'Blocked by policy' },
        }),
    );
    expect(endsOf(items)).toEqual(['error']);
  });

  it('the newer history format keeps the prompt in an item of its own', () => {
    const { items } = parserWith(
      meta +
        started(0.5) +
        line(1, 'response_item', {
          type: 'message',
          role: 'user',
          content: [{ text: '<image name=[Image #1]>' }, { text: 'Fix this' }],
        }) +
        line(1, 'event_msg', {
          type: 'item_completed',
          item: {
            type: 'UserMessage',
            id: 'u',
            content: [
              { type: 'local_image', path: 'a.png' },
              { type: 'text', text: 'Fix this' },
            ],
          },
        }),
    );
    expect(items).toContainEqual({ kind: 'turn_start', prompt: 'Fix this' });
  });

  it('shows the sessions also while the file with their names cannot be read', async () => {
    const r = rig(open, { 'session_index.jsonl': 'x' });
    r.unreadable.add(`${r.root}/session_index.jsonl`);
    await r.monitor.scanNow();
    expect(r.monitor.shownAgentIds()).toHaveLength(1);
  });
});
