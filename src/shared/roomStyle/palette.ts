// Code-generated colour variants for the office shop: ONE model gives many items.

export const FAMILIES = ['wood', 'fabric', 'metal', 'pot'] as const;
export type FamilyId = (typeof FAMILIES)[number];

/** Which tone slot of a family a model material takes */
export type ToneRole = 'main' | 'dark' | 'light';

export interface Tone {
  id: string;
  name: string;
  main: string;
  dark: string;
  light: string;
  premium?: boolean;
}

const HEX = /^#[0-9A-Fa-f]{6}$/;

export const TONES: Readonly<Record<FamilyId, readonly Tone[]>> = {
  wood: [
    { id: 'birch', name: 'Birch', main: '#E8CFA6', dark: '#C9A87A', light: '#F3E3C6' },
    { id: 'ash', name: 'Ash', main: '#C8B79C', dark: '#A08F76', light: '#DDD0BC' },
    { id: 'whitewash', name: 'Whitewash', main: '#EDE3D2', dark: '#CBBFA8', light: '#F7F1E6' },
    {
      id: 'cherry',
      name: 'Cherry',
      main: '#B5653F',
      dark: '#7E3F26',
      light: '#CC8660',
      premium: true,
    },
    {
      id: 'walnut',
      name: 'Walnut',
      main: '#8A5A3B',
      dark: '#5E3B27',
      light: '#A97A58',
      premium: true,
    },
    {
      id: 'ebony',
      name: 'Ebony',
      main: '#4A3B32',
      dark: '#2E221B',
      light: '#6B5A4E',
      premium: true,
    },
  ],
  fabric: [
    { id: 'cream', name: 'Cream', main: '#EADFCB', dark: '#CDBFA5', light: '#F6EFE0' },
    { id: 'sage', name: 'Sage', main: '#8FA68A', dark: '#6E856A', light: '#AFC2AB' },
    { id: 'slate', name: 'Slate', main: '#6C7F96', dark: '#4F6076', light: '#8FA0B4' },
    { id: 'navy', name: 'Navy', main: '#3F5679', dark: '#2D3E5A', light: '#5E7599' },
    { id: 'terracotta', name: 'Terracotta', main: '#C97A5D', dark: '#A35C42', light: '#DA9C85' },
    { id: 'mustard', name: 'Mustard', main: '#D1A64A', dark: '#AA8230', light: '#E1C277' },
    { id: 'plum', name: 'Plum', main: '#7A5C7E', dark: '#5C435F', light: '#987C9C' },
    { id: 'charcoal', name: 'Charcoal', main: '#4D4A48', dark: '#363432', light: '#6E6A67' },
  ],
  metal: [
    { id: 'steel', name: 'Steel', main: '#C9D1D6', dark: '#8E9AA1', light: '#E3E8EB' },
    { id: 'black', name: 'Black', main: '#3A3A3C', dark: '#242426', light: '#58585B' },
    {
      id: 'brass',
      name: 'Brass',
      main: '#C9A24A',
      dark: '#9C7A2E',
      light: '#E0C27A',
      premium: true,
    },
    {
      id: 'bronze',
      name: 'Bronze',
      main: '#8A6A3A',
      dark: '#634A25',
      light: '#A98A5A',
      premium: true,
    },
    {
      id: 'copper',
      name: 'Copper',
      main: '#B8734D',
      dark: '#8C5232',
      light: '#D09574',
      premium: true,
    },
  ],
  pot: [
    { id: 'terracotta', name: 'Terracotta', main: '#C97A5D', dark: '#A35C42', light: '#DA9C85' },
    { id: 'cream', name: 'Cream', main: '#EFE6D2', dark: '#CFC3A8', light: '#F8F2E4' },
    { id: 'slate', name: 'Slate', main: '#6C7F96', dark: '#4F6076', light: '#8FA0B4' },
    { id: 'sage', name: 'Sage', main: '#8FA68A', dark: '#6E856A', light: '#AFC2AB' },
    { id: 'charcoal', name: 'Charcoal', main: '#4D4A48', dark: '#363432', light: '#6E6A67' },
  ],
};

export type PaintMap = Partial<Record<ToneRole, readonly string[]>>;

export function isFamily(v: unknown): v is FamilyId {
  return typeof v === 'string' && (FAMILIES as readonly string[]).includes(v);
}

export function toneOf(family: FamilyId, id: string): Tone | null {
  return TONES[family].find((t) => t.id === id) ?? null;
}

export function recolorFor(paint: PaintMap, tone: Tone): Record<string, string> {
  const out: Record<string, string> = {};
  for (const role of ['main', 'dark', 'light'] as const) {
    for (const material of paint[role] ?? []) out[material] = tone[role];
  }
  return out;
}

export function paletteIssues(): string[] {
  const out: string[] = [];
  for (const family of FAMILIES) {
    const seen = new Set<string>();
    for (const t of TONES[family]) {
      if (seen.has(t.id)) out.push(`${family}.${t.id}: duplicate tone`);
      seen.add(t.id);
      for (const key of ['main', 'dark', 'light'] as const) {
        if (!HEX.test(t[key])) out.push(`${family}.${t.id}.${key}: not #RRGGBB`);
      }
      if (!/^[a-z]+$/.test(t.id)) out.push(`${family}.${t.id}: tone ids are lower-case letters`);
    }
  }
  return out;
}
