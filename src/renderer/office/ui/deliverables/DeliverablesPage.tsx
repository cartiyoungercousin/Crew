import {
  memo,
  useEffect,
  useMemo,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { LayoutGrid, List, Search, X } from 'lucide-react';
import {
  DATE_LABEL,
  DATE_RANGES,
  facetsOf,
  filterDeliverables,
  groupByDay,
  isFiltered,
  sortDeliverables,
  type DateRange,
} from '@shared/deliverables/filters';
import { KIND_LABEL, type DeliverableItem, type DeliverableKind } from '@shared/deliverables/types';
import { isOverdue } from '@shared/deliverableRequests/model';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { useAgents } from '../../../shared/useAgents';
import { useCurrentRoomId, useRooms } from '../../../shared/roomStores';
import { useDeliverables, useUnseenDeliverables } from '../../../shared/deliverablesStore';
import { useDeliverableRequests } from '../../../shared/deliverableRequestsStore';
import { rt } from '../../../shared/uiModeBoot';
import { useResolvedScheme } from '../dashboard/modules/scheme';
import { useScheme } from '../dashboard/modules/modulesPrefs';
import { useScopeAll } from '../nav/projectScope';
import { ViewHeader } from '../nav/ViewHeader';
import type { ViewPageProps } from '../nav/views';
import { Select } from '../Select';
import { useNow } from '../screens/useNow';
import { RequestButton, RequestDialogHost, RequestsSection } from '../deliverableRequests';
import { openRequestDialog } from '../deliverableRequests';
import { AddFileMenu } from './AddFileMenu';
import { DeliverableCard, DeliverableRow } from './DeliverableCard';
import {
  clearDeliverablesQuery,
  getDeliverablesUi,
  selectDeliverable,
  setDeliverablesLayout,
  setDeliverablesSection,
  setDeliverablesQuery,
  useDeliverablesUi,
} from './deliverablesState';
import { KIND_ICON } from './kindIcons';
import { Viewer } from './Viewer';

function onCollectionKey(event: ReactKeyboardEvent<HTMLElement>): void {
  const keys = ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'];
  if (!keys.includes(event.key)) return;
  const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-dv-item]')];
  const at = items.indexOf(document.activeElement as HTMLButtonElement);
  if (at < 0 || items.length === 0) return;
  let next = at;
  const grid = event.currentTarget.dataset.layout === 'gallery';
  if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = items.length - 1;
  else if (event.key === 'ArrowLeft') next = at - 1;
  else if (event.key === 'ArrowRight') next = at + 1;
  else {
    // up and down move a row in a grid: the next tile that sits lower or higher
    const here = items[at]!.getBoundingClientRect();
    const dir = event.key === 'ArrowDown' ? 1 : -1;
    if (!grid) next = at + dir;
    else {
      let best: number | null = null;
      let bestDistance = Number.POSITIVE_INFINITY;
      items.forEach((el, i) => {
        const box = el.getBoundingClientRect();
        const dy = (box.top - here.top) * dir;
        if (dy < 4) return;
        const distance = dy * 4 + Math.abs(box.left - here.left);
        if (distance < bestDistance) {
          best = i;
          bestDistance = distance;
        }
      });
      if (best !== null) next = best;
    }
  }
  const target = items[Math.max(0, Math.min(items.length - 1, next))];
  if (target && target !== items[at]) {
    event.preventDefault();
    target.focus();
  }
}

// The small badge on the Deliverables entry of the view switcher: how many items are new.
export function DeliverablesBadge() {
  const unseen = useUnseenDeliverables();
  if (unseen === 0) return null;
  return (
    <span className="dv-switch-badge" aria-label={`${unseen} new`} data-testid="dv-switch-badge">
      {unseen > 99 ? '99+' : unseen}
    </span>
  );
}

