import { describe, expect, it } from 'vitest';
import {
  COFFEE,
  GLOBE,
  PROP_HINTS,
  PROP_KINDS,
  PROP_LABELS,
  RUSTLE,
  WHIRL,
  coffeeAnimating,
  coffeeHint,
  coffeeIdle,
  coffeePoke,
  coffeeStep,
  decay,
  globeKick,
  globeSettled,
  hoverText,
  lampFollow,
  lampTarget,
  lampToggle,
  lampsExpire,
  mugFill,
  rustleAngle,
  rustleKick,
  steamAmount,
  whirlOffset,
} from './propModel';

describe('the props', () => {
  it('names each one and says what a click does, in a few words', () => {
    for (const kind of PROP_KINDS) {
      expect(PROP_LABELS[kind].length, kind).toBeGreaterThan(2);
      expect(PROP_HINTS[kind].split(' ').length, kind).toBeLessThanOrEqual(6);
      expect(hoverText(kind)).toContain(PROP_LABELS[kind]);
    }
    expect(hoverText('coffee', 'Brewing…')).toBe('Coffee machine · Brewing…');
  });

  it('decays smoothly and the same at any frame rate', () => {
    let a = 1;
    for (let i = 0; i < 60; i++) a = decay(a, 1 / 60, 2);
    let b = 1;
    for (let i = 0; i < 30; i++) b = decay(b, 1 / 30, 2);
    expect(a).toBeCloseTo(b, 6);
    expect(a).toBeCloseTo(Math.exp(-2), 3);
    expect(decay(0.00001, 1, 2)).toBe(0);
    expect(decay(1, -5, 2)).toBe(1);
  });
});

describe('the globe', () => {
  it('speeds up with each click, never past its limit, and settles by itself', () => {
    let extra = 0;
    extra = globeKick(extra);
    expect(extra).toBe(GLOBE.kick);
    for (let i = 0; i < 10; i++) extra = globeKick(extra);
    expect(extra).toBe(GLOBE.max);
    let seconds = 0;
    while (!globeSettled(extra) && seconds < 60) {
      extra = decay(extra, 1 / 60, GLOBE.friction);
      seconds += 1 / 60;
    }
    expect(globeSettled(extra)).toBe(true);
    expect(seconds).toBeLessThan(8);
  });
});

describe('a plant', () => {
  it('rustles harder with a second shake, never past 1, and stills by itself', () => {
    expect(rustleKick(0)).toBe(RUSTLE.kick);
    expect(rustleKick(0.5)).toBe(1);
    expect(rustleAngle(0, 0.1)).toBe(0);
    let peak = 0;
    for (let i = 0; i < 100; i++) peak = Math.max(peak, Math.abs(rustleAngle(1, i / 100)));
    expect(peak).toBeLessThanOrEqual(RUSTLE.angle + 1e-9);
    expect(peak).toBeGreaterThan(RUSTLE.angle * 0.9);
    let a = 1;
    for (let i = 0; i < 60 * 4; i++) a = decay(a, 1 / 60, RUSTLE.rate);
    expect(a).toBeLessThan(0.01);
  });
});

