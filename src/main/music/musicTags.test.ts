import { rmSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import {
  flacWithComments,
  makeTempDir,
  mp3WithId3,
  mp3WithId3v1,
  opusWithTags,
  put,
  wavBytes,
} from './musicFixtures';
import { cleanTag, readSongTags } from './musicTags';

const dirs: string[] = [];
function dir(): string {
  const d = makeTempDir();
  dirs.push(d);
  return d;
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('readSongTags', () => {
  it('reads an ID3v2.4 and an ID3v2.3 title and artist', async () => {
    const root = dir();
    const v4 = put(root, 'a.mp3', mp3WithId3('Slow Tide', 'The Harbour', 4));
    const v3 = put(root, 'b.mp3', mp3WithId3('Night Bus', 'Lamps', 3));
    expect(await readSongTags(v4, '.mp3')).toEqual({ title: 'Slow Tide', artist: 'The Harbour' });
    expect(await readSongTags(v3, '.mp3')).toEqual({ title: 'Night Bus', artist: 'Lamps' });
  });

  it('falls back to the ID3v1 tag at the end', async () => {
    const file = put(dir(), 'old.mp3', mp3WithId3v1('Old Song', 'Old Band'));
    expect(await readSongTags(file, '.mp3')).toEqual({ title: 'Old Song', artist: 'Old Band' });
  });

  it('reads the Vorbis comments of FLAC and Opus', async () => {
    const root = dir();
    const flac = put(root, 'a.flac', flacWithComments('Glass', 'Rooms'));
    const opus = put(root, 'a.opus', opusWithTags('Paper', 'Planes'));
    expect(await readSongTags(flac, '.flac')).toEqual({ title: 'Glass', artist: 'Rooms' });
    expect(await readSongTags(opus, '.opus')).toEqual({ title: 'Paper', artist: 'Planes' });
  });

  it('gives nothing for a file without tags, an unknown type, junk, or a file that is gone', async () => {
    const root = dir();
    expect(await readSongTags(put(root, 'a.wav', wavBytes()), '.wav')).toEqual({});
    expect(await readSongTags(put(root, 'b.mp3', 'not really an mp3 at all'), '.mp3')).toEqual({});
    expect(await readSongTags(put(root, 'c.flac', 'fLaCjunk'), '.flac')).toEqual({});
    expect(await readSongTags(put(root, 'd.m4a', Buffer.alloc(100)), '.m4a')).toEqual({});
    expect(await readSongTags(`${root}/missing.mp3`, '.mp3')).toEqual({});
  });

  it('does not read a huge frame as a title', async () => {
    const big = mp3WithId3('x'.repeat(5000), 'Artist');
    const file = put(dir(), 'big.mp3', big);
    const tags = await readSongTags(file, '.mp3');
    expect(tags.title).toBeUndefined();
    expect(tags.artist).toBe('Artist');
  });
});

describe('cleanTag', () => {
  it('removes control characters and extra spaces and caps the length', () => {
    expect(cleanTag('  a\u0000b\n c  ')).toBe('a b c');
    expect(cleanTag('x'.repeat(300))).toHaveLength(120);
  });
});
