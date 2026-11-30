import type { RoomTheme, ThemeId } from '@shared/roomStyle/themes';
import { shade } from '../paintKit';

// A colour the paint kit made (it returns rgb()) as #rrggbb.
function hex(css: string): string {
  const m = /rgb\((\d+),(\d+),(\d+)\)/.exec(css);
  if (!m) return css;
  const h = (n: string): string => Math.round(Number(n)).toString(16).padStart(2, '0');
  return '#' + h(m[1]!) + h(m[2]!) + h(m[3]!);
}
import type { MatKey } from './parts';

export interface Layer {
  /** Height and how far it stands out from the wall, in metres */
  h: number;
  d: number;
  m: MatKey;
}

export type CapStyle = 'plain' | 'cove' | 'crown' | 'steel' | 'scallop' | 'log';

export interface WindowStyle {
  /** the frame's material, how many lights (panes) across and up, how wide a jamb and a mullion are */
  mat: MatKey;
  cols: number;
  rows: number;
  jamb: number;
  bar: number;
  /** A casing round the opening (its width; 0 = none) and what is over the head */
  casing: number;
  head: 'none' | 'lintel' | 'cornice';
  sill: 'plain' | 'deep' | 'stone';
  dressing: 'curtains' | 'drapes' | 'cafe' | 'roller' | 'shutters' | 'none';
  /** The cloth: a material name */
  cloth: MatKey;
  rod: MatKey | null;
  tieback: boolean;
  valance: 'none' | 'box' | 'scallop' | 'swag';
  hang: number;
  drop: number;
  extras: readonly ('herbs' | 'jars' | 'cushion' | 'ivy' | 'hanging' | 'flowers')[];
}

export type LightKind =
  'pendant' | 'globe' | 'edison' | 'linear' | 'lantern' | 'string' | 'bunting' | 'led' | 'pipe';

export interface LightsStyle {
  kind: LightKind;
  shade?: MatKey;
  /** The cord or the arm */
  cord?: MatKey;
  spacing?: number;
}

export type AboveStyle = 'beam' | 'duct' | 'pergola' | 'log';

export interface ShellStyle {
  baseboard: readonly Layer[];
  rail: readonly Layer[] | null;
  casing: 'plain' | 'blocks';
  casingMat: MatKey;
  cap: CapStyle;
  capMat: MatKey;
  window: WindowStyle;
  lights: readonly LightsStyle[];
  above: AboveStyle | null;
  aboveMat: MatKey;
  floorBorder: { m: MatKey; w: number; inset: number } | null;
  slabEdge: { top: MatKey; stripe: boolean } | null;
  menu: boolean;
  ladder: boolean;
  catDoor: boolean;
  palette: Readonly<Record<string, string>>;
}

const L = (h: number, d: number, m: MatKey): Layer => ({ h, d, m });

const BASE_WINDOW: WindowStyle = {
  mat: 'trim',
  cols: 2,
  rows: 2,
  jamb: 0.05,
  bar: 0.035,
  casing: 0.05,
  head: 'lintel',
  sill: 'plain',
  dressing: 'curtains',
  cloth: 'curtain',
  rod: 'woodDark',
  tieback: false,
  valance: 'none',
  hang: 0.5,
  drop: 0.3,
  extras: [],
};

