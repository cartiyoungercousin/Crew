import { useEffect, useState } from 'react';
import { useHotkey } from '../../../shared/useHotkeys';
import { settingsStore } from '../../../shared/settingsStore';
import { useSetting } from '../../../shared/useSettings';
import { Modal } from '../Modal';
import { Presence } from '../Presence';

export function AudioOnboarding() {
  const [onboarded, setOnboarded] = useSetting('audio.onboarded');
  const [, setMusic] = useSetting('audio.music');
  const [, setSfx] = useSetting('audio.sfx');
  const [musicOn, setMusicOn] = useState(true);
  const [sfxOn, setSfxOn] = useState(true);
  // The store starts from defaults (onboarded
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    settingsStore.start();
    void window.crew
      .getSettings()
      .then(() => alive && setLoaded(true))
      .catch(() => alive && setLoaded(true));
    return () => {
      alive = false;
    };
  }, []);

  const visible = loaded && !onboarded;
  const mute = useHotkey('mute');
  const done = () => {
    if (!musicOn) setMusic(0);
    if (!sfxOn) setSfx(0);
    setOnboarded(true);
  };

  return (
    <Presence show={visible} panel>
      {visible && (
        <Modal
          title="Want some sound?"
          subtitle="Both start quiet."
          onClose={done}
          className="au-onboarding"
          footer={
            <button type="button" onClick={done} autoFocus data-testid="audio-onboarding-go">
              {musicOn || sfxOn ? 'Sounds good' : 'Stay quiet'}
            </button>
          }
        >
          <label className="switch-row">
            <span>
              <strong>Music</strong>
              <span className="muted small">Calm, busier at work.</span>
            </span>
            <input
              type="checkbox"
              className="switch"
              role="switch"
              checked={musicOn}
              onChange={(e) => setMusicOn(e.target.checked)}
            />
          </label>
          <label className="switch-row">
            <span>
              <strong>Sound effects</strong>
              <span className="muted small">Footsteps, typing, chimes.</span>
            </span>
            <input
              type="checkbox"
              className="switch"
              role="switch"
              checked={sfxOn}
              onChange={(e) => setSfxOn(e.target.checked)}
            />
          </label>
          <p className="muted small">
            Settings changes it.
            {mute.kbd && (
              <>
                {' '}
                <kbd>{mute.kbd}</kbd> mutes everything.
              </>
            )}
          </p>
        </Modal>
      )}
    </Presence>
  );
}
