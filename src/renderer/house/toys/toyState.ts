// The street toy (Crew House)

import { nextColor, nextStencil, type StencilId } from '@shared/home/botsStencils';

export type ToyId = 'spray';

export interface ToyDef {
  id: ToyId;
  key: '4';
  name: string;
  hint: string;
  // Seconds before the same toy can be used again (the wind-up plus the follow-through).
  cooldown: number;
  windup: number;
  /** Holding the button keeps using it */
  hold: boolean;
  reach: number;
}

export const TOYS: readonly ToyDef[] = [
  {
    id: 'spray',
    key: '4',
    name: 'Spray can',
    hint: 'Click to spray a stencil · wheel: shape · C: colour',
    cooldown: 0.45,
    windup: 0.08,
    hold: false,
    reach: 4,
  },
];

export const TOY_BY_KEY: Readonly<Record<string, ToyDef>> = Object.fromEntries(
  TOYS.map((t) => [t.key, t]),
);
export const TOY_BY_ID: Readonly<Record<ToyId, ToyDef>> = Object.fromEntries(
  TOYS.map((t) => [t.id, t]),
) as Record<ToyId, ToyDef>;

export interface ToyContext {
  outdoors: boolean;
  walking: boolean;
}

export interface ToyState {
  equipped: ToyId | null;
  stencil: StencilId;
  color: number;
  busyUntil: number;
  now: number;
}

export function initialToys(): ToyState {
  return { equipped: null, stencil: 'star', color: 0, busyUntil: 0, now: 0 };
}

export function canCarry(ctx: ToyContext): boolean {
  return ctx.outdoors && ctx.walking;
}

export function pressNumber(s: ToyState, key: string, ctx: ToyContext): ToyState {
  const def = TOY_BY_KEY[key];
  if (!def || !canCarry(ctx)) return s;
  if (s.equipped === def.id) return { ...s, equipped: null };
  return { ...s, equipped: def.id, busyUntil: s.now };
}

export function holster(s: ToyState): ToyState {
  return s.equipped === null ? s : { ...s, equipped: null };
}

export function reconcile(s: ToyState, ctx: ToyContext): ToyState {
  return s.equipped !== null && !canCarry(ctx) ? { ...s, equipped: null } : s;
}

export function canUse(s: ToyState, ctx: ToyContext): boolean {
  return s.equipped !== null && canCarry(ctx) && s.now >= s.busyUntil;
}

export function use(s: ToyState, ctx: ToyContext): ToyState {
  if (!canUse(s, ctx) || s.equipped === null) return s;
  const def = TOY_BY_ID[s.equipped];
  return { ...s, busyUntil: s.now + def.cooldown };
}

export function tick(s: ToyState, now: number): ToyState {
  return now === s.now ? s : { ...s, now };
}

export function cycleStencil(s: ToyState, dir: 1 | -1): ToyState {
  return { ...s, stencil: nextStencil(s.stencil, dir) };
}

export function cycleColor(s: ToyState, dir: 1 | -1 = 1): ToyState {
  return { ...s, color: nextColor(s.color, dir) };
}
