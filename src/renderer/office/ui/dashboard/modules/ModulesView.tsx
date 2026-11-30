// The Dashboard's "Modules" layout: a bar and a grid of panels

import { memo, useEffect, useMemo, useState, type ComponentType, type KeyboardEvent } from 'react';
import { packSpans } from '@shared/dashModules/layout';
import {
  MODULE_PANELS,
  MODULE_PERIODS,
  PANEL_TITLE,
  isAvailable,
  shownPanels,
  type Availability,
  type ModulePanelId,
} from '@shared/dashModules/prefs';
import { retainLive, useQueueActive } from './data/live';
import { retainModuleTurns, useHasFacts, useHasHistory, useHasTokens } from './data/turns';
import { setExpandedPanel } from './expandedPanel';
import { DashHeader } from '../DashHeader';
import { ModulesBar } from './ModulesBar';
import { setPeriod, useModulesPrefs } from './modulesPrefs';
import { NavContext } from './nav';
import { ApprovalsPanel } from './panels/ApprovalsPanel';
import { CachePanel } from './panels/CachePanel';
import { CostPanel } from './panels/CostPanel';
import { DeliverablesPanel } from './panels/DeliverablesPanel';
import { DurationPanel } from './panels/DurationPanel';
import { EnginesPanel } from './panels/EnginesPanel';
import { FleetPanel } from './panels/FleetPanel';
import { HeatmapPanel } from './panels/HeatmapPanel';
import { NeedsPanel } from './panels/NeedsPanel';
import { OverviewPanel } from './panels/OverviewPanel';
import { ParallelPanel } from './panels/ParallelPanel';
import { ProjectsPanel } from './panels/ProjectsPanel';
import { QualityPanel } from './panels/QualityPanel';
import { QueuePanel } from './panels/QueuePanel';
import { RecentPanel } from './panels/RecentPanel';
import { ThroughputPanel } from './panels/ThroughputPanel';
import { TokensPanel } from './panels/TokensPanel';
import { ToolsPanel } from './panels/ToolsPanel';
import { WaitingPanel } from './panels/WaitingPanel';
import { WindowPanel } from './panels/WindowPanel';
import { Panel, type PanelLayout } from './Panel';

const PANELS: Record<ModulePanelId, ComponentType<PanelLayout>> = {
  overview: OverviewPanel,
  fleet: FleetPanel,
  needs: NeedsPanel,
  throughput: ThroughputPanel,
  tokens: TokensPanel,
  window: WindowPanel,
  waiting: WaitingPanel,
  approvals: ApprovalsPanel,
  duration: DurationPanel,
  quality: QualityPanel,
  cache: CachePanel,
  tools: ToolsPanel,
  parallel: ParallelPanel,
  engines: EnginesPanel,
  cost: CostPanel,
  heatmap: HeatmapPanel,
  projects: ProjectsPanel,
  queue: QueuePanel,
  deliverables: DeliverablesPanel,
  recent: RecentPanel,
};

const LATE: ReadonlySet<ModulePanelId> = new Set<ModulePanelId>([
  'window',
  'waiting',
  'approvals',
  'cache',
  'tools',
  'parallel',
  'engines',
  'cost',
]);
/** How long after the view mounts the late panels are filled */
const LATE_MS = 160;

function Pending({ id, ...layout }: PanelLayout & { id: ModulePanelId }) {
  return (
    <Panel id={id} title={PANEL_TITLE[id]} {...layout}>
      <div className="mod-pending" aria-busy="true" />
    </Panel>
  );
}

export function onModulesKeyDown(e: KeyboardEvent<HTMLElement>): void {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
  const target = e.target as HTMLElement;
  if (target.closest('input, textarea, select, [contenteditable="true"]')) return;
  const n = Number(e.key);
  if (Number.isInteger(n) && n >= 1 && n <= MODULE_PERIODS.length) {
    e.preventDefault();
    setPeriod(MODULE_PERIODS[n - 1]!);
    return;
  }
  if (e.key !== '[' && e.key !== ']') return;
  const panels = [...e.currentTarget.querySelectorAll<HTMLElement>('.mod-panel')];
  if (panels.length === 0) return;
  const at = panels.findIndex((p) => p.contains(target));
  const next =
    e.key === ']' ? Math.min(panels.length - 1, at + 1) : Math.max(0, at < 0 ? 0 : at - 1);
  e.preventDefault();
  panels[next]?.focus();
}

interface Props {
  // Open an agent's chat (the panel beside the page).
  onOpenChat: (agentId: string) => void;
  // the project the export opens on, or null for every project.
  exportRoomId: string | null;
}

export const ModulesView = memo(function ModulesView({ onOpenChat, exportRoomId }: Props) {
  const prefs = useModulesPrefs();
  const history = useHasHistory();
  const tokens = useHasTokens();
  const facts = useHasFacts();
  const queue = useQueueActive();

  // keep the live model and the recorded turns while the view is on screen
  useEffect(() => retainLive(), []);
  // an expanded panel goes back to the grid when the view is left
  useEffect(() => () => setExpandedPanel(null), []);
  useEffect(() => retainModuleTurns(), []);
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setLate(true), LATE_MS);
    return () => window.clearTimeout(timer);
  }, []);

  const availability: Availability = useMemo(
    () => ({ history, tokens, queue, facts, cost: prefs.cost && tokens }),
    [history, tokens, queue, facts, prefs.cost],
  );
  const ids = useMemo(() => shownPanels(prefs, availability), [prefs, availability]);
  const unavailable = useMemo(
    () => MODULE_PANELS.filter((id) => !isAvailable(id, availability)),
    [availability],
  );
  const wideSpans = useMemo(() => packSpans(ids, prefs.wide, 'wide'), [ids, prefs.wide]);
  const mediumSpans = useMemo(() => packSpans(ids, prefs.wide, 'medium'), [ids, prefs.wide]);
  const nav = useMemo(() => ({ openChat: onOpenChat, unavailable }), [onOpenChat, unavailable]);

  return (
    <NavContext.Provider value={nav}>
      <DashHeader
        exportRoomId={exportRoomId}
        filters={<ModulesBar prefs={prefs} availability={availability} />}
      />
      <div className="mod-grid" role="region" aria-label="Modules" data-testid="modules-grid">
        {ids.map((id, i) => {
          const Component = late || !LATE.has(id) ? PANELS[id] : null;
          if (Component === null)
            return (
              <Pending
                key={id}
                id={id}
                wide={prefs.wide.includes(id)}
                first={i === 0}
                last={i === ids.length - 1}
                lg={wideSpans.get(id) ?? 6}
                md={mediumSpans.get(id) ?? 6}
              />
            );
          return (
            <Component
              key={id}
              wide={prefs.wide.includes(id)}
              first={i === 0}
              last={i === ids.length - 1}
              lg={wideSpans.get(id) ?? 6}
              md={mediumSpans.get(id) ?? 6}
            />
          );
        })}
      </div>
    </NavContext.Provider>
  );
});
