import { describe, expect, it } from 'vitest';
import { stableCharacterFor, stableHash, stableSessionPicks } from './assign';

const POOL = ['fumiriya', 'pug', 'maya', 'theo', 'cat', 'priya', 'gus', 'dog', 'mei', 'jonah'];
const KNOWN = new Set(POOL);

describe('a terminal session wears the same character every time', () => {
  it('the same session id always gives the same character, whatever order the pool is in', () => {
    const a = stableCharacterFor('7c1f-aaa', POOL, new Map());
    expect(a).toBe(stableCharacterFor('7c1f-aaa', POOL, new Map()));
    expect(a).toBe(stableCharacterFor('7c1f-aaa', [...POOL].reverse(), new Map()));
    expect(POOL).toContain(a);
  });

  it('different session ids spread over the pool (not all the same character)', () => {
    const ids = Array.from({ length: 40 }, (_, i) => `session-${i}-x`);
    const picks = new Set(ids.map((id) => stableCharacterFor(id, POOL, new Map())));
    expect(picks.size).toBeGreaterThanOrEqual(6);
  });

  it('is a stable hash', () => {
    expect(stableHash('abc')).toBe(stableHash('abc'));
    expect(stableHash('abc')).not.toBe(stableHash('abd'));
  });

  it('never picks a character somebody wears while a free one exists (no twins)', () => {
    const used = new Map(POOL.slice(0, 9).map((id) => [id, 1]));
    expect(stableCharacterFor('any', POOL, used)).toBe('jonah');
  });

  it('with everyone taken, takes the least used', () => {
    const used = new Map(POOL.map((id) => [id, id === 'cat' ? 1 : 2]));
    expect(stableCharacterFor('any', POOL, used)).toBe('cat');
    expect(stableCharacterFor('any', [], new Map())).toBeNull();
  });
});

describe('stableSessionPicks', () => {
  const sessions = [
    { id: 'ext-b', sessionId: 'b', characterId: null },
    { id: 'ext-a', sessionId: 'a', characterId: null },
    { id: 'ext-c', sessionId: 'c', characterId: 'maya' },
  ];

  it('gives each session without a character a different one, kept ones stay, and the result does not depend on arrival order', () => {
    const one = stableSessionPicks(sessions, POOL, KNOWN, new Map([['fumiriya', 1]]));
    const two = stableSessionPicks(
      [...sessions].reverse(),
      POOL,
      KNOWN,
      new Map([['fumiriya', 1]]),
    );
    expect([...one.picks]).toEqual([...two.picks]);
    expect(one.picks.size).toBe(2);
    expect(new Set([...one.picks.values(), 'maya', 'fumiriya']).size).toBe(4);
    expect(one.worn).toContain('maya');
  });

  it("a session's pick does not change when an unrelated session joins later", () => {
    const alone = stableSessionPicks([sessions[1]!], POOL, KNOWN, new Map());
    const withOthers = stableSessionPicks(
      [sessions[1]!, { id: 'ext-z', sessionId: 'z', characterId: null }],
      POOL,
      KNOWN,
      new Map(),
    );
    // 'a' sorts first, so it keeps its pick whoever joins after it
    expect(withOthers.picks.get('ext-a')).toBe(alone.picks.get('ext-a'));
  });

  it('a saved character that no longer exists is drawn again', () => {
    const { picks } = stableSessionPicks(
      [{ id: 'x', sessionId: 's', characterId: 'removed' }],
      POOL,
      KNOWN,
      new Map(),
    );
    expect(POOL).toContain(picks.get('x'));
  });
});
