import { describe, expect, it } from 'vitest';
import { DEFAULT_PRIVACY, parseHousePrivacy, type HousePrivacy } from './ipc';
import { NEVER_SHARED, summarizeSnapshot, whatWouldBeShared } from './sharing';
import {
  HOUSE_SNAPSHOT_FORMAT,
  PRESENCE_AGENT_KEYS,
  PRESENCE_KEYS,
  SNAPSHOT_AGENT_KEYS,
  SNAPSHOT_ITEM_KEYS,
  SNAPSHOT_KEYS,
  SNAPSHOT_ROOM_KEYS,
  buildHouseSnapshot,
  buildPresenceFrame,
  validateHouseSnapshot,
  type HouseSnapshotV2,
} from './snapshot';

const base: HousePrivacy = { ...DEFAULT_PRIVACY, whitelist: [] };

describe('what would be shared', () => {
  it('covers every field of both documents with a line, and names no field that does not exist', () => {
    const report = whatWouldBeShared(base);
    const covered = new Set(report.shared.flatMap((l) => l.fields));
    for (const f of report.fieldList) {
      // a document field is covered by its own entry or by its parent's ("snapshot.rooms" covers
      // rooms.*)
      const parts = f.split('.');
      const hit = parts.some((_, i) => covered.has(parts.slice(0, parts.length - i).join('.')));
      expect(hit, f).toBe(true);
    }
    const known = new Set(report.fieldList);
    for (const f of covered) expect(known.has(f), f).toBe(true);
  });

  it('is built from the same key lists the validators use', () => {
    const list = whatWouldBeShared(base).fieldList;
    for (const k of SNAPSHOT_KEYS) expect(list).toContain(`snapshot.${k}`);
    for (const k of PRESENCE_KEYS) expect(list).toContain(`presence.${k}`);
    for (const k of PRESENCE_AGENT_KEYS) expect(list).toContain(`presence.agents.${k}`);
    for (const k of SNAPSHOT_ROOM_KEYS) expect(list).toContain(`snapshot.rooms.${k}`);
    for (const k of SNAPSHOT_ITEM_KEYS) expect(list).toContain(`snapshot.rooms.items.${k}`);
    for (const k of SNAPSHOT_AGENT_KEYS) expect(list).toContain(`snapshot.agents.${k}`);
  });

  it('every field of a real snapshot and a real presence frame is on the list (nothing is shared off the list)', () => {
    const snap = buildHouseSnapshot(
      {
        day: '2026-11-18',
        revision: 1,
        layout: {
          revision: 1,
          tier: 'cottage',
          expansions: [],
          rooms: [
            {
              roomId: 'living',
              floorMat: null,
              wallMat: null,
              items: [
                {
                  uid: 'u1',
                  itemId: 'sofa',
                  roomId: 'living',
                  x: 1,
                  z: 1,
                  rot: 0,
                  variant: null,
                  mountY: 1,
                },
              ],
            },
          ],
        } as never,
        avatarCharacterId: null,
        agents: [{ id: 'x', name: 'Scout', characterId: null }],
        houseName: 'Bean',
        tasksDoneToday: 1,
        comfort: 2,
      },
      { includeNames: true, includeHouseName: true, rosterIds: new Set() },
    );
    const frame = buildPresenceFrame({
      revision: 1,
      seq: 1,
      agents: [{ presence: 'working', spot: 0 }],
    });
    const list = new Set(whatWouldBeShared(base).fieldList);
    const seen: string[] = [];
    const walk = (v: unknown, path: string): void => {
      if (Array.isArray(v)) {
        v.forEach((x) => walk(x, path));
        return;
      }
      if (typeof v !== 'object' || v === null) return;
      for (const [k, x] of Object.entries(v)) {
        const p = `${path}.${k}`;
        seen.push(p);
        walk(x, p);
      }
    };
    walk(snap, 'snapshot');
    walk(frame, 'presence');
    expect(seen.length).toBeGreaterThan(20);
    for (const p of seen) {
      const known = list.has(p) || [...list].some((f) => f.startsWith(`${p}.`));
      expect(known, p).toBe(true);
    }
  });

  it('shows agent and house names as off until they are switched on, and says so', () => {
    const off = whatWouldBeShared(base).shared;
    expect(off.find((l) => l.id === 'agent-names')).toMatchObject({ shared: false, optIn: true });
    expect(off.find((l) => l.id === 'house-name')).toMatchObject({ shared: false, optIn: true });
    const on = whatWouldBeShared({
      ...base,
      shareNames: true,
      shareHouseName: true,
      houseName: 'Bean Cottage',
    }).shared;
    expect(on.find((l) => l.id === 'agent-names')?.shared).toBe(true);
    expect(on.find((l) => l.id === 'house-name')).toMatchObject({ shared: true });
    expect(on.find((l) => l.id === 'house-name')?.text).toContain('Bean Cottage');
    // on, but nothing to share yet
    expect(
      whatWouldBeShared({ ...base, shareHouseName: true }).shared.find((l) => l.id === 'house-name')
        ?.shared,
    ).toBe(false);
  });

  it('lists what is never shared, and none of it is a field of either document', () => {
    const report = whatWouldBeShared(base);
    expect(report.never).toEqual([...NEVER_SHARED]);
    const joined = report.never.join(' ').toLowerCase();
    for (const word of ['file paths', 'commands', 'chat', 'tokens', 'beans', 'code'])
      expect(joined, word).toContain(word);
    const fields = report.fieldList.map((f) => f.toLowerCase()).join(' ');
    for (const word of [
      'path',
      'command',
      'chat',
      'token',
      'beans',
      'ledger',
      'wallet',
      'prompt',
      'agentid',
    ])
      expect(fields, word).not.toContain(word);
  });
});

