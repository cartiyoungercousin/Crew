import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ManualScheduler } from '../agents/Scheduler';
import { MAX_MESSAGES_PER_BATCH, SEED_LINES, TranscriptTailer, coalesce } from './TranscriptTailer';
import type { TranscriptEvent } from './transcriptParser';

// Real temp files and the real fs.watch

let base: string;
let root: string;
let dir: string;
let file: string;
let tailer: TranscriptTailer | null = null;
let seeds: TranscriptEvent[][];
let live: TranscriptEvent[][];

let n = 0;
const assistantLine = (blocks: unknown[], model = 'claude-sonnet-5-5') =>
  JSON.stringify({
    type: 'assistant',
    uuid: `u${++n}`,
    isSidechain: false,
    requestedModel: model,
    message: {
      model,
      role: 'assistant',
      content: blocks,
      usage: { input_tokens: 10, cache_creation_input_tokens: 20, cache_read_input_tokens: 30 },
    },
  });
const textLine = (t: string) => assistantLine([{ type: 'text', text: t }]);
const todoLine = (content: string) =>
  assistantLine([
    {
      type: 'tool_use',
      id: `t${++n}`,
      name: 'TodoWrite',
      input: { todos: [{ content, status: 'pending' }] },
    },
  ]);

const onEvents = (events: TranscriptEvent[], kind: 'seed' | 'live') =>
  (kind === 'seed' ? seeds : live).push(events);
const liveEvents = () => live.flat();
const messages = () =>
  liveEvents()
    .filter((e) => e.type === 'message_done')
    .map((e) => (e.type === 'message_done' ? e.payload.text : ''));

function make(options: Partial<ConstructorParameters<typeof TranscriptTailer>[0]> = {}) {
  tailer = new TranscriptTailer({ root, debounceMs: 15, maxWaitMs: 200, ...options });
  return tailer;
}
// Positive checks poll until true (a busy machine can delay a real file event or read by seconds)
const settle = (check: () => void) => vi.waitFor(check, { timeout: 10_000, interval: 15 });
vi.setConfig({ testTimeout: 30_000 });
const quiet = (ms = 120) => new Promise((resolve) => setTimeout(resolve, ms));

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'crew-tail-'));
  root = join(base, 'config', 'projects');
  dir = join(root, 'proj');
  mkdirSync(dir, { recursive: true });
  file = join(dir, 'session.jsonl');
  seeds = [];
  live = [];
  n = 0;
});

afterEach(() => {
  tailer?.dispose();
  tailer = null;
  rmSync(base, { recursive: true, force: true });
});

describe('starting', () => {
  it('begins at the end of the file: old history is not replayed, but the state is learned from it', async () => {
    writeFileSync(
      file,
      [textLine('old reply'), todoLine('old todo'), textLine('another old reply')].join('\n') +
        '\n',
    );
    const result = await make().watch('s1', file, onEvents);
    expect(result).toEqual({ ok: true });
    const types = seeds.flat().map((e) => e.type);
    expect(types.sort()).toEqual(['context_usage', 'model_info', 'todos_update']);
    await quiet();
    expect(liveEvents()).toEqual([]);

    appendFileSync(file, textLine('new reply') + '\n');
    await settle(() => expect(messages()).toEqual(['new reply']));
  });

  it('reads only the last ~50 lines for the seed', async () => {
    const lines: string[] = [];
    for (let i = 0; i < 120; i++) lines.push(todoLine(`todo ${i}`));
    writeFileSync(file, lines.join('\n') + '\n');
    await make().watch('s1', file, onEvents);
    const todos = seeds.flat().find((e) => e.type === 'todos_update');
    expect(todos?.type === 'todos_update' && todos.payload.todos[0]?.content).toBe('todo 119');
    expect(SEED_LINES).toBe(50);

    // a task list written before those 50 lines is not found
    writeFileSync(
      file,
      [todoLine('early'), ...Array.from({ length: 60 }, (_, i) => textLine(`m${i}`))].join('\n') +
        '\n',
    );
    seeds = [];
    tailer?.stop('s1');
    await make().watch('s1', file, onEvents);
    expect(seeds.flat().some((e) => e.type === 'todos_update')).toBe(false);
  });

  it('copes with an empty file, a file that ends mid-line, and a file that does not exist yet', async () => {
    writeFileSync(file, '');
    expect(await make().watch('e', file, onEvents)).toEqual({ ok: true });
    expect(seeds).toEqual([]);

    const half = textLine('half written');
    const other = join(dir, 'half.jsonl');
    writeFileSync(other, textLine('done line') + '\n' + half.slice(0, 40));
    await tailer!.watch('h', other, onEvents);
    appendFileSync(other, half.slice(40) + '\n');
    await settle(() => expect(messages()).toEqual(['half written']));

    expect(await tailer!.watch('m', join(dir, 'later.jsonl'), onEvents)).toEqual({
      ok: false,
      reason: 'missing',
    });
    expect(tailer!.isWatching('m')).toBe(false);
  });

  it('seeds a big file from its tail, dropping the cut first line', async () => {
    const big = Array.from({ length: 4000 }, (_, i) => textLine(`filler ${i} ${'x'.repeat(400)}`));
    writeFileSync(file, big.join('\n') + '\n' + todoLine('latest') + '\n');
    expect(statSync(file).size).toBeGreaterThan(1024 * 1024);
    await make().watch('s1', file, onEvents);
    const todos = seeds.flat().find((e) => e.type === 'todos_update');
    expect(todos?.type === 'todos_update' && todos.payload.todos[0]?.content).toBe('latest');
  });
});

