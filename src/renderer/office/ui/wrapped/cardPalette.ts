// The colours of the card in its two looks

import type { CardTheme } from './wrappedState';

export interface CardPalette {
  // The background gradient, top left to bottom right.
  bgFrom: string;
  bgTo: string;
  // A soft warm glow behind the hero.
  glow: string;
  edge: string;
  ink: string;
  ink2: string;
  hairline: string;
  /** The empty part of a bar */
  track: string;
  accent: string;
  accentSoft: string;
  /** The second and third share of the tokens: output, cached */
  output: string;
  cached: string;
  pill: string;
  // text on an agent's accent colour.
  onAccent: string;
}

export const PALETTES: Readonly<Record<CardTheme, CardPalette>> = {
  light: {
    bgFrom: '#fff9f0',
    bgTo: '#f6ecdd', // --c-sunken
    glow: 'rgba(240, 138, 93, 0.16)', // --c-primary
    edge: '#e8d7bf', // --c-border
    ink: '#4a3b32',
    ink2: '#67554a', // --c-text-2
    hairline: '#e8d7bf', // --c-border
    track: '#eadbc4',
    accent: '#f08a5d', // --c-primary
    accentSoft: 'rgba(240, 138, 93, 0.55)',
    output: '#e8c547', // --accent-butter
    cached: '#dcc8ae', // --c-line-strong
    pill: 'rgba(240, 138, 93, 0.18)',
    onAccent: '#4a3b32',
  },
  dark: {
    bgFrom: '#2c211b',
    bgTo: '#18110e',
    glow: 'rgba(240, 138, 93, 0.20)',
    edge: 'rgba(251, 241, 225, 0.14)',
    ink: '#fbf1e1', // --env-wall
    ink2: '#cdb9a3',
    hairline: 'rgba(251, 241, 225, 0.16)',
    track: 'rgba(251, 241, 225, 0.10)',
    accent: '#f59a72',
    accentSoft: 'rgba(245, 154, 114, 0.62)',
    output: '#e8c547',
    cached: 'rgba(226, 196, 160, 0.38)',
    pill: 'rgba(245, 154, 114, 0.22)',
    onAccent: '#3f3029', // --c-primary-text
  },
};

export const CARD_FONT =
  '"Figtree Variable", Figtree, "Segoe UI Variable", "Segoe UI", system-ui, sans-serif';
