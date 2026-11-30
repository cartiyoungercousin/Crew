import type { SignatureMove, VariantTint } from '@shared/character';
import './animal/animalQuirks';
import './quirkClips'; // and the people's

export type AccessorySlot = 'head' | 'neck' | 'chest';

export const ACCESSORY_KINDS = [
  'headband',
  'bow',
  'headphones',
  'headphonesBehind',
  'aliceBand',
  'pencil',
  'glasses',
  'beanie',
  'visor',
  'flatCap',
  'neckerchief',
  'bellCollar',
  'scarf',
  'lanyard',
] as const;
export type AccessoryKind = (typeof ACCESSORY_KINDS)[number];

export const ACCESSORY_SLOT: Readonly<Record<AccessoryKind, AccessorySlot>> = {
  headband: 'head',
  bow: 'head',
  headphones: 'head',
  headphonesBehind: 'head',
  aliceBand: 'head',
  pencil: 'head',
  glasses: 'head',
  beanie: 'head',
  visor: 'head',
  flatCap: 'head',
  neckerchief: 'neck',
  bellCollar: 'neck',
  scarf: 'neck',
  lanyard: 'chest',
};

export interface AccessoryFit {
  up?: number;
  fwd?: number;
  side?: number;
  scale?: number;
}

export interface AccessorySpec {
  kind: AccessoryKind;
  colors: Readonly<Record<string, string>>;
  fit?: AccessoryFit;
}

export interface QuirkSpec {
  ref: string;
  label: string;
  /** Weight among the character's signature moves (they are picked about one idle pick in eight) */
  weight: number;
  prop?: 'duck';
}

export interface PersonalityEntry {
  accessory: AccessorySpec;
  quirk: QuirkSpec;
  /** The canonical look's palette (tints by material name), for a character that read generic */
  palette?: readonly VariantTint[];
}

const q = (id: string, label: string, weight = 1, prop?: 'duck'): QuirkSpec => ({
  ref: id,
  label,
  weight,
  ...(prop ? { prop } : {}),
});

