import { beforeEach, describe, expect, it } from 'vitest';
import type { AgentEvent, AgentEventPayloads } from '@shared/events';
import type { Handoff, HandoffKind, HandoffStatus } from '@shared/handoff';
import {
  RULES,
  offeredAchievements,
  walletFromLedger,
  type LedgerEntry,
} from '@shared/home/economy';
import { HOUSE_ENABLED } from '@shared/features';
import type { ReviewItem, ReviewStatus } from '@shared/review';
import type { WorkflowRunStatus, WorkflowRunView } from '@shared/workflow';
import type { Db } from '../storage';
import { allLedger, getDaily } from '../storage/home';
import { EconomyService, formatTokens } from './EconomyService';
import { Ledger, type LedgerChange } from './ledger';
import { makeClock, makeDb, seqIds, type Clock } from './testKit';

const DAY = 86_400_000;

interface Rig {
  db: Db;
  clock: Clock;
  ledger: Ledger;
  economy: EconomyService;
  comfort: { value: number };
  changes: LedgerChange[];
  rows: () => LedgerEntry[];
  work: () => LedgerEntry[];
  restart: () => EconomyService;
}

let seq = 0;
function ev<T extends keyof AgentEventPayloads>(
  clock: Clock,
  type: T,
  agentId: string,
  turnId: string,
  payload: AgentEventPayloads[T],
  parentId?: string,
): AgentEvent {
  return {
    type,
    agentId,
    turnId,
    payload,
    seq: ++seq,
    ts: clock.now,
    ...(parentId ? { parentId } : {}),
  } as AgentEvent;
}

function rig(options: { utcOffsetMinutes?: number; start?: number } = {}): Rig {
  const db = makeDb();
  const clock = makeClock(options.start);
  const ledger = new Ledger({
    db,
    now: () => clock.now,
    newId: seqIds('e'),
    utcOffsetMinutes: () => options.utcOffsetMinutes ?? 0,
  });
  const comfort = { value: 0 };
  const changes: LedgerChange[] = [];
  ledger.onChange((c) => changes.push(c));
  const make = (): EconomyService =>
    new EconomyService({ db, ledger, getComfort: () => comfort.value, now: () => clock.now });
  return {
    db,
    clock,
    ledger,
    economy: make(),
    comfort,
    changes,
    rows: () => allLedger(db),
    work: () => allLedger(db).filter((e) => e.reason !== 'achievement'),
    restart: make,
  };
}

// one whole turn: start, optional work, end. Returns the events so a test can replay them.
function turn(
  r: Rig,
  agentId: string,
  turnId: string,
  work: { files?: string[]; commands?: { ok: boolean }[]; edits?: number } = {},
  reason: AgentEventPayloads['turn_end']['reason'] = 'done',
  usage?: AgentEventPayloads['turn_end']['usage'],
): AgentEvent[] {
  const events: AgentEvent[] = [
    ev(r.clock, 'turn_start', agentId, turnId, { userMessage: 'do it' }),
  ];
  (work.files ?? []).forEach((path) =>
    events.push(ev(r.clock, 'file_write', agentId, turnId, { path })),
  );
  (work.commands ?? []).forEach((c, i) => {
    const id = `${turnId}-cmd${i}`;
    events.push(
      ev(r.clock, 'tool_start', agentId, turnId, { toolUseId: id, tool: 'Bash', kind: 'command' }),
    );
    events.push(ev(r.clock, 'tool_result', agentId, turnId, { toolUseId: id, ok: c.ok }));
  });
  for (let i = 0; i < (work.edits ?? 0); i++) {
    const id = `${turnId}-edit${i}`;
    events.push(
      ev(r.clock, 'tool_start', agentId, turnId, { toolUseId: id, tool: 'Edit', kind: 'edit' }),
    );
    events.push(ev(r.clock, 'tool_result', agentId, turnId, { toolUseId: id, ok: true }));
  }
  events.push(ev(r.clock, 'turn_end', agentId, turnId, { reason, ...(usage ? { usage } : {}) }));
  events.forEach((e) => r.economy.handleEvent(e));
  return events;
}

const review = (id: string, status: ReviewStatus, agentId = 'a'): ReviewItem =>
  ({
    id,
    agentId,
    turnId: `t-${id}`,
    title: 't',
    files: [],
    status,
    createdAt: 1,
    resolvedAt: null,
    commitSha: null,
    mergedSha: null,
    note: null,
  }) as unknown as ReviewItem;
const handoff = (id: string, kind: HandoffKind, status: HandoffStatus, to = 'b'): Handoff => ({
  id,
  kind,
  from: 'a',
  to,
  title: 'x',
  color: '#fff',
  status,
  createdAt: 1,
  toTray: false,
});
const run = (
  id: string,
  status: WorkflowRunStatus,
  extra: Partial<WorkflowRunView> = {},
): WorkflowRunView => ({
  id,
  workflowId: 'w',
  workflowName: 'W',
  status,
  pause: null,
  input: '',
  startedAt: 1,
  finishedAt: null,
  currentStep: null,
  steps: [],
  canRetry: false,
  kind: 'manual',
  grantId: null,
  triggerEventId: null,
  turnsUsed: 0,
  worstCaseTurns: 0,
  turnBudget: 0,
  gate: null,
  timeline: [],
  ...extra,
});

let r: Rig;
beforeEach(() => {
  r = rig();
});

