import { describe, expect, it } from 'vitest';
import { WHATS_NEW, compareVersions, whatsNewFor } from './whatsNew';

const notes = {
  '0.1.8': ['a', 'b'],
  '0.1.9': ['c', 'd'],
  '0.1.10': ['e', 'f', 'g'],
};

describe('whatsNewFor', () => {
  it('says nothing on a first install or when already current', () => {
    expect(whatsNewFor('0.1.8', '', notes)).toEqual([]);
    expect(whatsNewFor('0.1.8', '0.1.8', notes)).toEqual([]);
    expect(whatsNewFor('0.1.7', '0.1.8', notes)).toEqual([]);
  });
  it('returns the notes of every version after lastSeen up to current, newest first, max five lines', () => {
    expect(whatsNewFor('0.1.9', '0.1.7', notes)).toEqual(['c', 'd', 'a', 'b']);
    expect(whatsNewFor('0.1.10', '0.1.7', notes)).toEqual(['e', 'f', 'g', 'c', 'd']);
  });
  it('compares numerically and ignores versions newer than current', () => {
    expect(compareVersions('0.1.10', '0.1.9')).toBe(1);
    expect(whatsNewFor('0.1.8', '0.1.0', notes)).toEqual(['a', 'b']);
  });
  it('ignores a pre-release suffix and an unparseable current version', () => {
    expect(whatsNewFor('0.1.8-beta.1', '0.1.7', notes)).toEqual(['a', 'b']);
    expect(whatsNewFor('dev', '0.1.7', notes)).toEqual([]);
  });
  it('ships 0.1.8 notes of three to five short lines', () => {
    const lines = WHATS_NEW['0.1.8']!;
    expect(lines.length).toBeGreaterThanOrEqual(3);
    expect(lines.length).toBeLessThanOrEqual(5);
    for (const l of lines) expect(l.length).toBeLessThan(90);
  });
});
