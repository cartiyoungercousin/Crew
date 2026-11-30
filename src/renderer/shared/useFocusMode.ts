import { useAppState } from './useAppState';

export function useFocusMode(): boolean {
  return useAppState()?.focusMode === true;
}

export function setFocusMode(on: boolean): void {
  void window.crew.setFocusMode(on);
}