describe('turns', () => {
  it('a done turn pays 10', () => {
    turn(r, 'a', 't1');
    const rows = r.work().filter((e) => e.reason === 'turn_done');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      amount: 10,
      agentId: 'a',
      sourceKey: 'turn_done:a:t1',
      sourceIds: ['t1'],
    });
    expect(rows[0]!.breakdown).toEqual([{ label: 'Done', amount: 10 }]);
  });

  it('adds 2 per distinct file written (the same path twice counts once)', () => {
    turn(r, 'a', 't1', { files: ['a.ts', 'b.ts', 'a.ts', 'c.ts'] });
    expect(r.work()[0]!.amount).toBe(10 + 3 * RULES.perFileWritten);
  });

  it('caps files at 10 (+20) and commands at 5 (+5)', () => {
    turn(r, 'a', 't1', {
      files: Array.from({ length: 14 }, (_, i) => `f${i}.ts`),
      commands: Array.from({ length: 9 }, () => ({ ok: true })),
    });
    expect(r.work()[0]!.amount).toBe(10 + 20 + 5);
  });

  it('counts successful commands only, and only commands (not edits)', () => {
    turn(r, 'a', 't1', { commands: [{ ok: true }, { ok: false }, { ok: true }], edits: 4 });
    expect(r.work()[0]!.amount).toBe(10 + 2);
    expect(r.work()[0]!.breakdown.map((l) => l.label)).toEqual(['Done', '2 commands']);
  });

  it('a subagent’s file writes count for the turn', () => {
    const e = [
      ev(r.clock, 'turn_start', 'a', 't1', { userMessage: 'x' }),
      ev(r.clock, 'file_write', 'a', 't1', { path: 'sub.ts' }, 'sub1'),
      ev(r.clock, 'turn_end', 'a', 't1', { reason: 'done' }),
    ];
    e.forEach((x) => r.economy.handleEvent(x));
    expect(r.work()[0]!.amount).toBe(12);
  });

  it('writes from another turn do not leak into this one', () => {
    r.economy.handleEvent(ev(r.clock, 'turn_start', 'a', 't1', { userMessage: 'x' }));
    r.economy.handleEvent(ev(r.clock, 'file_write', 'a', 'old-turn', { path: 'z.ts' }));
    r.economy.handleEvent(ev(r.clock, 'turn_end', 'a', 't1', { reason: 'done' }));
    expect(r.work()[0]!.amount).toBe(10);
  });

  it('a turn_end without a seen turn_start still pays the base', () => {
    r.economy.handleEvent(ev(r.clock, 'turn_end', 'a', 'lost', { reason: 'done' }));
    expect(r.work()[0]!.amount).toBe(10);
  });

  it('terminal sessions earn like Crew’s own agents (the owner’s own work)', () => {
    turn(r, 'ext-abc123', 't1', { files: ['x.ts'] });
    expect(r.work().find((e) => e.reason === 'turn_done')).toMatchObject({
      agentId: 'ext-abc123',
      amount: 12,
    });
  });
});

describe('what never earns', () => {
  it('error, denied and stopped turns pay nothing (even with files and commands)', () => {
    for (const reason of ['error', 'denied', 'stopped'] as const) {
      turn(r, 'a', `t-${reason}`, { files: ['a.ts'], commands: [{ ok: true }] }, reason);
    }
    expect(r.rows()).toEqual([]);
    expect(r.ledger.wallet().beans).toBe(0);
    expect(getDaily(r.db, r.ledger.today()).doneTurns).toBe(0);
  });

  it('a replay (a turn that only shows what a session last said) pays nothing and counts nothing', () => {
    const r = rig();
    const events = turn(r, 'a', 'seen', { files: ['a.ts'] }); // pays once, for the real turn
    const beans = r.ledger.wallet().beans;
    const replayed = [
      ev(r.clock, 'turn_start', 'a', 'replayed', { userMessage: '' }),
      ev(r.clock, 'message_done', 'a', 'replayed', { text: 'an old reply' }),
      ev(r.clock, 'turn_end', 'a', 'replayed', { reason: 'done' }),
    ].map((e) => ({ ...e, replay: true }) as AgentEvent);
    replayed.forEach((e) => r.economy.handleEvent(e));
    expect(events.length).toBeGreaterThan(0);
    expect(r.ledger.wallet().beans).toBe(beans);
    expect(r.rows().some((e) => e.sourceKey.includes('replayed'))).toBe(false);
    expect(getDaily(r.db, r.ledger.today()).doneTurns).toBe(1);
  });

  it('a subagent’s end is not a turn', () => {
    r.economy.handleEvent(ev(r.clock, 'turn_end', 'a', 't1', { reason: 'done' }, 'sub1'));
    expect(r.rows()).toEqual([]);
  });

  it('errors, guard blocks, usage limits and adapter approval resolutions pay nothing', () => {
    const e: AgentEvent[] = [
      ev(r.clock, 'turn_start', 'a', 't1', { userMessage: 'x' }),
      ev(r.clock, 'error', 'a', 't1', { message: 'boom' }),
      ev(r.clock, 'guard_block', 'a', 't1', {
        ruleId: 'r',
        reason: 'x',
        tool: 'Bash',
        target: 'git push',
      }),
      ev(r.clock, 'usage_limit', 'a', 't1', { status: 'rejected' }),
      ev(r.clock, 'tool_request', 'a', 't1', {
        requestId: 'q1',
        toolUseId: 'x',
        tool: 'Bash',
        kind: 'command',
        target: 'ls',
        workspace: 'w',
        alwaysAllowKey: null,
      }),
      // adapters also emit this for timeouts and aborts: never a payment
      ev(r.clock, 'approval_resolved', 'a', 't1', { requestId: 'q1', decision: 'allow_once' }),
      ev(r.clock, 'message_done', 'a', 't1', { text: 'hello' }),
    ];
    e.forEach((x) => r.economy.handleEvent(x));
    expect(r.rows()).toEqual([]);
  });

  it('tokens never pay: a huge turn pays the same as a tiny one, and the usage is only the upkeep line', () => {
    turn(r, 'a', 'tiny', {}, 'done', { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 });
    turn(r, 'a', 'huge', {}, 'done', {
      input: 5_000_000,
      output: 2_000_000,
      cacheRead: 9_000_000,
      cacheWrite: 1_000_000,
    });
    const amounts = r
      .work()
      .filter((e) => e.reason === 'turn_done')
      .map((e) => e.amount);
    expect(amounts).toEqual([10, 10]);
    // the upkeep counts new tokens (input + output + cache writes), not re-read cache
    expect(r.economy.upkeep().tokens).toBe(2 + 8_000_000);
    expect(r.economy.upkeep().line).toBe('the office drank 8.0M tokens of coffee');
    expect(r.rows().some((e) => /token|upkeep/i.test(e.reason))).toBe(false);
  });

  it('losing nothing: no row is ever negative from earning code', () => {
    turn(r, 'a', 't1', {}, 'error');
    turn(r, 'a', 't2');
    expect(r.rows().every((e) => e.amount > 0)).toBe(true);
  });
});

