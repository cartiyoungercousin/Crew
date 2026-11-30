import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ArrowRight, X } from 'lucide-react';
import { TERMINAL_HANDOFF_STATUSES, type Handoff } from '@shared/handoff';
import { Icon } from '../../shared/theme/Icon';
import { StateBadge } from '../../shared/theme/StateBadge';
import { tip } from '../../shared/theme/TooltipHost';
import { cssDuration } from '../../shared/theme/theme';
import { useAgents } from '../../shared/useAgents';
import { useHandoffs } from '../../shared/useHandoffs';
import { ErrorNote } from './ErrorNote';
import { errorMessage } from './format';

const FAILURE_VISIBLE_MS = 60_000;

const STATUS_TEXT: Record<Handoff['status'], string> = {
  carrying: 'on its way',
  queued: 'waiting in the tray',
  started: 'started',
  delivered: 'delivered',
  cancelled: 'cancelled',
  failed: 'didn’t make it',
};

function useLeaving(items: readonly Handoff[]): { item: Handoff; leaving: boolean }[] {
  const [gone, setGone] = useState<Handoff[]>([]);
  const previous = useRef<Handoff[]>([]);
  useEffect(() => {
    const now = new Set(items.map((i) => i.id));
    const left = previous.current.filter((p) => !now.has(p.id));
    previous.current = [...items];
    if (left.length === 0) return;
    setGone((g) => [...g.filter((x) => !left.some((l) => l.id === x.id)), ...left]);
    const timer = window.setTimeout(
      () => setGone((g) => g.filter((x) => !left.some((l) => l.id === x.id))),
      cssDuration('--dur-base') + 20,
    );
    return () => window.clearTimeout(timer);
  }, [items]);
  const live = new Set(items.map((i) => i.id));
  return [
    ...items.map((item) => ({ item, leaving: false })),
    ...gone.filter((g) => !live.has(g.id)).map((item) => ({ item, leaving: true })),
  ];
}

export function HandoffStatusList() {
  const handoffs = useHandoffs();
  const agents = useAgents();
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  // The clock for "recent failure", refreshed now and then.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, []);

  const nameOf = (id: string) => agents.find((a) => a.config.id === id)?.config.name ?? 'Someone';
  const visible = handoffs.filter((h) => {
    if (!TERMINAL_HANDOFF_STATUSES.includes(h.status)) return true;
    return h.status === 'failed' && !dismissed.has(h.id) && now - h.createdAt < FAILURE_VISIBLE_MS;
  });
  const rows = useLeaving(visible);
  if (rows.length === 0 && !error) return null;

  const cancel = async (id: string) => {
    setError(null);
    try {
      const result = await window.crew.cancelHandoff(id);
      if (!result.ok) setError(result.error);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <div className="handoff-list" role="status" aria-label="Handoffs">
      {rows.map(({ item: h, leaving }) => (
        <div
          key={h.id}
          className="handoff-item"
          data-status={h.status}
          data-kind={h.kind}
          data-leaving={leaving || undefined}
          style={{ '--accent': h.color } as CSSProperties}
        >
          <StateBadge visual={h.status === 'failed' ? 'error' : 'working'} />
          <span className="handoff-item-text">
            <strong>{nameOf(h.from)}</strong>
            <Icon icon={ArrowRight} />
            <strong>{nameOf(h.to)}</strong>
            <span className="muted">
              {' '}
              {h.kind === 'file' ? `delivering ${h.title}` : h.title} · {STATUS_TEXT[h.status]}
            </span>
          </span>
          {h.kind === 'owner' && (h.status === 'carrying' || h.status === 'queued') && (
            <button type="button" className="secondary compact" onClick={() => void cancel(h.id)}>
              Cancel
            </button>
          )}
          {h.status === 'failed' && (
            <button
              type="button"
              className="ghost compact icon-button"
              aria-label="Dismiss"
              {...tip('Dismiss')}
              onClick={() => setDismissed(new Set(dismissed).add(h.id))}
            >
              <Icon icon={X} />
            </button>
          )}
        </div>
      ))}
      {error && <ErrorNote error={error} />}
    </div>
  );
}
