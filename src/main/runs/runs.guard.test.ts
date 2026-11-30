import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AgentEventMessage } from '@shared/ipc';
import { flowNodes, buildRunFlow } from '@shared/runGraph';
import { loadRecentMessages, seedDefaultAgent } from '../storage/agents';
import { AgentManager } from '../agents/AgentManager';
import { ManualScheduler } from '../agents/Scheduler';
import { UsageMeter } from '../agents/UsageMeter';
import { mintTicket } from '../agents/tickets';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import type { Db } from '../storage';
import { RUN_KEEP_MS } from '../storage/runs';
import { RunRecorder } from './RunRecorder';

let db: Db;
let clock: ManualScheduler;
let meter: UsageMeter;
let agentId: string;
let manager: AgentManager;
let recorder: RunRecorder;
let seen: AgentEventMessage[];

beforeEach(() => {
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  agentId = seedDefaultAgent(db, '/ws')!.id;
  clock = new ManualScheduler();
  meter = new UsageMeter();
  seen = [];
  recorder = new RunRecorder({
    db,
    describe: (id) => {
      const state = manager.get(id);
      return state
        ? { agentName: state.config.name, roomId: state.config.roomId ?? null, terminal: false }
        : null;
    },
  });
  manager = new AgentManager({
    db,
    meter,
    workspaceRoot: '/ws',
    scheduler: clock,
    onEvent: (m) => {
      seen.push(m);
      recorder.handleEvent(m.event);
    },
    newTurnId: (() => {
      let n = 0;
      return () => `turn-${++n}`;
    })(),
  });
});
afterEach(() => {
  manager.dispose();
  db.close();
});

describe('recording a real turn through the manager', () => {
  it('records the practice agent demo, with its helper, approvals and failing test, and starts nothing', () => {
    expect(manager.startTurn(agentId, 'demo', mintTicket('test'))).toMatchObject({ ok: true });
    // answer every card the way an user would: allow the edit, deny the push
    for (let i = 0; i < 20; i++) {
      clock.runAll();
      const pending = manager.get(agentId)!.pendingApprovals;
      if (pending.length === 0) break;
      const card = pending[0]!;
      manager.answerApproval(
        agentId,
        card.requestId,
        card.target === 'git push' ? 'deny' : 'allow_once',
      );
    }
    clock.runAll();
    expect(manager.get(agentId)).toMatchObject({ busy: false, turnCount: 1 });

    const turn = recorder.get(agentId, 'turn-1')!;
    expect(turn.outcome).toBe('done');
    expect(turn.title).toBe('demo');
    const labels = turn.steps.map((s) => s.label);
    expect(labels).toEqual(
      expect.arrayContaining([
        'Read README.md',
        'Edit app.ts',
        'Run npm test',
        'Helper: Research VRM licensing',
      ]),
    );
    // the helper's own steps hang under it
    const helper = turn.steps.find((s) => s.kind === 'subagent')!;
    expect(turn.steps.filter((s) => s.parent === helper.id).map((s) => s.label)).toEqual([
      'Read licenses.md',
      expect.stringContaining('Fetch'),
    ]);
    // the allowed edit and the denied push are one step each, with the user's answer
    expect(turn.steps.find((s) => s.label === 'Edit app.ts')?.ask?.decision).toBe('allow_once');
    expect(turn.steps.find((s) => s.label === 'Run git push')).toMatchObject({ denied: true });
    // the failing test shows as failed, the passing one as ok
    const tests = turn.steps.filter((s) => s.label === 'Run npm test');
    expect(tests.map((s) => s.ok)).toEqual([false, true]);
    expect(buildRunFlow(turn, { now: Date.now() }).end.title).toBe('Finished');
    expect(flowNodes(buildRunFlow(turn)).length).toBeGreaterThan(8);

    // reading it asked nothing of any model: the manager ran exactly the one turn the user started
    expect(meter.snapshot()).toEqual({ userTurns: 1, appInitiatedCalls: 0 });
    expect(seen.filter((m) => m.event.type === 'turn_start')).toHaveLength(1);
    expect(loadRecentMessages(db, agentId, 50).filter((m) => m.role === 'user')).toHaveLength(1);
  });

  it("keeps the practice agent's subagents script as two helpers, each with its own steps", () => {
    manager.startTurn(agentId, 'subagents please', mintTicket('test'));
    clock.runAll();
    const turn = recorder.get(agentId, 'turn-1')!;
    const helpers = turn.steps.filter((s) => s.kind === 'subagent');
    expect(helpers.map((s) => s.label)).toEqual([
      'Helper: Survey the docs',
      'Helper: Check the licensing',
    ]);
    for (const h of helpers) expect(turn.steps.some((s) => s.parent === h.id)).toBe(true);
    // each helper becomes a lane of its own in the flow
    const lanes = buildRunFlow(turn).cells.flatMap((cell) => cell.filter((e) => e.lane));
    expect(lanes).toHaveLength(2);
  });
});

