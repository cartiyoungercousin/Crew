import { describe, expect, it } from 'vitest';
import {
  COMBO_SEMITONES,
  COMBO_WINDOW_MS,
  FIRST_BREW_DELAY_MS,
  GainPlanner,
  LANDING_HORIZON_MS,
  MAX_SPRITES_PER_PLAN,
  MAX_VISIBLE_POPS,
  MIN_LANDING_GAP_MS,
  POP_GAP_MS,
  POP_MS,
  POP_RISE_PX,
  PopQueue,
  arcAt,
  arcShape,
  comboRate,
  isCountedGain,
  popFrame,
  popFrameStill,
  spriteCount,
  spriteFrame,
  type PopSpec,
} from './gains';
import { row, turn } from './kit.testutil';

describe('which arrivals are celebrated', () => {
  it('counts earnings only: not spending, not a refund, not stars', () => {
    expect(isCountedGain(turn())).toBe(true);
    expect(isCountedGain(row('achievement', [{ label: 'First hire', amount: 50 }]))).toBe(true);
    expect(isCountedGain(row('purchase', [{ label: 'Lamp', amount: -40 }]))).toBe(false);
    expect(isCountedGain(row('refund', [{ label: 'Refund: house', amount: 300 }]))).toBe(false);
    expect(
      isCountedGain(row('turn_done', [{ label: 'Done', amount: 10 }], { currency: 'stars' })),
    ).toBe(false);
  });

  it('gives a bigger reward more beans: 3, 4 or 5', () => {
    expect(spriteCount(2)).toBe(3);
    expect(spriteCount(5)).toBe(3);
    expect(spriteCount(13)).toBe(4);
    expect(spriteCount(18)).toBe(4);
    expect(spriteCount(25)).toBe(5);
    expect(spriteCount(500)).toBe(5);
  });
});

describe('GainPlanner: one arrival', () => {
  it('pops one number over the agent and sends 4 beans to the jar for a normal turn', () => {
    const plan = new GainPlanner().plan([turn()], 1000)!;
    expect(plan.total).toBe(18);
    expect(plan.pops).toEqual([{ agentId: 'scout', kind: 'work', amount: 18, delayMs: 0 }]);
    expect(plan.sprites).toHaveLength(4);
    expect(plan.sprites.every((s) => s.origin === 'scout')).toBe(true);
  });

  it('adds the turn and its first brew of the day as two numbers: +13 now, the brew a beat later', () => {
    const t = turn({ id: 'a' });
    const brew = row('daily_first', [{ label: 'First task today', amount: 10 }], { id: 'b' });
    const plan = new GainPlanner().plan([t, brew], 0)!;
    expect(plan.pops).toEqual([
      { agentId: 'scout', kind: 'work', amount: 18, delayMs: 0 },
      { agentId: 'scout', kind: 'first-brew', amount: 10, delayMs: FIRST_BREW_DELAY_MS },
    ]);
    expect(plan.total).toBe(28);
  });

  it('merges several rows of one agent into one number, and keeps agents apart', () => {
    const a1 = row('turn_done', [{ label: 'Done', amount: 10 }], { agentId: 'scout' });
    const a2 = row('tests_green', [{ label: 'Tests green', amount: 15 }], { agentId: 'scout' });
    const b = row('turn_done', [{ label: 'Done', amount: 10 }], { agentId: 'mika' });
    const plan = new GainPlanner().plan([a1, a2, b], 0)!;
    const work = plan.pops.filter((p) => p.kind === 'work');
    expect(work.map((p) => [p.agentId, p.amount])).toEqual([
      ['scout', 25],
      ['mika', 10],
    ]);
    expect(work[1]!.delayMs).toBeGreaterThan(work[0]!.delayMs);
  });

  it('floats nothing over a character for an achievement or a workflow, but the beans still drop in', () => {
    const ach = row('achievement', [{ label: 'First hire', amount: 50 }], { agentId: null });
    const wf = row('workflow_done', [{ label: 'Workflow done', amount: 20 }], { agentId: null });
    const plan = new GainPlanner().plan([ach, wf], 0)!;
    expect(plan.pops).toEqual([]);
    expect(plan.sprites.length).toBeGreaterThanOrEqual(3);
    expect(plan.sprites.every((s) => s.origin === null)).toBe(true);
  });

  it('returns null when nothing earned (a purchase)', () => {
    expect(
      new GainPlanner().plan([row('purchase', [{ label: 'Lamp', amount: -40 }])], 0),
    ).toBeNull();
    expect(new GainPlanner().plan([], 0)).toBeNull();
  });

  it('never plans more than the cap of beans in one arrival', () => {
    const many = Array.from({ length: 8 }, (_, i) =>
      row('turn_done', [{ label: 'Done', amount: 30 }], { agentId: `a${i}` }),
    );
    const plan = new GainPlanner().plan(many, 0)!;
    expect(plan.sprites.length).toBeLessThanOrEqual(MAX_SPRITES_PER_PLAN);
  });

  it('is reproducible: the same arrival makes the same plan', () => {
    const entry = turn();
    expect(new GainPlanner().plan([entry], 5)).toEqual(new GainPlanner().plan([entry], 5));
  });
});

