type RewardId = string;

export const THEME_IDS = [
  'starter',
  'studio',
  'coffee',
  'garden',
  'modern',
  'library',
  'evening',
  'den',
  'loft',
  'penthouse',
] as const;
export type LevelThemeId = (typeof THEME_IDS)[number];

export const REWARD_THEME_IDS = ['treehouse'] as const;
export type RewardThemeId = (typeof REWARD_THEME_IDS)[number];

export type ThemeId = LevelThemeId | RewardThemeId;

export type WallPattern =
  'none' | 'brick' | 'books' | 'slats' | 'stripes' | 'dots' | 'concrete' | 'tiles' | 'timber';
export type FloorPattern =
  'parquet' | 'planks' | 'checker' | 'tiles' | 'concrete' | 'carpet' | 'marble' | 'boards';

export interface WallLook {
  color: string;
  pattern: WallPattern;
  accent: string;
  canopy?: boolean;
}

export interface FloorLook {
  pattern: FloorPattern;
  color: string;
  // the second colour (the other tile of a checker, the veins of marble).
  accent: string;
  /** The floor slab's side */
  edge: string;
}

export interface RoomTheme {
  id: ThemeId;
  level: number;
  reward?: RewardId;
  fx?: 'treehouse';
  name: string;
  wallA: WallLook;
  wallB: WallLook;
  wainscot: string;
  // Rail, baseboard, door casing, window frames and the cap along the wall tops.
  trim: string;
  curtain: string;
  // The big round rug under the globe and the long one under the inbox: the body and its stripe.
  rug: { body: string; stripe: string };
  floor: FloorLook;
  // The light turns a little toward this colour (the key light and the fill; no extra light is
  // added)
  tint: string;
  tintMix: number;
  /** Three colours for the picker's swatch: wall, floor, accent */
  swatch: readonly [string, string, string];
}

const plain = (color: string): WallLook => ({ color, pattern: 'none', accent: color });

