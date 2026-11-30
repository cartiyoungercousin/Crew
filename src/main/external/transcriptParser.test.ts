import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CONTEXT_WINDOW,
  LARGE_CONTEXT_WINDOW,
  MAX_LINE_BYTES,
  MAX_OUTPUT_TAIL,
  TranscriptParser,
  contextWindowFor,
  judgeTest,
  lastCommand,
  outputTail,
  type TranscriptEvent,
} from './transcriptParser';

// Synthetic fixtures with the structure of real transcripts (keys only; no real content).

let counter = 0;
const uuid = () => `u-${++counter}`;
const jsonl = (...records: unknown[]) => records.map((r) => JSON.stringify(r)).join('\n') + '\n';

const usage = (input = 10, create = 20, read = 30) => ({
  input_tokens: input,
  cache_creation_input_tokens: create,
  cache_read_input_tokens: read,
  output_tokens: 5,
});

function assistant(
  blocks: unknown[],
  extra: Record<string, unknown> = {},
  model = 'claude-sonnet-5-5',
  u: unknown = usage(),
) {
  return {
    type: 'assistant',
    uuid: uuid(),
    isSidechain: false,
    requestedModel: model,
    message: { model, id: 'msg_1', role: 'assistant', content: blocks, usage: u },
    ...extra,
  };
}
const text = (t: string) => ({ type: 'text', text: t });
const toolUse = (id: string, name: string, input: unknown) => ({
  type: 'tool_use',
  id,
  name,
  input,
});
function toolResult(id: string, content: unknown, isError = false, toolUseResult?: unknown) {
  return {
    type: 'user',
    uuid: uuid(),
    isSidechain: false,
    ...(toolUseResult !== undefined ? { toolUseResult } : {}),
    message: {
      role: 'user',
      content: [
        { type: 'tool_result', tool_use_id: id, content, ...(isError ? { is_error: true } : {}) },
      ],
    },
  };
}

const parse = (...records: unknown[]) => new TranscriptParser().push(jsonl(...records));
const ofType = <T extends TranscriptEvent['type']>(events: TranscriptEvent[], type: T) =>
  events.filter((e): e is Extract<TranscriptEvent, { type: T }> => e.type === type);

describe('assistant text', () => {
  it('becomes message_delta then message_done', () => {
    const events = parse(assistant([text('Hello there')]));
    expect(events.filter((e) => e.type.startsWith('message'))).toEqual([
      { type: 'message_delta', payload: { text: 'Hello there' } },
      { type: 'message_done', payload: { text: 'Hello there' } },
    ]);
  });

  it('posts each text block of a split message once, in order, and skips thinking / empty text', () => {
    const events = parse(
      assistant([{ type: 'thinking', thinking: 'hmm', signature: 'x' }]),
      assistant([text('   ')]),
      assistant([text('First')]),
      assistant([toolUse('t1', 'Read', { file_path: 'a.ts' })]),
      assistant([text('Second')]),
    );
    expect(ofType(events, 'message_done').map((e) => e.payload.text)).toEqual(['First', 'Second']);
  });

  it('skips subagent (sidechain) lines and lines it has already seen (same uuid)', () => {
    const line = assistant([text('Once')]);
    const events = parse(line, line, assistant([text('Sub')], { isSidechain: true }));
    expect(ofType(events, 'message_done').map((e) => e.payload.text)).toEqual(['Once']);
  });

  it('does not post a user prompt (the UserPromptSubmit hook has it)', () => {
    const events = parse({
      type: 'user',
      uuid: uuid(),
      message: { role: 'user', content: 'do the thing' },
    });
    expect(events).toEqual([]);
  });

  it('does not treat a rate-limit line as a reply', () => {
    const events = parse(
      assistant([text("You've hit your session limit")], {
        isApiErrorMessage: true,
        error: 'rate_limit',
      }),
    );
    expect(ofType(events, 'message_done')).toEqual([]);
  });

  it('clips very long text', () => {
    const events = parse(assistant([text('x'.repeat(50_000))]));
    expect(ofType(events, 'message_done')[0]?.payload.text.length).toBe(20_000);
  });
});

