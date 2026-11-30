import type { AnimState } from '@shared/character';

export type FidgetKind =
  | 'weightShift'
  | 'postureShift'
  | 'headTilt'
  | 'glance'
  | 'shoulderRoll'
  | 'deepBreath'
  // animals
  | 'headTurn'
  | 'tailFlick'
  | 'snuffle';

export type FidgetProfile = 'person' | 'animal';

type Group = 'torso' | 'head' | 'extra' | 'tail';

interface Spec {
  kind: FidgetKind;
  group: Group;
  // Seconds between events (min, max).
  every: readonly [number, number];
  length: readonly [number, number];
  /** Only while standing (true), only while seated (false), or either (undefined) */
  standing?: boolean;
}

export const MIN_BLEND_S = 0.25;
export const GAIN_RISE_S = 0.35;
export const GAIN_FALL_S = 0.2;

const PERSON: readonly Spec[] = [
  { kind: 'weightShift', group: 'torso', every: [11, 24], length: [2.8, 4.2], standing: true },
  { kind: 'postureShift', group: 'torso', every: [13, 28], length: [2.6, 4.6], standing: false },
  { kind: 'headTilt', group: 'head', every: [10, 24], length: [2.4, 3.8] },
  { kind: 'glance', group: 'head', every: [14, 32], length: [1.8, 3] },
  { kind: 'shoulderRoll', group: 'extra', every: [40, 90], length: [1.6, 2.2] },
  { kind: 'deepBreath', group: 'extra', every: [28, 60], length: [2.4, 3.2] },
];

const ANIMAL: readonly Spec[] = [
  { kind: 'headTurn', group: 'head', every: [12, 28], length: [2, 3.4] },
  { kind: 'headTilt', group: 'head', every: [18, 40], length: [1.8, 3] },
  { kind: 'snuffle', group: 'head', every: [20, 44], length: [0.9, 1.4] },
  { kind: 'tailFlick', group: 'tail', every: [12, 28], length: [1.2, 1.9] },
  { kind: 'postureShift', group: 'torso', every: [18, 40], length: [2.4, 3.8] },
];

// The kinds a profile schedules (for tests and the docs).
export function fidgetKinds(profile: FidgetProfile): readonly FidgetKind[] {
  return (profile === 'person' ? PERSON : ANIMAL).map((s) => s.kind);
}

export function fidgetSpecs(profile: FidgetProfile): readonly Spec[] {
  return profile === 'person' ? PERSON : ANIMAL;
}

export interface FidgetFrame {
  active: boolean;
  // Weight shift (standing)
  hipsRoll: number;
  hipsPitch: number;
  /** Settle in the chair / lean (seated) and the spine's share of a weight shift */
  spinePitch: number;
  spineRoll: number;
  chestPitch: number;
  chestRoll: number;
  chestYaw: number;
  headPitch: number;
  headYaw: number;
  headRoll: number;
  // Upper arms raised away from the body (shoulder roll, a deep breath), per side, radians about
  // the forward axis
  armLeft: number;
  armRight: number;
  curl: number;
  tailYaw: number;
  gain: number;
}

export function emptyFrame(): FidgetFrame {
  return {
    active: false,
    hipsRoll: 0,
    hipsPitch: 0,
    spinePitch: 0,
    spineRoll: 0,
    chestPitch: 0,
    chestRoll: 0,
    chestYaw: 0,
    headPitch: 0,
    headYaw: 0,
    headRoll: 0,
    armLeft: 0,
    armRight: 0,
    curl: 0,
    tailYaw: 0,
    gain: 0,
  };
}

export const smooth01 = (x: number): number => {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
};

