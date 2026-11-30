import type { VisualState } from '../agent';

export const ACTIVITY_KINDS = [
  'pool',
  'basketball',
  'pingpong',
  'arcade',
  'console',
  'reading',
  'coffeeChat',
  'garden',
  'petPlay',
  'swim',
  'sunbathe',
] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export type ActivityPose = 'stand' | 'lean' | 'sit' | 'crouch' | 'watch';

export interface ActivitySlot {
  x: number;
  z: number;
  yaw: number;
  role: 'player' | 'watcher';
  pose: ActivityPose;
  // Prop the character holds here (props.ts id): cue, ball, paddle, controller, book, wateringCan.
  prop?: string;
}

// A named spot in the station's frame that is not a slot: where a cue is taken, where a ball leaves
// the hand
export interface ActivityPoint {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface ActivityAnchors {
  kind: ActivityKind;
  slots: ActivitySlot[];
  points?: Record<string, ActivityPoint>;
  /** Node in the station's glb that animates (pool balls, arcade screen); optional */
  animatedNode?: string;
}

export interface ActivityRule {
  minPlayers: number;
  maxPlayers: number;
  outdoor: boolean;
  nightNeedsItem?: string;
  // Never at night (sunbathing).
  daytimeOnly?: boolean;
}

export const ACTIVITY_RULES: Readonly<Record<ActivityKind, ActivityRule>> = {
  pool: { minPlayers: 2, maxPlayers: 2, outdoor: false },
  basketball: { minPlayers: 1, maxPlayers: 3, outdoor: true, nightNeedsItem: 'yardLights' },
  pingpong: { minPlayers: 2, maxPlayers: 2, outdoor: false },
  arcade: { minPlayers: 1, maxPlayers: 1, outdoor: false },
  console: { minPlayers: 1, maxPlayers: 3, outdoor: false },
  reading: { minPlayers: 1, maxPlayers: 1, outdoor: false },
  coffeeChat: { minPlayers: 2, maxPlayers: 3, outdoor: false },
  garden: { minPlayers: 1, maxPlayers: 1, outdoor: true, nightNeedsItem: 'yardLights' },
  petPlay: { minPlayers: 1, maxPlayers: 1, outdoor: false },
  // The pool is architecture (a blueprint pool room); its lights are a catalog item.
  swim: { minPlayers: 1, maxPlayers: 4, outdoor: true, nightNeedsItem: 'poolLights' },
  sunbathe: { minPlayers: 1, maxPlayers: 1, outdoor: true, daytimeOnly: true },
};

/** Extra station distance, in metres, for every level an agent has to change (A9 #6) */
export const LEVEL_CHANGE_DISTANCE_M = 8;

export const IDLE_BEFORE_LEISURE_S = 20;
export const PARTNER_WAIT_S = 30;
export const SESSION_MIN_S = 60;
export const SESSION_MAX_S = 240;
export const RECENT_WINDOW = 3;

const WORK_STATES: readonly VisualState[] = [
  'thinking',
  'reading',
  'editing',
  'running',
  'web',
  'needs_approval',
  'error',
  'blocked',
  'subagent',
];
const URGENT_STATES: readonly VisualState[] = ['needs_approval', 'error'];

export function interruptFor(visual: VisualState): 'none' | 'walk' | 'sprint' {
  if (URGENT_STATES.includes(visual)) return 'sprint';
  return WORK_STATES.includes(visual) ? 'walk' : 'none';
}

export function wantsLeisure(visual: VisualState, idleSeconds: number): boolean {
  return (visual === 'idle' || visual === 'done') && idleSeconds >= IDLE_BEFORE_LEISURE_S;
}

/** A station the director could send an agent to, as seen right now */
export interface StationCandidate {
  uid: string;
  kind: ActivityKind;
  freePlayers: number;
  present: number;
  distance: number;
  roomComfort: number;
  hidden: boolean;
  levelDelta?: number;
}

export interface PickInput {
  candidates: readonly StationCandidate[];
  /** 0..24 local hour */
  hour: number;
  recent: readonly ActivityKind[];
  prefs?: Partial<Record<ActivityKind, number>>;
  owned?: ReadonlySet<string>;
  random: () => number;
}

export function isNight(hour: number): boolean {
  return hour >= 20 || hour < 6;
}

export function stationWeight(c: StationCandidate, input: PickInput): number {
  const rule = ACTIVITY_RULES[c.kind];
  if (c.freePlayers <= 0) return 0;
  if (rule.daytimeOnly && isNight(input.hour)) return 0;
  if (
    rule.outdoor &&
    isNight(input.hour) &&
    rule.nightNeedsItem &&
    !input.owned?.has(rule.nightNeedsItem)
  )
    return 0;
  let w = input.prefs?.[c.kind] ?? 1;
  if (w <= 0) return 0;
  // Closer is nicer: halves every 8 m; every level to climb counts as 8 m more (own floor first).
  const distance = Math.max(0, c.distance) + LEVEL_CHANGE_DISTANCE_M * Math.abs(c.levelDelta ?? 0);
  w *= Math.pow(0.5, distance / 8);
  // Joining someone who waits for a partner is attractive (it completes a game)
  if (rule.minPlayers > 1 && c.present > 0 && c.present < rule.minPlayers) w *= 2.5;
  // Recent repeats are less likely (the last one most of all)
  const idx = input.recent.slice(0, RECENT_WINDOW).indexOf(c.kind);
  if (idx === 0) w *= 0.15;
  else if (idx > 0) w *= 0.5;
  // Cozy rooms pull a little (0..+30%).
  w *= 1 + Math.min(0.3, Math.max(0, c.roomComfort) / 300);
  return w;
}

export function pickStation(input: PickInput): string | null {
  const weights = input.candidates.map((c) => stationWeight(c, input));
  const sum = weights.reduce((s, w) => s + w, 0);
  if (sum <= 0) return null;
  let r = input.random() * sum;
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i];
    if (r < 0 && weights[i] > 0) return input.candidates[i].uid;
  }
  // Float edge: the last allowed one.
  for (let i = weights.length - 1; i >= 0; i--) if (weights[i] > 0) return input.candidates[i].uid;
  return null;
}

