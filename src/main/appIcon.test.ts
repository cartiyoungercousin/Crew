import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';

// appIcon.ts imports `app` from electron; only the pure helpers are exercised here
vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => '' } }));

import { iconFileName, iconFolder } from './appIcon';

const root = resolve(__dirname, '..', '..');

describe('where the window icon is read from', () => {
  it('is <project>/resources/icons in development and <install>/resources/icons when packaged', () => {
    expect(iconFolder(false, 'C:\\ignored', 'C:\\Users\\Ann Lee\\Crew')).toBe(
      join('C:\\Users\\Ann Lee\\Crew', 'resources', 'icons'),
    );
    expect(
      iconFolder(true, 'C:\\Users\\Ann Lee\\AppData\\Local\\Programs\\Crew\\resources', 'x'),
    ).toBe(join('C:\\Users\\Ann Lee\\AppData\\Local\\Programs\\Crew\\resources', 'icons'));
  });

  it('is the .ico on Windows and the PNG elsewhere', () => {
    expect(iconFileName('win32')).toBe('icon.ico');
    expect(iconFileName('linux')).toBe('icon.png');
    expect(iconFileName('darwin')).toBe('icon.png');
  });

  it('finds real files in the project folder (the unpackaged path)', () => {
    for (const platform of ['win32', 'linux'] as const) {
      const file = join(iconFolder(false, '', root), iconFileName(platform));
      expect(existsSync(file), file).toBe(true);
    }
  });

  it('finds the same files in the packaged layout, because extraResources copies resources/icons to <resources>/icons', () => {
    const yml = readFileSync(join(root, 'electron-builder.yml'), 'utf8');
    expect(yml).toMatch(/- from: resources\/icons\s+to: icons/);
    // the packaged folder is "<resources>/icons" and holds the same two file names as the source
    // folder
    expect(iconFolder(true, 'R', 'unused')).toBe(join('R', 'icons'));
  });
});

