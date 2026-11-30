import type { Buddy, Script } from '../sim/Buddy';
import type { Simulation } from '../sim/Simulation';
import { cursorCuriosity } from './reactions';
import {
  cornerPeek,
  dozeStand,
  fishing,
  keepyUppy,
  lookWave,
  readProne,
  sipMug,
  sitKick,
  soloTower,
  stretchYawn,
} from './solo';
import {
  coffeeChat,
  coopTower,
  highFive,
  jugglingPass,
  napPile,
  paperPlane,
  piggyback,
  rockPaperScissors,
  soccerPenalty,
  tag,
} from './social';
import { chance, gesture, relocate, rnd, sitDown, standUp, wait, waitWith, walkTo } from './script';

export type Pool = 'idle' | 'move' | 'social';

export interface BehaviorDef {
  id: string;
  /** Catalog number (ART_DIRECTION_V2 section C), 0 for the additions */
  num: number;
  pool: Pool;
  weight: number;
  dur: readonly [number, number];
  // uses more than 120 px of space or a big prop: one at a time.
  big?: boolean;
  group?: readonly [number, number];
  quietOk?: boolean;
  /** Only in quiet hours */
  nightOnly?: boolean;
  reducedOk?: boolean;
  can?: (sim: Simulation, b: Buddy) => boolean;
  run: (sim: Simulation, b: Buddy, members: Buddy[]) => Script;
}

function* walkAbout(sim: Simulation, b: Buddy): Script {
  // Try a few short trips and take the first that does not end up next to a friend or under the
  // cursor
  let best = b.x;
  let bestRoom = -1;
  for (let i = 0; i < 6; i++) {
    const dir = b.rng() < 0.5 ? 1 : -1;
    const px = (b.size / 64) * rnd(b, 90, 270);
    let x = b.x + dir * px;
    if (x < b.minX + 20 || x > b.maxX - 20) x = b.x - dir * px;
    x = sim.world.clampX(x, b.size * 0.4);
    const others = sim.others(b).map((o) => Math.abs((o.targetX ?? o.x) - x));
    // (the space to the nearest friend counts up to "enough"
    const enough = b.size * 1.3;
    const room =
      Math.min(enough, ...others) +
      (sim.cursorClear(x, sim.world.floorY - b.size * 0.5, 0) ? 1000 : 0) +
      (sim.underPanel(x) ? 0 : 2000);
    if (room > bestRoom) {
      bestRoom = room;
      best = x;
    }
    if (room >= enough + 3000) break;
  }
  yield* walkTo(sim, b, best);
  yield* wait(sim, rnd(b, 0.5, 1.5));
}

// 12. Run with dust: relocating over 300 px (to the far side of the screen, say).
function* runAcross(sim: Simulation, b: Buddy): Script {
  const w = sim.world;
  const far = b.x < w.centerX ? rnd(b, 0.6, 0.9) : rnd(b, 0.1, 0.4);
  const x = w.clampX(w.width * far, b.size * 0.4);
  // never to a stretch under a panel (the "Needs you" strip): a fresh spot in the open instead
  yield* walkTo(sim, b, sim.underPanel(x) ? sim.pickSpot(b) : x, { run: true });
  yield* wait(sim, rnd(b, 0.4, 1.2));
}

function* sitCalm(sim: Simulation, b: Buddy): Script {
  yield* sitDown(sim, b, 'sit_idle');
  yield* wait(sim, rnd(b, 12, 25));
  yield* standUp(sim, b);
}

function* sleepSit(sim: Simulation, b: Buddy): Script {
  yield* relocate(sim, b);
  yield* sitDown(sim, b, 'sit_lean');
  const total = rnd(b, 60, 150);
  let nextZ = 0;
  yield* waitWith(sim, total, (t) => {
    if (t > nextZ) {
      nextZ = t + rnd(b, 3.5, 5.5);
      sim.burst('zzz', b.x + b.dir * b.size * 0.2, b.y - b.size * 0.7, 1, {
        speed: 6,
        size: 9,
        life: 2.4,
        vy: 12,
      });
    }
  });
  yield* standUp(sim, b);
}

const spaceAroundCursor = (sim: Simulation, b: Buddy): boolean =>
  sim.cursorClear(b.x, b.centerY, b.size * 2.2);

