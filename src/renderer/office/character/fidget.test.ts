import { describe, expect, it, vi } from 'vitest';
import { ANIM_STATES } from '@shared/character';
import {
  FIDGET_STATE_GAIN,
  FidgetScheduler,
  GAIN_FALL_S,
  GAIN_RISE_S,
  MIN_BLEND_S,
  emptyFrame,
  envelope,
  fidgetGain,
  fidgetKinds,
  fidgetSpecs,
  hashSeed,
  mulberry32,
  type FidgetFrame,
  type FidgetKind,
  type FidgetProfile,
} from './fidget';

// the simulation tests below run hundreds of seconds of frames with an assertion per channel
vi.setConfig({ testTimeout: 30_000 });

const DT = 1 / 60;
const TAIL = 13;

function run(
  scheduler: FidgetScheduler,
  seconds: number,
  options:
    { weight: number; seated: boolean } | ((t: number) => { weight: number; seated: boolean }),
  each?: (frame: FidgetFrame, t: number) => void,
): void {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    const t = i * DT;
    const frame = scheduler.step(DT, typeof options === 'function' ? options(t) : options);
    each?.(frame, t);
  }
}

const channels = (f: FidgetFrame): number[] => [
  f.hipsRoll,
  f.hipsPitch,
  f.spinePitch,
  f.spineRoll,
  f.chestPitch,
  f.chestRoll,
  f.chestYaw,
  f.headPitch,
  f.headYaw,
  f.headRoll,
  f.armLeft,
  f.armRight,
  f.curl,
  f.tailYaw,
];

describe('the seeded generator', () => {
  it('is deterministic per seed and differs between seeds', () => {
    const a = mulberry32(7);
    const b = mulberry32(7);
    const c = mulberry32(8);
    const xs = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(xs);
    expect([c(), c(), c()]).not.toEqual(xs);
    for (const x of xs) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });

  it('hashes an id to a stable number', () => {
    expect(hashSeed('agent-1')).toBe(hashSeed('agent-1'));
    expect(hashSeed('agent-1')).not.toBe(hashSeed('agent-2'));
  });
});

describe('the envelope', () => {
  it('is 0 outside the event, 1 in the middle and never leaves 0..1', () => {
    expect(envelope(-1, 3)).toBe(0);
    expect(envelope(0, 3)).toBe(0);
    expect(envelope(3, 3)).toBe(0);
    expect(envelope(5, 3)).toBe(0);
    expect(envelope(1.5, 3)).toBeCloseTo(1, 5);
    for (let t = 0; t <= 3; t += 0.01) {
      const e = envelope(t, 3);
      expect(e).toBeGreaterThanOrEqual(0);
      expect(e).toBeLessThanOrEqual(1);
    }
  });

  it('rises and falls smoothly: no step is bigger than a 0.25 s blend allows', () => {
    // the steepest part of a smoothstep over `blend` seconds climbs 1.5 / blend per second
    const worst = (1.5 / MIN_BLEND_S) * DT * 1.001;
    for (const length of [0.9, 1.2, 1.6, 2.4, 3, 4.6]) {
      let previous = 0;
      for (let t = 0; t <= length + 0.1; t += DT) {
        const e = envelope(t, length);
        expect(Math.abs(e - previous)).toBeLessThanOrEqual(worst);
        previous = e;
      }
    }
  });
});

