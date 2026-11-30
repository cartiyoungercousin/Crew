// Every moment the office can show a character in. App states map onto these (see `animStateFor`).
export const ANIM_STATES = [
  'idle',
  'walk',
  'run',
  'sit',
  'standUp',
  'type',
  'read',
  'think',
  'runCommand',
  'web',
  'needsApproval',
  'celebrate',
  'slump',
  'shrug',
  'subagentSend',
  'pickUp',
  'carry',
  'handOver',
  'receive',
  'wave',
  'entrance',
  'exit',
] as const;
export type AnimState = (typeof ANIM_STATES)[number];

export const URGENT_ANIM_STATES: readonly AnimState[] = ['needsApproval', 'slump'];

export type AnimRef = string;

export interface AnimChoice {
  ref: AnimRef;
  weight: number;
}

export type AnimPoolInput = AnimRef | readonly (AnimRef | { ref: AnimRef; weight?: number })[];

export const EXPRESSION_ROLES = [
  'neutral',
  'happy',
  'surprised',
  'sad',
  'angry',
  'relaxed',
] as const;
export type ExpressionRole = (typeof EXPRESSION_ROLES)[number];

export const HANDOFF_STYLES = ['hands', 'head', 'back', 'mouth', 'float'] as const;
export type HandoffStyle = (typeof HANDOFF_STYLES)[number];
export const HANDOFF_HANDS = ['right', 'left', 'both'] as const;
export type HandoffHand = (typeof HANDOFF_HANDS)[number];

export const ENTRANCE_STYLES = ['walk', 'pop', 'roll', 'float'] as const;
export type EntranceStyle = (typeof ENTRANCE_STYLES)[number];

export const CHARACTER_KINDS = ['vrm', 'glb', 'proc'] as const;
export type CharacterKind = (typeof CHARACTER_KINDS)[number];

export const RIG_KINDS = ['vrm', 'universal', 'quadruped', 'buddy'] as const;
export type RigKind = (typeof RIG_KINDS)[number];

export const CHARACTER_GROUPS = ['anime', 'people', 'animals', 'buddies'] as const;
export type CharacterGroup = (typeof CHARACTER_GROUPS)[number];

export const PRESENTATIONS = ['masculine', 'feminine', 'neutral'] as const;
export type Presentation = (typeof PRESENTATIONS)[number];

export function mayBeInDefaultPool(group: CharacterGroup, presentation: Presentation): boolean {
  return group !== 'anime' || presentation === 'masculine';
}

export type CharacterSource = 'random' | 'owner';

export const LEGACY_VROID_SAMPLES = ['shibu', 'shino', 'victoria', 'vita', 'vivi'] as const;

export const CAST_VERSION = 3;

export const ANIMAL_SEATS = ['chair', 'desk'] as const;
export type AnimalSeat = (typeof ANIMAL_SEATS)[number];

export function defaultGroup(rig: RigKind): CharacterGroup {
  if (rig === 'buddy') return 'buddies';
  return rig === 'vrm' ? 'anime' : rig === 'universal' ? 'people' : 'animals';
}

export interface SignatureMove {
  id: string;
  label: string;
  ref: AnimRef;
  states: readonly AnimState[];
  // Relative weight against the signature's siblings (default 1).
  weight: number;
}

export interface VariantTint {
  match: string;
  color: string;
}

export interface CharacterVariant {
  // Unique within the character.
  id: string;
  /** Short name ("Black coat"), for the picker and tests */
  label: string;
  tints: readonly VariantTint[];
}

export const MAX_VARIANTS = 8;

export function variantCount(def: Pick<CharacterDef, 'variants'> | null | undefined): number {
  return 1 + (def?.variants.length ?? 0);
}

/** the tints that dress variant `index` (0 = the canonical look = none; out of range = none) */
export function variantTints(
  def: Pick<CharacterDef, 'variants'> | null | undefined,
  index: number | null | undefined,
): readonly VariantTint[] | null {
  if (!def || !index || index < 1) return null;
  return def.variants[index - 1]?.tints ?? null;
}

export interface PortraitOverride {
  up?: number;
  distance?: number;
  fov?: number;
  yaw?: number;
}

