import { useEffect } from 'react';
import { tip } from '../../shared/theme/TooltipHost';
import { useSetting } from '../../shared/useSettings';
import { AboutSettings } from '../ui/AboutSettings';
import { AppearanceSettings } from '../ui/AppearanceSettings';
import { ClaudeCodeSettings } from '../ui/ClaudeCodeSetup';
import { CallsSettings } from '../ui/CallsSettings';
import { OffTrackSettings } from '../ui/OffTrackSettings';
import { QuitSettings } from '../ui/QuitSettings';
import { StartupSettings } from '../ui/StartupSettings';
import { DataSettings } from '../ui/DataSettings';
import { StorageSettings } from '../ui/StorageSettings';
import { GitHubSettings } from '../ui/GitHubSettings';
import { GuardRulesSettings } from '../ui/GuardRulesSettings';
import { HotkeySettings } from '../ui/HotkeySettings';
import { Modal } from '../ui/Modal';
import { SettingsJump } from '../ui/nav/SettingsJump';
import { scrollToSettingsTopic } from '../ui/nav/settingsTopics';
import { PermissionsSettings } from '../ui/PermissionsSettings';
import { TerminalSessionsSettings } from '../ui/TerminalSessionsSettings';
import { VoiceInputSettings } from '../ui/VoiceInputSettings';
import { REDUCED_MOTION_MODES, type ReducedMotion } from '@shared/settings';

const MOTION_LABEL: Record<ReducedMotion, string> = {
  system: 'System',
  on: 'Reduced',
  off: 'Full',
};

export function ProSettings({
  onClose,
  section = null,
}: {
  onClose: () => void;
  section?: string | null;
}) {
  useEffect(() => {
    if (section === null) return;
    const timer = window.setTimeout(() => scrollToSettingsTopic(section), 60);
    return () => window.clearTimeout(timer);
  }, [section]);
  const [narration, setNarration] = useSetting('voice.narration');
  const [motion, setMotion] = useSetting('ui.reducedMotion');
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

      <TerminalSessionsSettings />

      <VoiceInputSettings />

      <CallsSettings />
      <OffTrackSettings />
      <StartupSettings />
      <QuitSettings />

      <HotkeySettings />

      <PermissionsSettings />

      <GuardRulesSettings />

      <GitHubSettings />

      <section className="setting-block">
        <h3 className="setting-title">Motion</h3>
        <div className="setting-row">
          <span className="setting-label">Transitions</span>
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
    </Modal>
  );
}
