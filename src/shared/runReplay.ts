// Replaying a turn: stepping through its nodes in the order they happened, with the time of each.

import { flowInOrder, type RunFlow } from './runGraph';

export interface ReplayFrame {
  /** the node this frame is about */
  id: string;
  /** Milliseconds since the turn began */
  offset: number;
}

export const REPLAY_SPEEDS = [1, 4] as const;
export type ReplaySpeed = (typeof REPLAY_SPEEDS)[number];

export function replayFrames(flow: RunFlow): ReplayFrame[] {
  const start = flow.turn.startedAt;
  return flowInOrder(flow).map((node) => ({ id: node.id, offset: Math.max(0, node.at - start) }));
}

export const MIN_FRAME_MS = 380;
export const MAX_FRAME_MS = 1600;

// How long to wait before showing the next frame: the real gap, squeezed into a watchable range,
// then sped up.
export function frameDelay(gapMs: number, speed: number): number {
  const squeezed = Math.max(MIN_FRAME_MS, Math.min(MAX_FRAME_MS, gapMs));
  return Math.max(60, Math.round(squeezed / Math.max(1, speed)));
}

export interface ReplayState {
  index: number;
  playing: boolean;
  speed: ReplaySpeed;
}

export const initialReplay: ReplayState = { index: 0, playing: false, speed: 1 };

export type ReplayAction =
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'toggle' }
  | { type: 'step'; by: number }
  | { type: 'seek'; index: number }
  | { type: 'speed'; speed: ReplaySpeed }
  | { type: 'tick' }
  | { type: 'restart' };

const clampIndex = (index: number, count: number): number =>
  Math.max(0, Math.min(Math.max(0, count - 1), Math.floor(index)));

/** The next state. `count` is the number of frames. Playing past the last frame stops there. */
export function replayReducer(
  state: ReplayState,
  action: ReplayAction,
  count: number,
): ReplayState {
  const last = Math.max(0, count - 1);
  switch (action.type) {
    case 'play':
      // Pressing play at the end starts over
      return count === 0
        ? state
        : { ...state, playing: true, index: state.index >= last ? 0 : state.index };
    case 'pause':
      return { ...state, playing: false };
    case 'toggle':
      return replayReducer(state, { type: state.playing ? 'pause' : 'play' }, count);
    case 'step':
      return { ...state, playing: false, index: clampIndex(state.index + action.by, count) };
    case 'seek':
      return { ...state, index: clampIndex(action.index, count) };
    case 'speed':
      return { ...state, speed: action.speed };
    case 'tick': {
      if (!state.playing) return state;
      const index = clampIndex(state.index + 1, count);
      return { ...state, index, playing: index < last };
    }
    case 'restart':
      return { ...state, index: 0, playing: false };
    default:
      return state;
  }
}

/** How long to wait from frame `index` to the next one at this speed (0 when there is no next one) */
export function delayAfter(frames: readonly ReplayFrame[], index: number, speed: number): number {
  const here = frames[index];
  const next = frames[index + 1];
  if (!here || !next) return 0;
  return frameDelay(next.offset - here.offset, speed);
}

// The ids of every node shown so far (up to and including the current frame).
export function shownAt(frames: readonly ReplayFrame[], index: number): Set<string> {
  const shown = new Set<string>();
  for (let i = 0; i <= index && i < frames.length; i++) shown.add(frames[i]!.id);
  return shown;
}

export function frameOf(frames: readonly ReplayFrame[], id: string): number {
  return frames.findIndex((f) => f.id === id);
}
