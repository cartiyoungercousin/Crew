import { describe, expect, it } from 'vitest';
import { starterLayout } from './fixtures';
import { TIER_IDS } from './blueprint';
import {
  HOUSE_SNAPSHOT_FORMAT,
  MAX_SNAPSHOT_ROOMS,
  PRESENCE_MAX_BYTES,
  SNAPSHOT_MAX_BYTES,
  buildHouseSnapshot,
  buildPresenceFrame,
  coarseState,
  readSnapshot,
  suspiciousStrings,
  validateHouseSnapshot,
  validatePresenceFrame,
  validateSnapshotV1,
  type HouseSnapshotOptions,
  type HouseSnapshotSource,
} from './snapshot';
import { PRESENCE_STATES } from '../house/presence';

const source = (): HouseSnapshotSource => ({
  day: '2026-11-18',
  revision: 7,
  layout: starterLayout(),
  avatarCharacterId: 'vita',
  houseName: 'Mika House',
  agents: [
    { id: 'agent-8f2c', name: 'Mika', characterId: 'shibu' },
    { id: 'agent-11aa', name: 'C:\\Users\\you\\secret', characterId: 'C:/Users/me/custom.vrm' },
  ],
  tasksDoneToday: 3,
  comfort: 41.6,
});
const opts = (includeNames = false, includeHouseName = false): HouseSnapshotOptions => ({
  includeNames,
  includeHouseName,
  rosterIds: new Set(['vita', 'shibu']),
});

