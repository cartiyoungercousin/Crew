import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AgentEvent } from '@shared/events';
import type { ExternalEventName } from '@shared/external';
import { AgentManager } from '../agents/AgentManager';
import { ManualScheduler } from '../agents/Scheduler';
import { UsageMeter } from '../agents/UsageMeter';
import { EconomyService } from '../home/EconomyService';
import { Ledger } from '../home/ledger';
import { RunRecorder } from '../runs/RunRecorder';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import type { Db } from '../storage';
import { ExternalSessionManager } from './ExternalSessionManager';
import type { DiscoveredSession } from './transcriptDiscovery';
import type { TranscriptEvent } from './transcriptParser';
import type { TranscriptSource } from './TranscriptTailer';

const DAY = 86_400_000;
const CWD = 'C:\\x\\p';

let db: Db;
let t: { now: number };

beforeEach(() => {
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  t = { now: new Date(2026, 11, 20, 12).getTime() };
});
afterEach(() => db.close());

interface Run {
  external: ExternalSessionManager;
  manager: AgentManager;
  runs: RunRecorder;
  ledger: Ledger;
  eco: EconomyService;
  events: AgentEvent[];
  clock: ManualScheduler;
  fire: (event: ExternalEventName, payload?: Record<string, unknown>) => Promise<unknown>;
  turn: (prompt: string) => Promise<void>;
  // Hands transcript events to the session, as its file tail would.
  send: (events: TranscriptEvent[]) => void;
}

function launch(): Run {
  const clock = new ManualScheduler();
  const events: AgentEvent[] = [];
  const runs = new RunRecorder({
    db,
    now: () => t.now,
    describe: () => ({ agentName: 'T', roomId: null, terminal: true }),
  });
  const ledger = new Ledger({ db, now: () => t.now });
  const eco = new EconomyService({ db, ledger, getComfort: () => 0, now: () => t.now });
  const manager = new AgentManager({
    db,
    meter: new UsageMeter(),
    workspaceRoot: '/ws',
    scheduler: clock,
    onEvent: (m) => {
      const e = { ...m.event, ts: t.now };
      events.push(e);
      runs.handleEvent(e);
      eco.handleEvent(e);
    },
  });
  let listener: ((events: TranscriptEvent[], mode: string) => void) | undefined;
  const transcripts = {
    watch: (_id: string, _path: string, l: typeof listener) => {
      listener = l;
      return Promise.resolve({ ok: true });
    },
    stop: () => undefined,
  } as unknown as TranscriptSource;
  const external = new ExternalSessionManager({
    host: manager,
    scheduler: clock,
    now: () => t.now,
    getPermissionTimeoutMs: () => 1000,
    transcripts,
  });
  const fire = (event: ExternalEventName, payload: Record<string, unknown> = {}) =>
    external.handle(
      {
        event,
        payload: { session_id: 's1', cwd: CWD, transcript_path: 'C:\\x\\s1.jsonl', ...payload },
      },
      new AbortController().signal,
    );
  const turn = async (prompt: string) => {
    await fire('UserPromptSubmit', { prompt });
    await fire('Stop', { last_assistant_message: `ok ${prompt}` });
    t.now += 60_000;
  };
  return {
    external,
    manager,
    runs,
    ledger,
    eco,
    events,
    clock,
    fire,
    turn,
    send: (list) => listener?.(list, 'live'),
  };
}

const titles = (r: Run) =>
  r.runs
    .list({})
    .map((x) => x.title)
    .sort();

