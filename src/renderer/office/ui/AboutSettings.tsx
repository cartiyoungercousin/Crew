import { useState } from 'react';
import { settingsStore } from '../../shared/settingsStore';
import { tip } from '../../shared/theme/TooltipHost';
import { versionLine } from '@shared/feedback';
import { openAbout } from './aboutState';
import { useAppInfo } from './DataSettings';
import { FEEDBACK_SETTLE_MS, openFeedback } from './feedbackState';
import { openOnboarding } from './onboardingState';
import './settingsSections.css';

type Found = { latest: string; newer: boolean } | { error: string } | null;

function NewerVersionRow({ current }: { current: string }) {
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<Found>(null);
  const look = () => {
    setBusy(true);
    window.crew
      .lookForNewerVersion()
      .then(setFound)
      .catch(() => setFound({ error: 'Could not reach the site.' }))
      .finally(() => setBusy(false));
  };
  return (
    <div
      className="setting-row about-row"
      {...tip(
        'Asks our site for the latest version number. Only when you press it; nothing about you is sent.',
        {
          side: 'left',
        },
      )}
    >
      <span className="setting-label" data-testid="newer-version-result" aria-live="polite">
        {found === null
          ? 'Updates'
          : 'error' in found
            ? found.error
            : found.newer
              ? `${found.latest} is out`
              : `You have the latest (${current})`}
      </span>
      <div className="workspace-line">
        {found && 'latest' in found && found.newer && (
          <button
            type="button"
            className="secondary compact"
            data-testid="open-download-page"
            onClick={() => void window.crew.openDownloadPage()}
          >
            Download page
          </button>
        )}
        <button
          type="button"
          className="secondary compact"
          data-testid="look-for-newer-version"
          disabled={busy}
          onClick={look}
        >
          {busy ? 'Looking…' : 'Look for a newer version'}
        </button>
      </div>
    </div>
  );
}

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
      {info && !info.storeEdition && <NewerVersionRow current={info.version} />}
      {info && !info.storeEdition && (
        <div
          className="setting-row about-row"
          {...tip(
            'Opens a page of our site in your browser. A thank-you only: it unlocks nothing.',
            {
              side: 'left',
            },
          )}
        >
          <span className="setting-label">Support Crew</span>
          <div className="workspace-line">
            <button
              type="button"
              className="secondary compact"
              data-testid="open-donate"
              onClick={() => void window.crew.openDonatePage()}
            >
              Donate…
            </button>
          </div>
        </div>
      )}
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
