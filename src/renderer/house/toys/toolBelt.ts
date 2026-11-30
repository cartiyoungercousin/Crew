// The user's home tools (Crew House): a camera, a watering can and a ball, on keys 1 to 3, indoors
// and out.

export type ToolId = 'camera' | 'can' | 'ball';

export interface ToolDef {
  id: ToolId;
  key: '1' | '2' | '3';
  name: string;
  hint: string;
  // Seconds before it can be used again.
  cooldown: number;
  windup: number;
}

export const TOOLS: readonly ToolDef[] = [
  {
    id: 'camera',
    key: '1',
    name: 'Camera',
    hint: 'Click to take a photo · wheel: zoom',
    cooldown: 0.9,
    windup: 0.05,
  },
  {
    id: 'can',
    key: '2',
    name: 'Watering can',
    hint: 'Aim at a plant and click to water it',
    cooldown: 1.0,
    windup: 0.18,
  },
  {
    id: 'ball',
    key: '3',
    name: 'Ball',
    hint: 'Click to toss · walk over it or press E to pick it up',
    cooldown: 0.45,
    windup: 0.14,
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

export interface ToolContext {
  walking: boolean;
}

export interface ToolState {
  equipped: ToolId | null;
  busyUntil: number;
  now: number;
  ballOut: boolean;
  zoom: number;
}

export function initialTools(): ToolState {
  return { equipped: null, busyUntil: 0, now: 0, ballOut: false, zoom: 1 };
}

export function pressTool(s: ToolState, key: string, ctx: ToolContext): ToolState {
  const def = TOOL_BY_KEY[key];
  if (!def || !ctx.walking) return s;
  if (s.equipped === def.id) return { ...s, equipped: null, zoom: 1 };
  return { ...s, equipped: def.id, busyUntil: s.now, zoom: 1 };
}

export function holsterTool(s: ToolState): ToolState {
  return s.equipped === null ? s : { ...s, equipped: null, zoom: 1 };
}

// The user stopped walking (a panel, the map, a seat): what was in hand goes away.
export function reconcileTools(s: ToolState, ctx: ToolContext): ToolState {
  return s.equipped !== null && !ctx.walking ? holsterTool(s) : s;
}

/** Why the tool in hand cannot be used now, or null when it can */
export function blockedReason(s: ToolState, ctx: ToolContext): 'none' | 'busy' | 'ball_out' | null {
  if (s.equipped === null || !ctx.walking) return 'none';
  if (s.now < s.busyUntil) return 'busy';
  if (s.equipped === 'ball' && s.ballOut) return 'ball_out';
  return null;
}

/** Use the tool in hand: it becomes busy for its cooldown (and the ball leaves the hand) */
export function spendTool(s: ToolState, ctx: ToolContext): ToolState {
  if (blockedReason(s, ctx) !== null || s.equipped === null) return s;
  const def = TOOL_BY_ID[s.equipped];
  return {
    ...s,
    busyUntil: s.now + def.cooldown,
    ballOut: s.equipped === 'ball' ? true : s.ballOut,
  };
}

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
