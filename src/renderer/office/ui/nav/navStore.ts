import { useSyncExternalStore } from 'react';
import {
  EMPTY_HISTORY,
  backText,
  backTarget,
  forwardTarget,
  goBack,
  goForward,
  placeLabel,
  updateCurrent,
  visit,
  type NavHistory,
  type NavPlace,
} from '@shared/navHistory';
import { VIEW_DEFS, isViewId, type ViewId } from '@shared/views';
import { settingsStore } from '../../../shared/settingsStore';
import {
  getCurrentRoomId,
  roomStore,
  setCurrentRoomId,
  subscribeCurrentRoom,
} from '../../../shared/roomStores';
import { isProMode } from '../../../shared/uiModeBoot';
import {
  subscribeBroadcast,
  getBroadcastState,
  openBroadcast,
  closeBroadcast,
} from '../broadcastState';
import { getBoardUi, setDashTab, subscribeBoardUi } from '../dashboard/updates/boardState';
import { getModulesPrefs, setDashView } from '../dashboard/modules/modulesPrefs';
import { getView, setMonitorView } from '../dashboard/monitorView';
import {
  getRunViewState,
  openRunHistory,
  openRunView,
  closeRunView,
  subscribeRunView,
} from '../runview/runViewState';
import { turnOfRef } from '../runview/chatJump';
import {
  closeScreen,
  getScreenState,
  openScreen,
  subscribeScreen,
  type ScreenId,
} from '../screens/screenState';
import {
  closeSessions,
  getSessionsOpen,
  openSessions,
  subscribeSessions,
} from '../sessions/sessionsState';
import { closeBoard, getBoardState, openBoard, subscribeBoardState } from '../workflowBoardState';
import {
  closeWorkflowPanel,
  getWorkflowPanel,
  openWorkflowPanel,
  subscribeWorkflowPanel,
} from '../workflowPanelState';
import { getScopeAll, setScopeAll } from './projectScope';
import {
  closeSettingsPanel,
  getSettingsPanel,
  openSettingsPanel,
  subscribeSettingsPanel,
} from './settingsPanel';

interface PanelSource {
  // The kind this source owns (the part of a ref before "|").
  kind: string;
  read(): string | null;
  apply(ref: string | null): void;
  subscribe(listener: () => void): () => void;
}

const detailOf = (ref: string): string => {
  const at = ref.indexOf('|');
  return at < 0 ? '' : ref.slice(at + 1);
};

const SCREEN_IDS: readonly ScreenId[] = [
  'reviews',
  'inbox',
  'testOutput',
  'rooms',
  'notes',
  'wallet',
  'roomStyle',
];

const SOURCES: readonly PanelSource[] = [
  {
    kind: 'screen',
    read: () => {
      const s = getScreenState();
      return s.open ? `screen:${s.open}${s.reviewId ? `|${s.reviewId}` : ''}` : null;
    },
    apply: (ref) => {
      if (ref === null) return closeScreen();
      const kind = ref.split('|')[0]!.slice('screen:'.length) as ScreenId;
      if (!SCREEN_IDS.includes(kind)) return;
      const reviewId = detailOf(ref);
      openScreen(kind, reviewId ? { reviewId } : {});
    },
    subscribe: subscribeScreen,
  },
  {
    kind: 'runs',
    read: () => {
      const s = getRunViewState();
      return s.open ? `runs|${s.mode}:${s.agentId ?? ''}:${s.turnId ?? ''}` : null;
    },
    apply: (ref) => {
      if (ref === null) return closeRunView();
      const detail = detailOf(ref);
      const [mode, agentId] = detail.split(':');
      const turnId = agentId ? turnOfRef(detail, agentId) : null; // (a terminal session's turn id holds a colon)
      if (mode === 'run' && agentId) openRunView(turnId ? { agentId, turnId } : { agentId });
      else openRunHistory();
    },
    subscribe: subscribeRunView,
  },
  {
    kind: 'workflows',
    read: () => (getWorkflowPanel().open ? 'workflows' : null),
    apply: (ref) => (ref === null ? closeWorkflowPanel() : openWorkflowPanel()),
    subscribe: subscribeWorkflowPanel,
  },
  {
    kind: 'wfboard',
    read: () => (getBoardState().open ? 'wfboard' : null),
    apply: (ref) => (ref === null ? closeBoard() : openBoard()),
    subscribe: subscribeBoardState,
  },
  {
    kind: 'sessions',
    read: () => {
      const s = getSessionsOpen();
      return s ? `sessions|${JSON.stringify(s)}` : null;
    },
    apply: (ref) => {
      if (ref === null) return closeSessions();
      try {
        const target = JSON.parse(detailOf(ref)) as { folder: string; name: string };
        openSessions(target);
      } catch {
        closeSessions();
      }
    },
    subscribe: subscribeSessions,
  },
  {
    kind: 'broadcast',
    read: () => (getBroadcastState().open ? 'broadcast' : null),
    apply: (ref) => (ref === null ? closeBroadcast() : openBroadcast()),
    subscribe: subscribeBroadcast,
  },
  {
    kind: 'settings',
    read: () => (getSettingsPanel().open ? 'settings' : null),
    apply: (ref) => (ref === null ? closeSettingsPanel() : openSettingsPanel()),
    subscribe: subscribeSettingsPanel,
  },
];

