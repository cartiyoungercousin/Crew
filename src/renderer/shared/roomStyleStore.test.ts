import { describe, expect, it } from 'vitest';
import { emptyStyle } from '@shared/roomStyle/style';
import { EMPTY_STYLE_VIEW, styleOfRoom } from './roomStyleStore';

describe('styleOfRoom', () => {
  const view = {
    ...EMPTY_STYLE_VIEW,
    account: { level: 10, owned: {} },
    rooms: { known: { ...emptyStyle(), level: 10, mood: 'warm' as const } },
  };

  it('gives a known room its own style', () => {
    expect(styleOfRoom(view, 'known').mood).toBe('warm');
  });

  it("a room made after the view was read shows the owner's level, not Level 1", () => {
    const style = styleOfRoom(view, 'made-later');
    expect(style.level).toBe(10);
    expect(style.decor).toEqual({});
    // stable: the same object every time, for effects and memos
    expect(styleOfRoom(view, 'made-later')).toBe(style);
  });

  it('before the first read, and with no room, it is bare Level 1', () => {
    expect(styleOfRoom(EMPTY_STYLE_VIEW, 'any').level).toBe(1);
    expect(styleOfRoom(view, null).level).toBe(10);
  });
});
