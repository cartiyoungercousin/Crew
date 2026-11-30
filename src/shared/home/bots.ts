// The bot neighborhood (Crew House)

import type { TierId } from './blueprint';
import {
  withOccupant,
  type BotOccupant,
  type LotId,
  type Neighborhood,
} from '../house/neighborhood';

export type BotHouseId = 'bramble' | 'pebble' | 'coral' | 'summit';
export const BOT_HOUSE_IDS: readonly BotHouseId[] = ['bramble', 'pebble', 'coral', 'summit'];

// What a resident does in the yard when nothing is happening to the house.
export type BotActivity = 'water' | 'hoops' | 'lounge' | 'coaster' | 'guard';

export interface BotSpot {
  x: number;
  z: number;
  // Degrees; 0 faces +z (away from the street), 180 faces the street.
  yaw: number;
}

export interface BotResidentDef {
  id: string;
  /** The first name (the nameplate adds "(bot)") */
  name: string;
  activity: BotActivity;
  prefer: readonly string[];
  // where the activity happens (a guard's post, the hoop's shooting spot, the lounger, the
  // coaster's station).
  home: BotSpot;
}

export interface BotHouseDef {
  id: BotHouseId;
  name: string;
  tier: TierId;
  lotId: LotId;
  /** The sign and mailbox colour */
  accent: string;
  flex: string;
  security: 'none' | 'guard';
  residents: readonly BotResidentDef[];
}

export const TIER_GATE_X: Readonly<Record<TierId, number>> = {
  cottage: 20,
  house: 14,
  villa: 12,
  tower: 21,
  skyscraper: 21,
};

export const PEBBLE_DRIVEWAY = { x0: 7, x1: 10 } as const;

export const BOT_HOUSES: readonly BotHouseDef[] = [
  {
    id: 'bramble',
    name: 'Bot Bramble',
    tier: 'cottage',
    lotId: 'lot-1',
    accent: '#8DB580',
    flex: 'A scruffy little cottage with a very overgrown hedge and a bike left on the lawn.',
    security: 'none',
    residents: [
      {
        id: 'bramble-fern',
        name: 'Fern',
        activity: 'water',
        prefer: ['shino', 'vivi', 'victoria'],
        home: { x: 9.6, z: 11.5, yaw: 270 },
      },
    ],
  },
  {
    id: 'pebble',
    name: 'Bot Pebble',
    tier: 'house',
    lotId: 'lot-3',
    accent: '#74B9E8',
    flex: 'A family house with a shiny car in the driveway and a basketball hoop.',
    security: 'none',
    residents: [
      {
        id: 'pebble-dash',
        name: 'Dash',
        activity: 'hoops',
        prefer: ['maya', 'shibu', 'vita'],
        home: { x: 28.2, z: 9.4, yaw: 90 },
      },
    ],
  },
  {
    id: 'coral',
    name: 'Bot Coral',
    tier: 'villa',
    lotId: 'lot-4',
    accent: '#F28B82',
    flex: 'A villa with a pool, loungers and string lights.',
    security: 'none',
    residents: [
      {
        id: 'coral-marlo',
        name: 'Marlo',
        activity: 'lounge',
        prefer: ['vivi', 'victoria', 'shino'],
        home: { x: 33.4, z: 7, yaw: 0 },
      },
      {
        id: 'coral-pip',
        name: 'Pip',
        activity: 'lounge',
        prefer: ['cat', 'pug'],
        home: { x: 36.2, z: 7, yaw: 0 },
      },
    ],
  },
  {
    id: 'summit',
    name: 'Bot Summit',
    tier: 'tower',
    lotId: 'lot-5',
    accent: '#8E9BEA',
    flex: 'A tower with a rooftop roller coaster and a security guard at the door.',
    security: 'guard',
    residents: [
      {
        id: 'summit-cass',
        name: 'Cass',
        activity: 'coaster',
        prefer: ['shibu', 'vita', 'shino'],
        home: { x: 21, z: 13, yaw: 0 },
      },
      {
        id: 'summit-gus',
        name: 'Gus',
        activity: 'guard',
        prefer: ['theo', 'fumiriya', 'maya'],
        home: { x: 23.6, z: 4.4, yaw: 180 },
      },
    ],
  },
];