describe('model and context', () => {
  it('reports the model once, and again only when it changes', () => {
    const events = parse(
      assistant([text('a')]),
      assistant([text('b')]),
      assistant([text('c')], {}, 'claude-opus-5-5'),
    );
    expect(ofType(events, 'model_info').map((e) => e.payload.model)).toEqual([
      'claude-sonnet-5-5',
      'claude-opus-5-5',
    ]);
  });

  it('ignores the synthetic model', () => {
    const events = parse(assistant([text('a')], {}, '<synthetic>'));
    expect(ofType(events, 'model_info')).toEqual([]);
    expect(ofType(events, 'context_usage')).toEqual([]);
  });

  it('context used = input + cache read + cache creation (output is not counted)', () => {
    const events = parse(
      assistant([text('a')], {}, 'claude-sonnet-5-5', usage(100, 2_000, 30_000)),
    );
    expect(ofType(events, 'context_usage')).toEqual([
      { type: 'context_usage', payload: { used: 32_100, window: DEFAULT_CONTEXT_WINDOW } },
    ]);
  });

  it('does not repeat an unchanged context figure (one message is several lines)', () => {
    const events = parse(
      assistant([text('a')]),
      assistant([toolUse('t', 'Read', {})]),
      assistant([toolUse('t2', 'Read', {})], {}, 'claude-sonnet-5-5', usage(10, 20, 40)),
    );
    expect(ofType(events, 'context_usage').map((e) => e.payload.used)).toEqual([60, 70]);
  });

  it('uses the large window for a [1m] requested model', () => {
    const events = parse(
      assistant([text('a')], { requestedModel: 'claude-opus-5-5[1m]' }, 'claude-opus-5-5'),
    );
    expect(ofType(events, 'context_usage')[0]?.payload.window).toBe(LARGE_CONTEXT_WINDOW);
  });

  it('uses the large window when the latest api-request carries the 1M beta', () => {
    const events = parse(
      {
        type: 'api-request',
        params: { model: 'claude-opus-5-5', betas: ['x', 'context-1m-2025-08-07'] },
      },
      assistant([text('a')], { requestedModel: undefined }),
    );
    expect(ofType(events, 'context_usage')[0]?.payload.window).toBe(LARGE_CONTEXT_WINDOW);
    const without = parse(
      { type: 'api-request', params: { model: 'claude-opus-5-5', betas: ['x'] } },
      assistant([text('a')], { requestedModel: undefined }),
    );
    expect(ofType(without, 'context_usage')[0]?.payload.window).toBe(DEFAULT_CONTEXT_WINDOW);
  });

  it('moves to the large window when usage exceeds the assumed one, and stays there', () => {
    const events = parse(
      assistant(
        [text('a')],
        { requestedModel: undefined },
        'claude-sonnet-5-5',
        usage(0, 0, 450_000),
      ),
      assistant(
        [text('b')],
        { requestedModel: undefined },
        'claude-sonnet-5-5',
        usage(0, 0, 90_000),
      ),
    );
    expect(ofType(events, 'context_usage').map((e) => e.payload)).toEqual([
      { used: 450_000, window: LARGE_CONTEXT_WINDOW },
      { used: 90_000, window: LARGE_CONTEXT_WINDOW },
    ]);
  });

  it('has a table with a safe default', () => {
    expect(contextWindowFor('claude-haiku-5-5')).toBe(DEFAULT_CONTEXT_WINDOW);
    expect(contextWindowFor('claude-opus-5-5[1m]')).toBe(LARGE_CONTEXT_WINDOW);
    expect(contextWindowFor('something-unknown')).toBe(DEFAULT_CONTEXT_WINDOW);
    expect(contextWindowFor(null)).toBe(DEFAULT_CONTEXT_WINDOW);
  });

  it('survives odd usage values', () => {
    for (const u of [null, 'x', {}, { input_tokens: 'a' }, { input_tokens: -5 }, []]) {
      expect(() => parse(assistant([text('a')], {}, 'claude-sonnet-5-5', u))).not.toThrow();
    }
    expect(
      ofType(parse(assistant([text('a')], {}, 'claude-sonnet-5-5', {})), 'context_usage'),
    ).toEqual([]);
  });
});

