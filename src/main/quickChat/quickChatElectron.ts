// The Electron side of the quick-chat window

import type { BrowserWindow } from 'electron';
import type { QuickWindowLike } from './QuickChatWindow';

export function wrapQuickChatWindow(win: BrowserWindow): QuickWindowLike {
  let loaded = false;
  const waiting: (() => void)[] = [];
  win.webContents.once('did-finish-load', () => {
    loaded = true;
    for (const listener of waiting.splice(0)) listener();
  });
  return {
    isDestroyed: () => win.isDestroyed(),
    isVisible: () => win.isVisible(),
    getBounds: () => win.getBounds(),
    setBounds: (bounds) => win.setBounds(bounds),
    show: () => win.show(),
    showInactive: () => win.showInactive(),
    hide: () => win.hide(),
    focus: () => win.focus(),
    setFocusable: (focusable) => win.setFocusable(focusable),
    setAlwaysOnTop: (flag, level) => win.setAlwaysOnTop(flag, level),
    on: (event, listener) => {
      if (event === 'blur') win.on('blur', listener);
      else if (event === 'focus') win.on('focus', listener);
      else win.on('closed', listener);
    },
    send: (channel, message) => {
      if (!win.isDestroyed()) win.webContents.send(channel, message);
    },
    loaded: () => loaded,
    onLoaded: (listener) => {
      waiting.push(listener);
    },
    owns: (contents) => win.webContents === contents,
  };
}
