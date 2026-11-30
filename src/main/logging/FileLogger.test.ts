import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FileLogger, dayStamp, logFileName, timeStamp } from './FileLogger';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'crew-log-test-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const at = (iso: string) => new Date(iso); // local time when no zone is given

describe('file names and stamps', () => {
  it('uses the local date', () => {
    const d = new Date(2026, 10, 7, 9, 5, 3, 42);
    expect(dayStamp(d)).toBe('2026-11-07');
    expect(timeStamp(d)).toBe('2026-11-07 09:05:03.042');
    expect(logFileName(d)).toBe('crew-2026-11-07.log');
    expect(logFileName(d, true)).toBe('crew-2026-11-07.1.log');
  });
});

describe('FileLogger', () => {
  it('appends one line per message to the day file', () => {
    let now = at('2026-11-18T10:00:00');
    const logger = new FileLogger({ dir, now: () => now });
    logger.write('info', 'hello');
    now = at('2026-11-18T10:00:01');
    logger.write('error', 'boom');
    const text = readFileSync(join(dir, 'crew-2026-11-18.log'), 'utf8');
    expect(text.split('\n')).toEqual([
      '2026-11-18 10:00:00.000 INFO  hello',
      '2026-11-18 10:00:01.000 ERROR boom',
      '',
    ]);
  });

  it('starts a new file on a new day', () => {
    let now = at('2026-11-18T23:59:59');
    const logger = new FileLogger({ dir, now: () => now });
    logger.write('info', 'late');
    now = at('2026-11-19T00:00:01');
    logger.write('info', 'early');
    expect(readdirSync(dir).sort()).toEqual(['crew-2026-11-18.log', 'crew-2026-11-19.log']);
  });

  it('redacts tokens and keeps each message on one line', () => {
    const logger = new FileLogger({ dir, now: () => at('2026-11-18T10:00:00') });
    logger.write('error', 'failed\nAuthorization: Bearer abcdefghijklmnop1234');
    const text = readFileSync(join(dir, 'crew-2026-11-18.log'), 'utf8');
    expect(text).not.toContain('abcdefghijklmnop1234');
    expect(text.trimEnd().split('\n')).toHaveLength(1);
  });

  it('rotates a file that would pass the size cap, keeping at most two files per day', () => {
    const logger = new FileLogger({ dir, now: () => at('2026-11-18T10:00:00'), maxBytes: 400 });
    for (let i = 0; i < 60; i++) logger.write('info', `line ${i} ${'x'.repeat(30)}`);
    const names = readdirSync(dir).sort();
    expect(names).toEqual(['crew-2026-11-18.1.log', 'crew-2026-11-18.log']);
    for (const name of names) expect(statSync(join(dir, name)).size).toBeLessThanOrEqual(400);
    // the newest line is in the live file
    expect(readFileSync(join(dir, 'crew-2026-11-18.log'), 'utf8')).toContain('line 59 ');
  });

  it('continues an existing file after a restart (counts its size)', () => {
    writeFileSync(join(dir, 'crew-2026-11-18.log'), 'y'.repeat(390));
    const logger = new FileLogger({ dir, now: () => at('2026-11-18T10:00:00'), maxBytes: 400 });
    logger.write('info', 'new run');
    expect(readdirSync(dir).sort()).toEqual(['crew-2026-11-18.1.log', 'crew-2026-11-18.log']);
  });

  it('keeps 7 days (today and the 6 before) and deletes older files and nothing else', () => {
    for (const name of [
      'crew-2026-11-10.log', // 8 days ago: deleted
      'crew-2026-11-11.log',
      'crew-2026-11-11.1.log',
      'crew-2026-11-12.log', // 6 days ago: kept
      'crew-2026-11-17.log',
      'notes.txt',
      'crew-latest.log',
    ]) {
      writeFileSync(join(dir, name), 'x');
    }
    const logger = new FileLogger({ dir, now: () => at('2026-11-18T10:00:00') });
    expect(readdirSync(dir).sort()).toEqual([
      'crew-2026-11-12.log',
      'crew-2026-11-17.log',
      'crew-latest.log',
      'notes.txt',
    ]);
    expect(logger.prune()).toBe(0);
  });

  it('prunes again when the day changes', () => {
    let now = at('2026-11-18T10:00:00');
    const logger = new FileLogger({ dir, now: () => now });
    logger.write('info', 'today');
    now = at('2026-11-25T10:00:00'); // a week later: the 18th is now 7 days old
    logger.write('info', 'later');
    expect(readdirSync(dir)).toEqual(['crew-2026-11-25.log']);
  });

  it('never throws, even when the folder cannot be used', () => {
    const blocked = join(dir, 'file');
    writeFileSync(blocked, 'not a folder');
    const logger = new FileLogger({ dir: join(blocked, 'logs') });
    expect(() => logger.write('error', 'still fine')).not.toThrow();
  });
});
