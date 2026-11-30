import type { Layers } from './animationPlayer';
import type { Clip, ClipParams } from './clips';

export interface CharacterAnimator {
  readonly params: ClipParams;
  readonly layers: Layers;
  readonly elapsed: number;
  /** The ref of the clip playing now (null before the first one) */
  readonly current: string | null;
  /** Switch the base clip (a no-op when it is already playing), cross-fading over `fade` seconds */
  play(id: string, startAt?: number, fade?: number): void;
  update(dt: number): void;
  // Where `clip:<name>` refs come from (humanoids: the retargeted library; animals have their own
  // clips).
  setClipResolver(resolver: ((name: string) => Clip | null) | null): void;
}
