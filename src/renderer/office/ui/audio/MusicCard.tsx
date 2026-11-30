import { useEffect, useRef, useSyncExternalStore } from 'react';
import { FolderOpen, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { MUSIC_SOURCES, type MusicSource } from '@shared/music/types';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { useSetting } from '../../../shared/useSettings';
import { musicControl, useMusicView } from '../../audio/musicControl';
import { musicLibraryStore } from '../../audio/musicLibraryStore';
import { openSettingsPanel } from '../nav/settingsPanel';
import { SpotifyShortcuts } from './SpotifyShortcuts';

export const SOURCE_LABEL: Record<MusicSource, string> = {
  mix: 'Crew mix',
  mine: 'My music',
  off: 'Off',
};

// What the source switch's hint says about the chosen source.
function sourceHint(source: MusicSource, songs: number): string {
  if (source === 'off') return 'No background music. Sound effects still play.';
  if (source === 'mine') {
    return songs > 0
      ? `${songs} ${songs === 1 ? 'song' : 'songs'} from your folder, played as you set them up in Settings.`
      : 'No songs yet, so the Crew mix plays. Choose a folder with your music below.';
  }
  return 'Calm, focused and late-night music that follows what your agents are doing.';
}

interface Props {
  onClose: () => void;
}

export function MusicCard({ onClose }: Props) {
  const view = useMusicView();
  const [source, setSource] = useSetting('music.source');
  const library = useSyncExternalStore(musicLibraryStore.subscribe, musicLibraryStore.getSnapshot);
  const root = useRef<HTMLElement>(null);
  const { now } = view;
  const dead = !view.ready || view.blocked !== null;
  const off = source === 'off';
  const playing = now.playing && !dead;
  const songs = library.tracks.length;

  useEffect(() => {
    musicLibraryStore.start();
    root.current?.focus({ preventScroll: true });
  }, []);

  const status = (() => {
    if (!view.ready) return 'Music is starting.';
    if (view.blocked === 'muted') return 'Sound is muted.';
    if (view.blocked === 'volume') return 'The music volume is at zero.';
    if (view.blocked === 'desk') return 'Desk mode plays effects only.';
    if (off) return 'Music is off.';
    if (now.title === null) return 'Waiting to start.';
    return now.paused ? 'Paused' : 'Now playing';
  })();

  return (
    <section
      ref={root}
      id="music-card"
      className="popover music-card"
      aria-label="Music"
      data-testid="music-card"
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="music-now" aria-live="polite">
        <span className="music-status">{status}</span>
        <strong className="music-title" data-testid="music-title">
          {now.title ?? ' '}
        </strong>
        <span className="music-artist faint">
          {now.title === null
            ? ' '
            : `${now.origin === 'mine' ? 'From your music' : 'Crew mix'}${now.artist ? ` · ${now.artist}` : ''}`}
        </span>
      </div>

      <div className="music-transport" role="group" aria-label="Playback">
        <button
          type="button"
          className="ghost icon-button"
          data-silent
          aria-label="Previous track"
          aria-disabled={dead || off || now.key === null}
          onClick={() => !(dead || off || now.key === null) && musicControl.previous()}
          {...tip('Previous track', { side: 'top' })}
        >
          <Icon icon={SkipBack} />
        </button>
        <button
          type="button"
          className="secondary icon-button music-play"
          data-silent
          aria-label={playing ? 'Pause music' : off ? 'Play the Crew mix' : 'Play music'}
          aria-disabled={dead}
          onClick={() => !dead && musicControl.toggle()}
          {...tip(playing ? 'Pause' : 'Play', { side: 'top' })}
        >
          <Icon icon={playing ? Pause : Play} />
        </button>
        <button
          type="button"
          className="ghost icon-button"
          data-silent
          aria-label="Next track"
          aria-disabled={dead || off || !now.canNext}
          onClick={() => !(dead || off || !now.canNext) && musicControl.next()}
          {...tip(now.canNext ? 'Next track' : 'No other track to skip to', { side: 'top' })}
        >
          <Icon icon={SkipForward} />
        </button>
      </div>

      <div className="music-source">
        <span className="setting-label">Music</span>
        <div className="segmented" role="radiogroup" aria-label="Music source">
          {MUSIC_SOURCES.map((s) => (
            <label key={s}>
              <input
                type="radio"
                name="music-source"
                value={s}
                checked={source === s}
                onChange={() => setSource(s)}
              />
              <span>{SOURCE_LABEL[s]}</span>
            </label>
          ))}
        </div>
      </div>
      <p className="setting-help" data-testid="music-source-hint">
        {sourceHint(source, songs)}
      </p>
      {songs === 0 && (
        <button
          type="button"
          className="secondary compact music-folder-button"
          data-silent
          onClick={() => void musicLibraryStore.pickFolder()}
        >
          <Icon icon={FolderOpen} />
          Choose your music folder
        </button>
      )}

      <h3 className="music-heading">Spotify</h3>
      <SpotifyShortcuts variant="card" />

      <button
        type="button"
        className="ghost compact music-more"
        data-silent
        onClick={() => {
          onClose();
          openSettingsPanel('Your music');
        }}
      >
        More music settings
      </button>
    </section>
  );
}