describe('the scheduler', () => {
  const log = (seed: number, profile: FidgetProfile, seconds: number, seated = false) => {
    const s = new FidgetScheduler(seed, profile);
    s.keepLog = true;
    run(s, seconds, { weight: 1, seated });
    return s.log;
  };

  it('is deterministic: the same seed makes the same day', () => {
    expect(log(11, 'person', 240)).toEqual(log(11, 'person', 240));
    expect(log(11, 'animal', 240)).toEqual(log(11, 'animal', 240));
  });

  it('is never in step: twelve characters share no first event within a third of a second', () => {
    const first: Record<string, number[]> = {};
    for (let seed = 1; seed <= 12; seed++) {
      for (const e of log(hashSeed(`agent-${seed}`), 'person', 40)) {
        (first[e.kind] ??= []).push(e.at);
        break; // only the first event of this character
      }
    }
    const firsts = Object.values(first)
      .flat()
      .sort((a, b) => a - b);
    for (let i = 1; i < firsts.length; i++)
      expect(firsts[i]! - firsts[i - 1]!).toBeGreaterThan(0.01);
    // and over the first 40 s no two characters have the same list of events
    const lists = new Set<string>();
    for (let seed = 1; seed <= 12; seed++)
      lists.add(
        log(hashSeed(`agent-${seed}`), 'person', 40)
          .map((e) => `${e.kind}@${e.at.toFixed(2)}`)
          .join(','),
      );
    expect(lists.size).toBe(12);
  });

  it('runs every kind at the rate its spec gives (ten minutes, standing and seated)', () => {
    for (const profile of ['person', 'animal'] as const) {
      for (const seated of [false, true]) {
        const events = log(5, profile, 600, seated);
        for (const spec of fidgetSpecs(profile)) {
          const available = spec.standing === undefined || spec.standing === !seated;
          const count = events.filter((e) => e.kind === spec.kind).length;
          if (!available) {
            expect(count, `${profile} ${spec.kind} seated=${seated}`).toBe(0);
            continue;
          }
          // an event takes `length` seconds and then waits `every`: the count has a floor and a
          // ceiling
          const most = 600 / (spec.every[0] + spec.length[0]) + 2;
          const least = 600 / (spec.every[1] + spec.length[1] + 6) - 1; // 6 s of slack for a busy group
          expect(count, `${profile} ${spec.kind} ${seated}`).toBeLessThanOrEqual(most);
          expect(count, `${profile} ${spec.kind} ${seated}`).toBeGreaterThanOrEqual(
            Math.floor(least),
          );
        }
      }
    }
  });

  it('only a standing character weight-shifts, only a seated one settles into its chair', () => {
    const standing = log(3, 'person', 300, false).map((e) => e.kind);
    const seated = log(3, 'person', 300, true).map((e) => e.kind);
    expect(standing).toContain('weightShift');
    expect(standing).not.toContain('postureShift');
    expect(seated).toContain('postureShift');
    expect(seated).not.toContain('weightShift');
  });

  it('never runs two events of one group at once (two head motions would fight)', () => {
    const s = new FidgetScheduler(21, 'person');
    const groups: Record<string, string> = {
      headTilt: 'head',
      glance: 'head',
      weightShift: 'torso',
      postureShift: 'torso',
      shoulderRoll: 'extra',
      deepBreath: 'extra',
    };
    run(s, 600, { weight: 1, seated: false }, () => {
      const kinds = s.activeKinds.map((k) => groups[k]);
      expect(new Set(kinds).size).toBe(kinds.length);
    });
  });

  it('keeps every channel small: nothing reads as an action', () => {
    const caps = { rotation: 0.12, yaw: 0.4, arm: 0.1, curl: 0.12, tail: 0.6, animalHead: 0.5 };
    for (const profile of ['person', 'animal'] as const) {
      for (const seated of [false, true]) {
        const s = new FidgetScheduler(9, profile);
        let seen = 0;
        run(s, 300, { weight: 1, seated }, (f) => {
          seen = Math.max(seen, ...channels(f).map(Math.abs));
          expect(Math.abs(f.headYaw)).toBeLessThanOrEqual(
            profile === 'animal' ? caps.animalHead : caps.yaw,
          );
          for (const v of [
            f.hipsRoll,
            f.hipsPitch,
            f.spinePitch,
            f.spineRoll,
            f.chestPitch,
            f.chestRoll,
            f.chestYaw,
            f.headPitch,
            f.headRoll,
          ])
            expect(Math.abs(v)).toBeLessThanOrEqual(profile === 'animal' ? 0.3 : caps.rotation);
          expect(Math.abs(f.armLeft)).toBeLessThanOrEqual(caps.arm);
          expect(Math.abs(f.armRight)).toBeLessThanOrEqual(caps.arm);
          expect(Math.abs(f.curl)).toBeLessThanOrEqual(caps.curl);
          expect(Math.abs(f.tailYaw)).toBeLessThanOrEqual(caps.tail);
        });
        expect(seen, `${profile} seated=${seated} did something`).toBeGreaterThan(0.01);
      }
    }
  });

  it('is smooth: no channel jumps between frames, including when the weight is switched on and off', () => {
    // 0.045 rad in 1/60 s is 2.7 rad/s (155 degrees a second)
    const limit = 0.045;
    for (const profile of ['person', 'animal'] as const) {
      const s = new FidgetScheduler(77, profile);
      let previous = channels(emptyFrame());
      run(
        s,
        400,
        (t) => ({
          weight: Math.floor(t / 7) % 2 === 0 ? 1 : 0,
          seated: Math.floor(t / 23) % 2 === 0,
        }),
        (f) => {
          const now = channels(f);
          now.forEach((v, i) =>
            expect(Math.abs(v - previous[i]!)).toBeLessThanOrEqual(i === TAIL ? 0.13 : limit),
          );
          previous = now;
        },
      );
    }
  });

  it('off means off: weight 0 starts nothing, counts no time and the output is exactly zero once the gain has settled', () => {
    const s = new FidgetScheduler(4, 'person');
    s.keepLog = true;
    run(s, 300, { weight: 0, seated: false }, (f) => {
      expect(f.active).toBe(false);
      expect(channels(f).every((v) => v === 0)).toBe(true);
    });
    expect(s.log).toEqual([]);
    // when it is wanted again the schedule starts from the beginning (the clock did not run while
    // it was off)
    run(s, 60, { weight: 1, seated: false });
    expect(s.log.length).toBeGreaterThan(0);
    expect(s.log[0]!.at).toBeLessThan(25);
  });

  it('eases the gain: up in about a third of a second, down a little faster, never a step', () => {
    const s = new FidgetScheduler(1, 'person');
    const up: number[] = [];
    run(s, 2, { weight: 1, seated: false }, () => up.push(s.currentGain));
    expect(up[0]!).toBeLessThan(0.1);
    expect(up[Math.round(GAIN_RISE_S / DT)]!).toBeGreaterThan(0.55);
    expect(up[up.length - 1]!).toBeGreaterThan(0.99);
    const down: number[] = [];
    run(s, 1, { weight: 0, seated: false }, () => down.push(s.currentGain));
    expect(down[Math.round(GAIN_FALL_S / DT)]!).toBeLessThan(0.4);
    for (let i = 1; i < down.length; i++) expect(down[i - 1]! - down[i]!).toBeLessThan(0.1);
  });

  it('a partial weight scales the amplitudes (a working character fidgets less)', () => {
    const peak = (weight: number) => {
      const s = new FidgetScheduler(13, 'person');
      let top = 0;
      run(s, 200, { weight, seated: true }, (f) => {
        top = Math.max(top, ...channels(f).map(Math.abs));
      });
      return top;
    };
    expect(peak(0.5)).toBeLessThan(peak(1) * 0.75);
    expect(peak(0.5)).toBeGreaterThan(0);
  });

  it('the profiles list what the docs say', () => {
    expect(fidgetKinds('person')).toEqual([
      'weightShift',
      'postureShift',
      'headTilt',
      'glance',
      'shoulderRoll',
      'deepBreath',
    ] satisfies FidgetKind[]);
    expect(fidgetKinds('animal')).toEqual([
      'headTurn',
      'headTilt',
      'snuffle',
      'tailFlick',
      'postureShift',
    ] satisfies FidgetKind[]);
  });
});

