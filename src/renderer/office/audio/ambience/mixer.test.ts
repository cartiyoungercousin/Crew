import { describe, expect, it } from 'vitest';
import type { AmbientSource } from './ambientSources';
import {
  ACTIVE_OFF,
  ACTIVE_ON,
  AMBIENT_KINDS,
  AmbientMixer,
  BED_KINDS,
  BED_TRIM_DB,
  FALLBACK_LEVEL,
  FALL_TC,
  LEVEL_EXPONENT,
  RISE_TC,
  TOTAL_POWER_CAP,
  ambienceAllowed,
  birdActivity,
  computeTargets,
  glide,
  levelToGain,
  nightness,
  normalizeHour,
  type MixerInput,
} from './mixer';

const src = (kind: AmbientSource['kind'], level = 1, pan = 0): AmbientSource => ({
  kind,
  level,
  pan,
});
const input = (sources: AmbientSource[], over: Partial<MixerInput> = {}): MixerInput => ({
  sources,
  hour: 13,
  allowed: true,
  fallback: false,
  ...over,
});
const linear = (db: number) => Math.pow(10, db / 20);

describe('time of day', () => {
  it('wraps and survives garbage', () => {
    expect(normalizeHour(25.5)).toBeCloseTo(1.5);
    expect(normalizeHour(-1)).toBeCloseTo(23);
    expect(normalizeHour(Number.NaN)).toBe(12);
  });

  it('is night in the small hours and evening, day at noon, with a gradual dusk and dawn', () => {
    expect(nightness(13)).toBe(0);
    expect(nightness(2)).toBe(1);
    expect(nightness(22)).toBe(1);
    expect(nightness(19.5)).toBeGreaterThan(0.2);
    expect(nightness(19.5)).toBeLessThan(0.8);
    expect(nightness(5.75)).toBeGreaterThan(0.2);
    expect(nightness(5.75)).toBeLessThan(0.8);
    expect(nightness(7)).toBe(0);
  });

  it('has birds from the dawn chorus to the evening and none in the dark', () => {
    expect(birdActivity(2)).toBe(0);
    expect(birdActivity(23)).toBe(0);
    expect(birdActivity(21)).toBe(0);
    expect(birdActivity(7.5)).toBe(1);
    expect(birdActivity(13)).toBeLessThan(birdActivity(7.5));
    expect(birdActivity(13)).toBeGreaterThan(0.5);
    expect(birdActivity(17.5)).toBeGreaterThan(birdActivity(13));
    expect(birdActivity(5)).toBeGreaterThan(0);
    expect(birdActivity(5)).toBeLessThan(0.5);
  });

  it('crickets and birds do not both peak: at midday and at midnight one of them is silent', () => {
    expect(birdActivity(13) * nightness(13)).toBe(0);
    expect(birdActivity(1) * nightness(1)).toBe(0);
    expect(nightness(13)).toBe(0);
    expect(birdActivity(1)).toBe(0);
  });
});

