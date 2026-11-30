// lifecycle moments, the pure part

export const DEPARTURE_SETTLE_MS = 4000;
// An agent that comes back this soon after leaving (a terminal session that flickered) is not a new
// hire either.
export const REHIRE_COOLDOWN_MS = 60_000;

export type ArrivalKind =
  /** Brand new and the user's own: the full "first day" moment */
  | 'hire'
  | 'restored'
  | 'known'
  | 'other';

export interface ArrivalFacts {
  foreign: boolean;
  scanned: boolean;
}

export class ArrivalLedger {
  private readonly known = new Set<string>();
  private readonly departedAt = new Map<string, number>();
  private seededAtMs: number | null = null;

  seed(ids: Iterable<string>, nowMs: number): void {
    for (const id of ids) this.known.add(id);
    if (this.seededAtMs === null) this.seededAtMs = nowMs;
  }

  // The first snapshot has arrived.
  get ready(): boolean {
    return this.seededAtMs !== null;
  }

  observe(id: string, nowMs: number, facts: ArrivalFacts): ArrivalKind {
    if (this.known.has(id)) return 'known';
    this.known.add(id);
    if (facts.foreign) return 'other';
    // seen before the first snapshot was in: part of what was there at launch
    if (!this.ready || facts.scanned) return 'restored';
    const left = this.departedAt.get(id);
    if (left !== undefined && nowMs - left < REHIRE_COOLDOWN_MS) return 'restored';
    return 'hire';
  }

  noteDeparted(id: string, nowMs: number): void {
    this.known.delete(id);
    this.departedAt.set(id, nowMs);
    // keep the map small: only recent departures matter
    for (const [other, at] of this.departedAt)
      if (nowMs - at > REHIRE_COOLDOWN_MS) this.departedAt.delete(other);
  }

  settling(nowMs: number): boolean {
    return this.seededAtMs === null || nowMs - this.seededAtMs < DEPARTURE_SETTLE_MS;
  }
}

export const MAX_DEPARTURES = 3;
export const MAX_HIRES = 3;
// Departures that start together leave this many seconds apart (they do not all stand up in
// lockstep).
export const DEPARTURE_STAGGER = 0.45;
export const BULK_WINDOW_MS = 2500;
export const BULK_BRIEF_FROM = 3;

export type MomentMode = 'full' | 'brief' | 'plain';

export interface Admission {
  mode: MomentMode;
  /** seconds to wait before the moment starts (staggering moments that begin together) */
  delay: number;
}

export class MomentBudget {
  private readonly recent: { kind: 'hire' | 'departure'; at: number }[] = [];

  constructor(
    private readonly caps: { hires: number; departures: number } = {
      hires: MAX_HIRES,
      departures: MAX_DEPARTURES,
    },
  ) {}

  admitDeparture(nowMs: number, active: number, reducedMotion: boolean): Admission {
    const burst = this.note('departure', nowMs);
    if (reducedMotion || active >= this.caps.departures) return { mode: 'plain', delay: 0 };
    const mode: MomentMode = burst >= BULK_BRIEF_FROM ? 'brief' : 'full';
    // the n-th removal of a burst waits n staggers (bounded by the cap: never a long queue)
    const order = Math.min(burst - 1, this.caps.departures - 1);
    return { mode, delay: order * DEPARTURE_STAGGER };
  }

  // A new hire: `active` = hire moments playing right now.
  admitHire(nowMs: number, active: number, reducedMotion: boolean): Admission {
    const burst = this.note('hire', nowMs);
    if (reducedMotion || active >= this.caps.hires) return { mode: 'plain', delay: 0 };
    return { mode: burst >= BULK_BRIEF_FROM ? 'brief' : 'full', delay: 0 };
  }

  // Record a change and return how many of its kind fell in the current bulk window (this one
  // included).
  private note(kind: 'hire' | 'departure', nowMs: number): number {
    while (this.recent.length > 0 && nowMs - this.recent[0]!.at > BULK_WINDOW_MS)
      this.recent.shift();
    this.recent.push({ kind, at: nowMs });
    let n = 0;
    for (const r of this.recent) if (r.kind === kind) n++;
    return n;
  }
}

export type CarryStyle = 'boxHands' | 'bindleMouth' | 'bundleBack' | 'boxHead' | 'boxFloat' | 'none';

export function carryStyleFor(rig: {
  animal: boolean;
  handoffStyle: string | null;
  hasCarryPoint: boolean;
}): CarryStyle {
  switch (rig.handoffStyle) {
    case 'mouth':
      return rig.hasCarryPoint ? 'bindleMouth' : 'none';
    case 'back':
      return rig.hasCarryPoint ? 'bundleBack' : 'none';
    case 'head':
      return 'boxHead';
    case 'float':
      return 'boxFloat';
    default:
      // hands, or no definition (the code-built placeholder is a person)
      return rig.animal ? (rig.hasCarryPoint ? 'bindleMouth' : 'none') : 'boxHands';
  }
}

export function usesArms(style: CarryStyle): boolean {
  return style === 'boxHands';
}