describe('GainPlanner: landings and the combo', () => {
  it('lands every bean after its flight, in order, never closer than the clink gap', () => {
    const plan = new GainPlanner().plan([turn()], 0)!;
    for (let i = 1; i < plan.sprites.length; i++) {
      expect(plan.sprites[i]!.landMs - plan.sprites[i - 1]!.landMs).toBeGreaterThanOrEqual(
        MIN_LANDING_GAP_MS,
      );
    }
    for (const s of plan.sprites) expect(s.landMs).toBe(s.delayMs + s.flightMs);
  });

  it('climbs the combo within a burst: steps 0, 1, 2, 3 ...', () => {
    const plan = new GainPlanner().plan([turn()], 0)!;
    expect(plan.sprites.map((s) => s.step)).toEqual([0, 1, 2, 3]);
  });

  it('clinks on every landing up the scale, then only on every other one (a crowd is a chime, not a rattle)', () => {
    const planner = new GainPlanner();
    const steps: { step: number; sound: boolean }[] = [];
    let at = 0;
    for (let i = 0; i < 4; i++) {
      const plan = planner.plan([turn(), turn(), turn()], at)!;
      steps.push(...plan.sprites.map((s) => ({ step: s.step, sound: s.sound })));
      at += 900;
    }
    const topOfScale = COMBO_SEMITONES.length;
    for (const s of steps.filter((x) => x.step < topOfScale)) expect(s.sound).toBe(true);
    const beyond = steps.filter((x) => x.step >= topOfScale);
    expect(beyond.length).toBeGreaterThan(4);
    expect(beyond.filter((x) => x.sound).length).toBeLessThan(beyond.length);
    for (const s of beyond) expect(s.sound).toBe(s.step % 2 === 0);
  });

  it('keeps climbing when the next arrival comes inside the window, and starts over after it', () => {
    const planner = new GainPlanner();
    const first = planner.plan([turn()], 0)!;
    const lastLand = first.sprites[first.sprites.length - 1]!.landMs;
    const soon = planner.plan([turn()], lastLand - 400)!;
    expect(soon.sprites[0]!.step).toBe(first.sprites.length);
    const much = planner.plan([turn()], lastLand + COMBO_WINDOW_MS + 5000)!;
    expect(much.sprites[0]!.step).toBe(0);
  });

  it('pushes a second arrival’s beans later instead of stacking clinks on the first', () => {
    const planner = new GainPlanner();
    planner.plan([turn()], 0);
    const second = planner.plan([turn()], 50)!;
    const firstLandingOfSecond = 50 + second.sprites[0]!.landMs;
    // the first plan's last bean lands at 3 * 80 + 820 = 1060; the next is at least a gap later
    expect(firstLandingOfSecond).toBeGreaterThanOrEqual(1060 + MIN_LANDING_GAP_MS);
  });

  it('drops beans that would land far in the future during a flood (no backlog of clinks)', () => {
    const planner = new GainPlanner();
    let kept = 0;
    for (let i = 0; i < 12; i++) kept += planner.plan([turn()], i * 10)?.sprites.length ?? 0;
    expect(kept).toBeLessThan(12 * 4);
    const last = planner.plan([turn()], 130);
    for (const s of last?.sprites ?? []) expect(s.landMs).toBeLessThanOrEqual(LANDING_HORIZON_MS);
  });
});

describe('comboRate', () => {
  it('starts at the natural pitch and rises step by step to one octave, then holds', () => {
    expect(comboRate(0)).toBe(1);
    expect(comboRate(1)).toBeGreaterThan(comboRate(0));
    expect(comboRate(3)).toBeGreaterThan(comboRate(2));
    expect(comboRate(5)).toBeCloseTo(2, 5);
    expect(comboRate(9)).toBeCloseTo(2, 5);
    expect(comboRate(-3)).toBe(1);
  });
});

const spec = (
  agentId: string,
  amount: number,
  delayMs = 0,
  kind: PopSpec['kind'] = 'work',
): PopSpec => ({
  agentId,
  kind,
  amount,
  delayMs,
});

