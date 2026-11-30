import { describe, expect, it } from 'vitest';
import {
  ArrivalLedger,
  BEAT_LIDS,
  BEAT_MONITOR,
  BEAT_NAMEPLATE,
  BEAT_TOUCH,
  BEAT_WELCOME,
  BULK_WINDOW_MS,
  DEPARTURE_STAGGER,
  DepartureScript,
  GHOST_MAX_SECONDS,
  HireScript,
  DEPARTURE_SETTLE_MS,
  MAX_DEPARTURES,
  MAX_HIRES,
  MomentBudget,
  REHIRE_COOLDOWN_MS,
  bootLevel,
  carryStyleFor,
  departureSpec,
  hireSpec,
  nameplateFlip,
  pickGlancers,
  popScale,
  propScaleFor,
  usesArms,
  type DeparturePhase,
  type HirePhase,
} from './momentPlan';

const own = { foreign: false, scanned: false };

describe('ArrivalLedger: launch restore vs new hires', () => {
  it('treats the agents of the first snapshot, and any seen before it arrived, as restored', () => {
    const ledger = new ArrivalLedger();
    expect(ledger.ready).toBe(false);
    expect(ledger.observe('early', 0, own)).toBe('restored'); // an event before the snapshot
    ledger.seed(['a', 'b'], 100);
    expect(ledger.ready).toBe(true);
    expect(ledger.observe('a', 120, own)).toBe('known');
    expect(ledger.observe('early', 130, own)).toBe('known');
  });

  it('greets an agent created right after launch as a hire (no time window), once', () => {
    const ledger = new ArrivalLedger();
    ledger.seed(['a'], 1000);
    expect(ledger.observe('maya', 1200, own)).toBe('hire');
    expect(ledger.observe('maya', 1300, own)).toBe('known');
  });

  it('removals only just after the snapshot are housekeeping (settling), later ones are departures', () => {
    const ledger = new ArrivalLedger();
    expect(ledger.settling(0)).toBe(true);
    ledger.seed([], 1000);
    expect(ledger.settling(1000 + DEPARTURE_SETTLE_MS - 1)).toBe(true);
    expect(ledger.settling(1000 + DEPARTURE_SETTLE_MS)).toBe(false);
  });

  it('never greets a friend agent or a helper, nor a session only found by a transcript scan', () => {
    const ledger = new ArrivalLedger();
    ledger.seed([], 0);
    expect(ledger.observe('friend', 50, { foreign: true, scanned: false })).toBe('other');
    expect(ledger.observe('scan', 50, { foreign: false, scanned: true })).toBe('restored');
  });

  it('does not greet an agent that comes straight back (a flicker), but does after the cooldown', () => {
    const ledger = new ArrivalLedger();
    ledger.seed([], 0);
    const t = 5000;
    expect(ledger.observe('a', t, own)).toBe('hire');
    ledger.noteDeparted('a', t + 100);
    expect(ledger.observe('a', t + 200, own)).toBe('restored');
    ledger.noteDeparted('a', t + 300);
    expect(ledger.observe('a', t + 300 + REHIRE_COOLDOWN_MS + 1, own)).toBe('hire');
  });
});

