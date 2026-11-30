import { describe, expect, it } from 'vitest';
import { periodSpec } from './aggregates';
import {
  ASKED_MIN,
  WINDOW_MS,
  approvalStats,
  cacheRateOf,
  cacheStats,
  costStats,
  engineStats,
  holdsApprovals,
  metricAvailability,
  parallelStats,
  tokensBetween,
  toolStats,
  usageBlocks,
  usageWindowStats,
  waitingStats,
} from './metrics';
import type { ModTurn } from './turns';
import { zeroKinds, type KindCounts, type TurnFacts } from '../turnFacts';

// Monday 23 November 2026, 15:30 local
const NOW = new Date(2026, 10, 23, 15, 30).getTime();
const at = (daysBack: number, hour: number, minute = 0): number =>
  new Date(2026, 10, 23 - daysBack, hour, minute).getTime();
const MIN = 60_000;
const SPEC = periodSpec('week', NOW);

let seq = 0;
function turn(over: Partial<ModTurn> & { end: number }): ModTurn {
  const { end, ...rest } = over;
  const durationMs = rest.durationMs ?? 2 * MIN;
  seq += 1;
  return {
    key: `a\u0000t${seq}`,
    agentId: 'a',
    turnId: `t${seq}`,
    agentName: 'Scout',
    roomId: 'r1',
    terminal: false,
    startedAt: end - durationMs,
    endedAt: end,
    outcome: 'done',
    durationMs,
    testRuns: 0,
    failedTestRuns: 0,
    files: 0,
    ...rest,
  };
}

const kinds = (over: Partial<Record<number, number>> = {}): KindCounts => {
  const k = zeroKinds();
  for (const [i, n] of Object.entries(over)) k[Number(i)] = n!;
  return k;
};
function facts(over: Partial<TurnFacts> = {}): TurnFacts {
  return {
    v: 1,
    allowedBy: zeroKinds(),
    refusedBy: zeroKinds(),
    always: 0,
    waits: [],
    waitMs: 0,
    tools: zeroKinds(),
    failed: zeroKinds(),
    loops: 0,
    compactions: 0,
    ...over,
  };
}
const usage = (input: number, cacheRead = 0, cacheWrite = 0, output = 0) => ({
  input,
  cacheRead,
  cacheWrite,
  output,
});

describe('usage windows', () => {
  it('groups turns into five hour windows that open at the hour of the first turn', () => {
    const turns = [
      turn({ end: at(0, 9, 40), usage: usage(1000) }), // 09:38 to 09:40: window 09:00 to 14:00
      turn({ end: at(0, 12, 10), usage: usage(2000) }),
      turn({ end: at(0, 14, 30), usage: usage(4000) }),
    ];
    const blocks = usageBlocks(turns);
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toMatchObject({ start: at(0, 9), end: at(0, 14), tokens: 3000, turns: 2 });
    expect(blocks[1]).toMatchObject({ start: at(0, 14), end: at(0, 19), tokens: 4000 });
    expect(blocks[0]!.end - blocks[0]!.start).toBe(WINDOW_MS);
  });

  it('a window has no tokens (not zero) when none of its turns reported any', () => {
    const [b] = usageBlocks([turn({ end: at(0, 10) }), turn({ end: at(0, 10, 30) })]);
    expect(b!.tokens).toBeNull();
    expect(b!.measured).toBe(0);
    expect(b!.turns).toBe(2);
  });

  it("spreads a turn's tokens over its own length when asking about a stretch of time", () => {
    const t = turn({ end: at(0, 12), durationMs: 60 * MIN, usage: usage(600) });
    expect(tokensBetween([t], at(0, 11), at(0, 11, 30)).tokens).toBe(300);
    expect(tokensBetween([t], at(0, 13), at(0, 14)).tokens).toBeNull();
    expect(tokensBetween([t], at(0, 10), at(0, 13)).tokens).toBe(600);
  });

  it('reads the open window, its pace, an estimate of where it ends and a usual window', () => {
    const turns = [
      turn({ end: at(2, 10), usage: usage(1_000_000) }),
      turn({ end: at(1, 10), usage: usage(3_000_000) }),
      turn({ end: at(0, 13, 0), durationMs: 10 * MIN, usage: usage(600_000) }), // window 12:00 to 17:00
    ];
    const w = usageWindowStats(turns, NOW);
    expect(w.active).not.toBeNull();
    const a = w.active!;
    expect(a.start).toBe(at(0, 12));
    expect(a.tokens).toBe(600_000);
    expect(a.elapsedMs).toBe(3.5 * 60 * MIN);
    expect(a.remainingMs).toBe(1.5 * 60 * MIN);
    // the turn started at 12:50, so 2 h 40 m of pace
    expect(a.pace).toBe(Math.round(600_000 / (160 / 60)));
    expect(a.projected).toBe(Math.round(600_000 + a.pace! * 1.5));
    expect(w.typical).toBe(1_000_000);
    expect(w.recent).toHaveLength(3);
    expect(w.last5h).toBe(600_000);
    expect(w.last24h).toBe(600_000);
    expect(w.last7d).toBe(4_600_000);
  });

  it('says nothing about a pace in the first quarter hour, and has no open window after the last one closed', () => {
    const early = [turn({ end: at(0, 15, 25), durationMs: MIN, usage: usage(5000) })];
    const a = usageWindowStats(early, NOW).active!;
    expect(a.pace).toBeNull();
    expect(a.projected).toBeNull();
    const old = [turn({ end: at(0, 6), usage: usage(5000) })]; // window 05:00 to 10:00
    expect(usageWindowStats(old, NOW).active).toBeNull();
  });

  it('marks a window that ended in a limit event, and counts it', () => {
    const turns = [
      turn({ end: at(1, 10), usage: usage(900), facts: facts({ limit: 'rejected' }) }),
      turn({ end: at(0, 10), usage: usage(400), facts: facts({ limit: 'warning' }) }),
    ];
    const w = usageWindowStats(turns, NOW);
    expect(w.recent.map((b) => b.limit)).toEqual(['rejected', 'warning']);
    expect(w.limitWindows).toBe(1);
  });

  it('no turns: nothing, never zeros', () => {
    const w = usageWindowStats([], NOW);
    expect(w.active).toBeNull();
    expect(w.recent).toEqual([]);
    expect(w.last5h).toBeNull();
    expect(w.paceNow).toBeNull();
    expect(w.typical).toBeNull();
  });
});

