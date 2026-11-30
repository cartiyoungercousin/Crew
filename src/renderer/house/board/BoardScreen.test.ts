import { describe, expect, it } from 'vitest';
import { FOV_DEFAULT } from '../player/playerMath';
import { BOARD_WIDTH } from './boardPlacement';
import { BOARD_CANVAS, BOARD_TEXT, mixHex, onScreenPx } from './BoardScreen';
import { BOARD_MAX_ROWS } from './boardRows';

describe('the wall board is readable from across the room', () => {
  // first person at 2.5 m from the board, the default window (1280 x 800), the default field of
  // view
  const px = (canvasPx: number): number => onScreenPx(canvasPx, 2.5, 800, FOV_DEFAULT);

  it('names, status lines and places come out at 13 px or more on screen', () => {
    for (const size of [BOARD_TEXT.name, BOARD_TEXT.status, BOARD_TEXT.where, BOARD_TEXT.since])
      expect(px(size)).toBeGreaterThanOrEqual(13);
    expect(px(BOARD_TEXT.name)).toBeGreaterThanOrEqual(17);
  });

  it('the smallest type, the footer, is still 11.5 px or more', () => {
    expect(px(BOARD_TEXT.footer)).toBeGreaterThanOrEqual(11.5);
  });

  it('six rows and the "+N more" line fit the sheet', () => {
    expect(BOARD_MAX_ROWS).toBe(6);
    // title band 106, six rows of 110, footer band 70 of the 840 px sheet
    expect(106 + 6 * 110 + 70).toBeLessThanOrEqual(BOARD_CANVAS.h + 40);
    expect(BOARD_CANVAS.w / BOARD_CANVAS.h).toBeCloseTo(BOARD_WIDTH / 1.32, 2);
  });

  it('mixes the day and night paper', () => {
    expect(mixHex('#FFF9F0', '#E9DCC4', 0)).toBe('#fff9f0');
    expect(mixHex('#FFF9F0', '#E9DCC4', 1)).toBe('#e9dcc4');
    expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080');
  });
});
