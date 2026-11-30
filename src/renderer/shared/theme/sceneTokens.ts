// Surface albedo colours.
export const SURFACE = {
  floorTint: '#E3BE94',
  floorEdge: '#B98D63',
  deskTop: '#D9A877',
  deskDark: '#A9794F',
  wallA: '#FBF1E1',
  wallB: '#F5E7D2', // z = 0
  trim: '#FFF9EE',
  wainscot: '#EAD3B5',
  chairFabric: '#8FA9C4',
  neutral: '#DCD6CC',
  rugMain: '#9CC7BE',
  rugBorder: '#F6EBD8',
  leafLight: '#8CC98A',
  leafDark: '#5FA873',
  terracotta: '#E0906A',
  paper: '#FFFDF6',
  sticky: '#FFE7A3',
  filingCabinet: '#A9BFD6',
  outline: '#5A4636',
  curtain: '#F6C9B8',
  guardPost: '#8E9BEA',
  inboxSign: '#F6B26B',
  reviewSign: '#7CC9A2',
} as const;

export const KENNEY_METAL = {
  metal: '#DCD6CC',
  metalMedium: '#C7BFB2',
  metalDark: '#8E8579',
} as const;

export const UI = {
  appBg: '#F3E6D3',
  panel: '#FFF9F0',
  text: '#4A3B32',
  textSecondary: '#7A675A',
  textMuted: '#A8978A',
  primary: '#F08A5D',
  focus: '#5B9BD5',
} as const;

export const STATE = {
  working: { color: '#3FA7D6', tint: '#DDF1FA' },
  thinking: { color: '#9B7EDE', tint: '#ECE5FA' },
  waiting: { color: '#F5A623', tint: '#FFF0CF' },
  error: { color: '#E5484D', tint: '#FCE0E1' },
  done: { color: '#3DB87A', tint: '#DCF4E7' },
  idle: { color: '#A8978A', tint: '#F0E8DD' },
} as const;

export const AGENT_ACCENTS = [
  '#F28B82',
  '#F6B26B', // apricot
  '#E8C547', // butter
  '#7CC9A2', // mint
  '#74B9E8',
  '#8E9BEA', // periwinkle
  '#C19BE0', // lilac
  '#EE8FB8',
] as const;

export const SCREEN = {
  code: { fg: '#DFF3FF', bg: '#35507A' },
  terminal: { fg: '#C8F7D8', bg: '#2F5548' },
  idle: { fg: '#BFD6F2', bg: '#4A6892' },
} as const;

export type TimeOfDayName = 'morning' | 'day' | 'golden' | 'night';

export interface GradePreset {
  // White balance: a multiplier close to white (cool at dawn, warm at golden hour).
  tint: string;
  shadow: string;
  shadowLift: number;
  highlight: string;
  highlightAmount: number;
  contrast: number;
}

export interface AtmospherePreset {
  sun: string;
  /** Strength of the lit patch on the floor under each window (additive, 0 = none) */
  patch: number;
  /** Opacity of the faint beam between a window and its patch */
  beam: number;
  motes: number;
  /** How much the foot of each wall and the corners are shaded (0..1) */
  shade: number;
  // Cool glow of the monitors of occupied desks onto the desk and floor (0..1).
  monitor: number;
  grade: GradePreset;
}

export interface LightingPreset {
  keyColor: string;
  keyIntensity: number;
  keyOffset: [number, number, number];
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  window: string;
  floorPatch: number;
  background: string;
  /** Desk-lamp factor: 0 off, 0.6 golden hour, 1 night */
  lamps: number;
  saturation: number;
  atmosphere: AtmospherePreset;
}

export const LIGHTING_PRESETS: Readonly<Record<TimeOfDayName, LightingPreset>> = {
  morning: {
    keyColor: '#FFE6C4',
    keyIntensity: 1.5,
    keyOffset: [-8, 6, 4],
    hemiSky: '#FFF1DC',
    hemiGround: '#E9C9A4',
    hemiIntensity: 1.7,
    window: '#CFE9F7',
    floorPatch: 0.22,
    background: '#F6E7D3',
    lamps: 0,
    saturation: 1.06,
    atmosphere: {
      sun: '#FFE2B4',
      patch: 0.55,
      beam: 0.075,
      motes: 0.85,
      shade: 0.35,
      monitor: 0.05,
      grade: {
        tint: '#FBFCFF',
        shadow: '#4A4866',
        shadowLift: 0.05,
        highlight: '#FFE8D0',
        highlightAmount: 0.05,
        contrast: 1.03,
      },
    },
  },
  day: {
    keyColor: '#FFF3DC',
    keyIntensity: 1.7,
    keyOffset: [-7, 9, 2.5],
    hemiSky: '#FFF6E8',
    hemiGround: '#E6CDB0',
    hemiIntensity: 1.9,
    window: '#BFE3FF',
    floorPatch: 0.16,
    background: '#F3E6D3',
    lamps: 0,
    saturation: 1.06,
    atmosphere: {
      sun: '#FFF0C8',
      patch: 0.44,
      beam: 0.055,
      motes: 0.65,
      shade: 0.3,
      monitor: 0,
      grade: {
        tint: '#FFFFFF',
        shadow: '#3A2A20',
        shadowLift: 0.04,
        highlight: '#FFF4DC',
        highlightAmount: 0.03,
        contrast: 1.03,
      },
    },
  },
  golden: {
    keyColor: '#FFC487',
    keyIntensity: 1.5,
    keyOffset: [-9, 4.5, 1],
    hemiSky: '#FFD9B0',
    hemiGround: '#D9A882',
    hemiIntensity: 1.6,
    window: '#FFD3A1',
    floorPatch: 0.3,
    background: '#F1D9BF',
    lamps: 0.6,
    saturation: 1.06,
    atmosphere: {
      sun: '#FFB364',
      patch: 0.66,
      beam: 0.115,
      motes: 1,
      shade: 0.4,
      monitor: 0.35,
      grade: {
        tint: '#FFF8F0',
        shadow: '#5A3040',
        shadowLift: 0.06,
        highlight: '#FFC890',
        highlightAmount: 0.06,
        contrast: 1.04,
      },
    },
  },
  night: {
    keyColor: '#8FA6E0',
    keyIntensity: 0.35,
    keyOffset: [-7, 9, 2.5],
    hemiSky: '#5A6699',
    hemiGround: '#3B3A55',
    hemiIntensity: 1.1,
    window: '#2B3566',
    floorPatch: 0,
    background: '#2A2C44',
    lamps: 1,
    saturation: 0.95,
    atmosphere: {
      sun: '#8FA8EE',
      patch: 0.085,
      beam: 0.025,
      motes: 0,
      shade: 0.7,
      monitor: 1,
      grade: {
        tint: '#F4F7FF',
        shadow: '#1C2A4C',
        shadowLift: 0.08,
        highlight: '#FFC98A',
        highlightAmount: 0.04,
        contrast: 1.04,
      },
    },
  },
};

// Desk lamp light colour (point light and glow disc).
export const LAMP_COLOR = '#FFC98A';
export const SHADOW_LIFT = '#3A2A20';
