import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { PermissionProfile } from '@shared/agent';
import type { AgentEvent, RawAgentEvent, TodoItem } from '@shared/events';
import {
  DEFAULT_CONTEXT_WINDOW,
  MAX_OUTPUT_TAIL,
  StreamParser,
  looksLikeUsageLimit,
  outputTail,
  type StreamParserOptions,
} from './streamParser';

const WS = 'C:\\ws';
const ESC = String.fromCharCode(27);

const fixture = () => readFileSync(join(__dirname, 'fixtures', 'utility-events.jsonl'), 'utf8');

function make(options: Partial<StreamParserOptions> & { profile?: PermissionProfile } = {}) {
  const events: RawAgentEvent[] = [];
  const parser = new StreamParser({
    agentId: 'a1',
    turnId: 't1',
    workspace: WS,
    profile: 'ask',
    emit: (e) => events.push(e),
    now: () => new Date(2026, 10, 18, 12, 0).getTime(),
    ...options,
  });
  return { parser, events };
}

const line = (o: unknown) => JSON.stringify(o) + '\n';
const of = <K extends AgentEvent['type']>(events: RawAgentEvent[], type: K) =>
  events.filter((e) => e.type === type).map((e) => e.payload as never) as Extract<
    RawAgentEvent,
    { type: K }
  >['payload'][];
const types = (events: RawAgentEvent[]) => events.map((e) => e.type);

const assistant = (content: unknown[], extra: Record<string, unknown> = {}, id = 'msg_1') =>
  line({ type: 'assistant', message: { id, role: 'assistant', content }, ...extra });
const toolUse = (id: string, name: string, input: Record<string, unknown>) => ({
  type: 'tool_use',
  id,
  name,
  input,
});
const toolResult = (id: string, content: unknown, extra: Record<string, unknown> = {}) =>
  line({
    type: 'user',
    message: { content: [{ type: 'tool_result', tool_use_id: id, content, ...extra }] },
    parent_tool_use_id: null,
  });
const result = (extra: Record<string, unknown> = {}) =>
  line({ type: 'result', subtype: 'success', is_error: false, result: 'ok', ...extra });

describe('fixture: utility-events (TodoWrite, long Bash output, rate limit, compaction)', () => {
  const { parser, events } = make();
  parser.push(fixture());
  parser.end();

  it('announces the model once', () => {
    expect(of(events, 'model_info')).toEqual([{ model: 'claude-sonnet-5-5' }]);
    expect(events.findIndex((e) => e.type === 'model_info')).toBe(0); // from system/init
  });

  it('reports the TodoWrite list', () => {
    const [todos, ...more] = of(events, 'todos_update');
    expect(more).toEqual([]);
    expect(todos?.todos).toEqual([
      {
        content: 'Fix the saved draft bug',
        status: 'in_progress',
        activeForm: 'Fixing the saved draft bug',
      },
      { content: 'Run the tests', status: 'pending', activeForm: 'Running the tests' },
      { content: 'Update the changelog', status: 'pending', activeForm: 'Updating the changelog' },
    ]);
  });

  it('reports no tool_output for the TodoWrite result', () => {
    expect(of(events, 'tool_output').map((o) => o.toolUseId)).toEqual([
      'toolu_test1',
      'toolu_test2',
    ]);
  });

  it('keeps the last 4 KB of the long output, without color codes, ending with the failure', () => {
    const [failing, passing] = of(events, 'tool_output');
    expect(failing?.tool).toBe('Bash');
    expect(failing?.isError).toBe(true);
    expect(failing?.tail.length).toBeLessThanOrEqual(MAX_OUTPUT_TAIL);
    expect(failing?.tail.length).toBeGreaterThan(3000);
    expect(failing?.tail).not.toContain(ESC);
    expect(failing?.tail).toMatch(/^ ✓ +src\/feature\d+\.test\.ts/); // starts on a whole line
    expect(failing?.tail.endsWith('npm ERR! Test failed.  See above for more details.')).toBe(true);
    expect(passing).toMatchObject({ isError: false, tail: expect.stringContaining('600 passed') });
  });

  it('sends the output just before its tool_result, and the test result just after', () => {
    const t = types(events);
    const first = t.indexOf('tool_output');
    expect(t.slice(first, first + 3)).toEqual(['tool_output', 'tool_result', 'test_result']);
  });

  it('reports a failing then a passing test run', () => {
    expect(of(events, 'test_result')).toEqual([
      { toolUseId: 'toolu_test1', command: 'npm test', passed: false },
      { toolUseId: 'toolu_test2', command: 'npm test', passed: true },
    ]);
  });

  it('warns about the usage limit, converting the reset time to milliseconds', () => {
    expect(of(events, 'usage_limit')).toEqual([
      { status: 'warning', resetsAt: 1795428000 * 1000, limitType: 'five_hour' },
    ]);
  });

  it('reports the compaction once (the boundary ends it, the null status adds nothing)', () => {
    expect(of(events, 'compaction')).toEqual([
      { phase: 'start' },
      { phase: 'end', preTokens: 155000 },
    ]);
  });

  it('follows the context: input + cache read + cache write of each top-level message', () => {
    const usage = of(events, 'context_usage');
    expect(usage[0]).toEqual({ used: 3 + 20000 + 1500, window: DEFAULT_CONTEXT_WINDOW });
    expect(usage.at(-1)).toEqual({ used: 2 + 9500 + 300, window: DEFAULT_CONTEXT_WINDOW });
    // the same usage repeated by a message's other blocks is not repeated
    const used = usage.map((u) => u.used);
    expect(new Set(used).size).toBe(used.length);
  });

  it('still ends with one done turn_end carrying the real window', () => {
    expect(of(events, 'turn_end')).toHaveLength(1);
    expect(events.at(-1)).toMatchObject({
      type: 'turn_end',
      payload: { reason: 'done', contextWindow: 200000 },
    });
  });

  it('gives identical events however the bytes are split', () => {
    for (const size of [1, 13, 500]) {
      const split = make();
      const text = fixture();
      for (let i = 0; i < text.length; i += size) split.parser.push(text.slice(i, i + size));
      split.parser.end();
      expect(split.events).toEqual(events);
    }
  });
});

