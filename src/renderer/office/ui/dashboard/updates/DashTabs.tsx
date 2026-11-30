import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Check, ClipboardCopy, Download, Sparkles } from 'lucide-react';
import { Icon } from '../../../../shared/theme/Icon';
import { tip } from '../../../../shared/theme/TooltipHost';
import { openWrapped } from '../../wrapped/wrappedState';
import { openHistoryExport } from '../../historyExport/exportState';
import { setDashTab, type DashTab } from './boardState';
import { copyStatus } from './copyStatus';

const TABS: readonly { id: DashTab; label: string }[] = [
  { id: 'agents', label: 'Agents' },
  { id: 'updates', label: 'Updates' },
];

interface Props {
  tab: DashTab;
  waiting: number;
}

// Copy status: a plain-text snapshot of every agent to the clipboard. "Copied" shows for a moment.
function CopyStatusButton() {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const onClick = (): void => {
    void copyStatus().then((ok) => {
      setState(ok ? 'copied' : 'failed');
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setState('idle'), 1500);
    });
  };
  return (
    <button
      type="button"
      className="ghost compact"
      onClick={onClick}
      data-testid="copy-status"
      {...tip('Copy a plain-text list of every agent and what it is doing', { side: 'bottom' })}
    >
      <Icon icon={state === 'copied' ? Check : ClipboardCopy} />
      {state === 'copied' ? 'Copied' : state === 'failed' ? 'Could not copy' : 'Copy status'}
    </button>
  );
}

export function DashActions({ exportRoomId }: { exportRoomId: string | null }) {
  return (
    <>
      <CopyStatusButton />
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