describe('to-do list', () => {
  it('TodoWrite becomes todos_update with the whole list', () => {
    const events = parse(
      assistant([
        toolUse('t1', 'TodoWrite', {
          todos: [
            { content: 'Read the code', status: 'completed', activeForm: 'Reading the code' },
            { content: 'Write the fix', status: 'in_progress', activeForm: 'Writing the fix' },
            { content: 'Run tests', status: 'pending' },
          ],
        }),
      ]),
    );
    expect(ofType(events, 'todos_update')).toEqual([
      {
        type: 'todos_update',
        payload: {
          todos: [
            { content: 'Read the code', status: 'completed', activeForm: 'Reading the code' },
            { content: 'Write the fix', status: 'in_progress', activeForm: 'Writing the fix' },
            { content: 'Run tests', status: 'pending' },
          ],
        },
      },
    ]);
  });

  it('skips malformed entries one by one and defaults a bad status to pending', () => {
    const events = parse(
      assistant([
        toolUse('t1', 'TodoWrite', {
          todos: [null, 5, { status: 'pending' }, { content: 'ok', status: 'weird' }],
        }),
      ]),
    );
    expect(ofType(events, 'todos_update')[0]?.payload.todos).toEqual([
      { content: 'ok', status: 'pending' },
    ]);
  });

  it('an empty TodoWrite clears the list', () => {
    const events = parse(assistant([toolUse('t1', 'TodoWrite', { todos: [] })]));
    expect(ofType(events, 'todos_update')[0]?.payload.todos).toEqual([]);
  });

  it('TaskCreate adds an item when its result gives the id; TaskUpdate edits it', () => {
    const events = parse(
      assistant([
        toolUse('c1', 'TaskCreate', { subject: 'Write docs', activeForm: 'Writing docs' }),
      ]),
      toolResult('c1', 'Task #7 created successfully: Write docs'),
      assistant([toolUse('u1', 'TaskUpdate', { taskId: '7', status: 'in_progress' })]),
      assistant([toolUse('u2', 'TaskUpdate', { taskId: '7', status: 'completed' })]),
      assistant([toolUse('u3', 'TaskUpdate', { taskId: '99', status: 'completed' })]), // unknown id
    );
    expect(ofType(events, 'todos_update').map((e) => e.payload.todos)).toEqual([
      [{ content: 'Write docs', status: 'pending', activeForm: 'Writing docs', id: '7' }],
      [{ content: 'Write docs', status: 'in_progress', activeForm: 'Writing docs', id: '7' }],
      [{ content: 'Write docs', status: 'completed', activeForm: 'Writing docs', id: '7' }],
    ]);
  });

  it('TaskUpdate to deleted removes the item', () => {
    const events = parse(
      assistant([toolUse('c1', 'TaskCreate', { subject: 'A' })]),
      toolResult('c1', 'Task #1 created', false, { task: { id: 1 } }),
      assistant([toolUse('u1', 'TaskUpdate', { taskId: '1', status: 'deleted' })]),
    );
    expect(ofType(events, 'todos_update').map((e) => e.payload.todos.length)).toEqual([1, 0]);
  });

  it('does not report the planning tools output as tool output', () => {
    const events = parse(
      assistant([toolUse('t1', 'TodoWrite', { todos: [] })]),
      toolResult('t1', 'Todos have been modified successfully.'),
    );
    expect(ofType(events, 'tool_output')).toEqual([]);
  });
});