describe('following appended lines', () => {
  it('delivers each append once and reads only the new bytes', async () => {
    writeFileSync(file, textLine('seed') + '\n');
    await make().watch('s1', file, onEvents);
    appendFileSync(file, textLine('one') + '\n');
    await settle(() => expect(messages()).toEqual(['one']));
    appendFileSync(file, textLine('two') + '\n' + textLine('three') + '\n');
    await settle(() => expect(messages()).toEqual(['one', 'two', 'three']));
    await quiet();
    expect(messages()).toEqual(['one', 'two', 'three']);
  });

  it('keeps a half-written line until its newline arrives', async () => {
    writeFileSync(file, '');
    await make().watch('s1', file, onEvents);
    const line = textLine('split in two');
    appendFileSync(file, line.slice(0, 50));
    await quiet(100);
    expect(messages()).toEqual([]);
    appendFileSync(file, line.slice(50));
    await quiet(100);
    expect(messages()).toEqual([]); // still no newline
    appendFileSync(file, '\n');
    await settle(() => expect(messages()).toEqual(['split in two']));
  });

  it('handles multi-byte characters split across reads', async () => {
    writeFileSync(file, '');
    await make().watch('s1', file, onEvents);
    const bytes = Buffer.from(textLine('héllo wörld 😀 日本語') + '\n', 'utf8');
    const cut = bytes.indexOf(0xf0) + 2; // in the middle of the emoji
    appendFileSync(file, bytes.subarray(0, cut));
    await quiet(80);
    appendFileSync(file, bytes.subarray(cut));
    await settle(() => expect(messages()).toEqual(['héllo wörld 😀 日本語']));
  });

  it('survives garbage lines in the file', async () => {
    writeFileSync(file, '');
    await make().watch('s1', file, onEvents);
    appendFileSync(file, 'garbage\n{"type":\n\u0000\n' + textLine('after garbage') + '\n');
    await settle(() => expect(messages()).toEqual(['after garbage']));
  });

  it('reads a big append in several cycles', async () => {
    writeFileSync(file, '');
    await make({ maxReadBytes: 2000 }).watch('s1', file, onEvents);
    const lines = Array.from({ length: 40 }, (_, i) => textLine(`big ${i}`));
    appendFileSync(file, lines.join('\n') + '\n');
    expect(statSync(file).size).toBeGreaterThan(2000 * 3);
    await settle(() => expect(messages()).toHaveLength(40));
    expect(messages()[0]).toBe('big 0');
    expect(messages()[39]).toBe('big 39');
  });

  it('poke() reads what a missed file event left behind', async () => {
    writeFileSync(file, '');
    const t = make();
    await t.watch('s1', file, onEvents);
    appendFileSync(file, textLine('x') + '\n');
    t.poke('s1');
    t.poke('nobody');
    await settle(() => expect(messages()).toEqual(['x']));
  });
});

