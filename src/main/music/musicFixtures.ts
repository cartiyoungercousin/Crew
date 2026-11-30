// Test helpers: tiny files that look like songs to the scanner and the tag reader

import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export function makeTempDir(prefix = 'crew-music-'): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

export function put(root: string, rel: string, data: Buffer | string = 'x'.repeat(64)): string {
  const file = join(root, ...rel.split('/'));
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, data);
  return file;
}

/** A minimal 8-bit mono WAV of silence: a real, playable file */
export function wavBytes(seconds = 0.2, rate = 8000): Buffer {
  const samples = Math.floor(seconds * rate);
  const buffer = Buffer.alloc(44 + samples);
  buffer.write('RIFF', 0, 'latin1');
  buffer.writeUInt32LE(36 + samples, 4);
  buffer.write('WAVEfmt ', 8, 'latin1');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate, 28);
  buffer.writeUInt16LE(1, 32);
  buffer.writeUInt16LE(8, 34);
  buffer.write('data', 36, 'latin1');
  buffer.writeUInt32LE(samples, 40);
  buffer.fill(128, 44);
  return buffer;
}

function synchsafe(n: number): Buffer {
  return Buffer.from([(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f]);
}

function id3Frame(id: string, text: string, version: 3 | 4): Buffer {
  const body = Buffer.concat([Buffer.from([3]), Buffer.from(text, 'utf8')]); // 3 = UTF-8
  const size = Buffer.alloc(4);
  if (version === 4) synchsafe(body.length).copy(size);
  else size.writeUInt32BE(body.length);
  return Buffer.concat([Buffer.from(id, 'latin1'), size, Buffer.from([0, 0]), body]);
}

/** An mp3-shaped file with an ID3v2 tag (title, artist) in front of some bytes */
export function mp3WithId3(title: string, artist: string, version: 3 | 4 = 4): Buffer {
  const frames = Buffer.concat([
    id3Frame('TIT2', title, version),
    id3Frame('TPE1', artist, version),
  ]);
  const padding = Buffer.alloc(32);
  const header = Buffer.concat([
    Buffer.from('ID3', 'latin1'),
    Buffer.from([version, 0, 0]),
    synchsafe(frames.length + padding.length),
  ]);
  return Buffer.concat([header, frames, padding, Buffer.alloc(256, 0xff)]);
}

export function mp3WithId3v1(title: string, artist: string): Buffer {
  const tag = Buffer.alloc(128);
  tag.write('TAG', 0, 'latin1');
  tag.write(title, 3, 'latin1');
  tag.write(artist, 33, 'latin1');
  return Buffer.concat([Buffer.alloc(512, 0xff), tag]);
}

function vorbisBlock(title: string, artist: string): Buffer {
  const parts: Buffer[] = [];
  const vendor = Buffer.from('crew-test', 'utf8');
  const le = (n: number): Buffer => {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(n);
    return b;
  };
  parts.push(le(vendor.length), vendor);
  const comments = [`TITLE=${title}`, `ARTIST=${artist}`, 'ALBUM=ignored'].map((c) =>
    Buffer.from(c, 'utf8'),
  );
  parts.push(le(comments.length));
  for (const c of comments) parts.push(le(c.length), c);
  return Buffer.concat(parts);
}

export function flacWithComments(title: string, artist: string): Buffer {
  const info = Buffer.alloc(34);
  const comment = vorbisBlock(title, artist);
  const blockHeader = (last: boolean, type: number, length: number): Buffer =>
    Buffer.from([
      (last ? 0x80 : 0) | type,
      (length >> 16) & 0xff,
      (length >> 8) & 0xff,
      length & 0xff,
    ]);
  return Buffer.concat([
    Buffer.from('fLaC', 'latin1'),
    blockHeader(false, 0, info.length),
    info,
    blockHeader(true, 4, comment.length),
    comment,
    Buffer.alloc(64),
  ]);
}

// An Opus-shaped file: an OggS page with OpusHead, then one with OpusTags.
export function opusWithTags(title: string, artist: string): Buffer {
  return Buffer.concat([
    Buffer.from('OggS', 'latin1'),
    Buffer.alloc(24),
    Buffer.from('OpusHead', 'latin1'),
    Buffer.alloc(11),
    Buffer.from('OggS', 'latin1'),
    Buffer.alloc(24),
    Buffer.from('OpusTags', 'latin1'),
    vorbisBlock(title, artist),
    Buffer.alloc(32),
  ]);
}
