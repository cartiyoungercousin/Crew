import { contactOf, type Contact } from '../contact';
import { FITTED_LAT, hiddenIn, platformOf, sideLimit, turned, type Platform } from '../platform';
import { clamp, hash01, lerp, seedOf } from '../rng';
import type { LaneWorld, StageId } from '../theme';
import type { Run } from './scheduler';
import type { ActorDef, Beat, Ease, LoopDef, SpawnDef, VignetteDef } from './types';

export { FITTED_LAT };

export interface ActorState {
  x: number;
  along: number;
  lat: number;
  y: number;
  yaw: number;
  pitch: number;
  roll: number;
  s: number;
  /** The clip playing, and since when (vignette seconds), how fast, and whether it loops */
  clip: string | null;
  clipAt: number;
  clipSpeed: number;
  clipLoop: boolean;
  nodes: Map<string, boolean>;
}

export function newActorState(): ActorState {
  return {
    x: 0.5,
    along: 0,
    lat: 0,
    y: 0,
    yaw: 0,
    pitch: 0,
    roll: 0,
    s: 1,
    clip: null,
    clipAt: 0,
    clipSpeed: 1,
    clipLoop: true,
    nodes: new Map(),
  };
}

// Where the engine puts what it computes: the backdrop's actor rigs and sprite batch (or a test
// double)
export interface PoseSink {
  actor(
    index: number,
    x: number,
    y: number,
    z: number,
    yawDeg: number,
    pitchDeg: number,
    rollDeg: number,
    scale: number,
    state: ActorState,
    stage: StageId,
  ): void;
  particle(
    sprite: string,
    sx: number,
    sy: number,
    scale: number,
    rot: number,
    alpha: number,
    tint: number,
  ): void;
}

export interface DrawContext {
  /** The canvas in px (for effects placed on the screen) */
  width: number;
  height: number;
  lanes: Record<StageId, LaneWorld>;
  project: (x: number, y: number, z: number, out: { x: number; y: number }) => void;
  /** Design px to screen px */
  k: number;
  modelScale: number;
  // 0..1, from the fade at the run's ends and when it is suspended.
  fade: number;
}

export interface Compiled {
  def: VignetteDef;
  actors: ActorDef[];
  /** what of each actor rests on its platform (contact.ts) */
  contacts: (Contact | null)[];
  perActor: Beat[][];
  spawns: { at: number; spawn: SpawnDef; index: number; tints: number[] }[];
}

const cache = new WeakMap<VignetteDef, Compiled>();

function hexToInt(hex: string): number {
  return Number.parseInt(hex.slice(1), 16);
}

export function compile(def: VignetteDef): Compiled {
  const hit = cache.get(def);
  if (hit) return hit;
  const index = new Map(def.actors.map((a, i) => [a.id, i] as const));
  const perActor: Beat[][] = def.actors.map(() => []);
  const spawns: Compiled['spawns'] = [];
  const entries: { beat: Beat; actor: number }[] = [];
  def.beats.forEach((beat, i) => {
    if ('spawn' in beat) {
      spawns.push({
        at: beat.at,
        spawn: beat.spawn,
        index: i,
        tints: (beat.spawn.tints ?? []).map(hexToInt),
      });
    } else {
      const actor = index.get(beat.actor);
      if (actor !== undefined) entries.push({ beat, actor });
    }
  });
  entries.sort((a, b) => a.beat.at - b.beat.at);
  for (const e of entries) perActor[e.actor]!.push(e.beat);
  const compiled: Compiled = {
    def,
    actors: def.actors,
    contacts: def.actors.map((a) => contactOf(a)),
    perActor,
    spawns,
  };
  cache.set(def, compiled);
  return compiled;
}

