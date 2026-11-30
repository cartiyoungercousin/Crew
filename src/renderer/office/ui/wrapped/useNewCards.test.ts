import { describe, expect, it } from 'vitest';
import { newCards } from './useNewCards';

describe('marking a card as new, once', () => {
  it('marks nothing the first time it looks: what the owner has is simply theirs', () => {
    expect(newCards(['decaf', 'drip'], null)).toEqual({ fresh: [], seen: ['decaf', 'drip'] });
  });
  it('marks what was unlocked since, and writes it down so the next opening does not', () => {
    const now = newCards(['decaf', 'drip', 'cherry'], ['decaf', 'drip']);
    expect(now).toEqual({ fresh: ['cherry'], seen: ['decaf', 'drip', 'cherry'] });
    expect(newCards(['decaf', 'drip', 'cherry'], now.seen)).toEqual({ fresh: [], seen: null });
  });
});
