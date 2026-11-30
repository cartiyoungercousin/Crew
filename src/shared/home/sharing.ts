// What a Crew House would share with a visitor, in plain words, and a read-only summary of a
// snapshot file.

import type { HousePrivacy, SnapshotSummary } from './ipc';
import {
  PRESENCE_AGENT_KEYS,
  PRESENCE_KEYS,
  SNAPSHOT_AGENT_KEYS,
  SNAPSHOT_AVATAR_KEYS,
  SNAPSHOT_ITEM_KEYS,
  SNAPSHOT_KEYS,
  SNAPSHOT_ROOM_KEYS,
  SNAPSHOT_TODAY_KEYS,
  type HouseSnapshotV2,
} from './snapshot';

export interface SharedLine {
  id: string;
  // short heading ("House layout").
  label: string;
  text: string;
  fields: string[];
  // False for lines the user has not opted in to (names): shown, but marked as not shared.
  shared: boolean;
  optIn: boolean;
}

export interface SharingReport {
  shared: SharedLine[];
  never: string[];
  fieldList: string[];
}

export const NEVER_SHARED = [
  'Code or file contents',
  'File paths and project folders',
  'Commands and chat messages',
  'Tokens and usage',
  'Beans, purchases and the ledger',
  'Agent ids, activity labels and exact times (only the day)',
] as const;

const snap = (keys: readonly string[]): string[] => keys.map((k) => `snapshot.${k}`);

export function whatWouldBeShared(privacy: HousePrivacy): SharingReport {
  const shared: SharedLine[] = [
    {
      id: 'format',
      label: 'File format',
      text: 'The format name and version, so the file can be read.',
      fields: snap(['format', 'version']),
      shared: true,
      optIn: false,
    },
    {
      id: 'layout',
      label: 'House layout',
      text: 'The house size and look, its rooms, and every decor item: its catalog id, where it stands, which way it faces, and the floor and wall paint.',
      fields: [
        ...snap(['tier', 'style', 'expansions', 'rooms']),
        ...SNAPSHOT_ROOM_KEYS.map((k) => `snapshot.rooms.${k}`),
        ...SNAPSHOT_ITEM_KEYS.map((k) => `snapshot.rooms.items.${k}`),
      ],
      shared: true,
      optIn: false,
    },
    {
      id: 'characters',
      label: 'Characters',
      text: 'Which bundled character you and each agent look like, by id. A model you supplied yourself is only called "custom", never named. Agents are numbered, never identified.',
      fields: [
        'snapshot.avatar',
        'snapshot.avatar.characterId',
        'snapshot.agents',
        'snapshot.agents.slot',
        'snapshot.agents.characterId',
      ],
      shared: true,
      optIn: false,
    },
    {
      id: 'states',
      label: 'Coarse states',
      text: 'For each agent number: working, waiting, idle, sleeping or offline, and a seat number. Nothing about what the agent is working on.',
      fields: [
        ...PRESENCE_KEYS.map((k) => `presence.${k}`),
        ...PRESENCE_AGENT_KEYS.map((k) => `presence.agents.${k}`),
      ],
      shared: true,
      optIn: false,
    },
    {
      id: 'counts',
      label: 'Daily counts',
      text: 'The day (no clock time), how many tasks were finished today, and the house Comfort score.',
      fields: snap(['day', 'revision', 'today', 'today.tasksDone', 'comfort']),
      shared: true,
      optIn: false,
    },
    {
      id: 'agent-names',
      label: 'Agent names',
      text: privacy.shareNames
        ? 'On: each agent is shown by its name.'
        : 'Off: agents are shown by number only.',
      fields: ['snapshot.agents.name'],
      shared: privacy.shareNames,
      optIn: true,
    },
    {
      id: 'house-name',
      label: 'House name',
      text: privacy.shareHouseName
        ? privacy.houseName
          ? `On: the house is named "${privacy.houseName}".`
          : 'On, but no house name is set, so nothing is shared.'
        : 'Off: the house has no name in the file.',
      fields: ['snapshot.houseName'],
      shared: privacy.shareHouseName && !!privacy.houseName,
      optIn: true,
    },
  ];
  const fieldList = [
    ...snap(SNAPSHOT_KEYS),
    ...snap(SNAPSHOT_ROOM_KEYS.map((k) => `rooms.${k}`)),
    ...snap(SNAPSHOT_ITEM_KEYS.map((k) => `rooms.items.${k}`)),
    ...snap(SNAPSHOT_AGENT_KEYS.map((k) => `agents.${k}`)),
    ...snap(SNAPSHOT_AVATAR_KEYS.map((k) => `avatar.${k}`)),
    ...snap(SNAPSHOT_TODAY_KEYS.map((k) => `today.${k}`)),
    ...PRESENCE_KEYS.map((k) => `presence.${k}`),
    ...PRESENCE_AGENT_KEYS.map((k) => `presence.agents.${k}`),
  ];
  return { shared, never: [...NEVER_SHARED], fieldList };
}

// "3 rooms", "1 room".
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function summarizeSnapshot(
  s: HouseSnapshotV2,
  tierName: string,
  states: string[] | null,
): SnapshotSummary {
  const kinds = new Set<string>();
  let decorCount = 0;
  for (const room of s.rooms)
    for (const item of room.items) {
      decorCount++;
      kinds.add(item.itemId);
    }
  return {
    tierName,
    day: s.day,
    rooms: s.rooms.length,
    decorCount,
    decorKinds: kinds.size,
    avatar: s.avatar.characterId,
    characters: s.agents.map((a) => ({
      slot: a.slot,
      characterId: a.characterId,
      ...(a.name !== undefined ? { name: a.name } : {}),
    })),
    states,
    comfort: s.comfort,
    tasksDone: s.today.tasksDone,
    ...(s.houseName !== undefined ? { houseName: s.houseName } : {}),
  };
}
