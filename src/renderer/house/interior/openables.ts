// the drawers and doors of the house's furniture (pure, tested)

export type OpenKind = 'drawer' | 'door' | 'flap';

export interface OpenSpec {
  kind: OpenKind;
  // The opening's rectangle on the front face.
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  face: number;
  depth: number;
  hinge?: 'left' | 'right';
  holds: 'socks' | 'papers' | 'cutlery' | 'pans' | 'plates' | 'food' | 'clothes' | 'tray' | 'toys';
  color: string;
  // What the prompt calls it ("drawer", "fridge", "oven").
  noun: string;
}

const WOOD = '#C98E5A';
const WOOD_DARK = '#8A5A3C';

export const OPENABLES: Readonly<Record<string, readonly OpenSpec[]>> = {
  // two drawers side by side under the top (handles at y 0.38..0.41, x +-0.13..0.19)
  sideTableDrawers: [
    {
      kind: 'drawer',
      x0: -0.33,
      x1: -0.01,
      y0: 0.33,
      y1: 0.45,
      face: 0.13,
      depth: 0.22,
      holds: 'papers',
      color: WOOD,
      noun: 'drawer',
    },
    {
      kind: 'drawer',
      x0: 0.01,
      x1: 0.33,
      y0: 0.33,
      y1: 0.45,
      face: 0.13,
      depth: 0.22,
      holds: 'socks',
      color: WOOD,
      noun: 'drawer',
    },
  ],
  // the nightstand: a drawer on top (knob at y 0.36), a cupboard under it
  cabinetBedDrawer: [
    {
      kind: 'drawer',
      x0: -0.22,
      x1: 0.22,
      y0: 0.3,
      y1: 0.44,
      face: 0.16,
      depth: 0.3,
      holds: 'socks',
      color: WOOD,
      noun: 'drawer',
    },
  ],
  nightstandLamp: [
    {
      kind: 'drawer',
      x0: -0.2,
      x1: 0.2,
      y0: 0.38,
      y1: 0.5,
      face: 0.2,
      depth: 0.3,
      holds: 'papers',
      color: WOOD,
      noun: 'drawer',
    },
  ],
  // kitchen base units: one big door (the dark panel at x +-0.35, y 0.17..0.73)
  kitchenCabinet: [
    {
      kind: 'door',
      x0: -0.35,
      x1: 0.35,
      y0: 0.17,
      y1: 0.73,
      face: 0.274,
      depth: 0.025,
      hinge: 'left',
      holds: 'plates',
      color: WOOD_DARK,
      noun: 'cupboard',
    },
  ],
  kitchenSink: [
    {
      kind: 'door',
      x0: -0.35,
      x1: 0.35,
      y0: 0.16,
      y1: 0.67,
      face: 0.297,
      depth: 0.025,
      hinge: 'right',
      holds: 'pans',
      color: WOOD_DARK,
      noun: 'cupboard',
    },
  ],
  // the oven: a door hinged at the bottom (the glass at y 0.26..0.58)
  kitchenStove: [
    {
      kind: 'flap',
      x0: -0.3,
      x1: 0.3,
      y0: 0.18,
      y1: 0.64,
      face: 0.268,
      depth: 0.03,
      holds: 'tray',
      color: '#5B5550',
      noun: 'oven',
    },
  ],
  // the fridge: one tall door hinged on the left (the handles are on the right, x 0.16..0.31)
  kitchenFridge: [
    {
      kind: 'door',
      x0: -0.37,
      x1: 0.37,
      y0: 0.06,
      y1: 1.64,
      face: 0.252,
      depth: 0.05,
      hinge: 'left',
      holds: 'food',
      color: '#FFFDF6',
      noun: 'fridge',
    },
  ],
  // the wardrobe: two doors over a deep drawer
  wardrobe: [
    {
      kind: 'door',
      x0: -0.47,
      x1: 0,
      y0: 0.42,
      y1: 1.72,
      face: 0.25,
      depth: 0.03,
      hinge: 'left',
      holds: 'clothes',
      color: WOOD,
      noun: 'wardrobe',
    },
    {
      kind: 'door',
      x0: 0,
      x1: 0.47,
      y0: 0.42,
      y1: 1.72,
      face: 0.25,
      depth: 0.03,
      hinge: 'right',
      holds: 'clothes',
      color: WOOD,
      noun: 'wardrobe',
    },
  ],
  // two tall doors meeting in the middle (the handles at x +-0.06, y 0.8..0.9)
  bookcaseClosedDoors: [
    {
      kind: 'door',
      x0: -0.36,
      x1: 0,
      y0: 0.06,
      y1: 1.64,
      face: 0.21,
      depth: 0.025,
      hinge: 'left',
      holds: 'toys',
      color: WOOD,
      noun: 'cupboard',
    },
    {
      kind: 'door',
      x0: 0,
      x1: 0.36,
      y0: 0.06,
      y1: 1.64,
      face: 0.21,
      depth: 0.025,
      hinge: 'right',
      holds: 'toys',
      color: WOOD,
      noun: 'cupboard',
    },
  ],
};

export function openAmount(spec: OpenSpec): number {
  return spec.kind === 'drawer'
    ? spec.depth * 0.85
    : spec.kind === 'flap'
      ? Math.PI * 0.47
      : Math.PI * 0.56;
}

export function openReach(spec: OpenSpec): number {
  if (spec.kind === 'drawer') return openAmount(spec) + 0.03;
  if (spec.kind === 'flap') return spec.y1 - spec.y0;
  return spec.x1 - spec.x0;
}

export function openLabel(spec: OpenSpec, open: boolean): string {
  return `${open ? 'Close' : 'Open'} the ${spec.noun}`;
}
