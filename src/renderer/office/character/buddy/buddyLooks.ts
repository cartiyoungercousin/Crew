// The buddies' looks: palettes and per-species character numbers (how bouncy, how springy, how
// sleepy).

export const BUDDY_SPECIES = [
  'toffee',
  'juniper',
  'nimbus',
  'maple',
  'flurry',
  'puddle',
  'smudge',
  'posy',
] as const;
export type BuddySpecies = (typeof BUDDY_SPECIES)[number];

export function isBuddySpecies(value: unknown): value is BuddySpecies {
  return typeof value === 'string' && (BUDDY_SPECIES as readonly string[]).includes(value);
}

/** The body a `proc` character's model names (`buddy:toffee` -> 'toffee'), or null */
export function buddySpeciesOf(model: string | null | undefined): BuddySpecies | null {
  const m = /^buddy:([a-z0-9-]+)$/.exec(model ?? '');
  return m && isBuddySpecies(m[1]) ? m[1] : null;
}

// the colours of a buddy's theme prop (a scarf, a beanie, a mushroom cap, headphones, a flower
// crown).
export interface BuddyPropColors {
  main: string;
  trim: string;
  extra?: string;
  alt?: string;
}

export interface BuddyPalette {
  body: string;
  bodyTop?: string;
  // Belly, muzzle, face mask.
  soft: string;
  accent: string;
  lid?: string;
  eye: string;
  /** A warm glow at the bottom of each eye */
  eyeGlow: string;
  eyeRim?: string;
  blush: string;
  ink: string;
  paw: string;
  /** Feet, when they differ from the hands (Flurry's coral feet under raspberry mittens) */
  foot?: string;
  prop?: BuddyPropColors;
}

export interface BuddyTemperament {
  breath: number;
  breathRate: number;
  /** Ears and tufts: spring stiffness (higher = crisper) and how much they swing */
  stiffness: number;
  wobble: number;
  // The head's own slow float (rig units), the cloud's drift.
  float: number;
  lids: number;
  /** Seconds between idle glances around the room (min, max) */
  glance: readonly [number, number];
  /** How big a happy bounce is */
  bounce: number;
  swish: number;
  swishRate: number;
  puff: number;
  /** A head bob to music only it can hear (radians; Smudge in its headphones) */
  groove: number;
  /** Nose wiggles per minute, about (0 = a still nose; Posy sniffs) */
  sniff: number;
}

export const BUDDY_PALETTES: Readonly<Record<BuddySpecies, BuddyPalette>> = {
  toffee: {
    body: '#e07b4f',
    soft: '#f7dcc0',
    accent: '#f2a07c',
    eye: '#3a221c',
    eyeGlow: '#a8562f',
    blush: '#f0857a',
    ink: '#5b2f22',
    paw: '#f3cfae',
  },
  juniper: {
    body: '#30383b',
    soft: '#d6efe6',
    accent: '#1fa486',
    eye: '#172023',
    eyeGlow: '#1c7a66',
    blush: '#f0a49b',
    ink: '#1b2427',
    paw: '#3c4649',
  },
  nimbus: {
    body: '#5e8ef7',
    bodyTop: '#a77cf2',
    soft: '#eef0ff',
    accent: '#7a6fe2',
    lid: '#9a93f6',
    eye: '#2a2150',
    eyeGlow: '#6c6ad8',
    blush: '#ff9ccc',
    ink: '#3a2f6b',
    paw: '#eae6ff',
  },
  maple: {
    body: '#c9582e',
    soft: '#fbead6',
    accent: '#f6c3a4',
    eye: '#2e1a14',
    eyeGlow: '#9a4a28',
    blush: '#ef8a78',
    ink: '#4a2418',
    paw: '#5a3326',
    prop: { main: '#4f7d4b', trim: '#f3e2c2' },
  },
  flurry: {
    body: '#466184',
    soft: '#fbf6ec',
    accent: '#f28c5a',
    eye: '#1d2637',
    eyeGlow: '#4f6f9e',
    blush: '#f5a3a8',
    ink: '#2a3346',
    paw: '#d9466f',
    foot: '#f28c5a',
    prop: { main: '#d9466f', trim: '#f6eee2' },
  },
  puddle: {
    body: '#7fae5e',
    soft: '#eef4cf',
    accent: '#9cc477',
    eye: '#22301b',
    eyeGlow: '#5f8a3e',
    blush: '#f2b08e',
    ink: '#2f4223',
    paw: '#8cbc6a',
    prop: { main: '#9b5a3a', trim: '#f6ead2', extra: '#e8d2b0' },
  },
  smudge: {
    body: '#8f8ba3',
    soft: '#f1ecf4',
    accent: '#c9b8d6',
    lid: '#6a6480',
    eye: '#1e1a29',
    eyeGlow: '#7a6ab0',
    eyeRim: '#e3dbea',
    blush: '#f0a0b4',
    ink: '#2c2838',
    paw: '#4d4760',
    prop: { main: '#efb43c', trim: '#3b3548', extra: '#fbe7b0' },
  },
  posy: {
    body: '#f3b2c1',
    soft: '#fff3ea',
    accent: '#ec8aa3',
    eye: '#3b1f2c',
    eyeGlow: '#b04f72',
    blush: '#f27d93',
    ink: '#5c2a3c',
    paw: '#fbe6e8',
    prop: { main: '#ffffff', trim: '#f7c948', extra: '#6dae5a', alt: '#8cc6f2' },
  },
};