export const ROOM_THEMES: readonly RoomTheme[] = [
  {
    id: 'starter',
    level: 1,
    name: 'Starter office',
    wallA: plain('#FBF1E1'),
    wallB: plain('#F5E7D2'),
    wainscot: '#EAD3B5',
    trim: '#FFF9EE',
    curtain: '#F6C9B8',
    rug: { body: '#9CC7BE', stripe: '#F6EBD8' },
    floor: { pattern: 'parquet', color: '#E3BE94', accent: '#E3BE94', edge: '#B98D63' },
    tint: '#FFFFFF',
    tintMix: 0,
    swatch: ['#F5E7D2', '#E3BE94', '#F6C9B8'],
  },
  {
    id: 'studio',
    level: 2,
    name: 'Cozy studio',
    wallA: { color: '#F5D9B8', pattern: 'stripes', accent: '#EFCDA6' },
    wallB: { color: '#F2D2AA', pattern: 'stripes', accent: '#E9C298' },
    wainscot: '#C98F5C',
    trim: '#FFF1DB',
    curtain: '#E39B4F',
    rug: { body: '#C98A5E', stripe: '#F6E3C8' },
    floor: { pattern: 'planks', color: '#D9A266', accent: '#C58B52', edge: '#9C6B40' },
    tint: '#FFC98A',
    tintMix: 0.1,
    swatch: ['#F2D2AA', '#D9A266', '#E39B4F'],
  },
  {
    id: 'coffee',
    level: 3,
    name: 'Coffee house',
    wallA: plain('#E2C3A0'),
    wallB: { color: '#C2694A', pattern: 'brick', accent: '#EBD9C0' },
    wainscot: '#5E3C29',
    trim: '#F6E6CC',
    curtain: '#8C5A3C',
    rug: { body: '#5E8C7B', stripe: '#EDE0C8' },
    floor: { pattern: 'checker', color: '#EEE1C8', accent: '#B58C66', edge: '#7A5438' },
    tint: '#FFC590',
    tintMix: 0.1,
    swatch: ['#C2694A', '#8A5C3E', '#EDDFC6'],
  },
  {
    id: 'garden',
    level: 4,
    name: 'Garden room',
    wallA: plain('#D6E8CC'),
    wallB: { color: '#E1EED5', pattern: 'stripes', accent: '#D0E3C3' },
    wainscot: '#F6F8EE',
    trim: '#FDFEF8',
    curtain: '#A9D19A',
    rug: { body: '#8FBF8A', stripe: '#F6F8EC' },
    floor: { pattern: 'parquet', color: '#F0E0BC', accent: '#F0E0BC', edge: '#C9B184' },
    tint: '#EFFFD8',
    tintMix: 0.1,
    swatch: ['#D6E8CC', '#F0E0BC', '#A9D19A'],
  },
  {
    id: 'modern',
    level: 5,
    name: 'Modern workspace',
    wallA: plain('#ECE9E3'),
    wallB: { color: '#E7EAEC', pattern: 'slats', accent: '#CDAE86' },
    wainscot: '#D6D3CC',
    trim: '#454A52',
    curtain: '#9CB0C3',
    rug: { body: '#7F93A8', stripe: '#E7E9EC' },
    floor: { pattern: 'tiles', color: '#DCD9D2', accent: '#BFBAB0', edge: '#8F8A80' },
    tint: '#E6F0FF',
    tintMix: 0.1,
    swatch: ['#E7EAEC', '#D3CFC7', '#CDAE86'],
  },
  {
    id: 'library',
    level: 6,
    name: 'Library lounge',
    wallA: plain('#5E7A66'),
    wallB: { color: '#5B3E2B', pattern: 'books', accent: '#C9A36B' },
    wainscot: '#4A3224',
    trim: '#8A6244',
    curtain: '#8E4650',
    rug: { body: '#8A4650', stripe: '#D9B97F' },
    floor: { pattern: 'parquet', color: '#92623D', accent: '#92623D', edge: '#5E3C26' },
    tint: '#FFC684',
    tintMix: 0.14,
    swatch: ['#5E7A66', '#92623D', '#8E4650'],
  },
  {
    id: 'evening',
    level: 7,
    name: 'Evening studio',
    wallA: { color: '#6C6F9E', pattern: 'stripes', accent: '#6366A0' },
    wallB: { color: '#7A6798', pattern: 'stripes', accent: '#705D8F' },
    wainscot: '#454872',
    trim: '#E4D3EE',
    curtain: '#D08C9C',
    rug: { body: '#8F6FB0', stripe: '#E6D6EE' },
    floor: { pattern: 'carpet', color: '#76709A', accent: '#665F8C', edge: '#4B456C' },
    tint: '#D9C6F4',
    tintMix: 0.12,
    swatch: ['#6C6F9E', '#76709A', '#D08C9C'],
  },
  {
    id: 'den',
    level: 8,
    name: 'Creature den',
    wallA: { color: '#BEDCD5', pattern: 'dots', accent: '#CFE6E0' },
    wallB: { color: '#C8E2DA', pattern: 'dots', accent: '#D8EBE5' },
    wainscot: '#F5E8D2',
    trim: '#FFF7E8',
    curtain: '#F0A18A',
    rug: { body: '#E49A86', stripe: '#FFF2E2' },
    floor: { pattern: 'carpet', color: '#EADBC0', accent: '#DDCBA9', edge: '#C7AE86' },
    tint: '#FFE6CC',
    tintMix: 0.08,
    swatch: ['#BEDCD5', '#EADBC0', '#F0A18A'],
  },
  {
    id: 'loft',
    level: 9,
    name: 'Loft',
    wallA: { color: '#B5654C', pattern: 'brick', accent: '#CFC3B2' },
    wallB: { color: '#BDBAB3', pattern: 'concrete', accent: '#A6A29A' },
    wainscot: '#51555C',
    trim: '#34383E',
    curtain: '#B9B0A0',
    rug: { body: '#5C6168', stripe: '#C9C2B5' },
    floor: { pattern: 'concrete', color: '#ABA79F', accent: '#96928A', edge: '#6E6A63' },
    tint: '#FFEBD2',
    tintMix: 0.06,
    swatch: ['#B5654C', '#ABA79F', '#34383E'],
  },
  {
    id: 'penthouse',
    level: 10,
    name: 'Legendary penthouse',
    wallA: plain('#F2E5CB'),
    wallB: { color: '#33405E', pattern: 'stripes', accent: '#2B3752' },
    wainscot: '#6B4630',
    trim: '#F3E2B8',
    curtain: '#B88B4C',
    rug: { body: '#3B4E7A', stripe: '#E2C477' },
    floor: { pattern: 'marble', color: '#F1E8D8', accent: '#BDB09A', edge: '#A5967C' },
    tint: '#FFE9C0',
    tintMix: 0.08,
    swatch: ['#33405E', '#F1E8D8', '#D4AF58'],
  },
];

