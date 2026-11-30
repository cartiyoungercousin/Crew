// "Meet the new cast": who is offered a new look, what they get, and who is never touched

import { describe, expect, it } from 'vitest';
import type { PoolCharacter } from './assign';
import { CAST_VERSION } from '@shared/character';
import { SHIPPED_CAST } from './castFixture.testutil';
import {
  NEW_FACES,
  answeredCastVersion,
  castCard,
  castRefreshCandidates,
  effectiveSource,
  outOfDefaultPool,
  planCastRefresh,
  planShuffleRepeats,
  repeatCandidates,
  type CastAgent,
} from './castRefresh';

const roster: PoolCharacter[] = [...SHIPPED_CAST, { id: 'mine', source: 'user', group: 'own' }];
const agent = (
  id: string,
  characterId: string | null,
  source: CastAgent['source'] = undefined,
): CastAgent => ({ id, characterId, source });
const base = { roster, excluded: [], favorites: [], accepted: [], included: [], reserved: [] };

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('provenance', () => {
  it('uses what was stored', () => {
    expect(effectiveSource(agent('a', 'shino', 'owner'))).toBe('owner');
    expect(effectiveSource(agent('a', 'theo', 'random'))).toBe('random');
  });

  it('reads an unknown provenance as random only for the legacy VRoid samples', () => {
    for (const id of ['shino', 'shibu', 'vivi', 'victoria', 'vita'])
      expect(effectiveSource(agent('a', id, null)), id).toBe('random');
    expect(effectiveSource(agent('a', 'theo', null))).toBe('owner');
    expect(effectiveSource(agent('a', 'fumiriya', undefined))).toBe('owner');
    expect(effectiveSource(agent('a', 'mine', null))).toBe('owner');
    expect(effectiveSource(agent('a', null, null))).toBe('owner');
  });

  it('knows which characters are out of the default pool, and an opt-in puts one back', () => {
    const by = (id: string) => roster.find((c) => c.id === id);
    expect(outOfDefaultPool(by('shino'), [])).toBe(true);
    expect(outOfDefaultPool(by('shino'), ['shino'])).toBe(false);
    expect(outOfDefaultPool(by('theo'), [])).toBe(false);
    expect(outOfDefaultPool(undefined, [])).toBe(false);
  });
});

describe('who is offered a new look', () => {
  it('an agent with an out-of-pool character the owner never chose', () => {
    const agents = [
      agent('a1', 'shino', 'random'),
      agent('a2', 'vivi', null),
      agent('a3', 'victoria', 'owner'), // the user picked her
      agent('a4', 'theo', 'random'), // in the pool: nothing to refresh
      agent('a5', 'mine', null), // the user's own file
      agent('a6', null, null),
    ];
    expect(castRefreshCandidates({ agents, roster, included: [] })).toEqual(['a1', 'a2']);
  });

  it('a character the owner opted back into the pool is not offered', () => {
    const agents = [agent('a1', 'shino', 'random'), agent('a2', 'vita', 'random')];
    expect(castRefreshCandidates({ agents, roster, included: ['shino'] })).toEqual(['a2']);
  });

  it('nobody to offer when the crew is already the new cast', () => {
    const agents = [agent('a1', 'theo', 'random'), agent('a2', 'pug', 'random')];
    expect(castRefreshCandidates({ agents, roster, included: [] })).toEqual([]);
    expect(planCastRefresh({ ...base, agents }).size).toBe(0);
  });

  it('a buddy, or any other pick-only character outside the older set, is never "drawn from the older set"', () => {
    const withBuddies: PoolCharacter[] = [
      ...roster,
      { id: 'toffee', source: 'bundled', inRandomPool: false, group: 'buddies' },
      { id: 'nimbus', source: 'bundled', inRandomPool: false, group: 'buddies' },
      { id: 'otter', source: 'bundled', inRandomPool: false, group: 'animals' },
    ];
    // a new agent made with a character from the form is stored as 'random' (the draw's): still not
    // the older set
    const agents = [
      agent('a1', 'toffee', 'random'),
      agent('a2', 'nimbus', null),
      agent('a3', 'otter', 'random'),
      agent('a4', 'mine', 'random'),
    ];
    expect(castRefreshCandidates({ agents, roster: withBuddies, included: [] })).toEqual([]);
    const card = castCard({
      answered: 0,
      agents,
      roster: withBuddies,
      excluded: [],
      favorites: [],
      accepted: [],
      included: [],
      reserved: [],
    });
    expect(card?.kind).not.toBe('older');
    // a real older-set agent next to them is still offered, alone
    expect(
      castRefreshCandidates({
        agents: [...agents, agent('a5', 'shino', 'random')],
        roster: withBuddies,
        included: [],
      }),
    ).toEqual(['a5']);
  });

  it('a character that is not in the roster at all is left alone', () => {
    expect(
      castRefreshCandidates({ agents: [agent('a', 'ghost', 'random')], roster, included: [] }),
    ).toEqual([]);
  });
});

