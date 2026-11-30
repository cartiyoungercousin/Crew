// Which architecture modules exist, and which one stands in when one is missing.

import archIndex from '../../../../assets/architecture/index.json';
import { openingWidth } from '@shared/house/moduleTable';

export interface ModuleInfo {
  kind: string;
  class: string;
  w: number;
  h: number;
  d: number;
  tris: number;
  lods: number;
}

const MODULES = (archIndex as { modules: Record<string, ModuleInfo> }).modules;
export const TERRAIN_Y: number = (archIndex as { terrainY: number }).terrainY;

export function moduleKey(set: string, id: string): string {
  return `${set}/${id}`;
}

export function hasModule(key: string): boolean {
  return key in MODULES;
}

export function moduleInfo(key: string): ModuleInfo | undefined {
  return MODULES[key];
}

export function fallbackStyle(style: string): string {
  return style === 'cottage' ? 'interior' : 'cottage';
}

export function firstExisting(keys: readonly string[]): string | null {
  for (const key of keys) if (hasModule(key)) return key;
  return null;
}

export function facadeCandidates(style: string, id: string): string[] {
  const out = [moduleKey(style, id)];
  // Floor-to-ceiling glass falls back to the same-width window of the style.
  const glass = /^f(\d+)$/.exec(id);
  if (glass) out.push(moduleKey(style, `w${glass[1]}`));
  out.push(moduleKey('cottage', id), moduleKey('interior', id));
  if (glass) out.push(moduleKey('cottage', `w${glass[1]}`));
  // A garage door falls back to a double door of the same style.
  if (id === 'g300') out.push(moduleKey(style, 'd200'), moduleKey('interior', 'd200'));
  return out;
}

export function resolveFacade(style: string, id: string): string | null {
  return firstExisting(facadeCandidates(style, id));
}

export function resolveInterior(id: string): string | null {
  return firstExisting([moduleKey('interior', id)]);
}

export function resolveStyled(style: string, id: string): string | null {
  return firstExisting([moduleKey(style, id), moduleKey('cottage', id)]);
}

// Width in metres of a module id's wall run, from the module table; falls back to the index.
export function moduleWidth(id: string, key?: string): number {
  const w = openingWidth(id);
  if (w !== null) return w;
  const m = /^wall(\d+)$/.exec(id);
  if (m) {
    const n = m[1] as string;
    return n === '2' ? 2 : n === '1' ? 1 : n === '05' ? 0.5 : 0.25;
  }
  const info = key ? MODULES[key] : undefined;
  return info ? info.w : 1;
}

export function lodCount(key: string): number {
  return MODULES[key]?.lods ?? 0;
}

export function keysOfSet(set: string): string[] {
  return Object.keys(MODULES).filter((k) => k.startsWith(`${set}/`));
}
