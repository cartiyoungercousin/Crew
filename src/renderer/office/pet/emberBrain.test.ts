import { describe, expect, it } from 'vitest';
import { EMBER_TIMES, EmberBrain, HOME_AFTER, TRIP_COOLDOWN, type EmberWorld } from './emberBrain';

const seq = (...values: number[]): (() => number) => {
  let i = 0;
  return () => values[i++ % values.length]!;
};

const world = (over: Partial<EmberWorld> = {}): EmberWorld => ({
  desks: 3,
  busiest: null,
  home: 0,
  reduced: false,
  ...over,
});

// Run the brain for `seconds` in 0.1 s steps with a world that may change as it goes.
function run(brain: EmberBrain, seconds: number, w: EmberWorld | (() => EmberWorld)): void {
  const steps = Math.round(seconds * 10);
  for (let i = 0; i < steps; i++) brain.tick(0.1, typeof w === 'function' ? w() : w);
}

function trace(brain: EmberBrain, seconds: number, w: EmberWorld): string[] {
  const out: string[] = [brain.state];
  for (let i = 0; i < seconds * 10; i++) {
    brain.tick(0.1, w);
    if (brain.state !== out[out.length - 1]) out.push(brain.state);
    // the renderer's part: he reaches the other desk's floor spot a moment after he starts trotting
    if (brain.state === 'trot' && brain.time > 3) brain.arrived();
  }
  return out;
}

describe('Ember sleeps on his home desk to begin with', () => {
  it('starts napping at home, and stays there while nothing is busy', () => {
    const b = new EmberBrain(seq(0.5), 1);
    expect(b.state).toBe('napping');
    expect(b.at).toBe(1);
    run(b, 20, world({ home: 1 }));
    expect(b.state).toBe('napping');
    expect(b.at).toBe(1);
    expect(b.goal).toBeNull();
  });

  it('naps 45 to 100 seconds before he does anything', () => {
    const short = new EmberBrain(seq(0), 0);
    run(short, 44, world({ busiest: 2 }));
    expect(short.state).toBe('napping');
    run(short, 2, world({ busiest: 2 }));
    expect(short.state).not.toBe('napping');
    const long = new EmberBrain(seq(0.999), 0);
    run(long, 99, world({ busiest: 2 }));
    expect(long.state).toBe('napping');
  });
});

describe('he follows the busiest agent between desks, now and then', () => {
  it('wakes, hops down, trots, hops up, settles, curls up and sleeps on the busy desk', () => {
    const b = new EmberBrain(seq(0, 0.99), 0);
    const states = trace(b, 120, world({ busiest: 2 }));
    expect(states.slice(0, 8)).toEqual([
      'napping',
      'waking',
      'down',
      'trot',
      'up',
      'settle',
      'curl',
      'napping',
    ]);
    expect(b.at).toBe(2);
    expect(b.goal).toBeNull();
  });

  it('goes to the desk that is busiest when he wakes, not the one that was busy when he fell asleep', () => {
    const b = new EmberBrain(seq(0), 0);
    run(b, 30, world({ busiest: 1 }));
    run(b, 20, world({ busiest: 2 }));
    expect(b.goal).toBe(2);
  });

  it('does not travel when the busiest agent is at his own desk', () => {
    const b = new EmberBrain(seq(0, 0.9), 1);
    const states = trace(b, 200, world({ busiest: 1 }));
    expect(states.includes('trot')).toBe(false);
    expect(b.at).toBe(1);
  });

  it('keeps 75 seconds between trips: occasionally, not constantly', () => {
    const b = new EmberBrain(seq(0), 0);
    // his first trip, to desk 2; the second desk is the busy one right after he arrives
    let arrived = -1;
    let second = -1;
    let clock = 0;
    let last = b.state;
    for (let i = 0; i < 400 * 10 && second < 0; i++) {
      clock += 0.1;
      b.tick(0.1, world({ busiest: arrived < 0 ? 2 : 1 }));
      if (b.state === 'trot' && b.time > 3) b.arrived();
      if (b.state === 'settle' && last !== 'settle' && arrived < 0) arrived = clock;
      if (b.state === 'trot' && last !== 'trot' && arrived >= 0) second = clock;
      last = b.state;
    }
    expect(arrived).toBeGreaterThan(0);
    expect(second).toBeGreaterThan(0);
    // he woke once before the cooldown was over (after 45 s) and did not go; the trip came only
    // once 75 s had passed
    expect(second - arrived).toBeGreaterThanOrEqual(TRIP_COOLDOWN);
    expect(TRIP_COOLDOWN).toBeGreaterThanOrEqual(75);
  });

  it('goes home when nothing has been busy for a while (after the cooldown and a long wait)', () => {
    const b = new EmberBrain(seq(0), 0);
    trace(b, 120, world({ busiest: 2 }));
    expect(b.at).toBe(2);
    const idle = world({ busiest: null });
    let went = false;
    for (let i = 0; i < (HOME_AFTER + 120) * 10 && !went; i++) {
      b.tick(0.1, idle);
      if (b.state === 'trot') {
        went = true;
        expect(b.goal).toBe(0);
      }
    }
    expect(went).toBe(true);
  });

  it('with one desk (or none) he never travels', () => {
    for (const desks of [0, 1]) {
      const b = new EmberBrain(seq(0.1), desks === 0 ? null : 0);
      const states = trace(
        b,
        300,
        world({ desks, busiest: desks === 0 ? null : 0, home: desks === 0 ? null : 0 }),
      );
      expect(states.includes('trot')).toBe(false);
    }
  });

  it('cuts a trot that never ends (he is stuck) and puts him on the goal desk', () => {
    const b = new EmberBrain(seq(0), 0);
    let at = 'napping';
    for (let i = 0; i < 3000 && at !== 'settle'; i++) {
      b.tick(0.1, world({ busiest: 2 }));
      at = b.state; // the renderer never calls arrived()
    }
    expect(at).toBe('settle');
    expect(b.at).toBe(2);
  });
});

