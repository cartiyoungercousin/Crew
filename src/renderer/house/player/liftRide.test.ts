import { describe, expect, it } from 'vitest';
import { LIFT_TIMING, LiftRide, rideSeconds, type LiftEvent, type LiftPhase } from './liftRide';

/** run a ride at 60 fps, recording the phases it goes through and the events, until it is idle again */
function run(
  ride: LiftRide,
  maxSeconds = 10,
): { phases: LiftPhase[]; events: LiftEvent[]; seconds: number } {
  const phases: LiftPhase[] = [ride.phase];
  const events: LiftEvent[] = [];
  let seconds = 0;
  while (ride.phase !== 'idle' && seconds < maxSeconds) {
    events.push(...ride.update(1 / 60));
    seconds += 1 / 60;
    if (phases.at(-1) !== ride.phase) phases.push(ride.phase);
  }
  return { phases, events, seconds };
}

describe('the elevator ride', () => {
  it('goes idle -> closing -> moving -> arriving -> opening -> idle, with the sounds where the motion starts', () => {
    const ride = new LiftRide();
    expect(ride.phase).toBe('idle');
    expect(ride.start(2, 4)).toEqual(['button', 'doorClose']);
    const r = run(ride);
    expect(r.phases).toEqual(['closing', 'moving', 'arriving', 'opening', 'idle']);
    expect(r.events).toEqual(['motor', 'floor', 'floor', 'chime', 'doorOpen', 'done']);
    // 0.6 + 1.45 + 0.4 + 0.6 seconds
    expect(r.seconds).toBeCloseTo(
      LIFT_TIMING.close + rideSeconds(2) + LIFT_TIMING.arrive + LIFT_TIMING.open,
      1,
    );
    expect(ride.floor).toBe(4);
  });

  it('rides 1.2 s for one floor, a little more per floor, never over 2 s', () => {
    expect(rideSeconds(1)).toBeCloseTo(1.2, 6);
    expect(rideSeconds(-1)).toBeCloseTo(1.2, 6);
    expect(rideSeconds(3)).toBeGreaterThan(rideSeconds(2));
    expect(rideSeconds(10)).toBeCloseTo(2, 6);
  });

  it('locks the walking keys from the button press until the doors are open again', () => {
    const ride = new LiftRide();
    expect(ride.locked).toBe(false);
    ride.start(0, 1);
    let lockedThroughout = true;
    while (ride.phase !== 'idle') {
      lockedThroughout &&= ride.locked;
      ride.update(1 / 60);
    }
    expect(lockedThroughout).toBe(true);
    expect(ride.locked).toBe(false);
  });

  it('a second button press during a ride, or the floor the car is on, does nothing', () => {
    const ride = new LiftRide();
    expect(ride.start(1, 1)).toBeNull();
    ride.start(1, 3);
    expect(ride.start(1, 5)).toBeNull();
    expect(ride.to).toBe(3);
  });

  it('Esc while the doors close: they open again from where they were, on the same floor', () => {
    const ride = new LiftRide();
    ride.start(3, 0);
    ride.update(0.3); // half shut
    expect(ride.doors).toBeCloseTo(0.5, 2);
    expect(ride.cancel()).toEqual(['cancelled', 'doorOpen']);
    expect(ride.phase).toBe('opening');
    expect(ride.doors).toBeCloseTo(0.5, 2); // no jump
    const r = run(ride);
    expect(r.events).toEqual(['done']);
    expect(ride.level).toBe(3);
    expect(ride.floor).toBe(3);
  });

  it('Esc once the car moves does not break the ride: it goes on to the floor that was chosen', () => {
    const ride = new LiftRide();
    ride.start(0, 2);
    ride.update(LIFT_TIMING.close + 0.1);
    expect(ride.phase).toBe('moving');
    expect(ride.cancel()).toBeNull();
    run(ride);
    expect(ride.level).toBe(2);
  });

  it('the car eases from floor to floor; the doors are shut while it moves; the indicator counts down too', () => {
    const ride = new LiftRide();
    ride.start(5, 1);
    const levels: number[] = [];
    const floors: number[] = [];
    while (ride.phase !== 'idle') {
      ride.update(1 / 60);
      if (ride.phase === 'moving') {
        levels.push(ride.level);
        floors.push(ride.floor);
        expect(ride.doors).toBe(0);
      }
    }
    for (let i = 1; i < levels.length; i++)
      expect(levels[i]!).toBeLessThanOrEqual(levels[i - 1]! + 1e-9);
    expect(levels[0]!).toBeGreaterThan(4.9); // eases in
    expect(new Set(floors)).toEqual(new Set([5, 4, 3, 2, 1]));
    for (let i = 1; i < floors.length; i++) expect(floors[i]!).toBeLessThanOrEqual(floors[i - 1]!);
  });

  it('sways a little while moving, and not at all with reduced motion (whose doors are quicker too)', () => {
    const ride = new LiftRide();
    ride.start(0, 3);
    ride.update(LIFT_TIMING.close + rideSeconds(3) / 2);
    const s = ride.sway();
    expect(Math.abs(s.y) + Math.abs(s.roll)).toBeGreaterThan(0);
    expect(Math.abs(s.y)).toBeLessThan(0.03);
    const calm = new LiftRide(true);
    calm.start(0, 3);
    const r = run(calm);
    expect(r.seconds).toBeLessThan(
      LIFT_TIMING.close + rideSeconds(3) + LIFT_TIMING.arrive + LIFT_TIMING.open,
    );
    calm.start(3, 0);
    for (let t = 0; t < 3; t += 1 / 30) {
      calm.update(1 / 30);
      expect(calm.sway()).toEqual({ y: 0, roll: 0 });
    }
  });

  it('a long frame crosses phases without losing events', () => {
    const ride = new LiftRide();
    ride.start(0, 1);
    expect(ride.update(10)).toEqual(['motor', 'floor', 'chime', 'doorOpen', 'done']);
    expect(ride.phase).toBe('idle');
  });
});
