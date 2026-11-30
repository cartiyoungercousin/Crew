import { useEffect, useState } from 'react';
import { whatsNewFor } from '@shared/whatsNew';
import { settingsStore } from '../../shared/settingsStore';
import { useSetting } from '../../shared/useSettings';
import { useAppInfo } from './DataSettings';
import { useSettingsPanel } from './nav/settingsPanel';
import { useOnboardingOpen } from './onboardingState';
import { Presence } from './Presence';

// A small corner card the first time a new version runs

interface Notes {
  version: string;
  lines: string[];
}

export function WhatsNewHost() {
  const info = useAppInfo();
  const version = info?.version ?? null;
  const [notes, setNotes] = useState<Notes | null>(null);
  const setupOpen = useOnboardingOpen();
  const settingsOpen = useSettingsPanel().open;
  const [welcomeDone] = useSetting('onboarding.completed');
  const [soundAnswered] = useSetting('audio.onboarded');
  const [mode] = useSetting('ui.mode');

  // Read the stored version straight from main, once
  useEffect(() => {
    if (version === null) return;
    let cancelled = false;
    void window.crew
      .getSettings()
      .then((all) => {
        if (cancelled) return;
        const seen = all['ui.lastSeenVersion'];
        if (seen === version) return;
        if (seen === '' && !all['onboarding.completed']) {
          void settingsStore.set('ui.lastSeenVersion', version); // a first install: nothing to tell
          return;
        }
        // an install from before this setting existed has seen nothing of the notes: start from the
        // very first version
        const lines = whatsNewFor(version, seen === '' ? '0.0.0' : seen);
        if (lines.length > 0) setNotes({ version, lines });
        else void settingsStore.set('ui.lastSeenVersion', version);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [version]);

  const show =
    notes !== null &&
    welcomeDone &&
    !setupOpen &&
    !settingsOpen &&
    (mode === 'pro' || soundAnswered);
  const dismiss = (): void => {
    if (notes) void settingsStore.set('ui.lastSeenVersion', notes.version);
    setNotes(null);
  };
  return (
    <Presence show={show}>
      {show && notes && <WhatsNewCard notes={notes} onDismiss={dismiss} />}
    </Presence>
  );
}

function WhatsNewCard({ notes, onDismiss }: { notes: Notes; onDismiss: () => void }) {
  return (
    <section
      className="whats-new"
      role="region"
      aria-label={`New in ${notes.version}`}
      data-testid="whats-new"
    >
      <h2>New in {notes.version}</h2>
      <ul>
        {notes.lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <div className="whats-new-actions">
        <button
          type="button"
          className="secondary compact"
          onClick={onDismiss}
          data-testid="whats-new-dismiss"
        >
          Got it
        </button>
      </div>
    </section>
  );
}