describe('what a refresh does', () => {
  it('deals only the candidates new characters from the default pool, in the curated order, and nobody else changes', () => {
    const agents = [
      agent('a1', 'shino', 'random'),
      agent('a2', 'shibu', 'random'),
      agent('a3', 'vivi', null),
      agent('a4', 'victoria', 'owner'),
      agent('a5', 'vita', 'random'),
    ];
    const picks = planCastRefresh({ ...base, agents, random: seeded(1) });
    expect([...picks.keys()]).toEqual(['a1', 'a2', 'a3', 'a5']);
    // the first is the anime man
    expect([...picks.values()]).toEqual(['fumiriya', 'pug', 'maya', 'theo']);
    // the user's pick keeps her
    expect(picks.has('a4')).toBe(false);
  });

  it('never deals an anime girl, never two anime characters in a row, and avoids characters others already have', () => {
    for (let seed = 1; seed < 40; seed++) {
      const agents = [
        agent('k1', 'theo', 'random'),
        agent('a1', 'shino', 'random'),
        agent('a2', 'shibu', 'random'),
        agent('k2', 'fumiriya', 'owner'),
        agent('a3', 'vivi', 'random'),
        agent('a4', 'vita', 'random'),
      ];
      const picks = planCastRefresh({ ...base, agents, random: seeded(seed) });
      expect(picks.size).toBe(4);
      const after = agents.map((a) => picks.get(a.id) ?? a.characterId!);
      for (const id of picks.values())
        expect(['shino', 'shibu', 'vivi', 'victoria', 'vita']).not.toContain(id);
      // Theo and Fumiriya are held by the others: the first two new looks are the next in the order
      // (the pug, Maya)
      if (seed === 1) expect(after.slice(1, 3)).toEqual(['pug', 'maya']);
      for (let i = 1; i < after.length; i++) {
        const anime = (id: string) => roster.find((c) => c.id === id)?.group === 'anime';
        expect(anime(after[i - 1]!) && anime(after[i]!), `seed ${seed}: ${after.join(',')}`).toBe(
          false,
        );
      }
    }
  });

  it('never deals the owner avatar (reserved) when anything else is free', () => {
    const agents = [agent('a1', 'shino', 'random'), agent('a2', 'shibu', 'random')];
    const picks = planCastRefresh({ ...base, agents, reserved: ['theo'] });
    expect([...picks.values()]).toEqual(['fumiriya', 'pug']);
  });

  it('honours the owner favourites, exclusions and opt-ins', () => {
    const agents = [agent('a1', 'shino', 'random'), agent('a2', 'shibu', 'random')];
    const picks = planCastRefresh({
      ...base,
      agents,
      favorites: ['cat'],
      excluded: ['pug', 'maya'],
      random: seeded(2),
    });
    expect([...picks.values()]).toEqual(['cat', 'fumiriya']);
  });
});

const cardBase = {
  roster,
  excluded: [],
  favorites: [],
  accepted: [],
  included: [],
  reserved: ['jonah'],
};

describe('the answered cast version', () => {
  it('is castVersion when set, else 2 for the earlier yes/no card, else 0', () => {
    expect(answeredCastVersion({ refreshed: false, version: 0 })).toBe(0);
    expect(answeredCastVersion({ refreshed: true, version: 0 })).toBe(2);
    expect(answeredCastVersion({ refreshed: true, version: 3 })).toBe(3);
    expect(answeredCastVersion({ refreshed: false, version: 3 })).toBe(3);
  });
  it('this build is version 3, and the roster really has the new faces', () => {
    expect(CAST_VERSION).toBe(3);
    for (const id of NEW_FACES)
      expect(
        roster.some((c) => c.id === id),
        id,
      ).toBe(true);
  });
});

