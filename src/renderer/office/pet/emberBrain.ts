// What Ember the fox (the desk pet) does, as a pure state machine

export type EmberState = 'napping' | 'waking' | 'down' | 'trot' | 'up' | 'settle' | 'curl';

export const EMBER_TIMES = {
  nap: [45, 100] as const,
  waking: 1.6,
  down: 0.55,
  up: 0.6,
  settle: [3, 6] as const,
  curl: 1.8,
  trotLimit: 30,
} as const;

/** At least this long between the end of one trip and the start of the next */
export const TRIP_COOLDOWN = 75;
/** With nothing busy, how long he must have been away from his home desk before he goes back to it */
export const HOME_AFTER = 150;
export const STRETCH_CHANCE = 0.4;

export interface EmberWorld {
  // How many desks there are in the room.
  desks: number;
  busiest: number | null;
  home: number | null;
  // Reduced motion: he only naps.
  reduced: boolean;
}

export class EmberBrain {
  state: EmberState = 'napping';
  at: number | null;
  /** The desk he is heading for during `down`, `trot` and `up` */
  goal: number | null = null;
  time = 0;
  sinceTrip = TRIP_COOLDOWN;
  // Seconds he has napped since he curled up.
  napped = 0;
  private snapped = false;
  private napFor: number;
  private settleFor = 4;
  private next: 'trip' | 'stretch' = 'stretch';

  constructor(
    private readonly rand: () => number,
    home: number | null,
  ) {
    this.at = home;
    this.napFor = this.pick(EMBER_TIMES.nap);
  }

  private pick(range: readonly [number, number]): number {
    return range[0] + (range[1] - range[0]) * this.rand();
  }

  takeSnap(): boolean {
    const s = this.snapped;
    this.snapped = false;
    return s;
  }

  private enter(state: EmberState): void {
    this.state = state;
    this.time = 0;
    if (state === 'napping') {
      this.napped = 0;
      this.napFor = this.pick(EMBER_TIMES.nap);
    }
    if (state === 'settle') this.settleFor = this.pick(EMBER_TIMES.settle);
  }

  private snapTo(at: number | null): void {
    this.at = at;
    this.goal = null;
    this.enter('napping');
    this.snapped = true;
  }

  // Where he rests when he has no say: the home desk, or the floor rest of a room with no desks.
  private restFor(world: EmberWorld): number | null {
    return world.desks > 0 ? (world.home ?? 0) : null;
  }

  tick(dt: number, world: EmberWorld): void {
    this.time += dt;
    if (this.state === 'napping') {
      this.napped += dt;
      this.sinceTrip += dt;
    } else if (this.state === 'trot') {
      this.sinceTrip = 0;
    }
    // the room changed under him (a desk went, or the first one came): he is asleep on the rest
    // desk again
    const onDeskOk = this.at === null ? world.desks === 0 : this.at < world.desks;
    if (!onDeskOk || (this.goal !== null && this.goal >= world.desks)) {
      this.snapTo(this.restFor(world));
      return;
    }
    if (world.reduced) {
      if (this.state !== 'napping')
        this.snapTo(this.goal !== null && this.state !== 'waking' ? this.goal : this.at);
      return;
    }
    switch (this.state) {
      case 'napping':
        if (this.napped >= this.napFor) this.wake(world);
        break;
      case 'waking':
        if (this.time >= EMBER_TIMES.waking) {
          if (this.next === 'trip' && this.goal !== null) this.enter('down');
          else this.enter('curl');
        }
        break;
      case 'down':
        if (this.time >= EMBER_TIMES.down) this.enter('trot');
        break;
      case 'trot':
        if (this.time >= EMBER_TIMES.trotLimit) this.arrived();
        break;
      case 'up':
        if (this.time >= EMBER_TIMES.up) {
          this.at = this.goal;
          this.goal = null;
          this.sinceTrip = 0;
          this.enter('settle');
        }
        break;
      case 'settle':
        if (this.time >= this.settleFor) this.enter('curl');
        break;
      case 'curl':
        if (this.time >= EMBER_TIMES.curl) this.enter('napping');
        break;
    }
  }

  // the nap is over: go somewhere, or just stretch.
  private wake(world: EmberWorld): void {
    const trip = this.wantedTrip(world);
    if (trip !== null) {
      this.goal = trip;
      this.next = 'trip';
      this.enter('waking');
      return;
    }
    if (this.rand() < STRETCH_CHANCE) {
      this.next = 'stretch';
      this.goal = null;
      this.enter('waking');
    } else {
      this.enter('napping');
    }
  }

  private wantedTrip(world: EmberWorld): number | null {
    if (world.desks < 2 || this.at === null || this.sinceTrip < TRIP_COOLDOWN) return null;
    if (world.busiest !== null && world.busiest !== this.at) return world.busiest;
    if (
      world.busiest === null &&
      world.home !== null &&
      world.home !== this.at &&
      this.sinceTrip >= HOME_AFTER
    )
      return world.home;
    return null;
  }

  forceTrip(goal: number): void {
    if (this.at === null || goal === this.at) return;
    this.goal = goal;
    this.next = 'trip';
    this.enter('waking');
  }

  arrived(): void {
    if (this.state !== 'trot') return;
    this.enter('up');
  }

  get active(): boolean {
    return this.state !== 'napping' && this.state !== 'curl';
  }
}