export const CUSTOM_TURNS = [0, 90, 180, 270] as const;
export type CustomTurn = (typeof CUSTOM_TURNS)[number];

export interface CustomCharacterInfo {
  source: 'custom';
  original: string;
  importedAt: string;
  credit: string;
  // Degrees about Y the model is turned to face +Z
  turn: CustomTurn;
  swapSides: boolean;
  bones: Readonly<Record<string, number>>;
  clips: Readonly<Record<string, string>>;
  skirt: string | null;
  species: 'pug' | 'cat';
  faceYaw: number;
  stats: {
    triangles: number;
    fileBytes: number;
    textures: number;
    shrunk: number;
    method: string;
    unmapped: readonly string[];
    armAngle: number | null;
  };
}

export interface CharacterDef {
  schema: 1;
  id: string;
  name: string;
  tagline: string;
  /** A short adult bio (two or three sentences), shown when a card is open */
  bio: string;
  kind: CharacterKind;
  rig: RigKind;
  group: CharacterGroup;
  presentation: Presentation;
  /** Animals only: where it sits at the desk */
  animalSeat: AnimalSeat;
  model: string;
  scale: number;
  heightOffset: number;
  // Head scale for cuter, more readable faces (1 = the model's own proportion).
  headScale: number;
  portrait?: PortraitOverride;
  bubbleAttach: readonly [number, number, number];
  inRandomPool: boolean;
  /** Accent colour (`#rrggbb`): desk, folder, label border for this character's agent default */
  accent: string;
  /** Text-to-speech voice name, or null for the default */
  voice: string | null;
  footsteps: string;
  animations: Readonly<Record<AnimState, readonly AnimChoice[]>>;
  signatures: readonly SignatureMove[];
  // Alternate looks (variant 1 = variants[0], ...).
  variants: readonly CharacterVariant[];
  handoff: { style: HandoffStyle; hand: HandoffHand };
  entrance: EntranceStyle;
  expressions: Readonly<Partial<Record<ExpressionRole, string>>>;
  // Set on a character the user imported (src/shared/customCharacter/).
  custom?: CustomCharacterInfo;
}

export type ParsedRef = { type: 'proc' | 'clip'; name: string };

const REF_PATTERN = /^(proc|clip):([A-Za-z0-9_.\- ]+)$/;

export function parseAnimRef(ref: unknown): ParsedRef | null {
  if (typeof ref !== 'string') return null;
  const m = REF_PATTERN.exec(ref);
  return m ? { type: m[1] as 'proc' | 'clip', name: m[2] } : null;
}

export function animStateFor(visual: string): AnimState {
  switch (visual) {
    case 'thinking':
      return 'think';
    case 'reading':
      return 'read';
    case 'editing':
      return 'type';
    case 'running':
      return 'runCommand';
    case 'web':
      return 'web';
    case 'needs_approval':
      return 'needsApproval';
    case 'error':
      return 'slump';
    case 'blocked':
      return 'shrug';
    case 'done':
      return 'celebrate';
    case 'subagent':
      return 'subagentSend';
    default:
      return 'idle';
  }
}

const ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,47}$/;
const HEX_PATTERN = /^#[0-9a-fA-F]{6}$/;
const MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 _.-]*\.(vrm|glb)$/;
const PROC_MODEL_PATTERN = /^buddy:[a-z][a-z0-9-]{0,31}$/;

export type ValidationResult =
  { ok: true; def: CharacterDef; warnings: string[] } | { ok: false; errors: string[] };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function num(
  errors: string[],
  where: string,
  value: unknown,
  fallback: number,
  min: number,
  max: number,
): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    errors.push(`${where} must be a number between ${min} and ${max}`);
    return fallback;
  }
  return value;
}

function str(errors: string[], where: string, value: unknown, max = 80): string {
  if (typeof value !== 'string' || value.trim() === '' || value.length > max) {
    errors.push(`${where} must be a non-empty string (at most ${max} characters)`);
    return '';
  }
  return value;
}

