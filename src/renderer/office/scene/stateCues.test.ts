import { describe, expect, it } from 'vitest';
import { VISUAL_STATES, type VisualState } from '@shared/agent';
import {
  DOT_STEP_S,
  LAMP_LIT_DAY,
  LAMP_REST_NIGHT,
  NEAR_OFF_PX,
  NEAR_ON_PX,
  PROP_EASE_S,
  PULSE_PERIOD_S,
  SWEEP_PERIOD_S,
  cardGain,
  cueFor,
  displayPixels,
  dotLit,
  isNear,
  lampLevel,
  moves,
  propAmount,
  pulse01,
  pulses,
  sweep01,
  toneOf,
  triangle,
  type CueScreen,
} from './stateCues';

const cues = VISUAL_STATES.map((v) => [v, cueFor(v, null)] as const);

describe('cueFor: the state the data says, nothing else', () => {
  it('gives every visual state its own card, and no two states share one', () => {
    const screens = cues.map(([, c]) => c.screen);
    expect(screens).not.toContain('none');
    expect(new Set(screens).size).toBe(VISUAL_STATES.length);
  });

  it('maps each state to the card a person would expect', () => {
    const expected: Record<VisualState, CueScreen> = {
      idle: 'sleep',
      thinking: 'thinking',
      reading: 'reading',
      editing: 'code',
      running: 'terminal',
      web: 'web',
      needs_approval: 'prompt',
      error: 'error',
      blocked: 'blocked',
      done: 'check',
      subagent: 'helpers',
    };
    for (const [visual, cue] of cues) expect(cue.screen).toBe(expected[visual]);
  });

  it('shows the neutral desk when the state is not known', () => {
    expect(cueFor(null, null)).toEqual({
      screen: 'none',
      motion: 'none',
      lamp: 'ambient',
      tone: 'terminal',
      prop: 'none',
    });
  });

  it('does not let an off-track alert change what the state says', () => {
    for (const visual of VISUAL_STATES) {
      const calm = cueFor(visual, null);
      const off = cueFor(visual, 'failing');
      expect({ ...off, prop: 'none' }).toEqual(calm);
      expect(off.prop).toBe('cone');
    }
  });

  it('puts the off-track prop on every kind of alert, and only then', () => {
    for (const kind of ['failing', 'circles', 'stalled', 'tokens'] as const)
      expect(cueFor('running', kind).prop).toBe('cone');
    expect(cueFor('running', null).prop).toBe('none');
    expect(cueFor(null, 'stalled').prop).toBe('cone');
  });
});

describe('only "needs the owner" may draw the eye', () => {
  it('is the only state whose card or lamp pulses', () => {
    for (const [visual, cue] of cues) expect(pulses(cue)).toBe(visual === 'needs_approval');
  });

  it('keeps an off-track agent from pulsing: the prop is still', () => {
    for (const visual of VISUAL_STATES) {
      const base = pulses(cueFor(visual, null));
      expect(pulses(cueFor(visual, 'circles'))).toBe(base);
    }
  });

  it('moves only the cards that are meant to move, and slowly', () => {
    const moving = cues.filter(([, c]) => moves(c)).map(([v]) => v);
    expect(moving.sort()).toEqual(
      ['editing', 'idle', 'needs_approval', 'running', 'thinking'].sort(),
    );
    // the slow things really are slow
    expect(PULSE_PERIOD_S).toBeGreaterThanOrEqual(3);
    expect(SWEEP_PERIOD_S).toBeGreaterThanOrEqual(2);
    expect(DOT_STEP_S).toBeGreaterThanOrEqual(0.5);
  });
});

describe('the lamp', () => {
  it('follows the room unchanged while nothing is known', () => {
    for (const a of [0, 0.3, 1])
      expect(lampLevel('ambient', a, 5, false)).toEqual({ level: a, amber: false });
  });

  it('is lit while the agent works, by day and at night', () => {
    expect(lampLevel('lit', 0, 0, false).level).toBe(LAMP_LIT_DAY);
    expect(lampLevel('lit', 1, 0, false).level).toBe(1);
    expect(lampLevel('lit', 0.5, 0, false).level).toBeGreaterThan(LAMP_LIT_DAY);
  });

  it('is off by day and dimmed at night while the agent rests', () => {
    expect(lampLevel('rest', 0, 0, false).level).toBe(0);
    expect(lampLevel('rest', 1, 0, false).level).toBeCloseTo(LAMP_REST_NIGHT);
    expect(lampLevel('rest', 1, 0, false).level).toBeLessThan(lampLevel('lit', 1, 0, false).level);
  });

  it('breathes amber, slowly, only for "needs you"', () => {
    const levels = Array.from({ length: 40 }, (_, i) =>
      lampLevel('attention', 0, (i / 40) * PULSE_PERIOD_S, false),
    );
    expect(levels.every((l) => l.amber)).toBe(true);
    expect(Math.min(...levels.map((l) => l.level))).toBeGreaterThanOrEqual(0.5 - 1e-9);
    expect(Math.max(...levels.map((l) => l.level))).toBeLessThanOrEqual(1);
    expect(
      Math.max(...levels.map((l) => l.level)) - Math.min(...levels.map((l) => l.level)),
    ).toBeGreaterThan(0.4);
    for (const mode of ['ambient', 'lit', 'rest'] as const) {
      const a = lampLevel(mode, 0.6, 0.3, false).level;
      const b = lampLevel(mode, 0.6, 1.9, false).level;
      expect(a).toBe(b); // time never changes them
    }
  });

  it('holds steady under reduced motion', () => {
    const a = lampLevel('attention', 0, 0.2, true);
    const b = lampLevel('attention', 0, 1.7, true);
    expect(a).toEqual(b);
    expect(a.amber).toBe(true);
  });

  it('never leaves the 0..1 range, whatever the room says', () => {
    for (const mode of ['ambient', 'lit', 'rest', 'attention'] as const)
      for (const ambient of [-3, 0, 0.5, 1, 7]) {
        const { level } = lampLevel(mode, ambient, 1.1, false);
        expect(level).toBeGreaterThanOrEqual(0);
        expect(level).toBeLessThanOrEqual(1);
      }
  });
});

