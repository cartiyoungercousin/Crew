import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { createZip } from './zip';

// A minimal reader, written from the zip spec, so the test does not trust the writer's own idea of
// the format
function readZip(zip: Buffer): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  const end = zip.length - 22;
  expect(zip.readUInt32LE(end)).toBe(0x06054b50);
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  for (let i = 0; i < count; i++) {
    expect(zip.readUInt32LE(at)).toBe(0x02014b50);
    const method = zip.readUInt16LE(at + 10);
    const crc = zip.readUInt32LE(at + 16);
    const packed = zip.readUInt32LE(at + 20);
    const size = zip.readUInt32LE(at + 24);
    const nameLen = zip.readUInt16LE(at + 28);
    const extraLen = zip.readUInt16LE(at + 30);
    const commentLen = zip.readUInt16LE(at + 32);
    const local = zip.readUInt32LE(at + 42);
    const name = zip.subarray(at + 46, at + 46 + nameLen).toString('utf8');
    expect(zip.readUInt32LE(local)).toBe(0x04034b50);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const raw = zip.subarray(start, start + packed);
    const data = method === 8 ? inflateRawSync(raw) : raw;
    expect(data.length).toBe(size);
    expect(crcOf(data)).toBe(crc);
    out.set(name, Buffer.from(data));
    at += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

function crcOf(data: Uint8Array): number {
  let c = ~0;
  for (const byte of data) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return ~c >>> 0;
}

describe('createZip', () => {
  it('round-trips text and binary entries', () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5, 250, 251, 252]);
    const text = Buffer.from('what happened\n'.repeat(200) + 'ünïcode ✓', 'utf8');
    const zip = createZip([
      { name: 'report.txt', data: text },
      { name: 'screenshot.png', data: png },
    ]);
    const files = readZip(zip);
    expect([...files.keys()]).toEqual(['report.txt', 'screenshot.png']);
    expect(files.get('report.txt')!.equals(text)).toBe(true);
    expect(files.get('screenshot.png')!.equals(png)).toBe(true);
  });

  it('stores data that does not shrink, deflates data that does', () => {
    const small = createZip([{ name: 'a.txt', data: Buffer.from('x') }]);
    expect(small.readUInt16LE(8)).toBe(0); // method: stored
    const big = createZip([{ name: 'a.txt', data: Buffer.from('abc'.repeat(500)) }]);
    expect(big.readUInt16LE(8)).toBe(8); // method: deflate
    expect(big.length).toBeLessThan(500);
  });

  it('handles an empty file and an empty archive', () => {
    expect(
      readZip(createZip([{ name: 'empty.txt', data: Buffer.alloc(0) }])).get('empty.txt')!.length,
    ).toBe(0);
    expect(readZip(createZip([])).size).toBe(0);
  });

  it('refuses names that could escape the folder', () => {
    for (const name of ['', '/etc/x', '..\\x', 'a/../../x', 'a\\b'])
      expect(() => createZip([{ name, data: Buffer.from('x') }])).toThrow();
  });

  it('writes a valid date even for an early clock', () => {
    const zip = createZip([{ name: 'a.txt', data: Buffer.from('x') }], new Date(1975, 0, 1));
    expect(zip.readUInt16LE(12) >> 9).toBe(0);
  });
});
