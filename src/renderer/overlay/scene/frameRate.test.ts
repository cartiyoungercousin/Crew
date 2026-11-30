import { describe, expect, it } from 'vitest';
import { Simulation } from '../sim/Simulation';
import {
  FPS_ACTIVE,
  FPS_ASLEEP,
  FPS_CALM,
  buddyActivity,
  overallActivity,
  targetFps,
} from './frameRate';

function sim(n: number): Simulation {
  const s = new Simulation({ width: 1707, height: 1019, seed: 1, hourOf: () => 14 });
  for (let i = 0; i < n; i++) s.addBuddy({ id: `a${i}`, name: `A${i}`, color: '#74b9e8' });
  for (const b of s.order) b.pop = 1;
  return s;
}

describe('adaptive frame rate', () => {
  it('30 fps for movement, 12 fps for calm loops, 2 fps when asleep or still, 0 when hidden', () => {
    expect(FPS_ACTIVE).toBe(30);
    expect(FPS_CALM).toBe(12);
    expect(FPS_ASLEEP).toBe(2);
    expect(targetFps('active')).toBe(30);
    expect(targetFps('calm')).toBe(12);
    expect(targetFps('asleep')).toBe(2);
    expect(targetFps('hidden')).toBe(0);
  });

  it('standing buddies are calm; walking, a gesture, a toss, particles or a drag are active', () => {
    const s = sim(2);
    const [a, b] = s.order as [(typeof s.order)[0], (typeof s.order)[0]];
    expect(overallActivity(s, false, false)).toBe('calm');
    a.gait = 'walk';
    expect(overallActivity(s, false, false)).toBe('active');
    a.gait = 'stand';
    b.play('wave');
    expect(buddyActivity(b, false)).toBe('active');
    b.gesture = null;
    expect(overallActivity(s, true, false)).toBe('active'); // dragging
    expect(overallActivity(s, false, true)).toBe('active'); // a pose just changed: finish the cross-fade
    s.burst('dust', 10, 10, 2);
    expect(overallActivity(s, false, false)).toBe('active');
  });

  it('sleeping buddies, and everyone standing still under reduced motion, drop to 2 fps', () => {
    const s = sim(3);
    for (const b of s.order) b.pose = 'sit_lean';
    expect(overallActivity(s, false, false)).toBe('asleep');
    s.order[1]!.pose = 'sit_kick';
    expect(overallActivity(s, false, false)).toBe('calm');
    const r = sim(2);
    r.setReducedMotion(true);
    expect(overallActivity(r, false, false)).toBe('asleep');
  });

  it('a nap pile of sleepers is asleep (2 fps), a session with a walking member is active', () => {
    const s = sim(3);
    const [a, b, c] = s.order as [(typeof s.order)[0], (typeof s.order)[0], (typeof s.order)[0]];
    for (const m of s.order) m.pose = 'sit_lean';
    s.sessions.push({
      id: 1,
      behavior: 'nap_pile',
      members: [a, b],
      data: {},
    } as unknown as (typeof s.sessions)[0]);
    expect(overallActivity(s, false, false)).toBe('asleep');
    c.gait = 'walk';
    expect(overallActivity(s, false, false)).toBe('active');
    c.gait = 'stand';
    b.gait = 'walk';
    expect(overallActivity(s, false, false)).toBe('active');
  });

  it('an empty overlay is as calm as it gets', () => {
    expect(overallActivity(sim(0), false, false)).toBe('asleep');
  });
});
