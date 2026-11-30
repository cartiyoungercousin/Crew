import footprints from './modelFootprints.json';
import type { ActorDef } from './vignettes/types';
import { actorExtent, type ActorKind } from './zones';

interface Box {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  h: number;
  down: number;
}

const BOXES = footprints as unknown as Record<string, Box | null>;

export interface Contact {
  kind: ActorKind;
  hw: number;
  hl: number;
  h: number;
}

const V = 'environment/vignettes/';

const BIPEDS: ReadonlySet<string> = new Set([
  `${V}person/person`,
  `${V}jogger/jogger`,
  `${V}mail-carrier/mail-carrier`,
  `${V}marshal/marshal`,
  `${V}balloon-kid/balloon-kid`,
  `${V}juggler/juggler`,
  'proc:umbrella-walker',
  'proc:umbrella-walker-b',
  'proc:umbrella-walker-c',
  'proc:kite',
]);
const FEET = { hw: 0.13, hl: 0.12 };

function contactOfModel(id: string): { hw: number; hl: number; h: number } | null {
  const b = BOXES[id];
  if (!b) return null;
  if (BIPEDS.has(id)) return { hw: FEET.hw, hl: FEET.hl, h: b.h };
  if (id === `${V}dog-walker/dog-walker`) {
    return { hw: 0.3, hl: Math.max(Math.abs(b.z0), Math.abs(b.z1)), h: b.h };
  }
  return {
    hw: Math.max(Math.abs(b.x0), Math.abs(b.x1)),
    hl: Math.max(Math.abs(b.z0), Math.abs(b.z1)),
    h: b.h,
  };
}

export function contactOf(actor: ActorDef): Contact | null {
  const e = actorExtent(actor);
  if (!e) return null;
  const ids = Array.isArray(actor.model) ? actor.model : [actor.model];
  let hw = 0;
  let hl = 0;
  let h = 0;
  for (const id of ids) {
    const c = contactOfModel(id);
    if (!c) return null;
    hw = Math.max(hw, c.hw);
    hl = Math.max(hl, c.hl);
    h = Math.max(h, c.h);
  }
  return { kind: e.kind, hw, hl, h };
}

export function measuredModels(): string[] {
  return Object.entries(BOXES)
    .filter(([, b]) => b !== null)
    .map(([id]) => id);
}