describe('turn ids of a terminal session are not reused', () => {
  it('turns after a restart of Crew are new rows, in history, Wrapped and Beans', async () => {
    const a = launch();
    for (const p of ['mon A', 'mon B', 'mon C']) await a.turn(p);
    const beansBefore = a.ledger.wallet().beans;
    a.external.dispose();
    a.manager.dispose();
    t.now += DAY;

    const b = launch();
    for (const p of ['tue D', 'tue E', 'tue F']) await b.turn(p);

    expect(titles(b)).toEqual(['mon A', 'mon B', 'mon C', 'tue D', 'tue E', 'tue F']);
    expect(b.runs.wrappedRows().rows).toHaveLength(6);
    expect(b.ledger.wallet().beans).toBeGreaterThan(beansBefore);
    expect(b.eco.doneTurnsToday()).toBe(3);
  });

  it('a resumed session (it ended, then started again) does not replace its earlier turns', async () => {
    const a = launch();
    await a.turn('one');
    await a.turn('two');
    await a.fire('SessionEnd', { reason: 'other' });
    await a.fire('SessionStart', { source: 'resume' });
    await a.turn('three');
    expect(titles(a)).toEqual(['one', 'three', 'two']);
    expect(a.runs.wrappedRows().rows).toHaveLength(3);
  });

  it('still reads the rows an older Crew wrote with the old ids, and does not touch them', async () => {
    const old = launch();
    const at = t.now;
    for (const e of [
      { type: 'turn_start', payload: { userMessage: 'old prompt' } },
      { type: 'message_done', payload: { text: 'old reply' } },
      { type: 'turn_end', payload: { reason: 'done' } },
    ]) {
      old.runs.handleEvent({
        ...e,
        agentId: 'ext-s1',
        turnId: 'ext-s1:t1', // the form before the stamp
        seq: 1,
        ts: at,
      } as AgentEvent);
    }
    old.external.dispose();
    old.manager.dispose();

    const b = launch();
    await b.turn('new prompt');
    expect(titles(b)).toEqual(['new prompt', 'old prompt']);
    const ids = b.runs.list({}).map((x) => x.turnId);
    expect(ids).toContain('ext-s1:t1');
    expect(new Set(ids).size).toBe(2);
    // the old row is still there with its own content
    expect(b.runs.get('ext-s1', 'ext-s1:t1')?.title).toBe('old prompt');
  });

  it('a turn id never holds a colon after the agent id, so the chat can tell which turn a message is from', async () => {
    const a = launch();
    await a.turn('one');
    const turnIds = new Set(a.events.filter((e) => e.type === 'turn_start').map((e) => e.turnId));
    expect(turnIds.size).toBe(1);
    const id = [...turnIds][0]!;
    expect(id.startsWith('ext-s1:t')).toBe(true);
    expect(id.slice('ext-s1:'.length)).not.toContain(':');
  });
});

const found = (over: Partial<DiscoveredSession> = {}): DiscoveredSession =>
  ({
    sessionId: 's1',
    cwd: CWD,
    transcriptPath: 'C:\\x\\s1.jsonl',
    mtimeMs: t.now - 600_000,
    live: false,
    meta: { customTitle: null, aiTitle: null, firstPrompt: null, entrypoint: null },
    team: [],
    subagents: [],
    background: [],
    activity: { state: 'idle', lastText: 'Yesterday answer' },
    ...over,
  }) as DiscoveredSession;

describe("showing an idle session's last reply is not a turn", () => {
  it('leaves no history row, no Wrapped row and no Beans, but the reply is in the chat', async () => {
    const a = launch();
    const before = a.ledger.wallet().beans;
    await a.external.ingestDiscovered([found()]);

    const agent = a.manager.get('ext-s1')!;
    expect(agent.messages.map((m) => m.text)).toContain('Yesterday answer');
    expect(agent.busy).toBe(false);
    expect(agent.turnCount).toBe(0);
    expect(a.runs.list({})).toHaveLength(0);
    expect(a.runs.wrappedRows().rows).toHaveLength(0);
    expect(a.ledger.wallet().beans).toBe(before);
    expect(a.eco.doneTurnsToday()).toBe(0);
    // every event of that turn says so
    const turnEvents = a.events.filter((e) => e.agentId === 'ext-s1');
    expect(turnEvents.map((e) => e.type)).toEqual(['turn_start', 'message_done', 'turn_end']);
    expect(turnEvents.every((e) => e.replay === true)).toBe(true);
  });

  it('a real turn afterwards is not marked and is recorded', async () => {
    const a = launch();
    await a.external.ingestDiscovered([found()]);
    a.events.length = 0;
    await a.turn('real work');
    expect(a.events.length).toBeGreaterThan(0);
    expect(a.events.some((e) => e.replay)).toBe(false);
    expect(titles(a)).toEqual(['real work']);
    expect(a.manager.get('ext-s1')!.turnCount).toBe(1);
  });

  it('a session found working is a real turn (it is not a replay)', async () => {
    const a = launch();
    await a.external.ingestDiscovered([
      found({ live: true, activity: { state: 'working' } as DiscoveredSession['activity'] }),
    ]);
    expect(a.events.find((e) => e.type === 'turn_start')?.replay).toBeUndefined();
    expect(a.manager.get('ext-s1')!.busy).toBe(true);
  });

  it('the same look at the same idle session twice shows the reply once', async () => {
    const a = launch();
    await a.external.ingestDiscovered([found()]);
    await a.external.ingestDiscovered([found()]);
    expect(
      a.manager.get('ext-s1')!.messages.filter((m) => m.text === 'Yesterday answer'),
    ).toHaveLength(1);
  });
});

