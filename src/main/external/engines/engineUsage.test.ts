import { describe, expect, it } from 'vitest';
import type { AgentEvent } from '@shared/events';
import { RunTracker } from '@shared/runRecord';
import { buildWrapped } from '@shared/wrapped/build';
import { foldTurn } from '@shared/wrapped/fold';
import { ManualScheduler } from '../../agents/Scheduler';
import { CodexRolloutParser } from './codexRollout';
import { GeminiChatParser } from './geminiChat';
import { EngineSessionMonitor, GEMINI_QUIET_MS, geminiProjectHash, type MonitorFs } from './EngineSessionMonitor';
import type { MonitorItem } from './monitorTypes';

const jl = (...records: unknown[]) => records.map((r) => JSON.stringify(r)).join('\n') + '\n';
type Triple = [input: number, cached: number, output: number];

const codexTokens = (total: Triple, last: Triple | null, reasoning = 0) => {
  const u = (t: Triple, r = 0) => ({
    input_tokens: t[0],
    cached_input_tokens: t[1],
    output_tokens: t[2],
    reasoning_output_tokens: r,
    total_tokens: t[0] + t[2],
  });
  return {
    type: 'event_msg',
    payload: {
      type: 'token_count',
      info: {
        total_token_usage: u(total, reasoning),
        ...(last ? { last_token_usage: u(last, reasoning) } : {}),
        model_context_window: 272000,
      },
    },
  };
};
const cMeta = { type: 'session_meta', payload: { id: 'sess-1', cwd: 'C:\\work\\demo', source: 'cli' } };
const cStart = { type: 'event_msg', payload: { type: 'task_started' } };
const cPrompt = (t: string) => ({ type: 'event_msg', payload: { type: 'user_message', message: t } });
const cDone = { type: 'event_msg', payload: { type: 'task_complete', last_agent_message: 'ok' } };
const turnUsages = (items: MonitorItem[]) =>
  items.flatMap((i) => (i.kind === 'turn_end' ? [i.usage] : []));

describe('Codex token usage per turn', () => {
  it('adds each model call once (last_token_usage) and never counts the session total again', () => {
    const items = new CodexRolloutParser(() => '').push(
      jl(
        cMeta,
        cStart,
        cPrompt('first'),
        codexTokens([1000, 800, 50], [1000, 800, 50]),
        codexTokens([1000, 800, 50], [1000, 800, 50]), // the same event repeated after a rate-limit update
        codexTokens([2600, 1800, 130], [1600, 1000, 80]),
        cDone,
        cStart,
        cPrompt('second'),
        codexTokens([4000, 3000, 200], [1400, 1200, 70]),
        cDone,
      ),
    );
    expect(turnUsages(items)).toEqual([
      // (1000-800) + (1600-1000) new input; 800 + 1000 cached; 50 + 80 output
      { input: 800, cacheRead: 1800, cacheWrite: 0, output: 130 },
      { input: 200, cacheRead: 1200, cacheWrite: 0, output: 70 },
    ]);
  });

  it('reasoning tokens are already inside output_tokens: they are not added a second time', () => {
    const items = new CodexRolloutParser(() => '').push(
      jl(cMeta, cStart, cPrompt('think'), codexTokens([500, 100, 400], [500, 100, 400], 300), cDone),
    );
    expect(turnUsages(items)).toEqual([{ input: 400, cacheRead: 100, cacheWrite: 0, output: 400 }]);
  });

  it('a session joined halfway does not charge its whole history to one turn', () => {
    // the first count Crew sees is a call deep into the session: the total says 90k, the call
    // itself cost 1.5k
    const items = new CodexRolloutParser(() => '').push(
      jl(cMeta, cStart, cPrompt('go on'), codexTokens([90_000, 80_000, 4000], [1500, 1000, 100]), cDone),
    );
    expect(turnUsages(items)).toEqual([{ input: 500, cacheRead: 1000, cacheWrite: 0, output: 100 }]);
  });

  it('falls back to the difference of totals when a record has no per-call figure', () => {
    const items = new CodexRolloutParser(() => '').push(
      jl(
        cMeta,
        cStart,
        cPrompt('a'),
        codexTokens([1000, 0, 100], null),
        codexTokens([1800, 500, 160], null),
        cDone,
      ),
    );
    // the first has nothing to subtract from (its own total), the second adds the growth
    expect(turnUsages(items)).toEqual([{ input: 1300, cacheRead: 500, cacheWrite: 0, output: 160 }]);
  });

  it('a turn with no token_count reports no usage', () => {
    const items = new CodexRolloutParser(() => '').push(jl(cMeta, cStart, cPrompt('a'), cDone));
    expect(turnUsages(items)).toEqual([undefined]);
  });
});

