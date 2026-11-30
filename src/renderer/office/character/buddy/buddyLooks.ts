// The three buddies' looks: palettes and per-species character numbers (how bouncy, how springy,
// how sleepy).

export const BUDDY_SPECIES = ['toffee', 'juniper', 'nimbus'] as const;
export type BuddySpecies = (typeof BUDDY_SPECIES)[number];

export function isBuddySpecies(value: unknown): value is BuddySpecies {
  return typeof value === 'string' && (BUDDY_SPECIES as readonly string[]).includes(value);
}

export function buddySpeciesOf(model: string | null | undefined): BuddySpecies | null {
  const m = /^buddy:([a-z0-9-]+)$/.exec(model ?? '');
  return m && isBuddySpecies(m[1]) ? m[1] : null;
}

export interface BuddyPalette {
  body: string;
  bodyTop?: string;
  /** Belly, muzzle, face mask */
  soft: string;
  /** Inner ears, bow tie, cuffs */
  accent: string;
  // Eyelids, when the temperament has them: close to the skin, so they read as lids and not as
  // make-up.
  lid?: string;
  eye: string;
  eyeGlow: string;
  blush: string;
  /** mouth line and brows */
  ink: string;
  // hands and feet.
  paw: string;
}

export interface BuddyTemperament {
  /** Breathing squash (fraction of the body's size) */
  breath: number;
  breathRate: number;
  /** Ears and tufts: spring stiffness (higher = crisper) and how much they swing */
  stiffness: number;
  wobble: number;
  float: number;
  /** eyelids resting this far down (0 = wide awake, Nimbus is dreamy) */
  lids: number;
  glance: readonly [number, number];
  /** How big a happy bounce is */
  bounce: number;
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
  },
};
