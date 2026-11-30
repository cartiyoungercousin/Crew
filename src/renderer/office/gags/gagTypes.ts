// What a gag may touch

import type { Object3D } from 'three';
import type { CharacterActor } from '../character/CharacterActor';
import type { DeskSlot } from '../scene/deskLayout';
import type { GagName } from './gagScheduler';

export type GagActor = Pick<
  CharacterActor,
  | 'agentId'
  | 'isShown'
  | 'moving'
  | 'taskActive'
  | 'beginTask'
  | 'endTask'
  | 'taskGoTo'
  | 'taskFace'
  | 'floor'
  | 'headWorld'
  | 'gagPlay'
  | 'gagClipTime'
  | 'gagBase'
  | 'setGagOffset'
  | 'setGagYaw'
  | 'setGagFace'
  | 'setMugWobble'
  | 'clearGag'
  | 'seatedNow'
  | 'visualNow'
  | 'placeNow'
  | 'isAnimal'
  | 'deskHandle'
  | 'boneOf'
  | 'rigHeight'
>;

export interface GagContext {
  scene: Object3D;
  actor(agentId: string): GagActor | undefined;
  slotOf(agentId: string): DeskSlot | null;
  random(): number;
}

export interface Gag {
  readonly name: GagName;
  readonly involved: readonly string[];
  update(dt: number): boolean;
  stop(hard: boolean): void;
  /** What phase it is in (for the debug hook and the tests) */
  readonly phase: string;
}
