import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listUserCharacters } from './characters';

let root: string;

const def = (id: string, extra: Record<string, unknown> = {}) => ({
  schema: 1,
  id,
  name: id.toUpperCase(),
  model: `${id}.vrm`,
  ...extra,
});

function drop(id: string, definition: unknown, model: string | null = `${id}.vrm`): void {
  const dir = join(root, id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${id}.char.json`), JSON.stringify(definition));
  if (model) writeFileSync(join(dir, model), 'glTF');
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'crew-chars-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('listUserCharacters', () => {
  it('returns nothing when the folder does not exist yet', () => {
    expect(listUserCharacters(join(root, 'nope'))).toEqual([]);
  });

  it('lists valid drop-ins with their raw definition', () => {
    drop('robo', def('robo'));
    drop('misa', def('misa', { accent: '#aabbcc' }));
    const found = listUserCharacters(root);
    expect(found.map((f) => f.id).sort()).toEqual(['misa', 'robo']);
    expect(found.find((f) => f.id === 'misa')?.def).toMatchObject({ accent: '#aabbcc' });
  });

  it('skips a folder whose definition is invalid, mismatched, unreadable or missing its model', () => {
    drop('good', def('good'));
    drop('badjson', 'not an object');
    drop('wrongid', def('someoneelse'));
    drop('nomodel', def('nomodel'), null);
    mkdirSync(join(root, 'empty'));
    writeFileSync(join(root, 'loose-file.txt'), 'x');
    const dir = join(root, 'corrupt');
    mkdirSync(dir);
    writeFileSync(join(dir, 'corrupt.char.json'), '{ nope');
    expect(listUserCharacters(root).map((f) => f.id)).toEqual(['good']);
  });

  it('refuses a model path that escapes the folder', () => {
    drop('sneaky', def('sneaky', { model: '../outside.vrm' }), null);
    expect(listUserCharacters(root)).toEqual([]);
  });
});
