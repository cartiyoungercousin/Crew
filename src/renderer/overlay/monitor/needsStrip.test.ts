import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { needsYouAnnouncement } from './NeedsStrip';

describe('the "Needs you" strip', () => {
  it('announces who waits in a few words, never the timers', () => {
    expect(needsYouAnnouncement([])).toBe('');
    expect(needsYouAnnouncement(['Maya'])).toBe('Maya needs you');
    expect(needsYouAnnouncement(['Maya', 'Theo'])).toBe('Maya and Theo need you');
    expect(needsYouAnnouncement(['Maya', 'Theo', 'Gus'])).toBe('3 agents need you');
  });

  it('is not a live region itself: its timers tick every second and must not be read out each time', () => {
    const source = readFileSync(join(__dirname, 'NeedsStrip.tsx'), 'utf8');
    expect(source).not.toMatch(/aria-live/);
    // the only status line is the hidden announcement
    expect(source.match(/role="status"/g)).toHaveLength(1);
    expect(source).toMatch(/className="mn-sr" role="status"/);
  });
});

describe('the floor stretch a bottom panel reports', () => {
  it('is sent again when the window resizes: the strip is pinned to the right edge, so it moves without changing size', () => {
    const source = readFileSync(join(__dirname, 'floorZone.ts'), 'utf8');
    expect(source).toMatch(/window\.addEventListener\('resize', send\)/);
    expect(source).toMatch(/window\.removeEventListener\('resize', send\)/);
  });
});