function ease(kind: Ease | undefined, p: number): number {
  switch (kind) {
    case 'inOut':
      return p * p * (3 - 2 * p);
    case 'in':
      return p * p;
    case 'out':
      return 1 - (1 - p) * (1 - p);
    case 'overshoot': {
      const c1 = 1.70158;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
    }
    default:
      return p;
  }
}

type Key = 'x' | 'along' | 'lat' | 'y' | 'yaw' | 'pitch' | 'roll' | 's';
const KEYS: readonly Key[] = ['x', 'along', 'lat', 'y', 'yaw', 'pitch', 'roll', 's'];

export function evalActor(c: Compiled, actor: number, t: number, out: ActorState): ActorState {
  out.x = 0.5;
  out.along = 0;
  out.lat = 0;
  out.y = 0;
  out.yaw = 0;
  out.pitch = 0;
  out.roll = 0;
  out.s = 1;
  out.clip = null;
  out.clipAt = 0;
  out.clipSpeed = 1;
  out.clipLoop = true;
  out.nodes.clear();
  let loop: LoopDef | null = null;
  let loopAt = 0;
  for (const beat of c.perActor[actor]!) {
    if (beat.at > t) break;
    if ('set' in beat) {
      for (const key of KEYS) {
        const v = beat.set[key];
        if (v !== undefined) out[key] = v;
      }
    } else if ('to' in beat) {
      const p = clamp((t - beat.at) / Math.max(1e-6, beat.dur), 0, 1);
      const k = ease(beat.ease, p);
      for (const key of KEYS) {
        const v = beat.to[key];
        if (v !== undefined) out[key] = p >= 1 ? v : lerp(out[key], v, k);
      }
    } else if ('clip' in beat) {
      out.clip = beat.clip?.name ?? null;
      out.clipAt = beat.at;
      out.clipSpeed = beat.clip?.speed ?? 1;
      out.clipLoop = beat.clip?.loop ?? true;
    } else if ('show' in beat) {
      for (const n of beat.show) out.nodes.set(n, true);
    } else if ('hide' in beat) {
      for (const n of beat.hide) out.nodes.set(n, false);
    } else if ('loop' in beat) {
      loop = beat.loop;
      loopAt = beat.at;
    }
  }
  if (loop) {
    const age = t - loopAt;
    if (loop.bob) out.y += loop.bob[0] * Math.sin((age / loop.bob[1]) * Math.PI * 2);
    if (loop.wobble) out.roll += loop.wobble[0] * Math.sin((age / loop.wobble[1]) * Math.PI * 2);
    if (loop.spin) out.yaw += loop.spin * age;
  }
  return out;
}

const RAD = Math.PI / 180;
const scratchA = newActorState();
const scratchO = newActorState();
const scratchP = { x: 0, y: 0 };
const worldOut = { x: 0, y: 0, z: 0, heading: 0 };

// A lane position (x fraction, lateral and vertical offsets) as a world point and the heading of
// travel.
export function lanePoint(
  lane: LaneWorld,
  x: number,
  lat: number,
  y: number,
  mirror: boolean,
  out: { x: number; y: number; z: number; heading: number },
  along = 0,
): void {
  const f = mirror ? 1 - x : x;
  const ahead = mirror ? -along : along;
  const side = lane.latSign !== undefined ? lat * lane.latSign * FITTED_LAT : mirror ? -lat : lat;
  out.x = lane.ax + (lane.bx - lane.ax) * f - lane.dz * side + lane.dx * ahead;
  out.z = lane.az + (lane.bz - lane.az) * f + lane.dx * side + lane.dz * ahead;
  out.y = lane.y + y;
  out.heading = Math.atan2(lane.dx, lane.dz) / RAD + (mirror ? 180 : 0);
}

export function stageOf(def: ActorDef, run: Run): StageId {
  return def.stage ?? run.def.stage;
}

export const AIRBORNE_Y = 0.25;

const platforms = new WeakMap<LaneWorld, Platform | null>();

