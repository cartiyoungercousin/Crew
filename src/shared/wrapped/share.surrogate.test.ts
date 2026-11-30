import { describe, expect, it } from 'vitest';
import { MAX_SHARE_TEXT, cleanShareText, shareUrl } from './share';

describe('share text with emoji at the cut', () => {
  it('never leaves half an emoji, so the address can always be built', () => {
    // the emoji straddles the cut
    const text = `${'a'.repeat(MAX_SHARE_TEXT - 4)}😀${'b'.repeat(50)}`;
    const clean = cleanShareText(text);
    expect(clean.length).toBeLessThanOrEqual(MAX_SHARE_TEXT);
    expect(() => encodeURIComponent(clean)).not.toThrow();
    expect(() => shareUrl('x', text)).not.toThrow();
  });

  it('turns a lone surrogate that came in already cut into a space', () => {
    expect(cleanShareText('hello \ud83d world')).toBe('hello world');
    expect(() => shareUrl('x', 'half \ude00 emoji')).not.toThrow();
  });

  it('keeps whole emoji', () => {
    expect(cleanShareText('good week 🎉')).toBe('good week 🎉');
  });
});