describe('review, tests, handoffs, workflows', () => {
  it('an accepted review pays 25 once, to its agent', () => {
    r.economy.reviewsChanged([review('r1', 'pending')]);
    expect(r.rows()).toEqual([]);
    r.economy.reviewsChanged([review('r1', 'accepted')]);
    r.economy.reviewsChanged([review('r1', 'accepted')]);
    expect(r.work()).toHaveLength(1);
    expect(r.work()[0]).toMatchObject({
      reason: 'review_accepted',
      amount: 25,
      agentId: 'a',
      sourceKey: 'review_accepted:r1',
    });
  });

  it('sent-back and discarded reviews pay nothing', () => {
    r.economy.reviewsChanged([review('r1', 'pending'), review('r2', 'pending')]);
    r.economy.reviewsChanged([review('r1', 'sent_back'), review('r2', 'discarded')]);
    expect(r.rows()).toEqual([]);
  });

  it('reviews that were already accepted when the economy started do not pay (baseline)', () => {
    r.economy.prime({ reviews: [review('old', 'accepted')] });
    r.economy.reviewsChanged([review('old', 'accepted'), review('new', 'pending')]);
    expect(r.rows()).toEqual([]);
    r.economy.reviewsChanged([review('old', 'accepted'), review('new', 'accepted')]);
    expect(r.work()).toHaveLength(1);
  });

  it('tests red to green pay 15; green to green, red to red and a first green do not', () => {
    const test = (id: string, passed: boolean) =>
      r.economy.handleEvent(
        ev(r.clock, 'test_result', 'a', 't', { toolUseId: id, command: 'npm test', passed }),
      );
    test('x1', true); // first ever: nothing to fix
    test('x2', true);
    test('x3', false);
    test('x4', false);
    expect(r.rows()).toEqual([]);
    test('x5', true);
    test('x6', true);
    expect(r.work()).toHaveLength(1);
    expect(r.work()[0]).toMatchObject({
      reason: 'tests_green',
      amount: 15,
      sourceKey: 'tests_green:a:x5',
    });
  });

  it('remembers the last test result across a restart', () => {
    r.economy.handleEvent(
      ev(r.clock, 'test_result', 'a', 't', { toolUseId: 'x1', command: 'npm test', passed: false }),
    );
    const again = r.restart();
    again.handleEvent(
      ev(r.clock, 'test_result', 'a', 't', { toolUseId: 'x2', command: 'npm test', passed: true }),
    );
    expect(r.work()).toHaveLength(1);
    expect(r.work()[0]!.amount).toBe(15);
  });

  it('owner and workflow handoffs pay 5 when they start, to the receiver', () => {
    r.economy.handoffsChanged([
      handoff('h1', 'owner', 'carrying'),
      handoff('h2', 'workflow', 'carrying'),
    ]);
    expect(r.rows()).toEqual([]);
    r.economy.handoffsChanged([
      handoff('h1', 'owner', 'started', 'b'),
      handoff('h2', 'workflow', 'queued', 'c'),
    ]);
    r.economy.handoffsChanged([
      handoff('h1', 'owner', 'started', 'b'),
      handoff('h2', 'workflow', 'started', 'c'),
    ]);
    expect(r.work().map((e) => [e.reason, e.amount, e.agentId, e.sourceKey])).toEqual([
      ['handoff_delivered', 5, 'b', 'handoff_delivered:h1'],
      ['handoff_delivered', 5, 'c', 'handoff_delivered:h2'],
    ]);
  });

  it('file handoffs never pay, whatever their status', () => {
    r.economy.handoffsChanged([handoff('f1', 'file', 'carrying')]);
    r.economy.handoffsChanged([handoff('f1', 'file', 'delivered')]);
    r.economy.handoffsChanged([handoff('f1', 'file', 'started')]);
    expect(r.rows()).toEqual([]);
  });

  it('cancelled and failed handoffs pay nothing', () => {
    r.economy.handoffsChanged([
      handoff('h1', 'owner', 'carrying'),
      handoff('h2', 'owner', 'carrying'),
    ]);
    r.economy.handoffsChanged([
      handoff('h1', 'owner', 'cancelled'),
      handoff('h2', 'owner', 'failed'),
    ]);
    expect(r.rows()).toEqual([]);
  });

  it('a finished workflow run pays 20, a stopped or running one nothing', () => {
    r.economy.workflowRunsChanged([run('w1', 'running'), run('w2', 'running')]);
    r.economy.workflowRunsChanged([run('w1', 'done'), run('w2', 'stopped')]);
    r.economy.workflowRunsChanged([run('w1', 'done'), run('w2', 'stopped')]);
    expect(r.work()).toHaveLength(1);
    expect(r.work()[0]).toMatchObject({
      reason: 'workflow_done',
      amount: 20,
      agentId: null,
      sourceKey: 'workflow_done:w1',
    });
  });

  it('a v2 run that pauses (gate, failed step, owner), is resumed and finishes pays once, at done', () => {
    r.economy.workflowRunsChanged([run('w1', 'running')]);
    r.economy.workflowRunsChanged([
      run('w1', 'paused', { pause: { reason: 'gate', message: 'ok?' } }),
    ]);
    r.economy.workflowRunsChanged([
      run('w1', 'paused', { pause: { reason: 'step_failed', message: 'x' }, canRetry: true }),
    ]);
    r.economy.workflowRunsChanged([run('w1', 'running')]);
    expect(r.work()).toEqual([]);
    r.economy.workflowRunsChanged([run('w1', 'done', { finishedAt: 9 })]);
    r.economy.workflowRunsChanged([run('w1', 'done', { finishedAt: 9 })]);
    expect(r.work().map((e) => e.sourceKey)).toEqual(['workflow_done:w1']);
  });

  it('an armed (trigger-started) run that finishes pays like a manual one, once per run id', () => {
    r.economy.workflowRunsChanged([
      run('a1', 'running', { kind: 'armed', grantId: 'g', triggerEventId: 'e' }),
      run('m1', 'running'),
    ]);
    r.economy.workflowRunsChanged([
      run('a1', 'done', { kind: 'armed', grantId: 'g', triggerEventId: 'e' }),
      run('m1', 'done'),
    ]);
    expect(
      r
        .work()
        .map((e) => e.sourceKey)
        .sort(),
    ).toEqual(['workflow_done:a1', 'workflow_done:m1']);
  });

  it('a workflow run that was already done when the economy started does not pay (baseline)', () => {
    r.economy.prime({ runs: [run('old', 'done')] });
    r.economy.workflowRunsChanged([run('old', 'done'), run('new', 'running')]);
    expect(r.work()).toEqual([]);
  });
});