describe('static guard: nothing here can start, answer or change an agent', () => {
  const sharedRoot = resolve(__dirname, '..', '..', 'shared');
  const mainRoot = resolve(__dirname, '..');
  const rendererRoot = resolve(__dirname, '..', '..', 'renderer');
  const strip = (code: string) =>
    code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  const read = (p: string) => strip(readFileSync(p, 'utf8'));
  const FORBIDDEN =
    /mintTicket|mintArmedTicket|mintConfirm|spendTicket|startTurn|\.send\(|buildArgs|ClaudeCodeCLIAdapter|AgentManager|answerApproval|stopAgent|sendMessage|\bspawn\b|child_process|\bfetch\s*\(|\bsetInterval\b|\bsetTimeout\b|@anthropic-ai/;

  const sharedRunFiles = readdirSync(sharedRoot).filter(
    (n) => /^run[A-Z].*\.ts$/.test(n) && !/\.test\.ts$/.test(n) && n !== 'runFixture.ts',
  );

  it('the shared run modules are plain functions: no tickets, turns, processes, network or timers, no DOM or Node', () => {
    expect(sharedRunFiles).toEqual(
      expect.arrayContaining([
        'runSafe.ts',
        'runRecord.ts',
        'runGraph.ts',
        'runLayout.ts',
        'runSearch.ts',
        'runReplay.ts',
      ]),
    );
    for (const name of sharedRunFiles) {
      const code = read(join(sharedRoot, name));
      expect(code, name).not.toMatch(FORBIDDEN);
      expect(code, name).not.toMatch(
        /\bwindow\.|\bdocument\.|from 'node:|electron|Date\.now|performance\.now|Math\.random/,
      );
    }
  });

  it('the recorder and its rows read events and write rows: nothing else', () => {
    for (const file of [
      join(mainRoot, 'runs', 'RunRecorder.ts'),
      join(mainRoot, 'storage', 'runs.ts'),
    ]) {
      const code = read(file);
      expect(code, file).not.toMatch(FORBIDDEN);
      expect(code, file).not.toMatch(/electron|node:fs|node:net|http/);
    }
  });

  it('the three Run view handlers in ipc.ts only read (and clear the history), and mint nothing', () => {
    const ipc = read(join(mainRoot, 'ipc.ts'));
    const block = ipc.slice(
      ipc.indexOf('ipcMain.handle(\n    IPC.listRuns'),
      ipc.indexOf('ipcMain.handle(IPC.createTask'),
    );
    expect(block).toMatch(/IPC\.listRuns/);
    expect(block).toMatch(/IPC\.getRun/);
    expect(block).toMatch(/IPC\.clearRunHistory/);
    expect(block).not.toMatch(
      /mintTicket|startTurn|getManager|answerApproval|stopAgent|sendMessage/,
    );
    // and the mintTicket call sites are still the same (eight, plus the message queue's one)
    expect(ipc.match(/\bmintTicket\s*\(/g)).toHaveLength(9);
  });

  it('the Run view window code starts, answers and sends nothing, and only calls the read-only methods', () => {
    const dir = join(rendererRoot, 'office', 'ui', 'runview');
    if (!existsSync(dir)) return; // the window part lands in its own commit
    const files = readdirSync(dir).filter((n) => /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n));
    expect(files.length).toBeGreaterThan(3);
    const calls = new Set<string>();
    for (const name of files) {
      const code = read(join(dir, name));
      expect(code, name).not.toMatch(
        /mintTicket|mintArmedTicket|startTurn|sendMessage|broadcastMessage|startHandoff|startWorkflow|retryWorkflowStep|answerApproval|stopAgent|acceptReview|mergeWorktree|discardReview|sendBackReview|assignTask|rewind\(/,
      );
      for (const m of code.matchAll(/window\.crew\s*\.(\w+)/g)) calls.add(m[1]!);
    }
    expect([...calls].sort()).toEqual(['clearRunHistory', 'getReviewDiff', 'getRun', 'listRuns']);
    // keep tsFiles referenced for a clear failure message when the folder is empty
    expect(statSync(dir).isDirectory()).toBe(true);
  });
});

describe('how long the history is kept', () => {
  it('is what the Work menu says (it said 7 days, the page itself 30)', () => {
    const hud = readFileSync(join(__dirname, '../../renderer/office/ui/Hud.tsx'), 'utf8');
    const days = RUN_KEEP_MS / (24 * 60 * 60 * 1000);
    expect(hud).toContain(`Every step agents took, past ${days} days`);
  });
});
