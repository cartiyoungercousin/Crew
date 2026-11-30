// the app state that main owns and broadcasts to every window

import type { CallsState } from './calls';
import type { ViewMode } from './home/ipc';
import type { HotkeyStatus } from './hotkeys';
import type { EngineStatusMap } from './engines';

export interface CliStatus {
  installed: boolean;
  path: string | null;
  version: string | null;
  loggedIn: boolean;
  authMethod: string | null;
  error?: string;
  checked?: { place: string; found: boolean }[];
  notOnPath?: { dir: string; shell: string };
}

export interface AppState {
  viewMode: ViewMode;
  // True while the desk-mode overlay strip is visible.
  deskModeVisible: boolean;
  officeHidden: boolean;
  deskSnoozeUntil?: number | null;
  deskFullscreenHidden?: boolean;
  focusMode?: boolean;
  calls?: CallsState;
  hotkeys?: HotkeyStatus[];
  hotkey: {
    accelerator: string;
    /** False if another app already owns the shortcut (or the OS refused it) */
    registered: boolean;
  };
  sqlite: {
    driver: string;
    schemaVersion: number;
    error?: string;
  };
  cliStatus: CliStatus | null;
  engines?: EngineStatusMap;
  usage: {
    userTurns: number;
    /** Agent turns the app tried to start on its own. Must always be 0. */
    appInitiatedCalls: number;
  };
}
