import { useEffect } from 'react';
import { HOUSE_ENABLED } from '@shared/features';
import {
  GRAPHICS_QUALITIES,
  REDUCED_MOTION_MODES,
  SKY_MODES,
  type GraphicsQuality,
  type ReducedMotion,
  type SkyMode,
} from '@shared/settings';
import { tip } from '../../shared/theme/TooltipHost';
import { useSetting } from '../../shared/useSettings';
import { HouseSettings } from './HouseSettings';
import { AudioSettings } from './audio/AudioSettings';
import { MusicSettings } from './audio/MusicSettings';
import { ClaudeCodeSettings } from './ClaudeCodeSetup';
import { AboutSettings } from './AboutSettings';
import { AppearanceSettings } from './AppearanceSettings';
import { DataSettings } from './DataSettings';
import { StorageSettings } from './StorageSettings';
import { CallsSettings } from './CallsSettings';
import { OffTrackSettings } from './OffTrackSettings';
import { QuitSettings } from './QuitSettings';
import { StartupSettings } from './StartupSettings';
import { DeskBuddiesSettings } from './DeskBuddiesSettings';
import { CharactersSettings } from './CharactersSettings';
import { OwnerAvatarSettings } from './OwnerAvatarSettings';
import { setDebugTools, useDebugTools } from './debugFlag';
import { GitHubSettings } from './GitHubSettings';
import { GuardRulesSettings } from './GuardRulesSettings';
import { HotkeySettings } from './HotkeySettings';
import { Modal } from './Modal';
import { SettingsJump } from './nav/SettingsJump';
import { scrollToSettingsTopic } from './nav/settingsTopics';
import { PermissionsSettings } from './PermissionsSettings';
import { TerminalSessionsSettings } from './TerminalSessionsSettings';
import { VoicesSettings } from './VoicesSettings';
import { VoiceInputSettings } from './VoiceInputSettings';

const MOTION_LABEL: Record<ReducedMotion, string> = {
  system: 'Follow my computer',
  on: 'Calm',
  off: 'Full',
};

const MOTION_HINT: Record<ReducedMotion, string> = {
  system: 'Crew calms its motion when your computer asks apps to.',
  on: 'No bounces, sliding panels or camera glides. Things simply appear.',
  off: 'Everything bounces and glides, whatever your computer says.',
};

const SKY_LABEL: Record<SkyMode, string> = {
  clock: 'My clock',
  golden: 'Golden hour',
  day: 'Day',
  night: 'Night',
};

const SKY_HINT: Record<SkyMode, string> = {
  clock: 'The sky and the light follow the time on this computer, from sunrise to the stars.',
  golden: 'Always the warm, low sun of late afternoon.',
  day: 'Always a bright, clear day.',
  night: 'Always a calm, starry night with the lamps on.',
};

const GRAPHICS_LABEL: Record<GraphicsQuality, string> = {
  high: 'High',
  low: 'Low',
  off: 'Off',
};

export function SettingsModal({
  onClose,
  section = null,
}: {
  onClose: () => void;
  section?: string | null;
}) {
  useEffect(() => {
    if (section === null) return;
    const timer = window.setTimeout(() => {
      scrollToSettingsTopic(section);
    }, 60);
    return () => window.clearTimeout(timer);
  }, [section]);
  const [motion, setMotion] = useSetting('ui.reducedMotion');
  const [graphics, setGraphics] = useSetting('graphics.quality');
  const [sky, setSky] = useSetting('scene.sky');
  const debug = useDebugTools();
  const [narration, setNarration] = useSetting('voice.narration');

  return (
    <Modal
      title="Settings"
      back
      onClose={onClose}
      wide
      className="settings-modal"
      footer={
        <button type="button" onClick={onClose}>
          Done
        </button>
      }
    >
      <SettingsJump />

      <ClaudeCodeSettings />

      <AppearanceSettings />

      <AudioSettings />

      <MusicSettings />

      <section className="setting-block">
        <h3 className="setting-title">Spoken updates</h3>
        <label
          className="switch-row"
          {...tip(
            'Short lines spoken with this computer’s own voices. Nothing is sent to any online service.',
            { side: 'left' },
          )}
        >
          <span>
            <strong>Narration</strong>
          </span>
          <input
            type="checkbox"
            className="switch"
            role="switch"
            checked={narration}
            onChange={(e) => setNarration(e.target.checked)}
          />
        </label>
      </section>

      <VoicesSettings />

      <TerminalSessionsSettings />

      <VoiceInputSettings />

      <OwnerAvatarSettings />

      <CharactersSettings />

      <DeskBuddiesSettings />

      <CallsSettings />

      <OffTrackSettings />

      <StartupSettings />

      <QuitSettings />

      <HotkeySettings />

      <PermissionsSettings />

      <GuardRulesSettings />
      <GitHubSettings />
      {HOUSE_ENABLED && <HouseSettings />}

      <section className="setting-block">
        <h3 className="setting-title">Graphics</h3>
        <div
          className="setting-row"
          {...tip('Low and Off turn the animated sky behind the office off.', { side: 'left' })}
        >
          <span className="setting-label">Quality</span>
          <div className="segmented" role="radiogroup" aria-label="Graphics quality">
            {GRAPHICS_QUALITIES.map((quality) => (
              <label key={quality}>
                <input
                  type="radio"
                  name="graphics"
                  checked={graphics === quality}
                  onChange={() => setGraphics(quality)}
                />
                <span>{GRAPHICS_LABEL[quality]}</span>
              </label>
            ))}
          </div>
        </div>
        <div className="setting-row" {...tip(SKY_HINT[sky], { side: 'left' })}>
          <span className="setting-label">Sky</span>
          <div className="segmented" role="radiogroup" aria-label="Sky">
            {SKY_MODES.map((mode) => (
              <label key={mode}>
                <input
                  type="radio"
                  name="sky"
                  checked={sky === mode}
                  onChange={() => void setSky(mode)}
                />
                <span>{SKY_LABEL[mode]}</span>
              </label>
            ))}
          </div>
        </div>
        <div className="setting-row" {...tip(MOTION_HINT[motion], { side: 'left' })}>
          <span className="setting-label">Motion</span>
          <div className="segmented" role="radiogroup" aria-label="Motion">
            {REDUCED_MOTION_MODES.map((mode) => (
              <label key={mode}>
                <input
                  type="radio"
                  name="motion"
                  checked={motion === mode}
                  onChange={() => setMotion(mode)}
                />
                <span>{MOTION_LABEL[mode]}</span>
              </label>
            ))}
          </div>
        </div>
      </section>

      <DataSettings />

      <StorageSettings />

      <AboutSettings onCloseSettings={onClose} />

      <section className="setting-block">
        <h3 className="setting-title">For tinkerers</h3>
        <label
          className="switch-row"
          {...tip('The frame-rate meter and a panel for posing characters in any state.', {
            side: 'left',
          })}
        >
          <span>
            <strong>Show debug tools</strong>
          </span>
          <input
            type="checkbox"
            className="switch"
            role="switch"
            checked={debug}
            onChange={(e) => setDebugTools(e.target.checked)}
          />
        </label>
      </section>
    </Modal>
  );
}