describe('sources to targets', () => {
  it('plays only what is published and silences the rest', () => {
    const t = computeTargets(input([src('waterfall', 1, -0.4)]));
    expect(t.waterfall.gain).toBeCloseTo(linear(BED_TRIM_DB.waterfall), 5);
    expect(t.waterfall.pan).toBeCloseTo(-0.4);
    for (const kind of BED_KINDS) if (kind !== 'waterfall') expect(t[kind].gain).toBe(0);
  });

  it('turns presence into a gentle amplitude curve (half in view is clearly quieter)', () => {
    expect(levelToGain(0)).toBe(0);
    expect(levelToGain(1)).toBe(1);
    expect(levelToGain(0.5)).toBeCloseTo(Math.pow(0.5, LEVEL_EXPONENT), 6);
    expect(levelToGain(0.5)).toBeLessThan(0.45);
    expect(levelToGain(5)).toBe(1);
    expect(levelToGain(-2)).toBe(0);
  });

  it('applies each bed trim', () => {
    const t = computeTargets(input([src('city', 1), src('stream', 0.5)]));
    expect(t.city.gain).toBeCloseTo(linear(BED_TRIM_DB.city), 5);
    expect(t.stream.gain).toBeCloseTo(levelToGain(0.5) * linear(BED_TRIM_DB.stream), 5);
  });

  it('merges several sources of one kind: louder, never double, the pan weighted by presence', () => {
    const one = computeTargets(input([src('stream', 0.6, -1)]));
    const two = computeTargets(input([src('stream', 0.6, -1), src('stream', 0.6, 1)]));
    expect(two.stream.level).toBeCloseTo(1 - 0.4 * 0.4, 6);
    expect(two.stream.level).toBeGreaterThan(one.stream.level);
    expect(two.stream.level).toBeLessThan(2 * 0.6);
    expect(two.stream.pan).toBeCloseTo(0, 6);
    const lopsided = computeTargets(input([src('stream', 0.9, 1), src('stream', 0.3, -1)]));
    expect(lopsided.stream.pan).toBeCloseTo(0.5, 6);
  });

  it('clamps pan and presence from a careless producer', () => {
    const t = computeTargets(
      input([src('wind', 7, -9), { kind: 'fire', level: Number.NaN, pan: Number.NaN }]),
    );
    expect(t.wind.level).toBe(1);
    expect(t.wind.pan).toBe(-1);
    expect(t.fire.gain).toBe(0);
  });

  it('returns silence for everything when the layer is not allowed', () => {
    const t = computeTargets(
      input([src('waterfall'), src('birds')], { allowed: false, fallback: true }),
    );
    for (const kind of BED_KINDS) expect(t[kind]).toEqual({ level: 0, gain: 0, pan: 0 });
  });

  it('holds a crowded scene to the power cap', () => {
    const everything = AMBIENT_KINDS.map((k) => src(k, 1));
    const t = computeTargets(input(everything, { hour: 7 }));
    let power = 0;
    for (const kind of BED_KINDS) power += t[kind].gain ** 2;
    expect(power).toBeLessThanOrEqual(TOTAL_POWER_CAP + 1e-9);
    // a single bed is not touched by the cap
    const alone = computeTargets(input([src('waterfall')]));
    expect(alone.waterfall.gain).toBeCloseTo(linear(BED_TRIM_DB.waterfall), 6);
  });

  it('sits the far-off water well behind everything: the waterfall and the stream are trimmed 5 to 8 dB down', () => {
    // the user: "the waterfall noise is a bit too loud/crunchy"
    for (const kind of ['waterfall', 'stream'] as const) {
      expect(BED_TRIM_DB[kind]).toBeLessThanOrEqual(-5);
      expect(BED_TRIM_DB[kind]).toBeGreaterThanOrEqual(-8);
    }
    // ... and no other bed is quieter than the waterfall by trim except the ones that are meant to
    // be barely there
    const quieter = BED_KINDS.filter((k) => BED_TRIM_DB[k] < BED_TRIM_DB.waterfall);
    expect(quieter.sort()).toEqual(['room']);
  });

  it("the home view (the islet's waterfall and stream, a breeze, a thin flock) is at least 5 dB under what it was", () => {
    // what the backdrop publishes most of the time (islet.ts isletSounds
    const home = [
      src('waterfall', 0.86, 0.8),
      src('stream', 0.5, 0.75),
      src('wind', 0.14),
      src('birds', 0.35, 0.2),
    ];
    const now = computeTargets(input(home, { hour: 14 }));
    // the same scene with the trims before the soft-water pass (waterfall 0 dB, stream -1 dB)
    const old = { waterfall: levelToGain(0.86), stream: levelToGain(0.5) * linear(-1) };
    const water = Math.sqrt(now.waterfall.gain ** 2 + now.stream.gain ** 2);
    const oldWater = Math.sqrt(old.waterfall ** 2 + old.stream ** 2);
    expect(20 * Math.log10(water / oldWater)).toBeLessThan(-5);
    expect(20 * Math.log10(water / oldWater)).toBeGreaterThan(-8);
  });
});

