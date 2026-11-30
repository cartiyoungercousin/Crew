// which character ids may leave the machine inside a house snapshot, and which agents are shown
// with which id

import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { CUSTOM_CHARACTER_ID } from '@shared/home/snapshot';
import { ID_PATTERN } from '@shared/home/geometry';

/** The ids of the characters shipped in `<assets>/characters/<id>/<id>.char.json` */
export function bundledRosterIds(assetsDir: string): Set<string> {
  const root = join(assetsDir, 'characters');
  const ids = new Set<string>();
  if (!existsSync(root)) return ids;
  let names: string[];
  try {
    names = readdirSync(root);
  } catch {
    return ids;
  }
  for (const id of names) {
    if (
      ID_PATTERN.test(id) &&
      id !== CUSTOM_CHARACTER_ID &&
      existsSync(join(root, id, `${id}.char.json`))
    ) {
      ids.add(id);
    }
  }
  return ids;
}

export function agentCharacterId(
  stored: string | null | undefined,
  hasCustomVrm: boolean,
): string | null {
  if (hasCustomVrm) return CUSTOM_CHARACTER_ID;
  return stored ?? null;
}
