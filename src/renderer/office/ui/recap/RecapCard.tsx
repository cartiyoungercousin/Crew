import { useLayoutEffect, useState } from 'react';
import { type RecapKind, type AwayRecap, recapMayShow } from '@shared/awayRecap';
import type { UpdateTarget } from '@shared/updateBoard';
import { useSetting } from '../../../shared/useSettings';
import { KIND_ICON } from '../dashboard/updates/kindIcons';
import { useSettingsPanel } from '../nav/settingsPanel';
import { useOnboardingOpen } from '../onboardingState';
import { Presence } from '../Presence';
import { openRunView } from '../runview';
import { useAwayRecap } from './useAwayRecap';
import './recap.css';

// "Since you last looked"

const KIND_WORDS: Record<RecapKind, string> = {
  needs: 'Needs you',
  failed: 'Failed',
  done: 'Finished',
  stopped: 'Stopped',
};
const ICON_OF = { needs: 'needs', failed: 'failed', done: 'done', stopped: 'stopped' } as const;

export const CORNER_CARDS = '[data-testid="whats-new"], [data-testid="pro-offer"]';

function coveredNow(): { whatsNew: boolean; modal: boolean } {
  return {
    whatsNew: document.querySelector(CORNER_CARDS) !== null,
    modal: document.querySelector('.modal-backdrop') !== null,
  };
}

export function RecapHost({ onOpenChat }: { onOpenChat: (agentId: string) => void }) {
  const { recap, dismiss } = useAwayRecap();
  const [onboardingDone] = useSetting('onboarding.completed');
  const setupOpen = useOnboardingOpen();
  const settingsOpen = useSettingsPanel().open;
  const [cover, setCover] = useState(coveredNow);
  // read before the first paint of a new recap (the state from mount may be stale
  useLayoutEffect(() => {
    if (!recap) return;
    const read = (): void =>
      setCover((was) => {
        const now = coveredNow();
        return was.whatsNew === now.whatsNew && was.modal === now.modal ? was : now;
      });
    read();
    if (typeof MutationObserver === 'undefined') {
      const timer = window.setInterval(read, 500);
      return () => window.clearInterval(timer);
    }
    const observer = new MutationObserver(read);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [recap]);

  const show =
    recap !== null &&
    recapMayShow({
      awayMs: recap.awayMs,
      lineCount: recap.lines.length,
      onboardingDone,
      setupOpen: setupOpen || settingsOpen,
      whatsNewShowing: cover.whatsNew,
      modalOpen: cover.modal,
    });
  const open = (target: UpdateTarget): void => {
    dismiss();
    if (target.kind === 'run') openRunView({ agentId: target.agentId, turnId: target.turnId });
    else if (target.kind === 'chat') onOpenChat(target.agentId);
  };
  return (
    <Presence show={show}>{show && recap && <RecapCard recap={recap} onOpen={open} onDismiss={dismiss} />}</Presence>
  );
}

function RecapCard({
  recap,
  onOpen,
  onDismiss,
}: {
  recap: AwayRecap;
  onOpen: (target: UpdateTarget) => void;
  onDismiss: () => void;
}) {
  return (
    <section className="recap" role="region" aria-label={recap.heading} data-testid="recap">
      <h2>{recap.heading}</h2>
      <ul>
        {recap.lines.map((line) => {
          const Icon = KIND_ICON[ICON_OF[line.kind]];
          return (
            <li key={line.key}>
              <button
                type="button"
                className="recap-line"
                data-kind={line.kind}
                onClick={() => onOpen(line.target)}
                data-testid="recap-line"
              >
                <Icon className="icon" size={14} aria-hidden />
                <span className="sr-only">{KIND_WORDS[line.kind]}: </span>
                <span>{line.text}</span>
              </button>
            </li>
          );
        })}
        {recap.more > 0 && (
          <li className="recap-more">
            and {recap.more} more {recap.more === 1 ? 'agent' : 'agents'}: see Updates
          </li>
        )}
      </ul>
      <div className="recap-actions">
        <button
          type="button"
          className="secondary compact"
          onClick={onDismiss}
          data-testid="recap-dismiss"
        >
          Got it
        </button>
      </div>
    </section>
  );
}
