import { describe, expect, it } from 'vitest';
import {
  SHARE_FORMAT_IDS,
  SHARE_FORMATS,
  layoutBox,
  parseShareFormat,
  shareFileName,
} from './formats';

const at = (d: number) => new Date(2026, 10, d, 12).getTime();

describe('the share formats', () => {
  it('are the five of the spec, at their exact pixel sizes', () => {
    const sizes = Object.fromEntries(
      SHARE_FORMAT_IDS.map((id) => [id, [SHARE_FORMATS[id].width, SHARE_FORMATS[id].height]]),
    );
    expect(sizes).toEqual({
      story: [1080, 1920],
      post: [1080, 1350],
      x: [1600, 900],
      linkedin: [1200, 627],
      square: [1080, 1080],
    });
  });

  it('keep the story clear for 250 px at the top and the bottom, and nothing else', () => {
    expect(SHARE_FORMATS.story.safe).toEqual({ top: 250, bottom: 250 });
    for (const id of SHARE_FORMAT_IDS.filter((i) => i !== 'story'))
      expect(SHARE_FORMATS[id].safe, id).toEqual({ top: 0, bottom: 0 });
  });

  it('have an aspect ratio close to the one the place shows', () => {
    const ratio = (id: (typeof SHARE_FORMAT_IDS)[number]) =>
      SHARE_FORMATS[id].width / SHARE_FORMATS[id].height;
    expect(ratio('story')).toBeCloseTo(9 / 16, 3);
    expect(ratio('post')).toBeCloseTo(4 / 5, 3);
    expect(ratio('x')).toBeCloseTo(16 / 9, 3);
    expect(ratio('linkedin')).toBeCloseTo(1.91, 2);
    expect(ratio('square')).toBe(1);
  });

  it('have different labels and file-name parts', () => {
    const labels = SHARE_FORMAT_IDS.map((id) => SHARE_FORMATS[id].label);
    const slugs = SHARE_FORMAT_IDS.map((id) => SHARE_FORMATS[id].slug);
    expect(new Set(labels).size).toBe(5);
    expect(new Set(slugs).size).toBe(5);
    for (const s of slugs) expect(s).toMatch(/^[a-z-]+$/);
  });
});

describe('the layout sheet', () => {
  it('draws through one uniform scale: the sheet times the scale is the picture', () => {
    for (const id of SHARE_FORMAT_IDS) {
      const f = SHARE_FORMATS[id];
      const box = layoutBox(id);
      expect(box.width * box.scale, id).toBeCloseTo(f.width, 6);
      expect(box.height * box.scale, id).toBeCloseTo(f.height, 6);
      expect((box.safeTop + box.safeBottom) * box.scale, id).toBe(f.safe.top + f.safe.bottom);
    }
  });

  it('designs the X card on 1200 units (a third larger in pixels) and the others at 1:1', () => {
    expect(layoutBox('x').scale).toBeCloseTo(4 / 3, 9);
    expect(layoutBox('x').height).toBeCloseTo(675, 6);
    for (const id of ['story', 'post', 'linkedin', 'square'] as const)
      expect(layoutBox(id).scale, id).toBe(1);
  });
});

describe('what was saved earlier', () => {
  it('maps the old two shapes and ignores nonsense', () => {
    expect(parseShareFormat('landscape')).toBe('x');
    expect(parseShareFormat('portrait')).toBe('post');
    expect(parseShareFormat('story')).toBe('story');
    expect(parseShareFormat('tiktok')).toBe('x');
    expect(parseShareFormat(undefined)).toBe('x');
    expect(parseShareFormat(7)).toBe('x');
  });
});

describe('file names', () => {
  it('say the range, the day and the format', () => {
    expect(shareFileName('This week', at(23), 'x')).toBe(
      'crew-wrapped-this-week-2026-11-23-x-post.png',
    );
    expect(shareFileName('All time', at(3), 'story')).toBe(
      'crew-wrapped-all-time-2026-11-03-instagram-story.png',
    );
    expect(shareFileName('This month', at(30), 'square')).toBe(
      'crew-wrapped-this-month-2026-11-30-square.png',
    );
  });

  it('are plain: no folders, no spaces, always .png, whatever the period text is', () => {
    for (const id of SHARE_FORMAT_IDS) {
      const name = shareFileName('../../My Docs/Project: Billing!', at(1), id);
      expect(name).toMatch(/^crew-wrapped-[a-z0-9-]+\.png$/);
      expect(name).not.toMatch(/[\\/ ]/);
    }
    expect(shareFileName('', at(1), 'post')).toBe(
      'crew-wrapped-card-2026-11-01-instagram-post.png',
    );
  });
});
