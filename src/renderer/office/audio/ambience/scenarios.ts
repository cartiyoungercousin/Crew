import { AMBIENT_KINDS } from './mixer';
import type { RenderScenario } from './offlineRender';
import type { AmbientKind } from './ambientSources';

// The hour a bed is rendered at on its own (birds need the day, crickets the night).
const SOLO_HOUR: Partial<Record<AmbientKind, number>> = { 'night-insects': 23 };

const BED_SECONDS = 24;
const MIX_SECONDS = 30;

export const BED_SCENARIOS: RenderScenario[] = [
  ...AMBIENT_KINDS.map((kind): RenderScenario => ({
    name: `bed-${kind}`,
    seconds: BED_SECONDS,
    steps: [
      { at: 0, sources: [{ kind, level: 1, pan: 0 }], hour: SOLO_HOUR[kind] ?? 8, fallback: false },
    ],
  })),
  {
    name: 'bed-room',
    seconds: BED_SECONDS,
    steps: [{ at: 0, sources: [], hour: 12, fallback: { room: true } }],
  },
];

export const MIX_SCENARIOS: RenderScenario[] = [
  {
    // a bright morning by a waterfall on the left, a little wind in the leaves, the scene's own
    // birds
    name: 'mix-day-waterfall',
    seconds: MIX_SECONDS,
    steps: [
      {
        at: 0,
        hour: 9.5,
        fallback: true,
        sources: [
          { kind: 'waterfall', level: 1, pan: -0.35 },
          { kind: 'wind', level: 0.22, pan: 0.3 },
          { kind: 'leaves', level: 0.3, pan: 0.5 },
          { kind: 'birds', level: 0.8, pan: 0.2 },
        ],
      },
    ],
  },
  {
    // the home view as the user lives in it
    name: 'mix-home-view',
    seconds: MIX_SECONDS,
    steps: [
      {
        at: 0,
        hour: 14,
        fallback: true,
        sources: [
          { kind: 'waterfall', level: 0.86, pan: 0.8 },
          { kind: 'stream', level: 0.5, pan: 0.75 },
          { kind: 'wind', level: 0.14, pan: 0 },
          { kind: 'birds', level: 0.35, pan: 0.2 },
        ],
      },
    ],
  },
  {
    // a wet afternoon: the rain builds, a little wind, a city far off; the birds are hushed by it
    name: 'mix-rainy-afternoon',
    seconds: MIX_SECONDS,
    steps: [
      {
        at: 0,
        hour: 15.5,
        fallback: true,
        sources: [
          { kind: 'rain', level: 0.55, pan: 0 },
          { kind: 'wind', level: 0.3, pan: -0.3 },
          { kind: 'city', level: 0.35, pan: 0.2 },
          { kind: 'leaves', level: 0.2, pan: 0.4 },
        ],
      },
      {
        at: 12,
        sources: [
          { kind: 'rain', level: 0.9, pan: 0 },
          { kind: 'wind', level: 0.4, pan: -0.3 },
          { kind: 'city', level: 0.35, pan: 0.2 },
          { kind: 'leaves', level: 0.3, pan: 0.4 },
        ],
      },
    ],
  },
  {
    // a clear night: a stream on the right, crickets in the dark, the faintest breeze
    name: 'mix-night-stream',
    seconds: MIX_SECONDS,
    steps: [
      {
        at: 0,
        hour: 23,
        fallback: true,
        sources: [
          { kind: 'stream', level: 0.9, pan: 0.35 },
          { kind: 'night-insects', level: 0.8, pan: -0.1 },
          { kind: 'wind', level: 0.15, pan: -0.4 },
        ],
      },
    ],
  },
];

export const FALLBACK_SCENARIOS: RenderScenario[] = [
  {
    name: 'fallback-day',
    seconds: BED_SECONDS,
    steps: [{ at: 0, sources: [], hour: 9, fallback: true }],
  },
  {
    name: 'fallback-night',
    seconds: BED_SECONDS,
    steps: [{ at: 0, sources: [], hour: 23, fallback: true }],
  },
];

export const TRANSITION_SCENARIO: RenderScenario = {
  name: 'transition',
  seconds: 44,
  settle: 0,
  steps: [
    { at: 0, hour: 9, fallback: { room: true }, sources: [{ kind: 'stream', level: 1, pan: 0 }] },
    { at: 12, sources: [{ kind: 'waterfall', level: 1, pan: 0 }] },
    { at: 24, sources: [] },
    { at: 30, allowed: false },
    { at: 34, allowed: true, sources: [{ kind: 'wind', level: 0.8, pan: 0 }] },
  ],
};

// Every bed again at 90 seconds, only to look for repetition over lags up to 30 s (never written
// out as audio).
export const LOOP_SECONDS = 90;
export const LOOP_SCENARIOS: RenderScenario[] = BED_SCENARIOS.map((s) => ({
  ...s,
  name: s.name.replace('bed-', 'loop-'),
  seconds: LOOP_SECONDS,
}));

export const ALL_SCENARIOS: RenderScenario[] = [
  ...BED_SCENARIOS,
  ...FALLBACK_SCENARIOS,
  ...MIX_SCENARIOS,
  TRANSITION_SCENARIO,
  ...LOOP_SCENARIOS,
];
