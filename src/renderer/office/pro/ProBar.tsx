import { createElement, useEffect, useRef, useState, type ReactNode } from 'react';
import { MAX_AGENTS_PER_ROOM, isExternalAgent } from '@shared/agent';
import { attentionOf } from '@shared/monitor';
import { nextNeeds } from '@shared/nextNeeds';
import { formatAccelerator } from '../../shared/copy';
import { useAgents } from '../../shared/useAgents';
import { useAppState } from '../../shared/useAppState';
import { useCurrentRoom, useCurrentRoomId, useRoomAgents } from '../../shared/roomStores';
import { openSessions } from '../ui/sessions/sessionsState';
import { setUiMode } from '../../shared/uiModeBoot';
import { usePendingReviews, useTasks } from '../../shared/utilityStores';
import { tip } from '../../shared/theme/TooltipHost';
import { useBroadcastState, toggleBroadcastPanel } from '../ui/broadcastState';
import { openAbout } from '../ui/aboutState';
import { FEEDBACK_SETTLE_MS, openFeedback } from '../ui/feedbackState';
import { openHistoryExport } from '../ui/historyExport/exportState';
import { useMonitorView } from '../ui/dashboard/monitorView';
import { openPalette } from '../ui/nav/paletteState';
import { VIEW_HOTKEYS, VIEW_UI } from '../ui/nav/views';
import { viewsFor } from '@shared/views';
import { openNewAgent } from '../ui/newAgentState';
import { toggleRunHistory } from '../ui/runview';
import { useRunView } from '../ui/runview/runViewState';
import { toggleScreen, useScreen, type ScreenId } from '../ui/screens/screenState';
import { toggleWorkflowPanel, useWorkflowPanel } from '../ui/workflowPanelState';
import { ProStatusPopover } from './ProStatus';

interface Props {
  onOpenSettings: () => void;
  onOpenNeedsYou: (agentId: string) => void;
}

function useOutsideClose(open: boolean, close: () => void): void {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!(e.target as Element | null)?.closest('.pro-pop, .pro-pop-anchor')) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      close();
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open, close]);
}

