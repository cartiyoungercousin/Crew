export const PROP_KINDS = ['globe', 'plant', 'coffee', 'clock', 'lamps'] as const;
export type PropKind = (typeof PROP_KINDS)[number];

export const PROP_LABELS: Readonly<Record<PropKind, string>> = {
  globe: 'Globe',
  plant: 'Plant',
  coffee: 'Coffee machine',
  clock: 'Wall clock',
  lamps: 'Lamp',
};

export const PROP_HINTS: Readonly<Record<PropKind, string>> = {
  globe: 'Click to spin',
  plant: 'Click to give it a shake',
  coffee: 'Click to brew',
  clock: 'Click to watch time fly',
  lamps: 'Click to switch the lamps',
};

export const hoverText = (kind: PropKind, extra: string | null = null): string =>
  `${PROP_LABELS[kind]} · ${extra ?? PROP_HINTS[kind]}`;

/** `x` eased toward 0 at `rate` per second (exponential, frame-rate independent) */
export const decay = (x: number, dt: number, rate: number): number =>
  Math.abs(x) < 1e-4 ? 0 : x * Math.exp(-Math.max(0, dt) * rate);

export const GLOBE = { kick: 3.4, max: 8, friction: 1.1, quarter: Math.PI / 2 } as const;

export const globeKick = (extra: number): number => Math.min(GLOBE.max, extra + GLOBE.kick);
export const globeSettled = (extra: number): boolean => extra < 0.02;

export const RUSTLE = { kick: 0.85, rate: 1.9, angle: 0.11, hz: 2.6 } as const;

export const rustleKick = (a: number): number => Math.min(1, a + RUSTLE.kick);
export const rustleAngle = (a: number, t: number): number =>
  a * RUSTLE.angle * Math.sin(t * RUSTLE.hz * Math.PI * 2);

export type CoffeePhase = 'idle' | 'brewing' | 'ready';
export interface CoffeeState {
  phase: CoffeePhase;
  /** Seconds in this phase */
  t: number;
}
export const COFFEE = { brew: 3.4, ready: 30 } as const;
export const coffeeIdle = (): CoffeeState => ({ phase: 'idle', t: 0 });

export type CoffeeEvent = 'brew' | 'grab' | 'busy';
export function coffeePoke(s: CoffeeState): { state: CoffeeState; event: CoffeeEvent } {
  if (s.phase === 'idle') return { state: { phase: 'brewing', t: 0 }, event: 'brew' };
  if (s.phase === 'ready') return { state: coffeeIdle(), event: 'grab' };
  return { state: s, event: 'busy' };
}

export function coffeeStep(s: CoffeeState, dt: number): CoffeeState {
  if (s.phase === 'idle') return s;
  const t = s.t + Math.max(0, dt);
  if (s.phase === 'brewing')
    return t >= COFFEE.brew ? { phase: 'ready', t: 0 } : { phase: 'brewing', t };
  return t >= COFFEE.ready ? coffeeIdle() : { phase: 'ready', t };
}

// The steam over the machine, 0..1: it builds while brewing, thins after, and a ready mug leaves a
// thread
export function steamAmount(s: CoffeeState): number {
  if (s.phase === 'idle') return 0;
  if (s.phase === 'brewing') return Math.min(1, s.t / 0.8) * 0.9 + 0.1;
  return Math.max(0.12, 0.7 * Math.exp(-s.t * 0.5));
}

export function mugFill(s: CoffeeState): number {
  if (s.phase === 'idle') return 0;
  if (s.phase === 'brewing') return Math.min(1, Math.max(0, (s.t - 0.6) / (COFFEE.brew - 0.6)));
  return 1;
}

export const coffeeAnimating = (s: CoffeeState): boolean =>
  s.phase === 'brewing' || (s.phase === 'ready' && steamAmount(s) > 0.14);

export const coffeeHint = (s: CoffeeState): string =>
  s.phase === 'idle'
    ? PROP_HINTS.coffee
    : s.phase === 'brewing'
      ? 'Brewing…'
      : 'Mug is ready, click to take it';

export const coffeeFeedback = (event: CoffeeEvent): string =>
  event === 'brew' ? 'Brewing…' : event === 'grab' ? 'Enjoy!' : 'Almost ready';

export const WHIRL = { seconds: 1.7, turns: 9 } as const;

export function whirlOffset(t: number): number {
  if (t >= WHIRL.seconds) return 0;
  const u = Math.max(0, t) / WHIRL.seconds;
  const eased = 1 - Math.pow(1 - u, 3);
  return Math.PI * 2 * WHIRL.turns * eased;
}

// The user's say over the room lights: forced on or off, or null for the room's own schedule (dusk
// to dawn)
export type LampSwitch = 'on' | 'off' | null;

/** A click flips what the lamps look like right now (lit means more than half) */
export const lampToggle = (shown: number): LampSwitch => (shown > 0.5 ? 'off' : 'on');

export const lampTarget = (sw: LampSwitch, auto: number): number =>
  sw === 'on' ? 1 : sw === 'off' ? 0 : auto;

// the level the lamps show a frame later: they fade over about half a second (at once with reduced
// motion)
export function lampFollow(shown: number, target: number, dt: number, reduced: boolean): number {
  if (reduced || Math.abs(target - shown) < 0.002) return target;
  return shown + (target - shown) * (1 - Math.exp(-Math.max(0, dt) * 6));
}

export const lampsExpire = (before: string | null, now: string): boolean =>
  before !== null && before !== now;

export const lampFeedback = (sw: LampSwitch): string =>
  sw === 'on' ? 'Lamps on' : sw === 'off' ? 'Lamps off' : 'Lamps on their own';
