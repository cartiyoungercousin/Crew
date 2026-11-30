// Which character ids leave the machine in a house snapshot

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildHouseSnapshot,
  CUSTOM_CHARACTER_ID,
  type HouseSnapshotSource,
} from '@shared/home/snapshot';
import { starterLayout } from '@shared/home/fixtures';
import { BUDDY_IDS } from '@shared/buddies';
import { agentCharacterId, bundledRosterIds } from './characterIds';

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function assetsWith(ids: string[], extraFolders: string[] = []): string {
  const dir = mkdtempSync(join(tmpdir(), 'crew-roster-'));
  temps.push(dir);
  for (const id of ids) {
    mkdirSync(join(dir, 'characters', id), { recursive: true });
    writeFileSync(join(dir, 'characters', id, `${id}.char.json`), '{}');
  }
  for (const f of extraFolders) mkdirSync(join(dir, 'characters', f), { recursive: true });
  return dir;
}

describe('bundledRosterIds', () => {
  it('lists every shipped character folder that has a definition, the built-in buddies, and nothing else', () => {
    const dir = assetsWith(['vivi', 'shibu'], ['empty-folder']);
    writeFileSync(join(dir, 'characters', 'readme.txt'), 'x');
    expect([...bundledRosterIds(dir)].sort()).toEqual(['shibu', 'vivi', ...BUDDY_IDS].sort());
  });

  it('is only the built-in buddies when there is no characters folder', () => {
    expect([...bundledRosterIds(join(tmpdir(), 'crew-no-such-assets-dir'))].sort()).toEqual(
      [...BUDDY_IDS].sort(),
    );
  });

  it('the shipped roster has every character, uncertain licenses included', () => {
    const roster = bundledRosterIds(join(__dirname, '..', '..', 'assets'));
    for (const id of ['vivi', 'victoria', 'vita', 'shino', 'shibu', 'fumiriya', 'maya', 'theo']) {
      expect(roster.has(id), id).toBe(true);
    }
  });

  it('never lists the reserved custom id as a bundled character', () => {
    expect(bundledRosterIds(assetsWith(['custom', 'mika'])).has(CUSTOM_CHARACTER_ID)).toBe(false);
  });
});

describe('agentCharacterId', () => {
  it('passes the stored roster id through, null when none, and the generic id for a picked VRM', () => {
    expect(agentCharacterId('vivi', false)).toBe('vivi');
    expect(agentCharacterId(null, false)).toBeNull();
    expect(agentCharacterId(undefined, false)).toBeNull();
    expect(agentCharacterId('vivi', true)).toBe(CUSTOM_CHARACTER_ID);
    expect(agentCharacterId(null, true)).toBe(CUSTOM_CHARACTER_ID);
  });
});

describe('what a snapshot says about characters', () => {
  const source = (
    agents: { id: string; name: string; characterId: string | null }[],
  ): HouseSnapshotSource => ({
    day: '2026-11-18',
    revision: 1,
    layout: starterLayout(),
    avatarCharacterId: null,
    agents,
    tasksDoneToday: 0,
    comfort: 0,
  });

  it('exports roster ids, custom for supplied models, and never a path or a folder name', () => {
    const roster = new Set(['vivi', 'shibu']);
    const snap = buildHouseSnapshot(
      source([
        { id: 'a', name: 'A', characterId: 'vivi' },
        { id: 'b', name: 'B', characterId: 'owners-secret-folder' },
        { id: 'c', name: 'C', characterId: 'C:\\Users\\me\\Models\\me.vrm' },
        { id: 'd', name: 'D', characterId: CUSTOM_CHARACTER_ID },
        { id: 'e', name: 'E', characterId: null },
        { id: 'f', name: 'F', characterId: 'shibu' },
      ]),
      { includeNames: false, includeHouseName: false, rosterIds: roster },
    );
    expect(snap.agents.map((a) => a.characterId)).toEqual([
      'vivi',
      'custom',
      'custom',
      'custom',
      null,
      'shibu',
    ]);
    const json = JSON.stringify(snap);
    expect(json).not.toContain('secret');
    expect(json).not.toContain('Users');
    expect(json).not.toContain('.vrm');
  });
});
