import type { CharacterPreference } from '@shared/agentTemplates';
import { ownerAvatarId } from '@shared/ownerAvatar';
import { agentStore } from '../../../shared/agentStore';
import { settingsStore } from '../../../shared/settingsStore';
import { pickCrewCharacters, type RosterEntry } from './newProjectForm';

// The roster lives in the character system (3D models)
let rosterProvider: (() => RosterEntry[]) | null = null;
export function setRosterProvider(provider: () => RosterEntry[]): void {
  rosterProvider = provider;
}
const rosterEntries = (): RosterEntry[] => rosterProvider?.() ?? [];

// One roster character id per preference (null where the roster is empty: the usual draw then
// applies)
export function chooseCharacters(preferences: readonly CharacterPreference[]): (string | null)[] {
  return pickCrewCharacters({
    preferences,
    roster: rosterEntries(),
    inUse: agentStore
      .getAll()
      .map((a) => a.config.characterId)
      .filter((c): c is string => !!c),
    excluded: settingsStore.get('characters.excluded'),
    favorites: settingsStore.get('characters.favorites'),
    accepted: settingsStore.get('characters.accepted'),
    included: settingsStore.get('characters.included'),
    reserved: [ownerAvatarId(settingsStore.get('owner.avatar'))],
  });
}