describe('the coffee machine', () => {
  it('brews on a click, then has a mug ready, and a second click takes it', () => {
    let s = coffeeIdle();
    const first = coffeePoke(s);
    expect(first.event).toBe('brew');
    s = first.state;
    expect(s.phase).toBe('brewing');
    // a click while it brews is only noticed
    expect(coffeePoke(s).event).toBe('busy');
    expect(coffeePoke(s).state).toBe(s);
    s = coffeeStep(s, COFFEE.brew + 0.01);
    expect(s.phase).toBe('ready');
    const second = coffeePoke(s);
    expect(second.event).toBe('grab');
    expect(second.state.phase).toBe('idle');
  });

  it('leaves a ready mug for a while and then puts it away on its own', () => {
    let s = coffeeStep(coffeePoke(coffeeIdle()).state, COFFEE.brew + 0.1);
    expect(s.phase).toBe('ready');
    s = coffeeStep(s, COFFEE.ready - 1);
    expect(s.phase).toBe('ready');
    s = coffeeStep(s, 1.5);
    expect(s.phase).toBe('idle');
    expect(coffeeStep(coffeeIdle(), 100)).toEqual(coffeeIdle());
  });

  it('steams while it brews, fills the mug as it goes, and is still when idle', () => {
    expect(steamAmount(coffeeIdle())).toBe(0);
    expect(mugFill(coffeeIdle())).toBe(0);
    const brewing = (t: number) => ({ phase: 'brewing' as const, t });
    expect(steamAmount(brewing(0))).toBeGreaterThan(0);
    expect(steamAmount(brewing(2))).toBeGreaterThan(steamAmount(brewing(0)));
    expect(mugFill(brewing(0.3))).toBe(0);
    expect(mugFill(brewing(COFFEE.brew))).toBe(1);
    expect(mugFill({ phase: 'ready', t: 5 })).toBe(1);
    for (const t of [0, 1, 2, 3]) expect(steamAmount(brewing(t))).toBeLessThanOrEqual(1);
  });

  it('says on the chip what a click would do now', () => {
    expect(coffeeHint(coffeeIdle())).toBe(PROP_HINTS.coffee);
    expect(coffeeHint({ phase: 'brewing', t: 1 })).toMatch(/Brewing/);
    expect(coffeeHint({ phase: 'ready', t: 1 })).toMatch(/ready/);
  });

  it('asks for frames only while there is something to see', () => {
    expect(coffeeAnimating(coffeeIdle())).toBe(false);
    expect(coffeeAnimating({ phase: 'brewing', t: 1 })).toBe(true);
    expect(coffeeAnimating({ phase: 'ready', t: 0.5 })).toBe(true);
    // a ready mug ends up a still life: its thread of steam is faint, no longer worth frames
    expect(coffeeAnimating({ phase: 'ready', t: 25 })).toBe(false);
  });
});

describe('the wall clock', () => {
  it('whirls the minute hand round several times and lands on the real time', () => {
    expect(whirlOffset(0)).toBe(0);
    expect(whirlOffset(WHIRL.seconds)).toBe(0);
    expect(whirlOffset(WHIRL.seconds + 5)).toBe(0);
    let last = 0;
    for (let t = 0; t < WHIRL.seconds - 0.05; t += 0.05) {
      const o = whirlOffset(t);
      expect(o).toBeGreaterThanOrEqual(last);
      last = o;
    }
    expect(last).toBeGreaterThan(Math.PI * 2 * (WHIRL.turns - 1));
    // just before the end it is nearly a whole number of turns, so the snap to the real time is not
    // seen
    expect(Math.PI * 2 * WHIRL.turns - whirlOffset(WHIRL.seconds - 0.001)).toBeLessThan(0.05);
  });
});

describe('the lamps', () => {
  it('flip what they look like now, and go back to the schedule when the time of day changes', () => {
    expect(lampToggle(1)).toBe('off');
    expect(lampToggle(0)).toBe('on');
    expect(lampToggle(0.6)).toBe('off');
    expect(lampToggle(0.4)).toBe('on');
    expect(lampTarget('on', 0)).toBe(1);
    expect(lampTarget('off', 1)).toBe(0);
    expect(lampTarget(null, 0.7)).toBe(0.7);
    expect(lampsExpire(null, 'night')).toBe(false);
    expect(lampsExpire('day', 'day')).toBe(false);
    expect(lampsExpire('day', 'golden')).toBe(true);
  });

  it('fade in about half a second, and at once with reduced motion', () => {
    let shown = 0;
    for (let i = 0; i < 30; i++) shown = lampFollow(shown, 1, 1 / 60, false);
    expect(shown).toBeGreaterThan(0.9);
    expect(shown).toBeLessThan(1);
    expect(lampFollow(0, 1, 1 / 60, true)).toBe(1);
    expect(lampFollow(0.9995, 1, 0.01, false)).toBe(1);
  });
});
