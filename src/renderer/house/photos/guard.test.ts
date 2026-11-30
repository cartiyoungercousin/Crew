// The guard for the photo album (Crew House).

import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  HOUSE_CREW_FORBIDDEN,
  HOUSE_PHOTO_CALLS,
  findDisallowedCrewCalls,
} from '@shared/house/crewAllowList';

const house = resolve(import.meta.dirname, '..');

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? files(join(dir, e.name))
      : /\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );
}

const sources = [
  ...files(join(house, 'photos')),
  ...files(join(house, 'toys')),
  join(house, 'ui', 'ToolTray.tsx'),
  join(house, 'ui', 'HouseMenu.tsx'),
];
const strip = (src: string): string =>
  src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const text = (file: string): string => strip(readFileSync(file, 'utf8'));
const rel = (file: string): string => relative(house, file).replace(/\\/g, '/');

describe('the photo album keeps the photos on this computer', () => {
  it('there are files to read (the guard is not vacuous)', () => {
    expect(sources.map(rel)).toEqual(
      expect.arrayContaining([
        'photos/PhotoAlbum.ts',
        'photos/photoDb.ts',
        'photos/photoActions.ts',
        'photos/PhotoAlbumPanel.tsx',
        'toys/HomeTools.ts',
      ]),
    );
  });

  it('only photoActions.ts touches window.crew, with one call, wrapped.saveImage', () => {
    const touching = sources.filter((f) => /\bwindow\.crew\b/.test(text(f)));
    expect(touching.map(rel)).toEqual(['photos/photoActions.ts']);
    const calls = [...text(touching[0] as string).matchAll(/window\.crew\.(\w+)\.(\w+)/g)].map(
      (m) => `${m[1]}.${m[2]}`,
    );
    expect(calls).toEqual([...HOUSE_PHOTO_CALLS]);
    for (const file of sources)
      expect(findDisallowedCrewCalls(readFileSync(file, 'utf8')), rel(file)).toEqual([]);
  });

  it('saving is the album Save button only', () => {
    const callers = sources.filter(
      (f) => /savePhotoToDisk\(/.test(text(f)) && !f.endsWith('photoActions.ts'),
    );
    expect(callers.map(rel)).toEqual(['photos/PhotoAlbumPanel.tsx']);
    const ui = text(callers[0] as string);
    expect(ui.match(/savePhotoToDisk\(/g)).toHaveLength(1);
    // inside `save`, which only the Save to disk button runs
    expect(ui).toMatch(/const save = async/);
    expect(ui.match(/\bsave\(\)/g)).toHaveLength(1);
    expect(ui).toMatch(/onClick=\{\(\) => void save\(\)\}/);
  });

  it('none names a forbidden call, a ticket or a turn, imports electron or reaches the network', () => {
    for (const file of sources) {
      const code = text(file);
      for (const name of HOUSE_CREW_FORBIDDEN)
        expect(code.includes(name), `${rel(file)} mentions ${name}`).toBe(false);
      expect(code, rel(file)).not.toMatch(
        /mintTicket|spendTicket|startTurn|confirmToken|sendMessage/,
      );
      expect(code, rel(file)).not.toMatch(
        /from ['"]electron['"]|ipcRenderer|child_process|XMLHttpRequest|fetch\(|WebSocket|navigator\.sendBeacon|copyImage|shareSite|shareNative/,
      );
    }
  });
});