export const BOT_BY_ID: Readonly<Record<BotHouseId, BotHouseDef>> = Object.fromEntries(
  BOT_HOUSES.map((b) => [b.id, b]),
) as Record<BotHouseId, BotHouseDef>;

export const EMPTY_BOT_LOT: LotId = 'lot-2';

export function botByLot(lotId: string): BotHouseDef | undefined {
  return BOT_HOUSES.find((b) => b.lotId === lotId);
}

export function isBotHouseId(v: unknown): v is BotHouseId {
  return typeof v === 'string' && (BOT_HOUSE_IDS as readonly string[]).includes(v);
}

// the street with the four bot houses on their lots (the rest of the neighborhood is untouched).
export function placeBots(n: Neighborhood): Neighborhood {
  let out = n;
  for (const bot of BOT_HOUSES) {
    const occupant: BotOccupant = {
      kind: 'bot',
      botId: bot.id,
      tier: bot.tier,
      gateX: TIER_GATE_X[bot.tier],
      ...(bot.id === 'pebble'
        ? { driveway: { x0: PEBBLE_DRIVEWAY.x0, x1: PEBBLE_DRIVEWAY.x1 } }
        : {}),
    };
    out = withOccupant(out, bot.lotId, occupant);
  }
  return out;
}

export const BOT_SIGN_TITLE = 'BOT HOUSE';
export const BOT_TAG = '(bot)';
export const MAILBOX_CARD = 'This lot is waiting for a friend. Invite one to move in here.';
export const MAILBOX_PROMPT = 'Read the card';
export const MAILBOX_PANEL_TITLE = 'Waiting for a friend';
export const MAILBOX_PANEL_BODY =
  'Invite a friend with a link: when they join and you let them in, their house replaces a bot house on your street, and you can walk in.';
export const STREET_TIP =
  'Welcome to your street. The neighbours are bots (NPCs), so go ahead and prank them: 4 takes the spray can, 5 the shovel, Q puts it away.';
export const NEIGHBORHOOD_INVITE = 'Invite a friend';
export const NEIGHBORHOOD_INVITE_NOTE = 'Opens Settings > Friends';
export const NEIGHBORHOOD_BLURB =
  'Bot neighbours keep the street lively until your friends move in: a friend’s house takes over a bot’s lot, and one empty lot stays for the next invitation.';

export function botNameplate(name: string): string {
  return `${name} ${BOT_TAG}`;
}

export function repairNote(houseName: string, beans: number): string {
  return `${houseName} spent ${beans} Beans repairing`;
}

export function pickBotCharacters(
  taken: Iterable<string>,
  roster: readonly string[] | null = null,
): Map<string, string> {
  const owner = new Set(taken);
  const used = new Set(taken);
  const out = new Map<string, string>();
  const known = roster ? new Set(roster) : null;
  const ok = (id: string): boolean => (known ? known.has(id) : true);
  for (const bot of BOT_HOUSES) {
    for (const r of bot.residents) {
      // the first resident of a house is the one who repairs it (a paint roller, a spade): never an
      // animal
      const handy = needsHands(r.activity) || r === bot.residents[0];
      // the preferences first
      const prefs = [...r.prefer, ...FALLBACK_CAST].filter(ok);
      // an animal cannot water a plant or shoot a hoop: only the resting and standing jobs take one
      const can = (id: string): boolean => !(isAnimalId(id) && handy);
      const pick =
        prefs.find((id) => !used.has(id) && can(id)) ??
        prefs.find((id) => !owner.has(id) && can(id)) ??
        prefs.find((id) => can(id)) ??
        prefs[0] ??
        'maya';
      used.add(pick);
      out.set(r.id, pick);
    }
  }
  return out;
}

const FALLBACK_CAST: readonly string[] = [
  'vivi',
  'shino',
  'victoria',
  'shibu',
  'vita',
  'cat',
  'pug',
  'maya',
  'theo',
  'fumiriya',
];

// The bundled animals (no hands).
export function isAnimalId(id: string): boolean {
  return id === 'cat' || id === 'pug';
}

// Activities that need hands.
export function needsHands(a: BotActivity): boolean {
  return a === 'water' || a === 'hoops' || a === 'guard' || a === 'coaster';
}
