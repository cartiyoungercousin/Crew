// Interface modes: "Crew" (the illustrated office) and "Professional" (an operations console)

export const UI_MODES = ['crew', 'pro'] as const;
export type UiMode = (typeof UI_MODES)[number];
export const DEFAULT_UI_MODE: UiMode = 'crew';

export const UI_MODE_LABEL: Readonly<Record<UiMode, string>> = {
  crew: 'Crew',
  pro: 'Professional',
};
export const UI_MODE_NOTE: Readonly<Record<UiMode, string>> = {
  crew: 'Illustrated office',
  pro: 'Operations console',
};

export const PRO_THEMES = ['dark', 'light', 'system'] as const;
export type ProTheme = (typeof PRO_THEMES)[number];
export const DEFAULT_PRO_THEME: ProTheme = 'dark';

export function isUiMode(v: unknown): v is UiMode {
  return typeof v === 'string' && (UI_MODES as readonly string[]).includes(v);
}

export function parseUiMode(v: unknown): UiMode {
  return isUiMode(v) ? v : DEFAULT_UI_MODE;
}

export function resolveProTheme(theme: ProTheme, systemDark: boolean): 'dark' | 'light' {
  return theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;
}

/** The strip's on/off switch and where the user dragged it (null = not placed yet */
export interface ProStrip {
  on: boolean;
  x: number | null;
  y: number | null;
}
export const DEFAULT_PRO_STRIP: ProStrip = { on: true, x: null, y: null };

const isCoordinate = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && Math.abs(v) <= 100_000;

export function isProStrip(v: unknown): v is ProStrip {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o['on'] === 'boolean' &&
    (o['x'] === null || isCoordinate(o['x'])) &&
    (o['y'] === null || isCoordinate(o['y'])) &&
    (o['x'] === null) === (o['y'] === null)
  );
}

export const STRIP_WIDTH = 304;
export const STRIP_HEADER_HEIGHT = 30;
export const STRIP_ROW_HEIGHT = 28;
export const STRIP_FOOTER_HEIGHT = 0;
export const STRIP_MAX_ROWS = 10;
export const STRIP_MIN_HEIGHT = STRIP_HEADER_HEIGHT + STRIP_ROW_HEIGHT;
// How much of the strip must stay on a screen when the screens change (a corner is enough to grab
// it)
export const STRIP_VISIBLE_MARGIN = 40;
/** The gap to the screen edge when the strip is placed for the first time */
export const STRIP_EDGE_GAP = 16;

export function stripHeight(rows: number, more: boolean): number {
  const shown = Math.max(1, Math.min(STRIP_MAX_ROWS, rows));
  return STRIP_HEADER_HEIGHT + shown * STRIP_ROW_HEIGHT + (more ? STRIP_ROW_HEIGHT : 0);
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function stripPlacement(
  saved: { x: number | null; y: number | null },
  size: { width: number; height: number },
  areas: readonly Box[],
  primary: Box,
): { x: number; y: number } {
  if (saved.x !== null && saved.y !== null) {
    const x = saved.x;
    const y = saved.y;
    const visible = areas.some(
      (a) =>
        x + size.width - STRIP_VISIBLE_MARGIN >= a.x &&
        x + STRIP_VISIBLE_MARGIN <= a.x + a.width &&
        y >= a.y &&
        y + STRIP_VISIBLE_MARGIN <= a.y + a.height,
    );
    if (visible) return { x, y };
  }
  return {
    x: Math.round(primary.x + primary.width - size.width - STRIP_EDGE_GAP),
    y: Math.round(primary.y + STRIP_EDGE_GAP),
  };
}

export function roomWord(mode: UiMode, plural = false): string {
  if (mode === 'pro') return plural ? 'Projects' : 'Project';
  return plural ? 'Rooms' : 'Room';
}

/** The colours a window shows before its page has drawn anything */
export interface WindowLook {
  app: string;
  panel: string;
}

export const CREW_LOOK: WindowLook = { app: '#f3e6d3', panel: '#fff9f0' };
/** Mirrors --c-app-bg and --c-panel in pro.tokens.css (pro.tokens.test.ts keeps them equal) */
export const PRO_LOOK: Readonly<Record<'dark' | 'light', WindowLook>> = {
  dark: { app: '#121518', panel: '#1a1e22' },
  light: { app: '#e3e7ea', panel: '#f3f5f7' },
};

export function windowLook(mode: UiMode, theme: ProTheme, systemDark: boolean): WindowLook {
  return mode === 'pro' ? PRO_LOOK[resolveProTheme(theme, systemDark)] : CREW_LOOK;
}

export function modeText(mode: UiMode, text: string): string {
  if (mode !== 'pro') return text;
  return text
    .replace(/\bRooms\b/g, 'Projects')
    .replace(/\bRoom\b/g, 'Project')
    .replace(/\brooms\b/g, 'projects')
    .replace(/\broom\b/g, 'project');
}
