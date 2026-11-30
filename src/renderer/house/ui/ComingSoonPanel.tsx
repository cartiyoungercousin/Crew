// "Friends' houses are coming" (Crew House street, while friends are not offered

import { useEffect, useState } from 'react';
import { Bell, BellRing, House, Laptop, Users, X } from 'lucide-react';
import { COMING_SOON, readNotify, writeNotify, type FlagStorage } from '@shared/house/comingSoon';
import { Icon } from '../../shared/theme/Icon';
import '../neighborhood/comingSoon.css';

const ICONS = { visit: House, agents: Laptop, rooms: Users } as const;

function storage(): FlagStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function ComingSoonPanel({ onClose }: { onClose: () => void }) {
  const [notify, setNotify] = useState(() => readNotify(storage()));
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  return (
    <div
      className="bn-scrim"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <section
        className="bn-panel cs-panel"
        role="dialog"
        aria-labelledby="cs-title"
        data-testid="coming-soon-panel"
      >
        <header>
          <div className="cs-head">
            <span className="cs-badge">Coming soon</span>
            <h2 id="cs-title">{COMING_SOON.title}</h2>
          </div>
          <button type="button" className="bn-x" aria-label="Close" onClick={onClose}>
            <Icon icon={X} size={16} />
          </button>
        </header>
        <p>{COMING_SOON.lead}</p>
        <ul className="cs-list">
          {COMING_SOON.items.map((item) => (
            <li key={item.id}>
              <span className="cs-icon" aria-hidden="true">
                <Icon icon={ICONS[item.id]} size={18} />
              </span>
              <div>
                <strong>{item.title}</strong>
                <span className="bn-small">{item.body}</span>
              </div>
            </li>
          ))}
        </ul>
        <p className="cs-today">{COMING_SOON.today}</p>
        <div className="bn-actions cs-actions">
          <button
            type="button"
            className={notify ? 'bn-btn cs-on' : 'bn-btn bn-primary'}
            aria-pressed={notify}
            data-testid="coming-soon-notify"
            onClick={() => setNotify(writeNotify(storage(), !notify))}
          >
            <Icon icon={notify ? BellRing : Bell} size={16} />
            {notify ? COMING_SOON.notified : COMING_SOON.notify}
          </button>
          <button type="button" className="bn-btn" onClick={onClose}>
            Got it
          </button>
        </div>
        <p className="bn-small" role="status">
          {notify ? COMING_SOON.notifyNoteOn : COMING_SOON.notifyNote}
        </p>
      </section>
    </div>
  );
}
