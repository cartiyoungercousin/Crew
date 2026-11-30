// The picker's groups: Anime / People / Animals / Buddies / Your own. Pure and tested.

import type { CharacterGroup } from '@shared/character';
import type { RosterCharacter } from './registry';

export type PickerGroupId = CharacterGroup | 'own';

export interface PickerGroup {
  id: PickerGroupId;
  label: string;
  items: RosterCharacter[];
}

export const PICKER_GROUPS: readonly { id: PickerGroupId; label: string }[] = [
  { id: 'anime', label: 'Anime' },
  { id: 'people', label: 'People' },
  { id: 'animals', label: 'Animals' },
  { id: 'buddies', label: 'Buddies' },
  { id: 'own', label: 'Your own' },
];

export function pickerGroupOf(character: RosterCharacter): PickerGroupId {
  return character.source === 'user' ? 'own' : character.def.group;
}

export function groupRoster(roster: readonly RosterCharacter[]): PickerGroup[] {
  return PICKER_GROUPS.map(({ id, label }) => ({
    id,
    label,
    items: roster
      .filter((c) => pickerGroupOf(c) === id)
      .sort((a, b) => a.def.name.localeCompare(b.def.name)),
  }));
}
