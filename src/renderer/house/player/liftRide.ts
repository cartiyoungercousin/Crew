export type LiftPhase = 'idle' | 'closing' | 'moving' | 'arriving' | 'opening';

export type LiftEvent =
  // the floor button was pressed
  | 'button'
  // the doors start to close
  | 'doorClose'
  /** the car starts to move (the motor hum, `rideSeconds` long) */
  | 'motor'
  | 'floor'
  | 'chime'
  /** the doors start to open */
  | 'doorOpen'
  | 'cancelled'
  | 'done';

export const LIFT_TIMING = {
  close: 0.6,
  open: 0.6,
  arrive: 0.4,
  moveMin: 1.2,
  moveMax: 2.0,
  perFloor: 0.25,
  // reduced motion: the doors and the settle are quicker
  reducedScale: 0.6,
} as const;

export function rideSeconds(floors: number): number {
  const n = Math.max(1, Math.abs(floors));
  return Math.min(LIFT_TIMING.moveMax, LIFT_TIMING.moveMin + LIFT_TIMING.perFloor * (n - 1));
}

const smooth = (t: number): number => {
  const k = Math.max(0, Math.min(1, t));
  return k * k * (3 - 2 * k);
};

export class LiftRide {
  phase: LiftPhase = 'idle';
  from = 0;
  to = 0;
  /** Seconds into the current phase */
  private t = 0;
  private shown = 0;
  constructor(public reducedMotion = false) {}

  get locked(): boolean {
    return this.phase !== 'idle';
  }

  // The ride is off at once (the house it was in was built again).
  stop(): void {
    this.phase = 'idle';
    this.t = 0;
  }

  private dur(phase: LiftPhase): number {
    const k = this.reducedMotion ? LIFT_TIMING.reducedScale : 1;
    switch (phase) {
      case 'closing':
        return LIFT_TIMING.close * k;
      case 'opening':
        return LIFT_TIMING.open * k;
      case 'arriving':
        return LIFT_TIMING.arrive * k;
      case 'moving':
        return rideSeconds(this.to - this.from);
      default:
        return 0;
    }
  }

  start(from: number, to: number): LiftEvent[] | null {
    if (this.phase !== 'idle' || from === to) return null;
    this.from = from;
    this.to = to;
    this.shown = from;
    this.phase = 'closing';
    this.t = 0;
    return ['button', 'doorClose'];
  }

  cancel(): LiftEvent[] | null {
    if (this.phase !== 'closing') return null;
    // the doors reverse from where they are
    const shut = this.t / this.dur('closing');
    this.to = this.from;
    this.phase = 'opening';
    this.t = (1 - shut) * this.dur('opening');
    return ['cancelled', 'doorOpen'];
  }

  update(dt: number): LiftEvent[] {
    const out: LiftEvent[] = [];
    if (this.phase === 'idle') return out;
    this.t += Math.max(0, dt);
    // a long frame may cross more than one phase
    for (let guard = 0; guard < 6; guard++) {
      if (this.phase === 'moving') {
        const shown = this.floorAt(this.level);
        while (this.shown !== shown) {
          this.shown += Math.sign(shown - this.shown);
          out.push('floor');
        }
      }
      const d = this.dur(this.phase);
      if (this.t < d) break;
      this.t -= d;
      switch (this.phase) {
        case 'closing':
          this.phase = 'moving';
          out.push('motor');
          break;
        case 'moving':
          while (this.shown !== this.to) {
            this.shown += Math.sign(this.to - this.shown);
            out.push('floor');
          }
          this.phase = 'arriving';
          out.push('chime');
          break;
        case 'arriving':
          this.phase = 'opening';
          out.push('doorOpen');
          break;
        case 'opening':
          this.phase = 'idle';
          this.t = 0;
          out.push('done');
          return out;
        default:
          break;
      }
    }
    return out;
  }

  /** The car's level (fractional while it moves) */
  get level(): number {
    if (this.phase === 'moving')
      return this.from + (this.to - this.from) * smooth(this.t / this.dur('moving'));
    if (this.phase === 'closing') return this.from;
    return this.to;
  }

  get doors(): number {
    switch (this.phase) {
      case 'closing':
        return 1 - Math.min(1, this.t / this.dur('closing'));
      case 'moving':
      case 'arriving':
        return 0;
      case 'opening':
        return Math.min(1, this.t / this.dur('opening'));
      default:
        return 1;
    }
  }

  get floor(): number {
    return this.phase === 'idle' ? this.to : this.shown;
  }

  get direction(): number {
    return this.phase === 'moving' || this.phase === 'closing' ? Math.sign(this.to - this.from) : 0;
  }

  private floorAt(level: number): number {
    // a floor counts as passed once the car is past its middle
    return this.to > this.from ? Math.floor(level + 0.5) : Math.ceil(level - 0.5);
  }

  sway(): { y: number; roll: number } {
    if (this.reducedMotion) return { y: 0, roll: 0 };
    if (this.phase === 'moving') {
      const d = this.dur('moving');
      const p = Math.min(1, this.t / d);
      const env = Math.sin(Math.PI * p);
      const y = 0.006 * env * Math.sin(this.t * 2 * Math.PI * 1.6) - 0.012 * Math.exp(-this.t * 9);
      const roll = 0.004 * env * Math.sin(this.t * 2 * Math.PI * 0.9);
      return { y, roll };
    }
    if (this.phase === 'arriving') {
      const k = this.t / this.dur('arriving');
      return { y: -0.014 * Math.sin(Math.PI * Math.min(1, k)) * (1 - k), roll: 0 };
    }
    return { y: 0, roll: 0 };
  }
}
