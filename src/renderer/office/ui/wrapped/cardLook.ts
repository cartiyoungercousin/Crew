import type { CardLayout } from '@shared/wrapped/formats';
import { PALETTES, type CardPalette } from './cardPalette';
import type { CardTheme } from './wrappedState';

export type Rgb = readonly [number, number, number];

export interface Band {
  at: number;
  width: number;
  alpha: number;
  rgb: Rgb;
  /** 0 a soft glow (satin), 1 a clean-edged one (polish) */
  hard: number;
}

export interface Foil {
  colors: readonly Rgb[];
  repeat: number;
  travel: number;
  alpha: number;
}

/** Colours that belong to the surface itself, point by point (cardMaterial.ts shimmerAt) */
export interface Shimmer {
  kind: 'play' | 'flash' | 'behind';
  colors: readonly Rgb[];
  travel: number;
  alpha: number;
}

export type EdgeKind =
  'prism' | 'plain' | 'line' | 'double' | 'split' | 'deco' | 'milgrain' | 'gilded';
export interface Edge {
  kind: EdgeKind;
  width: number;
  bright: string;
  dark: string;
  inlay: string | null;
}

export type PinShape =
  'flat' | 'drop' | 'round' | 'cut' | 'bean' | 'twin' | 'deco' | 'pearl' | 'crest' | 'gem';

export interface Shine {
  relief: number;
  /** How tight its glints are, and how strong */
  gloss: number;
  glints: number;
  lit: Rgb;
  shade: Rgb;
}

export interface CardLook extends CardPalette {
  inlay: string;
  shine: Shine;
  bands: readonly Band[];
  foil: Foil | null;
  /** The grounds a pattern may have besides the plain one: panes of glass, woods, layered metals */
  panes?: readonly string[];
  shimmer?: Shimmer;
  // The mug as a picture of light hanging in the card (the last crystal), instead of a print on it.
  hologram?: boolean;
  mugPlace?: Partial<Record<CardLayout, { x: number; y: number; size: number }>>;
  edge: Edge;
  pinShape: PinShape;
  mugTint: string;
  mugTinting: number;
  stone: boolean;
}

export interface Seed {
  base: CardTheme;
  ground: readonly [string, string];
  ink: string;
  ink2: string;
  accent: string;
  accentSoft: string;
  cached: string;
  output: string;
  // the light and the shade of this metal.
  glow: Rgb;
  dusk: Rgb;
  pin: string;
  floor: string;
  wall: string;
  coin: readonly [string, string];
  polish: readonly string[];
  polishAccent: readonly string[];
  mug: number;
  corner: string;
}

const css = (c: Rgb): string => c.join(', ');

// A whole palette from a few colours: the relief's light and shade take the metal's own warmth.
export function palette(s: Seed): CardPalette {
  const night = s.base === 'dark';
  const glow = css(s.glow);
  const dusk = css(s.dusk);
  return {
    ...PALETTES[s.base],
    bgFrom: s.ground[0],
    bgTo: s.ground[1],
    corner: s.corner,
    ink: s.ink,
    ink2: s.ink2,
    accent: s.accent,
    accentSoft: s.accentSoft,
    cached: s.cached,
    output: s.output,
    pin: s.pin,
    mug: s.mug,
    lit: `rgba(${glow}, ${night ? 0.5 : 0.95})`,
    cast: `rgba(${dusk}, ${night ? 0.62 : 0.34})`,
    castSoft: `rgba(${dusk}, ${night ? 0.3 : 0.16})`,
    cut: `rgba(${dusk}, ${night ? 0.72 : 0.42})`,
    lip: `rgba(${glow}, ${night ? 0.24 : 0.8})`,
    pocketFloor: s.floor,
    pocketWall: s.wall,
    coinBright: s.coin[0],
    coinDark: s.coin[1],
    polish: s.polish,
    polishAccent: s.polishAccent,
  };
}

/** The reflections of a satin sheet: one wide soft one, the dark of the room, and a thin second */
export const satin = (rgb: Rgb, dusk: Rgb, k: number): Band[] => [
  { at: 0.34, width: 0.3, alpha: 0.6 * k, rgb: dusk, hard: 0 },
  { at: 0, width: 0.34, alpha: k, rgb, hard: 0 },
  { at: 0.62, width: 0.13, alpha: 0.7 * k, rgb, hard: 0 },
];
/** A polished one: clean-edged bars, close together */
export const polished = (rgb: Rgb, dusk: Rgb, k: number): Band[] => [
  { at: 0.3, width: 0.24, alpha: 0.75 * k, rgb: dusk, hard: 0.3 },
  { at: 0, width: 0.17, alpha: k, rgb, hard: 0.75 },
  { at: 0.16, width: 0.035, alpha: 0.8 * k, rgb, hard: 0.9 },
  { at: 0.72, width: 0.09, alpha: 0.6 * k, rgb, hard: 0.75 },
];

export const GOLD: Foil = {
  colors: [
    [140, 92, 28],
    [214, 162, 62],
    [255, 240, 190],
    [226, 176, 78],
    [156, 104, 34],
    [236, 192, 96],
  ],
  repeat: 1.6,
  travel: 0.9,
  alpha: 0.85,
};

export interface Finishes {
  dark: CardLook;
  light?: CardLook;
}
