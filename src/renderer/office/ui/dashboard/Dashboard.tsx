import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { filterGroups, filterNeeds } from '@shared/dashboard';
import { tokensTodayLabel } from '@shared/tokenStats';
import { useQueue, waitingCount } from '../../../shared/queueStore';
import { PathText } from '../PathText';
import { AgentRow } from './AgentRow';
import { DashboardEmpty } from './DashboardEmpty';
import { groupSummary } from './dashboardText';
import { NeedsYou } from './NeedsYou';
import { SummaryStrip } from './SummaryStrip';
import { useAgentCount } from './modules/data/agentCount';
import { ModulesView, onModulesKeyDown } from './modules/ModulesView';
import { useDashView, useScheme } from './modules/modulesPrefs';
import { useResolvedScheme } from './modules/scheme';
import { useDashboard } from './useDashboard';
import { DashHeader } from './DashHeader';
import { useCurrentRoomId } from '../../../shared/roomStores';
import { useScopeAll } from '../nav/projectScope';
import { useBoardUi } from './updates/boardState';
import { UpdateBoard } from './updates/UpdateBoard';
import { retainUpdateTurns } from './updates/updatesData';

interface Props {
  selectedId: string | null;
  onOpenChat: (agentId: string) => void;
  onFocusInOffice?: ((agentId: string) => void) | undefined;
}

// Up and Down (and Home, End) move between the rows' disclosure buttons, whichever section they are
// in
function moveBetweenRows(e: KeyboardEvent<HTMLElement>): void {
  const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
  if (!keys.includes(e.key)) return;
  const target = e.target as HTMLElement;
  if (!target.matches('[data-dash-toggle]')) return;
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-dash-toggle]')];
  const at = all.indexOf(target);
  if (at < 0) return;
  const next =
    e.key === 'ArrowDown'
      ? all[Math.min(all.length - 1, at + 1)]
      : e.key === 'ArrowUp'
        ? all[Math.max(0, at - 1)]
        : e.key === 'Home'
          ? all[0]
          : all[all.length - 1];
  if (next) {
    e.preventDefault();
    next.focus();
  }
}

function DashShell({
  modules,
  scheme,
  fill,
  onKeyDown,
  children,
}: {
  modules: boolean;
  scheme?: 'light' | 'dark';
  fill: boolean;
  onKeyDown?: (e: KeyboardEvent<HTMLElement>) => void;
  children: ReactNode;
}) {
  return (
    <div
      className="dash"
      data-testid="dashboard"
      data-view={modules ? 'modules' : 'list'}
      data-scheme={modules ? scheme : undefined}
    >
      {/* tabIndex -1: a click on the page lets PageUp / PageDown scroll it, and nothing steals the focus when it opens */}
      <div
        className="dash-scroll"
        tabIndex={-1}
        data-fill={fill ? 'true' : undefined}
        onKeyDown={onKeyDown}
      >
        <main className="dash-page" aria-label="Dashboard" data-fill={fill ? 'true' : undefined}>
          {children}
        </main>
      </div>
    </div>
  );
}

const ModulesDashboard = memo(function ModulesDashboard({ onOpenChat }: Pick<Props, 'onOpenChat'>) {
  const scheme = useResolvedScheme(useScheme());
  return (
    <DashShell modules scheme={scheme} fill={false} onKeyDown={onModulesKeyDown}>
      <ModulesView onOpenChat={onOpenChat} exportRoomId={null} />
    </DashShell>
  );
});

function ListDashboard({ selectedId, onOpenChat, onFocusInOffice }: Props) {
  const data = useDashboard();
  const queueSnapshot = useQueue();
  const queueOf = useMemo(
    () => new Map(queueSnapshot.agents.map((a) => [a.agentId, a])),
    [queueSnapshot],
  );
  const board = useBoardUi();
  const showBoard = board.tab === 'updates';
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());

  // the project bar chooses the project
  const scopeAll = useScopeAll('dashboard');
  const currentRoomId = useCurrentRoomId();
  const activeRoom =
    !scopeAll && currentRoomId !== null && data.groups.some((g) => g.id === currentRoomId)
      ? currentRoomId
      : null;
  const groups = filterGroups(data.groups, activeRoom);
  const needs = filterNeeds(data.needs, groups);
  const empty = data.summary.agents === 0;
  const allQuiet =
    data.summary.working === 0 && data.summary.waiting === 0 && data.summary.errors === 0;

  const groupTokens = useMemo(() => {
    const out = new Map<string, string>();
    for (const [id, w] of data.tokens.stats.byRoom) {
      const label = tokensTodayLabel(w);
      if (label) out.set(id, label);
    }
    return out;
  }, [data.tokens.stats]);

  const toggle = useCallback((agentId: string) => {
    setOpened((prev) => {
      const next = new Set(prev);
      if (!next.delete(agentId)) next.add(agentId);
      return next;
    });
  }, []);

  return (
    <DashShell
      modules={false}
      fill={showBoard && !empty}
      onKeyDown={showBoard ? undefined : moveBetweenRows}
    >
      <DashHeader
        tab={board.tab}
        waiting={data.needs.filter((n) => n.kind === 'approval' || n.kind === 'terminal').length}
        exportRoomId={activeRoom}
      />
      {empty ? (
        <DashboardEmpty />
      ) : (
        <>
          <SummaryStrip data={data} needsListed={!showBoard} />
          {showBoard ? (
            <UpdateBoard
              onOpenChat={onOpenChat}
              groupTokens={groupTokens}
              scopeRoomId={activeRoom}
            />
          ) : (
            <>
              <NeedsYou items={needs} allQuiet={allQuiet} onOpenChat={onOpenChat} />
              {groups.map((group) => (
                <section
                  key={group.id}
                  className="dash-section dash-group"
                  aria-labelledby={`dash-room-${group.id}`}
                >
                  <header className="dash-head">
                    <h2 id={`dash-room-${group.id}`}>{group.name}</h2>
                    <span className="dash-head-note">{groupSummary(group.counts)}</span>
                    {group.folder && (
                      <span className="dash-folder">
                        <PathText path={group.folder} mode="short" />
                      </span>
                    )}
                  </header>
                  <ul className="dash-list">
                    <li className="dash-colheads" aria-hidden="true">
                      <span>Agent</span>
                      <span>Status</span>
                      <span>Activity</span>
                      <span>Elapsed</span>
                      <span>Actions</span>
                    </li>
                    {group.rows.map((row) => {
                      const reviews = data.reviewsOf.get(row.agentId);
                      return (
                        <AgentRow
                          key={row.key}
                          row={row}
                          open={opened.has(row.agentId)}
                          selected={row.agentId === selectedId}
                          reviewCount={reviews?.count ?? 0}
                          firstReviewId={reviews?.firstId ?? null}
                          queued={waitingCount(queueOf.get(row.agentId) ?? null)}
                          onToggle={toggle}
                          onOpenChat={onOpenChat}
                          onFocusInOffice={onFocusInOffice}
                          tokens={data.tokens.stats.byAgent.get(row.agentId)}
                        />
                      );
                    })}
                  </ul>
                </section>
              ))}
            </>
          )}
        </>
      )}
    </DashShell>
  );
}

export const Dashboard = memo(function Dashboard(props: Props) {
  const view = useDashView();
  const agents = useAgentCount();
  useEffect(() => retainUpdateTurns(), []);
  return view === 'modules' && agents > 0 ? (
    <ModulesDashboard onOpenChat={props.onOpenChat} />
  ) : (
    <ListDashboard {...props} />
  );
});
