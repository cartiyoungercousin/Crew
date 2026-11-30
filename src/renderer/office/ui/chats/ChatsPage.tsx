import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { Columns3, LayoutGrid } from 'lucide-react';
import { isProMode, rt } from '../../../shared/uiModeBoot';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { useCurrentRoomId, useRooms } from '../../../shared/roomStores';
import { EmptySpot } from '../EmptySpot';
import { openNewAgent } from '../newAgentState';
import { useScopeAll } from '../nav/projectScope';
import { ViewHeader } from '../nav/ViewHeader';
import type { ViewPageProps } from '../nav/views';
import { ChatTile } from './ChatTile';
import {
  CHATS_LAYOUTS,
  columnsFor,
  ctrlArrowMovesTiles,
  isMoveKey,
  neighbor,
  nextNeedingYou,
  orderTiles,
  roomOfEntry,
  tileAgents,
  type ChatsLayout,
} from './chatsModel';
import {
  dropTile,
  foldTile,
  forgetGone,
  pinTile,
  setLayout,
  shiftTile,
  useChatsPrefs,
} from './chatsStore';
import { useAgentIndex } from './useChatAgents';
import { HelperGroup, useHelperIndex } from './HelperGroup';

// the narrowest a tile is drawn in a grid; the strip draws them a little wider.
const TILE_MIN = 340;
const GRID_GAP = 12;
const ON_MAC = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform);
const MOD_KEY = ON_MAC ? 'Cmd' : 'Ctrl';
const ALT_KEY = ON_MAC ? 'Option' : 'Alt';

const LAYOUT_LABEL: Record<ChatsLayout, { label: string; hint: string }> = {
  row: { label: 'Row', hint: 'Every agent side by side; scroll sideways' },
  grid: { label: 'Grid', hint: 'Agents wrapped into a grid; scroll down' },
};

