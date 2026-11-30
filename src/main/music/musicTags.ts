// Cheap tag reading for the user's songs

import { open, type FileHandle } from 'node:fs/promises';

export interface SongTags {
  title?: string;
  artist?: string;
}

const MAX_FIELD = 120;
const MAX_FRAME = 4096;
const MAX_FRAMES = 200;

// One tag value as shown: no control characters, single spaces, at most 120 characters.
export function cleanTag(text: string): string {
  let out = '';
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;
    out += c < 32 || c === 127 || c === 0xfeff ? ' ' : ch;
  }
  return out.replace(/\s+/g, ' ').trim().slice(0, MAX_FIELD).trim();
}

function decodeText(body: Buffer, encoding: number): string {
  if (body.length === 0) return '';
  switch (encoding) {
    case 1: {
      // UTF-16 with a byte order mark
      if (body[0] === 0xff && body[1] === 0xfe) return body.subarray(2).toString('utf16le');
      if (body[0] === 0xfe && body[1] === 0xff) {
        const swapped = Buffer.from(body.subarray(2));
        swapped.swap16();
        return swapped.toString('utf16le');
      }
      return body.toString('utf16le');
    }
    case 2: {
      const swapped = Buffer.from(body);
      if (swapped.length % 2 === 1) return '';
      swapped.swap16();
      return swapped.toString('utf16le');
    }
    case 3:
      return body.toString('utf8');
    default:
      return body.toString('latin1');
  }
}

function textFrame(body: Buffer): string {
  const encoding = body[0] ?? 0;
  const text = decodeText(body.subarray(1), encoding);
  return cleanTag(text.split('\0')[0] ?? '');
}

function synchsafe(b: Buffer, at: number): number {
  return (
    ((b[at]! & 0x7f) << 21) |
    ((b[at + 1]! & 0x7f) << 14) |
    ((b[at + 2]! & 0x7f) << 7) |
    (b[at + 3]! & 0x7f)
  );
}

async function readAt(handle: FileHandle, position: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await handle.read(buffer, 0, length, position);
  return buffer.subarray(0, bytesRead);
}

async function readId3v2(handle: FileHandle): Promise<SongTags> {
  const head = await readAt(handle, 0, 10);
  if (head.length < 10 || head.toString('latin1', 0, 3) !== 'ID3') return {};
  const major = head[3]!;
  if (major < 2 || major > 4) return {};
  const flags = head[5]!;
  const end = 10 + synchsafe(head, 6);
  let pos = 10;
  if (major >= 3 && (flags & 0x40) !== 0) {
    const ext = await readAt(handle, pos, 4);
    if (ext.length < 4) return {};
    pos += major === 4 ? synchsafe(ext, 0) : 4 + ext.readUInt32BE(0);
  }
  const tags: SongTags = {};
  const idLength = major === 2 ? 3 : 4;
  const headerLength = major === 2 ? 6 : 10;
  for (let n = 0; n < MAX_FRAMES && pos + headerLength <= end; n++) {
    const header = await readAt(handle, pos, headerLength);
    if (header.length < headerLength || header[0] === 0) break; // padding
    const id = header.toString('latin1', 0, idLength);
    let size: number;
    if (major === 2) size = (header[3]! << 16) | (header[4]! << 8) | header[5]!;
    else if (major === 4) size = synchsafe(header, 4);
    else size = header.readUInt32BE(4);
    if (size <= 0 || pos + headerLength + size > end) break;
    const wantTitle = id === 'TIT2' || id === 'TT2';
    const wantArtist = id === 'TPE1' || id === 'TP1';
    if ((wantTitle || wantArtist) && size <= MAX_FRAME) {
      const text = textFrame(await readAt(handle, pos + headerLength, size));
      if (text !== '') {
        if (wantTitle) tags.title = text;
        else tags.artist = text;
      }
      if (tags.title !== undefined && tags.artist !== undefined) break;
    }
    pos += headerLength + size;
  }
  return tags;
}

async function readId3v1(handle: FileHandle, fileSize: number): Promise<SongTags> {
  if (fileSize < 128) return {};
  const tail = await readAt(handle, fileSize - 128, 128);
  if (tail.length < 128 || tail.toString('latin1', 0, 3) !== 'TAG') return {};
  const title = cleanTag(tail.toString('latin1', 3, 33).split('\0')[0] ?? '');
  const artist = cleanTag(tail.toString('latin1', 33, 63).split('\0')[0] ?? '');
  return { ...(title ? { title } : {}), ...(artist ? { artist } : {}) };
}

export function parseVorbisComments(block: Buffer): SongTags {
  const tags: SongTags = {};
  let pos = 0;
  if (block.length < 8) return tags;
  const vendor = block.readUInt32LE(pos);
  pos += 4 + vendor;
  if (pos + 4 > block.length) return tags;
  const count = block.readUInt32LE(pos);
  pos += 4;
  for (let i = 0; i < Math.min(count, MAX_FRAMES); i++) {
    if (pos + 4 > block.length) break;
    const length = block.readUInt32LE(pos);
    pos += 4;
    if (length > MAX_FRAME || pos + length > block.length) break;
    const entry = block.toString('utf8', pos, pos + length);
    pos += length;
    const eq = entry.indexOf('=');
    if (eq <= 0) continue;
    const key = entry.slice(0, eq).toUpperCase();
    const value = cleanTag(entry.slice(eq + 1));
    if (value === '') continue;
    if (key === 'TITLE') tags.title = value;
    else if (key === 'ARTIST') tags.artist = value;
  }
  return tags;
}

async function readFlac(handle: FileHandle): Promise<SongTags> {
  const magic = await readAt(handle, 0, 4);
  if (magic.toString('latin1') !== 'fLaC') return {};
  let pos = 4;
  for (let n = 0; n < 32; n++) {
    const header = await readAt(handle, pos, 4);
    if (header.length < 4) break;
    const last = (header[0]! & 0x80) !== 0;
    const type = header[0]! & 0x7f;
    const length = (header[1]! << 16) | (header[2]! << 8) | header[3]!;
    if (type === 4 && length <= 65536) {
      return parseVorbisComments(await readAt(handle, pos + 4, length));
    }
    if (last) break;
    pos += 4 + length;
  }
  return {};
}

/** Ogg Vorbis and Opus keep the comments in the second packet, which sits in the first few kilobytes */
async function readOgg(handle: FileHandle): Promise<SongTags> {
  const buffer = await readAt(handle, 0, 32768);
  if (buffer.toString('latin1', 0, 4) !== 'OggS') return {};
  const opus = buffer.indexOf('OpusTags', 0, 'latin1');
  if (opus >= 0) return parseVorbisComments(buffer.subarray(opus + 8));
  const vorbis = buffer.indexOf(Buffer.from([0x03, 0x76, 0x6f, 0x72, 0x62, 0x69, 0x73]));
  if (vorbis >= 0) return parseVorbisComments(buffer.subarray(vorbis + 7));
  return {};
}

export async function readSongTags(file: string, extension: string): Promise<SongTags> {
  let handle: FileHandle | null = null;
  try {
    handle = await open(file, 'r');
    const ext = extension.toLowerCase();
    if (ext === '.mp3') {
      const v2 = await readId3v2(handle);
      if (v2.title !== undefined) return v2;
      const { size } = await handle.stat();
      const v1 = await readId3v1(handle, size);
      return { ...v1, ...v2 };
    }
    if (ext === '.flac') return await readFlac(handle);
    if (ext === '.ogg' || ext === '.opus') return await readOgg(handle);
    return {};
  } catch {
    return {};
  } finally {
    await handle?.close().catch(() => undefined);
  }
}