describe('house snapshot v2', () => {
  it('builds a valid, small snapshot with ids, slots and numbers only', () => {
    const s = buildHouseSnapshot(source(), opts());
    const json = JSON.stringify(s);
    const v = validateHouseSnapshot(s, json.length);
    expect(v.ok ? [] : v.issues).toEqual([]);
    expect(s).toMatchObject({
      format: HOUSE_SNAPSHOT_FORMAT,
      version: 2,
      day: '2026-11-18',
      revision: 7,
      tier: 'cottage',
      style: 'cottage',
    });
    expect(s.agents).toEqual([
      { slot: 0, characterId: 'shibu' },
      { slot: 1, characterId: 'custom' },
    ]);
    expect(s.comfort).toBe(42);
    expect(s.houseName).toBeUndefined();
    expect(json.length).toBeLessThan(SNAPSHOT_MAX_BYTES);
    expect('ownedDecor' in s).toBe(false);
    expect(suspiciousStrings(s)).toEqual([]);
  });

  it('redacts agent ids, paths, custom VRMs, the ledger and (by default) every name', () => {
    const text = JSON.stringify(buildHouseSnapshot(source(), opts()));
    for (const bad of [
      'agent-8f2c',
      'agent-11aa',
      'Mika',
      'Users',
      'custom.vrm',
      'secret',
      'beans',
      'ledger',
      'wallet',
      'token',
      'prompt',
      'workspace',
      'desk-a', // placed-item uids never travel
    ]) {
      expect(text.toLowerCase()).not.toContain(bad.toLowerCase());
    }
    expect(suspiciousStrings(JSON.parse(text))).toEqual([]);
  });

  it('includes plain names only when the owner opts in, and never path-like ones', () => {
    const s = buildHouseSnapshot(source(), opts(true, true));
    expect(s.agents[0]!.name).toBe('Mika');
    expect(s.agents[1]!.name).toBeUndefined();
    expect(s.houseName).toBe('Mika House');
    expect(validateHouseSnapshot(s).ok).toBe(true);
    expect(suspiciousStrings(s)).toEqual([]);
    const named = { ...source(), houseName: 'C:\\evil' };
    expect(buildHouseSnapshot(named, opts(true, true)).houseName).toBeUndefined();
  });

  it('leaves out the rooms of unfitted shell floors', () => {
    const src = { ...source(), omitRoomIds: new Set(['work']) };
    expect(buildHouseSnapshot(src, opts()).rooms).toEqual([]);
  });

  it('the validator refuses unknown fields, smuggled text and oversize files', () => {
    const s = buildHouseSnapshot(source(), opts()) as unknown as Record<string, unknown>;
    expect(validateHouseSnapshot({ ...s, chat: ['hello'] }).ok).toBe(false);
    expect(validateHouseSnapshot({ ...s, tier: 'mansion' }).ok).toBe(false);
    expect(validateHouseSnapshot({ ...s, style: 'villa' }).ok).toBe(false);
    expect(validateHouseSnapshot({ ...s, ledger: [] }).ok).toBe(false);
    expect(validateHouseSnapshot({ ...s, houseName: 'rm -rf /' }).ok).toBe(false);
    const agents = (s.agents as Record<string, unknown>[]).map((a) => ({
      ...a,
      command: 'rm -rf /',
    }));
    expect(validateHouseSnapshot({ ...s, agents }).ok).toBe(false);
    const agents2 = (s.agents as Record<string, unknown>[]).map((a) => ({
      ...a,
      state: 'working',
    }));
    expect(validateHouseSnapshot({ ...s, agents: agents2 }).ok).toBe(false); // v1 field
    const rooms = JSON.parse(JSON.stringify(s.rooms)) as { items: Record<string, unknown>[] }[];
    rooms[0]!.items[0]!.itemId = '../../etc/passwd';
    expect(validateHouseSnapshot({ ...s, rooms }).ok).toBe(false);
    expect(validateHouseSnapshot(s, SNAPSHOT_MAX_BYTES + 1).ok).toBe(false);
    expect(suspiciousStrings({ a: 'C:\\x', b: 'ok-id', name: 'x' })).toEqual(['a']);
  });

  it('limits: 16 agents, 128 rooms, 400 items per room, 24-character names', () => {
    const s = buildHouseSnapshot(source(), opts(true)) as unknown as Record<string, unknown>;
    const many = Array.from({ length: 17 }, (_, i) => ({ slot: i, characterId: null }));
    expect(validateHouseSnapshot({ ...s, agents: many }).ok).toBe(false);
    const rooms = Array.from({ length: MAX_SNAPSHOT_ROOMS + 1 }, (_, i) => ({
      roomId: `r${i}`,
      floorMat: null,
      wallMat: null,
      items: [],
    }));
    expect(validateHouseSnapshot({ ...s, rooms }).ok).toBe(false);
    const items = Array.from({ length: 401 }, () => ({
      itemId: 'plant',
      x: 1,
      z: 1,
      rot: 0,
      variant: null,
    }));
    expect(
      validateHouseSnapshot({
        ...s,
        rooms: [{ roomId: 'work', floorMat: null, wallMat: null, items }],
      }).ok,
    ).toBe(false);
    const long = [{ slot: 0, characterId: null, name: 'x'.repeat(25) }];
    expect(validateHouseSnapshot({ ...s, agents: long }).ok).toBe(false);
  });

  it('incoming data passes the same checks: unknown catalog items and rooms are refused', () => {
    const s = buildHouseSnapshot(source(), opts());
    expect(validateHouseSnapshot(s, undefined, { knownItem: (id) => id === 'desk' }).ok).toBe(
      false,
    );
    expect(
      validateHouseSnapshot(s, undefined, { knownItem: () => true, knownRoom: () => true }).ok,
    ).toBe(true);
    expect(validateHouseSnapshot(s, undefined, { knownRoom: () => false }).ok).toBe(false);
  });

  it('a hostile snapshot cannot carry the data the app never shares', () => {
    const s = buildHouseSnapshot(source(), opts(true)) as unknown as Record<string, unknown>;
    const hostile = [
      { ...s, agents: [{ slot: 0, characterId: 'C:\\Users\\x', name: 'ok' }] },
      { ...s, agents: [{ slot: 0, characterId: null, name: '<script>' }] },
      { ...s, avatar: { characterId: 'a/b' } },
      { ...s, rooms: [{ roomId: 'a b', floorMat: null, wallMat: null, items: [] }] },
      { ...s, day: '2026-11-18T12:30:00Z' },
      { ...s, today: { tasksDone: 3, tokens: 9 } },
      { ...s, expansions: ['https://evil.example'] },
    ];
    for (const h of hostile) expect(validateHouseSnapshot(h).ok).toBe(false);
  });

  it('every tier id builds a valid snapshot', () => {
    for (const tier of TIER_IDS) {
      const layout = { ...starterLayout(), tier };
      expect(validateHouseSnapshot(buildHouseSnapshot({ ...source(), layout }, opts())).ok).toBe(
        true,
      );
    }
  });
});

