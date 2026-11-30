import { afterEach, describe, expect, it } from 'vitest';
import type { Step } from '@shared/workflow';
import {
  applyEdit,
  closeSession,
  getSession,
  historyKey,
  openSession,
  redoEdit,
  undoEdit,
} from './workflowSession';

// A structural edit is whatever the editor model returns; the session only keeps the step lists.
const steps = (...ids: string[]): Step[] => ids.map((id) => ({ id }) as unknown as Step);
const edit = (...ids: string[]) =>
  applyEdit({ ok: true, steps: steps(...ids), focusId: '', notes: [] });
const ids = (): string[] => getSession().draft.steps.map((s) => s.id);

afterEach(() => closeSession());

describe('workflow editor undo and redo', () => {
  it('redo walks forward again after undo, step by step', () => {
    openSession(null, { fresh: true });
    edit('a');
    edit('a', 'b');
    edit('a', 'b', 'c');
    expect(undoEdit()).toBe(true);
    expect(undoEdit()).toBe(true);
    expect(ids()).toEqual(['a']);
    expect(redoEdit()).toBe(true);
    expect(ids()).toEqual(['a', 'b']);
    expect(redoEdit()).toBe(true);
    expect(ids()).toEqual(['a', 'b', 'c']);
    expect(redoEdit()).toBe(false);
    expect(undoEdit()).toBe(true);
    expect(ids()).toEqual(['a', 'b']);
  });

  it('a new edit after an undo clears what could be redone', () => {
    openSession(null, { fresh: true });
    edit('a');
    edit('a', 'b');
    undoEdit();
    expect(getSession().future).toHaveLength(1);
    edit('a', 'x');
    expect(getSession().future).toHaveLength(0);
    expect(redoEdit()).toBe(false);
    expect(ids()).toEqual(['a', 'x']);
  });

  it('a refused edit changes neither history', () => {
    openSession(null, { fresh: true });
    edit('a');
    undoEdit();
    applyEdit({ ok: false, error: 'A loop cannot enter a loop.' });
    expect(getSession().future).toHaveLength(1);
    expect(redoEdit()).toBe(true);
    expect(ids()).toEqual(['a']);
  });

  it('opening another workflow starts with empty histories', () => {
    openSession(null, { fresh: true });
    edit('a');
    undoEdit();
    openSession(null, { fresh: true });
    expect(getSession().history).toHaveLength(0);
    expect(getSession().future).toHaveLength(0);
  });
});

describe('historyKey', () => {
  const key = (
    k: string,
    mods: Partial<Record<'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey', boolean>> = {},
  ) =>
    historyKey({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods });

  it('Ctrl+Z undoes; Ctrl+Shift+Z and Ctrl+Y redo; Cmd works the same on a Mac', () => {
    expect(key('z', { ctrlKey: true })).toBe('undo');
    expect(key('Z', { ctrlKey: true, shiftKey: true })).toBe('redo');
    expect(key('y', { ctrlKey: true })).toBe('redo');
    expect(key('z', { metaKey: true })).toBe('undo');
    expect(key('z', { metaKey: true, shiftKey: true })).toBe('redo');
  });

  it('ignores plain letters, Alt chords and other shortcuts', () => {
    expect(key('z')).toBeNull();
    expect(key('y')).toBeNull();
    expect(key('z', { ctrlKey: true, altKey: true })).toBeNull();
    expect(key('y', { ctrlKey: true, shiftKey: true })).toBeNull();
    expect(key('d', { ctrlKey: true })).toBeNull();
  });
});
