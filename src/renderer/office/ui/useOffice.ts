import { createContext, useContext, useSyncExternalStore } from 'react';
import type { OfficeController, OfficeUiState } from '../OfficeController';

export const OfficeContext = createContext<OfficeController | null>(null);

export function useOffice(): OfficeController {
  const controller = useContext(OfficeContext);
  if (!controller) throw new Error('useOffice must be used inside <OfficeContext.Provider>');
  return controller;
}

export function useMaybeOffice(): OfficeController | null {
  return useContext(OfficeContext);
}

const NO_OFFICE_UI: OfficeUiState = { preview: null, customRigs: new Set(), hallway: [] };
const never = (): (() => void) => () => undefined;

// The controller's small UI state (active preview, which agents use a custom VRM).
export function useOfficeUi(): OfficeUiState {
  const controller = useMaybeOffice();
  return useSyncExternalStore(controller ? controller.subscribe : never, () =>
    controller ? controller.getUiState() : NO_OFFICE_UI,
  );
}