describe('truncated and replaced files', () => {
  it('starts over from the beginning when the file is cut shorter', async () => {
    writeFileSync(file, textLine('a'.repeat(300)) + '\n' + textLine('b'.repeat(300)) + '\n');
    await make().watch('s1', file, onEvents);
    truncateSync(file, 0);
    await quiet(60);
    appendFileSync(file, textLine('fresh start') + '\n');
    await settle(() => expect(messages()).toContain('fresh start'));
  });

  it('starts over when the file is rewritten shorter in one go', async () => {
    writeFileSync(file, textLine('long '.repeat(80)) + '\n');
    await make().watch('s1', file, onEvents);
    writeFileSync(file, textLine('short') + '\n');
    await settle(() => expect(messages()).toEqual(['short']));
  });

  it('follows a replaced file (rename over it) from its start', async () => {
    writeFileSync(file, textLine('original') + '\n');
    await make().watch('s1', file, onEvents);
    const replacement = join(dir, 'next.jsonl.tmp');
    writeFileSync(
      replacement,
      textLine('replacement one') + '\n' + textLine('replacement two') + '\n',
    );
    renameSync(replacement, file);
    await settle(() => expect(messages()).toEqual(['replacement one', 'replacement two']));
    appendFileSync(file, textLine('after replace') + '\n');
    await settle(() => expect(messages()).toContain('after replace'));
  });

  it('waits for a deleted file to come back, then reads the new one', async () => {
    writeFileSync(file, textLine('original') + '\n');
    const t = make();
    await t.watch('s1', file, onEvents);
    rmSync(file);
    await quiet(100);
    expect(t.isWatching('s1')).toBe(true);
    writeFileSync(file, textLine('reborn') + '\n');
    await settle(() => expect(messages()).toEqual(['reborn']));
  });
});

describe('path rules', () => {
  it('refuses a file outside the projects folder and reads nothing', async () => {
    const outside = join(base, 'config', 'outside.jsonl');
    writeFileSync(outside, textLine('secret') + '\n');
    const t = make();
    expect(await t.watch('s1', outside, onEvents)).toEqual({ ok: false, reason: 'outside' });
    expect(t.size).toBe(0);
    expect(seeds).toEqual([]);
    appendFileSync(outside, textLine('more') + '\n');
    await quiet();
    expect(live).toEqual([]);
  });

  it('refuses the Claude login file', async () => {
    const credentials = join(base, 'config', '.credentials.json');
    writeFileSync(credentials, '{"claudeAiOauth":{}}');
    const t = make();
    expect((await t.watch('s1', credentials, onEvents)).ok).toBe(false);
    expect(t.size).toBe(0);
  });

  it('refuses a folder link inside projects/ that leads outside', async () => {
    const elsewhere = join(base, 'elsewhere');
    mkdirSync(elsewhere);
    writeFileSync(join(elsewhere, 'x.jsonl'), textLine('stolen') + '\n');
    symlinkSync(elsewhere, join(root, 'link'), process.platform === 'win32' ? 'junction' : 'dir');
    const t = make();
    expect(await t.watch('s1', join(root, 'link', 'x.jsonl'), onEvents)).toEqual({
      ok: false,
      reason: 'outside',
    });
    expect(seeds).toEqual([]);
  });

  it('stops following when the path is swapped for a link that leads outside', async () => {
    writeFileSync(file, textLine('inside') + '\n');
    const t = make();
    await t.watch('s1', file, onEvents);
    // Swap the project folder for a link to a folder with a file of the same name
    const elsewhere = join(base, 'elsewhere');
    mkdirSync(elsewhere);
    writeFileSync(join(elsewhere, 'session.jsonl'), textLine('stolen') + '\n');
    const moved = join(root, 'proj-old');
    renameSync(dir, moved);
    symlinkSync(elsewhere, dir, process.platform === 'win32' ? 'junction' : 'dir');
    t.poke('s1');
    await settle(() => expect(t.isWatching('s1')).toBe(false));
    expect(messages()).not.toContain('stolen');
  });

  it('does not accept the same key with a different refused path as a restart', async () => {
    writeFileSync(file, '');
    const t = make();
    await t.watch('s1', file, onEvents);
    const bad = join(base, 'other.jsonl');
    writeFileSync(bad, '');
    expect((await t.watch('s1', bad, onEvents)).ok).toBe(false);
    expect(t.isWatching('s1')).toBe(false); // the old follow was dropped; nothing outside is followed
  });
});