export const REWARD_THEMES: readonly RoomTheme[] = [
  {
    id: 'treehouse',
    level: 0,
    reward: 'treehouse-office',
    fx: 'treehouse',
    name: 'Treehouse Office',
    wallA: { color: '#C99A63', pattern: 'timber', accent: '#8F6238', canopy: true },
    wallB: { color: '#C29158', pattern: 'timber', accent: '#8A5C35', canopy: true },
    wainscot: '#7E5535',
    trim: '#6E4B2D',
    curtain: '#9DBF72',
    rug: { body: '#73A06B', stripe: '#F2E3BD' },
    floor: { pattern: 'boards', color: '#D9A566', accent: '#C28A4B', edge: '#8E5F37' },
    tint: '#FFE7A6',
    tintMix: 0.12,
    swatch: ['#C99A63', '#D9A566', '#73A06B'],
  },
];

// Every theme there is: the ten level themes, then the reward themes.
export const ALL_THEMES: readonly RoomTheme[] = [...ROOM_THEMES, ...REWARD_THEMES];

const BY_ID = new Map<string, RoomTheme>(ALL_THEMES.map((t) => [t.id, t]));

export const isThemeId = (value: unknown): value is ThemeId =>
  typeof value === 'string' && BY_ID.has(value);

/** Is this a reward theme (one that belongs to no level)? */
export const isRewardTheme = (id: unknown): id is RewardThemeId =>
  typeof id === 'string' && (REWARD_THEME_IDS as readonly string[]).includes(id);

export function themeOf(id: ThemeId): RoomTheme {
  return BY_ID.get(id) ?? (ROOM_THEMES[0] as RoomTheme);
}

export function rewardOfTheme(id: ThemeId): RewardId | null {
  return themeOf(id).reward ?? null;
}

export function themeForLevel(level: number): RoomTheme {
  const at = Math.min(ROOM_THEMES.length, Math.max(1, Math.floor(level) || 1));
  return ROOM_THEMES[at - 1] as RoomTheme;
}

export function levelName(level: number): string {
  return themeForLevel(level).name;
}

export function themeUnlocked(level: number, id: ThemeId): boolean {
  return isRewardTheme(id) || themeOf(id).level <= level;
}

export function rewardThemeAllowed(id: ThemeId, unlocked: readonly string[]): boolean {
  const reward = rewardOfTheme(id);
  return reward === null || unlocked.includes(reward);
}

export function themesFor(level: number): RoomTheme[] {
  return ROOM_THEMES.filter((t) => t.level <= level);
}

export function unlockedRewardThemes(unlocked: readonly string[]): RoomTheme[] {
  return REWARD_THEMES.filter((t) => t.reward !== undefined && unlocked.includes(t.reward));
}

export function activeTheme(
  style: { level: number; theme: ThemeId | null },
  unlocked: readonly string[] = [],
): RoomTheme {
  return style.theme !== null &&
    themeUnlocked(style.level, style.theme) &&
    rewardThemeAllowed(style.theme, unlocked)
    ? themeOf(style.theme)
    : themeForLevel(style.level);
}
