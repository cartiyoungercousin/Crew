import { type KeyboardEvent } from 'react';
import { Download, Sparkles } from 'lucide-react';
import { Icon } from '../../../../shared/theme/Icon';
import { tip } from '../../../../shared/theme/TooltipHost';
import { openWrapped } from '../../wrapped/wrappedState';
import { openHistoryExport } from '../../historyExport/exportState';
import { setDashTab, type DashTab } from './boardState';

const TABS: readonly { id: DashTab; label: string }[] = [
  { id: 'agents', label: 'Agents' },
  { id: 'updates', label: 'Updates' },
];

interface Props {
  tab: DashTab;
  waiting: number;
}

export function DashActions({ exportRoomId }: { exportRoomId: string | null }) {
  return (
    <>
      <button
        type="button"
        className="ghost compact hx-open"
        onClick={() => openHistoryExport({ scope: 'project', roomId: exportRoomId })}
        data-testid="open-history-export"
        {...tip('A flowchart or report of recent work, to save or copy', { side: 'bottom' })}
      >
        <Icon icon={Download} />
        Export…
      </button>
      <button
        type="button"
        className="ghost compact wrapped-open"
        onClick={openWrapped}
        data-testid="open-wrapped"
        {...tip('A picture of your work to save and post', { side: 'bottom' })}
      >
        <Icon icon={Sparkles} />
        Wrapped
      </button>
    </>
  );
}

export function DashTabs({ tab, waiting }: Props) {
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const next: DashTab = tab === 'agents' ? 'updates' : 'agents';
    const bar = e.currentTarget;
    setDashTab(next);
    queueMicrotask(() => bar.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus());
  };
  return (
    <div className="dash-tablist" role="tablist" aria-label="Dashboard view" onKeyDown={onKeyDown}>
      {TABS.map(({ id, label }) => (
        <button
          key={id}
          type="button"
          role="tab"
          data-tab={id}
          className="ghost compact dash-tab"
          aria-selected={tab === id}
          tabIndex={tab === id ? 0 : -1}
          onClick={() => setDashTab(id)}
        >
          {label}
          {id === 'updates' && tab !== 'updates' && waiting > 0 && (
            <span className="dash-tab-badge">{waiting} waiting</span>
          )}
        </button>
      ))}
    </div>
  );
}
