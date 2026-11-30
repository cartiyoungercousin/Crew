// The built-in buddies

import { validateCharacterDef, type CharacterDef } from './character';

export const BUDDY_IDS = [
  'toffee',
  'juniper',
  'nimbus',
  'maple',
  'flurry',
  'puddle',
  'smudge',
  'posy',
] as const;
export type BuddyId = (typeof BUDDY_IDS)[number];

export function isBuddyId(id: string | null | undefined): id is BuddyId {
  return !!id && (BUDDY_IDS as readonly string[]).includes(id);
}

// office size of a buddy: about two thirds of a person's standing height (their heads are most of
// them)
export const BUDDY_SCALE = 0.68;

// How far up the round portrait's camera sits and how far back (in head heights)
const BUDDY_PORTRAIT = { up: 0.075, distance: 6.4 } as const;

const pool = (...entries: [string, number][]) => entries.map(([ref, weight]) => ({ ref, weight }));

const walks = (walk: string, run = 'scurry') => ({
  walk: pool([`proc:buddy.${walk}`, 1]),
  run: pool([`proc:buddy.${run}`, 1]),
  entrance: pool([`proc:buddy.${walk}`, 1]),
  exit: pool([`proc:buddy.${walk}`, 1]),
});
const WALKS = walks('waddle');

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
  maple: {
    schema: 1,
    id: 'maple',
    name: 'Maple',
    tagline: 'Cozy as a knit scarf and twice as curious.',
    bio: 'Maple perks up at every new file and tilts its head at every odd one. It snuggles into its scarf while it reads, trots everywhere it goes, and pounces the moment a bug finally shows itself.',
    kind: 'proc',
    rig: 'buddy',
    group: 'buddies',
    presentation: 'neutral',
    model: 'buddy:maple',
    scale: BUDDY_SCALE,
    inRandomPool: false,
    accent: '#c9582e',
    footsteps: 'soft',
    portrait: BUDDY_PORTRAIT,
    animations: {
      ...walks('trot'),
      idle: pool(
        ['clip:Sitting_Idle_Loop', 3],
        ['clip:Idle_Loop', 3],
        ['proc:idle.rest', 2.5],
        ['proc:idle.lookAround', 2.2],
        ['proc:idle.tapDesk', 1.2],
        ['proc:idle.swivel', 1],
        ['proc:idle.stretch', 1],
      ),
      read: pool(['proc:read.scan', 3], ['proc:read.lean', 2], ['proc:read.pages', 2]),
    },
    signatures: [
      {
        id: 'snuggle',
        label: 'Snuggling into its scarf',
        ref: 'proc:sig.maple.snuggle',
        states: ['idle', 'read'],
        weight: 1.1,
      },
      {
        id: 'listen',
        label: 'A curious head-tilt',
        ref: 'proc:sig.maple.listen',
        states: ['think', 'read'],
        weight: 1.2,
      },
      {
        id: 'pounce',
        label: 'A pounce',
        ref: 'proc:sig.maple.pounce',
        states: ['celebrate'],
        weight: 1.5,
      },
    ],
    handoff: { style: 'hands', hand: 'both' },
    entrance: 'walk',
  },
  flurry: {
    schema: 1,
    id: 'flurry',
    name: 'Flurry',
    tagline: 'Bundled up, steady, and never far from its cocoa.',
    bio: 'Flurry takes its time and keeps a cool head when the build goes cold. It rubs its mittens warm between tasks, sips its cocoa, shuffles about in its beanie, and flaps its flippers when the tests pass.',
    kind: 'proc',
    rig: 'buddy',
    group: 'buddies',
    presentation: 'neutral',
    model: 'buddy:flurry',
    scale: BUDDY_SCALE,
    inRandomPool: false,
    accent: '#d9466f',
    footsteps: 'soft',
    portrait: BUDDY_PORTRAIT,
    animations: {
      ...walks('shuffle'),
      idle: pool(
        ['clip:Sitting_Idle_Loop', 3],
        ['clip:Idle_Loop', 3],
        ['proc:idle.rest', 3],
        ['proc:idle.sip', 3],
        ['proc:idle.lookAround', 1.2],
        ['proc:idle.stretch', 0.6],
        ['proc:idle.yawn', 0.6],
      ),
      type: pool(['proc:type.slow', 3], ['proc:type.fast', 3], ['proc:type.scroll', 1]),
    },
    signatures: [
      {
        id: 'warmUp',
        label: 'Rubbing its mittens warm',
        ref: 'proc:sig.flurry.warmUp',
        states: ['idle', 'think'],
        weight: 1.2,
      },
      {
        id: 'shiver',
        label: 'A quick brrr',
        ref: 'proc:sig.flurry.shiver',
        states: ['idle', 'read'],
        weight: 0.8,
      },
      {
        id: 'flap',
        label: 'A happy flipper flap',
        ref: 'proc:sig.flurry.flap',
        states: ['celebrate'],
        weight: 1.5,
      },
    ],
    handoff: { style: 'hands', hand: 'both' },
    entrance: 'walk',
  },
  puddle: {
    schema: 1,
    id: 'puddle',
    name: 'Puddle',
    tagline: 'Unhurried and content, happiest when it rains.',
    bio: 'Puddle never rushes: it sits with a problem the way a frog sits out a shower, half-lidded and content. Expect a slow croak, a mitten held out to catch a drop while it thinks, and one great leap when the work lands.',
    kind: 'proc',
    rig: 'buddy',
    group: 'buddies',
    presentation: 'neutral',
    model: 'buddy:puddle',
    scale: BUDDY_SCALE,
    inRandomPool: false,
    accent: '#6f9f4f',
    footsteps: 'soft',
    portrait: BUDDY_PORTRAIT,
    animations: {
      ...walks('hop', 'hop'),
      idle: pool(
        ['clip:Sitting_Idle_Loop', 3],
        ['clip:Idle_Loop', 3],
        ['proc:idle.rest', 4],
        ['proc:idle.handsBehindHead', 1.4],
        ['proc:idle.lookAround', 1.2],
        ['proc:idle.yawn', 1],
        ['proc:idle.sip', 0.6],
      ),
      think: pool(['proc:think.lookUp', 3], ['proc:think.hold', 2], ['proc:think.chin', 1.5]),
    },
    signatures: [
      {
        id: 'ribbit',
        label: 'A slow, happy croak',
        ref: 'proc:sig.puddle.ribbit',
        states: ['idle', 'read'],
        weight: 1,
      },
      {
        id: 'raindrop',
        label: 'Catching a raindrop',
        ref: 'proc:sig.puddle.raindrop',
        states: ['think', 'idle'],
        weight: 1.2,
      },
      {
        id: 'leap',
        label: 'One great leap',
        ref: 'proc:sig.puddle.leap',
        states: ['celebrate'],
        weight: 1.5,
      },
    ],
    handoff: { style: 'hands', hand: 'both' },
    entrance: 'walk',
  },
  smudge: {
    schema: 1,
    id: 'smudge',
    name: 'Smudge',
    tagline: 'Does its best work after midnight, headphones on.',
    bio: 'Smudge codes to a beat only it can hear, nodding along while its ringed tail sways. It presses a cup to its ear to catch the details, tiptoes round the office, and rubs its paws together when a plan comes together.',
    kind: 'proc',
    rig: 'buddy',
    group: 'buddies',
    presentation: 'neutral',
    model: 'buddy:smudge',
    scale: BUDDY_SCALE,
    inRandomPool: false,
    accent: '#d99a2b',
    footsteps: 'soft',
    portrait: BUDDY_PORTRAIT,
    animations: {
      ...walks('sneak'),
      idle: pool(
        ['clip:Sitting_Idle_Loop', 3],
        ['clip:Idle_Loop', 3],
        ['proc:idle.rest', 2.5],
        ['proc:idle.yawn', 1.8],
        ['proc:idle.sip', 1.8],
        ['proc:idle.handsBehindHead', 1.2],
        ['proc:idle.swivel', 1],
      ),
      type: pool(['proc:type.fast', 5], ['proc:type.lean', 2.5], ['proc:type.scroll', 1]),
    },
    signatures: [
      {
        id: 'groove',
        label: 'Grooving to its headphones',
        ref: 'proc:sig.smudge.groove',
        states: ['type', 'idle'],
        weight: 1.2,
      },
      {
        id: 'listen',
        label: 'A hand to one ear, listening close',
        ref: 'proc:sig.smudge.listen',
        states: ['read', 'think'],
        weight: 1,
      },
      {
        id: 'rub',
        label: 'Rubbing its paws together',
        ref: 'proc:sig.smudge.rub',
        states: ['celebrate', 'idle'],
        weight: 1.4,
      },
    ],
    handoff: { style: 'hands', hand: 'both' },
    entrance: 'walk',
  },
  posy: {
    schema: 1,
    id: 'posy',
    name: 'Posy',
    tagline: 'Sunny side up: finds something to cheer in every diff.',
    bio: 'Posy wears a crown of daisies and a smile to match. Its nose never stops twitching, its ears flop when it shakes its head, and it claps along with every green test before skipping off to the next thing.',
    kind: 'proc',
    rig: 'buddy',
    group: 'buddies',
    presentation: 'neutral',
    model: 'buddy:posy',
    scale: BUDDY_SCALE,
    inRandomPool: false,
    accent: '#e0718f',
    footsteps: 'soft',
    portrait: BUDDY_PORTRAIT,
    animations: {
      ...walks('bounce', 'bounce'),
      idle: pool(
        ['clip:Sitting_Idle_Loop', 3],
        ['clip:Idle_Loop', 3],
        ['proc:idle.rest', 2.5],
        ['proc:idle.lookAround', 2],
        ['proc:idle.stretch', 1.4],
        ['proc:idle.swivel', 1.2],
        ['proc:idle.tapDesk', 1],
      ),
      celebrate: pool(
        ['proc:celebrate.cheer', 3],
        ['proc:celebrate.clap', 2.5],
        ['proc:celebrate.dance', 2],
        ['clip:Dance_Loop', 1.5],
      ),
    },
    signatures: [
      {
        id: 'bounce',
        label: 'Three bouncy hops',
        ref: 'proc:sig.posy.bounce',
        states: ['celebrate', 'idle'],
        weight: 1.5,
      },
      {
        id: 'earShake',
        label: 'Shaking its ears out',
        ref: 'proc:sig.posy.earShake',
        states: ['idle', 'think'],
        weight: 1,
      },
      {
        id: 'cheer',
        label: 'Cheering the tests on',
        ref: 'proc:sig.posy.cheer',
        states: ['type', 'read'],
        weight: 1.1,
      },
    ],
    handoff: { style: 'hands', hand: 'both' },
    entrance: 'walk',
  },
};

/** The raw definitions, as a .char.json would carry them (for the tests) */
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