describe('approvals', () => {
  const request = (id: string, agentId = 'a', parentId?: string) =>
    r.economy.handleEvent(
      ev(
        r.clock,
        'tool_request',
        agentId,
        't',
        {
          requestId: id,
          toolUseId: `tu-${id}`,
          tool: 'Bash',
          kind: 'command',
          target: 'ls',
          workspace: 'w',
          alwaysAllowKey: null,
        },
        parentId,
      ),
    );

  it('an answer within 30 s pays 2; later pays nothing', () => {
    request('q1');
    r.clock.tick(29_000);
    r.economy.ownerAnsweredApproval('a', 'q1');
    request('q2');
    r.clock.tick(31_000);
    r.economy.ownerAnsweredApproval('a', 'q2');
    expect(r.work().map((e) => [e.amount, e.sourceKey])).toEqual([[2, 'approval_quick:q1']]);
  });

  it('exactly 30 s still pays', () => {
    request('q1');
    r.clock.tick(30_000);
    r.economy.ownerAnsweredApproval('a', 'q1');
    expect(r.work()).toHaveLength(1);
  });

  it('allow and deny pay the same: the economy cannot even see the decision', () => {
    expect(EconomyService.prototype.ownerAnsweredApproval.length).toBe(2); // (agentId, requestId) only
    request('allowed');
    request('denied');
    r.clock.tick(1000);
    r.economy.ownerAnsweredApproval('a', 'allowed');
    r.economy.ownerAnsweredApproval('a', 'denied');
    expect(r.work().map((e) => e.amount)).toEqual([2, 2]);
  });

  it('pays at most 40 a day, and starts again the next day', () => {
    for (let i = 0; i < 25; i++) {
      request(`q${i}`);
      r.economy.ownerAnsweredApproval('a', `q${i}`);
    }
    expect(r.work().reduce((s, e) => s + e.amount, 0)).toBe(RULES.approvalDailyCap);
    expect(r.work()).toHaveLength(20);
    r.clock.tick(DAY);
    request('next');
    r.economy.ownerAnsweredApproval('a', 'next');
    expect(r.work()).toHaveLength(21);
  });

  it('only a card the app really showed, answered once, by the agent it belongs to', () => {
    r.economy.ownerAnsweredApproval('a', 'never-shown');
    request('q1', 'a');
    r.economy.ownerAnsweredApproval('someone-else', 'q1');
    expect(r.rows()).toEqual([]);
    r.economy.ownerAnsweredApproval('a', 'q1');
    r.economy.ownerAnsweredApproval('a', 'q1');
    expect(r.work()).toHaveLength(1);
  });

  it('a subagent’s card pays too (it is still the owner answering)', () => {
    request('sq', 'a', 'sub1');
    r.economy.ownerAnsweredApproval('a', 'sq');
    expect(r.work()).toHaveLength(1);
  });
});

describe('daily first, streak and the soft cap', () => {
  it('the first done turn of the day adds a 10 bonus row; the second does not', () => {
    turn(r, 'a', 't1');
    turn(r, 'a', 't2');
    const daily = r.rows().filter((e) => e.reason === 'daily_first');
    expect(daily).toHaveLength(1);
    expect(daily[0]).toMatchObject({
      amount: 10,
      sourceKey: `daily_first:${r.ledger.today()}`,
      agentId: 'a',
    });
  });

  it('an error turn is not "the first task of the day"', () => {
    turn(r, 'a', 't1', {}, 'error');
    turn(r, 'a', 't2');
    expect(r.rows().filter((e) => e.reason === 'daily_first')).toHaveLength(1);
    expect(r.rows().filter((e) => e.reason === 'turn_done')).toHaveLength(1);
  });

  it('the streak adds 5 per consecutive day, up to +50, and a missed day resets it', () => {
    const bonus = (): number =>
      r
        .rows()
        .filter((e) => e.reason === 'daily_first')
        .at(-1)!.amount;
    const days: number[] = [];
    for (let i = 0; i < 13; i++) {
      turn(r, 'a', `d${i}`);
      days.push(bonus());
      r.clock.tick(DAY);
    }
    expect(days).toEqual([10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 60, 60]);
    r.clock.tick(2 * DAY);
    turn(r, 'a', 'back');
    expect(bonus()).toBe(10);
    const last = r
      .rows()
      .filter((e) => e.reason === 'daily_first')
      .at(-1)!;
    expect(last.breakdown).toEqual([{ label: 'First task today', amount: 10 }]);
    r.clock.tick(DAY);
    turn(r, 'a', 'next');
    expect(bonus()).toBe(15);
  });

  it('the streak day follows the local day, not UTC', () => {
    const local = rig({ utcOffsetMinutes: -8 * 60, start: Date.UTC(2026, 10, 18, 5, 0, 0) }); // 21:00 on the 17th
    turn(local, 'a', 't1');
    expect(local.rows().find((e) => e.reason === 'turn_done')!.day).toBe('2026-11-17');
  });

  it('after 60 done turns in a day, turn rewards are halved (the 61st pays 5, not 10)', () => {
    for (let i = 0; i < 60; i++) turn(r, 'a', `t${i}`);
    const full = r.work().filter((e) => e.reason === 'turn_done');
    expect(full.every((e) => e.amount === 10)).toBe(true);
    turn(r, 'a', 't60', { files: ['a.ts', 'b.ts'] });
    const sixtyFirst = r
      .work()
      .filter((e) => e.reason === 'turn_done')
      .at(-1)!;
    expect(sixtyFirst.amount).toBe(7);
    expect(sixtyFirst.breakdown.map((l) => l.label)).toEqual([
      'Done',
      '2 files',
      'Busy day (half)',
    ]);
    // the daily bonus and other sources are not halved; the next day is a full day again
    r.clock.tick(DAY);
    turn(r, 'a', 'tomorrow');
    expect(
      r
        .work()
        .filter((e) => e.reason === 'turn_done')
        .at(-1)!.amount,
    ).toBe(10);
  });

  it('the soft cap does not halve reviews, tests, handoffs or workflows', () => {
    for (let i = 0; i < 61; i++) turn(r, 'a', `t${i}`);
    r.economy.reviewsChanged([review('r1', 'accepted')]);
    r.economy.workflowRunsChanged([run('w1', 'done')]);
    expect(r.work().find((e) => e.reason === 'review_accepted')!.amount).toBe(25);
    expect(r.work().find((e) => e.reason === 'workflow_done')!.amount).toBe(20);
  });
});