describe('todos_update', () => {
  it('TodoWrite replaces the list; bad entries are skipped and statuses default to pending', () => {
    const { parser, events } = make();
    parser.push(
      assistant([
        toolUse('t1', 'TodoWrite', {
          todos: [
            { content: 'One', status: 'completed' },
            { content: 'Two', status: 'weird' },
            { status: 'pending' },
            'nonsense',
            { content: 'Three', status: 'in_progress', active_form: 'Doing three' },
          ],
        }),
      ]),
    );
    expect(of(events, 'todos_update')).toEqual([
      {
        todos: [
          { content: 'One', status: 'completed' },
          { content: 'Two', status: 'pending' },
          { content: 'Three', status: 'in_progress', activeForm: 'Doing three' },
        ],
      },
    ]);
    // the planning tool still shows as a tool for the character (whiteboard)
    expect(of(events, 'tool_start')[0]).toMatchObject({ tool: 'TodoWrite' });
  });

  it('a malformed TodoWrite gives an empty list instead of throwing', () => {
    const { parser, events } = make();
    parser.push(assistant([toolUse('t1', 'TodoWrite', { todos: 'nope' })]));
    expect(of(events, 'todos_update')).toEqual([{ todos: [] }]);
  });

  it('in the ask profile (hooks) nothing is reported until the tool is allowed', () => {
    const { parser, events } = make({ hooks: true });
    parser.push(
      assistant([toolUse('t1', 'TodoWrite', { todos: [{ content: 'A', status: 'pending' }] })]),
    );
    expect(events).toEqual([]);
    parser.toolAllowed('t1', 'TodoWrite', { todos: [{ content: 'A', status: 'pending' }] });
    expect(types(events)).toEqual(['tool_start', 'todos_update']);
  });

  it('a TodoWrite that was never allowed reports nothing, even with a result', () => {
    const { parser, events } = make({ hooks: true });
    parser.push(
      assistant([toolUse('t1', 'TodoWrite', { todos: [{ content: 'A', status: 'pending' }] })]),
    );
    parser.push(toolResult('t1', 'denied', { is_error: true }));
    expect(of(events, 'todos_update')).toEqual([]);
    expect(of(events, 'tool_output')).toEqual([]);
  });

  it("a subagent's TodoWrite is tagged with its parent (the reducer ignores it)", () => {
    const { parser, events } = make();
    parser.push(
      assistant([toolUse('s1', 'TodoWrite', { todos: [{ content: 'X', status: 'pending' }] })], {
        parent_tool_use_id: 'task1',
      }),
    );
    expect(events.find((e) => e.type === 'todos_update')?.parentId).toBe('task1');
  });

  describe('TaskCreate / TaskUpdate (the task tools newer models use)', () => {
    const create = (id: string, subject: string, activeForm?: string) =>
      assistant([
        toolUse(id, 'TaskCreate', {
          subject,
          description: 'd',
          ...(activeForm ? { activeForm } : {}),
        }),
      ]);
    const created = (toolUseId: string, taskId: string) =>
      line({
        type: 'user',
        message: {
          content: [
            { type: 'tool_result', tool_use_id: toolUseId, content: `Task #${taskId} created` },
          ],
        },
        tool_use_result: { task: { id: taskId, subject: 's' } },
        parent_tool_use_id: null,
      });

    it('builds the list from TaskCreate results and edits it with TaskUpdate', () => {
      const { parser, events } = make();
      parser.push(create('c1', 'Write the parser', 'Writing the parser'));
      expect(of(events, 'todos_update')).toEqual([]); // the id is not known yet
      parser.push(created('c1', '1'));
      parser.push(create('c2', 'Test it'));
      parser.push(created('c2', '2'));
      parser.push(assistant([toolUse('u1', 'TaskUpdate', { taskId: '1', status: 'in_progress' })]));
      parser.push(assistant([toolUse('u2', 'TaskUpdate', { id: 2, status: 'completed' })]));
      const lists = of(events, 'todos_update').map((u) => u.todos);
      expect(lists).toHaveLength(4);
      expect(lists[1]).toEqual([
        {
          content: 'Write the parser',
          status: 'pending',
          activeForm: 'Writing the parser',
          id: '1',
        },
        { content: 'Test it', status: 'pending', id: '2' },
      ]);
      expect(lists[3]?.map((t) => [t.id, t.status])).toEqual([
        ['1', 'in_progress'],
        ['2', 'completed'],
      ]);
    });

    it('status "deleted" removes a task; unknown ids change nothing', () => {
      const { parser, events } = make();
      parser.push(create('c1', 'A'));
      parser.push(created('c1', '1'));
      parser.push(assistant([toolUse('u0', 'TaskUpdate', { taskId: '99', status: 'completed' })]));
      expect(of(events, 'todos_update')).toHaveLength(1);
      parser.push(assistant([toolUse('u1', 'TaskUpdate', { taskId: '1', status: 'deleted' })]));
      expect(of(events, 'todos_update').at(-1)).toEqual({ todos: [] });
    });

    it('a failed TaskCreate adds nothing; the id falls back to the result text', () => {
      const { parser, events } = make();
      parser.push(create('c1', 'A'));
      parser.push(toolResult('c1', 'boom', { is_error: true }));
      expect(of(events, 'todos_update')).toEqual([]);
      parser.push(create('c2', 'B'));
      parser.push(toolResult('c2', 'Task #7 created successfully: B'));
      expect(of(events, 'todos_update')[0]?.todos[0]).toMatchObject({ content: 'B', id: '7' });
    });

    it('later turns of a session find earlier tasks (initialTodos)', () => {
      const seeded: TodoItem[] = [{ content: 'Old', status: 'pending', id: '3' }];
      const { parser, events } = make({ initialTodos: seeded });
      parser.push(assistant([toolUse('u1', 'TaskUpdate', { taskId: '3', status: 'completed' })]));
      expect(of(events, 'todos_update')[0]?.todos).toEqual([
        { content: 'Old', status: 'completed', id: '3' },
      ]);
    });
  });
});