describe('tool results', () => {
  it('becomes tool_output with the tool name and isError', () => {
    const events = parse(
      assistant([toolUse('b1', 'Bash', { command: 'ls' })]),
      toolResult('b1', 'a.txt\nb.txt\n'),
      assistant([toolUse('b2', 'Bash', { command: 'cat missing' })]),
      toolResult('b2', 'Exit code 1\ncat: missing: No such file', true),
    );
    expect(ofType(events, 'tool_output').map((e) => e.payload)).toEqual([
      { toolUseId: 'b1', tail: 'a.txt\nb.txt', tool: 'Bash', isError: false, command: 'ls' },
      {
        toolUseId: 'b2',
        tail: 'Exit code 1\ncat: missing: No such file',
        tool: 'Bash',
        isError: true,
        command: 'cat missing',
      },
    ]);
  });

  it('works for a result whose tool_use was not seen (no tool name)', () => {
    const events = parse(toolResult('zzz', 'output'));
    expect(ofType(events, 'tool_output')[0]?.payload).toEqual({
      toolUseId: 'zzz',
      tail: 'output',
      isError: false,
    });
  });

  it('accepts content as an array of text blocks and ignores images', () => {
    const events = parse(
      toolResult('a', [
        { type: 'text', text: 'one' },
        { type: 'image', source: {} },
        { type: 'text', text: 'two' },
      ]),
      toolResult('b', [{ type: 'image', source: {} }]),
    );
    expect(ofType(events, 'tool_output').map((e) => e.payload.tail)).toEqual(['one\ntwo']);
  });

  it('keeps only the last 4 KB and strips terminal colors', () => {
    const esc = String.fromCharCode(27);
    const long = Array.from({ length: 800 }, (_, i) => `line ${i}`).join('\n');
    const tail = outputTail(`${esc}[31mred${esc}[0m\n${long}`);
    expect(tail.length).toBeLessThanOrEqual(MAX_OUTPUT_TAIL);
    expect(tail.endsWith('line 799')).toBe(true);
    expect(tail).not.toContain(esc);
    expect(outputTail(`${esc}[1mbold${esc}[0m`)).toBe('bold');
    expect(outputTail('a\r\nb\r\n')).toBe('a\nb');
  });

  it('does not start the tail inside an emoji', () => {
    const tail = outputTail('x'.repeat(MAX_OUTPUT_TAIL - 1) + '😀' + 'y'.repeat(2));
    expect(tail.charCodeAt(0)).not.toBeGreaterThanOrEqual(0xdc00);
  });

  it('skips results with no text', () => {
    expect(parse(toolResult('a', ''), toolResult('b', '   \n'))).toEqual([]);
  });
});

