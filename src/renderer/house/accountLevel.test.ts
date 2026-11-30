// Crew House is one house per account, independent of rooms (projects): the agents of EVERY room
// live in it.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  MAX_AGENTS_PER_ROOM,
  MAX_RENDERED_AGENTS,
  houseResidents,
  type AdapterKind,
} from '@shared/agent';

const agent = (id: string, adapter: AdapterKind = 'mock') => ({ id, config: { adapter } });

describe('houseResidents', () => {
  it('keeps the agents of every room: more than one room holds', () => {
    const rooms = 2;
    const all = Array.from({ length: rooms * MAX_AGENTS_PER_ROOM }, (_, i) => agent(`a${i}`));
    expect(all.length).toBeGreaterThan(MAX_AGENTS_PER_ROOM);
    expect(houseResidents(all)).toHaveLength(all.length);
  });

  it('puts the owner’s own agents before terminal sessions and keeps their order', () => {
    const list = [agent('t1', 'external'), agent('a1'), agent('t2', 'external'), agent('a2')];
    expect(houseResidents(list).map((a) => a.id)).toEqual(['a1', 'a2', 't1', 't2']);
  });

  it('never drops anybody: past the render cap the rest are still residents', () => {
    const own = Array.from({ length: MAX_RENDERED_AGENTS + 20 }, (_, i) => agent(`a${i}`));
    const list = [agent('t0', 'external'), ...own];
    const kept = houseResidents(list).map((a) => a.id);
    expect(kept).toHaveLength(list.length);
    expect(kept).toContain('t0');
  });
});

describe('the house renderer is not room scoped', () => {
  const root = resolve(__dirname);
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) return files(full);
      return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
    });

  it('never reads the room-filtered stores or the per-room seat split', () => {
    for (const file of files(root)) {
      const code = readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '');
      expect(code, file).not.toMatch(
        /roomStores|useRoomAgents|useCurrentRoom|agentsInRoom|splitSeats/,
      );
    }
  });

  it('the presence director seats the whole roster through houseResidents', () => {
    const director = readFileSync(join(root, 'agents', 'PresenceDirector.ts'), 'utf8');
    expect(director).toMatch(/houseResidents\(agentStore\.getAll\(\)\)/);
  });
});