describe('tool_output', () => {
  it('is sent for commands and other tools, with the tool name and error flag', () => {
    const { parser, events } = make();
    parser.push(assistant([toolUse('r1', 'Read', { file_path: 'C:\\ws\\a.txt' })]));
    parser.push(
      toolResult('r1', [
        { type: 'text', text: 'line one' },
        { type: 'text', text: 'line two' },
      ]),
    );
    expect(of(events, 'tool_output')).toEqual([
      { toolUseId: 'r1', tail: 'line one\nline two', tool: 'Read', isError: false },
    ]);
  });

  it('works for PowerShell and strips colors and carriage returns', () => {
    const { parser, events } = make();
    parser.push(assistant([toolUse('p1', 'PowerShell', { command: 'Get-Date' })]));
    parser.push(toolResult('p1', `${ESC}[1;31mred${ESC}[0m\r\nplain\r\n`));
    expect(of(events, 'tool_output')[0]).toMatchObject({ tail: 'red\nplain', tool: 'PowerShell' });
  });

  it('keeps only the end of huge output (and never starts inside an emoji)', () => {
    expect(outputTail('x'.repeat(10_000)).length).toBe(MAX_OUTPUT_TAIL);
    const emoji = '😀'.repeat(5000);
    const tail = outputTail(emoji);
    expect(tail.length).toBeLessThanOrEqual(MAX_OUTPUT_TAIL);
    expect(/^[\uDC00-\uDFFF]/.test(tail)).toBe(false);
    expect(outputTail('short\n')).toBe('short');
  });

  it('skips empty output, planning tools and subagent reports', () => {
    const { parser, events } = make();
    parser.push(assistant([toolUse('b1', 'Bash', { command: 'true' })]));
    parser.push(toolResult('b1', ''));
    parser.push(assistant([toolUse('a1', 'Agent', { description: 'Help' })]));
    parser.push(toolResult('a1', 'The report'));
    expect(of(events, 'tool_output')).toEqual([]);
  });

  it('carries the parent id of a subagent tool', () => {
    const { parser, events } = make();
    parser.push(
      assistant([toolUse('b1', 'Bash', { command: 'ls' })], { parent_tool_use_id: 'task1' }),
    );
    parser.push(
      line({
        type: 'user',
        parent_tool_use_id: 'task1',
        message: { content: [{ type: 'tool_result', tool_use_id: 'b1', content: 'a b c' }] },
      }),
    );
    expect(events.find((e) => e.type === 'tool_output')?.parentId).toBe('task1');
  });
});

