import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ Menu: { setApplicationMenu: vi.fn(), buildFromTemplate: vi.fn() } }));

import { appMenuTemplate } from './appMenu';

function flatten(items: ReturnType<typeof appMenuTemplate>): {
  roles: string[];
  accelerators: string[];
} {
  const roles: string[] = [];
  const accelerators: string[] = [];
  const walk = (list: ReturnType<typeof appMenuTemplate>): void => {
    for (const item of list) {
      if (item.role) roles.push(String(item.role));
      if (item.accelerator) accelerators.push(String(item.accelerator));
      if (Array.isArray(item.submenu)) walk(item.submenu);
    }
  };
  walk(items);
  return { roles, accelerators };
}

describe('the application menu', () => {
  for (const platform of ['win32', 'linux', 'darwin'] as const) {
    for (const dev of [false, true]) {
      it(`${platform}${dev ? ' (dev)' : ''}: no close-window, reload or zoom items that a stray key could trigger`, () => {
        const { roles, accelerators } = flatten(appMenuTemplate(platform, dev));
        for (const banned of [
          'close',
          'reload',
          'forceReload',
          'windowMenu',
          'viewMenu',
          'fileMenu',
          'zoomIn',
          'zoomOut',
        ]) {
          expect(roles).not.toContain(banned);
        }
        expect(accelerators).toEqual([]);
        expect(roles).toContain('editMenu'); // copy / paste keep working in text fields
      });
    }
  }

  it('only macOS has Quit in the menu (Cmd+Q); Windows quits by closing the window', () => {
    expect(flatten(appMenuTemplate('darwin', false)).roles).toContain('quit');
    expect(flatten(appMenuTemplate('win32', false)).roles).not.toContain('quit');
  });

  it('developer tools only in a dev build', () => {
    expect(flatten(appMenuTemplate('win32', true)).roles).toContain('toggleDevTools');
    expect(flatten(appMenuTemplate('win32', false)).roles).not.toContain('toggleDevTools');
  });
});