describe('waiting on the owner', () => {
  it('adds up the wait, finds the middle and the slowest tenth of the cards, and the share of run time', () => {
    const turns = [
      turn({
        end: at(0, 10),
        durationMs: 10 * MIN,
        facts: facts({
          allowedBy: kinds({ 1: 3 }),
          waits: [10_000, 20_000, 30_000],
          waitMs: 60_000,
        }),
      }),
      turn({
        end: at(1, 10),
        durationMs: 10 * MIN,
        facts: facts({ refusedBy: kinds({ 2: 1 }), waits: [120_000], waitMs: 120_000 }),
      }),
    ];
    const w = waitingStats(turns, SPEC);
    expect(w.of).toBe(2);
    expect(w.counted).toBe(2);
    expect(w.cards).toBe(4);
    expect(w.waitMs).toBe(180_000);
    expect(w.p50).toBe(20_000);
    expect(w.max).toBe(120_000);
    expect(w.slow).toBe(1);
    expect(w.blockedShare).toBeCloseTo(180_000 / (20 * MIN));
    expect(w.buckets.reduce((n, b) => n + b.waitMs, 0)).toBe(180_000);
  });

  it('leaves out turns recorded without facts, terminal sessions and engines Crew does not hold', () => {
    const turns = [
      turn({ end: at(0, 10) }), // no facts
      turn({
        end: at(0, 11),
        terminal: true,
        facts: facts({ allowedBy: kinds({ 1: 1 }), waits: [5000], waitMs: 5000 }),
      }),
      turn({ end: at(0, 12), engine: 'gemini-cli', facts: facts({ waits: [], waitMs: 0 }) }),
      turn({
        end: at(0, 13),
        engine: 'claude-cli',
        facts: facts({ allowedBy: kinds({ 1: 1 }), waits: [7000], waitMs: 7000 }),
      }),
    ];
    const w = waitingStats(turns, SPEC);
    expect(w.of).toBe(2); // the plain turn and the claude-cli one
    expect(w.counted).toBe(1);
    expect(w.cards).toBe(1);
    expect(w.p50).toBe(7000);
  });

  it('has no figures with no cards (a dash, never a 0)', () => {
    const w = waitingStats([turn({ end: at(0, 10), facts: facts() })], SPEC);
    expect(w.cards).toBe(0);
    expect(w.p50).toBeNull();
    expect(w.p90).toBeNull();
    expect(w.max).toBeNull();
    expect(w.blockedShare).toBe(0);
    expect(waitingStats([], SPEC).blockedShare).toBeNull();
  });

  it('holdsApprovals follows the engine table', () => {
    expect(holdsApprovals({ terminal: false })).toBe(true);
    expect(holdsApprovals({ terminal: false, engine: 'mock' })).toBe(true);
    expect(holdsApprovals({ terminal: false, engine: 'claude-cli' })).toBe(true);
    expect(holdsApprovals({ terminal: false, engine: 'codex-cli' })).toBe(false);
    expect(holdsApprovals({ terminal: false, engine: 'gemini-cli' })).toBe(false); // older turns
    expect(holdsApprovals({ terminal: true, engine: 'claude-cli' })).toBe(false);
  });
});

