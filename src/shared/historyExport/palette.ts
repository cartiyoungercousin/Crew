// The colours of the exported pictures (the Mermaid classDefs, the SVG flowchart and the HTML
// report).

export interface Swatch {
  fill: string;
  stroke: string;
  text: string;
}

export interface Palette {
  page: string;
  card: string;
  line: string;
  ink: string;
  soft: string;
  faint: string;
  accent: string;
  prompt: Swatch;
  ok: Swatch;
  failed: Swatch;
  approval: Swatch;
  helper: Swatch;
  neutral: Swatch;
}

export const LIGHT: Palette = {
  page: '#fff9f0',
  card: '#ffffff',
  line: '#c9b093',
  ink: '#4a3b32',
  soft: '#7a675a',
  faint: '#a8978a',
  accent: '#d9744a',
  prompt: { fill: '#fdf0dc', stroke: '#c9a87a', text: '#4a3b32' },
  ok: { fill: '#dcf4e7', stroke: '#3d9b6b', text: '#1d4a33' },
  failed: { fill: '#fce0e1', stroke: '#c9494d', text: '#6b1f22' },
  approval: { fill: '#fff0cf', stroke: '#c98e1c', text: '#5e4208' },
  helper: { fill: '#ece5fa', stroke: '#8a6fd0', text: '#3f2d78' },
  neutral: { fill: '#f0e8dd', stroke: '#a8978a', text: '#4a3b32' },
};

export const DARK: Palette = {
  page: '#2a211c',
  card: '#352a23',
  line: '#7a675a',
  ink: '#f3e6d3',
  soft: '#cbb9a6',
  faint: '#a8978a',
  accent: '#f08a5d',
  prompt: { fill: '#4a3b2c', stroke: '#b9996c', text: '#f3e6d3' },
  ok: { fill: '#24402f', stroke: '#5cb888', text: '#dcf4e7' },
  failed: { fill: '#4d2528', stroke: '#e5757a', text: '#fce0e1' },
  approval: { fill: '#4a3a16', stroke: '#e0a73a', text: '#fff0cf' },
  helper: { fill: '#3a3052', stroke: '#a68ae0', text: '#ece5fa' },
  neutral: { fill: '#3f342c', stroke: '#a8978a', text: '#f3e6d3' },
};

export type Theme = 'light' | 'dark';
export const paletteOf = (theme: Theme): Palette => (theme === 'dark' ? DARK : LIGHT);
