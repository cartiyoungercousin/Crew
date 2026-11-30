// Asks before Crew quits, ONLY when quitting would stop something

import { app, dialog, powerMonitor, type BrowserWindow, type MessageBoxOptions } from 'electron';
import {
  DONT_ASK_AGAIN,
  KEEP_OPEN_BUTTON,
  QUIT_BUTTON,
  quitPrompt,
  type QuitAgentFacts,
} from '@shared/quitGuard';
import { closeAction } from './tray';

export interface QuitGuardOptions {
  window: BrowserWindow;
  facts: () => QuitAgentFacts[];
  /** The user's "ask before quitting" setting */
  enabled: () => boolean;
  stopAsking: () => void;
  keepInTray?: () => boolean;
  onHidden?: () => void;
  log: (line: string) => void;
}

export const SESSION_END_GRACE_MS = 60_000;

export interface QuitGuard {
  deskWindowClosing(event: { preventDefault(): void }, hasKeyboard: boolean): void;
}

export function installQuitGuard(options: QuitGuardOptions): QuitGuard {
  const win = options.window;
  let leaving = false;
  let asking = false;
  // Hidden in the tray.
  let inTray = false;
  win.on('hide', () => (inTray = true));
  win.on('show', () => (inTray = false));
  win.on('restore', () => (inTray = false));
  const onScreen = (): boolean =>
    !win.isDestroyed() && (win.isVisible() || (win.isMinimized() && !inTray));
  const hidden = new WeakSet<object>();

  const letGo = (why: string) => () => {
    if (leaving) return;
    leaving = true;
    options.log(`quit guard: ${why}, Crew quits without asking`);
  };
  // windows only asks first: another app can still cancel the shutdown, and then no 'session-end'
  // follows
  let askedTimer: ReturnType<typeof setTimeout> | null = null;
  let ended = false;
  win.on('query-session-end', () => {
    letGo('Windows asked to end the session')();
    if (askedTimer) clearTimeout(askedTimer);
    askedTimer = setTimeout(() => {
      askedTimer = null;
      if (!leaving || ended) return;
      leaving = false;
      options.log('quit guard: the session did not end (shutdown cancelled), closing hides again');
    }, SESSION_END_GRACE_MS);
    askedTimer.unref?.();
  });
  const endFor = (why: string) => () => {
    ended = true;
    letGo(why)();
  };
  win.on('session-end', endFor('Windows is ending the session'));
  powerMonitor.on('shutdown', endFor('the computer is shutting down'));

  // Decides first, before the guard below: hide to the tray, or let a close through that is part of
  // a real quit.
  const closing = (event: { preventDefault(): void }): void => {
    let keepInTray: boolean;
    try {
      keepInTray = options.keepInTray?.() ?? false;
    } catch {
      keepInTray = false; // a settings read that failed: behave as before the tray
    }
    const action = closeAction({ leaving, keepInTray, reachable: onScreen() });
    if (action === 'hide') {
      event.preventDefault();
      hidden.add(event);
      win.hide();
      options.log('office window hidden: Crew keeps running in the tray');
      try {
        options.onHidden?.();
      } catch {
        // the note is a nicety
      }
    } else if (action === 'quit') {
      letGo('the window was closed while Crew was in the tray')();
    }
  };

  const guard = (event: { preventDefault(): void }): void => {
    if (leaving || hidden.has(event)) return;
    let prompt;
    try {
      prompt = options.enabled() ? quitPrompt(options.facts()) : null;
    } catch {
      prompt = null; // never trap the user in the app because a count failed
    }
    if (!prompt) {
      leaving = true;
      return;
    }
    event.preventDefault();
    if (asking) return; // a second Quit while the question is up
    asking = true;
    const box: MessageBoxOptions = {
      type: 'question',
      title: prompt.title,
      message: prompt.message,
      detail: prompt.detail.join('\n'),
      buttons: [QUIT_BUTTON, KEEP_OPEN_BUTTON],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
      checkboxLabel: DONT_ASK_AGAIN,
      checkboxChecked: false,
    };
    // A hidden or minimized window would hide its own question (Windows): ask on its own then
    const parent = !win.isDestroyed() && win.isVisible() && !win.isMinimized() ? win : null;
    void (parent ? dialog.showMessageBox(parent, box) : dialog.showMessageBox(box))
      .then(({ response, checkboxChecked }) => {
        asking = false;
        if (response !== 0) return;
        if (checkboxChecked) {
          try {
            options.stopAsking();
          } catch {
            // still quit
          }
        }
        leaving = true;
        options.log('quit guard: the owner chose Quit');
        app.quit();
      })
      .catch(() => {
        asking = false;
      });
  };

  app.on('before-quit', guard);
  win.on('close', closing);
  win.on('close', guard);

  return {
    deskWindowClosing: (event, hasKeyboard) => {
      if (leaving) return;
      event.preventDefault();
      if (hasKeyboard) return;
      if (!onScreen()) letGo('a desk window was closed from outside while Crew was in the tray')();
      setImmediate(() => app.quit());
    },
  };
}
