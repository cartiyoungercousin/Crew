import { describe, expect, it } from 'vitest';
import {
  MAX_TEXT_CHARS,
  checkCopy,
  checkSave,
  exportFileName,
  exportPath,
  parseReadRequest,
  suggestedName,
} from '@shared/historyExport/ipc';
import { DAY, richTurn, shortTurn } from '@shared/historyExport/exportFixture';
import { summarizeRun, type RunTurn } from '@shared/runRecord';
import { copyExportText, readExportTurns, saveExportFile } from './historyExportFiles';

function png(width = 300, height = 300): Uint8Array {
  const b = new Uint8Array(64);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  b.set([0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52], 8);
  const v = new DataView(b.buffer);
  v.setUint32(16, width);
  v.setUint32(20, height);
  return b;
}

describe('the read request', () => {
  it('accepts the three scopes and nothing else', () => {
    expect(parseReadRequest({ scope: 'turn', agentId: 'a', turnId: 't' })).toEqual({
      scope: 'turn',
      agentId: 'a',
      turnId: 't',
    });
    expect(parseReadRequest({ scope: 'agent', agentId: 'a', from: 5 })).toEqual({
      scope: 'agent',
      agentId: 'a',
      from: 5,
    });
    expect(parseReadRequest({ scope: 'project', roomId: 'r' })).toEqual({
      scope: 'project',
      roomId: 'r',
    });
    expect(parseReadRequest({ scope: 'project' })).toEqual({ scope: 'project', roomId: null });
    expect(parseReadRequest({ scope: 'turn', agentId: 'a' })).toBeNull();
    expect(parseReadRequest({ scope: 'agent' })).toBeNull();
    expect(parseReadRequest({ scope: 'everything' })).toBeNull();
    expect(parseReadRequest('x')).toBeNull();
    expect(parseReadRequest({ scope: 'agent', agentId: 'a', from: 'yesterday' })).toEqual({
      scope: 'agent',
      agentId: 'a',
    });
  });
});

describe('reading the turns of a scope', () => {
  const turns = Array.from({ length: 130 }, (_, i) =>
    shortTurn({
      agentId: i % 2 ? 'a2' : 'a1',
      turnId: `t${i}`,
      agentName: 'x',
      start: DAY + i * 60_000,
      prompt: `p${i}`,
    }),
  );
  const runs = {
    list: (q: { agentId?: string; roomId?: string; from?: number; limit?: number }) =>
      turns
        .filter(
          (t) =>
            (q.agentId ? t.agentId === q.agentId : true) && (q.from ? t.startedAt >= q.from : true),
        )
        .map((t) => summarizeRun(t, DAY))
        .sort((a, b) => b.startedAt - a.startedAt)
        .slice(0, q.limit ?? 200),
    get: (agentId: string, turnId: string): RunTurn | null =>
      turns.find((t) => t.agentId === agentId && t.turnId === turnId) ?? null,
  };

  it('returns one turn, or nothing for a turn that is gone', () => {
    expect(
      readExportTurns(runs, { scope: 'turn', agentId: 'a1', turnId: 't0' }).turns,
    ).toHaveLength(1);
    expect(readExportTurns(runs, { scope: 'turn', agentId: 'a1', turnId: 'nope' })).toEqual({
      turns: [],
      total: 0,
    });
  });

  it('returns at most 100 turns, newest first, and says how many matched', () => {
    const all = readExportTurns(runs, { scope: 'project', roomId: null });
    expect(all.turns).toHaveLength(100);
    expect(all.total).toBe(130);
    expect(all.turns[0]?.turnId).toBe('t129');
    const mine = readExportTurns(runs, { scope: 'agent', agentId: 'a2' });
    expect(mine.total).toBe(65);
    expect(mine.turns.every((t) => t.agentId === 'a2')).toBe(true);
  });

  it('answers an unreadable request, or no recorder, with nothing', () => {
    expect(readExportTurns(runs, { scope: 'bogus' })).toEqual({ turns: [], total: 0 });
    expect(readExportTurns(null, { scope: 'project' })).toEqual({ turns: [], total: 0 });
  });

  it('the turn it returns is the recorded one (a fixture with a helper keeps its steps)', () => {
    const rich = richTurn();
    const got = readExportTurns(
      { list: () => [], get: () => rich },
      { scope: 'turn', agentId: 'agent-1', turnId: 'turn-1' },
    );
    expect(got.turns[0]?.steps.length).toBeGreaterThan(10);
  });
});

