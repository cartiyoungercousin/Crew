import { useEffect } from 'react';
import { History, X } from 'lucide-react';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { Presence } from '../Presence';
import { ExpandControl } from '../panelChrome/ExpandControl';
import { usePanelSize } from '../panelChrome/useExpandable';
import { RunFlowView } from './RunFlowView';
import { RunHistory } from './RunHistory';
import {
  backToHistory,
  closeRunView,
  openRunHistory,
  useRunView,
  type RunViewState,
} from './runViewState';
import { BackLink } from '../nav/BackLink';

interface Props {
  onOpenChat: (agentId: string) => void;
}

export function RunViewHost({ onOpenChat }: Props) {
  const state = useRunView();
  return (
    <Presence show={state.open} exit="--dur-base" panel>
      {state.open && <RunPanel key={state.openCount} state={state} onOpenChat={onOpenChat} />}
    </Presence>
  );
}

function RunPanel({
  state,
  onOpenChat,
}: {
  state: RunViewState;
  onOpenChat: (agentId: string) => void;
}) {
  // Escape closes (an open menu, a typed field or a picked step takes the key first)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('.modal-backdrop')) return;
      const el = document.activeElement;
      if (el instanceof HTMLElement && el.matches('input, textarea, select')) return;
      closeRunView();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const inRun = state.mode === 'run' && state.agentId !== null;
  // the shared expand control: the Run view takes the whole stage (Esc restores it first, and only
  // then closes)
  const { size, setSize } = usePanelSize('run-view');

  return (
    <section
      className="run-panel"
      role="dialog"
      aria-label="Run view"
      data-mode={state.mode}
      data-size={size}
    >
      <header className="run-head">
        <BackLink panel />
        <span className="run-head-icon" aria-hidden="true">
          <Icon icon={History} />
        </span>
        <strong className="run-head-title">Run view</strong>
        <nav className="run-tabs" aria-label="Run view">
          <button
            type="button"
            className="run-tab"
            aria-current={inRun ? 'page' : undefined}
            disabled={!inRun}
            onClick={() => undefined}
          >
            This run
          </button>
          <button
            type="button"
            className="run-tab"
            aria-current={!inRun ? 'page' : undefined}
            onClick={() => (state.fromHistory ? backToHistory() : openRunHistory())}
          >
            History
          </button>
        </nav>
        <span className="run-bar-space" />
        <ExpandControl size={size} onChange={setSize} subject="run view" />
        <button
          type="button"
          className="ghost icon-button compact"
          aria-label="Close the run view"
          onClick={closeRunView}
          {...tip('Close', { kbd: 'Esc' })}
        >
          <Icon icon={X} />
        </button>
      </header>
      <div className="run-body">
        {inRun ? (
          <RunFlowView
            key={`${state.agentId}:${state.turnId ?? 'latest'}`}
            agentId={state.agentId!}
            turnId={state.turnId}
            fromHistory={state.fromHistory}
            onBack={backToHistory}
            onOpenChat={onOpenChat}
          />
        ) : (
          <RunHistory
            initialAgentId={state.historyAgentId}
            onClear={async () => {
              await window.crew.clearRunHistory();
            }}
          />
        )}
      </div>
    </section>
  );
}