describe('MomentBudget: bulk changes stay smooth', () => {
  it('staggers departures that start together and shortens the later ones', () => {
    const budget = new MomentBudget();
    const a = budget.admitDeparture(0, 0, false);
    const b = budget.admitDeparture(10, 1, false);
    const c = budget.admitDeparture(20, 2, false);
    expect(a).toEqual({ mode: 'full', delay: 0 });
    expect(b).toEqual({ mode: 'full', delay: DEPARTURE_STAGGER });
    expect(c.mode).toBe('brief');
    expect(c.delay).toBeCloseTo(2 * DEPARTURE_STAGGER);
  });

  it('caps concurrent departures: past the cap they go the plain (instant) way', () => {
    const budget = new MomentBudget();
    for (let i = 0; i < MAX_DEPARTURES; i++)
      expect(budget.admitDeparture(i, i, false).mode).not.toBe('plain');
    expect(budget.admitDeparture(5, MAX_DEPARTURES, false)).toEqual({ mode: 'plain', delay: 0 });
  });

  it('the stagger never queues longer than the cap allows', () => {
    const budget = new MomentBudget();
    let maxDelay = 0;
    for (let i = 0; i < 10; i++) maxDelay = Math.max(maxDelay, budget.admitDeparture(i, 0, false).delay);
    expect(maxDelay).toBeLessThanOrEqual((MAX_DEPARTURES - 1) * DEPARTURE_STAGGER + 1e-9);
  });

  it('a change after the bulk window starts afresh (full, no stagger)', () => {
    const budget = new MomentBudget();
    budget.admitDeparture(0, 0, false);
    budget.admitDeparture(1, 0, false);
    budget.admitDeparture(2, 0, false);
    expect(budget.admitDeparture(BULK_WINDOW_MS + 100, 0, false)).toEqual({ mode: 'full', delay: 0 });
  });

  it('caps and shortens hires the same way', () => {
    const budget = new MomentBudget();
    expect(budget.admitHire(0, 0, false).mode).toBe('full');
    expect(budget.admitHire(1, 1, false).mode).toBe('full');
    expect(budget.admitHire(2, 2, false).mode).toBe('brief');
    expect(budget.admitHire(3, MAX_HIRES, false).mode).toBe('plain');
  });

  it('reduced motion: every moment is the plain, instant change', () => {
    const budget = new MomentBudget();
    expect(budget.admitDeparture(0, 0, true).mode).toBe('plain');
    expect(budget.admitHire(0, 0, true).mode).toBe('plain');
  });
});

describe('carryStyleFor: every rig kind carries something it can', () => {
  it('people, buddies and the placeholder carry a box in both hands', () => {
    expect(carryStyleFor({ animal: false, handoffStyle: 'hands', hasCarryPoint: true })).toBe('boxHands');
    expect(carryStyleFor({ animal: false, handoffStyle: null, hasCarryPoint: true })).toBe('boxHands');
    expect(usesArms('boxHands')).toBe(true);
  });

  it('animals carry a bindle in the mouth (or a bundle on the back), never a box', () => {
    expect(carryStyleFor({ animal: true, handoffStyle: 'mouth', hasCarryPoint: true })).toBe('bindleMouth');
    expect(carryStyleFor({ animal: true, handoffStyle: 'back', hasCarryPoint: true })).toBe('bundleBack');
    expect(carryStyleFor({ animal: true, handoffStyle: null, hasCarryPoint: true })).toBe('bindleMouth');
    expect(usesArms('bindleMouth')).toBe(false);
  });

  it('an animal with no point to carry from just trots (nothing carried)', () => {
    expect(carryStyleFor({ animal: true, handoffStyle: 'mouth', hasCarryPoint: false })).toBe('none');
    expect(carryStyleFor({ animal: true, handoffStyle: null, hasCarryPoint: false })).toBe('none');
  });

  it('a character with its own handoff style balances or floats its box', () => {
    expect(carryStyleFor({ animal: false, handoffStyle: 'head', hasCarryPoint: true })).toBe('boxHead');
    expect(carryStyleFor({ animal: false, handoffStyle: 'float', hasCarryPoint: true })).toBe('boxFloat');
  });

  it('sizes the prop to the rig, within bounds', () => {
    expect(propScaleFor(0.4, 'boxHands')).toBeCloseTo(0.55);
    expect(propScaleFor(3, 'boxHands')).toBeCloseTo(1.1);
    expect(propScaleFor(1.35, 'bindleMouth')).toBeLessThan(propScaleFor(1.35, 'boxHands'));
  });
});

