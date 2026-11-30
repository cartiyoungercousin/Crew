import type { VisualState } from '@shared/agent';
import type { PlaceId } from '../scene/places';

export const DONE_CELEBRATION_SECONDS = 2.8;

export const DONE_REST: Readonly<Record<string, number>> = {
  'proc:idle.handsBehindHead': 6,
  'proc:animal.sitStretch': 4,
  'proc:idle.sip': 2,
  'proc:animal.sitYawn': 2.5,
  'proc:idle.stretch': 1.6,
  'proc:idle.rest': 1,
  'proc:animal.sit': 1,
};

export type Posture = 'seated' | 'standing';
export type LocationId = PlaceId;
// What the character turns to face when settled.
export type Facing = 'desk' | 'camera' | 'target';

export type PropId =
  'thoughtBubble' | 'approvalMark' | 'errorMark' | 'papers' | 'bigButton' | 'confetti';
export type MonitorMode = 'idle' | 'code' | 'terminal';

export interface StateSpec {
  posture: Posture;
  location: LocationId;
  facing: Facing;
  props: readonly PropId[];
  monitor: MonitorMode;
  globeSpin: boolean;
}

export const STATE_SPECS: Record<VisualState, StateSpec> = {
  idle: {
    posture: 'seated',
    location: 'desk',
    facing: 'camera',
    props: [],
    monitor: 'idle',
    globeSpin: false,
  },
  thinking: {
    posture: 'seated',
    location: 'desk',
    facing: 'camera',
    props: ['thoughtBubble'],
    monitor: 'idle',
    globeSpin: false,
  },
  reading: {
    posture: 'seated',
    location: 'desk',
    facing: 'desk',
    props: ['papers'],
    monitor: 'idle',
    globeSpin: false,
  },
  editing: {
    posture: 'seated',
    location: 'desk',
    facing: 'desk',
    props: [],
    monitor: 'code',
    globeSpin: false,
  },
  running: {
    posture: 'seated',
    location: 'desk',
    facing: 'desk',
    props: ['bigButton'],
    monitor: 'terminal',
    globeSpin: false,
  },
  web: {
    posture: 'standing',
    location: 'globe',
    facing: 'target',
    props: [],
    monitor: 'idle',
    globeSpin: true,
  },
  needs_approval: {
    posture: 'standing',
    location: 'desk',
    facing: 'camera',
    props: ['approvalMark'],
    monitor: 'idle',
    globeSpin: false,
  },
  error: {
    posture: 'seated',
    location: 'desk',
    facing: 'camera',
    props: ['errorMark'],
    monitor: 'idle',
    globeSpin: false,
  },
  blocked: {
    posture: 'seated',
    location: 'desk',
    facing: 'camera',
    props: [],
    monitor: 'idle',
    globeSpin: false,
  },
  done: {
    posture: 'standing',
    location: 'desk',
    facing: 'camera',
    props: ['confetti'],
    monitor: 'idle',
    globeSpin: false,
  },
  subagent: {
    posture: 'seated',
    location: 'desk',
    facing: 'camera',
    props: [],
    monitor: 'idle',
    globeSpin: false,
  },
};

export function poseStateFor(visual: VisualState, secondsInState: number): VisualState {
  if (visual === 'done' && secondsInState >= DONE_CELEBRATION_SECONDS) return 'idle';
  return visual;
}

export function postureFor(pose: VisualState, animal: boolean): Posture {
  if (animal && pose === 'needs_approval') return 'seated';
  return STATE_SPECS[pose].posture;
}

export function hasOverheadProp(state: VisualState): boolean {
  const props = STATE_SPECS[state].props;
  return (
    props.includes('thoughtBubble') || props.includes('approvalMark') || props.includes('errorMark')
  );
}

export type ClipId = VisualState | 'walk' | 'run';

export function clipIdFor(pose: VisualState, moving: boolean): ClipId {
  return moving ? 'walk' : pose;
}

export type Motion = 'stand' | 'walk' | 'run' | 'wait';

export function clipForMotion(pose: VisualState, motion: Motion): ClipId {
  if (motion === 'run') return 'run';
  if (motion === 'walk') return 'walk';
  if (motion === 'wait') return 'idle';
  return pose;
}