export const ChatsPage = memo(function ChatsPage({ onOpenChat }: ViewPageProps) {
  const index = useAgentIndex();
  const prefs = useChatsPrefs();
  const currentRoomId = useCurrentRoomId();
  const rooms = useRooms();
  const all = useScopeAll('chats');
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(1);
  // each lead's helpers sit next to its tile, read only; a group can be folded to its header
  const helperIndex = useHelperIndex();
  const [foldedHelpers, setFoldedHelpers] = useState<ReadonlySet<string>>(() => new Set());
  const foldHelpers = useCallback((leadId: string) => {
    setFoldedHelpers((before) => {
      const next = new Set(before);
      if (next.has(leadId)) next.delete(leadId);
      else next.add(leadId);
      return next;
    });
  }, []);

  // forget agents that are gone, from the saved arrangement
  const allIds = useMemo(() => index.map((e) => e.id).join('|'), [index]);
  useEffect(() => {
    forgetGone(allIds === '' ? [] : allIds.split('|'));
  }, [allIds]);

  const shown = useMemo(() => {
    const candidates = tileAgents(
      index.map((e) => ({ config: { id: e.id, roomId: roomOfEntry(e, rooms) } })),
      currentRoomId,
      all,
    ).map((a) => a.config.id);
    return orderTiles(candidates, prefs);
  }, [index, rooms, currentRoomId, all, prefs]);
  const needing = useMemo(
    () => new Set(index.filter((e) => e.needs && shown.includes(e.id)).map((e) => e.id)),
    [index, shown],
  );
  const pinned = useMemo(() => new Set(prefs.pinned), [prefs.pinned]);
  const folded = useMemo(() => new Set(prefs.collapsed), [prefs.collapsed]);

  // how many tiles fit across the grid (Ctrl+Up and Ctrl+Down jump a whole row)
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() =>
      setColumns(columnsFor(el.clientWidth, TILE_MIN, GRID_GAP)),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const focusTile = useCallback((id: string) => {
    const tile = scroller.current?.querySelector<HTMLElement>(`[data-tile="${CSS.escape(id)}"]`);
    if (!tile) return;
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    tile.scrollIntoView({
      inline: 'nearest',
      block: 'nearest',
      behavior: calm ? 'auto' : 'smooth',
    });
    const box = tile.querySelector<HTMLElement>('textarea');
    (box ?? tile).focus({ preventScroll: true });
    setFocusedId(id);
  }, []);

  const onKeyDown = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (e.defaultPrevented || e.nativeEvent.isComposing) return;
    const target = e.target instanceof HTMLElement ? e.target : null;
    // Alt+Shift+Left/Right
    const macText =
      /Mac/i.test(navigator.platform) &&
      (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement);
    if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && focusedId && !macText) {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        shiftTile(shown, focusedId, e.key === 'ArrowLeft' ? -1 : 1);
        window.requestAnimationFrame(() => focusTile(focusedId));
      }
      return;
    }
    // Ctrl+arrows: between tiles.
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && isMoveKey(e.key)) {
      const box =
        target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement
          ? {
              value: target.value,
              selectionStart: target.selectionStart ?? 0,
              selectionEnd: target.selectionEnd ?? 0,
            }
          : null;
      if (!ctrlArrowMovesTiles(e.key, box)) return;
      const next = neighbor(shown, focusedId, e.key, prefs.layout, columns);
      if (next) {
        e.preventDefault();
        focusTile(next);
      }
    }
  };

  const jumpToNeeding = () => {
    const next = nextNeedingYou(shown, focusedId, needing);
    if (next) focusTile(next);
  };

  const roomName = rooms.find((r) => r.id === currentRoomId)?.name ?? null;
  const project = all || currentRoomId === null ? rt('All rooms') : roomName;
  const count = shown.length;
  const helpersShown = shown.filter((id) => helperIndex.leads.has(id)).length > 0;
  const runningHelpers = helpersShown ? helperIndex.running : 0;

  return (
    <div className="chats-view" data-testid="chats">
      <main
        className="chats-page"
        aria-label="Chats"
        data-layout={prefs.layout}
        onKeyDown={onKeyDown}
      >
        <ViewHeader
          title="Chats"
          project={project}
          testId="chats-header"
          options={
            <div className="segmented" role="radiogroup" aria-label="Layout">
              {CHATS_LAYOUTS.map((id) => (
                <label key={id} {...tip(LAYOUT_LABEL[id].hint, { side: 'bottom' })}>
                  <input
                    type="radio"
                    name="chats-layout"
                    checked={prefs.layout === id}
                    onChange={() => setLayout(id)}
                    aria-label={LAYOUT_LABEL[id].label}
                  />
                  <span>
                    <Icon icon={id === 'row' ? Columns3 : LayoutGrid} />
                    {LAYOUT_LABEL[id].label}
                  </span>
                </label>
              ))}
            </div>
          }
          summary={
            count === 0 ? null : (
              <>
                {count} {count === 1 ? 'agent' : 'agents'}
                {runningHelpers > 0 && (
                  <span data-testid="chats-helpers">
                    {' · '}
                    {runningHelpers} {runningHelpers === 1 ? 'helper' : 'helpers'}
                  </span>
                )}
                {needing.size > 0 && (
                  <>
                    {' · '}
                    <button
                      type="button"
                      className="chats-needs"
                      onClick={jumpToNeeding}
                      data-testid="chats-needs"
                      {...tip('Go to the next chat that needs you', { side: 'bottom' })}
                    >
                      {needing.size} {needing.size === 1 ? 'needs' : 'need'} you
                    </button>
                  </>
                )}
              </>
            )
          }
        />

        <div className="chats-scroll" ref={scroller} data-layout={prefs.layout}>
          {shown.length === 0 ? (
            // the same shape as the Board's and the Dashboard's empty page: a title, one sentence,
            // the action
            <div className="chats-empty-state">
              {!isProMode() && <EmptySpot kind="chats" />}
              <h2 className="chats-empty-title">
                {all || index.length === 0 ? 'No agents yet' : `Nobody in this ${rt('room')} yet`}
              </h2>
              <p className="chats-empty">
                {all || index.length === 0
                  ? 'Hire one and its chat appears here.'
                  : `Hire one here, or choose "${rt('All rooms')}" in the project bar to see every agent.`}
              </p>
              <button type="button" onClick={openNewAgent}>
                Hire an agent
              </button>
            </div>
          ) : (
            shown.flatMap((id) => [
              <ChatTile
                key={id}
                agentId={id}
                scrollRoot={scroller}
                pinned={pinned.has(id)}
                collapsed={folded.has(id)}
                focused={focusedId === id}
                onFocusTile={setFocusedId}
                onPin={pinTile}
                onFold={foldTile}
                onOpen={onOpenChat}
                onDropTile={(dragged, target, after) => dropTile(shown, dragged, target, after)}
              />,
              ...(helperIndex.leads.has(id)
                ? [
                    <HelperGroup
                      key={`helpers:${id}`}
                      leadId={id}
                      scrollRoot={scroller}
                      collapsed={foldedHelpers.has(id)}
                      onFold={foldHelpers}
                      onOpen={onOpenChat}
                    />,
                  ]
                : []),
            ])
          )}
        </div>
        {/* (no keys to teach while there is no chat to move between) */}
        {shown.length > 0 && (
          <p className="chats-hint" aria-hidden="true">
            <span>
              <kbd>{MOD_KEY}</kbd> <kbd>Arrows</kbd> move between chats
            </span>
            <span>
              <kbd>{ALT_KEY}</kbd> <kbd>Shift</kbd> <kbd>Arrows</kbd> move this one
            </span>
            <span>Drop files on a chat to attach them</span>
          </p>
        )}
      </main>
    </div>
  );
});