describe('Gemini token usage per turn', () => {
  const set = { $set: { sessionId: 'g-1', directories: ['C:\\work\\demo'] } };
  const user = (id: string, t: string) => ({ id, type: 'user', content: t });
  const reply = (id: string, tokens: object) => ({ id, type: 'gemini', content: 'text', tokens });
  const close = (parser: GeminiChatParser) => turnUsages(parser.closeTurn());

  it('adds every reply of a turn once; thoughts count as output, cached is split out, tool tokens are input', () => {
    const parser = new GeminiChatParser(() => '');
    parser.push(
      jl(
        set,
        user('u1', 'go'),
        reply('r1', { input: 1000, output: 50, cached: 400, thoughts: 20, tool: 0, total: 1070 }),
        reply('r2', { input: 1500, output: 80, cached: 900, thoughts: 10, tool: 100, total: 1690 }),
      ),
    );
    expect(close(parser)).toEqual([
      { input: 600 + 600 + 100, cacheRead: 1300, cacheWrite: 0, output: 70 + 90 },
    ]);
  });

  it('a later record of the same message (a $patch) is not counted twice, and growth is added once', () => {
    const parser = new GeminiChatParser(() => '');
    parser.push(
      jl(
        set,
        user('u1', 'go'),
        reply('r1', { input: 1000, output: 50, cached: 0, thoughts: 0 }),
        { $patch: { id: 'r1', tokens: { input: 1000, output: 50, cached: 0, thoughts: 0 } } },
        { $patch: { id: 'r1', tokens: { input: 1000, output: 70, cached: 0, thoughts: 0 } } },
      ),
    );
    expect(close(parser)).toEqual([{ input: 1000, cacheRead: 0, cacheWrite: 0, output: 70 }]);
  });

  it('keeps each turn to its own replies, and a late patch of an earlier turn adds nothing', () => {
    const parser = new GeminiChatParser(() => '');
    parser.push(jl(set, user('u1', 'one'), reply('r1', { input: 100, output: 10, cached: 0, thoughts: 0 })));
    const second = parser.push(
      jl(
        user('u2', 'two'),
        { $patch: { id: 'r1', tokens: { input: 900, output: 90, cached: 0, thoughts: 0 } } },
        reply('r2', { input: 200, output: 20, cached: 0, thoughts: 0 }),
      ),
    );
    expect(turnUsages(second)).toEqual([{ input: 100, cacheRead: 0, cacheWrite: 0, output: 10 }]);
    expect(close(parser)).toEqual([{ input: 200, cacheRead: 0, cacheWrite: 0, output: 20 }]);
  });

  it('a reply with no tokens leaves the turn without usage', () => {
    const parser = new GeminiChatParser(() => '');
    parser.push(jl(set, user('u1', 'go'), { id: 'r1', type: 'gemini', content: 'hi' }));
    expect(close(parser)).toEqual([undefined]);
  });
});

function memoryFs(files: Map<string, { text: string; mtimeMs: number }>): MonitorFs {
  const norm = (p: string) => p.replace(/\\/g, '/');
  return {
    readdir: async (dir) => {
      const prefix = norm(dir).replace(/\/$/, '') + '/';
      const names = new Set<string>();
      for (const path of files.keys()) {
        const p = norm(path);
        if (p.startsWith(prefix)) names.add(p.slice(prefix.length).split('/')[0] as string);
      }
      return [...names];
    },
    stat: async (path) => {
      const file = [...files.entries()].find(([p]) => norm(p) === norm(path));
      if (file) return { mtimeMs: file[1].mtimeMs, size: Buffer.byteLength(file[1].text), dir: false };
      const prefix = norm(path) + '/';
      return [...files.keys()].some((p) => norm(p).startsWith(prefix))
        ? { mtimeMs: 0, size: 0, dir: true }
        : null;
    },
    read: async (path, from, length) => {
      const file = [...files.entries()].find(([p]) => norm(p) === norm(path));
      return Buffer.from(file?.[1].text ?? '').subarray(from, from + length);
    },
  };
}