describe('the slow motion', () => {
  it('pulse01 is a smooth breath between 0 and 1 once per period', () => {
    expect(pulse01(0)).toBeCloseTo(0);
    expect(pulse01(PULSE_PERIOD_S / 2)).toBeCloseTo(1);
    expect(pulse01(PULSE_PERIOD_S)).toBeCloseTo(0);
  });

  it('sweep01 runs 0 to 1 and starts over', () => {
    expect(sweep01(0)).toBe(0);
    expect(sweep01(SWEEP_PERIOD_S / 2)).toBeCloseTo(0.5);
    expect(sweep01(SWEEP_PERIOD_S * 3 + 0.01)).toBeLessThan(0.05);
    expect(sweep01(-0.1)).toBeGreaterThan(0.9);
  });

  it('dotLit steps through the three dots in turn', () => {
    expect([0, 1, 2, 3].map((i) => dotLit(i * DOT_STEP_S + 0.01))).toEqual([0, 1, 2, 0]);
    expect(dotLit(-5)).toBe(0);
  });

  it('triangle wave stays inside -1..1', () => {
    for (let x = -5; x < 5; x += 0.37) {
      expect(triangle(x)).toBeGreaterThanOrEqual(-1 - 1e-9);
      expect(triangle(x)).toBeLessThanOrEqual(1 + 1e-9);
    }
  });

  it('only the prompt card breathes; it is still under reduced motion', () => {
    expect(cardGain('prompt', 0, false)).not.toBe(cardGain('prompt', PULSE_PERIOD_S / 2, false));
    expect(cardGain('prompt', 0, true)).toBe(cardGain('prompt', PULSE_PERIOD_S / 2, true));
    for (const screen of ['code', 'terminal', 'check', 'error', 'sleep'] as const)
      expect(cardGain(screen, 0, false)).toBe(cardGain(screen, 1.7, false));
  });

  it('keeps the sleeping screen dimmer than every working one', () => {
    for (const screen of ['code', 'thinking', 'terminal', 'prompt', 'check', 'error'] as const)
      expect(cardGain('sleep', 0, true)).toBeLessThan(cardGain(screen, 0, true));
  });
});

describe('card or text, by how close the camera is', () => {
  it('shows the card from afar and the output text up close, with a gap so it does not flicker', () => {
    expect(isNear(false, 40)).toBe(false);
    expect(isNear(false, NEAR_ON_PX)).toBe(true);
    expect(isNear(true, NEAR_ON_PX - 1)).toBe(true); // already near: stays near a little longer
    expect(isNear(true, NEAR_OFF_PX - 1)).toBe(false);
    expect(NEAR_OFF_PX).toBeLessThan(NEAR_ON_PX);
  });

  it('measures the display in pixels from the camera scale', () => {
    expect(displayPixels(0, 0.33)).toBe(0);
    expect(displayPixels(300, 0.33)).toBeGreaterThan(displayPixels(150, 0.33));
  });

  it('reads the output on blue for editing, red for a failure and green otherwise', () => {
    expect(toneOf('code')).toBe('code');
    expect(toneOf('error')).toBe('error');
    for (const screen of ['terminal', 'thinking', 'check', 'sleep', 'none'] as const)
      expect(toneOf(screen)).toBe('terminal');
  });
});

describe('the off-track prop', () => {
  it('eases in and out in about half a second and lands exactly', () => {
    let a = 0;
    let t = 0;
    while (a < 1 && t < 5) {
      a = propAmount(a, true, 1 / 60);
      t += 1 / 60;
    }
    expect(a).toBe(1);
    expect(t).toBeLessThan(PROP_EASE_S + 0.1);
    while (a > 0 && t < 10) {
      a = propAmount(a, false, 1 / 60);
      t += 1 / 60;
    }
    expect(a).toBe(0);
  });

  it('ignores a negative step', () => {
    expect(propAmount(0.5, true, -1)).toBe(0.5);
  });
});