describe('never changes the file', () => {
  it('leaves content and modification time untouched', async () => {
    const original = textLine('keep me') + '\n' + todoLine('plan') + '\n';
    writeFileSync(file, original);
    const before = statSync(file);
    const t = make();
    await t.watch('s1', file, onEvents);
    t.poke('s1');
    await quiet(150);
    t.stop('s1');
    const after = statSync(file);
    expect(readFileSync(file, 'utf8')).toBe(original);
    expect(after.mtimeMs).toBe(before.mtimeMs);
    expect(after.size).toBe(before.size);
  });

  it('lets the owner delete the file while it is followed (no lock is held)', async () => {
    writeFileSync(file, textLine('x') + '\n');
    await make().watch('s1', file, onEvents);
    expect(() => rmSync(file)).not.toThrow();
  });
});

describe('stopping', () => {
  it('stop() ends delivery and is idempotent', async () => {
    writeFileSync(file, '');
    const t = make();
    await t.watch('s1', file, onEvents);
    t.stop('s1');
    t.stop('s1');
    expect(t.isWatching('s1')).toBe(false);
    appendFileSync(file, textLine('ignored') + '\n');
    await quiet(150);
    expect(live).toEqual([]);
  });

  it('a stop while the start is still in flight cancels the start', async () => {
    writeFileSync(file, textLine('x') + '\n');
    const t = make();
    const pending = t.watch('s1', file, onEvents);
    t.stop('s1');
    expect((await pending).ok).toBe(false);
    expect(t.isWatching('s1')).toBe(false);
    expect(seeds).toEqual([]);
  });

  it('dispose() stops everything', async () => {
    writeFileSync(file, '');
    const other = join(dir, 'b.jsonl');
    writeFileSync(other, '');
    const t = make();
    await t.watch('a', file, onEvents);
    await t.watch('b', other, onEvents);
    expect(t.size).toBe(2);
    t.dispose();
    expect(t.size).toBe(0);
    expect((await t.watch('c', file, onEvents)).ok).toBe(false);
  });

  it('a second watch() for the same session and path only asks for a read', async () => {
    writeFileSync(file, '');
    const t = make();
    await t.watch('s1', file, onEvents);
    appendFileSync(file, textLine('one') + '\n');
    expect(await t.watch('s1', file, onEvents)).toEqual({ ok: true });
    expect(t.size).toBe(1);
    await settle(() => expect(messages()).toEqual(['one']));
  });
});

describe('debounce and inactivity (virtual clock)', () => {
  let clock: ManualScheduler;
  beforeEach(() => {
    clock = new ManualScheduler();
  });
  const makeVirtual = () =>
    make({ scheduler: clock, now: () => clock.now, debounceMs: 150, maxWaitMs: 1000 });
  // Start following an empty file and PROVE the start-up read is over
  const startVirtual = async () => {
    writeFileSync(file, '');
    const t = makeVirtual();
    await t.watch('s1', file, onEvents);
    appendFileSync(file, textLine('ready') + '\n');
    await settle(() => {
      // only nudge while the marker has not arrived
      if (!messages().includes('ready')) {
        t.poke('s1');
        clock.advance(200); // past the 150 ms debounce: fires the pending read
      }
      expect(messages()).toContain('ready');
    });
    live = [];
    return t;
  };

  it('many pokes within the debounce window become one read', async () => {
    const t = await startVirtual();
    appendFileSync(file, textLine('a') + '\n' + textLine('b') + '\n');
    for (let i = 0; i < 25; i++) {
      t.poke('s1');
      clock.advance(10); // each poke restarts the 150 ms wait
    }
    await quiet(60);
    expect(live).toEqual([]); // 250 ms passed, but the wait kept restarting
    clock.advance(200); // (the real file event may have restarted the wait once more)
    await settle(() => expect(messages()).toEqual(['a', 'b']));
    expect(live).toHaveLength(1);
  });

  it('under constant activity it still reads at least once per maxWait', async () => {
    const t = await startVirtual();
    appendFileSync(file, textLine('busy') + '\n');
    for (let i = 0; i < 12; i++) {
      t.poke('s1');
      clock.advance(100); // never quiet for 150 ms
    }
    await settle(() => expect(messages()).toEqual(['busy']));
  });

  it('stops by itself after the inactivity time, and a later append is not delivered', async () => {
    const t = await startVirtual();
    clock.advance(29 * 60 * 1000);
    expect(t.isWatching('s1')).toBe(true);
    clock.advance(2 * 60 * 1000);
    expect(t.isWatching('s1')).toBe(false);
    appendFileSync(file, textLine('late') + '\n');
    await quiet(100);
    expect(live).toEqual([]);
  });

  it('activity postpones the inactivity stop', async () => {
    const t = await startVirtual();
    clock.advance(20 * 60 * 1000);
    appendFileSync(file, textLine('still here') + '\n');
    t.poke('s1');
    clock.advance(200);
    await settle(() => expect(messages()).toEqual(['still here']));
    clock.advance(20 * 60 * 1000); // 20 min after the activity: still within the 30
    expect(t.isWatching('s1')).toBe(true);
    clock.advance(11 * 60 * 1000);
    expect(t.isWatching('s1')).toBe(false);
  });
});

