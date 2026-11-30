import { useSyncExternalStore } from 'react';
import { requiredSetupNeeded } from '@shared/setupChecklist';
import { useAppState } from '../../shared/useAppState';
import { useSettingsPanel } from './nav/settingsPanel';
import { settingsStore } from '../../shared/settingsStore';
import { setUiMode } from '../../shared/uiModeBoot';
import { useSetting } from '../../shared/useSettings';
import { ProPreview } from './ModePreviews';
import { useOnboardingOpen } from './onboardingState';
import { Presence } from './Presence';

// The one quiet offer of the other interface

let pending = false;
const listeners = new Set<() => void>();

// The first-run setup was just finished or skipped: the card may show (this session only; it is not
// remembered)
export function offerProMode(): void {
  if (pending) return;
  pending = true;
  for (const l of listeners) l();
}

function usePending(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => pending,
  );
}

export function ProOfferHost() {
  const waiting = usePending();
  const setupOpen = useOnboardingOpen();
  const [seen] = useSetting('ui.proOfferSeen');
  // one question at a time: the sound question that follows the welcome comes first
  const [soundAnswered] = useSetting('audio.onboarded');
  // and not over Settings, nor while Claude Code is still being set up (the steps live in Settings)
  const settingsOpen = useSettingsPanel().open;
  const appState = useAppState();
  const setupNeeded = requiredSetupNeeded(appState?.cliStatus ?? null, appState?.engines);
  const show = waiting && !seen && !setupOpen && soundAnswered && !settingsOpen && !setupNeeded;
  return <Presence show={show}>{show && <ProOfferCard />}</Presence>;
}

function ProOfferCard() {
  const dismiss = (): void => void settingsStore.set('ui.proOfferSeen', true);
  return (
    <section
      className="pro-offer"
      role="region"
      aria-label="Professional mode"
      data-testid="pro-offer"
    >
      <h2>Prefer a plain operations console?</h2>
      <ProPreview />
      <p>
        Professional mode swaps the illustrated office for a dense console: the same agents, chats
        and approvals, in a table and a side panel. Switch any time in Settings.
      </p>
      <div className="pro-offer-actions">
        <button
          type="button"
          className="ghost compact"
          onClick={dismiss}
          data-testid="pro-offer-later"
        >
          Not now
        </button>
        <button
          type="button"
          className="secondary compact"
          onClick={() => void setUiMode('pro')}
          data-testid="pro-offer-switch"
        >
          Switch to Professional
        </button>
      </div>
    </section>
  );
}