/** The size of the carried prop for a rig of this height (world units) */
export function propScaleFor(rigHeight: number, style: CarryStyle): number {
  const base = Math.min(1.1, Math.max(0.55, rigHeight / 1.35));
  // a bindle stays readable on a small animal at office distance
  return style === 'bindleMouth' || style === 'bundleBack' ? Math.max(0.8, base * 0.9) : base;
}

export const GLANCE_CAP = 3;
export const GLANCE_RANGE = 4.5;
export const GLANCE_SECONDS = 1.9;
export const GLANCE_STAGGER = 0.18;

export interface GlanceCandidate {
  id: string;
  x: number;
  z: number;
  free: boolean;
}

export function pickGlancers(
  at: { x: number; z: number },
  candidates: readonly GlanceCandidate[],
  skip: string,
  cap = GLANCE_CAP,
  range = GLANCE_RANGE,
): string[] {
  return candidates
    .filter((c) => c.free && c.id !== skip)
    .map((c) => ({ id: c.id, d: Math.hypot(c.x - at.x, c.z - at.z) }))
    .filter((c) => c.d <= range)
    .sort((a, b) => a.d - b.d || (a.id < b.id ? -1 : 1))
    .slice(0, Math.max(0, cap))
    .map((c) => c.id);
}

export type HirePhase = 'waiting' | 'carryIn' | 'setDown' | 'unpack' | 'fold' | 'done';

export const BEAT_LIDS = 1;
export const BEAT_NAMEPLATE = 2;
export const BEAT_TOUCH = 4;
export const BEAT_MONITOR = 8;
export const BEAT_WELCOME = 16;

export interface HireSpec {
  /** Carry the box in (false: the brief version just walks in and unpacks) */
  carry: boolean;
  // The confetti puff, the coworkers' glances and the welcome sound (a first day, not a move
  // between rooms)
  welcome: boolean;
  setDown: number;
  unpack: number;
  fold: number;
  beats: { lids: number; nameplate: number; touch: number; monitor: number; welcome: number };
  waitMax: number;
  carryMax: number;
}

export function hireSpec(mode: 'full' | 'brief', kind: 'hire' | 'move'): HireSpec {
  const brief = mode === 'brief';
  return {
    carry: !brief,
    welcome: !brief && kind === 'hire',
    setDown: brief ? 0 : 0.4,
    unpack: brief ? 0.7 : 1.6,
    fold: brief ? 0.2 : 0.45,
    beats: brief
      ? { lids: 0, nameplate: 0.05, touch: 0.2, monitor: 0.3, welcome: 0.4 }
      : { lids: 0.05, nameplate: 0.25, touch: 0.5, monitor: 0.72, welcome: 0.9 },
    waitMax: 25,
    carryMax: 30,
  };
}

export interface HireInputs {
  shown: boolean;
  /** it is still walking in from the door (or waiting at it) */
  walkingIn: boolean;
}

export interface HireOut {
  phase: HirePhase;
  entered: HirePhase | null;
  // 0..1 through the current timed phase (setDown, unpack, fold).
  k: number;
  beats: number;
  aborted: boolean;
}

export class HireScript {
  private readonly o: HireOut = { phase: 'waiting', entered: null, k: 0, beats: 0, aborted: false };
  private t = 0;
  private crossed = 0;

  constructor(readonly spec: HireSpec) {}

  get phase(): HirePhase {
    return this.o.phase;
  }

  abort(): void {
    if (this.o.phase === 'done') return;
    this.o.aborted = true;
    this.go('done');
  }

  step(dt: number, input: HireInputs): Readonly<HireOut> {
    const o = this.o;
    o.entered = null;
    o.beats = 0;
    if (o.phase === 'done') return o;
    this.t += dt;
    const s = this.spec;
    switch (o.phase) {
      case 'waiting':
        if (input.shown && input.walkingIn) this.go('carryIn');
        else if (input.shown || this.t > s.waitMax) {
          // it appeared without walking in (a pop-in), or never came: nothing to unpack in front of
          // anyone
          o.aborted = true;
          this.go('done');
        }
        break;
      case 'carryIn':
        if (!input.walkingIn || this.t > s.carryMax) this.go(s.setDown > 0 ? 'setDown' : 'unpack');
        break;
      case 'setDown':
        o.k = Math.min(1, this.t / s.setDown);
        if (this.t >= s.setDown) this.go('unpack');
        break;
      case 'unpack': {
        o.k = Math.min(1, this.t / s.unpack);
        const b = s.beats;
        this.beat(BEAT_LIDS, b.lids);
        this.beat(BEAT_NAMEPLATE, b.nameplate);
        this.beat(BEAT_TOUCH, b.touch);
        this.beat(BEAT_MONITOR, b.monitor);
        if (s.welcome) this.beat(BEAT_WELCOME, b.welcome);
        if (this.t >= s.unpack) this.go('fold');
        break;
      }
      case 'fold':
        o.k = Math.min(1, this.t / Math.max(0.001, s.fold));
        if (this.t >= s.fold) this.go('done');
        break;
    }
    return o;
  }