const ownedBy = (source: PanelSource, ref: string): boolean =>
  source.kind === 'screen' ? ref.startsWith('screen:') : ref.split('|')[0] === source.kind;

function dashboardSub(): string | null {
  if (getModulesPrefs().view === 'modules') return 'modules';
  return getBoardUi().tab === 'updates' ? 'updates' : null;
}

function applyDashboardSub(sub: string | null): void {
  setDashView(sub === 'modules' ? 'modules' : 'list');
  if (sub !== 'modules') setDashTab(sub === 'updates' ? 'updates' : 'agents');
}

export function currentPlace(): NavPlace {
  const view = getView();
  const panels = SOURCES.map((s) => s.read()).filter((r): r is string => r !== null);
  return {
    view,
    roomId: getCurrentRoomId(),
    all: getScopeAll(view),
    sub: view === 'dashboard' ? dashboardSub() : null,
    panels,
  };
}

function isValid(place: NavPlace): boolean {
  if (!isViewId(place.view) || !VIEW_DEFS[place.view].modes.includes(isProMode() ? 'pro' : 'crew'))
    return false;
  return place.roomId === null || roomStore.get().some((r) => r.id === place.roomId);
}

let history: NavHistory = EMPTY_HISTORY;
const listeners = new Set<() => void>();
let version = 0;
let applying = false;
let settleUntil = 0;
const SETTLE_MS = 2500;
let mover: ((roomId: string, view: ViewId) => Promise<void> | void) | null = null;

function emit(): void {
  version += 1;
  for (const l of listeners) l();
}

function reconcile(): void {
  if (applying) return;
  const place = currentPlace();
  const here = history.current;
  // the window had no project yet and now has one (the first one was made, or the saved one loaded)
  const firstProject =
    here !== null &&
    here.roomId === null &&
    place.roomId !== null &&
    here.view === place.view &&
    here.all === place.all &&
    here.sub === place.sub &&
    here.panels.join() === place.panels.join();
  if (Date.now() < settleUntil) history = { back: [], current: place, forward: [] };
  else if (firstProject) history = { back: history.back, current: place, forward: [] };
  else history = visit(history, place);
  emit();
}

let scheduled = false;
function schedule(): void {
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(() => {
    scheduled = false;
    reconcile();
  });
}

export function setRoomMover(
  fn: ((roomId: string, view: ViewId) => Promise<void> | void) | null,
): void {
  mover = fn;
}

const SCROLLER = '[data-nav-scroll]';

function rememberScroll(target: EventTarget | null): void {
  if (!(target instanceof Element) || !target.matches(SCROLLER) || applying) return;
  history = updateCurrent(history, { scroll: Math.round(target.scrollTop) });
}

function restoreScroll(scroll: number | undefined): void {
  if (scroll === undefined || scroll <= 0) return;
  let tries = 0;
  const attempt = () => {
    const el = document.querySelector<HTMLElement>(SCROLLER);
    if (el && el.scrollHeight >= scroll + el.clientHeight - 1) {
      el.scrollTop = scroll;
      return;
    }
    if (++tries < 30) requestAnimationFrame(attempt);
    else if (el) el.scrollTop = scroll;
  };
  requestAnimationFrame(attempt);
}

async function applyPlace(place: NavPlace): Promise<void> {
  applying = true;
  try {
    const view = place.view as ViewId;
    if (place.roomId !== null && getCurrentRoomId() !== place.roomId) {
      if (mover && view === 'office') await mover(place.roomId, view);
      else setCurrentRoomId(place.roomId);
    }
    if (getView() !== view) setMonitorView(view);
    setScopeAll(place.view, place.all);
    if (view === 'dashboard') applyDashboardSub(place.sub);
    for (const source of SOURCES) {
      const wanted = place.panels.find((ref) => ownedBy(source, ref)) ?? null;
      if (source.read() !== wanted) source.apply(wanted);
    }
  } finally {
    // let the optimistic setting writes and the stores settle before the watcher looks again
    window.setTimeout(() => {
      applying = false;
      reconcile();
      restoreScroll(place.scroll);
    }, 80);
  }
}

