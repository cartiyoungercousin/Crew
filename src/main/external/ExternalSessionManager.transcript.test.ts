import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AgentEvent } from '@shared/events';
import { EXTERNAL_IDLE_MS, type ExternalEventName } from '@shared/external';
import { AgentManager } from '../agents/AgentManager';
import { ManualScheduler } from '../agents/Scheduler';
import { UsageMeter } from '../agents/UsageMeter';
import { setGuardEvaluator } from '../approvals/guard';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import type { Db } from '../storage';
import { ExternalSessionManager } from './ExternalSessionManager';
import type { TranscriptSource, TranscriptWatchResult } from './TranscriptTailer';
import type { TranscriptEvent } from './transcriptParser';

type Listener = (events: TranscriptEvent[], kind: 'seed' | 'live') => void;

class FakeSource implements TranscriptSource {
  watched: { key: string; path: string }[] = [];
  stopped: string[] = [];
  listeners = new Map<string, Listener>();
  result: TranscriptWatchResult = { ok: true };
  watch(key: string, path: string, onEvents: Listener): Promise<TranscriptWatchResult> {
    this.watched.push({ key, path });
    if (this.result.ok) this.listeners.set(key, onEvents);
    return Promise.resolve(this.result);
  }
  stop(key: string): void {
    this.stopped.push(key);
    // keep the listener: a late delivery after stop must be ignored by the manager
  }
  send(key: string, events: TranscriptEvent[], kind: 'seed' | 'live' = 'live'): void {
    this.listeners.get(key)?.(events, kind);
  }
}

let db: Db;
let clock: ManualScheduler;
let manager: AgentManager;
let external: ExternalSessionManager;
let source: FakeSource;
let events: AgentEvent[];

const CWD = 'C:\\Users\\me\\projects\\demo';
const TRANSCRIPT = 'C:\\Users\\me\\.claude\\projects\\demo\\s1.jsonl';

beforeEach(() => {
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  clock = new ManualScheduler();
  events = [];
  source = new FakeSource();
  manager = new AgentManager({
    db,
    meter: new UsageMeter(),
    workspaceRoot: '/ws',
    scheduler: clock,
    onEvent: (m) => events.push(m.event),
    onAgentsChanged: () => undefined,
  });
  external = new ExternalSessionManager({
    host: manager,
    scheduler: clock,
    now: () => clock.now,
    getPermissionTimeoutMs: () => 120_000,
    transcripts: source,
  });
});

afterEach(() => {
  setGuardEvaluator(null);
  external.dispose();
  manager.dispose();
  db.close();
});

const fire = (
  event: ExternalEventName,
  payload: Record<string, unknown> = {},
  session = 's1',
  withTranscript = true,
) =>
  external.handle(
    {
      event,
      payload: {
        session_id: session,
        cwd: CWD,
        ...(withTranscript ? { transcript_path: TRANSCRIPT } : {}),
        ...payload,
      },
    },
    new AbortController().signal,
  );
const agent = (session = 's1') => manager.get(`ext-${session}`)!;
const assistantTexts = () =>
  agent()
    .messages.filter((m) => m.role === 'assistant')
    .map((m) => m.text);
const types = () => events.map((e) => e.type);

const reply = (text: string): TranscriptEvent[] => [
  { type: 'message_delta', payload: { text } },
  { type: 'message_done', payload: { text } },
];

