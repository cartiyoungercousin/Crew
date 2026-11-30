// Turning an analysis into the `.char.json` that sits beside the copied model

import {
  validateCharacterDef,
  type CharacterDef,
  type CharacterGroup,
  type CustomTurn,
  type Presentation,
} from '../character';
import type { Analysis } from './analyze';
import { CUSTOM_LIMITS } from './limits';
import { stripControls } from './text';
import { MODEL_ERRORS } from './modelError';

const ACCENTS = [
  '#8e9bea',
  '#E0906A',
  '#7CC9A2',
  '#D9A877',
  '#C58BD6',
  '#6CB6D9',
  '#E0B84C',
  '#E37F8F',
] as const;

export function cleanName(raw: unknown): string {
  const text = typeof raw === 'string' ? raw : '';
  const cleaned = stripControls(text).replace(/\s+/g, ' ').trim();
  return Array.from(cleaned).slice(0, CUSTOM_LIMITS.maxNameLength).join('');
}

export function cleanCredit(raw: unknown): string {
  const text = typeof raw === 'string' ? raw : '';
  const cleaned = stripControls(text, true).trim();
  return Array.from(cleaned).slice(0, CUSTOM_LIMITS.maxCreditLength).join('');
}

// The folder / roster id for a new character
export function makeCharacterId(name: string, random: () => number = Math.random): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
    .replace(/-+$/g, '');
  const hex = Math.floor(random() * 0xffff)
    .toString(16)
    .padStart(4, '0');
  return `my-${slug || 'character'}-${hex}`;
}

function accentFor(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return ACCENTS[h % ACCENTS.length] as string;
}

const SHARED_ANIMAL_POOLS = {
  type: [
    { ref: 'proc:animal.type', weight: 5 },
    { ref: 'proc:animal.typeSlow', weight: 2 },
    { ref: 'proc:animal.typeScroll', weight: 1.2 },
  ],
  read: [
    { ref: 'proc:animal.read', weight: 4 },
    { ref: 'proc:animal.readLean', weight: 2.5 },
  ],
  think: [
    { ref: 'proc:animal.think', weight: 4 },
    { ref: 'proc:animal.thinkSniff', weight: 1.4 },
    { ref: 'proc:animal.thinkLookUp', weight: 1.2 },
  ],
  runCommand: [
    { ref: 'proc:animal.runCommand', weight: 4 },
    { ref: 'proc:animal.runFocus', weight: 2 },
  ],
  web: [{ ref: 'proc:animal.web', weight: 1 }],
  needsApproval: [
    { ref: 'proc:animal.waveStand', weight: 3 },
    { ref: 'proc:animal.approvalStand', weight: 2 },
    { ref: 'proc:animal.raisePaw', weight: 1 },
    { ref: 'proc:animal.approvalBounce', weight: 1 },
  ],
  celebrate: [
    { ref: 'proc:animal.hop', weight: 4 },
    { ref: 'proc:animal.spin', weight: 1.5 },
  ],
  slump: [
    { ref: 'proc:animal.slump', weight: 4 },
    { ref: 'proc:animal.slumpRoll', weight: 1.5 },
  ],
  shrug: [{ ref: 'proc:animal.shrug', weight: 1 }],
  subagentSend: [{ ref: 'proc:animal.subagent', weight: 1 }],
  pickUp: [{ ref: 'proc:animal.pickUp', weight: 1 }],
  carry: [{ ref: 'proc:animal.carry', weight: 1 }],
  handOver: [{ ref: 'proc:animal.handOver', weight: 1 }],
  receive: [{ ref: 'proc:animal.receive', weight: 1 }],
  wave: [
    { ref: 'proc:animal.wave', weight: 3 },
    { ref: 'proc:animal.waveStand', weight: 1 },
  ],
} as const;