describe('a long nap can end in a stretch and a curl, with no trip', () => {
  it('wakes, stretches and curls up again on the same desk when the roll says so', () => {
    const b = new EmberBrain(seq(0, 0.1), 1); // nap 45 s; then a roll of 0.1 < the stretch chance
    const states = trace(b, 120, world({ home: 1 }));
    expect(states.slice(0, 4)).toEqual(['napping', 'waking', 'curl', 'napping']);
    expect(b.at).toBe(1);
  });

  it('sleeps on when the roll says so', () => {
    const b = new EmberBrain(seq(0, 0.99, 0.99), 1);
    const states = trace(b, 50, world({ home: 1 }));
    expect(states).toEqual(['napping']);
  });
});

describe('reduced motion: he only naps', () => {
  it('never leaves napping, whatever is busy and however long it takes', () => {
    const b = new EmberBrain(seq(0), 0);
    const states = trace(b, 600, world({ busiest: 2, reduced: true }));
    expect(states).toEqual(['napping']);
    expect(b.at).toBe(0);
  });

  it('a trip in progress ends where it was going, asleep, with a snap (no animation)', () => {
    const b = new EmberBrain(seq(0), 0);
    run(b, 50, world({ busiest: 2 }));
    expect(['waking', 'down', 'trot']).toContain(b.state);
    b.takeSnap();
    b.tick(0.1, world({ busiest: 2, reduced: true }));
    expect(b.state).toBe('napping');
    expect(b.takeSnap()).toBe(true);
    expect(b.takeSnap()).toBe(false);
    expect([0, 2]).toContain(b.at);
  });

  it('waking in a still room: nothing happens however long he has napped', () => {
    const b = new EmberBrain(seq(0), 0);
    run(b, 300, world({ reduced: true }));
    expect(b.state).toBe('napping');
  });
});

describe('the room changing under him', () => {
  it('puts him back to sleep at home when his desk goes away', () => {
    const b = new EmberBrain(seq(0.5), 2);
    b.tick(0.1, world({ desks: 2, home: 0 }));
    expect(b.state).toBe('napping');
    expect(b.at).toBe(0);
    expect(b.takeSnap()).toBe(true);
  });

  it('puts him on a desk when the first one arrives, and on the floor rest when the last one goes', () => {
    const b = new EmberBrain(seq(0.5), null);
    b.tick(0.1, world({ desks: 2, home: 1 }));
    expect(b.at).toBe(1);
    b.tick(0.1, world({ desks: 0, home: null }));
    expect(b.at).toBeNull();
    expect(b.state).toBe('napping');
  });

  it('drops a trip whose goal desk has gone', () => {
    const b = new EmberBrain(seq(0), 0);
    run(b, 60, world({ busiest: 2 }));
    expect(b.goal).toBe(2);
    b.tick(0.1, world({ desks: 2, busiest: null, home: 0 }));
    expect(b.goal).toBeNull();
    expect(b.state).toBe('napping');
  });

  it('forceTrip (dev and screenshots) wakes him for a desk, and ignores his own desk', () => {
    const b = new EmberBrain(seq(0.5), 0);
    b.forceTrip(0);
    expect(b.state).toBe('napping');
    b.forceTrip(1);
    expect(b.state).toBe('waking');
    expect(b.goal).toBe(1);
    expect(EMBER_TIMES.waking).toBeGreaterThan(1);
  });
});