describe('the weather and the clock shape life', () => {
  it('has birds by day and none at night, whatever is published', () => {
    const day = computeTargets(input([src('birds')], { hour: 8 }));
    const night = computeTargets(input([src('birds')], { hour: 23 }));
    expect(day.birds.gain).toBeGreaterThan(0.9);
    expect(night.birds.gain).toBe(0);
  });

  it('has crickets at night and none by day', () => {
    const night = computeTargets(input([src('night-insects')], { hour: 23 }));
    const day = computeTargets(input([src('night-insects')], { hour: 12 }));
    expect(night['night-insects'].gain).toBeGreaterThan(0.5);
    expect(day['night-insects'].gain).toBe(0);
  });

  it('hushes birds and crickets in rain and a little in strong wind', () => {
    const dry = computeTargets(input([src('birds')], { hour: 8 }));
    const wet = computeTargets(input([src('birds'), src('rain', 1)], { hour: 8 }));
    const windy = computeTargets(input([src('birds'), src('wind', 1)], { hour: 8 }));
    expect(wet.birds.level).toBeLessThan(0.2 * dry.birds.level);
    expect(windy.birds.level).toBeLessThan(dry.birds.level);
    expect(windy.birds.level).toBeGreaterThan(0.6 * dry.birds.level);
    const nightDry = computeTargets(input([src('night-insects')], { hour: 23 }));
    const nightWet = computeTargets(input([src('night-insects'), src('rain', 0.8)], { hour: 23 }));
    expect(nightWet['night-insects'].level).toBeLessThan(0.5 * nightDry['night-insects'].level);
  });

  it('lowers the distant city at night', () => {
    const day = computeTargets(input([src('city')], { hour: 12 }));
    const night = computeTargets(input([src('city')], { hour: 1 }));
    expect(night.city.gain).toBeLessThan(day.city.gain);
    expect(night.city.gain).toBeGreaterThan(0.5 * day.city.gain);
  });

  it('dusk is a slow handover: both are present for a while', () => {
    const dusk = computeTargets(input([src('birds'), src('night-insects')], { hour: 19.5 }));
    expect(dusk.birds.level).toBeGreaterThan(0);
    expect(dusk['night-insects'].level).toBeGreaterThan(0);
  });
});

describe('the fallback', () => {
  it('is a soft room tone and occasional birds by day when nothing is published', () => {
    const t = computeTargets(input([], { hour: 9, fallback: true }));
    expect(t.room.level).toBeCloseTo(FALLBACK_LEVEL.room, 6);
    expect(t.room.gain).toBeGreaterThan(0);
    expect(t.birds.level).toBeCloseTo(FALLBACK_LEVEL.birds * birdActivity(9), 6);
    expect(t.birds.gain).toBeGreaterThan(0);
    expect(t['night-insects'].gain).toBe(0);
    for (const kind of BED_KINDS) {
      if (kind !== 'room' && kind !== 'birds') expect(t[kind].gain).toBe(0);
    }
  });

  it('is the room tone and a few crickets at night', () => {
    const t = computeTargets(input([], { hour: 0.5, fallback: true }));
    expect(t.room.gain).toBeGreaterThan(0);
    expect(t.birds.gain).toBe(0);
    expect(t['night-insects'].level).toBeCloseTo(FALLBACK_LEVEL.insects, 6);
  });

  it("keeps the owner's birds even when a theme has only water: they sit under the stream by day", () => {
    const t = computeTargets(input([src('stream', 1)], { hour: 10, fallback: true }));
    expect(t.birds.level).toBeGreaterThan(0.2);
    expect(t.stream.gain).toBeGreaterThan(0.8 * linear(BED_TRIM_DB.stream));
  });

  it("lets the scene's own birds and crickets replace the companions", () => {
    const own = computeTargets(
      input([src('birds', 0.9), src('night-insects', 0.9)], { hour: 7.5, fallback: true }),
    );
    expect(own.birds.level).toBeCloseTo(0.9, 6); // 7.5 h is full chorus
    expect(own['night-insects'].gain).toBe(0); // no crickets in the morning, published or not
  });

  it('fades the room tone out as real beds arrive, and never plays it for a loud scene', () => {
    const quiet = computeTargets(input([src('wind', 0.1)], { hour: 12, fallback: true }));
    const loud = computeTargets(input([src('waterfall', 1)], { hour: 12, fallback: true }));
    expect(quiet.room.level).toBeGreaterThan(0.5 * FALLBACK_LEVEL.room);
    expect(loud.room.level).toBe(0);
  });

  it('is off without the flag: nothing published is silence', () => {
    const t = computeTargets(input([], { hour: 9, fallback: false }));
    for (const kind of BED_KINDS) expect(t[kind].gain).toBe(0);
  });

  it('keeps the whole fallback very quiet next to a real bed', () => {
    const t = computeTargets(input([], { hour: 9, fallback: true }));
    const room = t.room.gain;
    expect(room).toBeLessThan(0.3); // about 10 dB under one full bed
    expect(t.birds.gain).toBeLessThan(0.6);
  });
});

