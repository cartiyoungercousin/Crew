// The built-in buddies

import { validateCharacterDef, type CharacterDef } from './character';

// The buddies' roster ids.
export const BUDDY_IDS = ['toffee', 'juniper', 'nimbus'] as const;
export type BuddyId = (typeof BUDDY_IDS)[number];

export function isBuddyId(id: string | null | undefined): id is BuddyId {
  return !!id && (BUDDY_IDS as readonly string[]).includes(id);
}

export const BUDDY_SCALE = 0.68;

const BUDDY_PORTRAIT = { up: 0.075, distance: 6.4 } as const;

const pool = (...entries: [string, number][]) => entries.map(([ref, weight]) => ({ ref, weight }));

// Waddling short steps instead of a person's stride (the stubby legs would slide), for every state
// that walks
const WALKS = {
  walk: pool(['proc:buddy.waddle', 1]),
  run: pool(['proc:buddy.scurry', 1]),
  entrance: pool(['proc:buddy.waddle', 1]),
  exit: pool(['proc:buddy.waddle', 1]),
};

const RAW: Readonly<Record<BuddyId, Record<string, unknown>>> = {
  toffee: {
    schema: 1,
    id: 'toffee',
    name: 'Toffee',
    tagline: 'Soft, round and thoughtful: always hears you out first.',
    bio: 'Toffee likes to understand a problem before touching it. Expect a slow nod, a tap on the cheek while it ponders, and a happy little hop when the tests go green. Keeps a warm mug nearby and never rushes a good answer.',
    kind: 'proc',
    rig: 'buddy',
    group: 'buddies',
    presentation: 'neutral',
    model: 'buddy:toffee',
    scale: BUDDY_SCALE,
    inRandomPool: false,
    accent: '#d9774c',
    footsteps: 'soft',
    portrait: BUDDY_PORTRAIT,
    animations: {
      ...WALKS,
      idle: pool(
        ['clip:Sitting_Idle_Loop', 3],
        ['clip:Idle_Loop', 3],
        ['proc:idle.rest', 3],
        ['proc:idle.chin', 2.2],
        ['proc:idle.sip', 1.6],
        ['proc:idle.lookAround', 1.4],
        ['proc:idle.stretch', 1],
        ['proc:idle.tapDesk', 0.8],
        ['proc:idle.yawn', 0.6],
      ),
      think: pool(
        ['proc:think.chin', 4],
        ['proc:think.hold', 2],
        ['proc:think.lookUp', 1.5],
        ['proc:think.scratch', 1],
      ),
    },
    signatures: [
      {
        id: 'ponder',
        label: 'Tapping its cheek',
        ref: 'proc:sig.toffee.ponder',
        states: ['think', 'read'],
        weight: 1.2,
      },
      {
        id: 'nodAlong',
        label: 'Nodding along',
        ref: 'proc:sig.toffee.nodAlong',
        states: ['type', 'read'],
        weight: 1,
      },
      {
        id: 'hop',
        label: 'A happy little hop',
        ref: 'proc:sig.toffee.hop',
        states: ['celebrate', 'idle'],
        weight: 1.4,
      },
    ],
    handoff: { style: 'hands', hand: 'both' },
    entrance: 'walk',
  },
  juniper: {
    schema: 1,
    id: 'juniper',
    name: 'Juniper',
    tagline: 'Crisp, tidy and precise, down to the bow tie.',
    bio: 'Juniper keeps a neat desk and a neater diff. It straightens its bow tie before a big change, checks things off with a crisp little nod, and takes a small, proper bow when the work is done.',
    kind: 'proc',
    rig: 'buddy',
    group: 'buddies',
    presentation: 'neutral',
    model: 'buddy:juniper',
    scale: BUDDY_SCALE,
    inRandomPool: false,
    accent: '#1fa486',
    footsteps: 'soft',
    portrait: BUDDY_PORTRAIT,
    animations: {
      ...WALKS,
      idle: pool(
        ['clip:Sitting_Idle_Loop', 3],
        ['clip:Idle_Loop', 3],
        ['proc:idle.rest', 3],
        ['proc:idle.tapDesk', 2],
        ['proc:idle.lookAround', 1.2],
        ['proc:idle.swivel', 0.8],
        ['clip:Idle_FoldArms_Loop', 1],
        ['proc:idle.stretch', 0.7],
      ),
      type: pool(['proc:type.fast', 6], ['proc:type.scroll', 1.5], ['proc:type.slow', 1]),
    },
    signatures: [
      {
        id: 'tidy',
        label: 'Straightening its bow tie',
        ref: 'proc:sig.juniper.tidy',
        states: ['idle', 'type'],
        weight: 1.1,
      },
      {
        id: 'check',
        label: 'A crisp nod: checked',
        ref: 'proc:sig.juniper.check',
        states: ['read', 'think', 'type'],
        weight: 1,
      },
      {
        id: 'bow',
        label: 'A small, proper bow',
        ref: 'proc:sig.juniper.bow',
        states: ['celebrate'],
        weight: 1.5,
      },
    ],
    handoff: { style: 'hands', hand: 'right' },
    entrance: 'walk',
  },
  nimbus: {
    schema: 1,
    id: 'nimbus',
    name: 'Nimbus',
    tagline: 'An airy little cloud with its head full of ideas.',
    bio: 'Nimbus drifts through a problem rather than charging at it, gazing upward until the idea arrives. Sleepy-eyed but quick to light up, it sways while it daydreams and floats up in a slow, happy hop when something works.',
    kind: 'proc',
    rig: 'buddy',
    group: 'buddies',
    presentation: 'neutral',
    model: 'buddy:nimbus',
    scale: BUDDY_SCALE,
    inRandomPool: false,
    accent: '#8a7cf0',
    footsteps: 'soft',
    portrait: BUDDY_PORTRAIT,
    animations: {
      ...WALKS,
      idle: pool(
        ['clip:Sitting_Idle_Loop', 3],
        ['clip:Idle_Loop', 3],
        ['proc:idle.rest', 3],
        ['proc:idle.lookAround', 2],
        ['proc:idle.handsBehindHead', 1.5],
        ['proc:idle.yawn', 1.2],
        ['proc:idle.stretch', 1],
      ),
      think: pool(['proc:think.lookUp', 3.5], ['proc:think.chin', 2], ['proc:think.hold', 1.5]),
    },
    signatures: [
      {
        id: 'drift',
        label: 'Swaying, lost in thought',
        ref: 'proc:sig.nimbus.drift',
        states: ['idle', 'think'],
        weight: 1.2,
      },
      {
        id: 'daydream',
        label: 'Chin in both hands',
        ref: 'proc:sig.nimbus.daydream',
        states: ['think', 'read'],
        weight: 1,
      },
      {
        id: 'float',
        label: 'A slow, floaty hop',
        ref: 'proc:sig.nimbus.float',
        states: ['celebrate'],
        weight: 1.5,
      },
    ],
    handoff: { style: 'hands', hand: 'both' },
    entrance: 'walk',
  },
};

export function rawBuddyDefinition(id: BuddyId): Record<string, unknown> {
  return RAW[id];
}

let cache: CharacterDef[] | null = null;

/** The buddies' validated definitions, in roster order */
export function buddyDefinitions(): CharacterDef[] {
  if (cache) return cache;
  const out: CharacterDef[] = [];
  for (const id of BUDDY_IDS) {
    const result = validateCharacterDef(RAW[id], id);
    if (result.ok) out.push(result.def);
  }
  cache = out;
  return out;
}