export function envelope(t: number, length: number): number {
  if (t <= 0 || t >= length) return 0;
  const blend = Math.min(length / 3, Math.max(MIN_BLEND_S, length * 0.3));
  return smooth01(t / blend) * (1 - smooth01((t - (length - blend)) / blend));
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

interface Running {
  spec: Spec;
  start: number;
  length: number;
  sign: number;
  size: number;
}

export interface FidgetStepOptions {
  weight: number;
  seated: boolean;
}

export class FidgetScheduler {
  private readonly rand: () => number;
  private readonly specs: readonly Spec[];
  private readonly nextAt = new Map<FidgetKind, number>();
  private readonly running: Running[] = [];
  private clock = 0;
  private gain = 0;
  private readonly frame = emptyFrame();
  private readonly drift: number;
  readonly log: { kind: FidgetKind; at: number; length: number }[] = [];
  /** keep the log (tests turn it on; the running office does not) */
  keepLog = false;

  constructor(
    seed: number,
    readonly profile: FidgetProfile = 'person',
  ) {
    this.rand = mulberry32(seed ^ 0x9e3779b9);
    this.specs = fidgetSpecs(profile);
    this.drift = this.rand() * 100;
    // The first event of each kind is somewhere in the first interval, so two characters never
    // begin together
    for (const spec of this.specs) {
      this.nextAt.set(spec.kind, spec.every[0] * (0.25 + 0.75 * this.rand()));
    }
  }

  get time(): number {
    return this.clock;
  }

  get currentGain(): number {
    return this.gain;
  }

  /** Kinds running now */
  get activeKinds(): FidgetKind[] {
    return this.running.map((r) => r.spec.kind);
  }

  step(dt: number, options: FidgetStepOptions): FidgetFrame {
    const want = Math.min(1, Math.max(0, options.weight));
    const tau = want > this.gain ? GAIN_RISE_S : GAIN_FALL_S;
    this.gain += (want - this.gain) * (1 - Math.exp(-dt / tau));
    if (this.gain < 0.002 && want === 0) {
      this.gain = 0;
      // Nothing is wanted and nothing is showing
      this.running.length = 0;
      return this.clear();
    }
    if (want > 0.02) {
      this.clock += dt;
      this.start(options.seated);
    }
    // retire finished events
    for (let i = this.running.length - 1; i >= 0; i--) {
      const r = this.running[i]!;
      if (this.clock - r.start >= r.length) this.running.splice(i, 1);
    }
    return this.compose(options.seated);
  }

  private clear(): FidgetFrame {
    const f = this.frame;
    f.active = false;
    f.hipsRoll = f.hipsPitch = 0;
    f.spinePitch = f.spineRoll = f.chestPitch = f.chestRoll = f.chestYaw = 0;
    f.headPitch = f.headYaw = f.headRoll = 0;
    f.armLeft = f.armRight = f.curl = f.tailYaw = 0;
    f.gain = 0;
    return f;
  }

  private start(seated: boolean): void {
    for (const spec of this.specs) {
      if (spec.standing !== undefined && spec.standing === seated) continue;
      const due = this.nextAt.get(spec.kind)!;
      if (this.clock < due) continue;
      const busy = this.running.some((r) => r.spec.group === spec.group);
      if (busy) {
        // try again a little after the group is free
        this.nextAt.set(spec.kind, this.clock + 1 + this.rand() * 2);
        continue;
      }
      const length = spec.length[0] + this.rand() * (spec.length[1] - spec.length[0]);
      const event: Running = {
        spec,
        start: this.clock,
        length,
        sign: this.rand() < 0.5 ? -1 : 1,
        size: 0.7 + 0.3 * this.rand(),
      };
      this.running.push(event);
      if (this.keepLog) this.log.push({ kind: spec.kind, at: this.clock, length });
      this.nextAt.set(
        spec.kind,
        this.clock + length + spec.every[0] + this.rand() * (spec.every[1] - spec.every[0]),
      );
    }
  }

  private compose(seated: boolean): FidgetFrame {
    const f = this.clear();
    const g = this.gain;
    f.gain = g;
    // fingers: a slow drift, always on while fidgets are wanted
    const t = this.clock + this.drift;
    f.curl =
      this.profile === 'person'
        ? g * 0.05 * (Math.sin(t * 0.21) + 0.6 * Math.sin(t * 0.53 + 1.3))
        : 0;
    for (const r of this.running) {
      const u = this.clock - r.start;
      const e = envelope(u, r.length) * g * r.size * r.sign;
      const a = Math.abs(e);
      const phase = u / r.length;
      switch (r.spec.kind) {
        case 'weightShift':
          f.hipsRoll += e * 0.065;
          f.hipsPitch += a * 0.015;
          // the upper body takes most of the tilt back, so the head stays level
          f.spineRoll += -e * 0.04;
          f.chestRoll += -e * 0.03;
          f.headRoll += -e * 0.012;
          break;
        case 'postureShift':
          if (this.profile === 'animal') {
            f.spineRoll += e * 0.05;
            f.chestRoll += e * 0.04;
          } else {
            // a small lean forward or back, and a little roll, settling into the chair
            f.spinePitch += e * 0.055;
            f.chestPitch += e * 0.04;
            f.spineRoll += e * 0.025;
            f.headPitch += -e * 0.04;
          }
          break;
        case 'headTilt':
          f.headRoll += e * (this.profile === 'animal' ? 0.28 : 0.11);
          f.headPitch += a * (this.profile === 'animal' ? -0.02 : 0.025);
          break;
        case 'glance':
          f.headYaw += e * 0.38;
          f.headPitch += a * 0.02;
          f.chestYaw += e * 0.04;
          break;
        case 'headTurn':
          f.headYaw += e * 0.5;
          f.headPitch += a * 0.03;
          break;
        case 'snuffle':
          f.headPitch += a * (0.09 * Math.max(0, Math.sin(phase * Math.PI * 4)) + 0.02);
          break;
        case 'tailFlick':
          f.tailYaw += a * Math.sin(phase * Math.PI * 6) * 0.5;
          break;
        case 'shoulderRoll': {
          // the shoulders go up, back and down in one slow circle
          const circle = Math.sin(phase * Math.PI * 2);
          const lift = envelope(u, r.length) * g * r.size;
          f.armLeft += lift * 0.07 * (0.6 + 0.4 * circle);
          f.armRight += lift * 0.07 * (0.6 - 0.4 * circle);
          f.chestPitch += -lift * 0.022 * Math.sin(phase * Math.PI);
          f.chestRoll += r.sign * lift * 0.016 * circle;
          break;
        }
        case 'deepBreath': {
          const lift = envelope(u, r.length) * g * r.size;
          f.chestPitch += -lift * 0.07;
          f.spinePitch += -lift * 0.022;
          f.armLeft += lift * 0.03;
          f.armRight += lift * 0.03;
          f.headPitch += -lift * 0.012;
          break;
        }
      }
    }
    void seated;
    f.active = g > 0.002 && (this.running.length > 0 || Math.abs(f.curl) > 1e-4);
    return f;
  }
}

export interface FidgetGainInput {
  /** The animation state the character is in (the performer's, `animStateFor`) */
  state: AnimState;
  moving: boolean;
  // A handoff or another actor-owned task is running.
  task: boolean;
  reducedMotion: boolean;
  oneShot: boolean;
}

// Idle and sitting: full. Working: 0.6. The urgent, busy and ceremonial states: off.
export const FIDGET_STATE_GAIN: Readonly<Record<AnimState, number>> = {
  idle: 1,
  walk: 0,
  run: 0,
  sit: 1,
  standUp: 0,
  type: 0.6,
  read: 0.6,
  think: 0.6,
  runCommand: 0.45,
  web: 0.6,
  needsApproval: 0,
  celebrate: 0,
  slump: 0.3,
  shrug: 0.5,
  subagentSend: 0.4,
  pickUp: 0,
  carry: 0,
  handOver: 0,
  receive: 0,
  wave: 0,
  entrance: 0,
  exit: 0,
};

export function fidgetGain(input: FidgetGainInput): number {
  if (input.reducedMotion || input.moving || input.task || input.oneShot) return 0;
  return FIDGET_STATE_GAIN[input.state];
}
