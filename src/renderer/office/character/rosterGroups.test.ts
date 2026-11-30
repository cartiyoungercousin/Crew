import { describe, expect, it } from 'vitest';
import { DEFAULT_OWNER_AVATAR, ownerAvatarId } from '@shared/ownerAvatar';
import type { CharacterDef, CharacterGroup } from '@shared/character';
import type { RosterCharacter } from './registry';
import { PICKER_GROUPS, groupRoster, pickerGroupOf } from './rosterGroups';

function entry(
  id: string,
  name: string,
  group: CharacterGroup,
  source: 'bundled' | 'user' = 'bundled',
): RosterCharacter {
  return {
    def: { id, name, group } as CharacterDef,
    source,
    modelUrl: `x/${id}`,
  } as RosterCharacter;
}

describe('the picker groups', () => {
  const roster = [
    entry('shino', 'Shino', 'anime'),
    entry('pug', 'Biscuit', 'animals'),
    entry('maya', 'Maya', 'people'),
    entry('fumiriya', 'Fumiriya', 'anime'),
    entry('theo', 'Theo', 'people'),
    entry('mine', 'Zed', 'anime', 'user'),
    entry('cat', 'Miso', 'animals'),
    // the "new faces" cast: four more people and a dog
    entry('jonah', 'Jonah', 'people'),
    entry('priya', 'Priya', 'people'),
    entry('gus', 'Gus', 'people'),
    entry('mei', 'Mei', 'people'),
    entry('dog', 'Pretzel', 'animals'),
  ];

  it('are Anime, People, Animals, Buddies, Your own, in that order, every time', () => {
    expect(PICKER_GROUPS.map((g) => g.label)).toEqual(['Anime', 'People', 'Animals', 'Buddies', 'Your own']);
    expect(groupRoster([]).map((g) => g.id)).toEqual(['anime', 'people', 'animals', 'buddies', 'own']);
    expect(groupRoster([]).every((g) => g.items.length === 0)).toBe(true);
  });

  it('put a character in its own group, sorted by name', () => {
    const groups = Object.fromEntries(
      groupRoster(roster).map((g) => [g.id, g.items.map((c) => c.def.name)]),
    );
    expect(groups).toEqual({
      anime: ['Fumiriya', 'Shino'],
      people: ['Gus', 'Jonah', 'Maya', 'Mei', 'Priya', 'Theo'],
      animals: ['Biscuit', 'Miso', 'Pretzel'],
      buddies: [],
      own: ['Zed'],
    });
    const withBuddies = groupRoster([...roster, entry('toffee', 'Toffee', 'buddies'), entry('nimbus', 'Nimbus', 'buddies')]);
    expect(withBuddies.find((g) => g.id === 'buddies')!.items.map((c) => c.def.name)).toEqual(['Nimbus', 'Toffee']);
  });

  it('keep an owners own file in "Your own" whatever its kind', () => {
    expect(pickerGroupOf(entry('mine', 'Zed', 'animals', 'user'))).toBe('own');
    expect(pickerGroupOf(entry('pug', 'Biscuit', 'animals'))).toBe('animals');
  });

  it('do not reorder the roster they were given', () => {
    const copy = [...roster];
    groupRoster(roster);
    expect(roster).toEqual(copy);
  });
});

describe('ownerAvatarId', () => {
  it('is the default until the owner picks one, then the pick', () => {
    expect(ownerAvatarId('')).toBe(DEFAULT_OWNER_AVATAR);
    expect(ownerAvatarId('pug')).toBe('pug');
  });

  it('the default avatar is a person (Theo), so the anime man stays in the agents’ draw', () => {
    expect(DEFAULT_OWNER_AVATAR).toBe('theo');
  });
});
