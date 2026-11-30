import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { PermissionProfile } from '@shared/agent';
import type { RawAgentEvent } from '@shared/events';
import {
  AUTH_FAILURE_MESSAGE,
  StreamParser,
  relativeToWorkspace,
  toolKind,
  toolTarget,
} from './streamParser';

const WS = 'C:\\ws';

function fixture(name: string): string {
  return readFileSync(join(__dirname, 'fixtures', name), 'utf8');
}

function make(profile: PermissionProfile = 'ask', hooks = false) {
  const events: RawAgentEvent[] = [];
  // Plain recorders (not vi.fn) so describe-level parsing is not wiped by per-test mock resets.
  const sessionIds: string[] = [];
  let authFailures = 0;
  let sessionsLost = 0;
  const parser = new StreamParser({
    agentId: 'a1',
    turnId: 't1',
    workspace: WS,
    profile,
    hooks,
    emit: (e) => events.push(e),
    onSessionId: (id) => sessionIds.push(id),
    onAuthFailure: () => void authFailures++,
    onSessionLost: () => void sessionsLost++,
  });
  return {
    parser,
    events,
    sessionIds,
    get authFailures() {
      return authFailures;
    },
    get sessionsLost() {
      return sessionsLost;
    },
  };
}

const line = (o: unknown) => JSON.stringify(o) + '\n';
const types = (events: RawAgentEvent[]) => events.map((e) => e.type);

const ENRICHMENT = new Set([
  'todos_update',
  'tool_output',
  'model_info',
  'context_usage',
  'compaction',
  'usage_limit',
  'test_result',
]);
const core = (events: RawAgentEvent[]) => events.filter((e) => !ENRICHMENT.has(e.type));

const assistant = (content: unknown[], extra: Record<string, unknown> = {}, id = 'msg_1') =>
  line({ type: 'assistant', message: { id, role: 'assistant', content }, ...extra });
const toolUse = (id: string, name: string, input: Record<string, unknown>) => ({
  type: 'tool_use',
  id,
  name,
  input,
});
const resultLine = (extra: Record<string, unknown> = {}) =>
  line({
    type: 'result',
    subtype: 'success',
    is_error: false,
    result: 'ok',
    usage: {
      input_tokens: 4,
      output_tokens: 156,
      cache_read_input_tokens: 26330,
      cache_creation_input_tokens: 26618,
    },
    permission_denials: [],
    ...extra,
  });

