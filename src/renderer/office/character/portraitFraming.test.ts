import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_DISTANCE,
  PORTRAIT_FOV,
  headHeightOf,
  portraitFraming,
  retryOnce,
  visibleHeight,
  type PortraitSubject,
} from './portraitFraming';

// A person 1.44 high (the standard height): the head bone at 88.5 percent, the hair top 0.2 above
// it.
const person: PortraitSubject = {
  kind: 'person',
  anchor: [0, 1.274, 0.002],
  top: 1.474,
  height: 1.44,
};
// The pug as the app measures it: 0.72 high, the nose at 0.586 and 0.474 in front of the origin
const pug: PortraitSubject = {
  kind: 'animal',
  anchor: [0, 0.586, 0.474],
  top: 0.719,
  height: 0.72,
};
const cat: PortraitSubject = {
  kind: 'animal',
  anchor: [0, 0.331, 0.356],
  top: 0.431,
  height: 0.431,
};

describe('portraitFraming', () => {
  it('aims a person at the middle of the head, above the head bone, from the front', () => {
    const cam = portraitFraming(person);
    expect(cam.fov).toBe(PORTRAIT_FOV);
    expect(cam.target[0]).toBe(0);
    expect(cam.target[1]).toBeCloseTo(1.274 + 0.1, 3); // half the head above the bone
    expect(cam.target[2]).toBeCloseTo(0.002, 3);
    expect(cam.position[0]).toBeCloseTo(0, 6);
    expect(cam.position[2]).toBeGreaterThan(cam.target[2]);
    // the head is about half to two thirds of the picture, never the body
    const head = headHeightOf(person);
    expect(head).toBeCloseTo(0.2, 3);
    expect(visibleHeight(cam)).toBeGreaterThan(head * 1.4);
    expect(visibleHeight(cam)).toBeLessThan(head * 2.4);
    expect(visibleHeight(cam)).toBeLessThan(0.4 * person.height);
  });

  it('aims an animal at its face (the nose), never at the legs', () => {
    for (const subject of [pug, cat]) {
      const cam = portraitFraming(subject);
      expect(cam.target[1]).toBeGreaterThan(subject.anchor[1]);
      expect(cam.target[1]).toBeLessThan(subject.top);
      expect(cam.target[1]).toBeGreaterThan(0.7 * subject.height);
      expect(cam.target[2]).toBe(subject.anchor[2]);
      expect(cam.position[2]).toBeGreaterThan(subject.anchor[2]);
      // closer than the whole animal: the face fills the picture
      expect(visibleHeight(cam)).toBeLessThan(0.75 * subject.height);
    }
  });

  it('keeps the head height inside a plausible band when the measure is off (no box, a stray tuft, NaN)', () => {
    const tiny = headHeightOf({ ...person, top: person.anchor[1] });
    expect(tiny).toBeCloseTo(0.1 * person.height, 6);
    const tall = headHeightOf({ ...person, top: person.anchor[1] + 5 });
    expect(tall).toBeCloseTo(0.26 * person.height, 6);
    const nan = headHeightOf({ ...person, top: Number.NaN });
    expect(Number.isFinite(nan)).toBe(true);
    const cam = portraitFraming({ ...pug, anchor: [0, 0.586, 0.474], top: Number.NaN });
    expect(cam.position.every(Number.isFinite)).toBe(true);
    expect(cam.target.every(Number.isFinite)).toBe(true);
  });

  it('applies a character override: up, distance in head heights, fov and yaw', () => {
    const base = portraitFraming(cat);
    const closer = portraitFraming(cat, { distance: DEFAULT_DISTANCE.animal / 2 });
    expect(closer.distance).toBeCloseTo(base.distance / 2, 6);
    expect(visibleHeight(closer)).toBeCloseTo(visibleHeight(base) / 2, 6);

    const raised = portraitFraming(cat, { up: 0.03 });
    expect(raised.target[1]).toBeCloseTo(base.target[1] + 0.03, 6);

    const wide = portraitFraming(cat, { fov: 40 });
    expect(wide.fov).toBe(40);
    expect(visibleHeight(wide)).toBeGreaterThan(visibleHeight(base));

    const turned = portraitFraming(person, { yaw: 90 });
    expect(turned.position[0] - turned.target[0]).toBeCloseTo(turned.distance, 5);
    expect(turned.position[2]).toBeCloseTo(turned.target[2], 5);
  });

  it('does not change anything without an override (null and an empty one are the same)', () => {
    expect(portraitFraming(person, null)).toEqual(portraitFraming(person));
    expect(portraitFraming(person, {})).toEqual(portraitFraming(person));
  });
});

describe('retryOnce', () => {
  const noWait = (): Promise<void> => Promise.resolve();

  it('returns the first result without waiting', async () => {
    const wait = vi.fn(noWait);
    expect(await retryOnce(() => Promise.resolve('face'), 400, wait)).toBe('face');
    expect(wait).not.toHaveBeenCalled();
  });

  it('tries once more after the delay when the first attempt gives nothing or throws', async () => {
    const wait = vi.fn(noWait);
    let n = 0;
    const flaky = (): Promise<string | null> => {
      n++;
      return n === 1 ? Promise.resolve(null) : Promise.resolve('face');
    };
    expect(await retryOnce(flaky, 400, wait)).toBe('face');
    expect(wait).toHaveBeenCalledWith(400);

    const errors: unknown[] = [];
    let m = 0;
    const throwing = (): Promise<string | null> => {
      m++;
      if (m === 1) throw new Error('context lost');
      return Promise.resolve('face');
    };
    expect(await retryOnce(throwing, 400, noWait, (e) => errors.push(e))).toBe('face');
    expect(errors).toHaveLength(1);
  });

  it('gives up (null) after exactly two attempts', async () => {
    const attempt = vi.fn(() => Promise.resolve(null));
    expect(await retryOnce(attempt, 1, noWait)).toBeNull();
    expect(attempt).toHaveBeenCalledTimes(2);
  });
});