export const BEHAVIORS: readonly BehaviorDef[] = [
  { id: 'sit_kick', num: 1, pool: 'idle', weight: 10, dur: [10, 30], run: sitKick },
  { id: 'stretch_yawn', num: 2, pool: 'idle', weight: 8, dur: [3, 4], run: stretchYawn },
  { id: 'look_wave', num: 3, pool: 'idle', weight: 6, dur: [3, 4], run: lookWave },
  { id: 'sip_mug', num: 4, pool: 'idle', weight: 7, dur: [5, 6], run: sipMug },
  { id: 'doze_stand', num: 5, pool: 'idle', weight: 5, dur: [6, 8], quietOk: true, run: dozeStand },
  {
    id: 'keepy_uppy',
    num: 6,
    pool: 'idle',
    weight: 5,
    dur: [8, 12],
    can: spaceAroundCursor,
    run: keepyUppy,
  },
  {
    id: 'read_prone',
    num: 7,
    pool: 'idle',
    weight: 5,
    dur: [14, 20],
    can: spaceAroundCursor,
    run: readProne,
  },
  {
    id: 'corner_peek',
    num: 8,
    pool: 'idle',
    weight: 4,
    dur: [6, 12],
    // not the corner a panel (the "Needs you" strip) sits in: nobody would see the peek
    can: (sim, b) =>
      !sim.underPanel(sim.world.corner(b.x < sim.world.centerX ? 'L' : 'R', b.size * 0.7)),
    run: cornerPeek,
  },
  {
    id: 'fishing',
    num: 9,
    pool: 'idle',
    weight: 3,
    dur: [18, 26],
    can: spaceAroundCursor,
    run: fishing,
  },
  {
    id: 'solo_tower',
    num: 10,
    pool: 'idle',
    weight: 3,
    dur: [12, 18],
    big: true,
    can: spaceAroundCursor,
    run: soloTower,
  },
  {
    id: 'cursor_curiosity',
    num: 34,
    pool: 'idle',
    weight: 14,
    dur: [4, 12],
    can: (sim, b) => sim.cursor.parked && sim.time - b.lastCuriousAt > 600,
    run: cursorCuriosity,
  },
  // reduced motion / night additions
  { id: 'sit_calm', num: 0, pool: 'idle', weight: 6, dur: [12, 25], reducedOk: true, run: sitCalm },
  {
    id: 'sleep_sit',
    num: 0,
    pool: 'idle',
    weight: 9,
    dur: [60, 150],
    quietOk: true,
    nightOnly: true,
    reducedOk: true,
    run: sleepSit,
  },

  { id: 'walk', num: 11, pool: 'move', weight: 10, dur: [3, 9], run: walkAbout },
  { id: 'run', num: 12, pool: 'move', weight: 6, dur: [2, 5], run: runAcross },

  {
    id: 'soccer',
    num: 19,
    pool: 'social',
    weight: 5,
    dur: [10, 16],
    big: true,
    group: [2, 2],
    run: soccerPenalty,
  },
  {
    id: 'high_five',
    num: 20,
    pool: 'social',
    weight: 8,
    dur: [3, 8],
    group: [2, 2],
    run: highFive,
  },
  {
    id: 'tag',
    num: 21,
    pool: 'social',
    weight: 4,
    dur: [9, 14],
    big: true,
    group: [2, 3],
    run: tag,
  },
  {
    id: 'piggyback',
    num: 22,
    pool: 'social',
    weight: 3,
    dur: [7, 12],
    group: [2, 2],
    run: piggyback,
  },
  {
    id: 'rps',
    num: 24,
    pool: 'social',
    weight: 6,
    dur: [5, 9],
    group: [2, 2],
    run: rockPaperScissors,
  },
  {
    id: 'paper_plane',
    num: 25,
    pool: 'social',
    weight: 5,
    dur: [6, 10],
    group: [2, 2],
    run: paperPlane,
  },
  {
    id: 'juggling',
    num: 26,
    pool: 'social',
    weight: 3,
    dur: [8, 12],
    group: [2, 2],
    run: jugglingPass,
  },
  {
    id: 'coop_tower',
    num: 27,
    pool: 'social',
    weight: 3,
    dur: [15, 22],
    big: true,
    group: [2, 2],
    run: coopTower,
  },
  {
    id: 'nap_pile',
    num: 28,
    pool: 'social',
    weight: 10,
    dur: [60, 150],
    big: true,
    group: [2, 4],
    quietOk: true,
    nightOnly: true,
    reducedOk: true,
    run: napPile,
  },
  {
    id: 'coffee_chat',
    num: 29,
    pool: 'social',
    weight: 6,
    dur: [10, 14],
    group: [2, 2],
    run: coffeeChat,
  },
];

export const BEHAVIOR_BY_ID: ReadonlyMap<string, BehaviorDef> = new Map(
  BEHAVIORS.map((d) => [d.id, d]),
);

// Probabilities of picking from each pool (renormalised over the pools that have something
// eligible).
export const POOL_WEIGHT: Record<Pool, number> = { idle: 0.55, move: 0.2, social: 0.25 };

// Re-exported so the tests and the scheduler can reach the helpers without a second import line
export { chance, gesture };