/** The animation pools of an animal */
function animalAnimations(
  clips: Readonly<Record<string, string>>,
): Record<string, { ref: string; weight: number }[]> {
  const idle = [
    { ref: 'proc:animal.sit', weight: 5 },
    { ref: 'proc:animal.sitLook', weight: 1.6 },
    { ref: 'proc:animal.sitYawn', weight: 0.8 },
    { ref: 'proc:animal.sitStretch', weight: 0.8 },
    ...(clips.idle ? [{ ref: 'clip:Idle', weight: 3 }] : []),
    { ref: 'proc:animal.stand', weight: 2 },
  ];
  const walk = clips.walk
    ? [{ ref: 'clip:Walk', weight: 3 }]
    : [{ ref: 'proc:animal.gait', weight: 3 }];
  const run = clips.run
    ? [{ ref: 'clip:Run', weight: 3 }]
    : clips.walk
      ? [{ ref: 'clip:Walk', weight: 3 }]
      : [{ ref: 'proc:animal.gaitRun', weight: 3 }];
  const standUp = [
    ...(clips.idle ? [{ ref: 'clip:Idle', weight: 3 }] : []),
    { ref: 'proc:animal.stand', weight: 1 },
  ];
  return {
    idle,
    walk,
    run,
    sit: [{ ref: 'proc:animal.sit', weight: 3 }],
    standUp,
    ...Object.fromEntries(
      Object.entries(SHARED_ANIMAL_POOLS).map(([k, v]) => [k, v.map((x) => ({ ...x }))]),
    ),
    entrance: walk,
    exit: walk,
  };
}

export function speciesFor(...names: string[]): 'pug' | 'cat' {
  const text = names.join(' ').toLowerCase();
  return /\b(cat|kitten|kitty|feline|lynx|tiger|lion|panther|cheetah|leopard|puma|cougar|fox)s?\b/.test(
    text,
  )
    ? 'cat'
    : 'pug';
}

export interface DefOptions {
  id: string;
  name: string;
  credit: string;
  original: string;
  importedAt: string;
  fileBytes: number;
  shrunk?: number;
}

export function buildCustomDef(analysis: Analysis, options: DefOptions): Record<string, unknown> {
  const { kind } = analysis;
  const group: CharacterGroup =
    kind === 'vrm' ? 'anime' : kind === 'humanoid' ? 'people' : 'animals';
  const rig = kind === 'vrm' ? 'vrm' : kind === 'humanoid' ? 'universal' : 'quadruped';
  const model = `${options.id}.${analysis.storedExt}`;
  const humanoid = analysis.humanoid;
  const animal = analysis.animal;
  const clips: Record<string, string> = {};
  for (const [role, name] of Object.entries(animal?.clips ?? {})) if (name) clips[role] = name;
  const species = animal
    ? speciesFor(options.name, options.original, ...analysis.model.meshNames.slice(0, 6))
    : 'pug';
  const bones = kind === 'vrm' ? {} : (humanoid?.bones ?? animal?.bones ?? {});
  const common = {
    schema: 1,
    id: options.id,
    name: options.name,
    tagline:
      kind === 'vrm' ? 'Your own VRM' : kind === 'humanoid' ? 'Your own person' : 'Your own animal',
    kind: kind === 'vrm' ? 'vrm' : 'glb',
    rig,
    group,
    presentation: 'neutral' satisfies Presentation,
    model,
    scale: 1,
    heightOffset: 0,
    headScale: kind === 'vrm' ? 1 : kind === 'humanoid' ? 1.06 : 1,
    bubbleAttach: [0, kind === 'animal' ? 0.3 : 0, 0],
    // out of the random pool until the user puts it in: a character they brought is theirs to
    // place.
    inRandomPool: false,
    accent: accentFor(options.name),
    voice: null,
    footsteps: kind === 'animal' ? 'paws' : 'soft',
    handoff: { style: kind === 'animal' ? 'mouth' : 'hands', hand: 'right' },
    entrance: 'walk',
    custom: {
      source: 'custom',
      original: options.original.slice(0, 120),
      importedAt: options.importedAt,
      credit: cleanCredit(options.credit),
      turn: (humanoid?.turn ?? 0) as CustomTurn,
      swapSides: false,
      bones,
      clips,
      skirt: humanoid?.skirted ? (humanoid.skirtColor ?? '#6b6b8f') : null,
      species,
      faceYaw: animal?.faceYaw ?? 0,
      stats: {
        triangles: analysis.stats.triangles,
        fileBytes: options.fileBytes,
        textures: analysis.stats.textures,
        shrunk: options.shrunk ?? 0,
        method: humanoid?.method ?? (animal?.exact ? 'names' : 'shape'),
        unmapped: (humanoid?.unmapped ?? animal?.unmapped ?? []).slice(0, 30),
        armAngle: humanoid?.armAngle ?? null,
      },
    },
  };
  if (kind === 'animal') {
    return {
      ...common,
      animalSeat: species === 'cat' ? 'desk' : 'chair',
      scale: 0.5,
      animations: animalAnimations(clips),
      signatures: [
        {
          id: 'tiltHead',
          label: 'Tilting the head',
          ref: 'proc:sig.dog.tiltHead',
          states: ['idle', 'read', 'think'],
          weight: 1,
        },
        {
          id: 'offerPaw',
          label: 'Offering a paw',
          ref: 'proc:sig.dog.offerPaw',
          states: ['idle'],
          weight: 0.8,
        },
        {
          id: 'shakeOff',
          label: 'Shaking it all off',
          ref: 'proc:sig.dog.shakeOff',
          states: ['idle', 'celebrate'],
          weight: 1,
        },
      ],
    };
  }
  return {
    ...common,
    signatures: [
      {
        id: 'stretch',
        label: 'A big stretch',
        ref: 'proc:idle.stretch',
        states: ['idle'],
        weight: 1,
      },
      {
        id: 'dance',
        label: 'A little dance',
        ref: 'proc:celebrate.dance',
        states: ['celebrate'],
        weight: 1,
      },
    ],
  };
}

