// Ember's keyframes, as a pure function of the brain's state and the seconds spent in it

import { EMBER_TIMES, type EmberState } from './emberBrain';
import { REST_KNOBS, type EmberKnobs } from './emberPose';

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
export const smooth = (a: number, b: number, t: number): number => {
  const k = clamp01((t - a) / (b - a));
  return k * k * (3 - 2 * k);
};

export interface AnimInput {
  t: number;
  clock: number;
  /** where the legs are in the stride, advanced by the host with the distance trotted */
  gaitPhase: number;
  steer?: number;
}

// the knobs a state asks for `t` seconds in.
export function knobsFor(state: EmberState, input: AnimInput): EmberKnobs {
  const { t, clock, gaitPhase } = input;
  const k: EmberKnobs = { ...REST_KNOBS, gaitPhase, wagPhase: clock * 6.5 };
  switch (state) {
    case 'napping':
      k.curl = 1;
      k.eyes = 0;
      k.wag = 0;
      k.breath = Math.sin(clock * 1.5);
      break;
    case 'waking': {
      k.curl = 1 - smooth(0, 0.8, t);
      k.eyes = smooth(0.15, 0.6, t);
      // a long play-bow stretch once he is up, then he stands for a moment
      k.stretch = smooth(0.7, 1.05, t) * (1 - smooth(1.25, EMBER_TIMES.waking, t));
      k.lookUp = k.stretch * 0.6;
      k.wag = 0.1 + 0.25 * smooth(1.0, 1.5, t);
      k.breath = Math.sin(clock * 2);
      break;
    }
    case 'down':
    case 'up': {
      const u = clamp01(t / (state === 'down' ? EMBER_TIMES.down : EMBER_TIMES.up));
      k.air = Math.sin(Math.PI * u) ** 0.7;
      k.lean = state === 'down' ? -0.6 + 1.5 * u : -0.75 + 1.35 * u;
      k.wag = 0.3;
      break;
    }
    case 'trot':
      k.gait = 1;
      k.wag = 0.55;
      k.wagPhase = clock * 9;
      k.look = Math.max(-1, Math.min(1, input.steer ?? 0)) * 0.35;
      break;
    case 'settle': {
      k.sit = smooth(0.5, 1.3, t);
      // after sitting down he watches: slowly looks to one side and the other, a little up at the
      // busy agent
      k.look = Math.sin(t * 0.85) * 0.75 * smooth(1.2, 2, t);
      k.lookUp = 0.18 * k.sit;
      k.wag = 0.35;
      k.breath = Math.sin(clock * 2);
      break;
    }
    case 'curl': {
      k.curl = smooth(0.1, 1.5, t);
      k.sit = 1 - smooth(0, 0.5, t);
      k.eyes = 1 - smooth(1.0, 1.6, t);
      k.wag = 0.2 * (1 - k.curl);
      k.breath = Math.sin(clock * 1.6) * k.curl;
      break;
    }
  }
  return k;
}

export function hopArc(u: number, peak: number): number {
  const v = clamp01(u);
  return Math.sin(Math.PI * v) * peak;
}
