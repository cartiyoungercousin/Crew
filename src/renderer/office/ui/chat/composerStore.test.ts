import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AttachmentRef } from '@shared/attachments';
import {
  addFiles,
  beginEdit,
  clearAfterSend,
  clearDraft,
  endEdit,
  endEditGone,
  getDraft,
  getEditingId,
  setDraftText,
  setStagedFiles,
  stageDraftFiles,
  thumbFor,
} from './composerStore';

const ref = (name: string): AttachmentRef => ({
  rel: `.crew/${name}`,
  name,
  size: 3,
  image: true,
});
const picture = (name: string) =>
  ({ name, size: 3, type: 'image/png', lastModified: 1 }) as unknown as File;

const revoked: string[] = [];
let released: (() => void) | null = null;
let blobs = 0;
const g = globalThis as unknown as Record<string, unknown>;
const saved = {
  window: g.window,
  createObjectURL: URL.createObjectURL,
  revokeObjectURL: URL.revokeObjectURL,
};

beforeEach(() => {
  revoked.length = 0;
  URL.createObjectURL = () => `blob:${++blobs}`;
  URL.revokeObjectURL = (url: string) => void revoked.push(url);
  g.window = {
    crew: {
      getPathForFile: (f: File) => `C:/x/${f.name}`,
      stageAttachments: (_agent: string, items: { path?: string }[]) =>
        new Promise((resolve) => {
          released = () =>
            resolve({
              ok: true,
              refs: items.map((i) => ref((i.path ?? '').split('/').pop() ?? 'p.png')),
            });
        }),
    },
  };
});

afterEach(() => {
  for (const id of ['ag', 'other']) {
    endEdit(id);
    clearDraft(id);
  }
  g.window = saved.window;
  URL.createObjectURL = saved.createObjectURL;
  URL.revokeObjectURL = saved.revokeObjectURL;
  vi.restoreAllMocks();
});

describe('editing a queued message keeps the half-written draft', () => {
  it('Cancel brings the draft and its files back', async () => {
    g.window = { crew: { getPathForFile: () => 'C:/x/mine.png' } };
    await addFiles('ag', [picture('mine.png')]);
    setDraftText('ag', 'my long half-written message');
    const mine = getDraft('ag').files[0]!;

    beginEdit('ag', 'q1', 'queued text', [ref('old.png')]);
    expect(getEditingId('ag')).toBe('q1');
    expect(getDraft('ag').text).toBe('queued text');
    expect(getDraft('ag').files.map((f) => f.name)).toEqual(['old.png']);
    expect(revoked).toEqual([]); // the saved chip's thumbnail is not thrown away while it waits

    expect(endEdit('ag')).toBe(true);
    expect(getEditingId('ag')).toBeNull();
    expect(getDraft('ag').text).toBe('my long half-written message');
    expect(getDraft('ag').files).toEqual([mine]);
  });

  it('editing a second message keeps the first saved draft, and ending twice does nothing', () => {
    setDraftText('ag', 'first thought');
    beginEdit('ag', 'q1', 'one', []);
    beginEdit('ag', 'q2', 'two', []);
    expect(getEditingId('ag')).toBe('q2');
    endEdit('ag');
    expect(getDraft('ag').text).toBe('first thought');
    expect(endEdit('ag')).toBe(false);
    expect(getDraft('ag').text).toBe('first thought');
  });

  it('the edit state belongs to its agent', () => {
    setDraftText('other', 'elsewhere');
    beginEdit('ag', 'q1', 'one', []);
    expect(getEditingId('other')).toBeNull();
    expect(getDraft('other').text).toBe('elsewhere');
  });

  it('Save: what was sent leaves, the saved draft returns', async () => {
    setDraftText('ag', 'half written');
    beginEdit('ag', 'q1', 'edited', []);
    clearAfterSend('ag', [], 'edited');
    endEdit('ag');
    expect(getDraft('ag').text).toBe('half written');
  });
});

describe('the queued message goes out while it is being edited', () => {
  it('brings the half-written message back when the edit was not touched', () => {
    setDraftText('gone', 'half a thought');
    beginEdit('gone', 'q1', 'queued words', []);
    endEditGone('gone');
    expect(getDraft('gone').text).toBe('half a thought');
    expect(getEditingId('gone')).toBeNull();
  });
  it('never throws away words the owner changed', () => {
    setDraftText('gone', 'half a thought');
    beginEdit('gone', 'q1', 'queued words', []);
    setDraftText('gone', 'queued words, and more');
    endEditGone('gone');
    expect(getDraft('gone').text).toBe('half a thought\n\nqueued words, and more');
    setDraftText('gone', '');
    beginEdit('gone', 'q2', 'queued words', []);
    setDraftText('gone', 'queued words, and more');
    endEditGone('gone');
    expect(getDraft('gone').text).toBe('queued words, and more');
  });
});

describe('after a send only what was sent is cleared', () => {
  it('words typed while the files were being copied stay', async () => {
    await addFiles('ag', [picture('a.png')]);
    setDraftText('ag', 'look at this');
    const sent = getDraft('ag').files[0]!.thumb;
    const staging = stageDraftFiles('ag');
    setDraftText('ag', 'next thought typed while copying');
    released!();
    const staged = await staging;
    if (!staged.ok) throw new Error('staging failed');
    clearAfterSend('ag', staged.refs);
    expect(getDraft('ag').text).toBe('next thought typed while copying');
    expect(getDraft('ag').files).toEqual([]);
    expect(thumbFor('.crew/a.png')).toBe(sent);
  });

  it('a file added while staging stays, the sent one goes', async () => {
    await addFiles('ag', [picture('a.png')]);
    const staging = stageDraftFiles('ag');
    await addFiles('ag', [picture('late.png')]);
    released!();
    const staged = await staging;
    if (!staged.ok) throw new Error('staging failed');
    clearAfterSend('ag', staged.refs, '');
    expect(getDraft('ag').files.map((f) => f.name)).toEqual(['late.png']);
  });

  it('the text sent is cleared when it is unchanged', () => {
    setDraftText('ag', 'hello ');
    clearAfterSend('ag', [], 'hello');
    expect(getDraft('ag').text).toBe('');
  });

  it('words typed while a plain message was sent stay', () => {
    setDraftText('ag', 'hello and more');
    clearAfterSend('ag', [], 'hello');
    expect(getDraft('ag').text).toBe('hello and more');
  });
});

describe('a thumbnail the chat still shows is never revoked', () => {
  it('cancelling an edit leaves the sent picture alive', async () => {
    await addFiles('ag', [picture('a.png')]);
    const sent = getDraft('ag').files[0]!.thumb;
    const staging = stageDraftFiles('ag');
    released!();
    const staged = await staging;
    if (!staged.ok) throw new Error('staging failed');
    clearAfterSend('ag', staged.refs);
    expect(thumbFor('.crew/a.png')).toBe(sent);

    setStagedFiles('ag', staged.refs);
    clearDraft('ag');
    beginEdit('ag', 'q1', 'queued', staged.refs);
    endEdit('ag');
    expect(revoked).toEqual([]);
    expect(thumbFor('.crew/a.png')).toBe(sent);
  });

  it('a thumbnail only the draft owns is revoked when its chip goes', async () => {
    await addFiles('ag', [picture('b.png')]);
    const own = getDraft('ag').files[0]!.thumb;
    clearDraft('ag');
    expect(revoked).toEqual([own]);
  });
});