export interface CustomPatch {
  name?: string;
  scale?: number;
  turn?: number;
  swapSides?: boolean;
  credit?: string;
  presentation?: string;
}

export function applyCustomPatch(
  stored: unknown,
  patch: unknown,
  expectedId: string,
): { ok: true; json: Record<string, unknown>; def: CharacterDef } | { ok: false; error: string } {
  if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) {
    return { ok: false, error: MODEL_ERRORS.notFound };
  }
  if (typeof patch !== 'object' || patch === null || Array.isArray(patch)) {
    return { ok: false, error: MODEL_ERRORS.badRequest };
  }
  const p = patch as Record<string, unknown>;
  const json = { ...(stored as Record<string, unknown>) };
  const custom = { ...((json.custom as Record<string, unknown> | undefined) ?? {}) };
  if (custom.source !== 'custom') return { ok: false, error: MODEL_ERRORS.notFound };
  if (p.name !== undefined) {
    const name = cleanName(p.name);
    if (name === '') return { ok: false, error: 'Give the character a name.' };
    json.name = name;
  }
  if (p.scale !== undefined) {
    if (typeof p.scale !== 'number' || !Number.isFinite(p.scale) || p.scale < 0.1 || p.scale > 4) {
      return { ok: false, error: MODEL_ERRORS.badRequest };
    }
    // Animals are small by default (0.5 of the standard height)
    json.scale = Math.round(p.scale * 1000) / 1000;
  }
  if (p.turn !== undefined) {
    if (typeof p.turn !== 'number' || ![0, 90, 180, 270].includes(p.turn))
      return { ok: false, error: MODEL_ERRORS.badRequest };
    custom.turn = p.turn;
  }
  if (p.swapSides !== undefined) {
    if (typeof p.swapSides !== 'boolean') return { ok: false, error: MODEL_ERRORS.badRequest };
    custom.swapSides = p.swapSides;
  }
  if (p.credit !== undefined) {
    if (typeof p.credit !== 'string') return { ok: false, error: MODEL_ERRORS.badRequest };
    custom.credit = cleanCredit(p.credit);
  }
  if (p.presentation !== undefined) {
    if (
      p.presentation !== 'masculine' &&
      p.presentation !== 'feminine' &&
      p.presentation !== 'neutral'
    ) {
      return { ok: false, error: MODEL_ERRORS.badRequest };
    }
    json.presentation = p.presentation;
  }
  json.custom = custom;
  const checked = validateCharacterDef(json, expectedId);
  if (!checked.ok) return { ok: false, error: checked.errors[0] ?? MODEL_ERRORS.badRequest };
  return { ok: true, json, def: checked.def };
}