  private beat(bit: number, at: number): void {
    if (this.crossed & bit || this.t < at) return;
    this.crossed |= bit;
    this.o.beats |= bit;
  }

  private go(phase: HirePhase): void {
    // a phase left early (the unpack cut short by a timeout) still fires the beats it skipped
    if (this.o.phase === 'unpack' && phase !== 'unpack') {
      const all = BEAT_LIDS | BEAT_NAMEPLATE | BEAT_TOUCH | BEAT_MONITOR | (this.spec.welcome ? BEAT_WELCOME : 0);
      this.o.beats |= all & ~this.crossed;
      this.crossed |= all;
    }
    this.o.phase = phase;
    this.o.entered = phase;
    this.o.k = 0;
    this.t = 0;
  }
}

export type DeparturePhase = 'hold' | 'wave' | 'pickUp' | 'walk' | 'out' | 'done';

export interface DepartureSpec {
  delay: number;
  wave: number;
  pickUp: number;
  walkMax: number;
  out: number;
}

export function departureSpec(mode: 'full' | 'brief', delay = 0): DepartureSpec {
  const brief = mode === 'brief';
  return {
    delay: Math.max(0, delay),
    wave: brief ? 0 : 1.15,
    pickUp: brief ? 0.35 : 0.75,
    walkMax: 9,
    out: 0.6,
  };
}

export const GHOST_MAX_SECONDS = 18;
export const OUT_STEP_FROM = 0.3;

export interface DepartureOut {
  phase: DeparturePhase;
  entered: DeparturePhase | null;
  k: number;
  box: number;
  carry: boolean;
  scale: number;
  // world units stepped forward through the doorway.
  step: number;
}

export class DepartureScript {
  private readonly o: DepartureOut = {
    phase: 'hold',
    entered: null,
    k: 0,
    box: 0,
    carry: false,
    scale: 1,
    step: 0,
  };
  private t = 0;
  private life = 0;

  constructor(readonly spec: DepartureSpec) {}

  get phase(): DeparturePhase {
    return this.o.phase;
  }

  get done(): boolean {
    return this.o.phase === 'done';
  }

  hurry(): void {
    if (this.o.phase === 'out' || this.o.phase === 'done') return;
    this.go('out');
  }

  step(dt: number, input: { atDoor: boolean }): Readonly<DepartureOut> {
    const o = this.o;
    o.entered = null;
    if (o.phase === 'done') return o;
    this.t += dt;
    this.life += dt;
    const s = this.spec;
    if (this.life > GHOST_MAX_SECONDS && o.phase !== 'out') this.go('out');
    switch (o.phase) {
      case 'hold':
        if (this.t >= s.delay) this.go(s.wave > 0 ? 'wave' : 'pickUp');
        break;
      case 'wave':
        o.k = Math.min(1, this.t / s.wave);
        if (this.t >= s.wave) this.go('pickUp');
        break;
      case 'pickUp':
        o.k = Math.min(1, this.t / s.pickUp);
        o.box = o.k;
        o.carry = true;
        if (this.t >= s.pickUp) this.go('walk');
        break;
      case 'walk':
        o.box = 1;
        o.carry = true;
        if (input.atDoor || this.t > s.walkMax) this.go('out');
        break;
      case 'out': {
        o.k = Math.min(1, this.t / s.out);
        const u = Math.max(0, (o.k - OUT_STEP_FROM) / (1 - OUT_STEP_FROM));
        o.step = 0.32 * u;
        o.scale = 1 - u * u;
        if (this.t >= s.out) {
          o.scale = 0;
          this.go('done');
        }
        break;
      }
    }
    if (this.life > GHOST_MAX_SECONDS + s.out + 1) this.go('done');
    return o;
  }

  private go(phase: DeparturePhase): void {
    if (this.o.phase === 'done') return;
    this.o.phase = phase;
    this.o.entered = phase;
    this.o.k = 0;
    this.t = 0;
  }
}

export function popScale(k: number): number {
  const x = Math.min(1, Math.max(0, k));
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return Math.max(0, 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2);
}

export function bootLevel(k: number): number {
  const x = Math.min(1, Math.max(0, k));
  if (x < 0.35) return (x / 0.35) * 1.25;
  return 1 + 0.25 * (1 - (x - 0.35) / 0.65) ** 2;
}

export interface FlipPose {
  angle: number;
  lift: number;
  swapped: boolean;
}

export function nameplateFlip(k: number, out: FlipPose): FlipPose {
  const x = Math.min(1, Math.max(0, k));
  const eased = x * x * (3 - 2 * x);
  out.angle = eased * Math.PI * 2;
  out.lift = Math.sin(Math.PI * x) * 0.035;
  out.swapped = eased >= 0.5;
  return out;
}

/** how long the rename flip takes (seconds) */
export const NAMEPLATE_FLIP_SECONDS = 0.75;
export const UNPACK_POP_SECONDS = 0.34;
export const MONITOR_BOOT_SECONDS = 0.9;
