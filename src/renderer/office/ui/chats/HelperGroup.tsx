import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type RefObject,
} from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { helperStateWord, helperViews, type HelperView } from '@shared/helperAgents';
import { agentStore } from '../../../shared/agentStore';
import { StateBadge } from '../../../shared/theme/StateBadge';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { shortStatus } from '../../../shared/copy';
import { AgentFace } from '../AgentSticker';
import { useTick } from '../dashboard/Elapsed';
import { helperRunText, LeadRibbon } from '../helpers/HelperPanel';
import { HelperTranscriptView } from '../helpers/HelperTranscriptView';
import { useHelperTranscript } from '../helpers/useHelperTranscript';
import { useHelperFace } from '../helpers/helperNav';
import { useThrottledAgent } from './useChatAgents';

let lastAll: unknown = null;
let lastKey = '';

const TAB = '\t';
const NL = '\n';

function helperIndexSnapshot(): string {
  const all = agentStore.getSnapshot();
  if (all === lastAll) return lastKey;
  lastAll = all;
  const now = Date.now();
  lastKey = all
    .map((a) => {
      const total = helperViews(a, now).length;
      return total > 0 ? [a.config.id, a.subagents.length, total].join(TAB) : '';
    })
    .filter(Boolean)
    .join(NL);
  return lastKey;
}

// Which agents have helpers to show (running, or finished and not faded), and how many are running
// in all
export function useHelperIndex(): { leads: Set<string>; running: number } {
  const key = useSyncExternalStore(agentStore.subscribe, helperIndexSnapshot);
  return useMemo(() => {
    const leads = new Set<string>();
    let running = 0;
    for (const part of key === '' ? [] : key.split(NL)) {
      const [id, r] = part.split(TAB);
      if (id) leads.add(id);
      running += Number(r) || 0;
    }
    return { leads, running };
  }, [key]);
}

function useInView(
  ref: RefObject<HTMLElement | null>,
  root: RefObject<HTMLElement | null>,
): boolean {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const last = entries.at(-1);
        if (last) setVisible(last.isIntersecting);
      },
      { root: root.current, rootMargin: '80px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, root]);
  return visible;
}

function HelperCard({
  view,
  now,
  scrollRoot,
  onOpen,
}: {
  view: HelperView;
  now: number;
  scrollRoot: RefObject<HTMLElement | null>;
  onOpen: (id: string) => void;
}) {
  const box = useRef<HTMLLIElement>(null);
  const visible = useInView(box, scrollRoot);
  const running = view.row.state === 'running';
  const transcript = useHelperTranscript(view.leadId, view.helperId, {
    active: visible,
    intervalMs: running ? 3000 : 20_000,
  });
  const face = useHelperFace(view.key, view.helperId);
  const doing = running && view.label && view.label !== 'Thinking…' ? view.label : null;
  return (
    <li
      ref={box}
      className="helper-card"
      data-state={view.row.state}
      data-helper-key={view.key}
      data-testid="helper-tile"
      style={{ marginLeft: `${Math.min(view.row.depth, 3) * 12}px` }}
    >
      <button
        type="button"
        className="helper-card-head"
        onClick={() => onOpen(view.key)}
        {...tip(`${view.row.detail || view.name}. Open to see everything it did.`, {
          side: 'bottom',
        })}
      >
        <span className="avatar helper-card-avatar" aria-hidden="true">
          <AgentFace characterId={face} name={view.name} />
        </span>
        <span className="helper-card-title">
          <span className="helper-card-name">{view.name}</span>
          <span className="helper-card-sub">
            <StateBadge visual={view.visual} size="sm" />
            <span className="tile-state">{helperStateWord(view.row.state)}</span>
            {doing && <span className="tile-doing">{shortStatus(doing)}</span>}
          </span>
        </span>
        <span className="helper-card-meta">
          {view.row.model && <span>{view.row.model}</span>}
          <span>{helperRunText(view, now)}</span>
        </span>
      </button>
      {visible && (
        <HelperTranscriptView transcript={transcript} leadName={view.leadName} compact limit={4} />
      )}
    </li>
  );
}

export function HelperGroup({
  leadId,
  scrollRoot,
  collapsed,
  onFold,
  onOpen,
}: {
  leadId: string;
  scrollRoot: RefObject<HTMLElement | null>;
  collapsed: boolean;
  onFold: (leadId: string) => void;
  onOpen: (id: string) => void;
}) {
  const lead = useThrottledAgent(leadId, 500, false) ?? agentStore.getAgent(leadId) ?? null;
  const now = useTick();
  if (!lead) return null;
  const views = helperViews(lead, now);
  if (views.length === 0) return null;
  const running = views.filter((v) => v.row.state === 'running').length;
  const name = lead.config.name;
  return (
    <section
      className="chat-tile helper-group"
      data-testid="helper-group"
      data-lead={leadId}
      data-collapsed={collapsed ? 'true' : undefined}
      aria-label={`${name}’s helpers, read only`}
      style={{ '--accent': lead.config.color } as CSSProperties}
    >
      <header className="tile-head helper-group-head">
        <button
          type="button"
          className="ghost icon-button compact"
          aria-expanded={!collapsed}
          aria-label={collapsed ? `Show ${name}’s helpers` : `Fold ${name}’s helpers`}
          onClick={() => onFold(leadId)}
          data-testid="helper-group-fold"
          {...tip(collapsed ? 'Show the helpers' : 'Fold', { side: 'bottom' })}
        >
          <Icon icon={collapsed ? ChevronRight : ChevronDown} />
        </button>
        <div className="tile-title">
          <span className="tile-name">Helpers</span>
          <span className="tile-sub">
            <LeadRibbon view={{ leadName: name, leadColor: lead.config.color }} />
          </span>
        </div>
        <span className="helper-group-count" data-testid="helper-group-count">
          {running > 0 ? `${running} running` : `${views.length} finished`}
        </span>
      </header>
      {!collapsed && (
        <ul className="helper-cards" data-testid="helper-cards">
          {views.map((v) => (
            <HelperCard key={v.key} view={v} now={now} scrollRoot={scrollRoot} onOpen={onOpen} />
          ))}
        </ul>
      )}
      {!collapsed && (
        <p className="helper-group-note muted small">Read only. Helpers work for {name}.</p>
      )}
    </section>
  );
}
