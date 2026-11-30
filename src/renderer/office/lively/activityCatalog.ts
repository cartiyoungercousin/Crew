import type { VisualState } from '@shared/agent';
import type { ExpressionTarget } from '../character/expressions';

/** who can do it: a person or an anime character with hands, or an animal (no hands, its own poses) */
export type Body = 'person' | 'animal';

export type DeskActivityId =
  | 'sip'
  | 'leanBack'
  | 'stretch'
  | 'neckRoll'
  | 'eyeRub'
  | 'glance'
  | 'notepad'
  | 'phone'
  | 'wristShake'
  | 'peekHelper'
  | 'groom'
  | 'yawn'
  | 'catStretch'
  | 'lookAround'
  | 'tailWag'
  | 'headTilt';

export type TripActivityId = 'sketch' | 'lookup' | 'atlas' | 'coffee' | 'window' | 'chat' | 'sniff';

export type ActivityId = DeskActivityId | TripActivityId;

export const TRIP_PLACES = ['whiteboard', 'filingCabinet', 'globe', 'coffee', 'window'] as const;
export type TripPlace = (typeof TRIP_PLACES)[number];

export interface Step {
  ref: string | null;
  seconds: number;
}

export type GazeKind = 'sideScreen' | 'helper';

export interface ActivityDef {
  id: ActivityId;
  kind: 'desk' | 'trip';
  body: Body;
  hands: boolean;
  weight: number;
  // Seconds before the same character may do the same thing again.
  cooldownS: number;
  states: readonly VisualState[];
  minStateS: number;
  minBusyS?: number;
  minIdleS?: number;
  place?: TripPlace;
  /** The beats, in order */
  steps: readonly Step[];
  /** A layer activity: the head turns (no clip) */
  gaze?: GazeKind;
  busyBoostS?: number;
  quiet: boolean;
  needsHelper?: boolean;
  // Two characters (chat).
  pair?: boolean;
}

const WORKING: readonly VisualState[] = ['thinking', 'reading', 'editing', 'running'];
const RESTING: readonly VisualState[] = ['idle', 'done'];
const WAITING_ON_HELPERS: readonly VisualState[] = ['subagent'];
const ANY_DESK: readonly VisualState[] = [...WORKING, ...RESTING, ...WAITING_ON_HELPERS];

const step = (ref: string | null, seconds: number): Step => ({ ref, seconds });