describe('test results', () => {
  const run = (
    command: string,
    isError: boolean,
    content: string,
    extra?: unknown,
    tool = 'Bash',
  ) =>
    ofType(
      parse(assistant([toolUse('t', tool, { command })]), toolResult('t', content, isError, extra)),
      'test_result',
    ).map((e) => e.payload);

  it.each([
    'npm test',
    'npm run test',
    'pnpm test',
    'yarn test',
    'npx vitest run',
    'vitest',
    'npx jest --ci',
    'pytest -q',
    'python -m pytest tests',
    'go test ./...',
    'cargo test',
    'dotnet test',
    'cd app && npm test',
    'npm test -- --watch=false',
  ])('%s passes when the call returned without error', (command) => {
    expect(run(command, false, 'ok')).toEqual([{ toolUseId: 't', command, passed: true }]);
  });

  it('fails on an error whose text starts with "Exit code N"', () => {
    expect(run('npm test', true, 'Exit code 1\n1 failed')).toEqual([
      { toolUseId: 't', command: 'npm test', passed: false },
    ]);
  });

  it('works for PowerShell too', () => {
    expect(run('npm test', true, 'Exit code 2\nfail', undefined, 'PowerShell')[0]?.passed).toBe(
      false,
    );
    expect(run('npm test', false, 'ok', undefined, 'PowerShell')[0]?.passed).toBe(true);
  });

  it('reports nothing for commands that are not tests', () => {
    for (const command of [
      'ls',
      'npm install',
      'git commit -m "fix go test"',
      'echo hello',
      'npm run build',
    ]) {
      expect(run(command, false, 'ok')).toEqual([]);
    }
  });

  it('reports nothing for other tools, even with a test-like input', () => {
    expect(run('npm test', false, 'ok', undefined, 'Read')).toEqual([]);
  });

  it('reports nothing when the exit status is hidden by a pipe or a trailing command', () => {
    for (const command of [
      'npm test | tail -5',
      'npm test 2>&1 | tee out.txt',
      'npm test; echo done',
      'npm test || true',
      'npm test &',
    ]) {
      expect(run(command, false, 'ok'), command).toEqual([]);
      expect(run(command, true, 'Exit code 1\nx'), command).toEqual([]);
    }
  });

  it('reports nothing when the test never finished (denied, timeout, hook error, interrupted, background)', () => {
    expect(run('npm test', true, "The user doesn't want to proceed")).toEqual([]);
    expect(run('npm test', true, 'timeout of 120000ms exceeded')).toEqual([]);
    expect(run('npm test', true, 'Exit code 0\nodd')).toEqual([]);
    expect(run('npm test', false, 'partial', { interrupted: true })).toEqual([]);
    expect(run('npm test', false, 'started', { backgroundTaskId: 'b1' })).toEqual([]);
  });

  it('judgeTest and lastCommand document the rules', () => {
    expect(lastCommand('cd a && npm test')).toBe('npm test');
    expect(lastCommand('npm test | tail')).toBe('tail');
    expect(lastCommand('echo "a && b"')).toBe('echo "a && b"');
    expect(lastCommand('npm test')).toBe('npm test');
    expect(judgeTest('vitest', false, '', undefined)).toBe(true);
    expect(judgeTest('vitest', true, 'Exit code 3', undefined)).toBe(false);
    expect(judgeTest('ls', false, '', undefined)).toBeUndefined();
  });

  it('emits tool_output and test_result for the same call', () => {
    const events = parse(
      assistant([toolUse('t', 'Bash', { command: 'npm test' })]),
      toolResult('t', 'all good'),
    );
    expect(events.map((e) => e.type)).toEqual([
      'turn_usage',
      'model_info',
      'context_usage',
      'tool_output',
      'test_result',
    ]);
  });
});

