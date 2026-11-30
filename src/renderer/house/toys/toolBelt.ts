// The user's home tools (Crew House)

import { FILTERS, type PhotoFilter } from '../photos/albumModel';

export type ToolId = 'camera' | 'bubbles' | 'ball';

export interface ToolDef {
  id: ToolId;
  key: '1' | '2' | '3';
  name: string;
  hint: string;
  // Seconds before it can be used again.
  cooldown: number;
}

export const TOOLS: readonly ToolDef[] = [
  {
    id: 'camera',
    key: '1',
    name: 'Camera',
    hint: 'Click: photo · wheel: zoom · R: look · X: photo mode · G: album',
    cooldown: 0.7,
  },
  {
    id: 'bubbles',
    key: '2',
    name: 'Bubble wand',
    hint: 'Hold to blow bubbles · a quick click blows a big one',
    cooldown: 0.12,
  },
  {
    id: 'ball',
    key: '3',
    name: 'Ball',
    hint: 'Hold to wind up, let go to throw · catch it on the bounce',
    cooldown: 0.3,
  },
];

export const TOOL_BY_KEY: Readonly<Record<string, ToolDef>> = Object.fromEntries(
  TOOLS.map((t) => [t.key, t]),
);
export const TOOL_BY_ID: Readonly<Record<ToolId, ToolDef>> = Object.fromEntries(
  TOOLS.map((t) => [t.id, t]),
) as Record<ToolId, ToolDef>;

export const ZOOM_MIN = 1;
export const ZOOM_MAX = 2.5;
export const ZOOM_STEP = 0.25;

export const CHARGE_FULL_S = 0.85;
export const POWER_MIN = 0.22;
export const THROW_MIN = 3.2;
export const THROW_MAX = 11.5;
export const BIG_BUBBLE_TAP_S = 0.18;

export interface ToolContext {
  // First person, walking, nothing open over the picture.
  walking: boolean;
}

export interface ToolState {
  equipped: ToolId | null;
  busyUntil: number;
  now: number;
  ballOut: boolean;
  /** the camera's zoom (1 = the walking view) */
  zoom: number;
  chargeFrom: number | null;
  blowFrom: number | null;
  /** The camera's look */
  filter: PhotoFilter;
  photoMode: boolean;
}

export type PressAction = 'shoot' | 'charge' | 'recall' | 'blow' | null;
export type ReleaseAction = { kind: 'throw'; power: number } | { kind: 'big_bubble' } | null;

export function initialTools(): ToolState {
  return {
    equipped: null,
    busyUntil: 0,
    now: 0,
    ballOut: false,
    zoom: 1,
    chargeFrom: null,
    blowFrom: null,
    filter: 'none',
    photoMode: false,
  };
}

function hands(s: ToolState, equipped: ToolId | null): ToolState {
  return { ...s, equipped, zoom: 1, chargeFrom: null, blowFrom: null, photoMode: false };
}

/** Key 1 to 3: take that tool out (the same key again puts it away). Refused while not walking. */
export function pressTool(s: ToolState, key: string, ctx: ToolContext): ToolState {
  const def = TOOL_BY_KEY[key];
  if (!def || !ctx.walking) return s;
  if (s.equipped === def.id) return hands(s, null);
  return { ...hands(s, def.id), busyUntil: s.now };
}

// The wheel without the camera: the next (1) or previous (-1) tool; nothing in hand takes the
// first.
export function cycleTool(s: ToolState, dir: 1 | -1, ctx: ToolContext): ToolState {
  if (!ctx.walking) return s;
  const i = s.equipped ? TOOLS.findIndex((t) => t.id === s.equipped) : -1;
  const next = TOOLS[(i + dir + TOOLS.length) % TOOLS.length] as ToolDef;
  return { ...hands(s, next.id), busyUntil: s.now };
}

export function holsterTool(s: ToolState): ToolState {
  return s.equipped === null ? s : hands(s, null);
}