function oneOf<T extends string>(
  errors: string[],
  where: string,
  value: unknown,
  allowed: readonly T[],
  fallback: T,
): T {
  if (value === undefined) return fallback;
  if (typeof value === 'string' && (allowed as readonly string[]).includes(value))
    return value as T;
  errors.push(`${where} must be one of ${allowed.join(', ')}`);
  return fallback;
}

/** Turn a pool as written in JSON into weighted choices; reports a problem for any bad ref */
export function normalizePool(
  errors: string[],
  where: string,
  input: unknown,
): readonly AnimChoice[] {
  const items: unknown[] = Array.isArray(input) ? input : [input];
  const out: AnimChoice[] = [];
  items.forEach((item, i) => {
    const ref = isRecord(item) ? item.ref : item;
    const weight = isRecord(item) && item.weight !== undefined ? item.weight : 1;
    if (!parseAnimRef(ref)) {
      errors.push(
        `${where}[${i}] is not an animation ref like "proc:idle.rest" or "clip:Idle_Loop"`,
      );
      return;
    }
    if (typeof weight !== 'number' || !(weight > 0) || weight > 100) {
      errors.push(`${where}[${i}] weight must be a number above 0 (at most 100)`);
      return;
    }
    out.push({ ref: ref as string, weight });
  });
  if (out.length === 0 && errors.length === 0) errors.push(`${where} must list at least one ref`);
  return out;
}

const PORTRAIT_LIMITS = {
  up: [-0.5, 0.5],
  distance: [1, 12],
  fov: [8, 60],
  yaw: [-90, 90],
} as const;

// `portrait` in a definition: absent is fine; every given field must be a number inside its limits.
function parsePortrait(errors: string[], input: unknown): PortraitOverride | null {
  if (input === undefined) return null;
  if (!isRecord(input)) {
    errors.push(
      'portrait must be an object like { "up": 0.02, "distance": 4, "fov": 24, "yaw": 0 }',
    );
    return null;
  }
  const out: PortraitOverride = {};
  for (const key of Object.keys(PORTRAIT_LIMITS) as (keyof typeof PORTRAIT_LIMITS)[]) {
    const value = input[key];
    if (value === undefined) continue;
    const [lo, hi] = PORTRAIT_LIMITS[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= lo && value <= hi)
      out[key] = value;
    else errors.push(`portrait.${key} must be a number between ${lo} and ${hi}`);
  }
  return Object.keys(out).length > 0 ? out : null;
}

const NODE_INDEX_MAX = 1_000_000;

