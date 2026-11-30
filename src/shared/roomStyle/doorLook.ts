import type { RoomTheme } from './themes';

export interface DoorLook {
  leaf: string;
  /** The leaf a little lighter, for the pointer being on the door */
  leafHover: string;
  /** The raised panels on the leaf (a touch darker) */
  inset: string;
  handle: string;
  /** The sign plate over the door, the frame round it (the theme's trim) and the letters on it */
  plate: string;
  plateEdge: string;
  ink: string;
  // The dark doorway behind an open door.
  doorway: string;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

export function parseHex(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [0, 0, 0];
  const n = parseInt(m[1] as string, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function toHex(rgb: readonly [number, number, number]): string {
  return `#${rgb
    .map((v) =>
      Math.round(Math.min(255, Math.max(0, v)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`.toUpperCase();
}

export function luminance(hex: string): number {
  const lin = (c: number): number => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = parseHex(hex);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export function toHsl(hex: string): [number, number, number] {
  const [r8, g8, b8] = parseHex(hex);
  const r = r8 / 255;
  const g = g8 / 255;
  const b = b8 / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}

export function fromHsl(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] =
    h < 60
      ? [c, x, 0]
      : h < 120
        ? [x, c, 0]
        : h < 180
          ? [0, c, x]
          : h < 240
            ? [0, x, c]
            : h < 300
              ? [x, 0, c]
              : [c, 0, x];
  return toHex([(r + m) * 255, (g + m) * 255, (b + m) * 255]);
}

// `a` moved `t` (0..1) of the way to `b`.
export function mixHex(a: string, b: string, t: number): string {
  const [ar, ag, ab] = parseHex(a);
  const [br, bg, bb] = parseHex(b);
  const k = clamp01(t);
  return toHex([ar + (br - ar) * k, ag + (bg - ag) * k, ab + (bb - ab) * k]);
}

const LEAF_CONTRAST_AIM = 2.6;
const CASING_CONTRAST_MIN = 1.7;
/** The lightnesses the leaf may take (HSL), dark wood to pale paint */
const LEAF_LIGHTNESS = [0.34, 0.4, 0.46, 0.52, 0.6, 0.68, 0.76, 0.84] as const;
const CREAM = '#FFF3DC';
const INK = '#2A2018';
const BRASS = '#D9AE52';
const BRONZE = '#4A3320';

export const wallColourOf = (theme: RoomTheme, wall: 'x0' | 'z0'): string =>
  wall === 'x0' ? theme.wallA.color : theme.wallB.color;

export function doorLook(theme: RoomTheme, wall: 'x0' | 'z0'): DoorLook {
  const wallColour = wallColourOf(theme, wall);
  const [hue, sat] = toHsl(theme.wainscot);
  const s = Math.min(0.55, Math.max(0.1, sat));
  let leaf = fromHsl(hue, s, LEAF_LIGHTNESS[0]);
  let bestGap = Number.POSITIVE_INFINITY;
  for (const l of LEAF_LIGHTNESS) {
    const candidate = fromHsl(hue, s, l);
    const casing = contrast(candidate, theme.trim);
    const gap =
      Math.abs(contrast(candidate, wallColour) - LEAF_CONTRAST_AIM) +
      Math.max(0, CASING_CONTRAST_MIN - casing) * 4;
    if (gap < bestGap) {
      bestGap = gap;
      leaf = candidate;
    }
  }
  const [lh, ls, ll] = toHsl(leaf);
  // the raised panels: a touch darker than the leaf, or lighter on a dark one (so they show on
  // both)
  const inset = fromHsl(lh, ls, clamp01(ll + (ll < 0.45 ? 0.07 : -0.09)));
  const leafHover = fromHsl(lh, ls, clamp01(ll + 0.09));
  // brass when it shows on the leaf, else whichever of cream and dark bronze shows best
  const handle =
    contrast(BRASS, leaf) >= 2
      ? BRASS
      : contrast(CREAM, leaf) >= contrast(BRONZE, leaf)
        ? CREAM
        : BRONZE;
  // the sign: dark letters on a cream plate against a dark wall, cream letters on a dark plate
  // against a light one
  const lightWall = luminance(wallColour) >= 0.3;
  const plate = lightWall ? fromHsl(lh, Math.min(0.35, ls), 0.17) : mixHex(CREAM, theme.trim, 0.25);
  const ink = lightWall ? CREAM : INK;
  return {
    leaf,
    leafHover,
    inset,
    handle,
    plate,
    plateEdge: theme.trim,
    ink,
    doorway: '#1F1712',
  };
}