export const ACTIVITIES: readonly ActivityDef[] = [
  {
    id: 'sip',
    kind: 'desk',
    body: 'person',
    hands: true,
    weight: 3,
    cooldownS: 70,
    // (a character at rest already has its own sip, stretch and hands behind the head in the idle
    // pool
    states: [...WORKING, ...WAITING_ON_HELPERS],
    minStateS: 3,
    steps: [step('proc:idle.sip', 4.2)],
    quiet: true,
  },
  {
    id: 'leanBack',
    kind: 'desk',
    body: 'person',
    hands: false,
    weight: 2,
    cooldownS: 80,
    states: ['thinking', 'reading', 'subagent'],
    minStateS: 4,
    steps: [step('proc:idle.handsBehindHead', 5.4)],
    quiet: true,
  },
  {
    id: 'stretch',
    kind: 'desk',
    body: 'person',
    hands: false,
    weight: 1.6,
    cooldownS: 150,
    states: [...WORKING, ...WAITING_ON_HELPERS],
    minStateS: 4,
    minBusyS: 45,
    steps: [step('proc:act.deskStretch', 3.6)],
    busyBoostS: 90,
    quiet: false,
  },
  {
    id: 'neckRoll',
    kind: 'desk',
    body: 'person',
    hands: false,
    weight: 1.6,
    cooldownS: 120,
    states: ANY_DESK,
    minStateS: 4,
    minBusyS: 30,
    steps: [step('proc:act.neckRoll', 3.4)],
    busyBoostS: 120,
    quiet: true,
  },
  {
    id: 'eyeRub',
    kind: 'desk',
    body: 'person',
    hands: true,
    weight: 1.4,
    cooldownS: 150,
    states: WORKING,
    minStateS: 5,
    minBusyS: 60,
    steps: [step('proc:act.eyeRub', 3.2)],
    busyBoostS: 120,
    quiet: true,
  },
  {
    id: 'glance',
    kind: 'desk',
    body: 'person',
    hands: false,
    weight: 3,
    cooldownS: 45,
    states: [...WORKING, 'subagent'],
    minStateS: 3,
    steps: [step(null, 2.6)],
    gaze: 'sideScreen',
    quiet: true,
  },
  {
    id: 'notepad',
    kind: 'desk',
    body: 'person',
    hands: true,
    weight: 2,
    cooldownS: 110,
    states: ['thinking', 'editing', 'idle', 'done', 'subagent'],
    minStateS: 5,
    steps: [step('proc:act.notepad', 6.4)],
    quiet: true,
  },
  {
    id: 'phone',
    kind: 'desk',
    body: 'person',
    hands: true,
    weight: 1,
    cooldownS: 240,
    states: ['thinking', 'idle', 'done', 'subagent'],
    minStateS: 8,
    steps: [step('proc:act.phoneCheck', 6.4)],
    quiet: false,
  },
  {
    id: 'wristShake',
    kind: 'desk',
    body: 'person',
    hands: true,
    weight: 1.4,
    cooldownS: 140,
    states: ['editing'],
    minStateS: 12,
    minBusyS: 40,
    steps: [step('proc:act.wristShake', 2.6)],
    quiet: true,
  },
  {
    id: 'peekHelper',
    kind: 'desk',
    body: 'person',
    hands: false,
    weight: 4,
    cooldownS: 30,
    states: ['subagent', ...WORKING],
    minStateS: 3,
    steps: [step(null, 2.4)],
    gaze: 'helper',
    needsHelper: true,
    quiet: true,
  },

  {
    id: 'groom',
    kind: 'desk',
    body: 'animal',
    hands: false,
    weight: 2,
    cooldownS: 90,
    states: ANY_DESK,
    minStateS: 4,
    steps: [step('proc:animal.sitGroom', 3.8)],
    quiet: true,
  },
  {
    id: 'yawn',
    kind: 'desk',
    body: 'animal',
    hands: false,
    weight: 1.6,
    cooldownS: 120,
    states: ANY_DESK,
    minStateS: 4,
    minBusyS: 40,
    steps: [step('proc:animal.sitYawn', 2.6)],
    busyBoostS: 90,
    quiet: true,
  },
  {
    id: 'catStretch',
    kind: 'desk',
    body: 'animal',
    hands: false,
    weight: 1.6,
    cooldownS: 150,
    states: ANY_DESK,
    minStateS: 4,
    minBusyS: 45,
    steps: [step('proc:animal.sitStretch', 3)],
    busyBoostS: 90,
    quiet: true,
  },
  {
    id: 'lookAround',
    kind: 'desk',
    body: 'animal',
    hands: false,
    weight: 2.4,
    cooldownS: 60,
    states: ANY_DESK,
    minStateS: 3,
    steps: [step('proc:animal.sitLook', 5.4)],
    quiet: true,
  },
  {
    id: 'tailWag',
    kind: 'desk',
    body: 'animal',
    hands: false,
    weight: 1.4,
    cooldownS: 90,
    states: ANY_DESK,
    minStateS: 3,
    steps: [step('proc:animal.react.tailWag', 1.4)],
    quiet: true,
  },
  {
    id: 'headTilt',
    kind: 'desk',
    body: 'animal',
    hands: false,
    weight: 1.4,
    cooldownS: 90,
    states: ['thinking', 'reading', 'idle', 'done', 'subagent'],
    minStateS: 4,
    steps: [step('proc:animal.react.headTilt', 1.8)],
    quiet: true,
  },

  {
    id: 'sketch',
    kind: 'trip',
    body: 'person',
    hands: true,
    weight: 3,
    cooldownS: 150,
    states: ['thinking', 'subagent'],
    minStateS: 5,
    minBusyS: 25,
    place: 'whiteboard',
    steps: [step('proc:act.sketch', 9)],
    quiet: false,
  },
  {
    id: 'lookup',
    kind: 'trip',
    body: 'person',
    hands: true,
    weight: 3,
    cooldownS: 150,
    states: ['reading', 'thinking'],
    minStateS: 5,
    minBusyS: 25,
    place: 'filingCabinet',
    steps: [step('proc:act.lookup', 8.4)],
    quiet: false,
  },
  {
    // the filing cabinet and the shelf stand at the far end of the wall and are often off screen
    id: 'atlas',
    kind: 'trip',
    body: 'person',
    hands: true,
    weight: 2.4,
    cooldownS: 150,
    states: ['reading', 'thinking'],
    minStateS: 5,
    minBusyS: 25,
    place: 'globe',
    steps: [step('proc:web.globe', 6)],
    quiet: false,
  },
  {
    id: 'coffee',
    kind: 'trip',
    body: 'person',
    hands: true,
    weight: 3,
    cooldownS: 220,
    states: [...WORKING, ...RESTING, 'subagent'],
    minStateS: 6,
    minBusyS: 70,
    minIdleS: 12,
    place: 'coffee',
    steps: [step('proc:act.pour', 3.2), step('proc:idle.sip', 4.2)],
    busyBoostS: 100,
    quiet: false,
  },
  {
    id: 'window',
    kind: 'trip',
    body: 'person',
    hands: false,
    weight: 1.6,
    cooldownS: 240,
    states: RESTING,
    minStateS: 14,
    minIdleS: 14,
    place: 'window',
    steps: [step('proc:act.windowGaze', 8)],
    quiet: false,
  },
  {
    id: 'chat',
    kind: 'trip',
    body: 'person',
    hands: false,
    weight: 2.4,
    cooldownS: 260,
    states: RESTING,
    minStateS: 12,
    minIdleS: 12,
    place: 'coffee',
    steps: [
      step('proc:act.chatTalk', 3.6),
      step('proc:act.chatListen', 3.2),
      step('proc:act.chatTalk', 3.2),
    ],
    pair: true,
    quiet: false,
  },

  {
    id: 'sniff',
    kind: 'trip',
    body: 'animal',
    hands: false,
    weight: 1.4,
    cooldownS: 200,
    states: [...RESTING, 'thinking', 'subagent'],
    minStateS: 10,
    minIdleS: 10,
    place: 'coffee',
    steps: [
      step('proc:animal.react.headTilt', 1.8),
      step('proc:animal.react.tailWag', 1.4),
      step('proc:animal.react.headTilt', 1.8),
    ],
    quiet: false,
  },
];

