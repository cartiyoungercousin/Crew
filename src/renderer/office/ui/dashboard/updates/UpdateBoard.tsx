import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import {
  LINE_H,
  filterUpdates,
  groupUpdates,
  isFiltered,
  layoutBoard,
  keepPosition,
  lineItems,
  visibleItems,
  UPDATE_LINE_CAP,
  type BoardLayout,
  type UpdateLine,
} from '@shared/updateBoard';
import { useRooms } from '../../../../shared/roomStores';
import { openScreen } from '../../screens/screenState';
import { openRunView } from '../../runview';
import {
  getBoardUi,
  rememberScroll,
  setActiveKey,
  setOpened,
  toggleOpened,
  useBoardUi,
} from './boardState';
import { UpdateFilters } from './UpdateFilters';
import { UpdateRow } from './UpdateRow';
import { useLocalDay } from '../../../../shared/localDay';
import { useBoardData } from './useBoardData';

interface Props {
  onOpenChat: (agentId: string) => void;
  // "184k today" by group id, for the group headers.
  groupTokens: ReadonlyMap<string, string>;
  scopeRoomId?: string | null;
}

const SCROLL_STEP = 120;
const OVERSCAN = 280;
// how long a new or changed line keeps its small highlight.
const FRESH_MS = 1600;

const EMPTY: ReadonlySet<string> = new Set();

const rowId = (key: string): string => `upd-${key.replace(/[^\w-]/g, '_')}`;