describe('model_info and context_usage', () => {
  it('takes the model from an assistant message when it changes, never from <synthetic>', () => {
    const { parser, events } = make();
    const msg = (model: string, id: string) =>
      line({
        type: 'assistant',
        message: { id, model, content: [{ type: 'text', text: 'hi' }] },
        parent_tool_use_id: null,
      });
    parser.push(msg('claude-haiku-5-5', 'm1'));
    parser.push(msg('claude-haiku-5-5', 'm2'));
    parser.push(msg('<synthetic>', 'm3'));
    parser.push(msg('claude-opus-5-5', 'm4'));
    expect(of(events, 'model_info')).toEqual([
      { model: 'claude-haiku-5-5' },
      { model: 'claude-opus-5-5' },
    ]);
  });

  it("ignores a subagent's model and context (it has its own)", () => {
    const { parser, events } = make();
    parser.push(
      line({
        type: 'assistant',
        message: {
          id: 's1',
          model: 'claude-haiku-5-5',
          content: [{ type: 'text', text: 'x' }],
          usage: { input_tokens: 9000 },
        },
        parent_tool_use_id: 'task1',
      }),
    );
    expect(of(events, 'model_info')).toEqual([]);
    expect(of(events, 'context_usage')).toEqual([]);
  });

  it('uses the window from an earlier turn, and corrects it when the result reports another', () => {
    const { parser, events } = make({ contextWindow: 1_000_000 });
    parser.push(
      line({
        type: 'assistant',
        message: {
          id: 'm',
          content: [{ type: 'text', text: 'x' }],
          usage: { input_tokens: 10, cache_read_input_tokens: 90 },
        },
        parent_tool_use_id: null,
      }),
    );
    expect(of(events, 'context_usage')).toEqual([{ used: 100, window: 1_000_000 }]);
    parser.push(result({ modelUsage: { m: { contextWindow: 200_000 } } }));
    expect(of(events, 'context_usage').at(-1)).toEqual({ used: 100, window: 200_000 });
  });

  it('reports nothing for a message without usage', () => {
    const { parser, events } = make();
    parser.push(assistant([{ type: 'text', text: 'x' }]));
    expect(of(events, 'context_usage')).toEqual([]);
  });
});

