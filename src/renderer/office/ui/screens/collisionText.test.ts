import { describe, expect, it } from 'vitest';
import type { Collision, CollisionChoice } from '@shared/collisions';
import {
  CHOICE_NOTE_MS,
  collisionGroupTitle,
  collisionIds,
  collisionTitle,
  confirmPause,
  fileName,
  firstAndSecond,
  giveLabel,
  groupCollisions,
  latestChoiceNote,
  newCollisions,
  orderCollisions,
  shortPath,
} from './collisionText';

const collision = (id: string, lastTs: number, file = 'C:/p/src/app.ts'): Collision => ({
  id,
  file,
  agents: ['a', 'b'],
  firstTs: 1,
  lastTs,
});

describe('file names and titles', () => {
  it('takes the last segment of either kind of path', () => {
    expect(fileName('C:\\p\\src\\app.ts')).toBe('app.ts');
    expect(fileName('src/app/index.ts')).toBe('index.ts');
    expect(fileName('plain.txt')).toBe('plain.txt');
    expect(fileName('')).toBe('');
  });
  it('says what is happening', () => {
    expect(collisionTitle('src/a/b.ts')).toBe('Two agents are editing b.ts');
  });
  it('shortens a long path from the left', () => {
    expect(shortPath('C:\\Users\\me\\proj\\src\\app\\index.ts')).toBe('…/src/app/index.ts');
    expect(shortPath('src/index.ts')).toBe('src/index.ts');
  });
});

describe('ordering and new ones', () => {
  it('puts the most recent activity first and does not change the input', () => {
    const input = [collision('x', 1), collision('y', 9), collision('z', 5)];
    expect(orderCollisions(input).map((c) => c.id)).toEqual(['y', 'z', 'x']);
    expect(input.map((c) => c.id)).toEqual(['x', 'y', 'z']);
  });

  it('finds the collisions that were not there before', () => {
    const before = collisionIds([collision('x', 1)]);
    expect(newCollisions(before, [collision('x', 2), collision('n', 3)]).map((c) => c.id)).toEqual([
      'n',
    ]);
    expect(newCollisions(new Set(), [])).toEqual([]);
  });

  it('says who wrote first', () => {
    expect(firstAndSecond(collision('x', 1))).toEqual({ first: 'a', second: 'b' });
  });
});

describe('the pause question', () => {
  it('names the agent', () => {
    expect(confirmPause('Scout')).toBe('Stop Scout’s current turn?');
  });
});

describe('latestChoiceNote', () => {
  const choice = (ts: number, agentId = 'a', file = 'src/app.ts'): CollisionChoice => ({
    collisionId: `c${ts}`,
    file,
    agentId,
    ts,
  });
  const names = (id: string) => ({ a: 'Scout', b: 'Mira' })[id as 'a' | 'b'];

  it('shows the newest fresh choice', () => {
    const now = 1_000_000;
    expect(latestChoiceNote([choice(now - 5_000), choice(now - 1_000, 'b')], names, now)).toEqual({
      key: `c${now - 1_000}@${now - 1_000}`,
      ts: now - 1_000,
      text: 'Mira owns app.ts',
    });
  });

  it('is quiet after a minute, with no choices, or for a time in the future', () => {
    const now = 1_000_000;
    expect(latestChoiceNote([choice(now - CHOICE_NOTE_MS)], names, now)).toBeNull();
    expect(latestChoiceNote([], names, now)).toBeNull();
    expect(latestChoiceNote([choice(now + 10 * CHOICE_NOTE_MS)], names, now)).toBeNull();
  });

  it('copes with an agent that is gone', () => {
    expect(latestChoiceNote([choice(100, 'zzz')], names, 200)?.text).toBe('An agent owns app.ts');
  });
});

describe('one card per pair of agents', () => {
  const pair = (
    id: string,
    lastTs: number,
    file: string,
    agents: [string, string] = ['a', 'b'],
  ) => ({
    ...collision(id, lastTs, file),
    agents,
  });

  it('puts every file of the same two agents in one group, newest first, whichever wrote first', () => {
    const groups = groupCollisions([
      pair('1', 10, 'C:/p/NOTES.md'),
      pair('2', 30, 'C:/p/src/app.ts', ['b', 'a']),
      pair('3', 20, 'C:/p/shared.txt'),
      pair('4', 25, 'C:/p/other.ts', ['a', 'c']),
    ]);
    expect(groups.map((g) => g.id)).toEqual(['a|b', 'a|c']);
    expect(groups[0]!.collisions.map((c) => c.id)).toEqual(['2', '3', '1']);
    expect(groups[0]!.agents).toEqual(['b', 'a']);
    expect(groups[0]!.lastTs).toBe(30);
    expect(groups[1]!.collisions).toHaveLength(1);
  });

  it('keeps a single file as a group of one with the old title', () => {
    const [group] = groupCollisions([pair('1', 1, 'src/a/b.ts')]);
    expect(collisionGroupTitle(group!, () => 'x')).toBe('Two agents are editing b.ts');
    expect(giveLabel(1, 'Scout')).toBe('Give to Scout');
  });

  it('names the pair and counts the files when there are several', () => {
    const [group] = groupCollisions([
      pair('1', 1, 'a.ts'),
      pair('2', 2, 'b.ts'),
      pair('3', 3, 'c.ts'),
    ]);
    const names: Record<string, string> = { a: 'Mika', b: 'Atlas' };
    expect(collisionGroupTitle(group!, (id) => names[id])).toBe(
      'Mika and Atlas are editing 3 files',
    );
    expect(giveLabel(3, 'Mika')).toBe('Give all to Mika');
  });

  it('says "an agent" for one that was removed', () => {
    const [group] = groupCollisions([pair('1', 1, 'a.ts'), pair('2', 2, 'b.ts')]);
    expect(collisionGroupTitle(group!, () => undefined)).toBe(
      'An agent and an agent are editing 2 files',
    );
  });
});
