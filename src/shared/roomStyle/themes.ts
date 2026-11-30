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

export const COLLECTION_THEME_IDS = [
  'seaside',
  'sakura',
  'terracotta',
  'lodge',
  'observatory',
  'arcade',
] as const;
export type CollectionThemeId = (typeof COLLECTION_THEME_IDS)[number];

export type ThemeId = LevelThemeId | RewardThemeId | CollectionThemeId;

// What a wall's mural looks like (drawn on a canvas by the renderer, sized to the wall
export type WallPattern =
  | 'none'
  | 'brick'
  | 'books'
  | 'slats'
  | 'stripes'
  | 'dots'
  | 'concrete'
  | 'tiles'
  | 'timber'
  | 'waves';
export type FloorPattern =
  'parquet' | 'planks' | 'checker' | 'tiles' | 'concrete' | 'carpet' | 'marble' | 'boards';

export interface WallLook {
  // The wall colour (a mural draws over it; its own colour, so the walls read as painted, not
  // tinted).
  color: string;
  pattern: WallPattern;
  // The second colour of the pattern (mortar, grout, slat wood, stripe).
  accent: string;
  // A leafy canopy painted along the wall top, hanging a little way down (the Treehouse theme).
  canopy?: boolean;
}

export interface FloorLook {
  pattern: FloorPattern;
  color: string;
  accent: string;
  /** The floor slab's side */
  edge: string;
}

export interface RoomTheme {
  id: ThemeId;
  // The room level it belongs to (the theme the room shows by default at that level)
  level: number;
  reward?: RewardId;
  collection?: true;
  line?: string;
  fx?: 'treehouse';
  name: string;
  wallA: WallLook;
  wallB: WallLook;
  // The lower panelling.
  wainscot: string;
  trim: string;
  curtain: string;
  rug: { body: string; stripe: string };
  floor: FloorLook;
  tint: string;
  /** How far, 0 to 0.2 */
  tintMix: number;
  swatch: readonly [string, string, string];
}

const plain = (color: string): WallLook => ({ color, pattern: 'none', accent: color });