describe('compaction', () => {
  const status = (s: string | null) => line({ type: 'system', subtype: 'status', status: s });

  it('start on status "compacting", end on the boundary with the old size', () => {
    const { parser, events } = make();
    parser.push(status('requesting'));
    parser.push(status('compacting'));
    parser.push(status('compacting'));
    parser.push(
      line({
        type: 'system',
        subtype: 'compact_boundary',
        compact_metadata: { trigger: 'auto', pre_tokens: 123456 },
      }),
    );
    parser.push(status(null));
    expect(of(events, 'compaction')).toEqual([
      { phase: 'start' },
      { phase: 'end', preTokens: 123456 },
    ]);
  });

  it('a null status ends a compaction that had no boundary', () => {
    const { parser, events } = make();
    parser.push(status('compacting'));
    parser.push(status(null));
    expect(of(events, 'compaction')).toEqual([{ phase: 'start' }, { phase: 'end' }]);
  });

  it('a boundary without a start (or with another size key) still ends it', () => {
    const { parser, events } = make();
    parser.push(
      line({ type: 'system', subtype: 'compact_boundary', compact_metadata: { preTokens: 5 } }),
    );
    parser.push(line({ type: 'system', subtype: 'compact_boundary' }));
    expect(of(events, 'compaction')).toEqual([{ phase: 'end', preTokens: 5 }, { phase: 'end' }]);
  });

  it('never leaves compacting stuck: abort and the result close it', () => {
    const a = make();
    a.parser.push(status('compacting'));
    a.parser.abort();
    expect(of(a.events, 'compaction').at(-1)).toEqual({ phase: 'end' });

    const b = make();
    b.parser.push(status('compacting'));
    b.parser.push(result());
    expect(types(b.events).slice(-3)).toEqual(['compaction', 'compaction', 'turn_end']);
  });
});

describe('usage_limit', () => {
  const rate = (info: Record<string, unknown>) =>
    line({ type: 'rate_limit_event', rate_limit_info: info });

  it('"allowed" is the normal case and reports nothing', () => {
    const { parser, events } = make();
    parser.push(rate({ status: 'allowed', resetsAt: 1795428000, rateLimitType: 'seven_day' }));
    expect(events).toEqual([]);
  });

  it('allowed_warning is a warning, rejected is a rejection; repeats are dropped', () => {
    const { parser, events } = make();
    const warn = rate({
      status: 'allowed_warning',
      resetsAt: 1795428000,
      rateLimitType: 'seven_day',
      utilization: 0.9,
    });
    parser.push(warn);
    parser.push(warn);
    parser.push(rate({ status: 'rejected', resetsAt: 1795428000, rateLimitType: 'seven_day' }));
    expect(of(events, 'usage_limit')).toEqual([
      { status: 'warning', resetsAt: 1795428000000, limitType: 'seven_day' },
      { status: 'rejected', resetsAt: 1795428000000, limitType: 'seven_day' },
    ]);
  });

  it('works without a reset time or type, and ignores nonsense', () => {
    const { parser, events } = make();
    parser.push(rate({ status: 'rejected' }));
    parser.push(rate({ status: 'rejected', resetsAt: 'soon' }));
    parser.push(line({ type: 'rate_limit_event' }));
    expect(of(events, 'usage_limit')).toEqual([{ status: 'rejected' }]);
  });

  it('a result that is a usage limit becomes usage_limit + a chat note, not an error', () => {
    const { parser, events } = make();
    parser.push(
      result({
        is_error: true,
        subtype: 'success',
        result: 'Claude AI usage limit reached|1795428000',
      }),
    );
    expect(types(events)).toEqual(['usage_limit', 'message_delta', 'message_done', 'turn_end']);
    expect(of(events, 'usage_limit')).toEqual([{ status: 'rejected', resetsAt: 1795428000000 }]);
    const note = (of(events, 'message_done')[0] as { text: string }).text;
    expect(note).toMatch(/^Usage limit reached\. It resets /);
    expect(note).toContain('will not retry');
    expect(events.at(-1)).toMatchObject({ type: 'turn_end', payload: { reason: 'error' } });
  });

  it('an HTTP 429 result uses the reset time and type of the earlier rate_limit_event', () => {
    const { parser, events } = make();
    parser.push(rate({ status: 'allowed', resetsAt: 1795428000, rateLimitType: 'five_hour' }));
    parser.push(
      result({
        is_error: true,
        subtype: 'error_during_execution',
        api_error_status: 429,
        result: 'API Error: 429',
      }),
    );
    expect(of(events, 'usage_limit')).toEqual([
      { status: 'rejected', resetsAt: 1795428000000, limitType: 'five_hour' },
    ]);
    expect(of(events, 'error')).toEqual([]);
  });

  it('a rejection already reported by rate_limit_event is not reported twice, but the note is still shown', () => {
    const { parser, events } = make();
    parser.push(rate({ status: 'rejected', resetsAt: 1795428000, rateLimitType: 'five_hour' }));
    parser.push(result({ is_error: true, result: "You've hit your usage limit" }));
    expect(of(events, 'usage_limit')).toHaveLength(1);
    expect(of(events, 'message_done')).toHaveLength(1);
  });

  it('other failures stay plain errors', () => {
    const { parser, events } = make();
    parser.push(
      result({
        is_error: true,
        subtype: 'error_during_execution',
        errors: ['disk full'],
        result: '',
      }),
    );
    expect(of(events, 'usage_limit')).toEqual([]);
    expect(of(events, 'error')).toEqual([{ message: 'disk full' }]);
  });

  it('recognizes the usual wordings', () => {
    for (const text of [
      'Claude AI usage limit reached|1760000000',
      "You've hit your limit",
      'API Error: 429 {"type":"rate_limit_error"}',
      'Too many requests',
      'rate_limit',
    ]) {
      expect(looksLikeUsageLimit(text), text).toBe(true);
    }
    for (const text of ['Cannot find module', 'turn limit', 'max budget']) {
      expect(looksLikeUsageLimit(text), text).toBe(false);
    }
  });
});

