import type { ReactNode } from 'react';
import { Monitor } from 'lucide-react';
import { Icon } from '../../shared/theme/Icon';
import { AgentFace } from './AgentSticker';

// A character's portrait in a round frame (AgentFace: the portrait, or the initial while it is not
// drawn yet).
export function Face({
  characterId,
  name,
  size = 40,
  className,
}: {
  characterId: string | null | undefined;
  name: string;
  size?: number;
  className?: string;
}) {
  return (
    <span
      className={className ? `onb-face ${className}` : 'onb-face'}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}
      aria-hidden="true"
    >
      <AgentFace characterId={characterId} name={name} />
    </span>
  );
}

const DESK_CAST: readonly { id: string; name: string; busy: boolean }[] = [
  { id: 'fumiriya', name: 'Fumiriya', busy: true },
  { id: 'maya', name: 'Maya', busy: false },
  { id: 'pug', name: 'Biscuit', busy: true },
];

function DeskPanel() {
  return (
    <div className="onb-art onb-art-desks" aria-hidden="true">
      {DESK_CAST.map((c, i) => (
        <div
          key={c.id}
          className="onb-seat"
          style={{ animationDelay: `calc(var(--dur-slow) * ${i * 2})` }}
        >
          <Face characterId={c.id} name={c.name} size={34} />
          <span className="onb-desk">
            <Icon icon={Monitor} size={14} />
          </span>
          {c.busy && <span className="onb-dot" />}
        </div>
      ))}
    </div>
  );
}

function AnswerPanel() {
  return (
    <div className="onb-art onb-art-answer" aria-hidden="true">
      <div className="onb-mini-card">
        <div className="onb-mini-head">
          <Face characterId="fumiriya" name="Scout" size={22} />
          <span>Edit app.ts?</span>
        </div>
        <div className="onb-mini-actions">
          <span className="onb-mini-btn onb-mini-allow">Allow</span>
          <span className="onb-mini-btn">Deny</span>
        </div>
      </div>
    </div>
  );
}

function BuddiesPanel() {
  return (
    <div className="onb-art onb-art-buddies" aria-hidden="true">
      <div className="onb-screen">
        <span className="onb-screen-line" />
        <span className="onb-screen-line onb-screen-short" />
        <div className="onb-buddies">
          <Face characterId="maya" name="Maya" size={22} />
          <Face characterId="pug" name="Biscuit" size={22} />
        </div>
      </div>
    </div>
  );
}

const PANELS: readonly { key: string; caption: string; label: string; art: () => ReactNode }[] = [
  {
    key: 'desks',
    caption: 'Agents work at desks',
    label: 'Your agents sit at desks in a small office',
    art: DeskPanel,
  },
  {
    key: 'answer',
    caption: 'Answer without switching',
    label: 'An approval card with Allow and Deny, answered in place',
    art: AnswerPanel,
  },
  {
    key: 'buddies',
    caption: 'Buddies on your desktop',
    label: 'Small characters standing on your desktop',
    art: BuddiesPanel,
  },
];

export function WelcomeStrip() {
  return (
    <ul className="onb-strip" data-testid="onboarding-strip">
      {PANELS.map(({ key, caption, label, art: Art }) => (
        <li key={key} className="onb-panel" data-testid={`onboarding-panel-${key}`}>
          <div role="img" aria-label={label}>
            <Art />
          </div>
          <span className="onb-caption">{caption}</span>
        </li>
      ))}
    </ul>
  );
}

export function KeyCaps({
  formatted,
  testId,
  mac = false,
}: {
  formatted: string;
  testId?: string;
  mac?: boolean;
}) {
  const parts = splitAccelerator(formatted, mac);
  return (
    <span className="onb-caps" data-testid={testId} aria-label={parts.join(' ')} role="img">
      {parts.map((p, i) => (
        <kbd key={`${p}-${i}`} className="onb-cap" aria-hidden="true">
          {p}
        </kbd>
      ))}
    </span>
  );
}

export function splitAccelerator(formatted: string, mac: boolean): string[] {
  if (formatted === '…' || formatted === '') return ['…'];
  if (mac) return [...formatted].filter((c) => c !== ' ');
  return formatted.split('+').filter((p) => p !== '');
}