describe('pickGlancers', () => {
  const at = { x: 0, z: 0 };
  it('picks the nearest free coworkers in range, nearest first, capped', () => {
    const picked = pickGlancers(
      at,
      [
        { id: 'far', x: 9, z: 0, free: true },
        { id: 'c', x: 3, z: 0, free: true },
        { id: 'a', x: 1, z: 0, free: true },
        { id: 'busy', x: 0.5, z: 0, free: false },
        { id: 'b', x: 2, z: 0, free: true },
        { id: 'd', x: 3.5, z: 0, free: true },
      ],
      'self',
      3,
    );
    expect(picked).toEqual(['a', 'b', 'c']);
  });

  it('never picks the subject itself, and picks nobody with a cap of zero', () => {
    expect(pickGlancers(at, [{ id: 'self', x: 0.1, z: 0, free: true }], 'self')).toEqual([]);
    expect(pickGlancers(at, [{ id: 'a', x: 1, z: 0, free: true }], 'self', 0)).toEqual([]);
  });
});

function runHire(
  script: HireScript,
  inputs: (phase: HirePhase, t: number) => { shown: boolean; walkingIn: boolean },
  seconds = 20,
  dt = 0.05,
): { phases: HirePhase[]; beats: number[] } {
  const phases: HirePhase[] = [script.phase];
  const beats: number[] = [];
  let t = 0;
  while (t < seconds && script.phase !== 'done') {
    const out = script.step(dt, inputs(script.phase, t));
    if (out.entered) phases.push(out.entered);
    for (const bit of [BEAT_LIDS, BEAT_NAMEPLATE, BEAT_TOUCH, BEAT_MONITOR, BEAT_WELCOME])
      if (out.beats & bit) beats.push(bit);
    t += dt;
  }
  return { phases, beats };
}

describe('HireScript: walk in with the box, set it down, unpack', () => {
  const walkIn = (_phase: HirePhase, t: number) => ({ shown: t > 0.5, walkingIn: t < 2 });

  it('plays the phases in order and every unpack beat exactly once, in order', () => {
    const script = new HireScript(hireSpec('full', 'hire'));
    const { phases, beats } = runHire(script, walkIn);
    expect(phases).toEqual(['waiting', 'carryIn', 'setDown', 'unpack', 'fold', 'done']);
    expect(beats).toEqual([BEAT_LIDS, BEAT_NAMEPLATE, BEAT_TOUCH, BEAT_MONITOR, BEAT_WELCOME]);
  });

  it('a move between rooms unpacks the same way without the welcome (no confetti, no glances)', () => {
    const { beats } = runHire(new HireScript(hireSpec('full', 'move')), walkIn);
    expect(beats).not.toContain(BEAT_WELCOME);
    expect(beats).toContain(BEAT_MONITOR);
  });

  it('the brief (bulk) version carries nothing, skips the set-down and the welcome, and is quick', () => {
    const spec = hireSpec('brief', 'hire');
    expect(spec.carry).toBe(false);
    expect(spec.welcome).toBe(false);
    const { phases, beats } = runHire(new HireScript(spec), walkIn);
    expect(phases).toEqual(['waiting', 'carryIn', 'unpack', 'fold', 'done']);
    expect(beats).toEqual([BEAT_LIDS, BEAT_NAMEPLATE, BEAT_TOUCH, BEAT_MONITOR]);
  });

  it('aborts when the character appears without walking in (a pop-in), so the desk is unpacked at once', () => {
    const script = new HireScript(hireSpec('full', 'hire'));
    const out = script.step(0.1, { shown: true, walkingIn: false });
    expect(out.phase).toBe('done');
    expect(out.aborted).toBe(true);
  });

  it('gives up waiting for a character that never comes', () => {
    const script = new HireScript(hireSpec('full', 'hire'));
    const { phases } = runHire(script, () => ({ shown: false, walkingIn: true }), 40, 0.5);
    expect(phases.at(-1)).toBe('done');
    expect(script.step(0.1, { shown: false, walkingIn: false }).aborted).toBe(true);
  });

  it('a walk-in that never ends still unpacks (the carry gives up)', () => {
    const script = new HireScript(hireSpec('full', 'hire'));
    const { phases, beats } = runHire(script, () => ({ shown: true, walkingIn: true }), 60, 0.5);
    expect(phases).toContain('unpack');
    expect(beats).toContain(BEAT_MONITOR);
  });

  it('abort() ends it at once and marks it aborted', () => {
    const script = new HireScript(hireSpec('full', 'hire'));
    script.step(0.1, { shown: true, walkingIn: true });
    script.abort();
    expect(script.phase).toBe('done');
    expect(script.step(0.1, { shown: true, walkingIn: false }).aborted).toBe(true);
  });
});