export const PERSONALITY: Readonly<Record<string, PersonalityEntry>> = {
  shibu: {
    accessory: { kind: 'headband', colors: { main: '#ff7a59', trim: '#fff1e0' } },
    quirk: q('proc:quirk.shibu.shakeOut', 'Shakes out her hands and rolls her shoulders'),
  },
  vivi: {
    accessory: {
      kind: 'bow',
      colors: { main: '#f4a6bd', trim: '#fff4ea' },
      fit: { scale: 0.85, up: 0.06 },
    },
    quirk: q('proc:quirk.vivi.flourDust', 'Dusts the flour off her hands'),
  },
  vita: {
    accessory: { kind: 'headphonesBehind', colors: { main: '#223a5e', accent: '#2ec4b6' } },
    quirk: q('proc:quirk.vita.listen', 'Lifts one ear cup to listen, then settles it back'),
  },
  victoria: {
    accessory: { kind: 'aliceBand', colors: { main: '#e5b85c', accent: '#e86f9a' } },
    quirk: q('proc:quirk.victoria.drum', 'Drums two fingers, politely, on the desk'),
  },
  fumiriya: {
    accessory: { kind: 'pencil', colors: { main: '#f2c94c', accent: '#ef8aa0', trim: '#4a3b32' } },
    quirk: q('proc:quirk.fumiriya.pencil', 'Checks the pencil behind his ear is still there'),
  },
  shino: {
    accessory: { kind: 'glasses', colors: { main: '#2b3a55' } },
    quirk: q('proc:quirk.shino.squareUp', 'Squares up a stack of papers'),
  },
  theo: {
    accessory: { kind: 'beanie', colors: { main: '#c8693c', trim: '#a8512b' } },
    quirk: q('proc:quirk.theo.duck', 'Murmurs to the rubber duck on his right', 1.5, 'duck'),
    palette: [
      { match: '^theo_hair$', color: '#6b4a30' },
      { match: '^theo_cardigan$', color: '#4f7f6a' },
      { match: '^theo_tee$', color: '#efe3cf' },
      { match: '^theo_trousers$', color: '#4a5468' },
    ],
  },
  maya: {
    accessory: { kind: 'neckerchief', colors: { main: '#e8715a', trim: '#fff1e0' } },
    quirk: q('proc:quirk.maya.thisOne', 'Points at the screen: this one'),
    palette: [
      { match: '^maya_top$', color: '#e9a43c' },
      { match: '^maya_trousers$', color: '#2f3a63' },
      { match: '^maya_shoes$', color: '#f3e6d2' },
    ],
  },
  jonah: {
    accessory: { kind: 'headphones', colors: { main: '#2b2f3a', accent: '#f2994a' } },
    quirk: q('proc:quirk.jonah.twoFinger', 'A two-finger salute from the brow'),
    palette: [
      { match: '^jonah_(hoodie|rib|pocket)$', color: '#4f6fc4' },
      { match: '^jonah_hood(_in)?$', color: '#4f6fc4' },
      { match: '^jonah_joggers$', color: '#4a4f5c' },
    ],
  },
  priya: {
    accessory: { kind: 'lanyard', colors: { main: '#2a9d8f', trim: '#fdf6ea' } },
    quirk: q('proc:quirk.priya.breath', 'A slow breath, hands folded'),
    palette: [
      { match: '^priya_cardigan$', color: '#8f6bc4' },
      { match: '^priya_band$', color: '#6f4aa8' },
      { match: '^priya_tee$', color: '#f2e6d4' },
      { match: '^priya_trousers$', color: '#3a3f57' },
    ],
  },
  gus: {
    accessory: { kind: 'flatCap', colors: { main: '#33415c', trim: '#232c40' } },
    quirk: q('proc:quirk.gus.noseTap', 'Taps the side of his nose: seen it before'),
    palette: [
      { match: '^gus_vest(_trim)?$', color: '#7a3b2e' },
      { match: '^gus_trousers$', color: '#6f6350' },
      { match: '^gus_shirt$', color: '#e8e2d2' },
    ],
  },
  mei: {
    // (a sports visor, as first built, shades the whole face from the office camera
    accessory: { kind: 'headband', colors: { main: '#f4f1ea', trim: '#1f9e8e' } },
    quirk: q('proc:quirk.mei.forehand', 'A quick forehand, a small clenched yes'),
    palette: [
      { match: '^mei_(turtleneck|roll)$', color: '#e0566f' },
      { match: '^mei_jeans(_trim)?$', color: '#2f5f8f' },
      { match: '^mei_shoes$', color: '#f4f1ea' },
    ],
  },
  pug: {
    accessory: { kind: 'neckerchief', colors: { main: '#d64545', trim: '#fff4ea' } },
    quirk: q('proc:animal.quirk.pug', 'Nods off, jerks awake'),
  },
  cat: {
    accessory: { kind: 'bellCollar', colors: { main: '#3e7cb1', accent: '#f0c050' } },
    quirk: q('proc:animal.quirk.cat', 'Watches something nobody else can see, then ignores it'),
  },
  dog: {
    accessory: { kind: 'scarf', colors: { main: '#2f9e97', trim: '#fff4ea' } },
    quirk: q('proc:animal.quirk.dog', 'Offers a paw, then shakes it off'),
  },
};

/** The roster ids the table covers */
export const PERSONALITY_IDS: readonly string[] = Object.keys(PERSONALITY);

export function personalityOf(id: string | null | undefined): PersonalityEntry | null {
  return id ? (PERSONALITY[id] ?? null) : null;
}

// The character's quirk as a signature move for the Performer (an idle pick; empty for a character
// without one).
export function quirkSignatures(id: string | null | undefined): SignatureMove[] {
  const quirk = personalityOf(id)?.quirk;
  if (!quirk) return [];
  return [
    {
      id: `quirk.${id}`,
      label: quirk.label,
      ref: quirk.ref,
      states: ['idle'],
      weight: quirk.weight,
    },
  ];
}

export function effectiveTints(
  def: { id: string; variants: readonly { tints: readonly VariantTint[] }[] } | null | undefined,
  variant: number | null | undefined,
): readonly VariantTint[] | null {
  if (!def) return null;
  const own = variant && variant >= 1 ? (def.variants[variant - 1]?.tints ?? []) : [];
  const palette = PERSONALITY[def.id]?.palette ?? [];
  const all = [...own, ...palette];
  return all.length > 0 ? all : null;
}