export const DeliverablesPage = memo(function DeliverablesPage({ onOpenChat }: ViewPageProps) {
  const ui = useDeliverablesUi();
  const { items } = useDeliverables();
  const unseen = useUnseenDeliverables();
  const agents = useAgents();
  const rooms = useRooms();
  const roomId = useCurrentRoomId();
  const all = useScopeAll('deliverables');
  const scheme = useResolvedScheme(useScheme());
  const now = useNow(60_000);
  const facets = useMemo(() => facetsOf(items), [items]);

  // the project bar says which project the page shows (or all of them); the page's own filters
  // narrow within it
  const scoped = useMemo(
    () => (all || roomId === null ? items : items.filter((i) => i.roomId === roomId)),
    [items, all, roomId],
  );
  const query = useMemo(() => ({ ...ui.query, roomId: null }), [ui.query]);
  const shown = useMemo(
    () => sortDeliverables(filterDeliverables(scoped, query, now), true),
    [scoped, query, now],
  );
  const groups = useMemo(() => {
    const pinned = shown.filter((i) => i.pinned);
    const rest = shown.filter((i) => !i.pinned);
    return [
      ...(pinned.length > 0 ? [{ label: 'Pinned', items: pinned }] : []),
      ...groupByDay(rest, now),
    ];
  }, [shown, now]);
  const colorOf = useMemo(() => {
    const map = new Map(agents.map((a) => [a.config.id, a.config.color]));
    return (id: string): string | undefined => map.get(id);
  }, [agents]);

  const selected =
    ui.selectedId === null ? null : (items.find((i) => i.id === ui.selectedId) ?? null);
  const hiddenCount = scoped.filter((i) => i.hidden).length;
  const filtered = isFiltered(query);
  const split = selected !== null;
  const layout = split ? 'list' : ui.layout;
  const q = ui.query;
  const shownScoped = scoped.filter((i) => !i.hidden);
  const kindCount = (kind: DeliverableKind): number =>
    facetsOf(scoped).kinds.find((k) => k.id === kind)?.count ?? 0;
  const roomName = rooms.find((r) => r.id === roomId)?.name ?? null;
  const project = all || roomId === null ? rt('All rooms') : roomName;

  // Escape puts away the open item first (and it is not also "Back"
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (
        document.querySelector(
          '.modal-backdrop, .palette-backdrop, [role="menu"], .popover, .dv-pop',
        )
      )
        return;
      const el = document.activeElement;
      if (
        el instanceof HTMLElement &&
        el.matches('input[type="search"], input[type="text"], textarea, select')
      ) {
        el.blur();
        e.preventDefault();
        return;
      }
      if (getDeliverablesUi().selectedId !== null) {
        selectDeliverable(null);
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const empty = items.length === 0;
  const inItems = ui.section === 'items';
  const requests = useDeliverableRequests();
  const scopedRequests = useMemo(
    () => (all || roomId === null ? requests : requests.filter((r) => r.roomId === roomId)),
    [requests, all, roomId],
  );
  const openRequests = scopedRequests.filter((r) => r.status === 'open').length;
  const lateRequests = scopedRequests.filter((r) => isOverdue(r, now)).length;
  const showFilters = !empty || scopedRequests.length > 0;
  const showItemFilters = !empty && inItems;

  return (
    <div className="dv-page" data-testid="dv-panel" data-scheme={scheme}>
      <main className="dv-page-main" aria-label="Deliverables">
        <ViewHeader
          title="Deliverables"
          project={project}
          options={
            <div className="segmented dv-layout" role="radiogroup" aria-label="Layout">
              {(
                [
                  ['gallery', 'Gallery', LayoutGrid],
                  ['list', 'List', List],
                ] as const
              ).map(([id, label, glyph]) => (
                <label key={id} {...tip(label, { side: 'bottom' })}>
                  <input
                    type="radio"
                    name="dv-layout"
                    checked={ui.layout === id}
                    onChange={() => setDeliverablesLayout(id)}
                    aria-label={label}
                  />
                  <span>
                    <Icon icon={glyph} />
                    {label}
                  </span>
                </label>
              ))}
            </div>
          }
          filters={
            !showFilters ? null : (
              <>
                {showItemFilters && (
                  <>
                    <label className="dv-search">
                      <Icon icon={Search} />
                      <input
                        type="search"
                        value={q.text ?? ''}
                        placeholder="Search titles, agents, the first lines"
                        aria-label="Search deliverables"
                        onChange={(e) => setDeliverablesQuery({ text: e.target.value })}
                      />
                      {(q.text ?? '') !== '' && (
                        <button
                          type="button"
                          className="ghost icon-button compact"
                          aria-label="Clear the search"
                          onClick={() => setDeliverablesQuery({ text: '' })}
                        >
                          <Icon icon={X} />
                        </button>
                      )}
                    </label>
                    <Select
                      value={q.agentId ?? ''}
                      aria-label="Agent"
                      onChange={(e) => setDeliverablesQuery({ agentId: e.target.value || null })}
                    >
                      <option value="">All agents</option>
                      {facets.agents.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.label}
                        </option>
                      ))}
                      {q.agentId && !facets.agents.some((a) => a.id === q.agentId) && (
                        <option value={q.agentId}>This agent</option>
                      )}
                    </Select>
                    <Select
                      value={q.range ?? 'all'}
                      aria-label="When"
                      onChange={(e) => setDeliverablesQuery({ range: e.target.value as DateRange })}
                    >
                      {DATE_RANGES.map((r) => (
                        <option key={r} value={r}>
                          {DATE_LABEL[r]}
                        </option>
                      ))}
                    </Select>
                    <label className="dv-check dv-toggle">
                      <input
                        type="checkbox"
                        checked={q.unseenOnly === true}
                        onChange={(e) => setDeliverablesQuery({ unseenOnly: e.target.checked })}
                      />
                      New
                    </label>
                    <label className="dv-check dv-toggle">
                      <input
                        type="checkbox"
                        checked={q.pinnedOnly === true}
                        onChange={(e) => setDeliverablesQuery({ pinnedOnly: e.target.checked })}
                      />
                      Pinned
                    </label>
                    {hiddenCount > 0 && (
                      <label className="dv-check dv-toggle">
                        <input
                          type="checkbox"
                          checked={q.showHidden === true}
                          onChange={(e) => setDeliverablesQuery({ showHidden: e.target.checked })}
                        />
                        Hidden ({hiddenCount})
                      </label>
                    )}
                    {filtered && (
                      <button
                        type="button"
                        className="ghost compact"
                        onClick={clearDeliverablesQuery}
                      >
                        Clear
                      </button>
                    )}
                  </>
                )}
                <div className="dv-chips" role="group" aria-label="Kind">
                  <button
                    type="button"
                    className="dv-kind-chip"
                    data-on={inItems && (q.kind ?? 'all') === 'all' ? 'true' : undefined}
                    aria-pressed={inItems && (q.kind ?? 'all') === 'all'}
                    onClick={() => setDeliverablesQuery({ kind: 'all' })}
                  >
                    All <span className="dv-kind-n">{shownScoped.length}</span>
                  </button>
                  {(Object.keys(KIND_LABEL) as DeliverableKind[]).map((kind) => {
                    const n = kindCount(kind);
                    if (n === 0 && q.kind !== kind) return null;
                    return (
                      <button
                        key={kind}
                        type="button"
                        className="dv-kind-chip"
                        data-on={inItems && q.kind === kind ? 'true' : undefined}
                        aria-pressed={inItems && q.kind === kind}
                        onClick={() =>
                          setDeliverablesQuery({ kind: inItems && q.kind === kind ? 'all' : kind })
                        }
                      >
                        {KIND_LABEL[kind]} <span className="dv-kind-n">{n}</span>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    className="dv-kind-chip dr-chip"
                    data-on={!inItems ? 'true' : undefined}
                    aria-pressed={!inItems}
                    data-testid="dr-chip"
                    onClick={() => setDeliverablesSection(inItems ? 'requested' : 'items')}
                  >
                    Requested <span className="dv-kind-n">{openRequests}</span>
                    {lateRequests > 0 && (
                      <span className="dr-late" role="img" aria-label={`${lateRequests} overdue`} />
                    )}
                  </button>
                  <span
                    className="dv-count"
                    role="status"
                    aria-live="polite"
                    data-testid="dv-unseen"
                  >
                    {unseen > 0
                      ? `${unseen} new`
                      : `${shownScoped.length} deliverable${shownScoped.length === 1 ? '' : 's'}`}
                  </span>
                </div>
              </>
            )
          }
          actions={
            <>
              <RequestButton />
              <AddFileMenu now={now} />
            </>
          }
          testId="dv-header"
        />

        <div className="dv-main" data-split={split ? 'true' : undefined}>
          <div
            className="dv-collection"
            data-layout={layout}
            onKeyDown={onCollectionKey}
            data-nav-scroll
          >
            {!inItems && (
              <RequestsSection
                requests={scopedRequests}
                items={items}
                agents={agents}
                now={now}
                colorOf={colorOf}
              />
            )}
            {inItems && empty && <EmptyState />}
            {inItems && !empty && shown.length === 0 && (
              <div className="dv-empty" role="status">
                <p className="dv-empty-title">Nothing matches</p>
                <p className="dv-empty-body">
                  {filtered
                    ? 'Try fewer filters, or a different search.'
                    : !all && roomId !== null
                      ? `Nothing was made in ${project ?? 'this project'} yet. Choose All projects in the bar above to look everywhere.`
                      : 'Everything here is hidden. Turn on Hidden to see it.'}
                </p>
                {filtered && (
                  <button
                    type="button"
                    className="secondary compact"
                    onClick={clearDeliverablesQuery}
                  >
                    Clear filters
                  </button>
                )}
              </div>
            )}
            {inItems &&
              groups.map((group) => (
                <section key={group.label} className="dv-group" aria-label={group.label}>
                  <h3 className="dv-group-label">{group.label}</h3>
                  <ul className="dv-list" data-layout={layout}>
                    {group.items.map((item: DeliverableItem) =>
                      layout === 'gallery' ? (
                        <DeliverableCard
                          key={item.id}
                          item={item}
                          selected={item.id === ui.selectedId}
                          now={now}
                          color={colorOf(item.agentId)}
                          onSelect={selectDeliverable}
                        />
                      ) : (
                        <DeliverableRow
                          key={item.id}
                          item={item}
                          selected={item.id === ui.selectedId}
                          now={now}
                          color={colorOf(item.agentId)}
                          onSelect={selectDeliverable}
                        />
                      ),
                    )}
                  </ul>
                </section>
              ))}
          </div>
          {inItems && selected && (
            <Viewer
              key={`${selected.id}:${selected.updatedAt}`}
              item={selected}
              now={now}
              onOpenChat={onOpenChat}
              onClose={() => selectDeliverable(null)}
            />
          )}
        </div>
      </main>
      <RequestDialogHost />
    </div>
  );
});

const SPECIMENS = [
  { kind: 'report', label: 'Reports' },
  { kind: 'image', label: 'Pictures' },
  { kind: 'document', label: 'PDFs' },
  { kind: 'data', label: 'Tables' },
  { kind: 'video', label: 'Video' },
] as const;

function EmptyState() {
  return (
    <div className="dv-empty" role="status" data-testid="dv-empty">
      <div className="dv-empty-stack" aria-hidden="true">
        {SPECIMENS.map(({ kind, label }, i) => (
          <span key={kind} className="dv-specimen" style={{ '--i': i } as CSSProperties}>
            <Icon icon={KIND_ICON[kind]} size="lg" />
            <span>{label}</span>
          </span>
        ))}
      </div>
      <p className="dv-empty-title">Nothing delivered yet</p>
      <p className="dv-empty-body">
        When an agent writes a report, makes a picture or a video, or saves a PDF or a table, it
        shows up here, with who made it and when. A long answer to a request for a summary is kept
        as a report too.
      </p>
      <ul className="dv-empty-rules">
        <li>Pictures, video, sound and PDFs are picked up wherever they are made.</li>
        <li>Documents and tables are picked up when they are new, or named like a report.</li>
        <li>Source code is never counted. Anything else can be added with Add a file.</li>
      </ul>
      <button type="button" className="secondary compact" onClick={openRequestDialog}>
        Or ask an agent for something specific
      </button>
    </div>
  );
}
