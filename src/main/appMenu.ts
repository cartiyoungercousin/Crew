import { Menu, type MenuItemConstructorOptions } from 'electron';
import { UI_MODES, UI_MODE_LABEL, UI_MODE_NOTE, type UiMode } from '@shared/uiMode';

export interface InterfaceChoice {
  current: UiMode;
  select: (mode: UiMode) => void;
}

export function appMenuTemplate(
  platform: NodeJS.Platform,
  dev: boolean,
  choice?: InterfaceChoice,
): MenuItemConstructorOptions[] {
  const template: MenuItemConstructorOptions[] = [];
  if (platform === 'darwin') {
    template.push({
      role: 'appMenu',
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    });
  }
  template.push({ role: 'editMenu' });
  if (platform === 'darwin') {
    // Minimize (Cmd+M) and Zoom, as on every Mac app.
    template.push({
      label: 'Window',
      submenu: [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, { role: 'front' }],
    });
  }
  if (choice) {
    template.push({
      label: 'Interface',
      submenu: UI_MODES.map((mode): MenuItemConstructorOptions => ({
        label: `${UI_MODE_LABEL[mode]} (${UI_MODE_NOTE[mode].toLowerCase()})`,
        type: 'radio',
        checked: choice.current === mode,
        click: () => {
          if (choice.current !== mode) choice.select(mode);
        },
      })),
    });
  }
  if (dev) {
    template.push({
      label: 'Developer',
      submenu: [{ role: 'toggleDevTools' }],
    });
  }
  return template;
}

export function installAppMenu(dev: boolean, choice?: InterfaceChoice): void {
  Menu.setApplicationMenu(Menu.buildFromTemplate(appMenuTemplate(process.platform, dev, choice)));
}