describe('starting and stopping the tail', () => {
  it('follows the transcript_path of a hook call, once per session and path', async () => {
    await fire('SessionStart');
    await fire('UserPromptSubmit', { prompt: 'hi' });
    expect(source.watched[0]).toEqual({ key: 's1', path: TRANSCRIPT });
    // every hook call just nudges the same watch (the tailer decides what to do with it)
    expect(new Set(source.watched.map((w) => `${w.key}|${w.path}`)).size).toBe(1);
  });

  it('does nothing without a transcript_path, or without a transcript source', async () => {
    await fire('SessionStart', {}, 's1', false);
    expect(source.watched).toEqual([]);

    const bare = new ExternalSessionManager({
      host: manager,
      scheduler: clock,
      now: () => clock.now,
      getPermissionTimeoutMs: () => 1000,
    });
    await bare.handle(
      {
        event: 'SessionStart',
        payload: { session_id: 'x', cwd: CWD, transcript_path: TRANSCRIPT },
      },
      new AbortController().signal,
    );
    expect(agent('x')).toBeDefined();
    bare.dispose();
  });

  it('does not try a refused path again, but does retry a file that is not there yet', async () => {
    source.result = { ok: false, reason: 'outside' };
    await fire('SessionStart');
    await Promise.resolve();
    await fire('PreToolUse', {
      tool_name: 'Read',
      tool_input: { file_path: 'a' },
      tool_use_id: 'u1',
    });
    expect(source.watched).toHaveLength(1);

    source.watched = [];
    source.result = { ok: false, reason: 'missing' };
    await fire('SessionStart', {}, 's2');
    await Promise.resolve();
    await fire('UserPromptSubmit', { prompt: 'x' }, 's2');
    expect(source.watched.length).toBeGreaterThan(1);
  });

  it('stops following on SessionEnd, on idle removal and on dispose', async () => {
    await fire('SessionStart');
    await fire('SessionEnd');
    expect(source.stopped).toContain('s1');

    source.stopped = [];
    await fire('SessionStart', {}, 's2');
    clock.advance(EXTERNAL_IDLE_MS + 1);
    external.sweep();
    expect(source.stopped).toContain('s2');

    source.stopped = [];
    await fire('SessionStart', {}, 's3');
    external.dispose();
    expect(source.stopped).toContain('s3');
  });

  it('ignores a late delivery from a session that has ended', async () => {
    await fire('SessionStart');
    await fire('SessionEnd');
    const before = events.length;
    source.send('s1', reply('too late'));
    expect(events).toHaveLength(before);
  });
});

describe('transcript events reach the agent state', () => {
  it('fills the monitor fields through the normal reducer', async () => {
    await fire('SessionStart');
    source.send(
      's1',
      [
        { type: 'todos_update', payload: { todos: [{ content: 'Do it', status: 'in_progress' }] } },
        { type: 'model_info', payload: { model: 'claude-sonnet-5-5' } },
        { type: 'context_usage', payload: { used: 60_000, window: 200_000 } },
        {
          type: 'tool_output',
          payload: { toolUseId: 'b1', tail: 'out', tool: 'Bash', isError: true },
        },
        { type: 'test_result', payload: { toolUseId: 'b1', command: 'npm test', passed: false } },
        { type: 'compaction', payload: { phase: 'end', preTokens: 190_000 } },
      ],
      'seed',
    );
    const a = agent();
    expect(a.todos).toEqual([{ content: 'Do it', status: 'in_progress' }]);
    expect(a.model).toBe('claude-sonnet-5-5');
    expect(a.context).toEqual({ used: 60_000, window: 200_000 });
    expect(a.outputTail).toMatchObject({
      toolUseId: 'b1',
      tool: 'Bash',
      tail: 'out',
      isError: true,
    });
    expect(a.lastTest).toMatchObject({ passed: false, command: 'npm test' });
    expect(a.lastCompactionTs).not.toBeNull();
  });

  it('never starts a turn: monitor events before any prompt leave the agent idle', async () => {
    await fire('SessionStart');
    source.send('s1', [
      ...reply('hello from before'),
      { type: 'model_info', payload: { model: 'm' } },
    ]);
    expect(types()).not.toContain('turn_start');
    expect(agent().busy).toBe(false);
    expect(agent().turnCount).toBe(0);
    expect(assistantTexts()).toEqual(['hello from before']);
  });

  it('a usage limit survives the Stop of the turn it happened in', async () => {
    await fire('UserPromptSubmit', { prompt: 'go' });
    source.send('s1', [
      { type: 'usage_limit', payload: { status: 'rejected', resetsAt: clock.now + 3_600_000 } },
    ]);
    expect(agent().limit?.status).toBe('rejected');
    await fire('Stop', {});
    expect(agent().limit?.status).toBe('rejected');
  });

  it('does not flip the character to "writing" while a tool runs', async () => {
    await fire('UserPromptSubmit', { prompt: 'go' });
    await fire('PreToolUse', {
      tool_name: 'Bash',
      tool_input: { command: 'ls' },
      tool_use_id: 'u1',
    });
    expect(agent().visual).toBe('running');
    source.send('s1', reply('text written before the tool'));
    expect(agent().visual).toBe('running');
    expect(types().filter((t) => t === 'message_delta')).toHaveLength(0);
    expect(assistantTexts()).toEqual(['text written before the tool']);
  });

  it('posts delta and done when nothing is running', async () => {
    await fire('UserPromptSubmit', { prompt: 'go' });
    source.send('s1', reply('streaming reply'));
    expect(types().filter((t) => t === 'message_delta')).toHaveLength(1);
    expect(agent().messages.at(-1)).toMatchObject({ text: 'streaming reply', streaming: false });
  });
});