describe('privacy with a house name', () => {
  it('accepts a plain name, trims it, and drops it when empty', () => {
    expect(parseHousePrivacy({ ...base, houseName: '  Bean Cottage ' })?.houseName).toBe(
      'Bean Cottage',
    );
    expect(parseHousePrivacy({ ...base, houseName: '' })).toEqual(base);
    expect(parseHousePrivacy(base)).toEqual(base);
  });

  it('refuses names that could carry a path, a command or too much text', () => {
    for (const houseName of [
      'C:\\Users\\x',
      '../etc',
      'rm -rf /',
      'a'.repeat(25),
      '<b>hi</b>',
      5,
      null,
    ])
      expect(parseHousePrivacy({ ...base, houseName }), String(houseName)).toBeNull();
  });

  it('still refuses unknown keys and non-handle whitelist entries', () => {
    expect(parseHousePrivacy({ ...base, path: 'C:\\x' })).toBeNull();
    expect(parseHousePrivacy({ ...base, whitelist: ['C:\\Users\\sam'] })).toBeNull();
    expect(parseHousePrivacy({ ...base, whitelist: ['sam demo'] })).toBeNull();
    expect(parseHousePrivacy({ ...base, whitelist: ['sam-demo', 'sam-demo'] })?.whitelist).toEqual([
      'sam-demo',
    ]);
  });
});

describe('summarizeSnapshot', () => {
  const snapshot: HouseSnapshotV2 = {
    format: HOUSE_SNAPSHOT_FORMAT,
    version: 2,
    day: '2026-11-18',
    revision: 3,
    tier: 'cottage',
    style: 'cottage',
    expansions: [],
    rooms: [
      {
        roomId: 'living',
        floorMat: null,
        wallMat: null,
        items: [
          { itemId: 'sofa', x: 1, z: 1, rot: 0, variant: null },
          { itemId: 'sofa', x: 2, z: 1, rot: 0, variant: null },
          { itemId: 'plant', x: 3, z: 1, rot: 0, variant: null },
        ],
      },
      { roomId: 'kitchen', floorMat: null, wallMat: null, items: [] },
    ],
    avatar: { characterId: 'mika' },
    agents: [
      { slot: 0, characterId: null },
      { slot: 1, characterId: 'ren', name: 'Scout' },
    ],
    today: { tasksDone: 7 },
    comfort: 99,
    houseName: 'Bean',
  };

  it('counts rooms, decor and its kinds, and carries the characters, comfort and names across', () => {
    expect(validateHouseSnapshot(snapshot).ok).toBe(true);
    expect(summarizeSnapshot(snapshot, 'Cottage', null)).toEqual({
      tierName: 'Cottage',
      day: '2026-11-18',
      rooms: 2,
      decorCount: 3,
      decorKinds: 2,
      avatar: 'mika',
      characters: [
        { slot: 0, characterId: null },
        { slot: 1, characterId: 'ren', name: 'Scout' },
      ],
      states: null,
      comfort: 99,
      tasksDone: 7,
      houseName: 'Bean',
    });
  });
});