// The platform of a lane (cached by the lane object: a refit makes new lane objects).
export function platformFor(lane: LaneWorld, stage: StageId): Platform | null {
  let p = platforms.get(lane);
  if (p === undefined) {
    p = platformOf(stage, lane);
    platforms.set(lane, p);
  }
  return p;
}

export interface Placed {
  x: number;
  y: number;
  z: number;
  heading: number;
  hidden: boolean;
  // How far the sideways clamp moved it (world units): the scripts keep this at 0, it is the safety
  // net
  clamped: number;
}

export function newPlaced(): Placed {
  return { x: 0, y: 0, z: 0, heading: 0, hidden: false, clamped: 0 };
}

const turnOut = { a: 0, b: 0 };

export function placeActor(
  c: Compiled,
  i: number,
  st: ActorState,
  lane: LaneWorld,
  stage: StageId,
  mirror: boolean,
  modelScale: number,
  out: Placed,
  clampSideways = true,
): void {
  lanePoint(lane, st.x, st.lat, st.y, mirror, out, st.along);
  out.hidden = false;
  out.clamped = 0;
  const con = c.contacts[i];
  const plat = platformFor(lane, stage);
  if (!plat || !con || con.kind === 'flyer') return;
  if (con.kind === 'plane' && st.y > AIRBORNE_Y) return;
  const def = c.actors[i]!;
  const k = (def.size ?? 1) * modelScale * st.s;
  turned(con.hl * k, con.hw * k, (def.yaw0 ?? 0) + st.yaw + (mirror ? 180 : 0), turnOut);
  const rx = out.x - lane.ax;
  const rz = out.z - lane.az;
  const u = rx * lane.dx + rz * lane.dz;
  const v = -rx * lane.dz + rz * lane.dx;
  if (hiddenIn(plat, { u, v, a: turnOut.a, b: turnOut.b })) {
    out.hidden = true;
    return;
  }
  // a pond has no sideways clamp (a boat's way across the disc is the script's; the tests keep it
  // on the water)
  if (plat.disc > 0 || !clampSideways) return;
  const lim = sideLimit(plat, turnOut.b);
  if (Math.abs(v) > lim) {
    const to = v > 0 ? lim : -lim;
    out.x += -lane.dz * (to - v);
    out.z += lane.dx * (to - v);
    out.clamped = Math.abs(to - v);
  }
}

const placed = newPlaced();

/** Draw one run at its current time into the sink */
export function drawRun(run: Run, ctx: DrawContext, sink: PoseSink): void {
  const c = compile(run.def);
  const t = run.t;
  const mirror = run.mirror;
  for (let i = 0; i < c.actors.length; i++) {
    const def = c.actors[i]!;
    const st = evalActor(c, i, t, scratchA);
    const stage = stageOf(def, run);
    placeActor(c, i, st, ctx.lanes[stage], stage, mirror, ctx.modelScale, placed);
    sink.actor(
      i,
      placed.x,
      placed.y,
      placed.z,
      placed.heading + (def.yaw0 ?? 0) + st.yaw,
      st.pitch,
      st.roll,
      // an actor deep inside a portal has no scale at all: the rig hides it
      placed.hidden ? 0 : st.s * (def.size ?? 1) * ctx.modelScale,
      st,
      stage,
    );
  }
  for (const sp of c.spawns) drawSpawn(run, c, sp, t, ctx, sink);
}

