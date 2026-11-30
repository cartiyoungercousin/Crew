import { describe, expect, it } from 'vitest';
import { TranscriptParser, type TranscriptEvent } from './transcriptParser';

// A fixture transcript with the shape of a real one (keys only; neutral content).

let counter = 0;
const uuid = () => `u-${++counter}`;
const jsonl = (...records: unknown[]) => records.map((r) => JSON.stringify(r)).join('\n') + '\n';
const parse = (...records: unknown[]) => new TranscriptParser().push(jsonl(...records));
const turnUsages = (events: TranscriptEvent[]) =>
  events.flatMap((e) => (e.type === 'turn_usage' ? [e.payload.usage] : []));
const last = (events: TranscriptEvent[]) => turnUsages(events).at(-1);

const u = (input: number, output: number, read = 0, write = 0) => ({
  input_tokens: input,
  output_tokens: output,
  cache_read_input_tokens: read,
  cache_creation_input_tokens: write,
});
const text = (t: string) => ({ type: 'text', text: t });
const toolUse = (id: string, name: string, input: unknown) => ({
  type: 'tool_use',
  id,
  name,
  input,
});
const reply = (id: string, blocks: unknown[], usage: unknown, extra: object = {}) => ({
  type: 'assistant',
  uuid: uuid(),
  isSidechain: false,
  ...extra,
  message: { model: 'claude-sonnet-5-5', id, role: 'assistant', content: blocks, usage },
});
const prompt = (t: string) => ({
  type: 'user',
  uuid: uuid(),
  isSidechain: false,
  message: { role: 'user', content: t },
});
const result = (id: string, content: string, toolUseResult?: unknown) => ({
  type: 'user',
  uuid: uuid(),
  isSidechain: false,
  ...(toolUseResult !== undefined ? { toolUseResult } : {}),
  message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content }] },
});

describe('what a prompt cost, over a whole transcript', () => {
  it('counts streamed lines of one reply once, adds each reply of a tool loop, and a compaction does not reset', () => {
    const events = parse(
      prompt('prepare the release'),
      reply('m1', [text('on it')], u(10, 5, 1000, 200)),
      reply('m1', [toolUse('t1', 'Bash', { command: 'npm run build' })], u(10, 5, 1000, 200)),
      result('t1', 'built'),
      reply('m2', [toolUse('t2', 'Read', { file_path: '/p/a.ts' })], u(4, 30, 1200, 0)),
      reply('m2', [text('reading')], u(4, 30, 1200, 0)),
      result('t2', 'text'),
      { type: 'system', subtype: 'compact_boundary', compactMetadata: { preTokens: 150_000 } },
      {
        type: 'user',
        uuid: uuid(),
        isCompactSummary: true,
        message: { role: 'user', content: 'summary' },
      },
      reply('m3', [text('done')], u(2, 40, 300, 900)),
    );
    expect(last(events)).toEqual({ input: 16, cacheRead: 2500, cacheWrite: 1100, output: 75 });
  });

  it('counts a streamed reply whose output grows at its final size, once', () => {
    const events = parse(
      prompt('go'),
      reply('m1', [text('a')], u(10, 2)),
      reply('m1', [toolUse('t1', 'Bash', { command: 'ls' })], u(10, 80)),
      reply('m1', [text('b')], u(10, 80)),
    );
    expect(last(events)).toEqual({ input: 10, cacheRead: 0, cacheWrite: 0, output: 80 });
  });

  it('starts over at the next prompt', () => {
    const parser = new TranscriptParser();
    parser.push(jsonl(prompt('one'), reply('m1', [text('a')], u(100, 50))));
    const next = parser.push(jsonl(prompt('two'), reply('m2', [text('b')], u(7, 3))));
    expect(last(next)).toEqual({ input: 7, cacheRead: 0, cacheWrite: 0, output: 3 });
  });

  it('does not count sidechain lines; a helper that finished reports its usage on the lead call, once', () => {
    const finished = (id: string) =>
      result(id, 'found it', { status: 'completed', agentId: 'a1', usage: u(50, 300, 4000, 0) });
    const events = parse(
      prompt('investigate'),
      reply('m1', [toolUse('a1', 'Agent', { description: 'Look around', prompt: 'x' })], u(5, 20)),
      reply('s1', [text('helper words')], u(900, 900), { isSidechain: true }),
      finished('a1'),
      finished('a1'),
      reply('m2', [text('summary')], u(6, 40)),
    );
    expect(last(events)).toEqual({ input: 61, cacheRead: 4000, cacheWrite: 0, output: 360 });
  });

  it('leaves out a helper started in the background (nothing finished yet)', () => {
    const events = parse(
      prompt('investigate'),
      reply('m1', [toolUse('a1', 'Agent', { description: 'Look', prompt: 'x' })], u(5, 20)),
      result('a1', 'launched', { status: 'async_launched', usage: u(500, 500) }),
    );
    expect(last(events)).toEqual({ input: 5, cacheRead: 0, cacheWrite: 0, output: 20 });
  });
});
