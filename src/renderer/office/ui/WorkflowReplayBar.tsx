import { Pause, Play, RotateCcw, SkipBack, SkipForward, X } from 'lucide-react';
import type { Step } from '@shared/workflow';
import type { RunEvent } from '@shared/workflowHistory';
import { describeEvent } from '@shared/workflowRunTrail';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { Select } from './Select';

interface Props {
  events: readonly RunEvent[];
  steps: readonly Step[];
  frame: number;
  playing: boolean;
  speed: number;
  onFrame: (frame: number) => void;
  onPlaying: (playing: boolean) => void;
  onSpeed: (speed: number) => void;
  onExit: () => void;
}

export function WorkflowReplayBar({
  events,
  steps,
  frame,
  playing,
  speed,
  onFrame,
  onPlaying,
  onSpeed,
  onExit,
}: Props) {
  const last = events.length;
  const shown = frame > 0 ? events[frame - 1] : undefined;
  return (
    <div className="wfb-replay" role="group" aria-label="Replay" data-testid="replay-bar">
      <span className="wfb-replay-tag">Replay · 0 turns</span>
      <button
        type="button"
        className="ghost compact icon-button"
        aria-label="Back to the start"
        onClick={() => {
          onPlaying(false);
          onFrame(0);
        }}
        {...tip('Back to the start')}
      >
        <Icon icon={RotateCcw} />
      </button>
      <button
        type="button"
        className="ghost compact icon-button"
        aria-label="Previous event"
        disabled={frame <= 0}
        onClick={() => onFrame(Math.max(0, frame - 1))}
        {...tip('One event back')}
      >
        <Icon icon={SkipBack} />
      </button>
      <button
        type="button"
        className="compact icon-button"
        aria-label={playing ? 'Pause the replay' : 'Play the replay'}
        onClick={() => {
          if (!playing && frame >= last) onFrame(0);
          onPlaying(!playing);
        }}
      >
        <Icon icon={playing ? Pause : Play} />
      </button>
      <button
        type="button"
        className="ghost compact icon-button"
        aria-label="Next event"
        disabled={frame >= last}
        onClick={() => onFrame(Math.min(last, frame + 1))}
        {...tip('One event forward')}
      >
        <Icon icon={SkipForward} />
      </button>
      <input
        type="range"
        min={0}
        max={last}
        value={frame}
        onChange={(e) => {
          onPlaying(false);
          onFrame(Number(e.target.value));
        }}
        aria-label="Replay position"
        className="wfb-replay-range"
      />
      <span className="wfb-replay-text" aria-live="polite">
        {frame}/{last} {shown ? `· ${describeEvent(shown, steps)}` : '· before the run'}
      </span>
      <Select
        value={speed}
        onChange={(e) => onSpeed(Number(e.target.value))}
        aria-label="Replay speed"
      >
        <option value={0.5}>0.5x</option>
        <option value={1}>1x</option>
        <option value={2}>2x</option>
        <option value={4}>4x</option>
      </Select>
      <button type="button" className="secondary compact" onClick={onExit}>
        <Icon icon={X} /> Close replay
      </button>
    </div>
  );
}
