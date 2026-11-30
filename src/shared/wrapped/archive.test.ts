import { describe, expect, it } from 'vitest';
import { fileFingerprint, mergeWrappedRows, parseArchived, toArchived } from './archive';
import type { WrappedTurnRow } from './types';

const row = (over: Partial<WrappedTurnRow> = {}): WrappedTurnRow => ({
  agentId: 'a1',
  agentName: 'Scout',
  roomId: 'room-1',
  terminal: false,
  startedAt: 1000,
  endedAt: 2000,
  outcome: 'done',
  durationMs: 1000,
  usage: { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 },
  files: ['src/a.ts', 'src/b.ts'],
  approvals: 1,
  testRuns: 2,
  failedTestRuns: 1,
  ...over,
});

describe('the lifetime archive (Crew Wrapped "All time")', () => {
  it('a file fingerprint is 16 hex digits, stable, and differs between paths', () => {
    expect(fileFingerprint('src/a.ts')).toMatch(/^[0-9a-f]{16}$/);
    expect(fileFingerprint('src/a.ts')).toBe(fileFingerprint('src/a.ts'));
    expect(fileFingerprint('src/a.ts')).not.toBe(fileFingerprint('src/b.ts'));
    const many = new Set(Array.from({ length: 20_000 }, (_, i) => fileFingerprint(`src/f${i}.ts`)));
    expect(many.size).toBe(20_000);
  });

  it('keeps no path: every file becomes a fingerprint, and fingerprinting twice changes nothing', () => {
    const kept = toArchived(row());
    expect(kept.files.every((f) => /^[0-9a-f]{16}$/.test(f))).toBe(true);
    expect(JSON.stringify(kept)).not.toContain('src/');
    expect(toArchived(kept)).toEqual(kept);
    expect({ ...kept, files: [] }).toEqual({ ...row(), files: [] });
  });

  it('reads back what it wrote, and skips a damaged or running row instead of throwing', () => {
    const kept = toArchived(row());
    expect(parseArchived(JSON.stringify(kept))).toEqual(kept);
    expect(parseArchived('{not json')).toBeNull();
    expect(parseArchived('null')).toBeNull();
    expect(parseArchived(JSON.stringify({ ...kept, outcome: 'running' }))).toBeNull();
    expect(parseArchived(JSON.stringify({ agentId: 'a1' }))).toBeNull();
    const terminal = parseArchived(
      JSON.stringify(toArchived(row({ roomId: null, terminal: true, usage: undefined }))),
    );
    expect(terminal).toMatchObject({ roomId: null, terminal: true });
    expect(terminal!.usage).toBeUndefined();
  });

  it('merges the archive with the live history: one row per turn (the live copy wins), files fingerprinted on both sides', () => {
    const archived = new Map([
      ['a1\u0000t1', toArchived(row({ approvals: 0 }))],
      ['a1\u0000t0', toArchived(row({ startedAt: 10, endedAt: 20 }))],
    ]);
    const merged = mergeWrappedRows(archived, [{ key: 'a1\u0000t1', row: row({ approvals: 3 }) }]);
    expect(merged).toHaveLength(2);
    expect(merged.find((r) => r.startedAt === 1000)!.approvals).toBe(3);
    expect(new Set(merged.flatMap((r) => r.files)).size).toBe(2);
  });
});
