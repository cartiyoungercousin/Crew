import { describe, expect, it } from 'vitest';
import { formatBytes, type CleanupReport } from '@shared/storage';
import { STORAGE_NOTE, cleanupSummary, removeWorktreeCopy } from './storageText';

const report = (extra: Partial<CleanupReport> = {}): CleanupReport => ({
  freedBytes: 0,
  shadowsCompacted: 0,
  shadowsSkippedBusy: 0,
  orphanShadowsRemoved: 0,
  workspacesRemoved: 0,
  workspacesKept: [],
  errors: [],
  ...extra,
});

describe('formatBytes', () => {
  it('writes sizes in plain units', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(-5)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(119 * 1024 * 1024)).toBe('119 MB');
    expect(formatBytes(3.2 * 1024 ** 3)).toBe('3.2 GB');
  });
});

describe('cleanupSummary', () => {
  it('says when nothing was needed', () => {
    expect(cleanupSummary(report())).toBe('Nothing needed cleaning.');
  });
  it('names what was freed and what was left alone', () => {
    const text = cleanupSummary(
      report({
        freedBytes: 80 * 1024 * 1024,
        shadowsCompacted: 3,
        orphanShadowsRemoved: 1,
        workspacesRemoved: 2,
        shadowsSkippedBusy: 1,
        workspacesKept: ['a'],
      }),
    );
    expect(text).toContain('Freed 80.0 MB');
    expect(text).toContain('compacted 3 undo histories');
    expect(text).toContain('removed 1 undo history of deleted folders');
    expect(text).toContain('removed 2 empty agent folders');
    expect(text).toContain('1 skipped because an agent is working there');
    expect(text).toContain('Kept 1 folder that holds files');
  });
});

describe('the removal dialog and the note', () => {
  it('says exactly what is deleted', () => {
    const copy = removeWorktreeCopy({ path: 'C:\\w\\r.crew\\x', branch: 'crew/x', bytes: 2048 });
    expect(copy.body).toContain('deletes the folder below and everything in it (2.0 KB)');
    expect(copy.detail).toContain('crew/x stays in your repository');
  });
  it('promises ~/.claude is never touched', () => {
    expect(STORAGE_NOTE).toMatch(/~\/\.claude/);
    expect(STORAGE_NOTE).toMatch(/never touched/);
  });
});
