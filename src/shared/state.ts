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
}

export interface AppState {
  viewMode: ViewMode;
  deskModeVisible: boolean;
  officeHidden: boolean;
  // Epoch ms until which the user hid the buddies ("Hide for 1 hour / until tomorrow"), or null.
  deskSnoozeUntil?: number | null;
  // True while a fullscreen app is in the foreground and the overlay is hidden for it (main sets
  // it).
  deskFullscreenHidden?: boolean;
  focusMode?: boolean;
  calls?: CallsState;
  // Every global shortcut: what it is bound to and whether the OS gave it to Crew.
  hotkeys?: HotkeyStatus[];
  // The desk-mode shortcut (the same as the overlay entry of hotkeys).
  hotkey: {
    accelerator: string;
    // False if another app already owns the shortcut (or the OS refused it).
    registered: boolean;
  };
  sqlite: {
    driver: string;
    schemaVersion: number;
    // set if the database could not be opened or migrated.
    error?: string;
  };
  cliStatus: CliStatus | null;
  engines?: EngineStatusMap;
  usage: {
    userTurns: number;
    appInitiatedCalls: number;
  };
}