describe('toolKind', () => {
  it('maps the tool names from the spec', () => {
    for (const t of ['Read', 'Glob', 'Grep', 'NotebookRead', 'LS'])
      expect(toolKind(t)).toBe('read');
    for (const t of ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'])
      expect(toolKind(t)).toBe('edit');
    for (const t of ['Bash', 'PowerShell']) expect(toolKind(t)).toBe('command');
    for (const t of ['WebFetch', 'WebSearch']) expect(toolKind(t)).toBe('web');
    for (const t of ['Task', 'Agent']) expect(toolKind(t)).toBe('subagent');
    for (const t of ['TodoWrite', 'mcp__x__y', 'toString', '']) expect(toolKind(t)).toBe('other');
  });
});

describe('relativeToWorkspace / toolTarget', () => {
  it('makes paths inside the workspace relative, in either slash style and any drive-letter case', () => {
    expect(relativeToWorkspace('C:\\ws\\src\\a.ts', WS)).toBe('src\\a.ts');
    expect(relativeToWorkspace('c:/WS/hello.txt', 'C:\\ws')).toBe('hello.txt');
    expect(relativeToWorkspace('/home/me/ws/a.txt', '/home/me/ws/')).toBe('a.txt');
  });

  it('leaves outside paths (and look-alike folders) alone', () => {
    expect(relativeToWorkspace('C:\\other\\a.txt', WS)).toBe('C:\\other\\a.txt');
    expect(relativeToWorkspace('C:\\ws2\\a.txt', WS)).toBe('C:\\ws2\\a.txt');
    expect(relativeToWorkspace('C:\\ws', WS)).toBe('C:\\ws');
  });

  it('picks the right field per tool', () => {
    expect(toolTarget('Write', { file_path: 'C:\\ws\\a.txt' }, WS)).toBe('a.txt');
    expect(toolTarget('NotebookEdit', { notebook_path: 'C:\\ws\\n.ipynb' }, WS)).toBe('n.ipynb');
    expect(toolTarget('Grep', { pattern: 'foo.*bar', path: 'src' }, WS)).toBe('foo.*bar');
    expect(toolTarget('Glob', { pattern: '**/*.ts' }, WS)).toBe('**/*.ts');
    expect(toolTarget('Bash', { command: 'npm test' }, WS)).toBe('npm test');
    expect(toolTarget('WebFetch', { url: 'https://x.dev/a', prompt: 'p' }, WS)).toBe(
      'https://x.dev/a',
    );
    expect(toolTarget('WebSearch', { query: 'cats' }, WS)).toBe('cats');
    expect(toolTarget('Task', { description: 'Find bugs', prompt: 'long' }, WS)).toBe('Find bugs');
    expect(toolTarget('Agent', { prompt: '\n\nFirst line\nsecond' }, WS)).toBe('First line');
    expect(toolTarget('Mystery', { a: 1 }, WS)).toBeUndefined();
    expect(toolTarget('Read', {}, WS)).toBeUndefined();
  });

  it('caps very long targets', () => {
    expect(toolTarget('Bash', { command: 'x'.repeat(2000) }, WS)?.length).toBe(500);
  });
});

describe('fixture: write-file (with partial messages)', () => {
  const { parser, events, sessionIds } = make();
  parser.push(fixture('write-file.jsonl'));
  parser.end();

  it('reports the session id once and emits nothing for init', () => {
    expect(sessionIds).toEqual(['f1736fd5-12b9-48e2-8db0-00608536a30c']);
  });

  it('maps the stream to thinking, tool_start, file_write, tool_result, delta, done, turn_end', () => {
    expect(types(core(events))).toEqual([
      'thinking', // message_start of the Write turn
      'tool_start',
      'file_write',
      'tool_result',
      'thinking', // message_start of the reply
      'message_delta',
      'message_done',
      'turn_end',
    ]);
  });

  it('shows the file relative to the workspace', () => {
    const c = core(events);
    expect(c[1]).toMatchObject({
      type: 'tool_start',
      payload: { tool: 'Write', kind: 'edit', target: 'hello.txt' },
    });
    expect(c[2]).toMatchObject({ type: 'file_write', payload: { path: 'hello.txt' } });
    expect(c[3]).toMatchObject({ type: 'tool_result', payload: { ok: true } });
  });

  it('does not duplicate streamed text', () => {
    const deltas = events.filter((e) => e.type === 'message_delta');
    expect(deltas).toHaveLength(1);
    expect(deltas[0]?.payload).toEqual({ text: 'ok' });
    expect(events.find((e) => e.type === 'message_done')?.payload).toEqual({ text: 'ok' });
  });

  it('ends with done and counts input as input + cache read + cache creation', () => {
    expect(events.at(-1)).toMatchObject({
      type: 'turn_end',
      payload: {
        reason: 'done',
        usage: { input: 4, cacheRead: 26330, cacheWrite: 26618, output: 156 },
        contextWindow: 1_000_000,
      },
    });
  });

  it('stamps every event with the agent and turn and sets no parentId', () => {
    for (const e of events) {
      expect(e.agentId).toBe('a1');
      expect(e.turnId).toBe('t1');
      expect(e.parentId).toBeUndefined();
    }
  });
});

describe('fixture: resume-read-edit (no partial messages)', () => {
  const { parser, events, sessionIds } = make();
  parser.push(fixture('resume-read-edit.jsonl'));
  parser.end();

  it('keeps the same session id on resume', () => {
    expect(sessionIds).toEqual(['f1736fd5-12b9-48e2-8db0-00608536a30c']);
  });

  it('maps thinking, Read, Edit and the reply', () => {
    expect(types(core(events))).toEqual([
      'thinking',
      'tool_start',
      'file_read',
      'tool_result',
      'tool_start', // Edit
      'file_write',
      'tool_result',
      'message_delta', // not streamed, so the full text arrives as one delta...
      'message_done', // ...then the done
      'turn_end',
    ]);
    expect(core(events)[1]).toMatchObject({
      payload: { tool: 'Read', kind: 'read', target: 'hello.txt' },
    });
    expect(core(events)[4]).toMatchObject({
      payload: { tool: 'Edit', kind: 'edit', target: 'hello.txt' },
    });
  });

  it('the delta and the done carry the same full text', () => {
    const delta = events.find((e) => e.type === 'message_delta');
    const done = events.find((e) => e.type === 'message_done');
    expect(delta?.payload).toEqual(done?.payload);
    expect((done?.payload as { text: string }).text).toContain('hello.txt');
  });

  it('is a clean done turn with usage', () => {
    const end = events.at(-1);
    expect(end).toMatchObject({ type: 'turn_end', payload: { reason: 'done' } });
    expect((end?.payload as { usage?: { output: number } }).usage?.output).toBe(533);
  });
});

describe('chunking', () => {
  it('gives identical events however the bytes are split', () => {
    const text = fixture('write-file.jsonl');
    const whole = make();
    whole.parser.push(text);
    whole.parser.end();

    for (const size of [1, 7, 64, 1000]) {
      const split = make();
      for (let i = 0; i < text.length; i += size) split.parser.push(text.slice(i, i + size));
      split.parser.end();
      expect(split.events).toEqual(whole.events);
    }
  });

  it('handles a multi-byte character split across Buffer chunks', () => {
    const { parser, events } = make();
    const bytes = Buffer.from(
      line({
        type: 'assistant',
        message: { id: 'm', content: [{ type: 'text', text: 'héllo ✓' }] },
      }),
      'utf8',
    );
    const cut = bytes.indexOf(0xc3) + 1; // between the two bytes of "é"
    parser.push(bytes.subarray(0, cut));
    parser.push(bytes.subarray(cut));
    expect(events.find((e) => e.type === 'message_done')?.payload).toEqual({ text: 'héllo ✓' });
  });

  it('buffers a partial line until its newline arrives', () => {
    const { parser, events } = make();
    const l = assistant([toolUse('u1', 'Read', { file_path: 'C:\\ws\\a.txt' })]);
    parser.push(l.slice(0, 20));
    expect(events).toEqual([]);
    parser.push(l.slice(20));
    expect(types(events)).toEqual(['tool_start', 'file_read']);
  });

  it('handles a last line with no trailing newline on end()', () => {
    const { parser, events } = make();
    parser.push(resultLine().trimEnd());
    expect(events).toEqual([]);
    parser.end();
    expect(types(events)).toEqual(['turn_end']);
  });

  it('handles CRLF line endings', () => {
    const { parser, events } = make();
    parser.push(resultLine().replace('\n', '\r\n'));
    expect(types(events)).toEqual(['turn_end']);
  });
});

describe('robustness', () => {
  it('ignores garbage lines, JSON that is not an object, and unknown message types', () => {
    const { parser, events } = make();
    parser.push('this is not json\n');
    parser.push('{"type":"assistant"\n'); // truncated JSON
    parser.push('42\n');
    parser.push('null\n');
    parser.push('[1,2]\n');
    parser.push('"str"\n');
    parser.push('\n\n   \n');
    parser.push(line({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed' } }));
    parser.push(line({ type: 'system', subtype: 'status', status: 'requesting' }));
    parser.push(line({ type: 'system', subtype: 'thinking_tokens', estimated_tokens: 5 }));
    parser.push(line({ type: 'system', subtype: 'task_summary', detail: 'x' }));
    parser.push(line({ type: 'system', subtype: 'post_turn_summary' }));
    parser.push(line({ type: 'system', subtype: 'hook_started' }));
    parser.push(line({ type: 'system', subtype: 'something_new_in_2027' }));
    parser.push(line({ type: 'totally_new', payload: {} }));
    parser.push(line({ type: 'stream_event', event: { type: 'future_event' } }));
    parser.push(line({ type: 'stream_event' })); // no event at all
    parser.push(line({ type: 'assistant', message: { content: 'not an array' } }));
    parser.push(line({ type: 'assistant', message: { content: [null, 5, { type: 'mystery' }] } }));
    parser.push(line({ type: 'user', message: { content: [{ type: 'tool_result' }] } }));
    expect(events).toEqual([]);
    expect(parser.sawResult).toBe(false);
  });

  it('keeps working after garbage', () => {
    const { parser, events } = make();
    parser.push('garbage\n' + resultLine());
    expect(types(events)).toEqual(['turn_end']);
  });

  it('a malformed tool_use does not break later messages', () => {
    const { parser, events } = make();
    parser.push(assistant([{ type: 'tool_use', id: 5, name: null }]));
    parser.push(assistant([toolUse('u1', 'Bash', { command: 'ls' })], {}, 'msg_2'));
    expect(types(events)).toEqual(['tool_start']);
  });

  it('does not repeat a tool_start for a repeated tool_use block', () => {
    const { parser, events } = make();
    const block = toolUse('u1', 'Read', { file_path: 'C:\\ws\\a.txt' });
    parser.push(assistant([block]));
    parser.push(assistant([block]));
    expect(events.filter((e) => e.type === 'tool_start')).toHaveLength(1);
  });

  it('ignores everything after the result line only for turn_end (exactly one)', () => {
    const { parser, events } = make();
    parser.push(resultLine() + resultLine());
    expect(events.filter((e) => e.type === 'turn_end')).toHaveLength(1);
    expect(parser.sawResult).toBe(true);
  });

  it('ignores a session id that could be mistaken for a flag', () => {
    const { parser, sessionIds } = make();
    parser.push(line({ type: 'system', subtype: 'init', session_id: '--dangerous' }));
    expect(sessionIds).toEqual([]);
  });
});

describe('streaming text', () => {
  const start = (id: string) =>
    line({ type: 'stream_event', event: { type: 'message_start', message: { id } } });
  const blockStart = (type: string) =>
    line({
      type: 'stream_event',
      event: { type: 'content_block_start', index: 0, content_block: { type } },
    });
  const delta = (text: string) =>
    line({
      type: 'stream_event',
      event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
    });

  it('emits deltas as they arrive and only message_done on the complete message', () => {
    const { parser, events } = make();
    parser.push(start('m1') + blockStart('text') + delta('Hel') + delta('lo'));
    expect(types(events)).toEqual(['thinking', 'message_delta', 'message_delta']);
    parser.push(assistant([{ type: 'text', text: 'Hello' }], {}, 'm1'));
    expect(types(events)).toEqual(['thinking', 'message_delta', 'message_delta', 'message_done']);
    expect(events.at(-1)?.payload).toEqual({ text: 'Hello' });
  });

  it('ignores input_json and thinking deltas', () => {
    const { parser, events } = make();
    parser.push(
      line({
        type: 'stream_event',
        event: {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'input_json_delta', partial_json: '{"a"' },
        },
      }),
    );
    parser.push(
      line({
        type: 'stream_event',
        event: {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'thinking_delta', thinking: 'hmm' },
        },
      }),
    );
    expect(events).toEqual([]);
  });

  it('a second message (after a tool) streams and closes independently', () => {
    const { parser, events } = make();
    parser.push(start('m1') + blockStart('text') + delta('one'));
    parser.push(assistant([{ type: 'text', text: 'one' }], {}, 'm1'));
    parser.push(start('m2') + blockStart('text') + delta('two'));
    parser.push(assistant([{ type: 'text', text: 'two' }], {}, 'm2'));
    expect(events.filter((e) => e.type === 'message_done').map((e) => e.payload)).toEqual([
      { text: 'one' },
      { text: 'two' },
    ]);
    expect(events.filter((e) => e.type === 'message_delta')).toHaveLength(2);
  });

  it('abort() finishes a half-streamed reply and then ignores further output', () => {
    const { parser, events } = make();
    parser.push(start('m1') + blockStart('text') + delta('partial'));
    parser.abort();
    expect(events.at(-1)).toMatchObject({ type: 'message_done', payload: { text: 'partial' } });
    const count = events.length;
    parser.push(resultLine());
    expect(events).toHaveLength(count);
  });

  it('skips empty text blocks', () => {
    const { parser, events } = make();
    parser.push(assistant([{ type: 'text', text: '' }]));
    expect(events).toEqual([]);
  });
});

describe('subagents', () => {
  const taskId = 'toolu_task1';
  const spawnLine = assistant([
    toolUse(taskId, 'Task', { description: 'Scan the repo', prompt: 'p' }),
  ]);

  it('Task emits tool_start (subagent kind) then subagent_start', () => {
    const { parser, events } = make();
    parser.push(spawnLine);
    expect(types(events)).toEqual(['tool_start', 'subagent_start']);
    expect(events[0]).toMatchObject({
      payload: { tool: 'Task', kind: 'subagent', target: 'Scan the repo' },
    });
    expect(events[1]).toMatchObject({
      payload: { subagentId: taskId, description: 'Scan the repo' },
    });
    expect(events[1]?.parentId).toBeUndefined();
  });

  it('falls back to the first line of the prompt for the description', () => {
    const { parser, events } = make();
    parser.push(assistant([toolUse('t2', 'Agent', { prompt: '\nDo the thing\nmore detail' })]));
    expect(events.find((e) => e.type === 'subagent_start')?.payload).toEqual({
      subagentId: 't2',
      description: 'Do the thing',
    });
  });

  it('events from inside the subagent carry parentId = the spawning tool_use id', () => {
    const { parser, events } = make();
    parser.push(spawnLine);
    events.length = 0;
    parser.push(
      assistant(
        [
          { type: 'thinking', thinking: '' },
          toolUse('u9', 'Read', { file_path: 'C:\\ws\\a.txt' }),
          { type: 'text', text: 'found it' },
        ],
        { parent_tool_use_id: taskId },
        'sub_msg',
      ),
    );
    parser.push(
      line({
        type: 'user',
        parent_tool_use_id: taskId,
        message: { content: [{ type: 'tool_result', tool_use_id: 'u9', content: 'x' }] },
      }),
    );
    expect(types(core(events))).toEqual([
      'thinking',
      'tool_start',
      'file_read',
      'message_delta',
      'message_done',
      'tool_result',
    ]);
    for (const e of events) expect(e.parentId).toBe(taskId);
  });

  it('the Task tool_result ends the subagent (and is itself a main-thread event)', () => {
    const { parser, events } = make();
    parser.push(spawnLine);
    events.length = 0;
    parser.push(
      line({
        type: 'user',
        parent_tool_use_id: null,
        message: { content: [{ type: 'tool_result', tool_use_id: taskId, content: 'done' }] },
      }),
    );
    expect(types(events)).toEqual(['tool_result', 'subagent_end']);
    expect(events[1]?.payload).toEqual({ subagentId: taskId, ok: true });
    expect(events[0]?.parentId).toBeUndefined();
  });

  it('a failed Task ends its subagent with ok: false', () => {
    const { parser, events } = make();
    parser.push(spawnLine);
    parser.push(
      line({
        type: 'user',
        message: {
          content: [{ type: 'tool_result', tool_use_id: taskId, is_error: true, content: 'boom' }],
        },
      }),
    );
    expect(events.find((e) => e.type === 'subagent_end')?.payload).toEqual({
      subagentId: taskId,
      ok: false,
    });
  });

  it('subagents still open at the result are ended before turn_end', () => {
    const { parser, events } = make();
    parser.push(spawnLine);
    events.length = 0;
    parser.push(resultLine());
    expect(types(events)).toEqual(['subagent_end', 'turn_end']);
    expect(events[0]?.payload).toEqual({ subagentId: taskId, ok: false });
  });

  describe('backgrounded subagents (CLI v2.1.325)', () => {
    const launched = line({
      type: 'user',
      parent_tool_use_id: null,
      message: {
        content: [
          {
            type: 'tool_result',
            tool_use_id: taskId,
            content: [{ type: 'text', text: 'Async agent launched successfully.\nagentId: x' }],
          },
        ],
      },
    });
    const started = line({
      type: 'system',
      subtype: 'task_started',
      tool_use_id: taskId,
      is_backgrounded: true,
    });
    const notification = (status: string) =>
      line({ type: 'system', subtype: 'task_notification', tool_use_id: taskId, status });

    it('the "Async agent launched" tool_result does NOT end the subagent; task_notification does', () => {
      const { parser, events } = make();
      parser.push(spawnLine);
      parser.push(started);
      events.length = 0;
      parser.push(launched);
      expect(types(events)).toEqual(['tool_result']); // no subagent_end yet
      parser.push(
        assistant([toolUse('u1', 'Glob', { pattern: '*' })], { parent_tool_use_id: taskId }, 's1'),
      );
      expect(events.at(-1)).toMatchObject({ type: 'tool_start', parentId: taskId });
      events.length = 0;
      parser.push(notification('completed'));
      expect(types(events)).toEqual(['subagent_end']);
      expect(events[0]?.payload).toEqual({ subagentId: taskId, ok: true });
    });

    it('recognises the launch text even without a task_started line, and a failed task ends ok:false', () => {
      const { parser, events } = make();
      parser.push(spawnLine);
      events.length = 0;
      parser.push(launched);
      expect(types(events)).toEqual(['tool_result']);
      parser.push(notification('failed'));
      expect(events.at(-1)?.payload).toEqual({ subagentId: taskId, ok: false });
    });

    it('a notification for an unknown or already ended subagent adds nothing', () => {
      const { parser, events } = make();
      parser.push(spawnLine);
      parser.push(started);
      parser.push(launched);
      parser.push(notification('completed'));
      events.length = 0;
      parser.push(notification('completed'));
      parser.push(line({ type: 'system', subtype: 'task_notification', tool_use_id: 'nope' }));
      expect(events).toEqual([]);
    });

    it('a backgrounded subagent still open at the result is ended before turn_end', () => {
      const { parser, events } = make();
      parser.push(spawnLine);
      parser.push(launched);
      events.length = 0;
      parser.push(resultLine());
      expect(types(events)).toEqual(['subagent_end', 'turn_end']);
    });

    it('fixture: a real v2.1.325 run (Agent tool, init lists it as Task, child messages carry parent_tool_use_id)', () => {
      const init = JSON.parse(fixture('subagent-background.jsonl').split('\n')[0] ?? '{}');
      expect(init.tools).toContain('Task'); // init uses the legacy name
      const { parser, events } = make();
      parser.push(fixture('subagent-background.jsonl'));
      const start = events.find((e) => e.type === 'subagent_start');
      expect(start).toBeDefined();
      expect(events.find((e) => e.type === 'tool_start')?.payload).toMatchObject({
        tool: 'Agent', // the tool_use name in the stream
        kind: 'subagent',
      });
      const id = start!.payload.subagentId;
      const sequence = types(events);
      expect(sequence.filter((t) => t === 'subagent_start')).toHaveLength(1);
      expect(sequence.filter((t) => t === 'subagent_end')).toHaveLength(1);
      // The child's Glob came after the launch result, tagged with the subagent, before its end.
      const iEnd = events.findIndex((e) => e.type === 'subagent_end');
      const iChildTool = events.findIndex((e) => e.type === 'tool_start' && e.parentId === id);
      expect(iChildTool).toBeGreaterThan(-1);
      expect(iChildTool).toBeLessThan(iEnd);
      expect(events[iEnd]?.payload).toEqual({ subagentId: id, ok: true });
      expect(sequence.at(-1)).toBe('turn_end');
    });
  });
});

describe('tool results', () => {
  it('failed results carry the error text (string or block content)', () => {
    const { parser, events } = make();
    parser.push(
      line({
        type: 'user',
        message: {
          content: [
            { type: 'tool_result', tool_use_id: 'a', is_error: true, content: 'No such file' },
            {
              type: 'tool_result',
              tool_use_id: 'b',
              is_error: true,
              content: [{ type: 'text', text: 'blocked by policy' }],
            },
            { type: 'tool_result', tool_use_id: 'c', content: 'fine' },
          ],
        },
      }),
    );
    expect(events.map((e) => e.payload)).toEqual([
      { toolUseId: 'a', ok: false, error: 'No such file' },
      { toolUseId: 'b', ok: false, error: 'blocked by policy' },
      { toolUseId: 'c', ok: true },
    ]);
  });

  it('a failing tool does not by itself raise an error event', () => {
    const { parser, events } = make();
    parser.push(
      line({
        type: 'user',
        message: {
          content: [{ type: 'tool_result', tool_use_id: 'a', is_error: true, content: 'x' }],
        },
      }),
    );
    expect(types(events)).toEqual(['tool_result']);
  });
});

describe('result handling', () => {
  it('error subtypes give error + turn_end(error) with usage', () => {
    for (const subtype of ['error_max_turns', 'error_during_execution']) {
      const { parser, events } = make();
      parser.push(resultLine({ subtype, is_error: true, result: '' }));
      expect(types(events)).toEqual(['error', 'turn_end']);
      expect(events[1]).toMatchObject({
        payload: {
          reason: 'error',
          usage: { input: 4, cacheRead: 26330, cacheWrite: 26618, output: 156 },
        },
      });
    }
    const { parser, events } = make();
    parser.push(resultLine({ subtype: 'error_max_turns', is_error: true }));
    expect((events[0]?.payload as { message: string }).message).toMatch(/turn limit/);
  });

  it('is_error with subtype success is still an error and uses the result text', () => {
    const { parser, events } = make();
    parser.push(resultLine({ is_error: true, result: 'Overloaded, try later' }));
    expect(events[0]).toMatchObject({
      type: 'error',
      payload: { message: 'Overloaded, try later' },
    });
    expect(events[1]).toMatchObject({ type: 'turn_end', payload: { reason: 'error' } });
  });

  it('error_during_execution uses the errors list', () => {
    const { parser, events } = make();
    parser.push(
      resultLine({
        subtype: 'error_during_execution',
        is_error: true,
        result: undefined,
        errors: ['bad thing'],
      }),
    );
    expect((events[0]?.payload as { message: string }).message).toBe('bad thing');
  });

  it('a result with no usage still ends the turn', () => {
    const { parser, events } = make();
    parser.push(
      line({ type: 'result', subtype: 'success', is_error: false, permission_denials: [] }),
    );
    expect(events).toEqual([
      { agentId: 'a1', turnId: 't1', type: 'turn_end', payload: { reason: 'done' } },
    ]);
  });

  it('permission denials give a Blocked note and turn_end(denied) without an error event', () => {
    const { parser, events } = make('read_only');
    parser.push(
      resultLine({
        permission_denials: [
          { tool_name: 'Bash', tool_use_id: 'u1', tool_input: { command: 'npm test' } },
          { tool_name: 'Write', tool_use_id: 'u2', tool_input: { file_path: 'C:\\ws\\a.txt' } },
          { tool_name: 'Bash', tool_use_id: 'u3', tool_input: { command: 'npm test' } }, // duplicate
        ],
      }),
    );
    expect(types(events)).toEqual(['message_delta', 'message_done', 'turn_end']);
    const text = (events[1]?.payload as { text: string }).text;
    expect(text).toBe(
      'Blocked: Bash `npm test` (this agent is read-only)\nBlocked: Write `a.txt` (this agent is read-only)',
    );
    expect(events[0]?.payload).toEqual({ text });
    expect(events[2]).toMatchObject({ payload: { reason: 'denied', usage: expect.any(Object) } });
  });

  it('words the note for the ask profile differently', () => {
    const { parser, events } = make('ask');
    parser.push(
      resultLine({
        permission_denials: [{ tool_name: 'Bash', tool_input: { command: 'rm -rf x' } }],
      }),
    );
    expect((events[1]?.payload as { text: string }).text).toBe(
      'Blocked: Bash `rm -rf x` (not approved)',
    );
  });

  it('never calls an Accept edits or Auto agent read-only', () => {
    for (const profile of ['accept_edits', 'auto'] as const) {
      const { parser, events } = make(profile);
      parser.push(
        resultLine({
          permission_denials: [{ tool_name: 'Bash', tool_input: { command: 'rm -rf x' } }],
        }),
      );
      expect((events[1]?.payload as { text: string }).text).toBe(
        'Blocked: Bash `rm -rf x` (not approved)',
      );
    }
  });

  it('caps a long list of denials', () => {
    const { parser, events } = make();
    const denials = Array.from({ length: 9 }, (_, i) => ({
      tool_name: 'Bash',
      tool_input: { command: `cmd${i}` },
    }));
    parser.push(resultLine({ permission_denials: denials }));
    const lines = (events[1]?.payload as { text: string }).text.split('\n');
    expect(lines).toHaveLength(6);
    expect(lines.at(-1)).toBe('…and 4 more.');
  });

  it('an error result wins over denials', () => {
    const { parser, events } = make();
    parser.push(
      resultLine({
        is_error: true,
        result: 'crashed',
        permission_denials: [{ tool_name: 'Bash', tool_input: { command: 'x' } }],
      }),
    );
    expect(types(events)).toEqual(['error', 'turn_end']);
  });

  it('flags a lost session and tells the owner what to do', () => {
    const ctx = make();
    const { parser, events } = ctx;
    parser.push(
      resultLine({
        subtype: 'error_during_execution',
        is_error: true,
        result: 'No conversation found with session ID: abc',
      }),
    );
    expect(ctx.sessionsLost).toBe(1);
    expect((events[0]?.payload as { message: string }).message).toMatch(/New session/);
    expect(events[1]).toMatchObject({ payload: { reason: 'error' } });
  });
});

describe('authentication failures', () => {
  it.each([
    'Not logged in · Please run /login',
    'Please run /login',
    'Authentication required',
    'Login expired, please sign in again',
  ])('result text "%s" becomes the clear login message', (text) => {
    const ctx = make();
    const { parser, events } = ctx;
    parser.push(resultLine({ is_error: true, result: text }));
    expect(events[0]).toMatchObject({ type: 'error', payload: { message: AUTH_FAILURE_MESSAGE } });
    expect(events[1]).toMatchObject({ type: 'turn_end', payload: { reason: 'error' } });
    expect(ctx.authFailures).toBe(1);
    expect(parser.authFailed).toBe(true);
  });

  it('the message says to run claude in a terminal', () => {
    expect(AUTH_FAILURE_MESSAGE).toBe(
      "Claude Code isn't logged in — run `claude` in a terminal and log in.",
    );
  });

  it('api_retry authentication_failed reports once, and the result does not repeat it', () => {
    const ctx = make();
    const { parser, events } = ctx;
    parser.push(
      line({ type: 'system', subtype: 'api_retry', error: 'authentication_failed', attempt: 1 }),
    );
    expect(types(events)).toEqual(['error']);
    parser.push(resultLine({ is_error: true, result: 'Not logged in · Please run /login' }));
    expect(types(events)).toEqual(['error', 'turn_end']);
    expect(ctx.authFailures).toBe(1);
  });

  it('other api_retry errors are ignored', () => {
    const { parser, events } = make();
    parser.push(line({ type: 'system', subtype: 'api_retry', error: 'rate_limit', attempt: 1 }));
    expect(events).toEqual([]);
  });

  it('hides the CLI\'s own synthetic "Not logged in" assistant message', () => {
    const { parser, events } = make();
    parser.push(
      line({
        type: 'assistant',
        message: {
          id: 'x',
          model: '<synthetic>',
          content: [{ type: 'text', text: 'Not logged in · Please run /login' }],
        },
      }),
    );
    expect(events).toEqual([]);
  });

  it('a normal reply that merely mentions logging in is not an auth failure', () => {
    const ctx = make();
    const { parser, events } = ctx;
    parser.push(assistant([{ type: 'text', text: 'You are Not logged in to the app.' }]));
    parser.push(resultLine({ result: 'You are Not logged in to the app.' }));
    expect(events.some((e) => e.type === 'error')).toBe(false);
    expect(ctx.authFailures).toBe(0);
  });
});

describe('hook-driven turns (the approval hook decides when a tool starts)', () => {
  it('a tool_use in the stream does NOT emit tool_start or file events', () => {
    const { parser, events } = make('ask', true);
    parser.push(assistant([toolUse('u1', 'Write', { file_path: 'C:\\ws\\a.txt', content: 'x' })]));
    expect(events).toEqual([]);
    expect(parser.parentOfTool('u1')).toBeUndefined();
  });

  it('toolAllowed() emits tool_start plus file_write, once', () => {
    const { parser, events } = make('ask', true);
    const input = { file_path: 'C:\\ws\\a.txt', content: 'x' };
    parser.push(assistant([toolUse('u1', 'Write', input)]));
    parser.toolAllowed('u1', 'Write', input);
    parser.toolAllowed('u1', 'Write', input);
    expect(types(events)).toEqual(['tool_start', 'file_write']);
    expect(events[0]?.payload).toEqual({
      toolUseId: 'u1',
      tool: 'Write',
      kind: 'edit',
      target: 'a.txt',
    });
    expect(events[1]?.payload).toEqual({ path: 'a.txt' });
  });

  it('tool results still flow as before', () => {
    const { parser, events } = make('ask', true);
    parser.push(assistant([toolUse('u1', 'Read', { file_path: 'C:\\ws\\a.txt' })]));
    parser.push(
      line({
        type: 'user',
        message: { content: [{ type: 'tool_result', tool_use_id: 'u1', content: 'hi' }] },
      }),
    );
    expect(events).toEqual([
      { agentId: 'a1', turnId: 't1', type: 'tool_result', payload: { toolUseId: 'u1', ok: true } },
    ]);
  });

  it('knows which subagent a tool call came from, and tags the events with it', () => {
    const { parser, events } = make('ask', true);
    parser.push(assistant([toolUse('task1', 'Agent', { description: 'Look around' })]));
    parser.toolAllowed('task1', 'Agent', { description: 'Look around' });
    parser.push(
      assistant([toolUse('inner', 'Read', { file_path: 'C:\\ws\\b.txt' })], {
        parent_tool_use_id: 'task1',
      }),
    );
    expect(parser.parentOfTool('task1')).toBeUndefined();
    expect(parser.parentOfTool('inner')).toBe('task1');
    events.length = 0;
    parser.toolAllowed('inner', 'Read', { file_path: 'C:\\ws\\b.txt' });
    expect(types(events)).toEqual(['tool_start', 'file_read']);
    expect(events.every((e) => e.parentId === 'task1')).toBe(true);
  });

  it('an approved Agent call opens a subagent that its tool_result closes; a denied one never does', () => {
    const { parser, events } = make('ask', true);
    parser.push(assistant([toolUse('t1', 'Agent', { description: 'Research' })]));
    parser.push(assistant([toolUse('t2', 'Agent', { description: 'Other' })], {}, 'msg_2'));
    parser.toolAllowed('t1', 'Agent', { description: 'Research' });
    expect(types(events)).toEqual(['tool_start', 'subagent_start']);
    const result = (id: string, error = false) =>
      line({
        type: 'user',
        message: {
          content: [{ type: 'tool_result', tool_use_id: id, is_error: error, content: 'x' }],
        },
      });
    parser.push(result('t1'));
    parser.push(result('t2', true)); // denied: never started
    expect(types(events)).toEqual([
      'tool_start',
      'subagent_start',
      'tool_result',
      'subagent_end',
      'tool_result',
    ]);
  });

  it('toolAllowed() after the turn was aborted emits nothing', () => {
    const { parser, events } = make('ask', true);
    parser.push(assistant([toolUse('u1', 'Bash', { command: 'ls' })]));
    parser.abort();
    parser.toolAllowed('u1', 'Bash', { command: 'ls' });
    expect(events).toEqual([]);
  });

  it('without hooks, a tool_use still starts the tool right away (read_only turns)', () => {
    const { parser, events } = make('read_only', false);
    parser.push(assistant([toolUse('u1', 'Read', { file_path: 'C:\\ws\\a.txt' })]));
    expect(types(events)).toEqual(['tool_start', 'file_read']);
  });

  it('the Blocked note skips tool calls the owner denied on a card', () => {
    const { parser, events } = make('ask', true);
    parser.toolDeniedByOwner('u2');
    parser.push(
      resultLine({
        permission_denials: [
          { tool_name: 'Write', tool_use_id: 'u2', tool_input: { file_path: 'C:\\ws\\a.txt' } },
        ],
      }),
    );
    // No chat note (the user just clicked Deny), but the turn still ends as denied
    expect(types(events)).toEqual(['turn_end']);
    expect(events[0]?.payload).toMatchObject({ reason: 'denied' });
  });

  it('still notes denials the owner did not make (e.g. a fail-closed hook)', () => {
    const { parser, events } = make('ask', true);
    parser.toolDeniedByOwner('u2');
    parser.push(
      resultLine({
        permission_denials: [
          { tool_name: 'Write', tool_use_id: 'u2', tool_input: { file_path: 'C:\\ws\\a.txt' } },
          { tool_name: 'Bash', tool_use_id: 'u9', tool_input: { command: 'ls' } },
        ],
      }),
    );
    expect((events[1]?.payload as { text: string }).text).toBe('Blocked: Bash `ls` (not approved)');
  });
});

describe('recorded hook run (real CLI 2.1.325: a.txt allowed, b.txt denied by the hook)', () => {
  const lines = fixture('hook-allow-deny.jsonl').split('\n').filter(Boolean);

  it('contains the denial the way the real CLI reports it', () => {
    const user = lines.map((l) => JSON.parse(l)).filter((m) => m.type === 'user');
    const denied = user
      .flatMap((m) => m.message.content)
      .find((b: { is_error?: boolean }) => b.is_error === true);
    expect(denied.content).toMatch(/^PreToolUse:Write hook error: /);
    const result = lines.map((l) => JSON.parse(l)).find((m) => m.type === 'result');
    expect(result.permission_denials).toHaveLength(1);
    expect(result.permission_denials[0].tool_use_id).toBe(denied.tool_use_id);
  });

  it('with hooks, only approved tools start; the denial ends the turn as denied without a duplicate note', () => {
    const { parser, events, sessionIds } = make('ask', true);
    for (const text of lines) {
      parser.push(text + '\n');
      const message = JSON.parse(text);
      // What the adapter does when the hook asks: allow a.txt, the user denies b.txt.
      for (const block of message.message?.content ?? []) {
        if (message.type !== 'assistant' || block.type !== 'tool_use') continue;
        if (String(block.input.file_path).endsWith('a.txt')) {
          parser.toolAllowed(block.id, block.name, block.input);
        } else {
          parser.toolDeniedByOwner(block.id);
        }
      }
    }
    expect(sessionIds).toEqual(['7476d992-6adb-493f-b4fe-1553e21c9330']);
    const starts = events.filter((e) => e.type === 'tool_start');
    expect(starts).toHaveLength(1);
    expect(starts[0]?.payload).toMatchObject({ tool: 'Write', target: 'a.txt' });
    expect(events.filter((e) => e.type === 'file_write').map((e) => e.payload)).toEqual([
      { path: 'a.txt' },
    ]);
    const results = events.filter((e) => e.type === 'tool_result').map((e) => e.payload);
    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({ ok: true });
    expect(results[1]).toMatchObject({ ok: false, error: expect.stringContaining('hook error') });
    const end = events.at(-1)!;
    expect(end.type).toBe('turn_end');
    expect(end.payload).toMatchObject({ reason: 'denied' });
    // the model's own closing message is the only chat text (no extra "Blocked" note)
    expect(events.filter((e) => e.type === 'message_done')).toHaveLength(1);
  });

  it('the same stream without hooks would have started both tools at once (why hooks change this)', () => {
    const { parser, events } = make('read_only', false);
    parser.push(lines.join('\n') + '\n');
    expect(events.filter((e) => e.type === 'tool_start')).toHaveLength(2);
  });
});
