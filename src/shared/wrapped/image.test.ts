import { describe, expect, it } from 'vitest';
import { MAX_PNG_BYTES, pngFileName, pngPath, readPng, saveDialogTitle } from './image';
import { parseWrappedRequest } from './ipc';

function png(width: number, height: number, extra = 0): Uint8Array {
  const bytes = new Uint8Array(33 + extra);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  bytes.set([0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52], 8);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

describe('readPng', () => {
  it('reads the size of a card', () => {
    expect(readPng(png(1200, 630))).toEqual({ width: 1200, height: 630 });
    expect(readPng(png(1080, 1350))).toEqual({ width: 1080, height: 1350 });
    expect(readPng(png(2400, 1260))).toEqual({ width: 2400, height: 1260 });
  });

  it('refuses what is not a png, or not a sane one', () => {
    expect(readPng(null)).toBeNull();
    expect(readPng('png')).toBeNull();
    expect(readPng(new Uint8Array(10))).toBeNull();
    expect(readPng(new Uint8Array(40))).toBeNull();
    const wrongType = png(1200, 630);
    wrongType[12] = 0x58;
    expect(readPng(wrongType)).toBeNull();
    expect(readPng(png(10, 10))).toBeNull();
    expect(readPng(png(9000, 630))).toBeNull();
    expect(readPng(png(1200, 630, MAX_PNG_BYTES))).toBeNull();
    // a script or a text file with a png name
    expect(
      readPng(new TextEncoder().encode('<script>alert(1)</script>'.padEnd(64, ' '))),
    ).toBeNull();
  });
});

describe('file names and paths', () => {
  it('keeps a suggested name safe and ending in .png', () => {
    expect(pngFileName('crew-wrapped-this-week-2026-11-23.png')).toBe(
      'crew-wrapped-this-week-2026-11-23.png',
    );
    expect(pngFileName('..\\..\\evil.exe')).toBe('evil.png');
    expect(pngFileName('a/b/c d.PNG')).toBe('c-d.PNG');
    expect(pngFileName('')).toBe('crew-wrapped.png');
    expect(pngFileName(42)).toBe('crew-wrapped.png');
    expect(pngFileName('...')).toBe('crew-wrapped.png');
  });

  it('names a Crew House photo in the Save dialog title, and a card otherwise', () => {
    expect(saveDialogTitle('crew-house-photo-2026-12-02-1405.png')).toBe(
      'Save your Crew House photo',
    );
    expect(saveDialogTitle('crew-wrapped-this-week-2026-11-23.png')).toBe(
      'Save your Crew Wrapped card',
    );
    expect(saveDialogTitle('')).toBe('Save your Crew Wrapped card');
  });

  it('adds .png to a picked path that lacks it, and leaves one that has it', () => {
    expect(pngPath('C:\\Users\\me\\card')).toBe('C:\\Users\\me\\card.png');
    expect(pngPath('/home/me/card.PNG')).toBe('/home/me/card.PNG');
    expect(pngPath('/home/me/card.jpg')).toBe('/home/me/card.jpg.png');
  });
});

describe('parseWrappedRequest', () => {
  it('takes a room id and nothing else', () => {
    expect(parseWrappedRequest({ roomId: 'room-1' })).toEqual({ roomId: 'room-1' });
    expect(parseWrappedRequest({ roomId: null })).toEqual({ roomId: null });
    expect(parseWrappedRequest({ roomId: 'x'.repeat(65) })).toEqual({ roomId: null });
    expect(parseWrappedRequest({ roomId: 5 })).toEqual({ roomId: null });
    expect(parseWrappedRequest(undefined)).toEqual({ roomId: null });
    expect(parseWrappedRequest('room-1')).toEqual({ roomId: null });
    expect(parseWrappedRequest({ roomId: 'a', extra: 1 })).toEqual({ roomId: 'a' });
  });
});