export const BUDDY_TEMPERAMENT: Readonly<Record<BuddySpecies, BuddyTemperament>> = {
  // soft and squishy, a slow thoughtful breath, floppy ears
  toffee: {
    breath: 0.03,
    breathRate: 2.1,
    stiffness: 70,
    wobble: 1,
    float: 0,
    lids: 0,
    glance: [3, 7],
    bounce: 1,
    swish: 0,
    swishRate: 0,
    puff: 0,
    groove: 0,
    sniff: 0,
  },
  // crisp: small, quick, tidy motions and stiff ears
  juniper: {
    breath: 0.014,
    breathRate: 2.6,
    stiffness: 190,
    wobble: 0.45,
    float: 0,
    lids: 0,
    glance: [2.5, 5],
    bounce: 0.7,
    swish: 0,
    swishRate: 0,
    puff: 0,
    groove: 0,
    sniff: 0,
  },
  // airy: a slow drift of the whole head, a long breath, sleepy lids
  nimbus: {
    breath: 0.025,
    breathRate: 1.4,
    stiffness: 45,
    wobble: 0.8,
    float: 0.012,
    lids: 0.15,
    glance: [4, 9],
    bounce: 1.2,
    swish: 0,
    swishRate: 0,
    puff: 0,
    groove: 0,
    sniff: 0,
  },
  // curious and quick: alert glances, springy ears, a big tail that never quite stops swishing
  maple: {
    breath: 0.022,
    breathRate: 2.3,
    stiffness: 105,
    wobble: 0.95,
    float: 0,
    lids: 0,
    glance: [1.8, 4.5],
    bounce: 1.1,
    swish: 0.22,
    swishRate: 2.0,
    puff: 0,
    groove: 0,
    sniff: 0,
  },
  // bundled up and steady: a calm breath, a stiff little crest, a tail that flicks
  flurry: {
    breath: 0.02,
    breathRate: 1.9,
    stiffness: 140,
    wobble: 0.7,
    float: 0,
    lids: 0,
    glance: [3, 7],
    bounce: 0.9,
    swish: 0.1,
    swishRate: 3.2,
    puff: 0,
    groove: 0,
    sniff: 0,
  },
  // unhurried and content: a slow breath that puffs its throat, slow glances, a wobbly cap
  puddle: {
    breath: 0.016,
    breathRate: 1.5,
    stiffness: 55,
    wobble: 0.75,
    float: 0,
    lids: 0,
    glance: [4, 9],
    bounce: 1.3,
    swish: 0,
    swishRate: 0,
    puff: 0.45,
    groove: 0,
    sniff: 0,
  },
  // the night owl: sleepy lids, a lazy tail, nodding along to whatever is in its headphones
  smudge: {
    breath: 0.02,
    breathRate: 1.7,
    stiffness: 85,
    wobble: 0.85,
    float: 0,
    lids: 0.13,
    glance: [3, 8],
    bounce: 0.95,
    swish: 0.14,
    swishRate: 1.2,
    puff: 0,
    groove: 0.045,
    sniff: 0,
  },
  // sunny and bouncy: a quick breath, long floppy ears, a busy nose and a wiggly cottontail
  posy: {
    breath: 0.026,
    breathRate: 2.8,
    stiffness: 52,
    wobble: 1.2,
    float: 0,
    lids: 0,
    glance: [1.8, 4],
    bounce: 1.5,
    swish: 0.16,
    swishRate: 4.2,
    puff: 0,
    groove: 0,
    sniff: 9,
  },
};