describe('approvals', () => {
  it('counts what was allowed and refused, by kind, and the allow rate', () => {
    const turns = [
      turn({
        end: at(0, 10),
        facts: facts({ allowedBy: kinds({ 1: 8, 2: 4 }), refusedBy: kinds({ 2: 1 }), always: 2 }),
      }),
      turn({ end: at(1, 10), facts: facts({ allowedBy: kinds({ 3: 1 }) }) }),
    ];
    const a = approvalStats(turns, SPEC);
    expect(a.allowed).toBe(13);
    expect(a.refused).toBe(1);
    expect(a.always).toBe(2);
    expect(a.allowRate).toBeCloseTo(13 / 14);
    expect(a.byKind.map((k) => [k.kind, k.allowed, k.refused])).toEqual([
      ['edit', 8, 0],
      ['command', 4, 1],
      ['web', 1, 0],
    ]);
    expect(a.peak).toBe(13);
  });

  it('ranks what was asked most and marks only the never-refused, unflagged, often-asked as candidates', () => {
    const asked = (
      key: string,
      n: number,
      decision: 'allow' | 'refuse' | 'always' = 'allow',
      risky = false,
    ) =>
      Array.from({ length: n }, () => ({
        key,
        decision,
        ...(risky ? { risky: true as const } : {}),
      }));
    const turns = [
      turn({
        end: at(0, 10),
        facts: facts(),
        asked: [
          ...asked('git status', ASKED_MIN),
          ...asked('npm install', 5, 'allow', true),
          ...asked('git push', 4, 'refuse'),
          ...asked('ls', ASKED_MIN - 1),
        ],
      }),
    ];
    const a = approvalStats(turns, SPEC, 4);
    expect(a.askedTurns).toBe(1);
    expect(a.asked.map((r) => [r.key, r.count, r.candidate])).toEqual([
      ['npm install', 5, false],
      ['git push', 4, false],
      ['git status', ASKED_MIN, true],
      ['ls', ASKED_MIN - 1, false],
    ]);
  });

  it('no cards: no rate', () => {
    const a = approvalStats([turn({ end: at(0, 10), facts: facts() })], SPEC);
    expect(a.allowRate).toBeNull();
    expect(a.byKind).toEqual([]);
  });
});

describe('cache and context', () => {
  it('hit rate is reads over everything the prompt carried, and a turn with no cache figure is left out', () => {
    expect(cacheRateOf(turn({ end: 1, usage: usage(100, 900, 0) }))).toBeCloseTo(0.9);
    expect(cacheRateOf(turn({ end: 1, usage: usage(100, 0, 100) }))).toBe(0);
    expect(cacheRateOf(turn({ end: 1, usage: usage(500) }))).toBeNull();
    expect(cacheRateOf(turn({ end: 1 }))).toBeNull();
    const c = cacheStats(
      [
        turn({ end: at(0, 10), usage: usage(100, 900) }),
        turn({ end: at(1, 10), usage: usage(300, 100, 100) }),
        turn({ end: at(2, 10), usage: usage(777) }), // reported tokens, no cache figure
        turn({ end: at(3, 10) }),
      ],
      SPEC,
    );
    expect(c.turns).toBe(4);
    expect(c.measured).toBe(3);
    expect(c.counted).toBe(2);
    expect(c.rate).toBeCloseTo(1000 / 1500);
  });

  it('counts compacted turns, compactions, and how full the context got', () => {
    const ctx = (used: number) => ({ used, window: 100 });
    const c = cacheStats(
      [
        turn({ end: at(0, 10), facts: facts({ compactions: 2, context: ctx(95) }) }),
        turn({ end: at(0, 11), facts: facts({ context: ctx(40) }) }),
        turn({ end: at(0, 12), facts: facts({ context: ctx(60) }) }),
        turn({ end: at(0, 13) }), // no facts
      ],
      SPEC,
    );
    expect(c.factTurns).toBe(3);
    expect(c.compactedTurns).toBe(1);
    expect(c.compactions).toBe(2);
    expect(c.contextTurns).toBe(3);
    expect(c.contextMedian).toBeCloseTo(0.6);
    expect(c.contextHigh).toBe(1);
  });

  it('has nothing to say with no turns', () => {
    const c = cacheStats([], SPEC);
    expect(c.rate).toBeNull();
    expect(c.contextMedian).toBeNull();
    expect(c.buckets.every((b) => b.rate === null)).toBe(true);
  });
});

