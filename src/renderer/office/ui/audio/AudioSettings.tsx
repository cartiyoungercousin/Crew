import { useEffect, useRef, useState } from 'react';
import {
  SOUND_STYLES,
  type SettingKey,
  type SettingsValues,
  type SoundStyle,
} from '@shared/settings';
import { tip } from '../../../shared/theme/TooltipHost';
import { useSetting } from '../../../shared/useSettings';
import type { UiSound } from '../../audio';
import { usePlayUi } from './AudioUiContext';

type VolumeKey = Extract<
  SettingKey,
  'audio.master' | 'audio.music' | 'audio.sfx' | 'audio.voice' | 'audio.ambience'
>;

const SAVE_EVERY_MS = 120;

function VolumeSlider({ settingKey, label }: { settingKey: VolumeKey; label: string }) {
  const [saved, save] = useSetting(settingKey);
  const [local, setLocal] = useState<number | null>(null);
  const timer = useRef<number | null>(null);
  const pending = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  const value = Math.round((local ?? saved) * 100);
  const commit = (v: number) => {
    pending.current = v;
    if (timer.current !== null) return;
    timer.current = window.setTimeout(() => {
      timer.current = null;
      if (pending.current !== null) save(pending.current as SettingsValues[VolumeKey]);
      pending.current = null;
      setLocal(null);
    }, SAVE_EVERY_MS);
  };

  const id = `au-${settingKey}`;
  return (
    <div className="au-row">
      <label htmlFor={id} className="setting-label">
        {label}
      </label>
      <input
        id={id}
        type="range"
        min={0}
        max={100}
        step={1}
        value={value}
        onChange={(e) => {
          const v = Number(e.target.value) / 100;
          setLocal(v);
          commit(v);
        }}
      />
      <output htmlFor={id}>{value}%</output>
    </div>
  );
}

const STYLE_LABEL: Record<SoundStyle, string> = { warm: 'Warm', classic: 'Classic' };

const PREVIEWS: readonly { sound: UiSound; label: string }[] = [
  { sound: 'previewDone', label: 'Done' },
  { sound: 'previewApproval', label: 'Approval' },
  { sound: 'previewError', label: 'Error' },
  { sound: 'previewCoins', label: 'Coin combo' },
  { sound: 'press', label: 'Press' },
  { sound: 'previewAmbience', label: 'Ambience' },
];

export function AudioSettings() {
  const [musicInDesk, setMusicInDesk] = useSetting('audio.musicInDeskMode');
  const [pauseHidden, setPauseHidden] = useSetting('audio.pauseWhenHidden');
  const [ambienceOn, setAmbienceOn] = useSetting('audio.ambienceOn');
  const [style, setStyle] = useSetting('audio.soundStyle');
  const [muted] = useSetting('audio.muted');
  const playUi = usePlayUi();

  return (
    <section className="setting-block au-settings" aria-label="Sound settings">
      <h3 className="setting-title">Sound</h3>
      <VolumeSlider settingKey="audio.master" label="Master" />
      <VolumeSlider settingKey="audio.music" label="Music" />
      <VolumeSlider settingKey="audio.sfx" label="Effects" />
      <VolumeSlider settingKey="audio.voice" label="Voices" />
      <VolumeSlider settingKey="audio.ambience" label="Ambience" />
      <div
        className="setting-row au-style"
        {...tip(
          'Warm: soft, rounded effects in one musical key. Classic: the earlier recorded interface sounds.',
          { side: 'left' },
        )}
      >
        <span className="setting-label">Sound style</span>
        <div className="segmented" role="radiogroup" aria-label="Sound effect style">
          {SOUND_STYLES.map((s) => (
            <label key={s}>
              <input
                type="radio"
                name="sound-style"
                checked={style === s}
                onChange={() => setStyle(s)}
              />
              <span>{STYLE_LABEL[s]}</span>
            </label>
          ))}
        </div>
      </div>
      <div className="setting-row au-preview" role="group" aria-label="Preview sounds">
        <span className="setting-label">Preview sounds</span>
        <div className="au-preview-buttons">
          {PREVIEWS.map((p) => (
            <button
              key={p.sound}
              type="button"
              className="secondary compact"
              data-silent
              onClick={() => playUi(p.sound)}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>
      {muted && <p className="faint small">Sound is muted: unmute to hear the previews.</p>}
      <label
        className="switch-row"
        {...tip(
          'Quiet birds, water, wind and the like that match what the window shows. Off stops it completely.',
          { side: 'left' },
        )}
      >
        <span>
          <strong>Ambience</strong>
        </span>
        <input
          type="checkbox"
          className="switch"
          role="switch"
          checked={ambienceOn}
          onChange={(e) => setAmbienceOn(e.target.checked)}
        />
      </label>
      <label
        className="switch-row"
        {...tip('Desk mode plays effects only unless this is on.', { side: 'left' })}
      >
        <span>
          <strong>Music in desk mode</strong>
        </span>
        <input
          type="checkbox"
          className="switch"
          role="switch"
          checked={musicInDesk}
          onChange={(e) => setMusicInDesk(e.target.checked)}
        />
      </label>
      <label
        className="switch-row"
        {...tip('Fade the sound out while Crew is hidden or the computer is locked.', {
          side: 'left',
        })}
      >
        <span>
          <strong>Pause when hidden</strong>
        </span>
        <input
          type="checkbox"
          className="switch"
          role="switch"
          checked={pauseHidden}
          onChange={(e) => setPauseHidden(e.target.checked)}
        />
      </label>
    </section>
  );
}
