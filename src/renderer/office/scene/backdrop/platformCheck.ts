import {
  PLATFORM_STYLE,
  hiddenIn,
  insidePortal,
  overhang,
  platformOf,
  turned,
  type Footprint,
  type Platform,
} from './platform';
import { CLOUD_TERRACE, STAGES, type LaneWorld, type StageId } from './theme';
import {
  AIRBORNE_Y,
  compile,
  evalActor,
  lanePoint,
  newActorState,
  newPlaced,
  placeActor,
  runFade,
} from './vignettes/engine';
import type { VignetteDef } from './vignettes/types';

function actorFraction(t: number, duration: number): number {
  const f = runFade(t, duration, 0, 1.6);
  return f * f * (3 - 2 * f);
}

export const MODEL_SCALE = CLOUD_TERRACE.vignettes.modelScale;

export type PlatformModel = (stage: StageId, lane: LaneWorld) => Platform | null;

export const SHIPPED: PlatformModel = (stage, lane) => platformOf(stage, lane);

export const STRIP_ONLY: PlatformModel = (stage, lane) => {
  const style = PLATFORM_STYLE[stage];
  if (!style) return null;
  const pond = style.disc > 0;
  return {
    stage,
    length: lane.length,
    half: pond ? 0 : lane.width / 2,
    depth: 0,
    roof: 0,
    disc: pond ? style.disc : 0,
  };
};

export interface Offence {
  kind: 'off' | 'pop' | 'clip' | 'sunk';
  vignette: string;
  actor: string;
  stage: StageId;
  t: number;
  mirror: boolean;
  over: number;
  u: number;
  v: number;
  length: number;
}

export interface Tally {
  frames: number;
  off: number;
  // Frames where an actor vanished into a portal with part of it still outside; and planes under a
  // hangar's roof.
  pops: number;
  clips: number;
  sunk: number;
  tooTall: { vignette: string; actor: string; by: number }[];
  worst: number;
  maxClamp: number;
  offences: Offence[];
  // Runs (vignette x lane layout x direction) and those with at least one offence.
  runs: number;
  runsOff: number;
  vignettesOff: Set<string>;
  byStage: Map<StageId, number>;
  byActor: Map<string, number>;
  byCause: { end: number; side: number; water: number };
}

export function newTally(): Tally {
  return {
    frames: 0,
    off: 0,
    pops: 0,
    clips: 0,
    sunk: 0,
    tooTall: [],
    worst: 0,
    maxClamp: 0,
    offences: [],
    runs: 0,
    runsOff: 0,
    vignettesOff: new Set(),
    byStage: new Map(),
    byActor: new Map(),
    byCause: { end: 0, side: 0, water: 0 },
  };
}

export interface CheckOptions {
  /** Which platform each lane has (default: the shipped one) */
  platform?: PlatformModel;
  mode?: 'engine' | 'scripts' | 'raw';
  dt?: number;
  // overhang under this (world units) is not counted: a footprint is a box and an arm is not a
  // foot.
  tolerance?: number;
  minScale?: number;
  // Keep this many offences per vignette.
  keep?: number;
}

export const SUNK_Y = 0.3;

const DEFAULTS = { dt: 0.2, tolerance: 0.03, minScale: 0.2, keep: 3 };

const st = newActorState();
const placed = newPlaced();
const turnOut = { a: 0, b: 0 };