describe('what main checks before it writes', () => {
  it('takes a real PNG and text of a sane size, and nothing else', () => {
    expect(checkSave({ format: 'png', fileName: 'a.png', data: png() })?.format).toBe('png');
    expect(checkSave({ format: 'png', fileName: 'a.png', data: new Uint8Array(100) })).toBeNull();
    expect(checkSave({ format: 'png', fileName: 'a.png', data: png(100, 100) })).toBeNull();
    expect(checkSave({ format: 'png', fileName: 'a.png', data: '<svg/>' })).toBeNull();
    expect(checkSave({ format: 'md', fileName: 'a', data: '# x' })?.fileName).toBe('a.md');
    expect(checkSave({ format: 'md', fileName: 'a', data: '' })).toBeNull();
    expect(
      checkSave({ format: 'md', fileName: 'a', data: 'x'.repeat(MAX_TEXT_CHARS + 1) }),
    ).toBeNull();
    expect(checkSave({ format: 'md', fileName: 'a', data: png() })).toBeNull();
    expect(checkSave({ format: 'exe', fileName: 'a', data: 'x' })).toBeNull();
    expect(checkSave(null)).toBeNull();
  });

  it('cleans the suggested name and adds the ending to the picked path', () => {
    expect(exportFileName('../../etc/passwd', 'md')).toBe('passwd.md');
    expect(exportFileName('My Report!.html', 'html')).toBe('my-report.html');
    expect(exportFileName(42, 'mmd')).toBe('crew-history.mmd');
    expect(exportPath('C:\\x\\report', 'md')).toBe('C:\\x\\report.md');
    expect(exportPath('C:\\x\\report.MD', 'md')).toBe('C:\\x\\report.MD');
    expect(suggestedName('Billing app', 'project', new Date(2026, 10, 24).getTime())).toBe(
      'crew-history-billing-app-2026-11-24',
    );
    expect(suggestedName('Fix it', 'turn', new Date(2026, 10, 24).getTime())).toBe(
      'crew-run-fix-it-2026-11-24',
    );
    expect(checkCopy({ text: 'hello' })).toBe('hello');
    expect(checkCopy({ text: '' })).toBeNull();
    expect(checkCopy({})).toBeNull();
  });
});

describe('saving where the owner picks', () => {
  const deps = (picked: string | null, fail = false) => {
    const writes: [string, Uint8Array | string][] = [];
    const asked: string[] = [];
    return {
      writes,
      asked,
      deps: {
        choosePath: (name: string) => {
          asked.push(name);
          return Promise.resolve(picked);
        },
        write: (path: string, data: Uint8Array | string) => {
          if (fail) throw new Error('disk full');
          writes.push([path, data]);
        },
      },
    };
  };

  it('writes to the path from the dialog, and only there', async () => {
    const d = deps('C:\\Users\\x\\Desktop\\report');
    const result = await saveExportFile(d.deps, {
      format: 'md',
      fileName: 'crew-history',
      data: '# hi',
    });
    expect(result).toEqual({ ok: true, path: 'C:\\Users\\x\\Desktop\\report.md' });
    expect(d.writes).toEqual([['C:\\Users\\x\\Desktop\\report.md', '# hi']]);
    expect(d.asked).toEqual(['crew-history.md']);
  });

  it('writes nothing when the owner cancels, or the data is not what it says', async () => {
    const cancelled = deps(null);
    expect(
      await saveExportFile(cancelled.deps, { format: 'md', fileName: 'a', data: 'x' }),
    ).toEqual({ ok: false, code: 'cancelled' });
    expect(cancelled.writes).toEqual([]);
    const bad = deps('C:\\x\\a.png');
    expect(
      await saveExportFile(bad.deps, { format: 'png', fileName: 'a', data: new Uint8Array(4) }),
    ).toEqual({ ok: false, code: 'bad_data' });
    expect(bad.asked).toEqual([]);
    expect(bad.writes).toEqual([]);
  });

  it('says so when the disk refuses', async () => {
    const d = deps('C:\\x\\a.md', true);
    expect(await saveExportFile(d.deps, { format: 'md', fileName: 'a', data: 'x' })).toEqual({
      ok: false,
      code: 'write_failed',
    });
  });

  it('copies text, and says when it cannot', async () => {
    let copied = '';
    expect(
      await copyExportText({ writeText: (t) => void (copied = t) }, { text: 'flowchart TD' }),
    ).toEqual({ ok: true });
    expect(copied).toBe('flowchart TD');
    expect(
      await copyExportText(
        {
          writeText: () => {
            throw new Error('no clipboard');
          },
        },
        { text: 'x' },
      ),
    ).toEqual({ ok: false, code: 'unavailable' });
    expect(await copyExportText({ writeText: () => undefined }, { text: '' })).toEqual({
      ok: false,
      code: 'bad_text',
    });
  });
});
