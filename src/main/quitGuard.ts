// Asks before Crew quits, ONLY when quitting would stop something

import { app, dialog, powerMonitor, type BrowserWindow, type MessageBoxOptions } from 'electron';
import {
  DONT_ASK_AGAIN,
  KEEP_OPEN_BUTTON,
  QUIT_BUTTON,
  quitPrompt,
  type QuitAgentFacts,
} from '@shared/quitGuard';

export interface QuitGuardOptions {
  window: BrowserWindow;
  facts: () => QuitAgentFacts[];
  /** The user's "ask before quitting" setting */
  enabled: () => boolean;
  stopAsking: () => void;
  log: (line: string) => void;
}

export function installQuitGuard(options: QuitGuardOptions): void {
  const win = options.window;
  let leaving = false;
  let asking = false;

  const letGo = (why: string) => () => {
    if (leaving) return;
    leaving = true;
    options.log(`quit guard: ${why}, Crew quits without asking`);
  };
  win.on('query-session-end', letGo('Windows is ending the session'));
  win.on('session-end', letGo('Windows is ending the session'));
  powerMonitor.on('shutdown', letGo('the computer is shutting down'));

  const guard = (event: { preventDefault(): void }): void => {
    if (leaving) return;
    let prompt;
    try {
      prompt = options.enabled() ? quitPrompt(options.facts()) : null;
    } catch {
      prompt = null; // never trap the user in the app because a count failed
    }
    if (!prompt) return;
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
  win.on('close', guard);
}
