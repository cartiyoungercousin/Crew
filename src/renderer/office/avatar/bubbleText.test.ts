import { describe, expect, it } from 'vitest';
import { BUBBLE_TEMPLATE, bubbleTextFor } from './bubbleText';

describe('bubbleTextFor (what the avatar says on its way over)', () => {
  it('is the first six words of a normal message, with an ellipsis when there is more', () => {
    expect(bubbleTextFor('Please fix the login page bug today')).toBe(
      'Please fix the login page bug…',
    );
    expect(bubbleTextFor('Rename the folder')).toBe('Rename the folder');
  });

  it('is the template when there is nothing sayable', () => {
    expect(bubbleTextFor('')).toBe(BUBBLE_TEMPLATE);
    expect(bubbleTextFor('   \n ')).toBe(BUBBLE_TEMPLATE);
    expect(bubbleTextFor('ok')).toBe(BUBBLE_TEMPLATE); // one word is not a sentence
    expect(BUBBLE_TEMPLATE).toBe('Got a new task for you');
  });

  it('never puts code, paths, URLs or long tokens on screen', () => {
    expect(bubbleTextFor('```ts\nconst secret = 1;\n```')).toBe(BUBBLE_TEMPLATE);
    expect(bubbleTextFor('Open C:\\Users\\me\\project\\file.ts please')).not.toMatch(
      /Users|file\.ts/,
    );
    expect(bubbleTextFor('Fetch https://example.com/a?token=abc now')).not.toMatch(/example|token/);
    expect(bubbleTextFor(`Use ${'sk_' + 'live_'}abcdefghijklmnopqrstuvwxyz0123 for the test`)).not.toMatch(
      /sk_live/,
    );
    expect(bubbleTextFor('Run `rm -rf build` and then retry the build')).toBe(
      'Run and then retry the build',
    );
  });

  it('strips markdown marks and collapses whitespace', () => {
    expect(bubbleTextFor('## **Fix**   the\n\n  tests')).toBe('Fix the tests');
  });

  it('stays short for the bubble', () => {
    const long = bubbleTextFor(
      'Internationalization Internationalization Internationalization Internationalization',
    );
    expect(long.length).toBeLessThanOrEqual(53);
  });
});
