// Which view the window shows: the 3D office, the Board, the Dashboard (shared/views.ts lists
// them).

import { useEffect } from 'react';
import { flipTarget, isCoverView, VIEW_DEFS, viewOrDefault, type ViewId } from '@shared/views';
import { settingsStore } from '../../../shared/settingsStore';
import { isProMode } from '../../../shared/uiModeBoot';
import { useAppState } from '../../../shared/useAppState';
import { useSetting } from '../../../shared/useSettings';

const keyOf = (): 'ui.monitorView' | 'ui.proView' =>
  isProMode() ? 'ui.proView' : 'ui.monitorView';
const modeOf = () => (isProMode() ? 'pro' : 'crew');

export function getView(): ViewId {
  return viewOrDefault(modeOf(), settingsStore.get(keyOf()));
}

export function setMonitorView(view: ViewId): void {
  if (!VIEW_DEFS[view].modes.includes(modeOf())) return;
  void settingsStore.set(keyOf(), view);
}

export function toggleMonitorView(): void {
  setMonitorView(flipTarget(modeOf(), getView()));
}

export function useMonitorView(): [ViewId, (view: ViewId) => void] {
  const [raw] = useSetting(keyOf());
  return [viewOrDefault(modeOf(), raw), setMonitorView];
}

export function useDashboardShown(): boolean {
  const [view] = useMonitorView();
  const viewMode = useAppState()?.viewMode ?? 'office';
  return view === 'dashboard' && viewMode === 'office';
}

export function useCoverShown(): boolean {
  const [view] = useMonitorView();
  const viewMode = useAppState()?.viewMode ?? 'office';
  return isCoverView(view) && viewMode === 'office';
}

export const MONITOR_VIEW_HOTKEY = 'CommandOrControl+Shift+D';
export const BOARD_VIEW_HOTKEY = 'CommandOrControl+Shift+B';

export function useMonitorViewHotkey(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || e.altKey || e.defaultPrevented) return;
      const k = e.key.toLowerCase();
      if (k === 'd') {
        e.preventDefault();
        toggleMonitorView();
      } else if (k === 'b') {
        e.preventDefault();
        setMonitorView(getView() === 'board' ? viewOrDefault(modeOf(), 'office') : 'board');
      } else if (k === 'a') {
        e.preventDefault();
        setMonitorView(getView() === 'chats' ? viewOrDefault(modeOf(), 'office') : 'chats');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
