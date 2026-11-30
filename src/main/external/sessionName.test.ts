import { describe, expect, it } from 'vitest';
import { MAX_NAME_LENGTH } from '@shared/agent';
import { COPY_SUFFIX, continuedName, pickSessionName } from './sessionName';

const hasLoneSurrogate = (text: string): boolean =>
  /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(text);

describe('names are cut on whole characters', () => {
  it('a long title ending in an emoji at the cut is not left with half of it', () => {
    // the name keeps 4 spaces for " (2)" and one for the "…": the emoji straddles that cut
    const title = `${'a'.repeat(MAX_NAME_LENGTH - 6)}😀 and more`;
    const picked = pickSessionName({ customTitle: title, cwd: '/x' });
    expect(hasLoneSurrogate(picked.base)).toBe(false);
    expect(picked.base.length).toBeLessThanOrEqual(MAX_NAME_LENGTH);
  });

  it('the same session keeps its title, cut without breaking an emoji', () => {
    const title = `${'b'.repeat(MAX_NAME_LENGTH - 1)}🎉`;
    const name = continuedName(title, false);
    expect(hasLoneSurrogate(name)).toBe(false);
    expect(name.length).toBeLessThanOrEqual(MAX_NAME_LENGTH);
  });

  it('a copy is told apart and still fits, with no broken emoji', () => {
    const title = `${'c'.repeat(MAX_NAME_LENGTH - COPY_SUFFIX.length - 1)}🎉🎉🎉`;
    const first = continuedName(title, true);
    const second = continuedName(title, true, [first]);
    for (const name of [first, second]) {
      expect(hasLoneSurrogate(name)).toBe(false);
      expect(name.length).toBeLessThanOrEqual(MAX_NAME_LENGTH);
      expect(name.endsWith(COPY_SUFFIX) || / \(2\)$/.test(name)).toBe(true);
    }
    expect(second).not.toBe(first);
  });
});
