import type { ActivityKind } from '@shared/home/activities';
import type { Side, Vec3 } from '../../shared/anim/grip';
import type { PropKind } from './props';

export interface HandGrip {
  at: Vec3;
  finger: Vec3;
  back: Vec3;
  curl: number;
  thumb: number;
}

export interface GripSet {
  left?: HandGrip;
  right?: HandGrip;
}

export const PROP_GRIPS: Readonly<Record<PropKind, GripSet>> = {
  // Both hands on the two grips, thumbs over the sticks.
  controller: {
    left: {
      at: [0.054, -0.012, -0.045],
      finger: [-0.35, -0.2, 0.9],
      back: [0.75, -0.65, 0],
      curl: 0.7,
      thumb: 0.35,
    },
    right: {
      at: [-0.054, -0.012, -0.045],
      finger: [0.35, -0.2, 0.9],
      back: [-0.75, -0.65, 0],
      curl: 0.7,
      thumb: 0.35,
    },
  },
  // The back hand wraps the cue near the butt
  cue: {
    right: {
      at: [0, 0, 0.28],
      finger: [0.4, -0.6, 0.7],
      back: [-0.9, 0.2, 0],
      curl: 0.8,
      thumb: 0.75,
    },
    left: {
      at: [0, -0.05, 1.12],
      finger: [0, -0.15, 1],
      back: [0, 1, 0],
      curl: 0.15,
      thumb: 0.0,
    },
  },
  // A shake-hand grip on the handle; the blade stands up from the fist
  paddle: {
    right: {
      at: [0, 0, 0],
      finger: [0.2, -0.3, 1],
      back: [-1, 0.2, 0],
      curl: 0.85,
      thumb: 0.7,
    },
  },
  pingpongBall: {},
  // Two hands on the sides of the ball (the shot); the dribble uses DRIBBLE_GRIP
  basketball: {
    left: {
      at: [0.115, 0, 0],
      finger: [-0.2, 0.55, 0.8],
      back: [1, 0, 0],
      curl: 0.45,
      thumb: 0.4,
    },
    right: {
      at: [-0.115, 0, 0],
      finger: [0.2, 0.55, 0.8],
      back: [-1, 0, 0],
      curl: 0.45,
      thumb: 0.4,
    },
  },
  // An open book held up by its lower outer corners, the fingers behind the page and the thumbs on
  // it.
  book: {
    left: {
      at: [0.15, -0.015, -0.07],
      finger: [-0.9, 0.1, 0.4],
      back: [0, -1, 0],
      curl: 0.5,
      thumb: 0.15,
    },
    right: {
      at: [-0.15, -0.015, -0.07],
      finger: [0.9, 0.1, 0.4],
      back: [0, -1, 0],
      curl: 0.5,
      thumb: 0.15,
    },
  },
  // The right hand on the top handle
  wateringCan: {
    right: {
      at: [0, 0.19, -0.09],
      finger: [0, -0.5, 0.85],
      back: [-1, 0.1, 0],
      curl: 0.85,
      thumb: 0.7,
    },
  },
  // Fingers on the keys.
  laptop: {
    left: {
      at: [0.075, 0.016, 0.045],
      finger: [0, -0.15, 1],
      back: [0, 1, 0],
      curl: 0.4,
      thumb: 0.5,
    },
    right: {
      at: [-0.075, 0.016, 0.045],
      finger: [0, -0.15, 1],
      back: [0, 1, 0],
      curl: 0.4,
      thumb: 0.5,
    },
  },
  stool: {},
  drop: {},
};

export const DRIBBLE_GRIP: GripSet = {
  right: {
    at: [0, 0.12, 0],
    finger: [0, 0.1, 1],
    back: [0, 1, 0],
    curl: 0.35,
    thumb: 0.3,
  },
};

export interface StationGrip {
  side: Side;
  at: Vec3;
  finger: Vec3;
  back: Vec3;
  curl: number;
  thumb: number;
}

export type StationRun = ActivityKind | 'work';

export interface ActivityGrips {
  hands: 'props' | 'targets' | 'both' | 'free';
  props: readonly PropKind[];
  targets: Readonly<Record<string, StationGrip>>;
  animal: string;
}

export const ACTIVITY_GRIPS: Readonly<Record<StationRun, ActivityGrips>> = {
  console: {
    hands: 'props',
    props: ['controller'],
    targets: {},
    animal: 'sits with the controller on the cushion and pats its buttons with a front paw',
  },
  pool: {
    hands: 'props',
    props: ['cue'],
    targets: {},
    animal: 'stands up with its front paws on the rail and bats the cue ball',
  },
  pingpong: {
    hands: 'props',
    props: ['paddle'],
    targets: {},
    animal: 'rears up at the end of the table with the paddle in a front paw',
  },
  arcade: {
    hands: 'targets',
    props: [],
    targets: {
      // Seen from the player: the stick at the left of the panel, the buttons at the right.
      stick: {
        side: 'left',
        at: [-0.13, 0.98, 0.37],
        finger: [0, 0.2, -1],
        back: [0, 1, 0],
        curl: 0.8,
        thumb: 0.5,
      },
      buttons: {
        side: 'right',
        at: [0.1, 0.95, 0.38],
        finger: [0, -0.1, -1],
        back: [0, 1, 0],
        curl: 0.35,
        thumb: 0.4,
      },
    },
    animal: 'sits below the cabinet watching the screen, hopping at every point',
  },
  basketball: {
    hands: 'props',
    props: ['basketball'],
    targets: {},
    animal: 'bounces the ball off its nose and heads it at the hoop',
  },
  reading: {
    hands: 'props',
    props: ['book'],
    targets: {},
    animal: 'curls up in the nook with the book open between its paws',
  },
  garden: {
    hands: 'props',
    props: ['wateringCan'],
    targets: {},
    animal: 'noses at the bed with the can tipped over by its paw',
  },
  work: {
    hands: 'props',
    props: ['laptop'],
    targets: {},
    animal: 'types with both front paws',
  },
  swim: { hands: 'free', props: [], targets: {}, animal: 'dog-paddles' },
  sunbathe: { hands: 'free', props: [], targets: {}, animal: 'lies curled up on the lounger' },
  coffeeChat: { hands: 'free', props: [], targets: {}, animal: 'sits and listens' },
  petPlay: { hands: 'free', props: [], targets: {}, animal: 'plays with the owner' },
};

const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

export function lerpGrip(a: HandGrip, b: HandGrip, t: number): HandGrip {
  return {
    at: mix(a.at, b.at, t),
    finger: mix(a.finger, b.finger, t),
    back: mix(a.back, b.back, t),
    curl: a.curl + (b.curl - a.curl) * t,
    thumb: a.thumb + (b.thumb - a.thumb) * t,
  };
}

/** Waiting for the turn: both hands on top of the cue, its butt on the floor, leaning on it */
export const CUE_LEAN_GRIPS: Required<GripSet> = {
  right: {
    at: [0, 0, 1.0],
    finger: [0.3, -0.7, 0.6],
    back: [-0.9, 0.2, 0],
    curl: 0.75,
    thumb: 0.75,
  },
  left: {
    at: [0, 0, 1.15],
    finger: [-0.3, -0.7, 0.6],
    back: [0.9, 0.2, 0],
    curl: 0.75,
    thumb: 0.75,
  },
};