describe('what the off-track rules need', () => {
  const reply = (id: string, blocks: unknown[], u: unknown) => ({
    ...assistant(blocks, {}, 'claude-sonnet-5-5', u),
    message: { model: 'claude-sonnet-5-5', id, role: 'assistant', content: blocks, usage: u },
  });
  const promptLine = (t: string) => ({
    type: 'user',
    uuid: uuid(),
    isSidechain: false,
    message: { role: 'user', content: t },
  });

  it('tool_output carries the command of a shell call and the file of an edit or read', () => {
    const events = parse(
      assistant([
        toolUse('e1', 'Edit', { file_path: '/p/src/app.ts', old_string: 'a', new_string: 'b' }),
        toolUse('r1', 'Read', { file_path: '/p/src/b.ts' }),
        toolUse('g1', 'Grep', { pattern: 'x' }),
      ]),
      toolResult('e1', 'The file /p/src/app.ts has been updated.'),
      toolResult('r1', 'file text'),
      toolResult('g1', 'matches'),
    );
    const out = ofType(events, 'tool_output').map((e) => e.payload);
    expect(out[0]).toMatchObject({ tool: 'Edit', target: '/p/src/app.ts' });
    expect(out[1]).toMatchObject({ tool: 'Read', target: '/p/src/b.ts' });
    expect(out[2]).not.toHaveProperty('target');
    expect(out[2]).not.toHaveProperty('command');
  });

  it('adds up each reply once (a reply is several lines with one id) and starts over at a prompt', () => {
    const u1 = {
      input_tokens: 100,
      cache_creation_input_tokens: 1000,
      cache_read_input_tokens: 5000,
      output_tokens: 50,
    };
    const u2 = {
      input_tokens: 10,
      cache_creation_input_tokens: 200,
      cache_read_input_tokens: 6000,
      output_tokens: 70,
    };
    const events = parse(
      promptLine('do it'),
      reply('m1', [text('one')], u1),
      reply('m1', [toolUse('t1', 'Bash', { command: 'ls' })], u1),
      reply('m2', [text('two')], u2),
    );
    expect(ofType(events, 'turn_usage').map((e) => e.payload.usage)).toEqual([
      { input: 100, cacheRead: 5000, cacheWrite: 1000, output: 50 },
      { input: 110, cacheRead: 11000, cacheWrite: 1200, output: 120 },
    ]);
    // the next prompt starts a new count
    const parser = new TranscriptParser();
    parser.push(jsonl(promptLine('do it'), reply('m1', [text('one')], { input_tokens: 100, output_tokens: 50 })));
    const next = parser.push(
      jsonl(promptLine('again'), reply('m3', [text('three')], { input_tokens: 7, output_tokens: 3 })),
    );
    expect(ofType(next, 'turn_usage').map((e) => e.payload.usage)).toEqual([
      { input: 7, cacheRead: 0, cacheWrite: 0, output: 3 },
    ]);
  });

  it('a reply without usage adds nothing', () => {
    const events = parse(assistant([text('hi')], {}, 'claude-sonnet-5-5', {}));
    expect(ofType(events, 'turn_usage')).toEqual([]);
  });
});

describe('compaction and limits', () => {
  it('compact_boundary becomes compaction end with preTokens, and the new context size', () => {
    const events = parse({
      type: 'system',
      subtype: 'compact_boundary',
      content: 'Conversation compacted',
      compactMetadata: { trigger: 'auto', preTokens: 167_000, postTokens: 12_000 },
    });
    expect(events).toEqual([
      { type: 'compaction', payload: { phase: 'end', preTokens: 167_000 } },
      { type: 'context_usage', payload: { used: 12_000, window: DEFAULT_CONTEXT_WINDOW } },
    ]);
  });

  it('a compact_boundary without metadata still reports compaction', () => {
    expect(parse({ type: 'system', subtype: 'compact_boundary' })).toEqual([
      { type: 'compaction', payload: { phase: 'end' } },
    ]);
  });

  it('other system lines and the compact summary are ignored', () => {
    expect(
      parse(
        { type: 'system', subtype: 'stop_hook_summary' },
        { type: 'system', subtype: 'informational', content: 'Compacted' },
        {
          type: 'user',
          isCompactSummary: true,
          message: { content: [{ type: 'text', text: 's' }] },
        },
      ),
    ).toEqual([]);
  });

  const limitLine = (quota: unknown, extra: Record<string, unknown> = {}) =>
    assistant(
      [text("You've hit your session limit · resets 3pm")],
      {
        isApiErrorMessage: true,
        error: 'rate_limit',
        apiErrorStatus: 429,
        quotaLimits: quota,
        ...extra,
      },
      '<synthetic>',
    );

  it('a rate-limit line becomes usage_limit with the reset time in ms and the limit type', () => {
    const events = parse(
      limitLine({ status: 'rejected', resetsAt: 1_789_353_000, rateLimitType: 'five_hour' }),
    );
    expect(events).toEqual([
      {
        type: 'usage_limit',
        payload: { status: 'rejected', resetsAt: 1_789_353_000_000, limitType: 'five_hour' },
      },
    ]);
  });

  it('maps allowed_warning to a warning, and ignores "allowed"', () => {
    expect(
      ofType(
        parse(limitLine({ status: 'allowed_warning', resetsAt: 1_789_353_000 })),
        'usage_limit',
      )[0]?.payload.status,
    ).toBe('warning');
    expect(parse(limitLine({ status: 'allowed' }))).toEqual([]);
  });

  it('a rate-limit line with no details is a rejection with no reset time', () => {
    const events = parse(
      assistant([text('limit')], { isApiErrorMessage: true, error: 'rate_limit' }, '<synthetic>'),
    );
    expect(events).toEqual([{ type: 'usage_limit', payload: { status: 'rejected' } }]);
  });

  it('reads the reset from apiErrorParams when quotaLimits is missing', () => {
    const events = parse(
      assistant([text('limit')], {
        isApiErrorMessage: true,
        apiError: 'usage_limit_reached',
        apiErrorParams: { rate_limit_info: { status: 'rejected', resetsAt: 1_791_807_600 } },
      }),
    );
    expect(ofType(events, 'usage_limit')[0]?.payload.resetsAt).toBe(1_791_807_600_000);
  });

  it('other API errors are ignored', () => {
    expect(
      parse(
        assistant(
          [text('boom')],
          { isApiErrorMessage: true, error: 'server_error' },
          '<synthetic>',
        ),
      ),
    ).toEqual([]);
  });
});