export function shellStyleOf(id: ThemeId): ShellStyle {
  switch (id) {
    case 'starter':
      return {
        baseboard: [L(0.1, 0.05, 'trim'), L(0.025, 0.07, 'trim')],
        rail: [L(0.045, 0.085, 'trim')],
        casing: 'plain',
        casingMat: 'trim',
        cap: 'cove',
        capMat: 'trim',
        window: { ...BASE_WINDOW, cols: 2, rows: 3, tieback: true, rod: 'woodDark' },
        lights: [],
        above: null,
        aboveMat: 'trim',
        floorBorder: null,
        slabEdge: null,
        menu: false,
        ladder: false,
        catDoor: false,
        palette: {},
      };
    case 'studio':
      return {
        baseboard: [L(0.12, 0.04, 'woodDark'), L(0.03, 0.062, 'woodDark')],
        rail: [L(0.05, 0.085, 'woodDark')],
        casing: 'plain',
        casingMat: 'trim',
        cap: 'cove',
        capMat: 'trim',
        window: {
          ...BASE_WINDOW,
          mat: 'wood',
          cols: 3,
          rows: 4,
          jamb: 0.06,
          bar: 0.04,
          casing: 0.07,
          head: 'cornice',
          sill: 'deep',
          dressing: 'roller',
          cloth: 'kraft',
          rod: null,
          drop: 0.34,
          extras: ['jars'],
        },
        lights: [{ kind: 'string', spacing: 0.22 }],
        above: null,
        aboveMat: 'woodDark',
        floorBorder: null,
        slabEdge: null,
        menu: false,
        ladder: false,
        catDoor: false,
        palette: { wood: '#B67A45', woodDark: '#7E5232', kraft: '#D9B98A' },
      };
    case 'coffee':
      return {
        baseboard: [L(0.14, 0.045, 'woodDark'), L(0.03, 0.065, 'woodDark')],
        rail: [L(0.045, 0.085, 'woodDark'), L(0.012, 0.09, 'brass')],
        casing: 'blocks',
        casingMat: 'woodDark',
        cap: 'plain',
        capMat: 'woodDark',
        window: {
          ...BASE_WINDOW,
          mat: 'woodDark',
          cols: 3,
          rows: 4,
          jamb: 0.06,
          bar: 0.034,
          casing: 0.07,
          head: 'lintel',
          sill: 'deep',
          dressing: 'cafe',
          cloth: 'curtain',
          rod: 'brass',
          valance: 'scallop',
          extras: ['herbs'],
        },
        lights: [{ kind: 'pendant', shade: 'copper', cord: 'iron', spacing: 2.9 }],
        above: 'beam',
        aboveMat: 'woodDark',
        floorBorder: null,
        slabEdge: null,
        menu: true,
        ladder: false,
        catDoor: false,
        palette: { woodDark: '#4E321F', copper: '#C07B4E' },
      };
    case 'garden':
      return {
        baseboard: [L(0.12, 0.04, 'trim'), L(0.03, 0.062, 'trim')],
        rail: [L(0.04, 0.08, 'trim')],
        casing: 'plain',
        casingMat: 'trim',
        cap: 'cove',
        capMat: 'trim',
        window: {
          ...BASE_WINDOW,
          mat: 'trim',
          cols: 3,
          rows: 4,
          jamb: 0.045,
          bar: 0.026,
          casing: 0.055,
          head: 'cornice',
          sill: 'stone',
          dressing: 'none',
          rod: 'brass',
          extras: ['ivy', 'hanging', 'flowers'],
        },
        lights: [],
        above: 'pergola',
        aboveMat: 'trim',
        floorBorder: null,
        slabEdge: null,
        menu: false,
        ladder: false,
        catDoor: false,
        palette: { stone: '#D8D0BD' },
      };
    case 'modern':
      return {
        baseboard: [L(0.06, 0.022, 'iron')],
        rail: null,
        casing: 'plain',
        casingMat: 'iron',
        cap: 'plain',
        capMat: 'iron',
        window: {
          ...BASE_WINDOW,
          mat: 'iron',
          cols: 2,
          rows: 1,
          jamb: 0.04,
          bar: 0.03,
          casing: 0,
          head: 'none',
          sill: 'plain',
          dressing: 'roller',
          cloth: 'curtain',
          rod: null,
          drop: 0.36,
        },
        lights: [{ kind: 'linear', cord: 'iron' }, { kind: 'led' }],
        above: null,
        aboveMat: 'iron',
        floorBorder: null,
        slabEdge: null,
        menu: false,
        ladder: false,
        catDoor: false,
        palette: { iron: '#33373D' },
      };
    case 'library':
      return {
        baseboard: [
          L(0.18, 0.04, 'woodDark'),
          L(0.04, 0.065, 'woodDark'),
          L(0.02, 0.08, 'woodDark'),
        ],
        rail: [L(0.05, 0.09, 'woodDark'), L(0.012, 0.095, 'brass')],
        casing: 'blocks',
        casingMat: 'woodDark',
        cap: 'crown',
        capMat: 'woodDark',
        window: {
          ...BASE_WINDOW,
          mat: 'woodDark',
          cols: 3,
          rows: 4,
          jamb: 0.065,
          bar: 0.036,
          casing: 0.09,
          head: 'cornice',
          sill: 'deep',
          dressing: 'drapes',
          cloth: 'curtain',
          rod: 'brass',
          tieback: true,
          valance: 'swag',
          hang: 0.45,
          extras: ['cushion'],
        },
        lights: [{ kind: 'globe', shade: 'opal', cord: 'brass', spacing: 3.2 }],
        above: null,
        aboveMat: 'woodDark',
        floorBorder: null,
        slabEdge: null,
        menu: false,
        ladder: true,
        catDoor: false,
        palette: { woodDark: '#4A3020', opal: '#F4EBD5', cushion: '#7B2F3C' },
      };
    case 'evening':
      return {
        baseboard: [L(0.12, 0.04, 'trim'), L(0.03, 0.062, 'trim')],
        rail: [L(0.04, 0.085, 'trim'), L(0.01, 0.09, 'brass')],
        casing: 'plain',
        casingMat: 'trim',
        cap: 'cove',
        capMat: 'trim',
        window: {
          ...BASE_WINDOW,
          mat: 'trim',
          cols: 2,
          rows: 3,
          jamb: 0.05,
          bar: 0.03,
          casing: 0.06,
          head: 'cornice',
          sill: 'plain',
          dressing: 'drapes',
          cloth: 'curtain',
          rod: 'brass',
          tieback: true,
          valance: 'swag',
          hang: 0.45,
        },
        lights: [{ kind: 'globe', shade: 'opal', cord: 'brass', spacing: 3.0 }],
        above: null,
        aboveMat: 'trim',
        floorBorder: { m: 'carpetBorder', w: 0.12, inset: 0.0 },
        slabEdge: null,
        menu: false,
        ladder: false,
        catDoor: false,
        palette: { opal: '#F2E6FA', carpetBorder: '#8A82B0' },
      };
    case 'den':
      return {
        baseboard: [L(0.12, 0.04, 'trim'), L(0.03, 0.06, 'trim')],
        rail: [L(0.04, 0.08, 'trim')],
        casing: 'plain',
        casingMat: 'trim',
        cap: 'scallop',
        capMat: 'trim',
        window: {
          ...BASE_WINDOW,
          mat: 'trim',
          cols: 2,
          rows: 2,
          jamb: 0.06,
          bar: 0.04,
          casing: 0.06,
          head: 'cornice',
          sill: 'deep',
          dressing: 'curtains',
          cloth: 'curtain',
          rod: 'wood',
          valance: 'scallop',
          hang: 0.9,
          extras: ['cushion'],
        },
        lights: [{ kind: 'bunting', spacing: 0.3 }],
        above: null,
        aboveMat: 'trim',
        floorBorder: null,
        slabEdge: null,
        menu: false,
        ladder: false,
        catDoor: true,
        palette: { wood: '#B98A5E', cushion: '#F0A18A' },
      };
    case 'loft':
      return {
        baseboard: [L(0.08, 0.03, 'iron')],
        rail: [L(0.03, 0.07, 'iron')],
        casing: 'plain',
        casingMat: 'iron',
        cap: 'steel',
        capMat: 'iron',
        window: {
          ...BASE_WINDOW,
          mat: 'iron',
          cols: 3,
          rows: 4,
          jamb: 0.045,
          bar: 0.024,
          casing: 0,
          head: 'none',
          sill: 'stone',
          dressing: 'none',
          rod: null,
          extras: [],
        },
        lights: [{ kind: 'edison', cord: 'iron', spacing: 2.6 }, { kind: 'pipe' }],
        above: 'duct',
        aboveMat: 'steel',
        floorBorder: null,
        slabEdge: null,
        menu: false,
        ladder: false,
        catDoor: false,
        palette: { iron: '#2C3036', steel: '#B7BCC4', stone: '#B9B5AC', copper: '#C0794A' },
      };
    case 'penthouse':
      return {
        baseboard: [L(0.16, 0.04, 'stone'), L(0.02, 0.06, 'brass')],
        rail: [L(0.045, 0.085, 'trim'), L(0.012, 0.09, 'brass')],
        casing: 'blocks',
        casingMat: 'brass',
        cap: 'crown',
        capMat: 'trim',
        window: {
          ...BASE_WINDOW,
          mat: 'brass',
          cols: 2,
          rows: 4,
          jamb: 0.04,
          bar: 0.026,
          casing: 0.06,
          head: 'cornice',
          sill: 'stone',
          dressing: 'drapes',
          cloth: 'curtain',
          rod: 'brass',
          tieback: true,
          valance: 'swag',
          hang: 0.45,
        },
        lights: [{ kind: 'globe', shade: 'opal', cord: 'brass', spacing: 2.8 }],
        above: null,
        aboveMat: 'trim',
        floorBorder: { m: 'brass', w: 0.025, inset: 0.5 },
        slabEdge: null,
        menu: false,
        ladder: false,
        catDoor: false,
        palette: { stone: '#E8DFCC', opal: '#FFF4DA' },
      };
    case 'seaside':
      return {
        baseboard: [L(0.13, 0.04, 'trim'), L(0.03, 0.062, 'trim')],
        rail: [L(0.04, 0.08, 'trim')],
        casing: 'plain',
        casingMat: 'trim',
        cap: 'cove',
        capMat: 'trim',
        window: {
          ...BASE_WINDOW,
          mat: 'trim',
          cols: 3,
          rows: 4,
          jamb: 0.05,
          bar: 0.03,
          casing: 0.06,
          head: 'lintel',
          sill: 'deep',
          dressing: 'cafe',
          cloth: 'cream',
          rod: 'woodDark',
          extras: ['jars', 'hanging'],
        },
        lights: [{ kind: 'lantern', shade: 'bulb', cord: 'iron', spacing: 3.0 }],
        above: 'beam',
        aboveMat: 'trim',
        floorBorder: null,
        slabEdge: null,
        menu: false,
        ladder: false,
        catDoor: false,
        palette: { iron: '#2F3F4E', woodDark: '#7C6A55', cream: '#F1EADB' },
      };
    case 'sakura':
      return {
        baseboard: [L(0.1, 0.035, 'woodDark'), L(0.02, 0.055, 'woodDark')],
        rail: null,
        casing: 'plain',
        casingMat: 'woodDark',
        cap: 'plain',
        capMat: 'woodDark',
        window: {
          ...BASE_WINDOW,
          mat: 'woodDark',
          cols: 4,
          rows: 3,
          jamb: 0.055,
          bar: 0.028,
          casing: 0.05,
          head: 'lintel',
          sill: 'plain',
          dressing: 'roller',
          cloth: 'cream',
          rod: null,
          drop: 0.48,
          extras: ['flowers'],
        },
        lights: [{ kind: 'globe', shade: 'opal', cord: 'woodDark', spacing: 2.6 }],
        above: 'pergola',
        aboveMat: 'woodDark',
        floorBorder: null,
        slabEdge: null,
        menu: false,
        ladder: false,
        catDoor: false,
        palette: { woodDark: '#6B4A36', opal: '#FFF0E4', cream: '#F7EEDF', bloom: '#F0A9BC' },
      };
    case 'terracotta':
      return {
        baseboard: [L(0.14, 0.04, 'woodDark'), L(0.025, 0.06, 'woodDark')],
        rail: [L(0.04, 0.08, 'cream')],
        casing: 'blocks',
        casingMat: 'woodDark',
        cap: 'plain',
        capMat: 'cream',
        window: {
          ...BASE_WINDOW,
          mat: 'woodDark',
          cols: 2,
          rows: 3,
          jamb: 0.07,
          bar: 0.04,
          casing: 0.08,
          head: 'lintel',
          sill: 'stone',
          dressing: 'curtains',
          cloth: 'cream',
          rod: 'woodDark',
          hang: 0.6,
          extras: ['herbs', 'hanging'],
        },
        lights: [{ kind: 'pendant', shade: 'terracotta', cord: 'iron', spacing: 2.8 }],
        above: 'beam',
        aboveMat: 'woodDark',
        floorBorder: null,
        slabEdge: null,
        menu: false,
        ladder: false,
        catDoor: false,
        palette: { woodDark: '#5B3622', stone: '#E6D5BA', cream: '#F4E7D1', terracotta: '#C9704A' },
      };
    case 'lodge':
      return {
        baseboard: [L(0.16, 0.05, 'woodDark'), L(0.03, 0.07, 'woodDark')],
        rail: [L(0.05, 0.09, 'woodDark')],
        casing: 'plain',
        casingMat: 'woodDark',
        cap: 'log',
        capMat: 'woodDark',
        window: {
          ...BASE_WINDOW,
          mat: 'woodDark',
          cols: 2,
          rows: 3,
          jamb: 0.085,
          bar: 0.05,
          casing: 0.08,
          head: 'lintel',
          sill: 'deep',
          dressing: 'curtains',
          cloth: 'curtain',
          rod: 'woodDark',
          tieback: true,
          hang: 0.55,
          extras: ['cushion'],
        },
        lights: [{ kind: 'lantern', shade: 'bulb', cord: 'iron', spacing: 2.9 }],
        above: 'log',
        aboveMat: 'woodDark',
        floorBorder: null,
        slabEdge: null,
        menu: false,
        ladder: false,
        catDoor: false,
        palette: { woodDark: '#573820', iron: '#33302C', cushion: '#A53E3A' },
      };
    case 'observatory':
      return {
        baseboard: [L(0.16, 0.04, 'woodDark'), L(0.02, 0.06, 'brass')],
        rail: [L(0.045, 0.085, 'woodDark'), L(0.012, 0.09, 'brass')],
        casing: 'blocks',
        casingMat: 'brass',
        cap: 'crown',
        capMat: 'woodDark',
        window: {
          ...BASE_WINDOW,
          mat: 'brass',
          cols: 2,
          rows: 4,
          jamb: 0.045,
          bar: 0.026,
          casing: 0.06,
          head: 'cornice',
          sill: 'stone',
          dressing: 'drapes',
          cloth: 'curtain',
          rod: 'brass',
          tieback: true,
          valance: 'swag',
          hang: 0.45,
        },
        lights: [{ kind: 'globe', shade: 'opal', cord: 'brass', spacing: 2.6 }],
        above: null,
        aboveMat: 'woodDark',
        floorBorder: { m: 'brass', w: 0.03, inset: 0.45 },
        slabEdge: null,
        menu: false,
        ladder: true,
        catDoor: false,
        palette: { woodDark: '#45301F', opal: '#FFEFC4', stone: '#8A8FA8' },
      };
    case 'arcade':
      return {
        baseboard: [L(0.08, 0.03, 'iron')],
        rail: [L(0.028, 0.07, 'neon')],
        casing: 'plain',
        casingMat: 'iron',
        cap: 'steel',
        capMat: 'iron',
        window: {
          ...BASE_WINDOW,
          mat: 'iron',
          cols: 2,
          rows: 2,
          jamb: 0.05,
          bar: 0.034,
          casing: 0,
          head: 'none',
          sill: 'plain',
          dressing: 'roller',
          cloth: 'curtain',
          rod: null,
          drop: 0.4,
        },
        lights: [{ kind: 'led' }, { kind: 'string', spacing: 0.2 }],
        above: 'duct',
        aboveMat: 'iron',
        floorBorder: { m: 'neon', w: 0.02, inset: 0.35 },
        slabEdge: null,
        menu: false,
        ladder: false,
        catDoor: false,
        palette: { iron: '#23242F', steel: '#575B6B', neon: '#F25DA3' },
      };
    case 'treehouse':
      return {
        baseboard: [L(0.12, 0.05, 'woodDark'), L(0.03, 0.07, 'woodDark')],
        rail: [L(0.05, 0.085, 'woodDark')],
        casing: 'plain',
        casingMat: 'woodDark',
        cap: 'plain',
        capMat: 'woodDark',
        window: {
          ...BASE_WINDOW,
          mat: 'woodDark',
          cols: 2,
          rows: 2,
          jamb: 0.09,
          bar: 0.05,
          casing: 0.08,
          head: 'lintel',
          sill: 'deep',
          dressing: 'shutters',
          cloth: 'wood',
          rod: null,
          extras: ['ivy', 'hanging'],
        },
        lights: [{ kind: 'lantern', shade: 'bulb', cord: 'woodDark', spacing: 3.0 }],
        above: 'log',
        aboveMat: 'woodDark',
        floorBorder: null,
        slabEdge: null,
        menu: false,
        ladder: false,
        catDoor: false,
        palette: { wood: '#B27A45', woodDark: '#6A4A2B' },
      };
  }
}

export function paletteOf(theme: RoomTheme, style: ShellStyle): Record<string, string> {
  return {
    trim: theme.trim,
    trimLo: hex(shade(theme.trim, -0.12)),
    wainscot: theme.wainscot,
    curtain: theme.curtain,
    curtainLo: hex(shade(theme.curtain, -0.14)),
    curtainHi: hex(shade(theme.curtain, 0.1)),
    brass: '#C9A24B',
    brassLo: '#9C7A2E',
    iron: '#2E3238',
    steel: '#8F959E',
    wood: '#B98A5E',
    woodDark: '#7A5233',
    cream: '#F4EAD7',
    kraft: '#D9B98A',
    cushion: theme.curtain,
    terracotta: '#D9835D',
    leaf: '#6FA86A',
    leafLight: '#98C57C',
    bloom: '#F2B6C1',
    bloomGold: '#F2D26B',
    stone: '#CFC6B6',
    copper: '#C07B4E',
    opal: '#F4EBD5',
    dark: '#2A2420',
    pawDark: '#CDB898',
    ...style.palette,
  };
}

export const KIT_WAINSCOT_THEMES: readonly ThemeId[] = ['starter'];