// The user stopped walking (a panel, the map, a seat): what was in hand goes away.
export function reconcileTools(s: ToolState, ctx: ToolContext): ToolState {
  return s.equipped !== null && !ctx.walking ? holsterTool(s) : s;
}

export function blockedReason(s: ToolState, ctx: ToolContext): 'none' | 'busy' | null {
  if (s.equipped === null || !ctx.walking) return 'none';
  if (s.now < s.busyUntil) return 'busy';
  return null;
}

export function chargePower(held: number): number {
  const k = Math.max(0, Math.min(1, held / CHARGE_FULL_S));
  // eases in, so a light lob is easy and a hard throw takes a real hold
  return POWER_MIN + (1 - POWER_MIN) * (1 - Math.pow(1 - k, 2));
}

export function throwSpeed(power: number): number {
  return THROW_MIN + (THROW_MAX - THROW_MIN) * Math.max(0, Math.min(1, power));
}

/** The wind-up so far (0..1), for the tray and the held ball; 0 when not winding up */
export function chargeLevel(s: ToolState): number {
  if (s.chargeFrom === null) return 0;
  return (chargePower(s.now - s.chargeFrom) - POWER_MIN) / (1 - POWER_MIN);
}

// The button went down with a tool in hand.
export function press(s: ToolState, ctx: ToolContext): { state: ToolState; action: PressAction } {
  if (blockedReason(s, ctx) !== null || s.equipped === null) return { state: s, action: null };
  switch (s.equipped) {
    case 'camera':
      return {
        state: { ...s, busyUntil: s.now + TOOL_BY_ID.camera.cooldown },
        action: 'shoot',
      };
    case 'bubbles':
      return { state: { ...s, blowFrom: s.now }, action: 'blow' };
    case 'ball':
      if (s.ballOut)
        return { state: { ...s, busyUntil: s.now + TOOL_BY_ID.ball.cooldown }, action: 'recall' };
      return { state: { ...s, chargeFrom: s.now }, action: 'charge' };
  }
}

export function release(
  s: ToolState,
  ctx: ToolContext,
): { state: ToolState; action: ReleaseAction } {
  if (s.equipped === 'ball' && s.chargeFrom !== null) {
    const power = chargePower(s.now - s.chargeFrom);
    const state = { ...s, chargeFrom: null };
    if (!ctx.walking || s.ballOut) return { state, action: null };
    return {
      state: { ...state, ballOut: true, busyUntil: s.now + TOOL_BY_ID.ball.cooldown },
      action: { kind: 'throw', power },
    };
  }
  if (s.equipped === 'bubbles' && s.blowFrom !== null) {
    const tap = s.now - s.blowFrom < BIG_BUBBLE_TAP_S;
    const state = {
      ...s,
      blowFrom: null,
      busyUntil: s.now + TOOL_BY_ID.bubbles.cooldown,
    };
    return { state, action: tap && ctx.walking ? { kind: 'big_bubble' } : null };
  }
  return { state: s, action: null };
}

/** The ball came back to the hand (picked up, caught or called back) */
export function catchBall(s: ToolState): ToolState {
  return s.ballOut ? { ...s, ballOut: false } : s;
}

export function tickTools(s: ToolState, now: number): ToolState {
  return now === s.now ? s : { ...s, now };
}

export function zoomBy(s: ToolState, dir: 1 | -1): ToolState {
  if (s.equipped !== 'camera') return s;
  const zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, s.zoom + dir * ZOOM_STEP));
  return zoom === s.zoom ? s : { ...s, zoom };
}

export function cycleFilter(s: ToolState): ToolState {
  if (s.equipped !== 'camera') return s;
  const i = FILTERS.indexOf(s.filter);
  return { ...s, filter: FILTERS[(i + 1) % FILTERS.length] as PhotoFilter };
}

/** X with the camera up: photo mode on or off (it ends when the camera is put away) */
export function togglePhotoMode(s: ToolState): ToolState {
  if (s.equipped !== 'camera') return s;
  return { ...s, photoMode: !s.photoMode };
}