describe('comfort bonus', () => {
  it('adds up to 20% on work rewards, as its own breakdown line, rounded down', () => {
    r.comfort.value = 100;
    turn(r, 'a', 't1', { files: ['a', 'b', 'c'], commands: [{ ok: true }, { ok: true }] });
    const e = r.work().find((x) => x.reason === 'turn_done')!;
    expect(e.amount).toBe(21);
    expect(e.breakdown.at(-1)).toEqual({ label: 'Comfort +20%', amount: 3 });
  });

  it('scales with comfort and stops at 20%', () => {
    r.comfort.value = 50;
    turn(r, 'a', 't1', { files: ['a', 'b', 'c'] });
    expect(r.work().find((x) => x.sourceKey === 'turn_done:a:t1')!.amount).toBe(17);
    r.comfort.value = 5000; // capped
    turn(r, 'a', 't2', { files: ['a', 'b', 'c'] });
    expect(r.work().find((x) => x.sourceKey === 'turn_done:a:t2')!.amount).toBe(19);
  });

  it('applies to review, tests, handoff and workflow rewards', () => {
    r.comfort.value = 100;
    r.economy.reviewsChanged([review('r1', 'accepted')]);
    r.economy.workflowRunsChanged([run('w1', 'done')]);
    r.economy.handoffsChanged([handoff('h1', 'owner', 'started')]);
    r.economy.handleEvent(
      ev(r.clock, 'test_result', 'a', 't', { toolUseId: 'x1', command: 'c', passed: false }),
    );
    r.economy.handleEvent(
      ev(r.clock, 'test_result', 'a', 't', { toolUseId: 'x2', command: 'c', passed: true }),
    );
    const by = Object.fromEntries(r.work().map((e) => [e.reason, e.amount]));
    expect(by).toEqual({
      review_accepted: 30,
      workflow_done: 24,
      handoff_delivered: 6,
      tests_green: 18,
    });
  });

  it('does NOT apply to the daily bonus or achievements', () => {
    r.comfort.value = 100;
    turn(r, 'a', 't1');
    expect(r.rows().find((e) => e.reason === 'daily_first')!.amount).toBe(10);
    r.economy.agentsChanged(['a']);
    r.economy.agentsChanged(['a', 'b']);
    expect(r.rows().find((e) => e.reason === 'achievement')!.amount).toBe(50);
  });

  it('no comfort, no line', () => {
    turn(r, 'a', 't1');
    expect(r.work()[0]!.breakdown).toEqual([{ label: 'Done', amount: 10 }]);
  });
});

describe('idempotency', () => {
  it('replaying the same events pays once', () => {
    const events = turn(r, 'a', 't1', { files: ['a.ts'] });
    events.forEach((e) => r.economy.handleEvent(e));
    expect(r.rows().filter((e) => e.reason === 'turn_done')).toHaveLength(1);
    expect(r.ledger.wallet().beans).toBe(walletFromLedger(r.rows()).beans);
  });

  it('a restart replaying everything pays nothing twice, and counters do not move', () => {
    const events = turn(r, 'a', 't1', { files: ['a.ts'] });
    r.economy.reviewsChanged([review('r1', 'accepted')]);
    r.economy.handoffsChanged([handoff('h1', 'owner', 'started')]);
    r.economy.workflowRunsChanged([run('w1', 'done')]);
    const before = JSON.stringify(r.rows());
    const walletBefore = r.ledger.wallet();

    const restarted = r.restart(); // new process, same database, nothing primed
    events.forEach((e) => restarted.handleEvent(e));
    restarted.reviewsChanged([review('r1', 'accepted')]);
    restarted.handoffsChanged([handoff('h1', 'owner', 'started')]);
    restarted.workflowRunsChanged([run('w1', 'done')]);

    expect(JSON.stringify(r.rows())).toBe(before);
    expect(r.ledger.wallet()).toEqual(walletBefore);
    expect(getDaily(r.db, r.ledger.today()).doneTurns).toBe(1);
  });

  it('two listeners on one database cannot both pay', () => {
    const second = r.restart();
    const e = [
      ev(r.clock, 'turn_start', 'a', 't1', { userMessage: 'x' }),
      ev(r.clock, 'turn_end', 'a', 't1', { reason: 'done' }),
    ];
    e.forEach((x) => (r.economy.handleEvent(x), second.handleEvent(x)));
    expect(r.rows().filter((x) => x.reason === 'turn_done')).toHaveLength(1);
  });

  it('every ledger row has a unique source key and the wallet is the sum of the ledger', () => {
    for (let i = 0; i < 12; i++) turn(r, 'a', `t${i}`, { files: ['a'] });
    r.economy.reviewsChanged([review('r1', 'accepted')]);
    const keys = r.rows().map((e) => e.sourceKey);
    expect(new Set(keys).size).toBe(keys.length);
    expect(r.ledger.wallet()).toEqual(walletFromLedger(r.rows()));
    expect(r.rows().every((e) => e.breakdown.reduce((s, l) => s + l.amount, 0) === e.amount)).toBe(
      true,
    );
  });

  it('a payment and its counters are one transaction (a failing step leaves nothing behind)', () => {
    const boom = new Ledger({ db: r.db, now: () => r.clock.now });
    expect(() =>
      boom.transaction(() => {
        boom.append({
          agentId: 'a',
          reason: 'turn_done',
          sourceKey: 'turn_done:a:zz',
          sourceIds: [],
          breakdown: [{ label: 'x', amount: 10 }],
        });
        throw new Error('crash');
      }),
    ).toThrow('crash');
    expect(r.rows()).toEqual([]);
    expect(r.ledger.wallet().beans).toBe(0);
  });
});