export function UpdateBoard({ onOpenChat, groupTokens, scopeRoomId = null }: Props) {
  const ui = useBoardUi();
  const everything = useBoardData();
  const allLines = everything.lines;
  const scopedLines = useMemo(
    () => (scopeRoomId === null ? allLines : allLines.filter((l) => l.groupId === scopeRoomId)),
    [allLines, scopeRoomId],
  );
  const data = { ...everything, lines: scopedLines };
  const rooms = useRooms();
  const today = useLocalDay();

  const filtered = useMemo(() => filterUpdates(data.lines, ui.filter), [data.lines, ui.filter]);
  const groups = useMemo(() => groupUpdates(filtered, rooms), [filtered, rooms]);
  const layout = useMemo(() => layoutBoard(groups, ui.opened), [groups, ui.opened]);
  const lines = useMemo(() => lineItems(layout), [layout]);
  const capped = data.lines.filter((l) => l.kind !== 'needs').length >= UPDATE_LINE_CAP;

  // ---- which lines are new or changed since the last render
  const [seen, setSeen] = useState({ lines: data.lines, loaded: data.loaded });
  const [fresh, setFresh] = useState<ReadonlySet<string>>(EMPTY);
  if (seen.lines !== data.lines || seen.loaded !== data.loaded) {
    setSeen({ lines: data.lines, loaded: data.loaded });
    if (seen.loaded && data.loaded) {
      const before = new Map(seen.lines.map((l) => [l.key, l.kind]));
      const added = data.lines.filter((l) => before.get(l.key) !== l.kind).map((l) => l.key);
      if (added.length > 0) setFresh(new Set([...fresh, ...added]));
    }
  }
  useEffect(() => {
    if (fresh.size === 0) return;
    const timer = window.setTimeout(() => setFresh(EMPTY), FRESH_MS);
    return () => window.clearTimeout(timer);
  }, [fresh]);

  // ---- the window onto the list
  const viewport = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(520);
  const [top, setTop] = useState(ui.scrollTop);
  const scrolled = useRef(ui.scrollTop);
  const previous = useRef<BoardLayout | null>(null);

  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    setHeight(el.clientHeight);
    const watch = new ResizeObserver(() => setHeight(el.clientHeight));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const shown = visibleItems(layout, top, height, OVERSCAN);

  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = layout;
    const el = viewport.current;
    if (!el || before === null || before === layout) return;
    const wanted = keepPosition(before, layout, scrolled.current);
    if (Math.abs(wanted - scrolled.current) <= 0.5) return;
    el.setAttribute('data-glide', 'off');
    el.scrollTop = wanted;
    scrolled.current = wanted;
    rememberScroll(wanted);
    setTop(Math.floor(wanted / SCROLL_STEP) * SCROLL_STEP);
    requestAnimationFrame(() => requestAnimationFrame(() => el.setAttribute('data-glide', 'on')));
  }, [layout]);

  // a restored list goes where it was
  useLayoutEffect(() => {
    if (viewport.current) viewport.current.scrollTop = ui.scrollTop;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount
  }, []);

  // a new filter starts at the top
  const filterKey = JSON.stringify([
    ui.filter.agentId,
    ui.filter.groupId,
    [...(ui.filter.kinds ?? [])],
    ui.filter.text,
  ]);
  const firstFilter = useRef(true);
  useEffect(() => {
    if (firstFilter.current) {
      firstFilter.current = false;
      return;
    }
    const el = viewport.current;
    if (el) el.scrollTop = 0;
    scrolled.current = 0;
    rememberScroll(0);
    setTop(0);
  }, [filterKey]);

  const onScroll = useCallback(() => {
    const el = viewport.current;
    if (!el) return;
    scrolled.current = el.scrollTop;
    rememberScroll(el.scrollTop);
    const step = Math.floor(el.scrollTop / SCROLL_STEP) * SCROLL_STEP;
    setTop((was) => (was === step ? was : step));
  }, []);

  // ---- opening a line
  const activate = useCallback(
    (line: UpdateLine) => {
      setActiveKey(line.key);
      const t = line.target;
      if (t.kind === 'run') openRunView({ agentId: t.agentId, turnId: t.turnId });
      else if (t.kind === 'review') openScreen('reviews', { reviewId: t.reviewId });
      else onOpenChat(t.agentId);
    },
    [onOpenChat],
  );

  // ---- the keyboard
  const reveal = useCallback(
    (key: string) => {
      const el = viewport.current;
      const item = layout.items.find((i) => i.key === key);
      if (!el || !item) return;
      const pad = LINE_H;
      if (item.y - pad < el.scrollTop) el.scrollTop = Math.max(0, item.y - pad);
      else if (item.y + item.h > el.scrollTop + el.clientHeight)
        el.scrollTop = item.y + item.h - el.clientHeight;
    },
    [layout],
  );

  const move = useCallback(
    (to: number) => {
      const target = lines[Math.max(0, Math.min(lines.length - 1, to))];
      if (!target) return;
      setActiveKey(target.key);
      reveal(target.key);
    },
    [lines, reveal],
  );

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = lines.findIndex((l) => l.key === ui.activeKey);
    const page = Math.max(3, Math.floor(height / LINE_H) - 2);
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        move(at < 0 ? 0 : at + 1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        move(at < 0 ? 0 : at - 1);
        break;
      case 'PageDown':
        e.preventDefault();
        move(at < 0 ? page : at + page);
        break;
      case 'PageUp':
        e.preventDefault();
        move(at < 0 ? 0 : at - page);
        break;
      case 'Home':
        e.preventDefault();
        move(0);
        break;
      case 'End':
        e.preventDefault();
        move(lines.length - 1);
        break;
      case 'Enter': {
        const line = lines[at]?.line;
        if (line) {
          e.preventDefault();
          activate(line);
        }
        break;
      }
      case 'ArrowRight':
      case ' ': {
        const line = lines[at]?.line;
        if (line) {
          e.preventDefault();
          if (e.key === ' ') toggleOpened(line.key);
          else setOpened(line.key, true);
        }
        break;
      }
      case '/':
        e.preventDefault();
        document.querySelector<HTMLInputElement>('.upd-search input')?.focus();
        break;
      case 'ArrowLeft':
      case 'Escape': {
        const line = lines[at]?.line;
        if (line && getBoardUi().opened.has(line.key)) {
          e.preventDefault();
          setOpened(line.key, false);
        }
        break;
      }
      default:
        break;
    }
  };

  const onFocus = () => {
    if (ui.activeKey === null || !lines.some((l) => l.key === ui.activeKey)) {
      const first = lines[0];
      if (first) setActiveKey(first.key);
    }
  };

  const activeLive = lines.some((l) => l.key === ui.activeKey) ? ui.activeKey : null;
  const filteredOn = isFiltered(ui.filter);
  const empty = data.loaded && data.lines.length === 0;
  const noMatch = data.loaded && data.lines.length > 0 && lines.length === 0;
  const total = data.lines.length;

  return (
    <section className="upd" aria-label="Updates">
      <UpdateFilters
        data={data}
        filter={ui.filter}
        shown={filtered.length}
        total={total}
        filteredOn={filteredOn}
      />
      {/* the scroller is always there (its size is watched from the start); the messages live inside it */}
      <div
        ref={viewport}
        className="upd-viewport"
        role="listbox"
        tabIndex={0}
        aria-label="Updates, newest first"
        aria-activedescendant={activeLive ? rowId(activeLive) : undefined}
        data-glide="on"
        onScroll={onScroll}
        onKeyDown={onKeyDown}
        onFocus={onFocus}
      >
        <div className="upd-canvas" style={{ height: layout.height }}>
          {shown.map((item) =>
            item.type === 'header' ? (
              <div
                key={item.key}
                role="presentation"
                className="upd-item upd-head"
                data-kind={item.group.kind}
                style={{ transform: `translateY(${item.y}px)`, height: item.h }}
              >
                <h3>{item.group.name}</h3>
                <span className="upd-head-note">
                  {item.group.kind === 'needs'
                    ? 'waiting for you'
                    : `${item.group.lines.length} ${item.group.lines.length === 1 ? 'update' : 'updates'}`}
                </span>
                {groupTokens.get(item.group.id) && (
                  <span className="upd-head-tokens">{groupTokens.get(item.group.id)}</span>
                )}
              </div>
            ) : (
              <UpdateRow
                key={item.key}
                id={rowId(item.key)}
                today={today}
                line={item.line}
                y={item.y}
                h={item.h}
                open={item.open}
                active={item.key === activeLive}
                fresh={fresh.has(item.key)}
                onActivate={activate}
                onToggle={toggleOpened}
              />
            ),
          )}
        </div>
        {!data.loaded && (
          // a few rows in the log's own shape (mark, name, line, time) while it is read, rather
          // than a sentence
          <div className="upd-skeleton" role="status">
            <span className="sr-only">Loading updates…</span>
            {[1, 2, 3, 4].map((w) => (
              <span key={w} className="upd-skeleton-row" aria-hidden="true">
                <span className="skeleton upd-skeleton-mark" />
                <span className="skeleton upd-skeleton-name" />
                <span className="skeleton upd-skeleton-line" />
                <span className="skeleton upd-skeleton-time" />
              </span>
            ))}
          </div>
        )}
        {empty && (
          <p className="dash-quiet upd-empty">
            Nothing has happened yet. A line appears here when an agent starts or finishes a turn,
            or asks for you.
          </p>
        )}
        {noMatch && (
          <p className="dash-quiet upd-nomatch">
            No update matches. Try fewer words or clear the filters.
          </p>
        )}
      </div>
      {capped && !filteredOn && (
        <p className="upd-foot">
          Showing the newest {UPDATE_LINE_CAP} updates. Older turns are in the run history.
        </p>
      )}
    </section>
  );
}