describe('repeats a shuffle may move', () => {
  it('names later random holders of a character, never the earliest holder or an owner pick', () => {
    const agents = [
      agent('a1', 'theo', 'random'),
      agent('a2', 'theo', 'random'),
      agent('a3', 'pug', 'owner'),
      agent('a4', 'pug', 'random'),
      agent('a5', 'maya', 'random'),
    ];
    expect(repeatCandidates({ agents, roster })).toEqual(['a2', 'a4']);
  });

  it('the owner pick keeps the face even when a random agent came first', () => {
    const agents = [agent('a1', 'theo', 'random'), agent('a2', 'theo', 'owner')];
    expect(repeatCandidates({ agents, roster })).toEqual(['a1']);
  });

  it('an agent wearing the owner avatar character is a repeat of it', () => {
    const agents = [agent('a1', 'jonah', 'random'), agent('a2', 'pug', 'random')];
    expect(repeatCandidates({ agents, roster, reserved: ['jonah'] })).toEqual(['a1']);
    expect(repeatCandidates({ agents, roster })).toEqual([]);
  });

  it('plans moves onto unused characters only, as many as there are free', () => {
    const agents = [
      agent('a1', 'theo', 'random'),
      agent('a2', 'theo', 'random'),
      agent('a3', 'theo', 'random'),
    ];
    const picks = planShuffleRepeats({ ...cardBase, agents, random: seeded(1) });
    expect([...picks.keys()]).toEqual(['a2', 'a3']);
    expect([...picks.values()]).toEqual(['fumiriya', 'pug']);
    const used = new Set(['theo', ...picks.values()]);
    expect(used.size).toBe(3);
    // nobody gets the user's avatar while others are free
    expect([...picks.values()]).not.toContain('jonah');
  });

  it('moves nobody when nothing is free', () => {
    const everyone = roster
      .filter((c) => c.group !== 'own' && c.id !== 'jonah')
      .map((c, i) => agent(`u${i}`, c.id, 'owner'));
    const agents = [...everyone, agent('dup', 'theo', 'random')];
    // every character in the pool is taken (the anime girls are out of the pool)
    expect(planShuffleRepeats({ ...cardBase, agents }).size).toBe(0);
  });
});

describe('which card is shown', () => {
  const twins = [agent('a1', 'theo', 'random'), agent('a2', 'theo', 'random')];
  const fresh = [agent('a1', 'theo', 'random'), agent('a2', 'pug', 'random')];
  const older = [agent('a1', 'shino', 'random'), agent('a2', 'theo', 'random')];

  it('never at or above the current version, and never with no crew', () => {
    for (const answered of [3, 4]) {
      expect(castCard({ ...cardBase, answered, agents: twins })).toBeNull();
      expect(castCard({ ...cardBase, answered, agents: older })).toBeNull();
    }
    for (const answered of [0, 2])
      expect(castCard({ ...cardBase, answered, agents: [] })).toBeNull();
  });

  it('the older-set card is only for agents drawn from the older set, and only while nothing was answered', () => {
    expect(castCard({ ...cardBase, answered: 0, agents: older })).toEqual({
      kind: 'older',
      agentIds: ['a1'],
    });
    // after the version-2 card was answered, an agent the user kept is not offered again
    const card = castCard({ ...cardBase, answered: 2, agents: older });
    expect(card?.kind).toBe('newFaces');
  });

  it('a brand-new install (nothing answered, nobody sharing a face) sees no card', () => {
    expect(castCard({ ...cardBase, answered: 0, agents: fresh })).toBeNull();
    expect(castCard({ ...cardBase, answered: 0, agents: [] })).toBeNull();
  });

  it('nothing answered but a crew with repeats and unused characters: the new-faces card with the shuffle', () => {
    const card = castCard({ ...cardBase, answered: 0, agents: twins });
    expect(card).toEqual({
      kind: 'newFaces',
      agentIds: ['a2'],
      joined: ['jonah', 'priya', 'gus', 'mei', 'dog'],
    });
  });

  it('a crew whose repeats were all picked by the owner has nothing to shuffle: no card unless the version-2 card was answered', () => {
    const picked = [agent('a1', 'theo', 'owner'), agent('a2', 'theo', 'owner')];
    expect(castCard({ ...cardBase, answered: 0, agents: picked })).toBeNull();
    expect(castCard({ ...cardBase, answered: 2, agents: picked })).toEqual({
      kind: 'newFaces',
      agentIds: [],
      joined: [...NEW_FACES],
    });
  });

  it('the owner who answered the version-2 card sees "new faces" once, informational when there is nothing to shuffle', () => {
    expect(castCard({ ...cardBase, answered: 2, agents: fresh })).toEqual({
      kind: 'newFaces',
      agentIds: [],
      joined: [...NEW_FACES],
    });
    const withTwins = castCard({ ...cardBase, answered: 2, agents: twins });
    expect(withTwins).toMatchObject({ kind: 'newFaces', agentIds: ['a2'] });
  });

  it('names only the new faces that are really in the pool (an excluded one is not announced)', () => {
    const card = castCard({
      ...cardBase,
      excluded: ['dog', 'mei'],
      answered: 2,
      agents: fresh,
    });
    expect(card).toMatchObject({ kind: 'newFaces', joined: ['jonah', 'priya', 'gus'] });
    const none = castCard({
      ...cardBase,
      roster: roster.filter((c) => !NEW_FACES.includes(c.id)),
      answered: 2,
      agents: fresh,
    });
    expect(none).toBeNull();
  });
});