describe('achievements', () => {
  const earned = (): string[] =>
    r
      .rows()
      .filter(
        (e) => e.reason === 'achievement' && !e.sourceKey.startsWith('achievement:daily-goal'),
      )
      .map((e) => e.sourceKey.slice('achievement:'.length));
  const amount = (id: string): number =>
    r.rows().find((e) => e.sourceKey === `achievement:${id}`)!.amount;

  it('first hire: the agents that already exist are the baseline, the next one is a hire', () => {
    r.economy.agentsChanged(['scout']);
    expect(earned()).toEqual([]);
    r.economy.agentsChanged(['scout', 'mika']);
    expect(earned()).toEqual(['first-hire']);
    expect(amount('first-hire')).toBe(50);
    r.economy.agentsChanged(['scout', 'mika', 'ren']);
    expect(earned()).toEqual(['first-hire']); // once
  });

  it('full house at 8 agents at once', () => {
    r.economy.agentsChanged(['a']);
    r.economy.agentsChanged(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
    expect(earned()).not.toContain('full-house');
    r.economy.agentsChanged(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
    expect(earned()).toContain('full-house');
    expect(amount('full-house')).toBe(200);
  });

  it('first handoff, first workflow and first review', () => {
    r.economy.handoffsChanged([handoff('h1', 'owner', 'started')]);
    r.economy.workflowRunsChanged([run('w1', 'done')]);
    r.economy.reviewsChanged([review('r1', 'accepted')]);
    expect(earned().sort()).toEqual(['first-handoff', 'first-review', 'first-workflow']);
    expect([amount('first-handoff'), amount('first-workflow'), amount('first-review')]).toEqual([
      50, 100, 50,
    ]);
  });

  it('a file handoff is not a first handoff', () => {
    r.economy.handoffsChanged([handoff('f1', 'file', 'delivered')]);
    expect(earned()).toEqual([]);
  });

  it('10 / 100 / 1,000 tasks', () => {
    for (let i = 0; i < 9; i++) turn(r, 'a', `t${i}`);
    expect(earned()).toEqual([]);
    turn(r, 'a', 't9');
    expect(earned()).toEqual(['tasks-10']);
    expect(amount('tasks-10')).toBe(50);
    for (let i = 10; i < 100; i++) turn(r, 'a', `t${i}`);
    expect(earned()).toEqual(['tasks-10', 'tasks-100']);
    expect(amount('tasks-100')).toBe(150);
  });

  it('1,000 tasks (the counter, not 1,000 events)', () => {
    r.db.run("INSERT OR REPLACE INTO home_kv (key, value) VALUES ('counters', ?)", [
      JSON.stringify({ doneTurns: 999, nightOwl: false }),
    ]);
    turn(r, 'a', 'the-thousandth');
    expect(earned()).toEqual(expect.arrayContaining(['tasks-10', 'tasks-100', 'tasks-1000']));
    expect(amount('tasks-1000')).toBe(500);
  });

  it('night owl: a task finished between midnight and 4 local', () => {
    const night = rig({ utcOffsetMinutes: 60, start: Date.UTC(2026, 10, 18, 0, 30, 0) }); // 01:30 local
    turn(night, 'a', 't1');
    expect(night.rows().some((e) => e.sourceKey === 'achievement:night-owl')).toBe(true);
    const day = rig({ start: Date.UTC(2026, 10, 18, 14, 0, 0) });
    turn(day, 'a', 't1');
    expect(day.rows().some((e) => e.sourceKey === 'achievement:night-owl')).toBe(false);
    const edge = rig({ start: Date.UTC(2026, 10, 18, 4, 0, 0) });
    turn(edge, 'a', 't1');
    expect(edge.rows().some((e) => e.sourceKey === 'achievement:night-owl')).toBe(false);
  });

  it('tidy desk when Comfort reaches 100 (and not before)', () => {
    r.economy.comfortChanged(99);
    expect(earned()).toEqual([]);
    r.economy.comfortChanged(100);
    expect(earned()).toEqual(['tidy-desk']);
    expect(amount('tidy-desk')).toBe(100);
    r.economy.comfortChanged(150);
    expect(earned()).toEqual(['tidy-desk']);
  });

  it('green streak after 5 red-to-green fixes', () => {
    let n = 0;
    const cycle = () => {
      r.economy.handleEvent(
        ev(r.clock, 'test_result', 'a', 't', { toolUseId: `x${++n}`, command: 'c', passed: false }),
      );
      r.economy.handleEvent(
        ev(r.clock, 'test_result', 'a', 't', { toolUseId: `x${++n}`, command: 'c', passed: true }),
      );
    };
    for (let i = 0; i < 4; i++) cycle();
    expect(earned()).toEqual([]);
    cycle();
    expect(earned()).toEqual(['green-streak']);
    expect(amount('green-streak')).toBe(150);
  });

  it('an achievement pays once even after a restart, and shows as earned', () => {
    r.economy.agentsChanged(['a']);
    r.economy.agentsChanged(['a', 'b']);
    const again = r.restart();
    again.agentsChanged(['a', 'b']);
    again.agentsChanged(['a', 'b', 'c']);
    expect(earned()).toEqual(['first-hire']);
    const views = again.listAchievements();
    expect(views).toHaveLength(offeredAchievements(HOUSE_ENABLED).length + 1);
    expect(views.map((v) => v.id)).not.toContain(HOUSE_ENABLED ? '__none__' : 'tidy-desk');
    expect(views.find((v) => v.id === 'first-hire')!.earnedAt).toBe(r.clock.now);
    expect(views.find((v) => v.id === 'tasks-1000')!.earnedAt).toBeNull();
  });

  it('is announced with the earning that caused it, in one change', () => {
    r.economy.agentsChanged(['a']);
    r.changes.length = 0;
    r.economy.agentsChanged(['a', 'b']);
    expect(r.changes).toHaveLength(1);
    expect(r.changes[0]!.gains.map((g) => g.reason)).toEqual(['achievement']);
  });
});

describe('wallet and announcements', () => {
  it('earnings are announced once per fact with the new wallet', () => {
    r.changes.length = 0;
    turn(r, 'a', 't1');
    // one change for the done turn (+ the first-of-day bonus row in the same transaction)
    expect(r.changes).toHaveLength(1);
    expect(r.changes[0]!.gains.map((g) => g.reason)).toEqual(['turn_done', 'daily_first']);
    expect(r.changes[0]!.wallet.beans).toBe(20);
  });

  it('is multi-currency: stars live in the wallet but nothing earns them', () => {
    turn(r, 'a', 't1');
    expect(r.ledger.wallet()).toEqual({ beans: 20, stars: 0 });
    r.ledger.append({
      agentId: null,
      currency: 'stars',
      reason: 'achievement',
      sourceKey: 'achievement:stars-test',
      sourceIds: [],
      breakdown: [{ label: 's', amount: 3 }],
    });
    expect(r.ledger.wallet()).toEqual({ beans: 20, stars: 3 });
    expect(r.rows().filter((e) => e.currency === 'stars')).toHaveLength(1);
  });

  it('the ledger lists newest first, pages by time and filters by agent', () => {
    turn(r, 'a', 't1');
    r.clock.tick(1000);
    turn(r, 'b', 't2');
    const all = r.ledger.list();
    expect(all[0]!.agentId).toBe('b');
    expect(r.ledger.list({ agentId: 'a' }).every((e) => e.agentId === 'a')).toBe(true);
    expect(r.ledger.list({ limit: 1 })).toHaveLength(1);
    expect(r.ledger.list({ before: all[0]!.ts }).every((e) => e.ts < all[0]!.ts)).toBe(true);
  });

  it('the upkeep line is informational: per day, never in the ledger', () => {
    turn(r, 'a', 't1', {}, 'done', {
      input: 30_000,
      output: 12_000,
      cacheRead: 100_000,
      cacheWrite: 0,
    });
    expect(r.economy.upkeep().line).toBe('the office drank 42k tokens of coffee');
    r.clock.tick(DAY);
    expect(r.economy.upkeep().tokens).toBe(0);
    expect(formatTokens(0)).toBe('0');
    expect(formatTokens(999)).toBe('999');
    expect(formatTokens(1500)).toBe('2k');
  });

  it('counts today’s done turns for the snapshot', () => {
    turn(r, 'a', 't1');
    turn(r, 'a', 't2', {}, 'error');
    turn(r, 'a', 't3');
    expect(r.economy.doneTurnsToday()).toBe(2);
  });
});

describe('more rewards: tokens, streaks, daily goal, deliverables, approvals, parallel work', () => {
  const keys = (): string[] =>
    r
      .rows()
      .filter((e) => e.reason === 'achievement')
      .map((e) => e.sourceKey.slice('achievement:'.length));
  const usage = (n: number) => ({ input: n, output: 0, cacheRead: 0, cacheWrite: 0 });
  const view = (id: string) => r.economy.listAchievements().find((a) => a.id === id)!;

  it('token milestones pay once each, counted over every agent and every turn, even failed ones', () => {
    turn(r, 'a', 't1', {}, 'done', usage(60_000));
    expect(keys()).toEqual([]);
    expect(view('tokens-100k').progress).toEqual({ value: 60_000, goal: 100_000, unit: 'tokens' });
    turn(r, 'b', 't2', {}, 'error', usage(50_000)); // a failed turn still used tokens
    expect(keys()).toEqual(['tokens-100k']);
    expect(r.rows().find((e) => e.sourceKey === 'achievement:tokens-100k')!.amount).toBe(25);
    turn(r, 'a', 't3', {}, 'done', usage(5_000_000));
    expect(keys()).toEqual(['tokens-100k', 'tokens-1m']);
  });

  it('a token milestone survives a restart and never pays twice', () => {
    turn(r, 'a', 't1', {}, 'done', usage(150_000));
    const before = r.ledger.wallet().beans;
    const again = r.restart();
    expect(again.listAchievements().find((a) => a.id === 'tokens-100k')!.earnedAt).not.toBeNull();
    turn({ ...r, economy: again }, 'a', 't2', {}, 'done', usage(10));
    expect(keys().filter((k) => k === 'tokens-100k')).toHaveLength(1);
    expect(r.ledger.wallet().beans - before).toBe(10); // only the second turn's own pay
  });

  it('past days of token use count: the total starts from what was already kept', () => {
    r.db.run("INSERT OR REPLACE INTO home_kv (key, value) VALUES ('tokens:2026-11-01', '90000')");
    r.db.run("INSERT OR REPLACE INTO home_kv (key, value) VALUES ('tokens:2026-11-02', '40000')");
    r.db.run("DELETE FROM home_kv WHERE key = 'tokens_seeded'");
    const again = r.restart();
    expect(again.listAchievements().find((a) => a.id === 'tokens-100k')!.progress!.value).toBe(
      100_000,
    ); // 130k really, capped at the goal
    turn({ ...r, economy: again }, 'a', 't1', {}, 'done', usage(1));
    expect(keys()).toContain('tokens-100k');
  });

  it('the daily goal pays 15 once a day at the 5th finished task, and again the next day', () => {
    for (let i = 0; i < 4; i++) turn(r, 'a', `t${i}`);
    expect(r.rows().some((e) => e.sourceKey.startsWith('achievement:daily-goal'))).toBe(false);
    expect(view('daily-goal').progress).toEqual({ value: 4, goal: 5, unit: 'tasks' });
    for (let i = 4; i < 9; i++) turn(r, 'a', `t${i}`);
    const goals = r.rows().filter((e) => e.sourceKey.startsWith('achievement:daily-goal'));
    expect(goals).toHaveLength(1);
    expect(goals[0]).toMatchObject({ amount: 15, sourceIds: ['daily-goal', '2026-11-18'] });
    expect(view('daily-goal').earnedAt).not.toBeNull();
    r.clock.tick(DAY);
    for (let i = 20; i < 25; i++) turn(r, 'a', `t${i}`);
    expect(r.rows().filter((e) => e.sourceKey.startsWith('achievement:daily-goal'))).toHaveLength(
      2,
    );
  });

  it('replaying the same events, with or without a restart, pays nothing again', () => {
    for (let i = 0; i < 4; i++) turn(r, 'a', `t${i}`);
    const events = turn(r, 'a', 't4');
    const wallet = r.ledger.wallet();
    events.forEach((e) => r.economy.handleEvent(e));
    const again = r.restart();
    events.forEach((e) => again.handleEvent(e));
    expect(r.ledger.wallet()).toEqual(wallet);
  });

  it('day streaks: 3, 7 days in a row; a missed day starts again but the best stays', () => {
    for (let d = 0; d < 3; d++) {
      turn(r, 'a', `s${d}`);
      r.clock.tick(DAY);
    }
    expect(keys()).toContain('streak-3');
    expect(keys()).not.toContain('streak-7');
    expect(view('streak-7').progress).toEqual({ value: 3, goal: 7, unit: 'days' });
    r.clock.tick(3 * DAY);
    turn(r, 'a', 'later');
    expect(view('streak-7').progress!.value).toBe(3);
    for (let d = 0; d < 6; d++) {
      r.clock.tick(DAY);
      turn(r, 'a', `again${d}`);
    }
    expect(keys()).toContain('streak-7');
    expect(r.rows().find((e) => e.sourceKey === 'achievement:streak-7')!.amount).toBe(75);
  });

  it('a first deliverable pays 50 and ten deliverables 100, once each', () => {
    r.economy.deliverablesProduced(0);
    expect(keys()).toEqual([]);
    r.economy.deliverablesProduced(1);
    expect(keys()).toEqual(['first-deliverable']);
    r.economy.deliverablesProduced(1);
    r.economy.deliverablesProduced(7);
    expect(keys()).toEqual(['first-deliverable']);
    r.economy.deliverablesProduced(1);
    expect(keys()).toEqual(['first-deliverable', 'deliverables-10']);
    expect(r.rows().find((e) => e.sourceKey === 'achievement:first-deliverable')!.amount).toBe(50);
    expect(r.rows().find((e) => e.sourceKey === 'achievement:deliverables-10')!.amount).toBe(100);
  });

  it('answering a request from a card counts, even when too slow to pay Beans, and only once', () => {
    r.economy.handleEvent(
      ev(r.clock, 'tool_request', 'a', 't', {
        requestId: 'q1',
        toolUseId: 'tu1',
        tool: 'Bash',
        kind: 'command',
        target: 'ls',
        workspace: 'w',
        alwaysAllowKey: null,
      }),
    );
    r.clock.tick(5 * 60_000);
    r.economy.ownerAnsweredApproval('a', 'q1');
    expect(keys()).toEqual(['first-approval']);
    expect(r.rows().find((e) => e.sourceKey === 'achievement:first-approval')!.amount).toBe(25);
    r.economy.ownerAnsweredApproval('a', 'q1'); // the same card cannot count twice
    expect(view('approvals-25').progress!.value).toBe(1);
  });

  it('agents working at the same moment: 3 at once pays 75 once', () => {
    const start = (agent: string) =>
      r.economy.handleEvent(ev(r.clock, 'turn_start', agent, `t-${agent}`, { userMessage: 'go' }));
    start('a');
    start('b');
    expect(keys()).toEqual([]);
    start('c');
    expect(keys()).toEqual(['in-parallel']);
    expect(r.rows().find((e) => e.sourceKey === 'achievement:in-parallel')!.amount).toBe(75);
    r.economy.handleEvent(ev(r.clock, 'turn_end', 'c', 't-c', { reason: 'done' }));
    start('c');
    expect(keys().filter((k) => k === 'in-parallel')).toHaveLength(1);
  });

  it('a growing team: 4 agents at once pays 75', () => {
    r.economy.agentsChanged(['a']);
    r.economy.agentsChanged(['a', 'b', 'c', 'd']);
    expect(r.rows().find((e) => e.sourceKey === 'achievement:growing-team')!.amount).toBe(75);
  });

  it('every reward is a whole positive number and the wallet still equals the ledger', () => {
    turn(r, 'a', 't1', {}, 'done', usage(2_000_000));
    r.economy.deliverablesProduced(12);
    for (const e of r.rows()) expect(Number.isInteger(e.amount) && e.amount > 0).toBe(true);
    expect(walletFromLedger(r.rows()).beans).toBe(r.ledger.wallet().beans);
  });
});