describe('smoothing', () => {
  it('glides one-pole style and leaves a zero step alone', () => {
    expect(glide(0, 1, 0, 2)).toBe(0);
    expect(glide(0, 1, 2, 2)).toBeCloseTo(1 - Math.exp(-1), 6);
    expect(glide(1, 0, 100, 2)).toBeCloseTo(0, 6);
  });

  it('brings a bed in over seconds, not frames', () => {
    const mixer = new AmbientMixer();
    const frame0 = mixer.step(input([src('waterfall')]), 0.2);
    expect(frame0.waterfall.gain).toBeGreaterThan(0);
    expect(frame0.waterfall.gain).toBeLessThan(0.2);
    expect(frame0.waterfall.active).toBe(true);
    let f = frame0;
    let seconds = 0.2;
    while (f.waterfall.gain < 0.9 * linear(BED_TRIM_DB.waterfall) && seconds < 30) {
      f = mixer.step(input([src('waterfall')]), 0.2);
      seconds += 0.2;
    }
    expect(seconds).toBeGreaterThan(2.5 * RISE_TC * 0.8);
    expect(seconds).toBeLessThan(30);
  });

  it('is smooth: no step between frames is large', () => {
    const mixer = new AmbientMixer();
    let last = 0;
    let biggest = 0;
    for (let i = 0; i < 100; i++) {
      const f = mixer.step(input([src('stream')]), 0.2);
      biggest = Math.max(biggest, Math.abs(f.stream.gain - last));
      last = f.stream.gain;
    }
    expect(biggest).toBeLessThan(0.1);
  });

  it('goes out slower than it comes in, and ends inactive at exactly zero', () => {
    const rise = new AmbientMixer();
    const fall = new AmbientMixer();
    for (let i = 0; i < 100; i++) fall.step(input([src('fire')]), 0.2);
    const upOne = rise.step(input([src('fire')]), 1).fire.gain / linear(BED_TRIM_DB.fire);
    const downOne = 1 - fall.step(input([]), 1).fire.gain / linear(BED_TRIM_DB.fire);
    expect(upOne).toBeGreaterThan(downOne);
    expect(FALL_TC).toBeGreaterThan(RISE_TC);
    let f = fall.snapshot();
    for (let i = 0; i < 200 && f.fire.active; i++) f = fall.step(input([]), 0.2);
    expect(f.fire.active).toBe(false);
    expect(f.fire.gain).toBe(0);
    expect(fall.anyActive).toBe(false);
  });

  it('crossfades: while one bed fades out the other fades in, and the total never dips to nothing in between', () => {
    const mixer = new AmbientMixer();
    for (let i = 0; i < 150; i++) mixer.step(input([src('stream')]), 0.2);
    let minTotalPower = Infinity;
    let f = mixer.snapshot();
    for (let i = 0; i < 40; i++) {
      f = mixer.step(input([src('waterfall')]), 0.2);
      minTotalPower = Math.min(minTotalPower, f.stream.gain ** 2 + f.waterfall.gain ** 2);
    }
    const fall = linear(BED_TRIM_DB.waterfall);
    const brook = linear(BED_TRIM_DB.stream);
    expect(minTotalPower).toBeGreaterThan(0.25 * Math.min(fall ** 2, brook ** 2));
    expect(f.waterfall.gain).toBeGreaterThan(0.5 * fall);
  });

  it('takes a silenced layer down fast (two seconds), faster than a bed that merely leaves', () => {
    const a = new AmbientMixer();
    const b = new AmbientMixer();
    for (let i = 0; i < 100; i++) {
      a.step(input([src('waterfall')]), 0.2);
      b.step(input([src('waterfall')]), 0.2);
    }
    const quiet = a.step(input([src('waterfall')], { allowed: false }), 1).waterfall.gain;
    const left = b.step(input([]), 1).waterfall.gain;
    expect(quiet).toBeLessThan(left);
    let f = a.snapshot();
    for (let i = 0; i < 20; i++) f = a.step(input([src('waterfall')], { allowed: false }), 0.2);
    expect(f.waterfall.active).toBe(false);
  });

  it('keeps a bed that is only barely wanted from flickering on and off', () => {
    const mixer = new AmbientMixer();
    // a target just under the on threshold never starts a bed
    const tiny = ACTIVE_ON * 0.5;
    for (let i = 0; i < 50; i++) {
      const f = mixer.step(
        input([src('leaves', Math.pow(tiny / linear(BED_TRIM_DB.leaves), 1 / LEVEL_EXPONENT))]),
        0.2,
      );
      expect(f.leaves.active).toBe(false);
    }
    // a started bed stays while its gain is above the off threshold even if the target dips under
    // the on threshold
    const m2 = new AmbientMixer();
    for (let i = 0; i < 100; i++) m2.step(input([src('leaves')]), 0.2);
    const f2 = m2.step(input([src('leaves', 0.02)]), 0.2);
    expect(f2.leaves.gain).toBeGreaterThan(ACTIVE_OFF);
    expect(f2.leaves.active).toBe(true);
  });

  it('places a new bed where it belongs at once and slides a running one', () => {
    const mixer = new AmbientMixer();
    const first = mixer.step(input([src('waterfall', 1, 0.8)]), 0.2);
    expect(first.waterfall.pan).toBeCloseTo(0.8, 6);
    const moved = mixer.step(input([src('waterfall', 1, -0.8)]), 0.2);
    expect(moved.waterfall.pan).toBeGreaterThan(0.5);
    expect(moved.waterfall.pan).toBeLessThan(0.8);
  });

  it('time of day moves the mix through the same glide (birds fade as night falls)', () => {
    const mixer = new AmbientMixer();
    for (let i = 0; i < 100; i++) mixer.step(input([src('birds')], { hour: 18 }), 0.2);
    const before = mixer.snapshot().birds.gain;
    const f = mixer.step(input([src('birds')], { hour: 21 }), 0.2);
    expect(f.birds.gain).toBeLessThan(before);
    expect(f.birds.gain).toBeGreaterThan(0.5 * before);
  });
});

describe('the sound rules', () => {
  const base = {
    master: 0.8,
    ambience: 0.4,
    ambienceOn: true,
    muted: false,
    musicInDeskMode: false,
  };

  it('plays normally', () => {
    expect(ambienceAllowed(base, false)).toBe(true);
  });

  it('is off when muted, at zero master or ambience volume, or with the switch off', () => {
    expect(ambienceAllowed({ ...base, muted: true }, false)).toBe(false);
    expect(ambienceAllowed({ ...base, master: 0 }, false)).toBe(false);
    expect(ambienceAllowed({ ...base, ambience: 0 }, false)).toBe(false);
    expect(ambienceAllowed({ ...base, ambienceOn: false }, false)).toBe(false);
  });

  it('is off in desk mode unless the owner wants music there', () => {
    expect(ambienceAllowed(base, true)).toBe(false);
    expect(ambienceAllowed({ ...base, musicInDeskMode: true }, true)).toBe(true);
  });
});