export const ROOM_THEMES: readonly RoomTheme[] = [
  {
    id: 'starter',
    level: 1,
    name: 'Starter office',
    line: 'A bright start: cream walls and honey parquet.',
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
    line: 'Peach stripes, painted planks and a string of lights.',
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
    line: 'A brick wall, chequered tile and copper pendants.',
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
    line: 'Sage walls, flagstone, ivy and a pergola overhead.',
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
    line: 'Oak slats, stone tiles and slim steel.',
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
    line: 'A wall of books, walnut and brass globe lamps.',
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
    line: 'Dusk stripes, plum drapes and a heather carpet.',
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
    line: 'Aqua dots, a soft carpet and bunting.',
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
    line: 'Whitewashed brick, concrete and edison bulbs.',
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
    line: 'Marble, gold inlay and deep navy flutes.',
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
    line: 'Timber, a leafy canopy and fireflies at night.',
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

export const COLLECTION_THEMES: readonly RoomTheme[] = [
  {
    id: 'seaside',
    level: 3,
    collection: true,
    line: 'Whitewashed boards, navy stripes and ship lanterns.',
    name: 'Seaside cabin',
    wallA: plain('#E9F2F3'),
    wallB: { color: '#F3F6F3', pattern: 'stripes', accent: '#335F80' },
    wainscot: '#F7F4EA',
    trim: '#FBFAF3',
    curtain: '#7FB3CB',
    rug: { body: '#335F80', stripe: '#F2EADA' },
    floor: { pattern: 'planks', color: '#E8D8BA', accent: '#D5C09B', edge: '#A9926E' },
    tint: '#E0F2FF',
    tintMix: 0.08,
    swatch: ['#335F80', '#E8D8BA', '#7FB3CB'],
  },
  {
    id: 'sakura',
    level: 4,
    collection: true,
    line: 'Blush plaster, pale wood, paper lanterns and a trellis.',
    name: 'Sakura study',
    wallA: { color: '#F6E3E3', pattern: 'waves', accent: '#E2B9BF' },
    wallB: { color: '#F2E6DA', pattern: 'slats', accent: '#D6B890' },
    wainscot: '#E7D3B6',
    trim: '#6B4A36',
    curtain: '#E6A5B4',
    rug: { body: '#C8B697', stripe: '#8C9A68' },
    floor: { pattern: 'planks', color: '#E6D3AE', accent: '#D2BC8F', edge: '#B09768' },
    tint: '#FFE0E8',
    tintMix: 0.1,
    swatch: ['#F6E3E3', '#E6D3AE', '#E6A5B4'],
  },
  {
    id: 'terracotta',
    level: 5,
    collection: true,
    line: 'Warm clay plaster, terracotta tile and trailing herbs.',
    name: 'Terracotta studio',
    wallA: plain('#E5A583'),
    wallB: plain('#ECBA9A'),
    wainscot: '#B4623D',
    trim: '#F6E7D2',
    curtain: '#8AA386',
    rug: { body: '#9A583B', stripe: '#F0E0C6' },
    floor: { pattern: 'tiles', color: '#C97B52', accent: '#B66A44', edge: '#8D4E31' },
    tint: '#FFC796',
    tintMix: 0.11,
    swatch: ['#E5A583', '#C97B52', '#8AA386'],
  },
  {
    id: 'lodge',
    level: 6,
    collection: true,
    line: 'Cedar walls, a stone wall, flagstone and a log frame.',
    name: 'Winter lodge',
    wallA: { color: '#B9824F', pattern: 'slats', accent: '#8C5A32' },
    wallB: { color: '#8F8B84', pattern: 'brick', accent: '#CFC8BC' },
    wainscot: '#6B4128',
    trim: '#4C301D',
    curtain: '#A53E3A',
    rug: { body: '#8A3B36', stripe: '#E6D5B0' },
    floor: { pattern: 'tiles', color: '#B8A88E', accent: '#8C7C64', edge: '#6C5C46' },
    tint: '#FFC27A',
    tintMix: 0.14,
    swatch: ['#B9824F', '#B8A88E', '#A53E3A'],
  },
  {
    id: 'observatory',
    level: 7,
    collection: true,
    line: 'A navy wall of gold stars, walnut, brass and globe lamps.',
    name: 'Midnight observatory',
    wallA: plain('#2D3858'),
    wallB: { color: '#232C4C', pattern: 'dots', accent: '#E8C975' },
    wainscot: '#4C3524',
    trim: '#D6B25E',
    curtain: '#5E4180',
    rug: { body: '#3B4074', stripe: '#D8B560' },
    floor: { pattern: 'planks', color: '#6C4B33', accent: '#5A3C27', edge: '#3F2A1B' },
    tint: '#C2D2FF',
    tintMix: 0.12,
    swatch: ['#232C4C', '#6C4B33', '#E8C975'],
  },
  {
    id: 'arcade',
    level: 8,
    collection: true,
    line: 'Dark panels, a neon-pink rail and a chequered floor.',
    name: 'Neon arcade',
    wallA: { color: '#2B2C3D', pattern: 'concrete', accent: '#232433' },
    wallB: { color: '#33305C', pattern: 'stripes', accent: '#2B2851' },
    wainscot: '#1E1F2E',
    trim: '#1B1C28',
    curtain: '#35C4D6',
    rug: { body: '#3A2C6A', stripe: '#F25DA3' },
    floor: { pattern: 'checker', color: '#2E3044', accent: '#E8E2F5', edge: '#15161F' },
    tint: '#DDBCFF',
    tintMix: 0.14,
    swatch: ['#33305C', '#2E3044', '#F25DA3'],
  },
];

/** Every theme there is: the ten level themes, the reward themes, then the collection */
export const ALL_THEMES: readonly RoomTheme[] = [
  ...ROOM_THEMES,
  ...REWARD_THEMES,
  ...COLLECTION_THEMES,
];

const BY_ID = new Map<string, RoomTheme>(ALL_THEMES.map((t) => [t.id, t]));

export const isThemeId = (value: unknown): value is ThemeId =>
  typeof value === 'string' && BY_ID.has(value);

export const isRewardTheme = (id: unknown): id is RewardThemeId =>
  typeof id === 'string' && (REWARD_THEME_IDS as readonly string[]).includes(id);

export function themeOf(id: ThemeId): RoomTheme {
  return BY_ID.get(id) ?? (ROOM_THEMES[0] as RoomTheme);
}

// Is this a collection theme (one of the extra rooms that opens at a level but is never a level's
// default)?
export const isCollectionTheme = (id: unknown): id is CollectionThemeId =>
  typeof id === 'string' && (COLLECTION_THEME_IDS as readonly string[]).includes(id);

// The collection themes a room of this level may pick, in the order they open.
export function collectionThemesFor(level: number): RoomTheme[] {
  return COLLECTION_THEMES.filter((t) => t.level <= level);
}

export function rewardOfTheme(id: ThemeId): RewardId | null {
  return themeOf(id).reward ?? null;
}

export function themeForLevel(level: number): RoomTheme {
  const at = Math.min(ROOM_THEMES.length, Math.max(1, Math.floor(level) || 1));
  return ROOM_THEMES[at - 1] as RoomTheme;
}

/** A level's short name ("Cozy studio"): its theme's name */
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
