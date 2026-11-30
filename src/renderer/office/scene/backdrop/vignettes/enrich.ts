import { extentOf } from '../zones';
import { compile, evalActor, newActorState } from './engine';
import type { ActorDef, Beat, SpawnDef, VignetteDef } from './types';

export const EXHAUST_EVERY = 3;
export const RING_EVERY = 2.6;

function modelOf(a: ActorDef): string {
  return Array.isArray(a.model) ? a.model[0]! : a.model;
}

// Does the script already emit this sprite from this actor?
function emitsFrom(def: VignetteDef, actor: string, sprites: readonly string[]): boolean {
  return def.beats.some(
    (b) => 'spawn' in b && b.spawn.from.actor === actor && sprites.includes(b.spawn.sprite),
  );
}

function span(def: VignetteDef): { from: number; to: number } {
  return { from: Math.min(1, def.duration * 0.05), to: Math.max(2, def.duration - 3) };
}

const openX = (x: number): boolean => x >= 0.12 && x <= 0.88;

/** A little burst of dust where an actor arrives or leaves */
function poof(actor: string, at: number, small: boolean): Beat {
  return {
    at: Math.max(0, at),
    spawn: {
      sprite: 'puff',
      n: small ? 3 : 5,
      dur: 0.35,
      from: { actor, dy: -4, spreadX: small ? 6 : 14 },
      angle: [-165, -15],
      speed: [6, 16],
      life: [0.8, 1.3],
      size: [0.26, 0.46],
      grow: 0.6,
      tints: ['#FFFFFF'],
      alpha: 0.5,
    },
  };
}

const scratch = newActorState();

function arrivals(def: VignetteDef, index: number): { arrive: number | null; leave: number | null } {
  const c = compile(def);
  let first = -1;
  let last = -1;
  let firstOk = false;
  let lastOk = false;
  for (let t = 0; t <= def.duration + 1e-6; t += 0.25) {
    const st = evalActor(c, index, t, scratch);
    if (st.s < 0.5) continue;
    const ok = openX(st.x) && st.y > -0.3 && st.y < 0.3;
    if (first < 0) {
      first = t;
      firstOk = ok;
    }
    last = t;
    lastOk = ok;
  }
  if (first < 0) return { arrive: null, leave: null };
  // still there at the end: it goes with the run's fade-out
  const leaves = last >= def.duration - 0.3 ? Math.max(0, def.duration - 1.1) : last;
  return { arrive: firstOk ? (first === 0 ? 0.4 : first) : null, leave: lastOk ? leaves : null };
}

export function enrich(def: VignetteDef): VignetteDef {
  const extra: Beat[] = [];
  const { from, to } = span(def);
  const dur = to - from;
  for (const actor of def.actors) {
    const e = extentOf(modelOf(actor));
    if (!e) continue;
    const stage = actor.stage ?? def.stage;
    if (e.kind === 'car' && stage === 'road' && !emitsFrom(def, actor.id, ['puff', 'drop', 'dust'])) {
      const spawn: SpawnDef = {
        sprite: 'puff',
        n: Math.max(3, Math.round(dur / EXHAUST_EVERY)),
        dur,
        from: { actor: actor.id, dy: -7, spreadX: 6 },
        angle: [-115, -65],
        speed: [4, 9],
        life: [1.1, 1.8],
        size: [0.2, 0.36],
        grow: 0.45,
        tints: ['#FFFFFF'],
        alpha: 0.24,
      };
      extra.push({ at: from, spawn });
    } else if (
      (e.kind === 'waterfowl' || e.kind === 'boat') &&
      stage === 'pond' &&
      !emitsFrom(def, actor.id, ['ripple'])
    ) {
      const spawn: SpawnDef = {
        sprite: 'ripple',
        n: Math.max(3, Math.round(dur / RING_EVERY)),
        dur,
        from: { actor: actor.id },
        angle: [0, 0],
        speed: [0, 0],
        life: [2.4, 3.2],
        size: [0.4, 0.6],
        grow: 0.5,
        tints: ['#FFFFFF'],
        alpha: 0.4,
        rot: [0, 0],
      };
      extra.push({ at: from, spawn });
    }
  }
  // arrivals and departures in the middle of a lane
  def.actors.forEach((actor, i) => {
    const e = extentOf(modelOf(actor));
    const stage = actor.stage ?? def.stage;
    if (!e || e.kind === 'flyer' || stage === 'sky') return;
    // (an actor with no beats at all is just there, and an actor that keeps its own dust keeps it)
    if (!def.beats.some((b) => 'actor' in b && b.actor === actor.id)) return;
    if (emitsFrom(def, actor.id, ['puff', 'poof'])) return;
    const { arrive, leave } = arrivals(def, i);
    const small = e.kind === 'fixture' || e.kind === 'waterfowl';
    if (arrive !== null) extra.push(poof(actor.id, arrive - 0.1, small));
    if (leave !== null) extra.push(poof(actor.id, leave - 0.15, small));
  });
  return extra.length === 0 ? def : { ...def, beats: [...def.beats, ...extra] };
}
