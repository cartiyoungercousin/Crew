import { useEffect, useSyncExternalStore } from 'react';
import { MUSIC_MOODS, MUSIC_SOURCES, type MusicMood } from '@shared/music/types';
import { tip } from '../../../shared/theme/TooltipHost';
import { useSetting } from '../../../shared/useSettings';
import { useMusicView } from '../../audio/musicControl';
import { musicLibraryStore } from '../../audio/musicLibraryStore';
import { SOURCE_LABEL } from './MusicCard';
import { SpotifyShortcuts } from './SpotifyShortcuts';

const MOOD_LABEL: Record<MusicMood, string> = {
  calm: 'Calm',
  focused: 'Focused',
  'late-night': 'Late night',
};
const MOOD_HINT: Record<MusicMood, string> = {
  calm: 'Nobody is working.',
  focused: 'One or more agents are working.',
  'late-night': 'After 7 pm and before 6 am.',
};

/** The short line under the folder: how many songs, or what is wrong with the folder */
function libraryLine(
  state: ReturnType<typeof musicLibraryStore.getSnapshot>['state'],
  songs: number,
  truncated: boolean,
): string {
  if (state === 'none') return 'No folder chosen.';
  if (state === 'missing') return 'This folder could not be found. Is the drive plugged in?';
  if (state === 'empty')
    return 'No songs Crew can play in this folder (mp3, m4a, aac, ogg, opus, flac, wav).';
  const count = `${songs} ${songs === 1 ? 'song' : 'songs'}`;
  return truncated ? `${count} listed (the folder has more).` : count;
}

export function MusicSettings() {
  const library = useSyncExternalStore(musicLibraryStore.subscribe, musicLibraryStore.getSnapshot);
  const problem = useSyncExternalStore(musicLibraryStore.subscribe, musicLibraryStore.getProblem);
  const view = useMusicView();
  const [source, setSource] = useSetting('music.source');
  const [mixMine, setMixMine] = useSetting('music.mixIncludesMine');
  const [shuffle, setShuffle] = useSetting('music.myShuffle');
  const [asIs, setAsIs] = useSetting('music.myAsIs');
  const [moodTracks, setMoodTracks] = useSetting('music.moodTracks');
  const songs = library.tracks.length;
  const hasFolder = library.folder !== '';

  useEffect(() => {
    musicLibraryStore.start();
  }, []);

  const setMood = (mood: MusicMood, track: string) => {
    const next = { ...moodTracks };
    if (track === '') delete next[mood];
    else next[mood] = track;
    setMoodTracks(next);
  };

  return (
    <>
      <section className="setting-block music-settings" aria-label="Your music settings">
        <h3 className="setting-title">Your music</h3>
        <p className="setting-help">
          Play songs from a folder on this computer. Crew only reads the folder you choose, and
          nothing leaves your computer.
        </p>
        <div className="music-folder" data-testid="music-folder">
          <span
            className="music-folder-path"
            title={library.folder}
            data-testid="music-folder-path"
          >
            {hasFolder ? library.folder : 'No folder chosen'}
          </span>
          <div className="music-folder-buttons">
            <button
              type="button"
              className="secondary compact"
              data-silent
              data-testid="music-choose-folder"
              onClick={() => void musicLibraryStore.pickFolder()}
            >
              {hasFolder ? 'Change folder' : 'Choose folder'}
            </button>
            {hasFolder && (
              <>
                <button
                  type="button"
                  className="ghost compact"
                  data-silent
                  onClick={() => void musicLibraryStore.rescan()}
                  {...tip('Look for songs you added since', { side: 'top' })}
                >
                  Rescan
                </button>
                <button
                  type="button"
                  className="ghost compact"
                  data-silent
                  onClick={() => void musicLibraryStore.clearFolder()}
                >
                  Remove
                </button>
              </>
            )}
          </div>
        </div>
        <p className="setting-help" data-testid="music-library-line">
          {libraryLine(library.state, songs, library.truncated)}
        </p>
        {problem !== null && (
          <p className="spotify-problem" role="alert">
            {problem}
          </p>
        )}

        <div className="setting-row au-style" role="group" aria-label="Music source">
          <span className="setting-label">Play</span>
          <div className="segmented" role="radiogroup" aria-label="Background music source">
            {MUSIC_SOURCES.map((s) => (
              <label key={s}>
                <input
                  type="radio"
                  name="music-settings-source"
                  value={s}
                  checked={source === s}
                  onChange={() => setSource(s)}
                />
                <span>{SOURCE_LABEL[s]}</span>
              </label>
            ))}
          </div>
        </div>

        <label
          className="switch-row"
          {...tip('The Crew mix also plays your songs, between its own tracks.', { side: 'left' })}
        >
          <span>
            <strong>Mix my songs into Crew's music</strong>
          </span>
          <input
            type="checkbox"
            className="switch"
            role="switch"
            checked={mixMine}
            disabled={songs === 0}
            onChange={(e) => setMixMine(e.target.checked)}
          />
        </label>
        <label
          className="switch-row"
          {...tip('Off plays your songs in the order of their file names.', { side: 'left' })}
        >
          <span>
            <strong>Shuffle my songs</strong>
          </span>
          <input
            type="checkbox"
            className="switch"
            role="switch"
            checked={shuffle}
            onChange={(e) => setShuffle(e.target.checked)}
          />
        </label>
        <label
          className="switch-row"
          {...tip(
            'On: your songs play untouched. Off: they get the same soft filter, level and speed as Crew’s own music for the mood.',
            { side: 'left' },
          )}
        >
          <span>
            <strong>Play my songs as they are</strong>
          </span>
          <input
            type="checkbox"
            className="switch"
            role="switch"
            checked={asIs}
            onChange={(e) => setAsIs(e.target.checked)}
          />
        </label>
      </section>

      <section className="setting-block music-settings" aria-label="Crew music by mood">
        <h3 className="setting-title">Crew music by mood</h3>
        <p className="setting-help">
          Which of Crew&rsquo;s own tracks to prefer in each mood. Auto lets Crew choose.
        </p>
        {MUSIC_MOODS.map((mood) => {
          const id = `music-mood-${mood}`;
          return (
            <div className="setting-row au-style" key={mood} title={MOOD_HINT[mood]}>
              <label htmlFor={id} className="setting-label">
                {MOOD_LABEL[mood]}
              </label>
              <select
                id={id}
                value={moodTracks[mood] ?? ''}
                data-testid={id}
                onChange={(e) => setMood(mood, e.target.value)}
              >
                <option value="">Auto</option>
                {view.builtIn.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.title}
                  </option>
                ))}
              </select>
            </div>
          );
        })}
      </section>

      <section className="setting-block music-settings" aria-label="Spotify shortcuts">
        <h3 className="setting-title">Spotify shortcuts</h3>
        <SpotifyShortcuts variant="settings" />
      </section>
    </>
  );
}
