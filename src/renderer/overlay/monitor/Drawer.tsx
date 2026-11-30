import { useId, type CSSProperties, type KeyboardEvent } from 'react';
import { ArrowLeftRight, PanelRight, PinOff, X } from 'lucide-react';
import type { AgentState } from '@shared/agent';
import { defaultFocusAgent, needsYouQueue } from '@shared/monitor';
import type { DeskPanelEdge } from '@shared/settings';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { useTimeline } from '../../shared/timelineStore';
import { AgentDot } from './parts';
import { ApprovalsTab, ChangesTab, NowTab, TimelineTab, UsageTab } from './tabs';

export type TabId = 'now' | 'changes' | 'approvals' | 'usage' | 'timeline';

export const TABS: readonly { id: TabId; label: string }[] = [
  { id: 'now', label: 'Now' },
  { id: 'changes', label: 'Changes' },
  { id: 'approvals', label: 'Approvals' },
  { id: 'usage', label: 'Usage' },
  { id: 'timeline', label: 'Timeline' },
];

const PER_AGENT: ReadonlySet<TabId> = new Set(['now', 'changes', 'timeline']);

interface Props {
  // 'drawer' grows up from the bottom edge; 'side' is the pinned narrow column.
  mode: 'drawer' | 'side';
  agents: readonly AgentState[];
  tab: TabId;
  agentId: string | null;
  onTab: (tab: TabId) => void;
  onAgent: (agentId: string | null) => void;
  onClose: () => void;
  onPinToggle: () => void;
  edge: DeskPanelEdge;
  onFlipEdge: () => void;
}

export function Drawer({
  mode,
  agents,
  tab,
  agentId,
  onTab,
  onAgent,
  onClose,
  onPinToggle,
  edge,
  onFlipEdge,
}: Props) {
  const idBase = useId();
  const timeline = useTimeline();
  const waiting = needsYouQueue(agents).length;
  // An explicit pick wins; otherwise the one that needs a look first
  const selected =
    agents.find((a) => a.config.id === (agentId ?? defaultFocusAgent(agents))) ?? agents[0] ?? null;
  const perAgent = PER_AGENT.has(tab);

  const onTabKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const at = TABS.findIndex((t) => t.id === tab);
    const next = TABS[(at + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length]!;
    onTab(next.id);
    e.preventDefault();
  };

  return (
    <section
      className="mn-drawer"
      data-hit
      data-mode={mode}
      data-edge={mode === 'side' ? edge : undefined}
      aria-label="Monitor"
      style={{ ['--accent' as string]: selected?.config.color } as CSSProperties}
    >
      <header className="mn-drawer-head">
        {mode === 'side' && <strong className="mn-side-title">Monitor</strong>}
        <div className="mn-tabs" role="tablist" aria-label="Monitor sections" onKeyDown={onTabKey}>
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`${idBase}-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`${idBase}-panel`}
              tabIndex={tab === t.id ? 0 : -1}
              className="mn-tab"
              onClick={() => onTab(t.id)}
            >
              {t.label}
              {t.id === 'approvals' && waiting > 0 && (
                <span className="mn-tab-count">{waiting}</span>
              )}
            </button>
          ))}
        </div>
        <div className="mn-head-actions">
          {mode === 'side' && (
            <button
              type="button"
              className="ghost compact icon-button"
              onClick={onFlipEdge}
              aria-label="Move to the other edge"
              {...tip('Move to the other edge', { side: 'bottom' })}
            >
              <Icon icon={ArrowLeftRight} />
            </button>
          )}
          <button
            type="button"
            className="ghost compact icon-button"
            onClick={onPinToggle}
            aria-label={mode === 'side' ? 'Unpin the side panel' : 'Pin as side panel'}
            {...tip(mode === 'side' ? 'Unpin' : 'Pin as side panel', { side: 'bottom' })}
          >
            <Icon icon={mode === 'side' ? PinOff : PanelRight} />
          </button>
          {mode === 'drawer' && (
            <button
              type="button"
              className="ghost compact icon-button"
              onClick={onClose}
              aria-label="Close the drawer"
              {...tip('Close', { side: 'bottom' })}
            >
              <Icon icon={X} />
            </button>
          )}
        </div>
      </header>

      {perAgent && agents.length > 0 && (
        <div className="mn-agents" role="group" aria-label="Agent">
          {tab === 'timeline' && (
            <button
              type="button"
              className="mn-agent"
              aria-pressed={agentId === null}
              onClick={() => onAgent(null)}
            >
              Everyone
            </button>
          )}
          {agents.map((a) => (
            <button
              key={a.config.id}
              type="button"
              className="mn-agent"
              aria-pressed={
                tab === 'timeline' ? agentId === a.config.id : selected?.config.id === a.config.id
              }
              data-attention={a.pendingApprovals.length > 0 ? 'true' : undefined}
              onClick={() => onAgent(a.config.id)}
            >
              <AgentDot color={a.config.color} />
              {a.config.name}
            </button>
          ))}
        </div>
      )}

      <div
        className="mn-panel"
        role="tabpanel"
        id={`${idBase}-panel`}
        aria-labelledby={`${idBase}-${tab}`}
      >
        {tab === 'now' && <NowTab agent={selected} />}
        {tab === 'changes' && <ChangesTab agent={selected} />}
        {tab === 'approvals' && <ApprovalsTab agents={agents} />}
        {tab === 'usage' && <UsageTab agents={agents} />}
        {tab === 'timeline' && <TimelineTab agents={agents} entries={timeline} only={agentId} />}
      </div>
    </section>
  );
}
