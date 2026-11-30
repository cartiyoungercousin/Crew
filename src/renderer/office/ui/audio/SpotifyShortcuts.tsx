import { useState } from 'react';
import { ExternalLink, Plus, X } from 'lucide-react';
import {
  addShortcut,
  MAX_SPOTIFY_NAME,
  MAX_SPOTIFY_SHORTCUTS,
  type SpotifyShortcut,
} from '@shared/music/spotify';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { useSetting } from '../../../shared/useSettings';
import { musicControl, useMusicView } from '../../audio/musicControl';

interface Props {
  variant: 'card' | 'settings';
}

export function SpotifyShortcuts({ variant }: Props) {
  const [shortcuts, setShortcuts] = useSetting('music.spotify');
  const [pauses, setPauses] = useSetting('music.spotifyPausesMusic');
  const view = useMusicView();
  const [adding, setAdding] = useState(variant === 'settings');
  const [link, setLink] = useState('');
  const [name, setName] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const full = shortcuts.length >= MAX_SPOTIFY_SHORTCUTS;

  const open = (shortcut: SpotifyShortcut) => {
    setProblem(null);
    if (pauses && view.ready && !view.now.paused && view.now.source !== 'off')
      musicControl.toggle();
    void window.crew.music.openSpotify({ kind: shortcut.kind, id: shortcut.id }).then((result) => {
      if (!result.ok) setProblem(result.error);
    });
  };

  const add = () => {
    const result = addShortcut(shortcuts, link, name);
    if (!result.ok) {
      setProblem(result.error);
      return;
    }
    setShortcuts(result.list);
    setLink('');
    setName('');
    setProblem(null);
    if (variant === 'card') setAdding(false);
  };

  const remove = (shortcut: SpotifyShortcut) => {
    setShortcuts(shortcuts.filter((s) => !(s.kind === shortcut.kind && s.id === shortcut.id)));
  };

  return (
    <div className="spotify-shortcuts" data-testid="spotify-shortcuts" data-variant={variant}>
      <p className="setting-help spotify-note">
        Opens the Spotify app on this computer. Crew never connects to Spotify, so there is nothing
        to sign in to.
      </p>
      {shortcuts.length > 0 && (
        <ul className="spotify-list" aria-label="Spotify shortcuts">
          {shortcuts.map((s) => (
            <li key={`${s.kind}:${s.id}`} className="spotify-item">
              <button
                type="button"
                className="secondary compact spotify-open"
                data-silent
                data-testid="spotify-open"
                onClick={() => open(s)}
                {...tip(`Open this ${s.kind} in Spotify`, { side: 'top' })}
              >
                <span className="spotify-name">{s.name}</span>
                <span className="spotify-kind">{s.kind}</span>
                <Icon icon={ExternalLink} />
              </button>
              {(variant === 'settings' || adding) && (
                <button
                  type="button"
                  className="ghost icon-button compact"
                  data-silent
                  aria-label={`Remove ${s.name}`}
                  onClick={() => remove(s)}
                  {...tip('Remove this shortcut', { side: 'top' })}
                >
                  <Icon icon={X} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {shortcuts.length === 0 && !adding && (
        <p className="setting-help">No shortcuts yet. Paste a link to a playlist you like.</p>
      )}
      {adding ? (
        <form
          className="spotify-add"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <input
            type="text"
            aria-label="Spotify link"
            placeholder="Paste a Spotify link"
            value={link}
            maxLength={300}
            disabled={full}
            data-testid="spotify-link"
            onChange={(e) => setLink(e.target.value)}
          />
          <input
            type="text"
            aria-label="Name for this shortcut"
            placeholder="Name"
            value={name}
            maxLength={MAX_SPOTIFY_NAME}
            disabled={full}
            data-testid="spotify-name"
            onChange={(e) => setName(e.target.value)}
          />
          <button
            type="submit"
            className="secondary compact"
            data-silent
            disabled={full || link.trim() === ''}
            data-testid="spotify-add"
          >
            Save
          </button>
        </form>
      ) : (
        <button
          type="button"
          className="ghost compact spotify-add-toggle"
          data-silent
          disabled={full}
          onClick={() => setAdding(true)}
        >
          <Icon icon={Plus} />
          Add a playlist
        </button>
      )}
      {full && (
        <p className="setting-help">That is {MAX_SPOTIFY_SHORTCUTS}, the most you can keep.</p>
      )}
      {problem !== null && (
        <p className="spotify-problem" role="alert" data-testid="spotify-problem">
          {problem}
        </p>
      )}
      <label className="switch-row spotify-pauses">
        <span>
          <strong>Pause Crew's music when opening one</strong>
        </span>
        <input
          type="checkbox"
          className="switch"
          role="switch"
          checked={pauses}
          onChange={(e) => setPauses(e.target.checked)}
        />
      </label>
    </div>
  );
}