describe('rate limiting', () => {
  it('a burst of lines becomes one small batch', async () => {
    writeFileSync(file, '');
    await make().watch('s1', file, onEvents);
    const lines: string[] = [];
    for (let i = 0; i < 300; i++) lines.push(textLine(`m${i}`), todoLine(`t${i}`));
    appendFileSync(file, lines.join('\n') + '\n');
    // wait for the newest line (a slow machine may need more than one read cycle), then for any
    // stragglers
    await settle(() => {
      const done = liveEvents().filter((e) => e.type === 'message_done');
      const last = done.at(-1);
      expect(last?.type === 'message_done' && last.payload.text).toBe('m299');
    });
    await quiet(100);
    const all = liveEvents();
    expect(all.filter((e) => e.type === 'todos_update')).toHaveLength(live.length); // one per batch
    expect(all.filter((e) => e.type === 'message_done').length).toBeLessThanOrEqual(
      MAX_MESSAGES_PER_BATCH * live.length,
    );
    expect(all.length).toBeLessThan(250);
    const last = all.filter((e) => e.type === 'message_done').at(-1);
    expect(last?.type === 'message_done' && last.payload.text).toBe('m299'); // the newest survives
  });
});

describe('coalesce', () => {
  const todos = (content: string): TranscriptEvent => ({
    type: 'todos_update',
    payload: { todos: [{ content, status: 'pending' }] },
  });
  const msg = (text: string): TranscriptEvent[] => [
    { type: 'message_delta', payload: { text } },
    { type: 'message_done', payload: { text } },
  ];

  it('keeps only the newest of each latest-wins type, in order', () => {
    const out = coalesce([
      todos('1'),
      { type: 'context_usage', payload: { used: 1, window: 10 } },
      todos('2'),
      { type: 'context_usage', payload: { used: 2, window: 10 } },
      { type: 'tool_output', payload: { toolUseId: 'a', tail: 'x', isError: false } },
      { type: 'tool_output', payload: { toolUseId: 'b', tail: 'y', isError: false } },
    ]);
    expect(out.map((e) => e.type)).toEqual(['todos_update', 'context_usage', 'tool_output']);
    expect(out[0]).toEqual(todos('2'));
    expect(out[2]).toMatchObject({ payload: { toolUseId: 'b' } });
  });

  it('keeps the newest messages, in order, when there are too many', () => {
    const events = Array.from({ length: 80 }, (_, i) => msg(`m${i}`)).flat();
    const out = coalesce(events);
    const done = out.filter((e) => e.type === 'message_done');
    expect(done).toHaveLength(MAX_MESSAGES_PER_BATCH);
    expect(done[0]).toMatchObject({ payload: { text: 'm30' } });
    expect(done.at(-1)).toMatchObject({ payload: { text: 'm79' } });
  });

  it('passes a small batch through unchanged', () => {
    const events = [...msg('a'), todos('x')];
    expect(coalesce(events)).toEqual(events);
    expect(coalesce([])).toEqual([]);
  });
});