// `custom` in a definition: absent is fine (a bundled character); present, every field is checked
// and bounded
function parseCustom(errors: string[], input: unknown): CustomCharacterInfo | null {
  if (input === undefined) return null;
  if (!isRecord(input) || input.source !== 'custom') {
    errors.push('custom must be an object with source "custom"');
    return null;
  }
  const text = (where: string, v: unknown, max: number): string => {
    if (v === undefined) return '';
    if (typeof v !== 'string' || v.length > max) {
      errors.push(`custom.${where} must be text of at most ${max} characters`);
      return '';
    }
    return v;
  };
  const turnInput = input.turn === undefined ? 0 : input.turn;
  let turn: CustomTurn = 0;
  if ((CUSTOM_TURNS as readonly unknown[]).includes(turnInput)) turn = turnInput as CustomTurn;
  else errors.push('custom.turn must be 0, 90, 180 or 270');
  if (input.swapSides !== undefined && typeof input.swapSides !== 'boolean')
    errors.push('custom.swapSides must be true or false');
  const bones: Record<string, number> = {};
  if (input.bones !== undefined) {
    if (!isRecord(input.bones) || Object.keys(input.bones).length > 300) {
      errors.push('custom.bones must be a table of at most 300 bones');
    } else {
      for (const [k, v] of Object.entries(input.bones)) {
        if (
          /^[A-Za-z0-9_]{1,40}$/.test(k) &&
          Number.isInteger(v) &&
          (v as number) >= 0 &&
          (v as number) <= NODE_INDEX_MAX
        )
          bones[k] = v as number;
        else errors.push(`custom.bones.${k.slice(0, 40)} must be a node number`);
      }
    }
  }
  const clips: Record<string, string> = {};
  if (input.clips !== undefined) {
    if (!isRecord(input.clips) || Object.keys(input.clips).length > 12) {
      errors.push('custom.clips must be a table of at most 12 clips');
    } else {
      for (const [k, v] of Object.entries(input.clips)) {
        if (/^[a-z]{2,12}$/.test(k) && typeof v === 'string' && v.length > 0 && v.length <= 120)
          clips[k] = v;
        else errors.push(`custom.clips.${k.slice(0, 12)} must be a clip name`);
      }
    }
  }
  let skirt: string | null = null;
  if (input.skirt !== undefined && input.skirt !== null) {
    if (typeof input.skirt === 'string' && HEX_PATTERN.test(input.skirt)) skirt = input.skirt;
    else errors.push('custom.skirt must be a colour like "#8e9bea" or null');
  }
  const species = oneOf(errors, 'custom.species', input.species, ['pug', 'cat'] as const, 'pug');
  const faceYaw = num(errors, 'custom.faceYaw', input.faceYaw, 0, -360, 360);
  const rawStats = isRecord(input.stats) ? input.stats : {};
  const count = (v: unknown): number =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
  const unmapped = Array.isArray(rawStats.unmapped)
    ? rawStats.unmapped
        .filter((n): n is string => typeof n === 'string' && n.length <= 60)
        .slice(0, 60)
    : [];
  return {
    source: 'custom',
    original: text('original', input.original, 120),
    importedAt: text('importedAt', input.importedAt, 40),
    credit: text('credit', input.credit, 400),
    turn,
    swapSides: input.swapSides === true,
    bones,
    clips,
    skirt,
    species,
    faceYaw,
    stats: {
      triangles: count(rawStats.triangles),
      fileBytes: count(rawStats.fileBytes),
      textures: count(rawStats.textures),
      shrunk: count(rawStats.shrunk),
      method: typeof rawStats.method === 'string' ? rawStats.method.slice(0, 20) : '',
      unmapped,
      armAngle:
        typeof rawStats.armAngle === 'number' && Number.isFinite(rawStats.armAngle)
          ? rawStats.armAngle
          : null,
    },
  };
}

