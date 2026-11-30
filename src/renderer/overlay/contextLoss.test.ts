import { describe, expect, it } from 'vitest';
import {
  CLOSE_TOGETHER_MS,
  ContextLossPolicy,
  MAX_CLOSE_LOSSES,
  RETRY_AFTER_MS,
} from './contextLoss';

describe('the desk buddies after a lost graphics context', () => {
  it('builds the stage again after a short wait', () => {
    expect(new ContextLossPolicy().lost(1000)).toBe(RETRY_AFTER_MS);
  });

  it('gives up only after three losses close together', () => {
    const policy = new ContextLossPolicy();
    const answers = Array.from({ length: MAX_CLOSE_LOSSES }, (_, i) =>
      policy.lost(1000 + i * 3000),
    );
    expect(answers).toEqual([RETRY_AFTER_MS, RETRY_AFTER_MS, null]);
  });

  it('losses far apart are separate hiccups', () => {
    const policy = new ContextLossPolicy();
    for (let i = 0; i < 10; i++)
      expect(policy.lost(1000 + i * (CLOSE_TOGETHER_MS + 1))).toBe(RETRY_AFTER_MS);
  });

  it('two losses and a long calm do not add up to three', () => {
    const policy = new ContextLossPolicy();
    policy.lost(0);
    policy.lost(2000);
    expect(policy.lost(2000 + CLOSE_TOGETHER_MS + 1)).toBe(RETRY_AFTER_MS);
  });
});