describe('presence frame v1', () => {
  const frame = () =>
    buildPresenceFrame({
      revision: 7,
      seq: 12,
      agents: [
        { presence: 'working', spot: 2 },
        { presence: 'waiting', spot: 2 },
        { presence: 'sleeping', spot: null },
      ],
    });

  it('is whitelist-built and valid, with slots, a coarse state and a spot index only', () => {
    const f = frame();
    expect(f).toEqual({
      format: 'crew-house-presence',
      version: 1,
      revision: 7,
      seq: 12,
      agents: [
        { slot: 0, presence: 'working', spot: 2 },
        { slot: 1, presence: 'waiting', spot: 2 },
        { slot: 2, presence: 'sleeping', spot: null },
      ],
    });
    const json = JSON.stringify(f);
    expect(validatePresenceFrame(f, json.length).ok).toBe(true);
    expect(suspiciousStrings(f)).toEqual([]);
    expect(json).not.toMatch(/name|path|command|token|chat|agentId/i);
  });

  it('stays far under 2 KB even with 16 agents', () => {
    const big = buildPresenceFrame({
      revision: 99999,
      seq: 9999999,
      agents: Array.from({ length: 16 }, (_, i) => ({
        presence: PRESENCE_STATES[i % 5]!,
        spot: 300 + i,
      })),
    });
    const bytes = JSON.stringify(big).length;
    expect(bytes).toBeLessThan(PRESENCE_MAX_BYTES);
    expect(validatePresenceFrame(big, bytes).ok).toBe(true);
    expect(
      buildPresenceFrame({
        revision: 1,
        seq: 1,
        agents: Array.from({ length: 20 }, () => ({ presence: 'idle', spot: 0 })),
      }).agents,
    ).toHaveLength(16);
  });

  it('the validator refuses oversize, unknown fields, free-text presence and bad spots', () => {
    const f = frame() as unknown as Record<string, unknown>;
    expect(validatePresenceFrame(f, PRESENCE_MAX_BYTES + 1).ok).toBe(false);
    expect(validatePresenceFrame({ ...f, extra: 1 }).ok).toBe(false);
    const agents = (f.agents as Record<string, unknown>[]).map((a) => ({ ...a }));
    agents[0]!.presence = 'editing src/secret.ts';
    expect(validatePresenceFrame({ ...f, agents }).ok).toBe(false);
    const named = (f.agents as Record<string, unknown>[]).map((a) => ({ ...a, name: 'Mika' }));
    expect(validatePresenceFrame({ ...f, agents: named }).ok).toBe(false);
    const spot = (f.agents as Record<string, unknown>[]).map((a) => ({ ...a, spot: -1 }));
    expect(validatePresenceFrame({ ...f, agents: spot }).ok).toBe(false);
    const gap = [{ slot: 3, presence: 'idle', spot: null }];
    expect(validatePresenceFrame({ ...f, agents: gap }).ok).toBe(false);
    expect(validatePresenceFrame({ ...f, version: 2 }).ok).toBe(false);
  });

  it('the builder clamps nonsense spots to null and counters to whole numbers', () => {
    const f = buildPresenceFrame({
      revision: 1.9,
      seq: -4,
      agents: [
        { presence: 'idle', spot: 5000 },
        { presence: 'idle', spot: 1.5 },
      ],
    });
    expect(f.revision).toBe(1);
    expect(f.seq).toBe(0);
    expect(f.agents.map((a) => a.spot)).toEqual([null, null]);
  });
});

describe('v1 snapshots are read-only', () => {
  const v1 = {
    format: 'crew-home-snapshot',
    version: 1,
    day: '2026-11-18',
    tier: 'studio',
    expansions: [],
    rooms: [
      {
        roomId: 'work',
        floorMat: null,
        wallMat: null,
        items: [{ itemId: 'desk', x: 2, z: 2, rot: 0, variant: null }],
      },
    ],
    ownedDecor: ['desk'],
    avatar: { characterId: 'vita' },
    agents: [{ slot: 0, characterId: 'shibu', state: 'working', desk: 0, name: 'Mika' }],
    today: { tasksDone: 2 },
    comfort: 10,
  };

  it('still validates as v1 and maps to the Cottage for the viewer', () => {
    expect(validateSnapshotV1(v1).ok).toBe(true);
    const r = readSnapshot(v1);
    expect(r.ok && r.version).toBe(1);
    if (!r.ok) return;
    expect(r.snapshot).toMatchObject({ version: 2, tier: 'cottage', style: 'cottage', rooms: [] });
    expect(r.snapshot.agents).toEqual([{ slot: 0, characterId: 'shibu', name: 'Mika' }]);
    expect(validateHouseSnapshot(r.snapshot).ok).toBe(true);
  });

  it('a v1 file is held to the v1 rules (unknown fields refused)', () => {
    expect(readSnapshot({ ...v1, chat: 'hi' }).ok).toBe(false);
    expect(readSnapshot({ ...v1, tier: 'mansion' }).ok).toBe(false);
  });

  it('readSnapshot reads v2 as it is and refuses unknown versions', () => {
    const s = buildHouseSnapshot(source(), opts());
    const r = readSnapshot(s);
    expect(r.ok && r.version).toBe(2);
    expect(readSnapshot({ ...s, version: 3 }).ok).toBe(false);
    expect(readSnapshot('nope').ok).toBe(false);
  });

  it('maps every visual state to a coarse v1 state', () => {
    expect(coarseState('thinking')).toBe('thinking');
    expect(coarseState('running')).toBe('working');
    expect(coarseState('error')).toBe('waiting');
    expect(coarseState('done')).toBe('done');
    expect(coarseState('idle')).toBe('idle');
  });
});