describe('incremental input', () => {
  const fixture = jsonl(
    assistant([text('Reply one')]),
    assistant([toolUse('t1', 'Bash', { command: 'npm test' })]),
    toolResult('t1', 'passed'),
    assistant([text('Reply two')], {}, 'claude-sonnet-5-5', usage(1, 2, 3)),
  );
  const whole = () => new TranscriptParser().push(fixture);

  it('gives the same events however the text is split', () => {
    const expected = whole();
    expect(expected.length).toBeGreaterThan(5);
    for (const size of [1, 2, 3, 7, 50, 333]) {
      const parser = new TranscriptParser();
      const got: TranscriptEvent[] = [];
      for (let i = 0; i < fixture.length; i += size)
        got.push(...parser.push(fixture.slice(i, i + size)));
      expect(got, `chunk size ${size}`).toEqual(expected);
    }
  });

  it('holds a partial last line until its newline arrives', () => {
    const parser = new TranscriptParser();
    const line = JSON.stringify(assistant([text('Late')]));
    expect(parser.push(line.slice(0, 40))).toEqual([]);
    expect(parser.push(line.slice(40))).toEqual([]); // no newline yet
    expect(ofType(parser.push('\n'), 'message_done')).toHaveLength(1);
  });

  it('handles CRLF line ends', () => {
    const parser = new TranscriptParser();
    const events = parser.push(JSON.stringify(assistant([text('crlf')])) + '\r\n');
    expect(ofType(events, 'message_done')[0]?.payload.text).toBe('crlf');
  });

  it('resetBuffer drops a half line (file truncated) but keeps what it learned', () => {
    const parser = new TranscriptParser();
    parser.push(JSON.stringify(assistant([text('A')], {}, 'claude-sonnet-5-5')).slice(0, 30));
    parser.resetBuffer();
    const events = parser.push(jsonl(assistant([text('B')], {}, 'claude-sonnet-5-5')));
    expect(ofType(events, 'message_done').map((e) => e.payload.text)).toEqual(['B']);
  });

  it('drops one enormous line without growing without bound and carries on after it', () => {
    const parser = new TranscriptParser();
    const big = 'a'.repeat(MAX_LINE_BYTES + 10);
    expect(parser.push('{"type":"assistant","x":"' + big)).toEqual([]);
    expect(parser.push('tail of the big line\n')).toEqual([]);
    expect(ofType(parser.push(jsonl(assistant([text('after')]))), 'message_done')).toHaveLength(1);
  });
});

