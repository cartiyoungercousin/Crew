import { useAppState } from '../../shared/useAppState';
import credits from '../../shared/credits.json';
import { aboutRows, privacyText, sortCredits, type CreditEntry } from './aboutInfo';
import { closeAbout, useAboutOpen } from './aboutState';
import { FEEDBACK_SETTLE_MS, openFeedback } from './feedbackState';
import { useAppInfo } from './DataSettings';
import { Modal } from './Modal';
import { Presence } from './Presence';
import './about.css';

const CREDITS: CreditEntry[] = sortCredits((credits as { credits: CreditEntry[] }).credits);

/** Renders the About window while the shared "open" flag is set (Settings > About Crew…) */
export function AboutHost() {
  const open = useAboutOpen();
  return (
    <Presence show={open} panel>
      {open && <AboutModal onClose={closeAbout} />}
    </Presence>
  );
}

export function AboutModal({ onClose }: { onClose: () => void }) {
  const info = useAppInfo();
  const calls = useAppState()?.usage.appInitiatedCalls ?? 0;
  const rows = info ? aboutRows(info) : [];

  return (
    <Modal
      title="About Crew"
      subtitle="A living office for your Claude Code agents."
      onClose={onClose}
      className="about-modal"
      footer={
        <>
          <button
            type="button"
            className="secondary"
            data-testid="about-feedback"
            onClick={() => {
              onClose();
              void openFeedback(FEEDBACK_SETTLE_MS);
            }}
          >
            Send feedback…
          </button>
          <button type="button" onClick={onClose}>
            Done
          </button>
        </>
      }
    >
      <div className="about-facts" data-testid="about-versions">
        {info ? (
          rows.map((row) => (
            <div className="about-fact" key={row.label}>
              <span className="setting-label">{row.label}</span>
              <span data-testid={`about-${row.label.toLowerCase().replace(/\s+/g, '-')}`}>
                {row.value}
              </span>
            </div>
          ))
        ) : (
          <p className="faint small">Looking up the versions…</p>
        )}
      </div>

      <section className="setting-block" data-testid="about-privacy">
        <h3 className="setting-title">Privacy</h3>
        <p className="about-text">{privacyText(calls)}</p>
      </section>

      <details className="about-credits" data-testid="about-credits">
        <summary>Credits and licenses</summary>
        <ul className="about-credit-list">
          {CREDITS.map((entry) => (
            <li key={`${entry.name}|${entry.license}`}>
              <span>{entry.credit}</span>
              <span className="faint small">{entry.licenseName}</span>
            </li>
          ))}
        </ul>
      </details>
    </Modal>
  );
}
