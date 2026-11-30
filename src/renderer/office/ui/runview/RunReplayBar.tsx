import { Pause, Play, SkipBack, SkipForward, X } from 'lucide-react';
import { formatOffset } from '@shared/runGraph';
import {
  REPLAY_SPEEDS,
  type ReplayAction,
  type ReplayFrame,
  type ReplaySpeed,
  type ReplayState,
} from '@shared/runReplay';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';

interface Props {
  frames: readonly ReplayFrame[];
  state: ReplayState;
  // What the node of this frame is called.
  titleOf: (id: string) => string;
  totalMs: number;
  dispatch: (action: ReplayAction) => void;
  onClose: () => void;
}

export function RunReplayBar({ frames, state, titleOf, totalMs, dispatch, onClose }: Props) {
  const last = Math.max(0, frames.length - 1);
  const frame = frames[state.index];
  const here = frame?.offset ?? 0;
  const atEnd = state.index >= last;
  return (
    <div className="run-replay" role="group" aria-label="Replay">
      <div className="run-replay-buttons">
        <button
          type="button"
          className="ghost icon-button compact"
          aria-label="Previous step"
          disabled={state.index === 0}
          onClick={() => dispatch({ type: 'step', by: -1 })}
          {...tip('Previous step', { kbd: ',' })}
        >
          <Icon icon={SkipBack} />
        </button>
        <button
          type="button"
          className="run-play"
          aria-label={state.playing ? 'Pause' : atEnd ? 'Play again' : 'Play'}
          aria-pressed={state.playing}
          onClick={() => dispatch({ type: 'toggle' })}
          {...tip(state.playing ? 'Pause' : 'Play', { kbd: 'Space' })}
        >
          <Icon icon={state.playing ? Pause : Play} />
        </button>
        <button
          type="button"
          className="ghost icon-button compact"
          aria-label="Next step"
          disabled={atEnd}
          onClick={() => dispatch({ type: 'step', by: 1 })}
          {...tip('Next step', { kbd: '.' })}
        >
          <Icon icon={SkipForward} />
        </button>
      </div>

      <div className="run-scrub">
        <input
          type="range"
          min={0}
          max={last}
          step={1}
          value={state.index}
          aria-label="Position in the run"
          aria-valuetext={`Step ${state.index + 1} of ${frames.length}: ${frame ? titleOf(frame.id) : ''}`}
          onChange={(e) => dispatch({ type: 'seek', index: Number(e.target.value) })}
        />
        <div className="run-scrub-line">
          <span className="run-scrub-time">
            {formatOffset(here)} / {formatOffset(totalMs)}
          </span>
          <span className="run-scrub-now">{frame ? titleOf(frame.id) : ''}</span>
          <span className="run-scrub-count">
            {state.index + 1} of {frames.length}
          </span>
        </div>
      </div>

      <div className="run-speed" role="radiogroup" aria-label="Speed">
        {REPLAY_SPEEDS.map((speed: ReplaySpeed) => (
          <button
            key={speed}
            type="button"
            role="radio"
            aria-checked={state.speed === speed}
            className="run-speed-btn"
            data-on={state.speed === speed ? 'true' : undefined}
            onClick={() => dispatch({ type: 'speed', speed })}
          >
            {speed}x
          </button>
        ))}
      </div>

      <button
        type="button"
        className="ghost icon-button compact"
        aria-label="Close replay"
        onClick={onClose}
        {...tip('Close replay')}
      >
        <Icon icon={X} />
      </button>
    </div>
  );
}
