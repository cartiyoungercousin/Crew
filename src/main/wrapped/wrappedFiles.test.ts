import { describe, expect, it } from 'vitest';
import { copyCardImage, saveCardImage } from './wrappedFiles';

function png(width = 1200, height = 630): Uint8Array {
  const bytes = new Uint8Array(64);
  bytes.set(
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52],
    0,
  );
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

function saver(pick: string | null, fail = false) {
  const log: { suggested: string[]; written: { path: string; bytes: number }[] } = {
    suggested: [],
    written: [],
  };
  return {
    log,
    deps: {
      choosePath: (name: string) => {
        log.suggested.push(name);
        return Promise.resolve(pick);
      },
      write: (path: string, bytes: Uint8Array) => {
        if (fail) throw new Error('disk full');
        log.written.push({ path, bytes: bytes.length });
      },
    },
  };
}

describe('saveCardImage: one png, only where the owner picks', () => {
  it('suggests a clean name and writes exactly the picked path', async () => {
    const s = saver('C:\\Users\\me\\Pictures\\week.png');
    const result = await saveCardImage(s.deps, {
      png: png(),
      fileName: '..\\..\\crew wrapped.png',
    });
    expect(result).toEqual({ ok: true, path: 'C:\\Users\\me\\Pictures\\week.png' });
    expect(s.log.suggested).toEqual(['crew-wrapped.png']);
    expect(s.log.written).toEqual([{ path: 'C:\\Users\\me\\Pictures\\week.png', bytes: 64 }]);
  });

  it('adds .png to a name picked without it', async () => {
    const s = saver('/home/me/card');
    expect(await saveCardImage(s.deps, { png: png(), fileName: 'a.png' })).toEqual({
      ok: true,
      path: '/home/me/card.png',
    });
  });

  it('a cancelled dialog writes nothing', async () => {
    const s = saver(null);
    expect(await saveCardImage(s.deps, { png: png(), fileName: 'a.png' })).toEqual({
      ok: false,
      code: 'cancelled',
    });
    expect(s.log.written).toEqual([]);
  });

  it('shows no dialog and writes nothing for something that is not a png', async () => {
    const s = saver('/x.png');
    for (const bad of [
      undefined,
      null,
      'png',
      {},
      { png: 'abc', fileName: 'a.png' },
      { png: new Uint8Array(100), fileName: 'a.png' },
      { png: png(50, 50), fileName: 'a.png' },
    ]) {
      expect(await saveCardImage(s.deps, bad)).toEqual({ ok: false, code: 'bad_image' });
    }
    expect(s.log.suggested).toEqual([]);
    expect(s.log.written).toEqual([]);
  });

  it('a failed write is a result, not a crash', async () => {
    const s = saver('/x.png', true);
    expect(await saveCardImage(s.deps, { png: png(), fileName: 'a.png' })).toEqual({
      ok: false,
      code: 'write_failed',
    });
  });
});

describe('copyCardImage', () => {
  it('hands a png to the clipboard', async () => {
    const seen: number[] = [];
    expect(
      await copyCardImage({ writeImage: (b) => (seen.push(b.length), true) }, { png: png() }),
    ).toEqual({ ok: true });
    expect(seen).toEqual([64]);
    // the real clipboard is asynchronous
    expect(
      await copyCardImage({ writeImage: () => Promise.resolve(true) }, { png: png() }),
    ).toEqual({
      ok: true,
    });
  });

  it('refuses what is not a png and reports a clipboard that would not take it', async () => {
    const never = { writeImage: () => (expect.unreachable('no write'), true) };
    expect(await copyCardImage(never, { png: new Uint8Array(5) })).toEqual({
      ok: false,
      code: 'bad_image',
    });
    expect(await copyCardImage(never, 42)).toEqual({ ok: false, code: 'bad_image' });
    expect(await copyCardImage({ writeImage: () => false }, { png: png() })).toEqual({
      ok: false,
      code: 'unavailable',
    });
    expect(
      await copyCardImage(
        {
          writeImage: () => {
            throw new Error('no clipboard');
          },
        },
        { png: png() },
      ),
    ).toEqual({ ok: false, code: 'unavailable' });
    expect(
      await copyCardImage(
        { writeImage: () => Promise.reject(new Error('denied')) },
        { png: png() },
      ),
    ).toEqual({ ok: false, code: 'unavailable' });
  });
});