function placeNames() {
  return {
    room: (id: string) => roomStore.get().find((r) => r.id === id)?.name ?? null,
    view: (id: string) => (isViewId(id) ? VIEW_DEFS[id].label : id),
  };
}

/** Go back to the place the user came from. Returns false when there is nowhere to go. */
export function navBack(): boolean {
  const moved = goBack(history, isValid);
  if (!moved) return false;
  history = moved.history;
  emit();
  void applyPlace(moved.place);
  return true;
}

export function navForward(): boolean {
  const moved = goForward(history, isValid);
  if (!moved) return false;
  history = moved.history;
  emit();
  void applyPlace(moved.place);
  return true;
}

export interface BackInfo {
  label: string;
  text: string;
  panelOpen: boolean;
}

let cachedVersion = -1;
let cachedBack: BackInfo | null = null;
let cachedForward: string | null = null;

function refreshCache(): void {
  if (cachedVersion === version) return;
  cachedVersion = version;
  const target = backTarget(history, isValid);
  const label = target ? placeLabel(target, placeNames()) : null;
  const panelOpen = (history.current?.panels.length ?? 0) > 0;
  if (label === null) cachedBack = null;
  else if (cachedBack?.label !== label || cachedBack.panelOpen !== panelOpen)
    cachedBack = { label, text: backText(label), panelOpen };
  const ahead = forwardTarget(history, isValid);
  cachedForward = ahead ? placeLabel(ahead, placeNames()) : null;
}

/** Where Back goes, in words, or null when there is nowhere to go */
export function getBackInfo(): BackInfo | null {
  refreshCache();
  return cachedBack;
}

export function getForwardLabel(): string | null {
  refreshCache();
  return cachedForward;
}

export const getHistory = (): NavHistory => history;

const subscribe = (l: () => void): (() => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useBackInfo(): BackInfo | null {
  return useSyncExternalStore(subscribe, getBackInfo);
}

const TEXT_FIELD =
  'input:not([type="checkbox"]):not([type="radio"]), textarea, select, [contenteditable="true"]';

// Something else wants Escape: a menu, a dialog, the palette, an open tooltip menu, a text field.
function escapeIsBusy(): boolean {
  if (
    document.querySelector(
      '.modal-backdrop, .palette-backdrop, [role="menu"], [role="listbox"], [role="dialog"][aria-modal="true"], .popover',
    )
  )
    return true;
  const active = document.activeElement;
  return active instanceof HTMLElement && active.matches(TEXT_FIELD);
}

function onKeyDown(e: KeyboardEvent): void {
  if (
    e.altKey &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.shiftKey &&
    (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
  ) {
    const active = document.activeElement;
    const mac = /Mac/i.test(navigator.platform);
    if (mac && active instanceof HTMLElement && active.matches(TEXT_FIELD)) return; // Option+arrows move by word there
    e.preventDefault();
    if (e.key === 'ArrowLeft') navBack();
    else navForward();
    return;
  }
  if (e.key !== 'Escape' || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey)
    return;
  // Escape goes back only from a page of its own or a panel
  const place = currentPlace();
  const covered = place.view !== 'office' || place.panels.length > 0;
  if (!covered || getBackInfo() === null) return;
  const before = JSON.stringify([place.view, place.roomId, place.panels]);
  window.setTimeout(() => {
    if (e.defaultPrevented || escapeIsBusy()) return;
    const now = currentPlace();
    if (JSON.stringify([now.view, now.roomId, now.panels]) !== before) return;
    navBack();
  }, 0);
}

function onMouseUp(e: MouseEvent): void {
  if (e.button === 3) {
    e.preventDefault();
    navBack();
  } else if (e.button === 4) {
    e.preventDefault();
    navForward();
  }
}

let started = 0;
let stop: (() => void) | null = null;

export function startNavigation(): () => void {
  started += 1;
  if (started === 1) {
    settleUntil = Date.now() + SETTLE_MS;
    history = EMPTY_HISTORY;
    settingsStore.start();
    const offs: (() => void)[] = [
      settingsStore.subscribe(schedule),
      subscribeCurrentRoom(schedule),
      ...SOURCES.map((s) => s.subscribe(schedule)),
      roomStore.subscribe(schedule),
      subscribeBoardUi(schedule),
    ];
    const scroll = (e: Event) => rememberScroll(e.target);
    document.addEventListener('scroll', scroll, true);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mouseup', onMouseUp);
    offs.push(() => {
      document.removeEventListener('scroll', scroll, true);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mouseup', onMouseUp);
    });
    // the dashboard's layout and tab are stores of their own
    reconcile();
    stop = () => offs.forEach((off) => off());
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    started -= 1;
    if (started === 0) {
      stop?.();
      stop = null;
    }
  };
}
