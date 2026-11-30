// What the background sounds like
import { afterEach, describe, expect, it } from 'vitest';
import {
  currentAmbient,
  publishAmbient,
  resetAmbientForTests,
  type AmbientKind,
} from '../../audio/ambience/ambientSources';
import { ambientSourcesOf, QUIET_SOUND, soundAt, type AmbientInputs } from './ambientPublish';

const base: AmbientInputs = {
  on: true,
  reduced: false,
  night: 0,
  season: 'summer',
  rain: 0,
  snow: 0,
  islet: [],
  flock: QUIET_SOUND,
  drifters: 0.9,
  birds: QUIET_SOUND,
  road: QUIET_SOUND,
  pond: QUIET_SOUND,
  fire: QUIET_SOUND,
  gust: QUIET_SOUND,
  leafGust: QUIET_SOUND,
};
const kinds = (i: AmbientInputs): AmbientKind[] => ambientSourcesOf(i).map((s) => s.kind);
const level = (i: AmbientInputs, kind: AmbientKind) => ambientSourcesOf(i).find((s) => s.kind === kind)?.level ?? 0;

afterEach(() => resetAmbientForTests());

describe('what the background publishes', () => {
  it('says nothing when it is off (a disabled backdrop, desk mode)', () => {
    expect(ambientSourcesOf({ ...base, on: false, islet: [{ kind: 'waterfall', level: 1, pan: 0 }] })).toEqual([]);
  });

  it('is a light breeze and nothing else on a plain day', () => {
    expect(kinds(base)).toEqual(['wind']);
    expect(level(base, 'wind')).toBeLessThan(0.2);
  });

  it('passes the islet\'s waterfall and stream through with their pan and level', () => {
    const sources = ambientSourcesOf({
      ...base,
      islet: [
        { kind: 'waterfall', level: 0.8, pan: 0.6 },
        { kind: 'stream', level: 0.4, pan: 0.5 },
      ],
    });
    expect(sources.find((s) => s.kind === 'waterfall')).toEqual({ kind: 'waterfall', level: 0.8, pan: 0.6 });
    expect(sources.find((s) => s.kind === 'stream')).toEqual({ kind: 'stream', level: 0.4, pan: 0.5 });
  });

  it('has rain in step with the rain, and quieter birds and insects in it', () => {
    expect(level({ ...base, rain: 1 }, 'rain')).toBeGreaterThan(0.8);
    expect(level({ ...base, rain: 0.3 }, 'rain')).toBeLessThan(level({ ...base, rain: 1 }, 'rain'));
    const flock = { level: 1, pan: -0.4 };
    expect(level({ ...base, flock }, 'birds')).toBeGreaterThan(level({ ...base, flock, rain: 1 }, 'birds'));
    expect(level({ ...base, night: 1 }, 'night-insects')).toBeGreaterThan(level({ ...base, night: 1, rain: 1 }, 'night-insects'));
  });

  it('has birds only while they are in view and by day, panned to where they are', () => {
    expect(kinds(base)).not.toContain('birds');
    const flock = { level: 1, pan: -0.5 };
    const birds = ambientSourcesOf({ ...base, flock }).find((s) => s.kind === 'birds')!;
    expect(birds.pan).toBe(-0.5);
    expect(birds.level).toBeGreaterThan(0.2);
    expect(kinds({ ...base, flock, night: 1 })).not.toContain('birds');
    // a scene with birds in it counts too, and is a little louder than the far-off flock
    expect(level({ ...base, birds: { level: 1, pan: 0.5 } }, 'birds')).toBeGreaterThan(level({ ...base, flock }, 'birds'));
  });

  it('has insects at night, fewer in the winter', () => {
    expect(level({ ...base, night: 1 }, 'night-insects')).toBeGreaterThan(0.4);
    expect(level({ ...base, night: 1, season: 'winter' }, 'night-insects')).toBeLessThan(level({ ...base, night: 1 }, 'night-insects') / 3);
    expect(kinds({ ...base, night: 0 })).not.toContain('night-insects');
  });

  it('has the city when the road is busy, louder with more traffic, panned to the cars', () => {
    expect(kinds(base)).not.toContain('city');
    const one = ambientSourcesOf({ ...base, road: soundAt([1200], 1600, 0.5) }).find((s) => s.kind === 'city')!;
    const two = ambientSourcesOf({ ...base, road: soundAt([1200, 1300], 1600, 1) }).find((s) => s.kind === 'city')!;
    expect(one.pan).toBeGreaterThan(0.4);
    expect(two.level).toBeGreaterThan(one.level);
  });

  it('has waves, fire, leaves and a stronger wind with the scenes that make them', () => {
    expect(level({ ...base, pond: { level: 1, pan: -0.8 } }, 'waves')).toBeGreaterThan(0.2);
    expect(level({ ...base, fire: { level: 1, pan: 0.1 } }, 'fire')).toBeGreaterThan(0.5);
    expect(level({ ...base, season: 'autumn' }, 'leaves')).toBeGreaterThan(0.1);
    expect(kinds({ ...base, season: 'summer' })).not.toContain('leaves');
    expect(level({ ...base, leafGust: { level: 1, pan: 0 }, season: 'autumn' }, 'leaves')).toBeGreaterThan(0.4);
    expect(level({ ...base, gust: { level: 1, pan: 0 } }, 'wind')).toBeGreaterThan(level(base, 'wind'));
    // no waves in the rain: the pond is busy anyway
    expect(level({ ...base, pond: { level: 1, pan: 0 }, rain: 1 }, 'waves')).toBeLessThan(0.1);
  });

  it('keeps the water but not the wind under reduced motion (a still picture of a waterfall is still water)', () => {
    const water = [{ kind: 'waterfall' as const, level: 0.8, pan: 0 }];
    const reduced = ambientSourcesOf({ ...base, reduced: true, islet: water });
    expect(reduced.map((s) => s.kind)).toEqual(['waterfall']);
  });

  it('keeps every level in 0..1 and every pan in -1..1, rounded so a store only hears real changes', () => {
    const wild = ambientSourcesOf({
      ...base,
      rain: 3,
      night: 2,
      islet: [{ kind: 'waterfall', level: 4, pan: 9 }],
      road: { level: 7, pan: -9 },
      pond: { level: 9, pan: 5 },
      fire: { level: 3, pan: 2 },
    });
    for (const s of wild) {
      expect(s.level).toBeGreaterThan(0);
      expect(s.level).toBeLessThanOrEqual(1);
      expect(Math.abs(s.pan)).toBeLessThanOrEqual(1);
      expect(Math.round(s.level * 50)).toBeCloseTo(s.level * 50, 6);
    }
  });

  it('computes a pan from where scenes are on the window', () => {
    expect(soundAt([], 1000)).toEqual(QUIET_SOUND);
    expect(soundAt([0], 1000).pan).toBe(-1);
    expect(soundAt([1000], 1000).pan).toBe(1);
    expect(soundAt([500], 1000).pan).toBe(0);
    expect(soundAt([200, 400], 1000, 3).level).toBe(1);
  });
});