function drawSpawn(
  run: Run,
  c: Compiled,
  entry: Compiled['spawns'][number],
  t: number,
  ctx: DrawContext,
  sink: PoseSink,
): void {
  const sp = entry.spawn;
  const dur = sp.dur ?? 0;
  const seed = (run.seed ^ seedOf(run.def.id) ^ (entry.index * 7919)) | 0;
  const origin = sp.from.actor ? c.actors.findIndex((a) => a.id === sp.from.actor) : -1;
  const angle = sp.angle ?? [0, 360];
  const speed = sp.speed ?? [0, 0];
  const size = sp.size ?? [1, 1];
  const spin = sp.spin ?? [0, 0];
  const grav = sp.gravity ?? 0;
  const k = ctx.k;
  for (let i = 0; i < sp.n; i++) {
    const life = lerp(sp.life[0], sp.life[1], hash01(seed, i, 1));
    const born = entry.at + (dur > 0 ? (dur * (i + hash01(seed, i, 2))) / sp.n : 0);
    const age = t - born;
    if (age < 0 || age > life) continue;
    // where it started, on screen
    if (sp.from.sx !== undefined) {
      scratchP.x = sp.from.sx * ctx.width;
      scratchP.y = (sp.from.sy ?? 0.5) * ctx.height;
    } else if (origin >= 0) {
      const st = evalActor(c, origin, born, scratchO);
      const stage = stageOf(c.actors[origin]!, run);
      placeActor(c, origin, st, ctx.lanes[stage], stage, run.mirror, ctx.modelScale, placed);
      if (placed.hidden) continue;
      worldOut.x = placed.x;
      worldOut.y = placed.y;
      worldOut.z = placed.z;
    } else {
      const stage = sp.from.stage ?? run.def.stage;
      lanePoint(ctx.lanes[stage], sp.from.x ?? 0.5, 0, sp.from.y ?? 0, run.mirror, worldOut);
    }
    if (sp.from.sx === undefined) ctx.project(worldOut.x, worldOut.y, worldOut.z, scratchP);
    const ox =
      scratchP.x + ((sp.from.dx ?? 0) + (hash01(seed, i, 4) - 0.5) * (sp.from.spreadX ?? 0)) * k;
    const oy =
      scratchP.y + ((sp.from.dy ?? 0) + (hash01(seed, i, 3) - 0.5) * (sp.from.spreadY ?? 0)) * k;
    const a = (lerp(angle[0], angle[1], hash01(seed, i, 5)) * Math.PI) / 180;
    const v = lerp(speed[0], speed[1], hash01(seed, i, 6));
    let x = ox + (Math.cos(a) * v + (sp.wind ?? 0)) * age * k;
    const y = oy + (Math.sin(a) * v * age + 0.5 * grav * age * age) * k;
    if (sp.sway) {
      x += sp.sway[0] * k * Math.sin((age / sp.sway[1]) * Math.PI * 2 + hash01(seed, i, 7) * 6.28);
    }
    const u = age / life;
    const alpha = (sp.alpha ?? 1) * Math.min(1, u * 8) * (u > 0.6 ? (1 - u) / 0.4 : 1) * ctx.fade;
    if (alpha <= 0.003) continue;
    const s0 = lerp(size[0], size[1], hash01(seed, i, 8));
    const s = s0 * (sp.grow !== undefined ? lerp(sp.grow, 1, Math.min(1, u * 2)) : 1);
    const rot0 = sp.rot
      ? lerp(sp.rot[0], sp.rot[1], hash01(seed, i, 10))
      : hash01(seed, i, 10) * 360;
    const rot = lerp(spin[0], spin[1], hash01(seed, i, 9)) * age + rot0;
    const tint =
      entry.tints.length > 0
        ? entry.tints[Math.floor(hash01(seed, i, 11) * entry.tints.length)]!
        : -1;
    sink.particle(sp.sprite, x, y, s, rot, alpha, tint);
  }
}

/** The fade at the ends of a run: in over 0.8 s, out over 1.2 s, times the suspended fade */
export function runFade(
  t: number,
  duration: number,
  suspended: number,
  suspendFade: number,
): number {
  const fadeIn = clamp(t / 0.8, 0, 1);
  const fadeOut = clamp((duration - t) / 1.2, 0, 1);
  const hold = 1 - clamp(suspended / suspendFade, 0, 1);
  return Math.min(fadeIn, fadeOut) * hold;
}