describe('test_result', () => {
  const run = (command: string, ok: boolean, options: Partial<StreamParserOptions> = {}) => {
    const { parser, events } = make(options);
    parser.push(assistant([toolUse('b1', 'Bash', { command })]));
    parser.push(toolResult('b1', ok ? 'fine' : 'broke', ok ? {} : { is_error: true }));
    return of(events, 'test_result');
  };

  it('reports pass or fail from the tool_result error flag', () => {
    expect(run('npm test', true)).toEqual([{ toolUseId: 'b1', command: 'npm test', passed: true }]);
    expect(run('pytest -q', false)).toEqual([
      { toolUseId: 'b1', command: 'pytest -q', passed: false },
    ]);
  });

  it('ignores commands that are not tests', () => {
    expect(run('git status', true)).toEqual([]);
    expect(run("git commit -m 'fix go test'", true)).toEqual([]);
  });

  it('uses the configured command instead of auto-detection when there is one', () => {
    expect(run('make check', true, { testCommand: 'make check' })).toHaveLength(1);
    expect(run('npm test', true, { testCommand: 'make check' })).toEqual([]);
  });

  it('works for PowerShell commands', () => {
    const { parser, events } = make();
    parser.push(assistant([toolUse('p1', 'PowerShell', { command: 'dotnet test' })]));
    parser.push(toolResult('p1', 'ok'));
    expect(of(events, 'test_result')).toHaveLength(1);
  });

  it('read-only agents cannot run commands, so a refused test never counts as a failed test', () => {
    expect(run('npm test', false, { profile: 'read_only' })).toEqual([]);
    expect(run('npm test', false, { profile: 'plan' })).toEqual([]);
  });

  it('Accept edits and Auto run commands like Ask first, so their tests count too', () => {
    for (const profile of ['accept_edits', 'auto'] as const) {
      expect(run('npm test', true, { profile }), profile).toHaveLength(1);
      expect(run('npm test', false, { profile }), profile).toMatchObject([{ passed: false }]);
    }
  });

  it('in the ask profile a test that was never allowed reports nothing', () => {
    const { parser, events } = make({ hooks: true });
    parser.push(assistant([toolUse('b1', 'Bash', { command: 'npm test' })]));
    parser.push(toolResult('b1', 'denied', { is_error: true }));
    expect(of(events, 'test_result')).toEqual([]);
  });

  it('after the owner allows it, the result is reported', () => {
    const { parser, events } = make({ hooks: true });
    parser.push(assistant([toolUse('b1', 'Bash', { command: 'npm test' })]));
    parser.toolAllowed('b1', 'Bash', { command: 'npm test' });
    parser.push(toolResult('b1', 'ok'));
    expect(of(events, 'test_result')).toEqual([
      { toolUseId: 'b1', command: 'npm test', passed: true },
    ]);
  });
});
