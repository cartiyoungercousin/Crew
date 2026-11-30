import { Music2, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { useSetting } from '../../../shared/useSettings';
import { musicControl, trackLine, useMusicView, type MusicView } from '../../audio/musicControl';

export type MusicDensity = 0 | 1 | 2 | 3;

interface Props {
  density: MusicDensity;
  cardOpen: boolean;
  onToggleCard: () => void;
}

function blockedText(view: MusicView, off: boolean): string | null {
  if (!view.ready) return 'Music is starting';
  if (view.blocked === 'muted') return 'Sound is muted. Unmute to hear music.';
  if (view.blocked === 'volume') return 'The music volume is at zero.';
  if (view.blocked === 'desk')
    return 'Desk mode plays effects only. Turn on Music in desk mode to hear it.';
  return off ? 'Music is off' : null;
}

export function MusicControls({ density, cardOpen, onToggleCard }: Props) {
  const view = useMusicView();
  const [source] = useSetting('music.source');
  const off = source === 'off';
  const { now } = view;
  const reason = blockedText(view, off);
  const dead = !view.ready || view.blocked !== null;
  const line = trackLine(now);
  const playing = now.playing && !dead;
  const noTrack = line === '';

  const skipDisabled = dead || off || now.key === null;
  const nextDisabled = skipDisabled || !now.canNext;
  const playLabel = playing ? 'Pause music' : off ? 'Play the Crew mix' : 'Play music';
  const playTip = reason ?? `${playLabel}${line ? `\n${line}` : ''}`;

  return (
    <div
      className="music-controls"
      role="group"
      aria-label="Music"
      data-testid="music-controls"
      data-state={dead ? 'blocked' : off ? 'off' : playing ? 'playing' : 'paused'}
    >
      {density < 2 && (
        <button
          type="button"
          className="ghost icon-button compact music-card-button"
          data-silent
          data-testid="music-card-button"
          aria-label="Music card"
          aria-expanded={cardOpen}
          aria-controls="music-card"
          onClick={onToggleCard}
          {...tip(noTrack ? 'Music' : `Now playing\n${line}`, { side: 'bottom' })}
        >
          <Icon icon={Music2} />
        </button>
      )}
      {density < 1 && (
        <button
          type="button"
          className="ghost icon-button compact"
          data-silent
          data-testid="music-previous"
          aria-label="Previous track"
          aria-disabled={skipDisabled}
          onClick={() => !skipDisabled && musicControl.previous()}
          {...tip(reason ?? 'Previous track', { side: 'bottom' })}
        >
          <Icon icon={SkipBack} />
        </button>
      )}
      <button
        type="button"
        className="ghost icon-button compact"
        data-silent
        data-testid="music-play"
        aria-label={playLabel}
        aria-disabled={dead}
        onClick={() => !dead && musicControl.toggle()}
        {...tip(playTip, { side: 'bottom' })}
      >
        <Icon icon={playing ? Pause : Play} />
      </button>
      <button
        type="button"
        className="ghost icon-button compact"
        data-silent
        data-testid="music-next"
        aria-label="Next track"
        aria-disabled={nextDisabled}
        onClick={() => !nextDisabled && musicControl.next()}
        {...tip(reason ?? (nextDisabled ? 'No other track to skip to' : 'Next track'), {
          side: 'bottom',
        })}
      >
        <Icon icon={SkipForward} />
      </button>
    </div>
  );
}
