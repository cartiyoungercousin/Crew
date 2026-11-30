import { describe, expect, it } from 'vitest';
import { inputsAfterFace } from './cardInputs';

describe('inputsAfterFace: the picture is made from what is there after the wait', () => {
  it('returns the face that arrived while waiting, not the letter from before', async () => {
    const window = { face: 'letter', ready: false };
    const picture = await inputsAfterFace(
      () => window.ready,
      () => window.face,
      {
        pause: async () => {
          window.face = 'portrait'; // the portrait arrives during the pause
          window.ready = true;
        },
        redraw: async () => {},
      },
    );
    expect(picture).toBe('portrait');
  });

  it('reads the state again after the redraw too', async () => {
    const window = { face: 'letter' };
    const picture = await inputsAfterFace(
      () => true,
      () => window.face,
      {
        pause: async () => {},
        redraw: async () => {
          window.face = 'portrait';
        },
      },
    );
    expect(picture).toBe('portrait');
  });

  it('gives up after the allowed pauses and goes on with what it has', async () => {
    let pauses = 0;
    const picture = await inputsAfterFace(
      () => false,
      () => 'letter',
      { pause: async () => void pauses++, redraw: async () => {} },
      5,
    );
    expect(pauses).toBe(5);
    expect(picture).toBe('letter');
  });
});
