import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openStorage } from './index';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'crew-sqlite-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('a crew.db that is not a database', () => {
  it('fails to open AND lets go of the file (it can be moved aside or removed at once)', () => {
    const file = join(dir, 'crew.db');
    writeFileSync(
      file,
      'this is not an SQLite file, just some text that is long enough. '.repeat(20),
    );
    expect(() => openStorage(file)).toThrow();
    // On Windows a file SQLite still holds cannot be deleted (EPERM / EBUSY): this is what failed
    // before
    rmSync(file);
    expect(existsSync(file)).toBe(false);
  });
});
