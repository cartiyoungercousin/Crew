// The data format of a vignette (backdrop/vignettes/*.json)

import type { TimeOfDayName } from '../../../../shared/theme/sceneTokens';
import type { Season } from '../motion';
import type { StageId } from '../theme';

export type Rarity = 'common' | 'uncommon' | 'rare';
export const RARITIES: readonly Rarity[] = ['common', 'uncommon', 'rare'];
export type Ease = 'linear' | 'inOut' | 'in' | 'out' | 'overshoot';

export interface ActorProps {
  x?: number;
  along?: number;
  lat?: number;
  y?: number;
  yaw?: number;
  pitch?: number;
  roll?: number;
  s?: number;
}

/** A small light that comes on at night (headlights, wing lights), in the model's own units */
export interface LightDef {
  at: [number, number, number];
  color: string;
  size?: number;
  blink?: number;
  always?: boolean;
}

export interface ActorDef {
  id: string;
  model: string | string[];
  tint?: string;
  /** The colour variant of a Blender model (actors.runtime.json `variants`) */
  variant?: string;
  size?: number;
  // Degrees added to the heading (a model whose front is not +z).
  yaw0?: number;
  lights?: LightDef[];
  stage?: StageId;
}

export interface LoopDef {
  /** [amplitude in world units, period s] of an up-and-down bob */
  bob?: [number, number];
  wobble?: [number, number];
  spin?: number;
}

export interface SpawnDef {
  // A small sprite from vignettes/sprites-fx.json ("spark", "puff", "leaf-a").
  sprite: string;
  n: number;
  // Seconds the particles are emitted over (0 = all at once).
  dur?: number;
  from: {
    actor?: string;
    stage?: StageId;
    sx?: number;
    sy?: number;
    x?: number;
    y?: number;
    dx?: number;
    dy?: number;
    spreadX?: number;
    spreadY?: number;
  };
  /** Degrees on the screen, 0 = right, -90 = up */
  angle?: [number, number];
  speed?: [number, number];
  life: [number, number];
  gravity?: number;
  wind?: number;
  sway?: [number, number];
  size?: [number, number];
  spin?: [number, number];
  rot?: [number, number];
  tints?: string[];
  alpha?: number;
  grow?: number;
}

export type Beat =
  | { at: number; actor: string; set: ActorProps }
  | { at: number; actor: string; to: ActorProps; dur: number; ease?: Ease }
  /** Play a clip of the model (glTF animation, or a built-in one), or stop with null */
  | { at: number; actor: string; clip: { name: string; speed?: number; loop?: boolean } | null }
  | { at: number; actor: string; show: string[] }
  | { at: number; actor: string; hide: string[] }
  | { at: number; actor: string; loop: LoopDef }
  | { at: number; spawn: SpawnDef };

export interface VignetteDef {
  id: string;
  rarity: Rarity;
  stage: StageId;
  /** Relative chance among the vignettes of its rarity (default 1) */
  weight?: number;
  presets?: TimeOfDayName[];
  seasons?: Season[];
  duration: number;
  mirror?: boolean;
  big?: boolean;
  // Only on a dry day: not while a rain or snow day (weather.ts) is on (a kite, a balloon, the
  // fireworks)
  dry?: boolean;
  wet?: 'rain' | 'snow' | 'any';
  event?: 'celebrate';
  crossing?: { actors: string[]; yield: string[] };
  actors: ActorDef[];
  beats: Beat[];
  note?: string;
}

export type Shape =
  | ['r', number, number, number, number, number, string]
  | ['c', number, number, number, string]
  | ['e', number, number, number, number, string, number?]
  | ['p', number[], string]
  | ['l', number, number, number, number, number, string]
  | ['a', number, number, number, number, number, number, string]
  | ['o', number, number, number, number, number, string];

export interface SpriteDef {
  w: number;
  h: number;
  shapes: Shape[];
  // Variant name -> colour overrides ("$body": "#E88A8A").
  variants?: Record<string, Record<string, string>>;
  mask?: boolean;
  flat?: boolean;
  scale?: number;
  anchor?: 'bottom' | 'center';
}

export interface SpriteFile {
  sprites: Record<string, SpriteDef>;
}

export interface VignetteFile {
  vignettes: VignetteDef[];
}