describe('Wrapped counts Codex and Gemini tokens', () => {
  it('a finished Codex turn and a finished Gemini turn reach the tokens total and the per-agent totals', async () => {
    const now = { t: Date.parse('2026-11-23T10:05:00Z') };
    const files = new Map<string, { text: string; mtimeMs: number }>();
    const codexFile = '/home/me/.codex/sessions/2026/11/23/rollout-wrapped.jsonl';
    const geminiFile = `/home/me/.gemini/tmp/${geminiProjectHash('C:\\work\\demo')}/chats/session-wrapped.jsonl`;
    // sessions Crew meets while they are mid-turn
    files.set(codexFile, {
      text: jl(
        { type: 'session_meta', payload: { id: 'sess-w', cwd: 'C:\\work\\demo', source: 'cli' } },
        cStart,
        cPrompt('add a test'),
        codexTokens([3000, 2000, 200], [3000, 2000, 200]),
      ),
      mtimeMs: now.t,
    });
    files.set(geminiFile, {
      text: jl(
        { $set: { sessionId: 'g-w', directories: ['C:\\work\\demo'] } },
        { id: 'u1', type: 'user', content: 'explain it' },
      ),
      mtimeMs: now.t,
    });
    const events: AgentEvent[] = [];
    const monitor = new EngineSessionMonitor({
      host: {
        addExternal: () => true,
        removeExternal: () => undefined,
        publishExternal: (e) => void events.push({ ...e, seq: events.length + 1, ts: now.t + events.length } as AgentEvent),
      },
      scheduler: new ManualScheduler(),
      getMode: () => 'on',
      getRoomFolders: () => ['C:\\work\\demo'],
      isOwnSession: () => false,
      codexHome: '/home/me/.codex',
      geminiHome: '/home/me',
      now: () => now.t,
      fs: memoryFs(files),
      zstd: null,
    });
    await monitor.scanNow();
    // both finish while Crew watches
    files.get(codexFile)!.text += jl(codexTokens([5000, 3500, 300], [2000, 1500, 100]), cDone);
    files.get(geminiFile)!.text += jl({
      id: 'r1',
      type: 'gemini',
      content: 'It compiles it.',
      tokens: { input: 4000, output: 120, cached: 1000, thoughts: 30, tool: 0, total: 4150 },
    });
    await monitor.readNow();
    now.t += GEMINI_QUIET_MS + 1;
    await monitor.readNow();
    monitor.dispose();

    const tracker = new RunTracker((agentId) => ({
      agentName: agentId.startsWith('ext-codex') ? 'Codex' : 'Gemini',
      roomId: 'room-1',
      terminal: true,
      engine: agentId.startsWith('ext-codex') ? 'codex-cli' : 'gemini-cli',
    }));
    for (const e of events) tracker.handle(e);
    const turns = tracker
      .recent()
      .map((b) => b.turn)
      .filter((t) => t.outcome !== 'running');
    const usage = Object.fromEntries(turns.map((t) => [t.engine, t.usage]));
    // Codex: (3000-2000) + (2000-1500) new input; 2000 + 1500 cached; 200 + 100 output
    expect(usage['codex-cli']).toEqual({ input: 1500, cacheRead: 3500, cacheWrite: 0, output: 300 });
    // Gemini: 4000 input of which 1000 cached; 120 output + 30 thoughts
    expect(usage['gemini-cli']).toEqual({ input: 3000, cacheRead: 1000, cacheWrite: 0, output: 150 });

    const stats = buildWrapped(
      {
        turns: turns.map(foldTurn),
        beansByDay: {},
        achievementTimes: [],
        roomLevels: {},
        historyFull: false,
      },
      'all',
      { now: now.t + 60_000 },
    );
    expect(stats.tokens).toMatchObject({ total: 5300 + 4150, measured: 2, turns: 2, output: 450 });
    expect(stats.topAgent?.tokens).toBe(5300);
  });
});