export function validateCharacterDef(input: unknown, expectedId?: string): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!isRecord(input)) return { ok: false, errors: ['the file must contain a JSON object'] };

  if (input.schema !== 1) errors.push('schema must be 1');
  const id = typeof input.id === 'string' ? input.id : '';
  if (!ID_PATTERN.test(id)) {
    errors.push('id must be lowercase letters, digits, "-" or "_" (at most 48 characters)');
  } else if (expectedId !== undefined && id !== expectedId) {
    errors.push(`id "${id}" must match its folder name "${expectedId}"`);
  }
  const name = str(errors, 'name', input.name, 40);
  const tagline = input.tagline === undefined ? '' : str(errors, 'tagline', input.tagline, 120);
  const bio = input.bio === undefined ? '' : str(errors, 'bio', input.bio, 320);
  const kind = oneOf(errors, 'kind', input.kind, CHARACTER_KINDS, 'vrm');
  const rig = oneOf(
    errors,
    'rig',
    input.rig,
    RIG_KINDS,
    kind === 'vrm' ? 'vrm' : kind === 'proc' ? 'buddy' : 'universal',
  );
  if (kind === 'vrm' && rig !== 'vrm') errors.push('a "vrm" character must use rig "vrm"');
  if (kind === 'glb' && (rig === 'vrm' || rig === 'buddy'))
    errors.push('a "glb" character needs rig "universal" or "quadruped"');
  if (kind === 'proc' && rig !== 'buddy') errors.push('a "proc" character must use rig "buddy"');
  const group = oneOf(errors, 'group', input.group, CHARACTER_GROUPS, defaultGroup(rig));
  const presentation = oneOf(errors, 'presentation', input.presentation, PRESENTATIONS, 'neutral');
  const animalSeat = oneOf(errors, 'animalSeat', input.animalSeat, ANIMAL_SEATS, 'chair');
  const model = str(errors, 'model', input.model, 120);
  if (kind === 'proc') {
    if (model && !PROC_MODEL_PATTERN.test(model))
      errors.push('a "proc" character\'s model must name its body, like "buddy:toffee"');
  } else if (model && !MODEL_PATTERN.test(model)) {
    errors.push('model must be a .vrm or .glb file name (no folders)');
  } else if (model && kind === 'vrm' && !model.toLowerCase().endsWith('.vrm')) {
    errors.push('a "vrm" character needs a .vrm model file');
  } else if (model && kind === 'glb' && !model.toLowerCase().endsWith('.glb')) {
    errors.push('a "glb" character needs a .glb model file');
  }

  const scale = num(errors, 'scale', input.scale, 1, 0.3, 3);
  const heightOffset = num(errors, 'heightOffset', input.heightOffset, 0, -1, 3);
  const headScale = num(errors, 'headScale', input.headScale, 1, 0.6, 2);

  const portrait = parsePortrait(errors, input.portrait);
  const custom = parseCustom(errors, input.custom);

  let bubbleAttach: [number, number, number] = [0, 0, 0];
  if (input.bubbleAttach !== undefined) {
    const a = input.bubbleAttach;
    if (
      Array.isArray(a) &&
      a.length === 3 &&
      a.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 3)
    ) {
      bubbleAttach = [a[0] as number, a[1] as number, a[2] as number];
    } else {
      errors.push('bubbleAttach must be three numbers [x, y, z] between -3 and 3');
    }
  }

  if (input.inRandomPool !== undefined && typeof input.inRandomPool !== 'boolean') {
    errors.push('inRandomPool must be true or false');
  }
  let inRandomPool = input.inRandomPool !== false;
  if (inRandomPool && !mayBeInDefaultPool(group, presentation)) {
    // The default-pool rule wins over the flag: only masculine anime characters are drawn by
    // default
    if (input.inRandomPool === true)
      warnings.push(
        'inRandomPool is ignored: anime characters that do not present as "masculine" are never in the default random pool',
      );
    inRandomPool = false;
  }
  let accent = '#8e9bea';
  if (input.accent !== undefined) {
    if (typeof input.accent === 'string' && HEX_PATTERN.test(input.accent)) accent = input.accent;
    else errors.push('accent must be a colour like "#8e9bea"');
  }
  const voice =
    input.voice === undefined || input.voice === null
      ? null
      : str(errors, 'voice', input.voice, 60) || null;
  const footsteps =
    input.footsteps === undefined ? 'soft' : str(errors, 'footsteps', input.footsteps, 30);

  const animations = {} as Record<AnimState, readonly AnimChoice[]>;
  const animInput = input.animations;
  if (animInput !== undefined && !isRecord(animInput)) {
    errors.push('animations must be an object keyed by state');
  }
  const animObj = isRecord(animInput) ? animInput : {};
  for (const key of Object.keys(animObj)) {
    if (!(ANIM_STATES as readonly string[]).includes(key)) {
      warnings.push(`animations.${key} is not a known state and is ignored`);
    }
  }
  for (const state of ANIM_STATES) {
    const raw = animObj[state];
    if (raw === undefined) {
      animations[state] = []; // the renderer fills in the shared default for this state
      continue;
    }
    animations[state] = normalizePool(errors, `animations.${state}`, raw);
  }

  const signatures: SignatureMove[] = [];
  if (input.signatures !== undefined && !Array.isArray(input.signatures)) {
    errors.push('signatures must be a list');
  } else {
    (input.signatures as unknown[] | undefined)?.forEach((s, i) => {
      const where = `signatures[${i}]`;
      if (!isRecord(s)) {
        errors.push(`${where} must be an object`);
        return;
      }
      const sid = str(errors, `${where}.id`, s.id, 40);
      const label = str(errors, `${where}.label`, s.label, 40);
      if (!parseAnimRef(s.ref)) errors.push(`${where}.ref is not an animation ref`);
      const states: AnimState[] = [];
      if (!Array.isArray(s.states) || s.states.length === 0) {
        errors.push(`${where}.states must list at least one state`);
      } else {
        for (const st of s.states) {
          if ((ANIM_STATES as readonly string[]).includes(st as string))
            states.push(st as AnimState);
          else errors.push(`${where}.states has an unknown state "${String(st)}"`);
        }
      }
      const weight = num(errors, `${where}.weight`, s.weight, 1, 0.01, 100);
      if (sid && label && parseAnimRef(s.ref) && states.length > 0) {
        signatures.push({ id: sid, label, ref: s.ref as string, states, weight });
      }
    });
  }

  const variants: CharacterVariant[] = [];
  if (input.variants !== undefined && !Array.isArray(input.variants)) {
    errors.push('variants must be a list');
  } else if (Array.isArray(input.variants)) {
    if (input.variants.length > MAX_VARIANTS)
      errors.push(`variants may list at most ${MAX_VARIANTS} looks`);
    const seen = new Set<string>();
    input.variants.slice(0, MAX_VARIANTS).forEach((v: unknown, i) => {
      const where = `variants[${i}]`;
      if (!isRecord(v)) {
        errors.push(`${where} must be an object`);
        return;
      }
      const vid = str(errors, `${where}.id`, v.id, 40);
      const label = str(errors, `${where}.label`, v.label, 40);
      if (vid && seen.has(vid)) errors.push(`${where}.id "${vid}" is used twice`);
      seen.add(vid);
      const tints: VariantTint[] = [];
      if (!Array.isArray(v.tints) || v.tints.length === 0 || v.tints.length > 12) {
        errors.push(`${where}.tints must list one to twelve tints`);
      } else {
        v.tints.forEach((t: unknown, j) => {
          const at = `${where}.tints[${j}]`;
          if (!isRecord(t)) {
            errors.push(`${at} must be an object`);
            return;
          }
          const match = typeof t.match === 'string' ? t.match : '';
          let valid = match !== '' && match.length <= 80;
          if (valid) {
            try {
              new RegExp(match, 'i');
            } catch {
              valid = false;
            }
          }
          if (!valid)
            errors.push(`${at}.match must be a regular expression (at most 80 characters)`);
          if (typeof t.color !== 'string' || !HEX_PATTERN.test(t.color))
            errors.push(`${at}.color must be a colour like "#aabbcc"`);
          else if (valid) tints.push({ match, color: t.color.toLowerCase() });
        });
      }
      if (vid && label && tints.length > 0) variants.push({ id: vid, label, tints });
    });
  }

  let handoff: CharacterDef['handoff'] = { style: 'hands', hand: 'right' };
  if (input.handoff !== undefined) {
    if (!isRecord(input.handoff)) errors.push('handoff must be an object');
    else {
      handoff = {
        style: oneOf(errors, 'handoff.style', input.handoff.style, HANDOFF_STYLES, 'hands'),
        hand: oneOf(errors, 'handoff.hand', input.handoff.hand, HANDOFF_HANDS, 'right'),
      };
    }
  }
  const entrance = oneOf(errors, 'entrance', input.entrance, ENTRANCE_STYLES, 'walk');

  const expressions: Partial<Record<ExpressionRole, string>> = {};
  if (input.expressions !== undefined) {
    if (!isRecord(input.expressions)) errors.push('expressions must be an object');
    else {
      for (const [role, value] of Object.entries(input.expressions)) {
        if (!(EXPRESSION_ROLES as readonly string[]).includes(role)) {
          warnings.push(`expressions.${role} is not a known role and is ignored`);
        } else if (typeof value === 'string' && value.length > 0 && value.length <= 60) {
          expressions[role as ExpressionRole] = value;
        } else {
          errors.push(`expressions.${role} must be an expression name`);
        }
      }
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    warnings,
    def: {
      schema: 1,
      id,
      name,
      tagline,
      bio,
      kind,
      rig,
      group,
      presentation,
      animalSeat,
      model,
      scale,
      heightOffset,
      headScale,
      ...(portrait ? { portrait } : {}),
      bubbleAttach,
      inRandomPool,
      accent,
      voice,
      footsteps,
      animations,
      signatures,
      variants,
      handoff,
      entrance,
      expressions,
      ...(custom ? { custom } : {}),
    },
  };
}

export interface RosterEntry {
  id: string;
  name: string;
  tagline: string;
  bio: string;
  group: CharacterGroup;
  rig: RigKind;
  accent: string;
  source: 'bundled' | 'user';
}
