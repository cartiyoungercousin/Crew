import { describe, expect, it } from 'vitest';
import { ACHIEVEMENTS } from '@shared/home/economy';
import { BADGES, badgeIcon } from './badges';

describe('achievement badges', () => {
  it('draws every achievement the economy has with its own icon', () => {
    for (const a of ACHIEVEMENTS) expect(BADGES[a.icon], `${a.id} (${a.icon})`).toBeDefined();
  });

  it('still gives an unknown icon id a badge', () => {
    expect(badgeIcon('nope-not-real')).toBeDefined();
  });
});