function icoFrames(file: string): { size: number; png: boolean }[] {
  const b = readFileSync(file);
  expect(b.readUInt16LE(0)).toBe(0);
  expect(b.readUInt16LE(2)).toBe(1); // icon
  const count = b.readUInt16LE(4);
  const frames: { size: number; png: boolean }[] = [];
  for (let i = 0; i < count; i++) {
    const at = 6 + i * 16;
    const size = b[at] === 0 ? 256 : b[at]!;
    const bytes = b.readUInt32LE(at + 8);
    const offset = b.readUInt32LE(at + 12);
    expect(offset + bytes).toBeLessThanOrEqual(b.length);
    const png = b.subarray(offset, offset + 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    if (!png) expect(b.readInt32LE(offset + 8)).toBe(size * 2); // a DIB frame: height is doubled
    frames.push({ size, png });
  }
  return frames;
}

function pngCornerAlpha(file: string): number {
  const b = readFileSync(file);
  expect(b[24]).toBe(8); // bit depth
  expect(b[25]).toBe(6);
  const idat: Buffer[] = [];
  for (let pos = 8; pos < b.length;) {
    const len = b.readUInt32BE(pos);
    if (b.toString('ascii', pos + 4, pos + 8) === 'IDAT')
      idat.push(b.subarray(pos + 8, pos + 8 + len));
    pos += 12 + len;
  }
  return inflateSync(Buffer.concat(idat))[4]!;
}

// Alpha of the top-left pixel of every BMP frame of an .ico (stored bottom-up, BGRA, after a 40
// byte header)
function icoBmpCornerAlphas(file: string): number[] {
  const b = readFileSync(file);
  const count = b.readUInt16LE(4);
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const at = 6 + i * 16;
    const size = b[at] === 0 ? 256 : b[at]!;
    const offset = b.readUInt32LE(at + 12);
    if (b.subarray(offset, offset + 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) continue; // the PNG frame
    out.push(b[offset + 40 + (size - 1) * size * 4 + 3]!);
  }
  return out;
}

describe('the generated icon files', () => {
  it('are just the mug on a transparent background: RGBA PNGs and .ico frames with a see-through corner', () => {
    expect(pngCornerAlpha(join(root, 'build', 'icon.png'))).toBe(0);
    expect(pngCornerAlpha(join(root, 'resources', 'icons', 'icon.png'))).toBe(0);
    const alphas = icoBmpCornerAlphas(join(root, 'build', 'icon.ico'));
    expect(alphas).toHaveLength(6);
    for (const a of alphas) expect(a).toBe(0);
  });

  it('build/icon.ico has the seven sizes Windows asks for, 256 px as PNG and the rest as BMP', () => {
    const frames = icoFrames(join(root, 'build', 'icon.ico'));
    expect(frames.map((f) => f.size)).toEqual([16, 24, 32, 48, 64, 128, 256]);
    expect(frames.filter((f) => f.png).map((f) => f.size)).toEqual([256]);
  });

  it('the run-time .ico is byte for byte the builder .ico, and the PNGs have their sizes', () => {
    const a = readFileSync(join(root, 'build', 'icon.ico'));
    const b = readFileSync(join(root, 'resources', 'icons', 'icon.ico'));
    expect(b.equals(a)).toBe(true);
    const dims = (file: string) => {
      const p = readFileSync(file);
      expect(p.subarray(1, 4).toString('ascii')).toBe('PNG');
      return [p.readUInt32BE(16), p.readUInt32BE(20)];
    };
    expect(dims(join(root, 'build', 'icon.png'))).toEqual([1024, 1024]);
    expect(dims(join(root, 'resources', 'icons', 'icon.png'))).toEqual([256, 256]);
  });

  it('electron-builder.yml points Windows, the installer and the uninstaller at the .ico, and keeps the mac and linux PNG', () => {
    const yml = readFileSync(join(root, 'electron-builder.yml'), 'utf8');
    expect(yml).toMatch(/\n {2}icon: build\/icon\.ico\n/);
    expect(yml).toMatch(/installerIcon: build\/icon\.ico/);
    expect(yml).toMatch(/uninstallerIcon: build\/icon\.ico/);
    expect(yml.match(/icon: build\/icon\.png/g)).toHaveLength(2); // mac and linux
    expect(existsSync(join(root, 'build', 'icon.svg'))).toBe(true);
  });

  it('the app user model id is still com.crew.app', () => {
    expect(readFileSync(join(root, 'electron-builder.yml'), 'utf8')).toMatch(
      /appId: com\.crew\.app/,
    );
    expect(readFileSync(join(root, 'src', 'main', 'index.ts'), 'utf8')).toContain(
      "app.setAppUserModelId('com.crew.app')",
    );
  });
});

describe('every window carries the icon', () => {
  it('each new BrowserWindow in windows.ts sets icon: appIconPath()', () => {
    const src = readFileSync(join(root, 'src', 'main', 'windows.ts'), 'utf8');
    const windows = src.match(/new BrowserWindow\(\{/g) ?? [];
    const icons = src.match(/icon: appIconPath\(\),/g) ?? [];
    expect(windows.length).toBeGreaterThanOrEqual(3);
    expect(icons.length).toBe(windows.length);
  });

  it('no other main-process file creates a BrowserWindow or a Tray without it', () => {
    // there is no Tray today; if one is added it needs appIconPath() too
    const dir = join(root, 'src', 'main');
    const offenders: string[] = [];
    const walk = (d: string): void => {
      for (const name of readdirSync(d)) {
        const full = join(d, name);
        if (statSync(full).isDirectory()) walk(full);
        else if (/\.ts$/.test(name) && !/\.test\.ts$/.test(name) && name !== 'windows.ts') {
          const text = readFileSync(full, 'utf8');
          if (/new (BrowserWindow|Tray)\(/.test(text) && !text.includes('appIconPath()')) {
            offenders.push(full);
          }
        }
      }
    };
    walk(dir);
    expect(offenders).toEqual([]);
  });
});