describe('PopQueue', () => {
  it('shows a pop from its start for POP_MS, then forgets it', () => {
    const q = new PopQueue();
    q.push([spec('a', 18)], 1000);
    expect(q.tick(999)).toEqual([]);
    const mid = q.tick(1000 + POP_MS / 2);
    expect(mid).toHaveLength(1);
    expect(mid[0]!.progress).toBeCloseTo(0.5, 5);
    expect(q.tick(1000 + POP_MS)).toEqual([]);
    expect(q.size).toBe(0);
  });

  it('coalesces numbers for the same agent that are still waiting into one bigger number', () => {
    const q = new PopQueue();
    q.push([spec('a', 10, 200)], 0);
    q.push([spec('a', 2, 200)], 50);
    q.push([spec('a', 3, 200)], 100);
    const shown = q.tick(1000);
    expect(shown).toHaveLength(1);
    expect(shown[0]!.amount).toBe(15);
  });

  it('starts the same agent’s next number a beat after the one already floating', () => {
    const q = new PopQueue();
    q.push([spec('a', 10)], 0);
    expect(q.tick(10)).toHaveLength(1); // started
    q.push([spec('a', 2)], 20);
    expect(q.tick(30).map((p) => p.amount)).toEqual([10]);
    expect(q.tick(POP_GAP_MS + 5).map((p) => p.amount)).toEqual([10, 2]);
  });

  it('lets different agents float at the same time, and the first brew beside the turn number', () => {
    const q = new PopQueue();
    q.push([spec('a', 10), spec('b', 12), spec('a', 10, FIRST_BREW_DELAY_MS, 'first-brew')], 0);
    expect(q.tick(FIRST_BREW_DELAY_MS + 5)).toHaveLength(3);
  });

  it('never shows more than the visible cap and drops the oldest waiting numbers', () => {
    const q = new PopQueue();
    q.push(
      Array.from({ length: 20 }, (_, i) => spec(`agent-${i}`, 10, 0)),
      0,
    );
    expect(q.tick(10).length).toBeLessThanOrEqual(MAX_VISIBLE_POPS);
  });

  it('forgets numbers that waited too long', () => {
    const q = new PopQueue();
    q.push([spec('a', 10, 60_000)], 0);
    expect(q.tick(1)).toEqual([]);
    expect(q.size).toBe(0);
  });

  it('says when it next needs attention, and nothing when idle', () => {
    const q = new PopQueue();
    expect(q.nextChangeIn(0)).toBeNull();
    q.push([spec('a', 5, 300)], 0);
    expect(q.nextChangeIn(0)).toBe(300);
    expect(q.nextChangeIn(300)).toBe(POP_MS);
  });
});

describe('the number’s motion', () => {
  it('overshoots full size, settles at 1, drifts up and fades out', () => {
    const peak = Math.max(...Array.from({ length: 101 }, (_, i) => popFrame(i / 100).scale));
    expect(peak).toBeGreaterThan(1.1);
    expect(popFrame(0.6).scale).toBe(1);
    expect(popFrame(0).opacity).toBe(0);
    expect(popFrame(1).opacity).toBe(0);
    expect(popFrame(0.5).opacity).toBe(1);
    expect(popFrame(1).dy).toBeCloseTo(-POP_RISE_PX, 5);
    let last = 0;
    for (let i = 0; i <= 100; i++) {
      const dy = popFrame(i / 100).dy;
      expect(dy).toBeLessThanOrEqual(last + 1e-9);
      last = dy;
    }
  });

  it('reduced motion: fades in and out where it is', () => {
    for (let i = 0; i <= 20; i++) {
      const f = popFrameStill(i / 20);
      expect(f.dy).toBe(0);
      expect(f.scale).toBe(1);
    }
    expect(popFrameStill(0).opacity).toBe(0);
    expect(popFrameStill(0.5).opacity).toBe(1);
    expect(popFrameStill(1).opacity).toBe(0);
  });
});

describe('the flying beans', () => {
  it('start and end exactly on the two points, and bulge above the straight line', () => {
    const from = { x: 100, y: 400 };
    const to = { x: 500, y: 380 };
    const a = arcAt(from, to, 0, 120);
    const b = arcAt(from, to, 1, 120);
    expect(a).toEqual(from);
    expect(b.x).toBeCloseTo(500, 5);
    expect(b.y).toBeCloseTo(380, 5);
    const mid = arcAt(from, to, 0.5, 120);
    expect(mid.y).toBeLessThan(380);
  });

  it('eases and shrinks a little, and is invisible at both ends', () => {
    expect(spriteFrame(0).opacity).toBe(0);
    expect(spriteFrame(1).opacity).toBe(0);
    expect(spriteFrame(0.5).opacity).toBe(1);
    expect(spriteFrame(0.5).t).toBeCloseTo(0.5, 5);
    expect(spriteFrame(1).scale).toBeLessThan(spriteFrame(0).scale);
  });

  it('arcs higher for a longer flight, within sane bounds', () => {
    expect(arcShape(50, 0.5).lift).toBeGreaterThanOrEqual(70 * 0.85);
    expect(arcShape(2000, 0.5).lift).toBeLessThanOrEqual(170 * 1.15);
    expect(arcShape(600, 0.5).lift).toBeGreaterThan(arcShape(100, 0.5).lift);
  });
});
