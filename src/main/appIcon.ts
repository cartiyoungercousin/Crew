import { app } from 'electron';
import { join } from 'node:path';

// The folder with the window icons: `<project>/resources/icons`, or `<install>/resources/icons`
// once packaged
export function iconFolder(packaged: boolean, resourcesPath: string, appPath: string): string {
  return packaged ? join(resourcesPath, 'icons') : join(appPath, 'resources', 'icons');
}

// the multi-size .ico on Windows (the shell picks the frame for the taskbar, title bar and Alt+Tab)
export function iconFileName(platform: NodeJS.Platform): string {
  return platform === 'win32' ? 'icon.ico' : 'icon.png';
}

// Absolute path of the window icon for this run. Give it to every `new BrowserWindow({ icon })`.
export function appIconPath(): string {
  return join(
    iconFolder(app.isPackaged, process.resourcesPath, app.getAppPath()),
    iconFileName(process.platform),
  );
}