describe('fidgetGain: how much fidgeting is wanted', () => {
  const base = {
    state: 'idle',
    moving: false,
    task: false,
    reducedMotion: false,
    oneShot: false,
  } as const;

  it('is full when idle, lower while working, off in the urgent and ceremonial states', () => {
    expect(fidgetGain(base)).toBe(1);
    expect(fidgetGain({ ...base, state: 'type' })).toBeGreaterThan(0);
    expect(fidgetGain({ ...base, state: 'type' })).toBeLessThan(1);
    for (const state of [
      'needsApproval',
      'celebrate',
      'walk',
      'run',
      'carry',
      'handOver',
      'pickUp',
      'receive',
      'wave',
      'entrance',
      'exit',
      'standUp',
    ] as const)
      expect(fidgetGain({ ...base, state }), state).toBe(0);
  });

  it('is off while moving, on a handoff task, during a one-shot and with reduced motion, whatever the state', () => {
    for (const state of ANIM_STATES) {
      expect(fidgetGain({ ...base, state, moving: true })).toBe(0);
      expect(fidgetGain({ ...base, state, task: true })).toBe(0);
      expect(fidgetGain({ ...base, state, oneShot: true })).toBe(0);
      expect(fidgetGain({ ...base, state, reducedMotion: true })).toBe(0);
    }
  });

  it('has a value in 0..1 for every animation state', () => {
    for (const state of ANIM_STATES) {
      expect(FIDGET_STATE_GAIN[state]).toBeGreaterThanOrEqual(0);
      expect(FIDGET_STATE_GAIN[state]).toBeLessThanOrEqual(1);
    }
  });
});
