// The panels along the bottom edge (the "Needs you" strip, the "+N" chip) cover a stretch of the
// floor

import { describe, expect, it } from 'vitest';
import { HEAT_BUCKET_PX, KEEP_CLEAR_MARGIN, inFloorRanges, pickHangout } from '../scene/hangout';
import { BEHAVIORS } from '../behaviors/registry';
import { startPlay } from '../behaviors/scheduler';
import { DT, makeSim, run } from './simTestKit';

const W = 1707;
const noHeat = (): number[] => new Array<number>(Math.ceil(W / HEAT_BUCKET_PX)).fill(0);

describe('keeping the floor under a panel clear', () => {
  it('pickHangout never picks a spot under a panel, even the favourite corner', () => {
    const strip = { from: W - 620, to: W - 16 };
    const free = pickHangout(W, [], null, noHeat());
    for (const occupied of [[], [80], [80, 300], [W / 2]]) {
      const x = pickHangout(W, occupied, null, noHeat(), { keepClear: [strip] });
      expect(inFloorRanges(x, [strip], KEEP_CLEAR_MARGIN), `${x}`).toBe(false);
    }
    // with nothing in the way the answer is as before
    expect(pickHangout(W, [], null, noHeat(), { keepClear: [] })).toBe(free);
  });

  it('an idle mini standing under the strip walks out into the open, and stays out', () => {
    const sim = makeSim(4);
    const strip = { from: W - 620, to: W - 16 };
    const b = sim.order[0]!;
    b.x = W - 200;
    sim.setKeepClear([strip]);
    run(sim, 20);
    expect(sim.underPanel(b.x), `${Math.round(b.x)}`).toBe(false);
    for (const m of sim.order) expect(sim.underPanel(m.x), m.id).toBe(false);
    // over the next three minutes a game may cross under it
    const since = new Map<string, number>();
    let longest = 0;
    run(sim, 180, (t) => {
      for (const m of sim.order) {
        if (!sim.underPanel(m.x)) since.delete(m.id);
        else if (!since.has(m.id)) since.set(m.id, t);
        else longest = Math.max(longest, t - since.get(m.id)!);
      }
    });
    expect(longest).toBeLessThan(5);
  });

  it('a working mini (or one in an error) settled where the strip then appears gets up and works in the open', () => {
    for (const visual of ['editing', 'error'] as const) {
      const sim = makeSim(3);
      const b = sim.order[0]!;
      sim.setAgent(b.id, { visual, label: '', needsApproval: false, waitingSince: null });
      run(sim, 8);
      // the strip appears right where it settled
      const strip = { from: b.x - 200, to: Math.min(W - 16, b.x + 200) };
      sim.setKeepClear([strip]);
      run(sim, 20);
      expect(sim.underPanel(b.x), `${visual} at ${Math.round(b.x)}`).toBe(false);
      expect(b.behaviorKind, visual).toBe('work');
    }
  });

  it('a mini that needs the owner does not walk to a slot under a panel', () => {
    const sim = makeSim(3);
    // a strip across the bottom centre, where the waiting minis would come to
    const strip = { from: sim.world.centerX - 260, to: sim.world.centerX + 260 };
    sim.setKeepClear([strip]);
    for (const m of sim.order) {
      m.x = 100 + m.index * 60;
      sim.setAgent(m.id, {
        visual: 'needs_approval',
        label: 'Edit app.ts',
        needsApproval: true,
        waitingSince: Date.now(),
      });
    }
    for (let i = 0; i < 30 * 15; i++) sim.step(DT);
    for (const m of sim.order) {
      expect(sim.underPanel(m.x), `${m.id} at ${Math.round(m.x)}`).toBe(false);
      expect(m.upper).toBe('flag');
    }
  });

  it('a mini that needs the owner, standing where the strip then appears (it grew a chip), moves to a slot in the open', () => {
    const sim = makeSim(3);
    const b = sim.order[0]!;
    sim.setAgent(b.id, {
      visual: 'needs_approval',
      label: 'Edit app.ts',
      needsApproval: true,
      waitingSince: Date.now(),
    });
    run(sim, 12);
    const settled = b.x;
    // the strip reports after the mini has picked its slot (the panel renders once the request is
    // in), and covers it
    const strip = { from: settled - 260, to: settled + 260 };
    sim.setKeepClear([strip]);
    run(sim, 15);
    expect(sim.underPanel(b.x), `${Math.round(b.x)}`).toBe(false);
    expect(b.upper).toBe('flag');
  });

  it('...but never away from the owner pointing at it', () => {
    const sim = makeSim(3);
    const b = sim.order[0]!;
    sim.setAgent(b.id, {
      visual: 'needs_approval',
      label: 'Edit app.ts',
      needsApproval: true,
      waitingSince: Date.now(),
    });
    run(sim, 12);
    const settled = b.x;
    sim.setCursor({ x: b.x, y: b.y - b.size * 0.55 });
    sim.setKeepClear([{ from: settled - 260, to: settled + 260 }]);
    run(sim, 10);
    expect(Math.abs(b.x - settled)).toBeLessThan(1);
  });

  it('a lone mini out for a short walk does not stop under a panel (or under the cursor)', () => {
    const walk = BEHAVIORS.find((d) => d.id === 'walk')!;
    const ends: number[] = [];
    for (let trial = 0; trial < 24; trial++) {
      const sim = makeSim(1, { seed: 100 + trial });
      const b = sim.order[0]!;
      b.x = 900;
      // a panel right beside it on one side, the open floor on the other
      sim.setKeepClear([{ from: 930, to: 1500 }]);
      startPlay(sim, b, walk, []);
      for (let i = 0; i < 30 * 20 && b.script; i++) sim.step(DT);
      ends.push(b.x);
    }
    const under = ends.filter((x) =>
      inFloorRanges(x, [{ from: 930, to: 1500 }], KEEP_CLEAR_MARGIN),
    );
    expect(under.map(Math.round)).toEqual([]);
  });

  it('no panel, no change: nobody is under one', () => {
    const sim = makeSim(2);
    expect(sim.underPanel(W - 100)).toBe(false);
    sim.setKeepClear([{ from: 0, to: 300 }]);
    expect(sim.underPanel(100)).toBe(true);
    expect(sim.underPanel(300 + KEEP_CLEAR_MARGIN + 1)).toBe(false);
    sim.setKeepClear([]);
    expect(sim.underPanel(100)).toBe(false);
  });
});
