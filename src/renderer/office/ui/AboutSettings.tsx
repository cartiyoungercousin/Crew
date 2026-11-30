import { settingsStore } from '../../shared/settingsStore';
import { tip } from '../../shared/theme/TooltipHost';
import { versionLine } from '@shared/feedback';
import { openAbout } from './aboutState';
import { useAppInfo } from './DataSettings';
import { FEEDBACK_SETTLE_MS, openFeedback } from './feedbackState';
import { openOnboarding } from './onboardingState';
import './settingsSections.css';

export function AboutSettings({ onCloseSettings }: { onCloseSettings: () => void }) {
  const info = useAppInfo();
  return (
    <section className="setting-block" data-testid="about-section">
      <h3 className="setting-title">About</h3>
      <div
        className="setting-row about-row"
        {...tip('Versions, privacy, and credits for the art and sounds.', { side: 'left' })}
      >
        <span className="setting-label" data-testid="about-version">
          {info ? versionLine(info.version) : 'Crew'}
        </span>
        <div className="workspace-line">
          <button
            type="button"
            className="secondary compact"
            data-testid="open-about"
            onClick={openAbout}
          >
            About Crew…
          </button>
        </div>
      </div>
      <div
        className="setting-row about-row"
        {...tip('Tell us what happened. You save a file; nothing is sent from here.', {
          side: 'left',
        })}
      >
        <span className="setting-label">Feedback</span>
        <div className="workspace-line">
          <button
            type="button"
            className="secondary compact"
            data-testid="open-feedback"
            onClick={() => {
              onCloseSettings();
              void openFeedback(FEEDBACK_SETTLE_MS);
            }}
          >
            Send feedback…
          </button>
        </div>
      </div>
      <div
        className="setting-row about-row"
        {...tip(
          'The short tour you saw on first launch: Claude Code, your first agent, shortcuts.',
          {
            side: 'left',
          },
        )}
      >
        <span className="setting-label">Welcome</span>
        <div className="workspace-line">
          <button
            type="button"
            className="secondary compact"
            data-testid="show-welcome-again"
            onClick={() => {
              void settingsStore.set('onboarding.completed', false);
              onCloseSettings();
              openOnboarding();
            }}
          >
            Show the welcome again
          </button>
        </div>
      </div>
    </section>
  );
}