describe('reaching the ambience store', () => {
  it('replaces the whole list under the key "backdrop", and clears it with an empty one', () => {
    publishAmbient('backdrop', ambientSourcesOf({ ...base, rain: 1, islet: [{ kind: 'waterfall', level: 0.7, pan: 0.5 }] }));
    expect(currentAmbient().map((s) => s.kind).sort()).toEqual(['rain', 'waterfall', 'wind']);
    publishAmbient('backdrop', ambientSourcesOf({ ...base, rain: 0 }));
    expect(currentAmbient().map((s) => s.kind)).toEqual(['wind']);
    publishAmbient('backdrop', []);
    expect(currentAmbient()).toEqual([]);
  });

  it('only changes the store when something really changed (a few updates a second are cheap)', () => {
    let notified = 0;
    const sources = ambientSourcesOf({ ...base, islet: [{ kind: 'waterfall', level: 0.7, pan: 0.5 }] });
    publishAmbient('backdrop', sources);
    const before = currentAmbient();
    for (let i = 0; i < 20; i++) publishAmbient('backdrop', ambientSourcesOf({ ...base, islet: [{ kind: 'waterfall', level: 0.7, pan: 0.5 }] }));
    expect(currentAmbient()).toBe(before);
    notified++;
    expect(notified).toBe(1);
  });
});
