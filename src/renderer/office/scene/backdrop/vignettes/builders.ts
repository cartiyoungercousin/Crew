// A small vocabulary for writing vignettes in code (vignettes/scenes/*.ts) instead of long JSON

import type { TimeOfDayName } from '../../../../shared/theme/sceneTokens';
import type {
  ActorDef,
  ActorProps,
  Beat,
  Ease,
  LightDef,
  LoopDef,
  SpawnDef,
  VignetteDef,
} from './types';

// the times of day a scene may play in.
export const DAYTIME: TimeOfDayName[] = ['morning', 'day', 'golden'];
export const NIGHT: TimeOfDayName[] = ['night'];
export const ANYTIME: TimeOfDayName[] = ['morning', 'day', 'golden', 'night'];

export const CAR_LIGHTS: LightDef[] = [
  { at: [-0.48, 0.5, 1.36], color: '#FFF1C9', size: 0.12 },
  { at: [0.48, 0.5, 1.36], color: '#FFF1C9', size: 0.12 },
  { at: [-0.46, 0.5, -1.3], color: '#F28B82', size: 0.08 },
  { at: [0.46, 0.5, -1.3], color: '#F28B82', size: 0.08 },
];

const V = 'environment/vignettes/';
export const M = {
  person: `${V}person/person`,
  jogger: `${V}jogger/jogger`,
  mail: `${V}mail-carrier/mail-carrier`,
  dogWalker: `${V}dog-walker/dog-walker`,
  kid: `${V}balloon-kid/balloon-kid`,
  juggler: `${V}juggler/juggler`,
  marshal: `${V}marshal/marshal`,
  pug: `${V}pug/pug`,
  horse: `${V}horse/horse`,
  llama: `${V}llama/llama`,
  zebra: `${V}zebra/zebra`,
  sheep: `${V}sheep/sheep`,
  pig: `${V}pig/pig`,
  cow: `${V}cow/cow`,
  bus: `${V}bus/bus`,
  sedan: `${V}car-sedan/car-sedan`,
  sports: `${V}car-sports/car-sports`,
  suv: `${V}car-suv/car-suv`,
  taxi: `${V}car-taxi/car-taxi`,
  iceCream: `${V}van-icecream/van-icecream`,
  deliveryVan: `${V}van-delivery/van-delivery`,
  garbage: `${V}cars/garbage-truck`,
  truck: `${V}cars/truck`,
  tractor: `${V}cars/tractor`,
  van: `${V}cars/van`,
  police: `${V}cars/police`,
  train: `${V}train/train`,
  bridge: `${V}bridge/bridge`,
  plane: `${V}toy-plane/toy-plane`,
  runwayLight: `${V}runway-light/runway-light`,
  sailboat: `${V}sailboat/sailboat`,
  whale: `${V}whale/whale`,
  ducks: `${V}ducks/ducks`,
  balloon: `${V}balloon/balloon`,
  blimp: `${V}blimp/blimp`,
  tent: `${V}tent/tent`,
} as const;

export const KENNEY_CARS: string[] = [
  `${V}cars/sedan`,
  `${V}cars/sedan-sports`,
  `${V}cars/hatchback-sports`,
  `${V}cars/suv`,
  `${V}cars/taxi`,
];
export const BLENDER_CARS: string[] = [M.sedan, M.sports, M.suv, M.taxi];

export function actor(id: string, model: string | string[], extra: Partial<ActorDef> = {}): ActorDef {
  return { id, model, ...extra };
}

export function kenney(id: string, model: string | string[], extra: Partial<ActorDef> = {}): ActorDef {
  return { id, model, lights: CAR_LIGHTS, ...extra };
}

export const set = (a: string, props: ActorProps, at = 0): Beat => ({ at, actor: a, set: props });

export const move = (
  a: string,
  to: ActorProps,
  at: number,
  dur: number,
  ease?: Ease,
): Beat => ({ at, actor: a, to, dur, ...(ease ? { ease } : {}) });

export const clip = (a: string, name: string, at = 0, speed?: number, loop?: boolean): Beat => ({
  at,
  actor: a,
  clip: { name, ...(speed !== undefined ? { speed } : {}), ...(loop === false ? { loop: false } : {}) },
});

export const loop = (a: string, l: LoopDef, at = 0): Beat => ({ at, actor: a, loop: l });
export const show = (a: string, nodes: string[], at = 0): Beat => ({ at, actor: a, show: nodes });
export const hide = (a: string, nodes: string[], at = 0): Beat => ({ at, actor: a, hide: nodes });

/** pop an actor in: it starts tiny (set s 0.05 at 0) and grows with an overshoot at `at` */
export const pop = (a: string, at: number, dur = 1.1): Beat =>
  move(a, { s: 1 }, at, dur, 'overshoot');

export const gone = (a: string, at: number, dur = 1.3): Beat => move(a, { s: 0.05 }, at, dur, 'in');

export const emit = (at: number, spawn: SpawnDef): Beat => ({ at, spawn });

// Little puffs of exhaust or smoke from an actor.
export function puffs(
  actorId: string,
  at: number,
  dur: number,
  n: number,
  opts: Partial<SpawnDef> & { dy?: number; dx?: number } = {},
): Beat {
  const { dy = -10, dx = 0, ...rest } = opts;
  return emit(at, {
    sprite: 'puff',
    n,
    dur,
    from: { actor: actorId, dy, dx },
    angle: [-115, -65],
    speed: [5, 11],
    life: [1.4, 2.2],
    size: [0.3, 0.55],
    grow: 0.4,
    tints: ['#FFFFFF'],
    alpha: 0.4,
    ...rest,
  });
}

export function ripples(actorId: string, at: number, dur: number, n: number, alpha = 0.45): Beat {
  return emit(at, {
    sprite: 'ripple',
    n,
    dur,
    from: { actor: actorId },
    angle: [0, 0],
    speed: [0, 0],
    life: [2.4, 3.2],
    size: [0.4, 0.6],
    grow: 0.5,
    tints: ['#FFFFFF'],
    alpha,
    rot: [0, 0],
  });
}

/** A splash of drops from an actor (or a lane point) */
export function splash(
  at: number,
  from: SpawnDef['from'],
  n = 10,
  speed: [number, number] = [34, 70],
): Beat {
  return emit(at, {
    sprite: 'drop',
    n,
    from,
    angle: [-130, -50],
    speed,
    life: [0.7, 1.2],
    gravity: 170,
    size: [0.6, 1],
    tints: ['#FFFFFF'],
    alpha: 0.9,
  });
}

type SceneOpts = Omit<VignetteDef, 'id' | 'rarity' | 'stage' | 'duration' | 'actors' | 'beats'>;

// A vignette: the id, how rare, where, how long, the actors and the beats, and the rest of the
// definition
export function scene(
  id: string,
  rarity: VignetteDef['rarity'],
  stage: VignetteDef['stage'],
  duration: number,
  actors: ActorDef[],
  beats: (Beat | Beat[])[],
  opts: SceneOpts = {},
): VignetteDef {
  return { id, rarity, stage, duration, ...opts, actors, beats: beats.flat() };
}

export function each<T>(n: number, make: (i: number) => T): T[] {
  return Array.from({ length: n }, (_, i) => make(i));
}
