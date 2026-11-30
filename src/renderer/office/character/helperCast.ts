import { ownerAvatarId } from '@shared/ownerAvatar';
import { settingsStore } from '../../shared/settingsStore';
import { drawPool, stableCharacterFor } from './assign';
import { characterRegistry } from './registry';
import { pickerGroupOf } from './rosterGroups';

export function helperPool(): string[] {
  const roster = characterRegistry.list().map((c) => ({
    id: c.def.id,
    source: c.source,
    inRandomPool: c.def.inRandomPool,
    group: pickerGroupOf(c),
  }));
  const avatar = ownerAvatarId(settingsStore.get('owner.avatar'));
  return drawPool(
    roster.filter((c) => c.source === 'bundled'),
    settingsStore.get('characters.excluded'),
    [],
  ).filter((id) => id !== avatar);
}

export function helperCharacterFor(
  helperId: string,
  used: ReadonlyMap<string, number> = new Map(),
  pool: readonly string[] = helperPool(),
): string | null {
  return stableCharacterFor(`helper:${helperId}`, pool, used);
}