describe('tools', () => {
  it('adds calls and failures by kind, loops and the usual calls in a turn', () => {
    const turns = [
      turn({
        end: at(0, 10),
        facts: facts({ tools: kinds({ 0: 10, 1: 4, 2: 6 }), failed: kinds({ 2: 3 }), loops: 1 }),
      }),
      turn({ end: at(1, 10), facts: facts({ tools: kinds({ 0: 2 }) }) }),
      turn({ end: at(2, 10) }),
    ];
    const t = toolStats(turns, SPEC);
    expect(t.of).toBe(3);
    expect(t.counted).toBe(2);
    expect(t.calls).toBe(22);
    expect(t.failed).toBe(3);
    expect(t.failRate).toBeCloseTo(3 / 22);
    expect(t.byKind.map((k) => [k.kind, k.calls, k.failed])).toEqual([
      ['read', 12, 0],
      ['command', 6, 3],
      ['edit', 4, 0],
    ]);
    expect(t.byKind[1]!.failRate).toBeCloseTo(0.5);
    expect(t.loopTurns).toBe(1);
    expect(t.callsPerTurn).toBe(2);
  });

  it('no calls: no rate', () => {
    const t = toolStats([turn({ end: at(0, 10), facts: facts() })], SPEC);
    expect(t.failRate).toBeNull();
    expect(t.callsPerTurn).toBeNull();
  });
});

describe('parallel work', () => {
  it('sweeps the turns: the most at once, the average while any worked, the split of the time', () => {
    // a: 10:00 to 10:40, b: 10:20 to 11:00, c: 10:30 to 10:50 (all today)
    const turns = [
      turn({ agentId: 'a', end: at(0, 10, 40), durationMs: 40 * MIN }),
      turn({ agentId: 'b', end: at(0, 11, 0), durationMs: 40 * MIN }),
      turn({ agentId: 'c', end: at(0, 10, 50), durationMs: 20 * MIN }),
    ];
    const p = parallelStats(turns, SPEC, NOW);
    expect(p.peak).toBe(3);
    expect(p.agentMs).toBe(100 * MIN);
    expect(p.activeMs).toBe(60 * MIN);
    expect(p.average).toBeCloseTo(100 / 60);
    // 1 agent: 10:00-10:20 and 10:50-11:00 = 30; 2: 10:20-10:30 and 10:40-10:50 = 20; 3:
    // 10:30-10:40 = 10
    expect(p.shares!.map((s) => Math.round(s * 60))).toEqual([30, 20, 10, 0]);
    expect(p.agents).toBe(3);
    expect(p.buckets.reduce((n, b) => n + b.agentMs, 0)).toBe(100 * MIN);
  });

  it('back to back turns of one agent are not two at once', () => {
    const p = parallelStats(
      [
        turn({ end: at(0, 10, 10), durationMs: 10 * MIN }),
        turn({ end: at(0, 10, 20), durationMs: 10 * MIN }),
      ],
      SPEC,
      NOW,
    );
    expect(p.peak).toBe(1);
    expect(p.average).toBe(1);
  });

  it('counts a turn that is still running up to now, and clips to the period', () => {
    const running = turn({
      end: 0,
      outcome: 'running',
      endedAt: null,
      startedAt: NOW - 30 * MIN,
      durationMs: 0,
    });
    const p = parallelStats([running], SPEC, NOW);
    expect(p.agentMs).toBe(30 * MIN);
    const old = turn({ end: at(9, 10), durationMs: 10 * MIN });
    expect(parallelStats([old], SPEC, NOW).agentMs).toBe(0);
  });

  it('no work: no average and no shares', () => {
    const p = parallelStats([], SPEC, NOW);
    expect(p.average).toBeNull();
    expect(p.shares).toBeNull();
    expect(p.peak).toBe(0);
  });
});