export const ACTIVITY_FACE: Readonly<Partial<Record<ActivityId, ExpressionTarget>>> = {
  sip: { relaxed: 0.5 },
  leanBack: { relaxed: 0.55 },
  stretch: { relaxed: 0.5 },
  neckRoll: { relaxed: 0.6 },
  eyeRub: { relaxed: 0.85 },
  notepad: { neutral: 0.9 },
  phone: { relaxed: 0.45, happy: 0.25 },
  wristShake: { relaxed: 0.3 },
  sketch: { neutral: 0.85 },
  lookup: { neutral: 1 },
  atlas: { neutral: 0.8, relaxed: 0.2 },
  coffee: { relaxed: 0.5, happy: 0.15 },
  window: { relaxed: 0.6 },
  chat: { happy: 0.5 },
};

export const FILE_WINDOW: Readonly<Partial<Record<ActivityId, readonly [number, number]>>> = {
  lookup: [2.3, 7.0],
};

export const ACTIVITY_BY_ID: ReadonlyMap<ActivityId, ActivityDef> = new Map(
  ACTIVITIES.map((a) => [a.id, a]),
);

/** the seconds an activity's beats add up to (the time it holds the character once it has begun) */
export function activitySeconds(def: Pick<ActivityDef, 'steps'>): number {
  let total = 0;
  for (const s of def.steps) total += s.seconds;
  return total;
}

export function spotsNeeded(def: Pick<ActivityDef, 'pair'>): number {
  return def.pair ? 2 : 1;
}
