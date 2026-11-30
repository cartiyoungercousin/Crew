import { useEffect, useState, type CSSProperties } from 'react';
import { X } from 'lucide-react';
import { RE_ARM_TEXT } from '@shared/workflowArming';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { useAutomation, useWorkflowRuns, useWorkflows } from '../../shared/useWorkflows';
import { ErrorNote } from './ErrorNote';
import { errorMessage } from './format';
import { Presence } from './Presence';
import { WorkflowBoardOverview, openWorkflowOnBoard } from './WorkflowBoardOverview';
import { WorkflowBoardView } from './WorkflowBoardView';
import { WorkflowGallery } from './WorkflowGallery';
import { closeBoard, showBoardView, useBoardState, type BoardState } from './workflowBoardState';
import { openWorkflowPanel, useWorkflowPanel } from './workflowPanelState';
import { closeSession, sessionDirty, getSession } from './workflowSession';
import { BackLink } from './nav/BackLink';

/** Pause all, Stop all and the "Automated turns" counter: always visible while the board is open */
function AutomationControls() {
  const status = useAutomation();
  const [confirmStop, setConfirmStop] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const act = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <div className="wfb-auto" aria-label="Automation">
      <span
        className="wf-counter"
        data-testid="automated-turns"
        {...tip(
          'Turns started by workflows you armed. Armed workflows only run within the budget you set.',
        )}
      >
        Automated turns: <strong>{status.turnsToday}</strong> / {status.dailyCap} today
      </span>
      {status.rearmPending > 0 && (
        <button
          type="button"
          className="compact"
          onClick={() => void act(() => window.crew.rearmAllWorkflows())}
        >
          {RE_ARM_TEXT(status.rearmPending)}
        </button>
      )}
      <button
        type="button"
        className="secondary compact"
        disabled={status.armedCount === 0}
        onClick={() => void act(() => window.crew.pauseAllWorkflows())}
        {...tip('Snooze every armed workflow and pause every run after its step.')}
      >
        Pause all
      </button>
      {confirmStop ? (
        <>
          <button
            type="button"
            className="danger compact"
            onClick={() => {
              setConfirmStop(false);
              void act(() => window.crew.stopAllWorkflows());
            }}
          >
            Stop and disarm all
          </button>
          <button type="button" className="secondary compact" onClick={() => setConfirmStop(false)}>
            Keep going
          </button>
        </>
      ) : (
        <button
          type="button"
          className="danger compact"
          disabled={status.grants.length === 0 && status.turnsToday === 0}
          onClick={() => setConfirmStop(true)}
          {...tip('Stop current turns, discard tickets and disarm everything.')}
        >
          Stop all
        </button>
      )}
      {error && <ErrorNote error={error} />}
    </div>
  );
}

function BoardFrame({ board }: { board: BoardState }) {
  const runs = useWorkflowRuns();
  const workflows = useWorkflows();
  const view = board.view.kind;

  // Escape closes the board (an input, a menu or a drag that took the key keeps it).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('.modal-backdrop')) return;
      const el = document.activeElement;
      if (el instanceof HTMLElement && el.matches('input, textarea, select')) return;
      closeBoard();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // The board grows out of the whiteboard on the office wall (or from the middle when it is off
  // screen)
  const from = board.from;
  const style: CSSProperties = from
    ? ({
        ['--fx' as string]: `${from.x + from.w / 2 - window.innerWidth / 2}px`,
        ['--fy' as string]: `${from.y + from.h / 2 - window.innerHeight / 2}px`,
        ['--fs' as string]: Math.max(0.12, Math.min(0.6, from.w / window.innerWidth)),
      } as CSSProperties)
    : ({
        ['--fx' as string]: '0px',
        ['--fy' as string]: '0px',
        ['--fs' as string]: 0.86,
      } as CSSProperties);

  return (
    <div
      className="wfb-root"
      style={style}
      role="dialog"
      aria-modal="true"
      aria-label="Workflow whiteboard"
    >
      <div className="wfb-frame">
        <header className="wfb-chrome">
          <BackLink panel />
          <nav className="wfb-nav" aria-label="Whiteboard">
            <button
              type="button"
              className="wfb-navbtn"
              aria-current={view === 'overview' || view === 'workflow' ? 'page' : undefined}
              onClick={() => showBoardView({ kind: 'overview' })}
            >
              Workflows
            </button>
            <button
              type="button"
              className="wfb-navbtn"
              aria-current={view === 'gallery' ? 'page' : undefined}
              onClick={() => showBoardView({ kind: 'gallery' })}
            >
              Templates
            </button>
          </nav>
          <span className="wfb-bar-space" />
          <AutomationControls />
          <button
            type="button"
            className="ghost icon-button"
            aria-label="Close the whiteboard"
            onClick={closeBoard}
            {...tip('Back to the office', { kbd: 'Esc' })}
          >
            <Icon icon={X} />
          </button>
        </header>
        <div className="wfb-body">
          {view === 'overview' && <WorkflowBoardOverview />}
          {view === 'workflow' && (
            <WorkflowBoardView
              onOverview={() => showBoardView({ kind: 'overview' })}
              onOutline={() => {
                // Same draft, the other editor: close the board and open the drawer on it
                closeBoard();
                openWorkflowPanel();
              }}
            />
          )}
          {view === 'gallery' && (
            <div className="wfb-gallery">
              <WorkflowGallery
                onInstalled={(workflow) => openWorkflowOnBoard(workflow, runs)}
                onBack={() => showBoardView({ kind: 'overview' })}
              />
              {workflows.length === 0 && <p className="muted small">Templates install disarmed.</p>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function WorkflowBoardHost() {
  const board = useBoardState();
  const panel = useWorkflowPanel();
  useEffect(() => {
    // The drawer opened (the Outline toggle): it shows the same draft, so keep it
    if (board.open || panel.open) return;
    // the board is closed and nothing else is editing: forget a clean draft
    const s = getSession();
    if (s.open && !sessionDirty(s) && s.workflowId !== null) {
      const timer = window.setTimeout(() => {
        const now = getSession();
        if (now.open && !sessionDirty(now)) closeSession();
      }, 0);
      return () => window.clearTimeout(timer);
    }
  }, [board.open, panel.open]);
  return (
    <Presence show={board.open} exit="--dur-slow" panel>
      {board.open && <BoardFrame key={board.openCount} board={board} />}
    </Presence>
  );
}
