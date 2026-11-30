// The user's own characters: <userData>/characters/<id>/<id>.char.json plus the model file it
// names.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { validateCharacterDef } from '@shared/character';
import type { UserCharacterFile } from '@shared/ipc';
import { log } from './log';

const MAX_DEF_BYTES = 256 * 1024;
const MAX_MODEL_BYTES = 128 * 1024 * 1024;
const MAX_CHARACTERS = 64;

export function listUserCharacters(root: string): UserCharacterFile[] {
  if (!existsSync(root)) return [];
  const out: UserCharacterFile[] = [];
  let names: string[];
  try {
    names = readdirSync(root);
  } catch {
    return [];
  }
  for (const id of names) {
    if (out.length >= MAX_CHARACTERS) break;
    const dir = join(root, id);
    try {
      if (!statSync(dir).isDirectory()) continue;
      const defPath = join(dir, `${id}.char.json`);
      if (!existsSync(defPath) || statSync(defPath).size > MAX_DEF_BYTES) continue;
      const def: unknown = JSON.parse(readFileSync(defPath, 'utf8'));
      const checked = validateCharacterDef(def, id);
      if (!checked.ok) {
        log(`dropped-in character "${id}" skipped: ${checked.errors.join('; ')}`);
        continue;
      }
      const model = join(dir, checked.def.model);
      if (!existsSync(model) || statSync(model).size > MAX_MODEL_BYTES) {
        log(`dropped-in character "${id}" skipped: model file missing or too large`);
        continue;
      }
      out.push({ id, def });
    } catch (error) {
      log(
        `dropped-in character "${id}" skipped: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  return out;
}