export function shouldGiveUpWaiting(
  kind: ActivityKind,
  present: number,
  waitedSeconds: number,
): boolean {
  return present < ACTIVITY_RULES[kind].minPlayers && waitedSeconds >= PARTNER_WAIT_S;
}

export function sessionLength(random: () => number): number {
  return SESSION_MIN_S + Math.floor(random() * (SESSION_MAX_S - SESSION_MIN_S + 1));
}

export const ACTIVITY_LABELS: Readonly<Record<ActivityKind, string>> = {
  pool: 'playing pool',
  basketball: 'shooting hoops',
  pingpong: 'playing ping-pong',
  arcade: 'at the arcade',
  console: 'gaming',
  reading: 'reading',
  coffeeChat: 'chatting',
  garden: 'gardening',
  petPlay: 'with the cat',
  swim: 'swimming',
  sunbathe: 'sunbathing',
};

export function activityLabel(kind: ActivityKind): string {
  return `Idle · ${ACTIVITY_LABELS[kind]}`;
}

export function validateActivityAnchors(a: unknown): string[] {
  const out: string[] = [];
  if (typeof a !== 'object' || a === null) return ['must be an object'];
  const v = a as ActivityAnchors;
  if (!ACTIVITY_KINDS.includes(v.kind)) out.push('unknown kind');
  if (!Array.isArray(v.slots) || v.slots.length === 0) return [...out, 'needs slots'];
  const players = v.slots.filter((s) => s.role === 'player').length;
  const rule = ACTIVITY_RULES[v.kind];
  if (rule && (players < rule.minPlayers || players > rule.maxPlayers)) {
    out.push(`needs ${rule.minPlayers}-${rule.maxPlayers} player slots (has ${players})`);
  }
  v.slots.forEach((s, i) => {
    if (![s.x, s.z, s.yaw].every((n) => typeof n === 'number' && Number.isFinite(n)))
      out.push(`slots[${i}] needs x, z, yaw`);
    if (s.role !== 'player' && s.role !== 'watcher') out.push(`slots[${i}].role`);
  });
  return out;
}
