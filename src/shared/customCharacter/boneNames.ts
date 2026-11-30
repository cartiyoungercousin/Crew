// Reading a bone's name

export type Side = 'left' | 'right';

export interface ParsedBone {
  words: readonly string[];
  base: string;
  side: Side | null;
  index: number | null;
  extra: boolean;
}

const PREFIX =
  /^(?:mixamorig[:_.-]?|armature[|:_.\s-]+|bip0?1[\s_.-]*|cc_base_|j_bip_|j_adj_|def[-_.]|org[-_.]|bone[-_.]|rig[-_.]|skeleton[-_.]|jnt[-_.]|b[-_.](?=[a-z]))+/i;

const LEFT = new Set(['l', 'left', 'lft']);
const RIGHT = new Set(['r', 'right', 'rgt']);
// words that mark a bone as a helper, a tip or something that is not part of the body's humanoid
// chain.
const EXTRA_WORDS = new Set([
  'twist',
  'roll',
  'corrective',
  'correct',
  'helper',
  'ik',
  'pole',
  'target',
  'ctrl',
  'control',
  'controller',
  'mch',
  'tweak',
  'end',
  'top',
  'tip',
  'nub',
  'site',
  'leaf',
  'jiggle',
  'physics',
  'dyn',
  'cloth',
  'skirt',
  'dress',
  'hair',
  'ear',
  'tail',
  'cape',
  'breast',
  'bust',
  'sleeve',
  'accessory',
  'weapon',
  'prop',
  'attach',
  'socket',
  'ponytail',
]);
const NOISE_WORDS = new Set([
  'bone',
  'bend',
  'joint',
  'jnt',
  'bind',
  'def',
  'deform',
  'c',
  'center',
  'centre',
  'mid',
]);

export function wordsOf(raw: string): string[] {
  const stripped = raw.replace(PREFIX, '');
  return stripped
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Za-z])(\d)/g, '$1 $2')
    .replace(/(\d)([A-Za-z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter((w) => w !== '')
    .map((w) => w.toLowerCase());
}

export function parseBoneName(raw: string): ParsedBone {
  let side: Side | null = null;
  let index: number | null = null;
  let extra = false;
  const kept: string[] = [];
  for (const word of wordsOf(raw)) {
    if (LEFT.has(word)) {
      side ??= 'left';
    } else if (RIGHT.has(word)) {
      side ??= 'right';
    } else if (/^\d+$/.test(word)) {
      index = Number(word);
    } else if (EXTRA_WORDS.has(word)) {
      extra = true;
    } else if (!NOISE_WORDS.has(word)) {
      kept.push(word);
    }
  }
  return { words: kept, base: kept.join(''), side, index, extra };
}

// Does any word of this name say `skirt`, `dress`, `kilt`...? (Words, so "headdress" does not
// count.)
export function mentionsSkirt(raw: string): boolean {
  return wordsOf(raw).some(
    (w) => w === 'skirt' || w === 'dress' || w === 'kilt' || w === 'frock' || w === 'gown',
  );
}

export function prettyName(raw: string): string {
  const base = raw.replace(/\.[A-Za-z0-9]{1,5}$/, '');
  const words = base
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .split(/[\s_.-]+/)
    .filter((w) => w !== '' && !/^\d+$/.test(w));
  const joined = words.join(' ').trim();
  if (joined === '') return 'My character';
  return joined.charAt(0).toUpperCase() + joined.slice(1);
}