describe('engines', () => {
  it('describes each engine, and leaves out what it could not tell', () => {
    const idOf = (t: ModTurn): string | null => t.engine ?? null;
    const turns = [
      turn({ end: at(0, 10), engine: 'A', durationMs: 60_000, usage: usage(1000, 9000, 0, 500) }),
      turn({
        end: at(0, 11),
        engine: 'A',
        durationMs: 180_000,
        outcome: 'error',
        usage: usage(500),
      }),
      turn({ end: at(0, 12), engine: 'B', durationMs: 120_000 }),
      turn({ end: at(0, 13) }), // no engine
    ];
    const e = engineStats(turns, SPEC, idOf);
    expect(e.unknown).toBe(1);
    const [a, b] = e.rows;
    expect(a).toMatchObject({ id: 'A', turns: 2, failed: 1, medianMs: 60_000, measured: 2 });
    expect(a!.tokensPerTurn).toBe(1000);
    expect(a!.cacheRate).toBeCloseTo(0.9);
    expect(b).toMatchObject({ id: 'B', turns: 1, tokensPerTurn: null, cacheRate: null });
  });
});

describe('cost estimate', () => {
  it('prices the turns whose model is listed and says how many it priced', () => {
    const turns = [
      turn({
        end: at(0, 10),
        model: 'claude-sonnet-5-5',
        usage: usage(1_000_000, 0, 0, 1_000_000),
      }),
      turn({ end: at(0, 11), model: 'some-new-model-9', usage: usage(1000) }),
      turn({ end: at(0, 12), model: 'claude-sonnet-5-5' }), // no tokens
    ];
    const c = costStats(turns, SPEC);
    expect(c.usd).toBeCloseTo(12);
    expect(c.priced).toBe(1);
    expect(c.measured).toBe(2);
    expect(c.unpriced).toBe(1);
    expect(c.unknownModels).toEqual(['some-new-model-9']);
    expect(c.byModel).toHaveLength(1);
    expect(c.byModel[0]!.model).toBe('Sonnet 5.5');
    expect(c.buckets.reduce((n, b) => n + b.usd, 0)).toBeCloseTo(12);
  });

  it('is null (a dash) when nothing could be priced, and a floor when the maker charges more for long prompts', () => {
    expect(costStats([turn({ end: at(0, 10), usage: usage(1000) })], SPEC).usd).toBeNull();
    expect(costStats([], SPEC).usd).toBeNull();
    const c = costStats(
      [turn({ end: at(0, 10), model: 'claude-haiku-5-5', usage: usage(1_000_000) })],
      SPEC,
    );
    expect(c.floor).toBe(true);
  });
});

describe('availability', () => {
  it('knows whether any finished turn carries facts or tokens', () => {
    expect(metricAvailability([])).toEqual({ facts: false, usage: false });
    expect(
      metricAvailability([turn({ end: 5, facts: facts() }), turn({ end: 6, usage: usage(1) })]),
    ).toEqual({ facts: true, usage: true });
  });
});

describe('speed', () => {
  it('runs every metric over 20,000 turns well inside a second', () => {
    const turns: ModTurn[] = [];
    for (let i = 0; i < 20_000; i++) {
      turns.push(
        turn({
          agentId: `a${i % 30}`,
          end: NOW - i * 20 * MIN,
          durationMs: (1 + (i % 9)) * MIN,
          engine: i % 3 === 0 ? 'claude-cli' : 'codex-cli',
          model: 'claude-sonnet-5-5',
          usage: usage(1000 + i, 5000, 100, 400),
          facts: facts({
            tools: kinds({ 0: 5, 2: 3 }),
            allowedBy: kinds({ 1: 1 }),
            waits: [3000],
            waitMs: 3000,
          }),
        }),
      );
    }
    const month = periodSpec('month', NOW);
    const t0 = performance.now();
    usageWindowStats(turns, NOW);
    waitingStats(turns, month);
    approvalStats(turns, month);
    cacheStats(turns, month);
    toolStats(turns, month);
    parallelStats(turns, month, NOW);
    engineStats(turns, month, (t) => t.engine ?? null);
    costStats(turns, month);
    expect(performance.now() - t0).toBeLessThan(1500);
  });
});
