// Spray-can stencils (Crew House toys): the can paints a STENCIL, never freehand

export const STENCIL_IDS = ['star', 'heart', 'smiley', 'paw', 'lightning', 'crew'] as const;
export type StencilId = (typeof STENCIL_IDS)[number];

export const STENCIL_NAMES: Readonly<Record<StencilId, string>> = {
  star: 'Star',
  heart: 'Heart',
  smiley: 'Smiley',
  paw: 'Paw',
  lightning: 'Lightning',
  crew: 'Crew',
};

export const SPRAY_PALETTE = [
  '#F28B82', // coral
  '#F6A25B', // tangerine
  '#F6D06F', // butter
  '#7CC9A2', // mint
  '#74B9E8',
  '#8E9BEA', // periwinkle
  '#EE8FB8', // rose
  '#4A3B32', // ink
] as const;
export const SPRAY_COLOR_NAMES: readonly string[] = [
  'Coral',
  'Tangerine',
  'Butter',
  'Mint',
  'Sky',
  'Periwinkle',
  'Rose',
  'Ink',
];

export function isStencilId(v: unknown): v is StencilId {
  return typeof v === 'string' && (STENCIL_IDS as readonly string[]).includes(v);
}

export function asColorIndex(v: unknown): number | null {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < SPRAY_PALETTE.length
    ? v
    : null;
}

export function nextStencil(id: StencilId, dir: 1 | -1 = 1): StencilId {
  const i = STENCIL_IDS.indexOf(id);
  return STENCIL_IDS[(i + dir + STENCIL_IDS.length) % STENCIL_IDS.length] as StencilId;
}

export function nextColor(index: number, dir: 1 | -1 = 1): number {
  return (index + dir + SPRAY_PALETTE.length) % SPRAY_PALETTE.length;
}