function runDeparture(
  script: DepartureScript,
  atDoorAfter: number,
  seconds = 30,
  dt = 0.05,
): { phases: DeparturePhase[]; scales: number[]; boxes: number[] } {
  const phases: DeparturePhase[] = [script.phase];
  const scales: number[] = [];
  const boxes: number[] = [];
  let t = 0;
  while (t < seconds && !script.done) {
    const out = script.step(dt, { atDoor: t >= atDoorAfter });
    if (out.entered) phases.push(out.entered);
    scales.push(out.scale);
    boxes.push(out.box);
    t += dt;
  }
  return { phases, scales, boxes };
}

describe('DepartureScript: wave, pick up the box, walk out of the door', () => {
  it('plays hold -> wave -> pickUp -> walk -> out -> done, the box popping in and the figure shrinking away', () => {
    const script = new DepartureScript(departureSpec('full', 0.3));
    const { phases, scales, boxes } = runDeparture(script, 5);
    expect(phases).toEqual(['hold', 'wave', 'pickUp', 'walk', 'out', 'done']);
    expect(Math.max(...boxes)).toBe(1);
    expect(scales.at(-1)).toBe(0);
    // the figure only ever gets smaller while it goes
    for (let i = 1; i < scales.length; i++) expect(scales[i]!).toBeLessThanOrEqual(scales[i - 1]!);
  });

  it('the brief (bulk) version skips the wave', () => {
    const { phases } = runDeparture(new DepartureScript(departureSpec('brief')), 1);
    expect(phases).toEqual(['hold', 'pickUp', 'walk', 'out', 'done']);
  });

  it('a walk that never reaches the door gives up and leaves from where it stands', () => {
    const { phases } = runDeparture(new DepartureScript(departureSpec('full')), Infinity);
    expect(phases.at(-1)).toBe('done');
    expect(phases).toContain('out');
  });

  it('hurry() goes straight to the door fade (the same id came back, the room changes)', () => {
    const script = new DepartureScript(departureSpec('full'));
    script.step(0.1, { atDoor: false });
    script.hurry();
    expect(script.phase).toBe('out');
    const { phases } = runDeparture(script, 0, 2);
    expect(phases.at(-1)).toBe('done');
  });

  it('is always gone within its lifetime cap', () => {
    const script = new DepartureScript(departureSpec('full', 0));
    let t = 0;
    while (!script.done && t < 60) {
      script.step(0.25, { atDoor: false });
      t += 0.25;
    }
    expect(script.done).toBe(true);
    expect(t).toBeLessThanOrEqual(GHOST_MAX_SECONDS + 2);
  });
});

describe('curves', () => {
  it('popScale pops from 0 past 1 and settles at 1', () => {
    expect(popScale(0)).toBeCloseTo(0);
    expect(popScale(1)).toBeCloseTo(1);
    expect(Math.max(...[0.5, 0.6, 0.7, 0.8].map(popScale))).toBeGreaterThan(1);
  });

  it('bootLevel starts dark, flashes a little past full, settles at full', () => {
    expect(bootLevel(0)).toBe(0);
    expect(bootLevel(0.35)).toBeGreaterThan(1.2);
    expect(bootLevel(1)).toBeCloseTo(1);
  });

  it('nameplateFlip turns once and swaps the text when the plate faces away', () => {
    const pose = { angle: 0, lift: 0, swapped: false };
    expect(nameplateFlip(0.2, pose).swapped).toBe(false);
    expect(nameplateFlip(0.5, pose).swapped).toBe(true);
    expect(nameplateFlip(1, pose).angle).toBeCloseTo(Math.PI * 2);
    expect(pose.lift).toBeCloseTo(0);
  });
});