export function ProBar({ onOpenSettings, onOpenNeedsYou }: Props) {
  const agents = useAgents();
  const state = useAppState();
  const screen = useScreen();
  const runView = useRunView();
  const broadcast = useBroadcastState();
  const workflowOpen = useWorkflowPanel().open;
  const pendingReviews = usePendingReviews().length;
  const inboxCards = useTasks().filter((t) => t.status === 'inbox').length;
  const roomAgents = useRoomAgents();
  const currentRoomId = useCurrentRoomId();
  const currentRoom = useCurrentRoom();
  const [view, setView] = useMonitorView();
  const [pop, setPop] = useState<'status' | 'menu' | null>(null);
  const closePop = () => setPop(null);
  useOutsideClose(pop !== null, closePop);

  const needing = agents.filter((a) => attentionOf(a) === 'approval');
  const longest = nextNeeds(needing) ?? needing[0]?.config.id; // (the agents are in desk order, not in waiting order)
  const failing = agents.filter((a) => attentionOf(a) === 'error');
  const ownCount = roomAgents.filter((a) => !isExternalAgent(a)).length;
  const full = ownCount >= MAX_AGENTS_PER_ROOM && currentRoomId !== null;
  const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform);
  const appCalls = state?.usage.appInitiatedCalls ?? 0;
  const cli = state?.cliStatus ?? null;
  const cliTone = cli === null ? 'wait' : cli.installed && cli.loggedIn ? 'ok' : 'fault';
  const tone = appCalls > 0 ? 'fault' : cliTone;

  const nav = (
    id: string,
    label: string,
    onClick: () => void,
    pressed: boolean,
    extra?: { count?: number; kbd?: string; hint?: string; badge?: ReactNode },
  ): ReactNode => (
    <button
      key={id}
      type="button"
      className="pro-nav"
      aria-pressed={pressed}
      onClick={onClick}
      data-testid={`pro-nav-${id}`}
      {...tip(extra?.hint ?? label, { side: 'bottom', kbd: extra?.kbd })}
    >
      {label}
      {extra?.count ? (
        <span className="pro-count">{extra.count > 99 ? '99+' : extra.count}</span>
      ) : null}
      {extra?.badge}
    </button>
  );
  const screenNav = (id: ScreenId, label: string, count?: number, kbd?: string) =>
    nav(id, label, () => toggleScreen(id), screen.open === id, {
      ...(count ? { count } : {}),
      ...(kbd ? { kbd } : {}),
    });

  return (
    <header className="pro-bar" role="toolbar" aria-label="Operations">
      <span className="pro-brand" aria-label="Crew, operations console">
        <span className="pro-brand-mark" aria-hidden="true" />
        Crew
      </span>
      <span className="pro-sep" aria-hidden="true" />
      <nav className="pro-navs pro-views" aria-label="Views">
        {viewsFor('pro').map((def) =>
          nav(`view-${def.id}`, def.label, () => setView(def.id), view === def.id, {
            hint: def.hint,
            // a view may carry a small count on its entry (the Deliverables' unread count)
            ...(VIEW_UI[def.id].Badge ? { badge: createElement(VIEW_UI[def.id].Badge!) } : {}),
            ...(VIEW_HOTKEYS[def.id]
              ? { kbd: formatAccelerator(VIEW_HOTKEYS[def.id]!, isMac) }
              : {}),
          }),
        )}
      </nav>
      <span className="pro-sep" aria-hidden="true" />
      <nav className="pro-navs" aria-label="Tools">
        {screenNav('rooms', 'Projects', undefined, formatAccelerator('CommandOrControl+K', isMac))}
        {nav('workflows', 'Workflows', toggleWorkflowPanel, workflowOpen)}
        {nav('runs', 'Runs', toggleRunHistory, runView.open, {
          hint: 'Run history: what agents did, step by step',
        })}
        {screenNav('reviews', 'Reviews', pendingReviews)}
        {screenNav('inbox', 'Inbox', inboxCards)}
        {nav('broadcast', 'Broadcast', toggleBroadcastPanel, broadcast.open, {
          ...(broadcast.selected.length > 0 ? { count: broadcast.selected.length } : {}),
        })}
      </nav>

      <span className="pro-spacer" />

      <button
        type="button"
        className="pro-lamp"
        data-tone={needing.length > 0 ? 'signal' : 'off'}
        disabled={needing.length === 0}
        onClick={() => longest !== undefined && onOpenNeedsYou(longest)}
        data-testid="pro-lamp-needs"
        {...tip(
          needing.length > 0
            ? 'Open the agent that has waited longest for you'
            : 'Nothing is waiting for you',
          { side: 'bottom' },
        )}
      >
        <span className="pro-lamp-label">Needs you</span>
        <span className="pro-lamp-value">{needing.length}</span>
      </button>
      <span
        className="pro-lamp"
        data-tone={failing.length > 0 ? 'fault' : 'off'}
        data-testid="pro-lamp-errors"
        {...tip(
          failing.length > 0
            ? `${failing.length} ${failing.length === 1 ? 'agent has' : 'agents have'} an error`
            : 'No agent has an error',
          { side: 'bottom' },
        )}
      >
        <span className="pro-lamp-label">Errors</span>
        <span className="pro-lamp-value">{failing.length}</span>
      </span>

      <span className="pro-sep" aria-hidden="true" />

      <button
        type="button"
        className="pro-act"
        data-variant="primary"
        onClick={openNewAgent}
        disabled={full}
        data-testid="pro-new-agent"
        {...tip(
          full
            ? `This project holds ${MAX_AGENTS_PER_ROOM} agents. Open another project.`
            : 'Hire another agent',
          { side: 'bottom' },
        )}
      >
        New agent
      </button>
      <span className="pro-sep" aria-hidden="true" />

      <button
        type="button"
        className="pro-nav pro-find"
        onClick={openPalette}
        data-testid="pro-find"
        {...tip('Go to any view, project, agent, panel or setting, or run a command', {
          side: 'bottom',
          kbd: formatAccelerator('CommandOrControl+K', isMac),
        })}
      >
        Go to…
        <kbd>{formatAccelerator('CommandOrControl+K', isMac)}</kbd>
      </button>
      <span className="pro-sep" aria-hidden="true" />
      <span className="pro-pop-anchor">
        <button
          type="button"
          className="pro-nav pro-status-btn"
          data-tone={tone}
          aria-expanded={pop === 'status'}
          aria-haspopup="dialog"
          onClick={() => setPop(pop === 'status' ? null : 'status')}
          data-testid="pro-status"
        >
          <span className="pro-led" data-tone={tone} aria-hidden="true" />
          Status
        </button>
        {pop === 'status' && <ProStatusPopover onClose={closePop} />}
      </span>
      <button type="button" className="pro-nav" onClick={onOpenSettings} data-testid="pro-settings">
        Settings
      </button>
      <span className="pro-pop-anchor">
        <button
          type="button"
          className="pro-nav"
          aria-expanded={pop === 'menu'}
          aria-haspopup="menu"
          onClick={() => setPop(pop === 'menu' ? null : 'menu')}
          data-testid="pro-menu"
          aria-label="More"
        >
          More
        </button>
        {pop === 'menu' && (
          <section className="pro-pop pro-menu" role="menu" aria-label="More">
            <MenuItem
              label="Go to or run a command…"
              kbd={formatAccelerator('CommandOrControl+K', isMac)}
              onSelect={() => {
                closePop();
                openPalette();
              }}
            />
            {currentRoom && (
              <MenuItem
                label="Sessions…"
                testId="pro-sessions"
                onSelect={() => {
                  closePop();
                  openSessions({ folder: currentRoom.folder, name: currentRoom.name });
                }}
              />
            )}
            <MenuItem
              label="Export report…"
              onSelect={() => {
                closePop();
                openHistoryExport({ scope: 'project', roomId: currentRoomId });
              }}
            />
            <MenuItem
              label="Send feedback"
              testId="pro-send-feedback"
              onSelect={() => {
                closePop();
                void openFeedback(FEEDBACK_SETTLE_MS);
              }}
            />
            <MenuItem
              label="About Crew"
              onSelect={() => {
                closePop();
                openAbout();
              }}
            />
            <span className="pro-menu-rule" aria-hidden="true" />
            <MenuItem
              label="Switch to Crew (illustrated office)"
              testId="pro-switch-crew"
              onSelect={() => {
                closePop();
                void setUiMode('crew');
              }}
            />
          </section>
        )}
      </span>
    </header>
  );
}

function MenuItem({
  label,
  onSelect,
  kbd,
  testId,
}: {
  label: string;
  onSelect: () => void;
  kbd?: string;
  testId?: string;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <button
      ref={ref}
      type="button"
      role="menuitem"
      className="pro-menu-item"
      onClick={onSelect}
      data-testid={testId}
    >
      <span>{label}</span>
      {kbd && <kbd>{kbd}</kbd>}
    </button>
  );
}
