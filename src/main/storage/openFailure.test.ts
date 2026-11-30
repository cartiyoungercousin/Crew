import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openStorage } from '.';
import { latestVersion } from './migrations';
import { openFailureReason, reportOpenFailure, type OpenFailureDialog } from './openFailure';

let dir: string | null = null;
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = null;
});

function failureFor(make: (file: string) => void): unknown {
  dir = mkdtempSync(join(tmpdir(), 'crew-open-'));
  const file = join(dir, 'crew.db');
  make(file);
  try {
    openStorage(file).db.close();
  } catch (error) {
    return error;
  }
  throw new Error('it opened');
}

describe('why the database did not open, in plain words', () => {
  it('a damaged file', () => {
    const error = failureFor((file) => writeFileSync(file, 'garbage'.repeat(2000)));
    expect(openFailureReason(error)).toMatch(/damaged/);
  });

  it('a file from a newer Crew', () => {
    const error = failureFor((file) => {
      const { db } = openStorage(file);
      db.setUserVersion(latestVersion() + 1);
      db.close();
    });
    expect(openFailureReason(error)).toMatch(/newer version of Crew/);
  });

  it('other causes SQLite and the disk report', () => {
    const of = (message: string, code: string) => Object.assign(new Error(message), { code });
    expect(openFailureReason(of('database is locked', 'SQLITE_BUSY'))).toMatch(/Another program/);
    expect(openFailureReason(of('x', 'SQLITE_FULL'))).toMatch(/disk is full/);
    expect(openFailureReason(of('unable to open database file', 'SQLITE_CANTOPEN'))).toMatch(
      /not allowed/,
    );
    expect(openFailureReason(new Error('Could not make a safety copy before updating.'))).toMatch(
      /nothing was changed/,
    );
    expect(openFailureReason(new Error('something else'))).toBe('something else');
  });
});

describe('what the owner is shown', () => {
  const run = async (choice: number) => {
    const openFolder = vi.fn(async () => undefined);
    let shown: OpenFailureDialog | undefined;
    await reportOpenFailure(new Error('file is not a database'), 'C:\\data\\crew.db', {
      ask: (dialog) => {
        shown = dialog;
        return choice;
      },
      openFolder,
    });
    return { shown: shown!, openFolder };
  };

  it('the reason, where the data is, that it is not deleted, and two buttons', async () => {
    const { shown } = await run(1);
    expect(shown.message).toBe('Crew could not open your data');
    expect(shown.detail).toContain('damaged');
    expect(shown.detail).toContain('C:\\data\\crew.db');
    expect(shown.detail).toContain('has not been deleted');
    expect(shown.buttons).toEqual(['Open data folder', 'Quit']);
  });

  it('opens the data folder only when asked', async () => {
    expect((await run(0)).openFolder).toHaveBeenCalledTimes(1);
    expect((await run(1)).openFolder).not.toHaveBeenCalled();
  });
});