describe('a reply is posted once', () => {
  it('transcript first, then the Stop hook with the same text', async () => {
    await fire('UserPromptSubmit', { prompt: 'go' });
    source.send('s1', reply('All done.\n\nThree files changed.'));
    await fire('Stop', { last_assistant_message: 'All done.\n\nThree files changed.' });
    expect(assistantTexts()).toEqual(['All done.\n\nThree files changed.']);
    expect(agent().busy).toBe(false);
  });

  it('the Stop hook first, then the transcript catches up', async () => {
    await fire('UserPromptSubmit', { prompt: 'go' });
    await fire('Stop', { last_assistant_message: 'Finished it.' });
    source.send('s1', reply('Finished it.'));
    expect(assistantTexts()).toEqual(['Finished it.']);
  });

  it('whitespace differences do not defeat the check', async () => {
    await fire('UserPromptSubmit', { prompt: 'go' });
    source.send('s1', reply('Line one\nLine two'));
    await fire('Stop', { last_assistant_message: 'Line one  Line two ' });
    expect(assistantTexts()).toHaveLength(1);
  });

  it('a Stop text made of several posted blocks is not posted again', async () => {
    await fire('UserPromptSubmit', { prompt: 'go' });
    source.send('s1', reply('Part one.'));
    source.send('s1', reply('Part two.'));
    await fire('Stop', { last_assistant_message: 'Part one. Part two.' });
    expect(assistantTexts()).toEqual(['Part one.', 'Part two.']);
  });

  it('different texts are both posted (intermediate text, then the final answer)', async () => {
    await fire('UserPromptSubmit', { prompt: 'go' });
    source.send('s1', reply('Let me look at the code.'));
    await fire('Stop', { last_assistant_message: 'The bug is on line 4.' });
    expect(assistantTexts()).toEqual(['Let me look at the code.', 'The bug is on line 4.']);
  });

  it('the same words in a later turn are posted again', async () => {
    await fire('UserPromptSubmit', { prompt: 'one' });
    source.send('s1', reply('Done.'));
    await fire('Stop', { last_assistant_message: 'Done.' });
    await fire('UserPromptSubmit', { prompt: 'two' });
    source.send('s1', reply('Done.'));
    await fire('Stop', { last_assistant_message: 'Done.' });
    expect(assistantTexts()).toEqual(['Done.', 'Done.']);
  });

  it('the same text read twice from the transcript is posted once', async () => {
    await fire('UserPromptSubmit', { prompt: 'go' });
    source.send('s1', reply('Twice'));
    source.send('s1', reply('Twice'));
    expect(assistantTexts()).toEqual(['Twice']);
  });

  it('empty text is ignored', async () => {
    await fire('UserPromptSubmit', { prompt: 'go' });
    source.send('s1', reply('   '));
    expect(assistantTexts()).toEqual([]);
  });
});