/** Play one vignette on these lanes, one direction, and tally every frame */
export function checkRun(
  def: VignetteDef,
  lanes: Readonly<Record<StageId, LaneWorld>>,
  mirror: boolean,
  tally: Tally,
  options: CheckOptions = {},
): void {
  const o = { ...DEFAULTS, ...options };
  const platformFor = o.platform ?? SHIPPED;
  const mode = o.mode ?? 'engine';
  const c = compile(def);
  let runOff = false;
  const kept = new Map<string, number>();
  const note = (off: Offence): void => {
    runOff = true;
    tally.vignettesOff.add(off.vignette);
    const n = kept.get(off.vignette) ?? 0;
    if (n < o.keep) {
      kept.set(off.vignette, n + 1);
      tally.offences.push(off);
    }
  };
  for (let i = 0; i < def.actors.length; i++) {
    const actor = def.actors[i]!;
    const stage = actor.stage ?? def.stage;
    const lane = lanes[stage];
    const plat = platformFor(stage, lane);
    const con = c.contacts[i];
    if (!plat || !con || con.kind === 'flyer') continue;
    let tallest = 0;
    for (let t = 0; t <= def.duration + 1e-6; t += o.dt) {
      evalActor(c, i, t, st);
      const eff = st.s * actorFraction(t, def.duration);
      if (mode !== 'raw') {
        placeActor(c, i, st, lane, stage, mirror, MODEL_SCALE, placed, mode === 'engine');
      } else {
        lanePoint(lane, st.x, st.lat, st.y, mirror, placed, st.along);
        placed.hidden = false;
        placed.clamped = 0;
      }
      if (placed.clamped > tally.maxClamp) tally.maxClamp = placed.clamped;
      const rx = placed.x - lane.ax;
      const rz = placed.z - lane.az;
      const u = rx * lane.dx + rz * lane.dz;
      const v = -rx * lane.dz + rz * lane.dx;
      const yaw = (actor.yaw0 ?? 0) + st.yaw + (mirror ? 180 : 0);
      const point = (o2: Partial<Offence>): Offence => ({
        kind: 'off',
        vignette: def.id,
        actor: actor.id,
        stage,
        t,
        mirror,
        over: 0,
        u,
        v,
        length: plat.length,
        ...o2,
      });
      if (st.y < -SUNK_Y && eff >= o.minScale) {
        tally.sunk++;
        note(point({ kind: 'sunk', over: -st.y - SUNK_Y }));
      }
      if (con.kind === 'plane' && st.y > AIRBORNE_Y) {
        // in the air: not on the platform, but it must clear the roof of a hangar it flies over
        const K = (actor.size ?? 1) * MODEL_SCALE * st.s;
        turned(con.hl * K, con.hw * K, yaw, turnOut);
        if (
          eff >= o.minScale &&
          mode !== 'raw' &&
          plat.roof > 0 &&
          (u + turnOut.a > plat.length || u - turnOut.a < 0) &&
          st.y < plat.roof
        ) {
          tally.clips++;
          note(point({ kind: 'clip', over: plat.roof - st.y }));
        }
        continue;
      }
      // deep in a portal the engine does not draw it (placeActor
      const K0 = (actor.size ?? 1) * MODEL_SCALE * st.s;
      turned(con.hl * K0, con.hw * K0, yaw, turnOut);
      const f0: Footprint = { u, v, a: turnOut.a, b: turnOut.b };
      if (mode !== 'raw' && hiddenIn(plat, f0)) {
        if (eff >= o.minScale && !insidePortal(plat, f0)) {
          tally.pops++;
          note(point({ kind: 'pop' }));
        }
        continue;
      }
      if (eff < o.minScale) continue;
      const K = (actor.size ?? 1) * MODEL_SCALE * eff;
      turned(con.hl * K, con.hw * K, yaw, turnOut);
      const f: Footprint = { u, v, a: turnOut.a, b: turnOut.b };
      tally.frames++;
      const over = overhang(plat, f);
      if (over > o.tolerance) {
        tally.off++;
        if (over > tally.worst) tally.worst = over;
        tally.byStage.set(stage, (tally.byStage.get(stage) ?? 0) + 1);
        const key = `${def.id}/${actor.id}`;
        tally.byActor.set(key, (tally.byActor.get(key) ?? 0) + 1);
        if (plat.disc > 0) tally.byCause.water++;
        else if (f.u - f.a < -plat.depth - o.tolerance || f.u + f.a > plat.length + plat.depth + o.tolerance)
          tally.byCause.end++;
        else tally.byCause.side++;
        note(point({ over }));
      }
      // anything that is partly or wholly in a portal must be lower than the portal
      if (f.u - f.a < 0 || f.u + f.a > plat.length) tallest = Math.max(tallest, con.h * K);
    }
    if (mode !== 'raw' && plat.roof > 0 && tallest > plat.roof - 0.02) {
      tally.tooTall.push({ vignette: def.id, actor: actor.id, by: tallest - (plat.roof - 0.02) });
    }
  }
  tally.runs++;
  if (runOff) tally.runsOff++;
}

export function checkCatalog(
  catalog: readonly VignetteDef[],
  lanes: Readonly<Record<StageId, LaneWorld>>,
  tally: Tally,
  options: CheckOptions = {},
): void {
  for (const def of catalog) {
    // a scene with nothing on a lane (the sky's) has nothing to check
    if (!def.actors.some((a) => (a.stage ?? def.stage) !== 'sky')) continue;
    for (const mirror of [false, true]) checkRun(def, lanes, mirror, tally, options);
  }
}

// A lane of a given length laid out along x, for checks that do not need the camera
export function syntheticLanes(length: number, latSign: 1 | -1 = 1): Record<StageId, LaneWorld> {
  const lanes = {} as Record<StageId, LaneWorld>;
  for (const stage of STAGES) {
    const def = CLOUD_TERRACE.lanes[stage];
    lanes[stage] = {
      ax: -length / 2,
      az: 0,
      bx: length / 2,
      bz: 0,
      y: def.y,
      width: def.width,
      latSign,
      dx: 1,
      dz: 0,
      length: stage === 'pond' ? def.width * 1.25 : length,
    };
  }
  return lanes;
}