describe('garbage', () => {
  it('never throws and returns nothing for unusable lines', () => {
    const lines = [
      '',
      '   ',
      'not json',
      '{',
      '{"type":',
      '[]',
      '123',
      'null',
      '"str"',
      '{"type":"assistant"}',
      '{"type":"assistant","message":null}',
      '{"type":"assistant","message":{"content":"text"}}',
      '{"type":"assistant","message":{"content":[null,1,"x",{}]}}',
      '{"type":"assistant","message":{"model":5,"usage":7,"content":[{"type":"tool_use"}]}}',
      '{"type":"user","message":{"content":[{"type":"tool_result"}]}}',
      '{"type":"user","message":{"content":[null]}}',
      '{"type":"system","compactMetadata":{}}',
      '{"type":"system","subtype":"compact_boundary","compactMetadata":"x"}',
      '{"type":"file-history-snapshot","snapshot":{}}',
      '{"type":"queue-operation","operation":"enqueue"}',
      '{"type":"cost-state","modelUsage":{}}',
      '{"type":"api-request","params":null}',
      '{"type":"mystery","a":{"b":[1,2,3]}}',
      '\u0000\u0001\u0002',
    ];
    const parser = new TranscriptParser();
    for (const line of lines) {
      expect(() => parser.parseLine(line), line).not.toThrow();
    }
    const events = parser.push(lines.join('\n') + '\n');
    // Only the system line with an empty-but-valid compact_boundary shape may produce an event
    expect(events.every((e) => e.type === 'compaction')).toBe(true);
  });

  it('ignores unknown record types', () => {
    expect(
      parse(
        { type: 'queue-operation', operation: 'enqueue', content: 'x' },
        { type: 'attachment', attachment: { type: 'environment' } },
        { type: 'file-history-snapshot', messageId: 'm' },
        { type: 'cost-state', totalCostUSD: 1 },
        { type: 'last-prompt', lastPrompt: 'x' },
        { type: 'mode', mode: 'default' },
        { type: 'api-request-blob', message: {} },
        { type: 'api-request-shape', shape: {} },
      ),
    ).toEqual([]);
  });
});

describe('seed', () => {
  const h = (blocks: unknown[]) => assistant(blocks, {}, 'claude-opus-5-5', usage(5, 5, 90));
  const history = [
    h([text('Old reply')]),
    h([toolUse('t1', 'TodoWrite', { todos: [{ content: 'Old', status: 'completed' }] })]),
    h([toolUse('t2', 'Bash', { command: 'npm test' })]),
    toolResult('t2', 'ok'),
    limitFixture(),
  ].map((r) => JSON.stringify(r));

  function limitFixture() {
    return assistant([text('limit')], {
      isApiErrorMessage: true,
      quotaLimits: { status: 'rejected' },
    });
  }

  it('returns only the current todos, model and context; no messages, output, tests or limits', () => {
    const parser = new TranscriptParser();
    const events = parser.seed(history);
    expect(events.map((e) => e.type).sort()).toEqual([
      'context_usage',
      'model_info',
      'todos_update',
    ]);
    expect(ofType(events, 'todos_update')[0]?.payload.todos).toEqual([
      { content: 'Old', status: 'completed' },
    ]);
    expect(ofType(events, 'context_usage')[0]?.payload).toEqual({
      used: 100,
      window: DEFAULT_CONTEXT_WINDOW,
    });
  });

  it('returns nothing for an empty or unusable history', () => {
    expect(new TranscriptParser().seed([])).toEqual([]);
    expect(new TranscriptParser().seed(['garbage', '{}'])).toEqual([]);
  });

  it('live lines after a seed do not repeat the seeded model or context', () => {
    const parser = new TranscriptParser();
    parser.seed(history);
    const events = parser.push(
      jsonl(assistant([text('New reply')], {}, 'claude-opus-5-5', usage(5, 5, 90))),
    );
    expect(events.map((e) => e.type)).toEqual(['message_delta', 'message_done']);
  });

  it('a line seen in the seed is not posted again if it shows up live', () => {
    const parser = new TranscriptParser();
    const old = assistant([text('Seen')]);
    parser.seed([JSON.stringify(old)]);
    expect(parser.push(jsonl(old))).toEqual([]);
  });
});