describe('a Notification never opens a turn', () => {
  it('an idle_prompt a minute after Stop leaves the session idle, with no new turn', async () => {
    const a = launch();
    await a.turn('work');
    const starts = () => a.events.filter((e) => e.type === 'turn_start').length;
    expect(starts()).toBe(1);
    await a.fire('Notification', {
      message: 'Claude is waiting for your input',
      notification_type: 'idle_prompt',
    });
    expect(starts()).toBe(1);
    const agent = a.manager.get('ext-s1')!;
    expect(agent.busy).toBe(false);
    expect(agent.visual).not.toBe('thinking');
    // it is still a line in the chat
    expect(
      agent.messages.some((m) => m.role === 'system' && /waiting for your input/.test(m.text)),
    ).toBe(true);
    // and polls of the transcript folder do not make it busy either
    for (let i = 0; i < 5; i++) {
      t.now += 3000;
      await a.external.ingestDiscovered([
        found({ mtimeMs: t.now, activity: { state: 'idle' } as DiscoveredSession['activity'] }),
      ]);
    }
    expect(a.manager.get('ext-s1')!.busy).toBe(false);
  });

  it('a session Crew just opened on, whose first hook is a Notification, is not busy', async () => {
    const a = launch();
    await a.fire('Notification', { message: 'waiting', notification_type: 'idle_prompt' });
    expect(a.events.some((e) => e.type === 'turn_start')).toBe(false);
    expect(a.manager.get('ext-s1')!.busy).toBe(false);
  });

  it('inside a turn the note stays on that turn', async () => {
    const a = launch();
    await a.fire('UserPromptSubmit', { prompt: 'p' });
    await a.fire('Notification', {
      message: 'Claude needs your permission',
      notification_type: 'permission_prompt',
    });
    const turn = a.events.find((e) => e.type === 'turn_start')!;
    const note = a.events.find((e) => e.type === 'note')!;
    expect(note.turnId).toBe(turn.turnId);
    expect(note.type === 'note' && note.payload.notificationType).toBe('permission_prompt');
  });
});

describe('the final reply is posted once', () => {
  const said = (r: Run) =>
    r.manager
      .get('ext-s1')!
      .messages.filter((m) => m.role === 'assistant')
      .map((m) => m.text);
  const reply = (text: string): TranscriptEvent[] => [
    { type: 'message_delta', payload: { text } },
    { type: 'message_done', payload: { text } },
  ];

  it('when a background helper was started, the transcript copy of the Stop reply is not posted again', async () => {
    const a = launch();
    await a.fire('UserPromptSubmit', { prompt: 'p' });
    await a.fire('PreToolUse', {
      tool_name: 'Agent',
      tool_use_id: 'a1',
      tool_input: { description: 'h', prompt: 'x', run_in_background: true },
    });
    await a.fire('PostToolUse', { tool_name: 'Agent', tool_use_id: 'a1' });
    await a.fire('Stop', { last_assistant_message: 'Started a helper.' });
    a.send(reply('Started a helper.'));
    expect(said(a)).toEqual(['Started a helper.']);
  });

  it('when a background command runs, the transcript copy of the Stop reply is not posted again', async () => {
    const a = launch();
    await a.fire('UserPromptSubmit', { prompt: 'p' });
    await a.external.ingestDiscovered([
      found({
        live: true,
        background: [{ id: 'b', description: 'npm run dev', startedAt: 1, taskId: null }],
        activity: { state: 'working' } as DiscoveredSession['activity'],
      }),
    ]);
    await a.fire('Stop', { last_assistant_message: 'Dev server is up.' });
    await new Promise((r) => setTimeout(r, 20));
    a.send(reply('Dev server is up.'));
    expect(said(a)).toEqual(['Dev server is up.']);
  });

  it('a new prompt starts clean: the same words in the next turn are posted again', async () => {
    const a = launch();
    await a.turn('first');
    await a.fire('UserPromptSubmit', { prompt: 'second' });
    await a.fire('Stop', { last_assistant_message: 'ok first' });
    expect(said(a)).toEqual(['ok first', 'ok first']);
  });
});
