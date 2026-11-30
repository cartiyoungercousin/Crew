import { describe, expect, it } from 'vitest';
import { MAX_ATTACHMENT_BYTES } from '@shared/attachments';
import {
  boxHeight,
  canSubmit,
  chipFromRef,
  pasteIsFiles,
  placeholderFor,
  planAdd,
  type Incoming,
} from './composerModel';

const file = (name: string, size = 100, key = `${name}:${size}`): Incoming => ({ name, size, key });

describe('planAdd: which dropped files join the attached ones', () => {
  it('adds new files in order', () => {
    const plan = planAdd([], [file('a.png'), file('b.txt')]);
    expect(plan).toEqual({ add: [0, 1], duplicates: 0, problem: null });
  });

  it('adds the same file once (dropped twice, or already attached)', () => {
    const plan = planAdd([{ key: 'a.png:100' }], [file('a.png'), file('b.txt'), file('b.txt')]);
    expect(plan.add).toEqual([1]);
    expect(plan.duplicates).toBe(2);
  });

  it('keeps the size cap per file and says so', () => {
    const plan = planAdd([], [file('big.zip', MAX_ATTACHMENT_BYTES + 1), file('ok.txt')]);
    expect(plan.add).toEqual([1]);
    expect(plan.problem).toBe('big.zip is over 20 MB, so it was left out.');
  });

  it('keeps the count cap, counting what is already attached', () => {
    const existing = Array.from({ length: 8 }, (_, i) => ({ key: `e${i}` }));
    const plan = planAdd(existing, [file('a'), file('b'), file('c'), file('d')]);
    expect(plan.add).toEqual([0, 1]);
    expect(plan.problem).toContain('A message can carry 10 files.');
    expect(plan.problem).toContain('1 more was left out too.');
  });
});

describe('the text box', () => {
  it('grows with its text and never under its minimum', () => {
    expect(boxHeight({ contentHeight: 20, panelHeight: 800, min: 44 })).toEqual({
      height: 44,
      scrolls: false,
    });
    expect(boxHeight({ contentHeight: 120.2, panelHeight: 800, min: 44 })).toEqual({
      height: 121,
      scrolls: false,
    });
  });

  it('stops at 40% of the panel and scrolls', () => {
    expect(boxHeight({ contentHeight: 900, panelHeight: 800, min: 44 })).toEqual({
      height: 320,
      scrolls: true,
    });
    expect(boxHeight({ contentHeight: 320, panelHeight: 800, min: 44 })).toEqual({
      height: 320,
      scrolls: false,
    });
  });

  it('gives a very short panel a usable box', () => {
    expect(boxHeight({ contentHeight: 500, panelHeight: 150, min: 44 })).toEqual({
      height: 96,
      scrolls: true,
    });
  });

  it('has something to send with words or with files', () => {
    expect(canSubmit('', 0)).toBe(false);
    expect(canSubmit('   \n', 0)).toBe(false);
    expect(canSubmit('hi', 0)).toBe(true);
    expect(canSubmit('', 1)).toBe(true);
  });

  it('names who the message goes to, and says when it waits in line', () => {
    expect(placeholderFor('Mika', 'send')).toBe('Message Mika…');
    expect(placeholderFor('Mika', 'queue')).toBe('Queue a message for Mika…');
  });

  it('takes a paste as files only when it holds no text (a spreadsheet copy keeps its text)', () => {
    expect(pasteIsFiles(1, '')).toBe(true);
    expect(pasteIsFiles(1, '1\t2\t3')).toBe(false);
    expect(pasteIsFiles(0, '')).toBe(false);
  });

  it('shows a staged file of an edited queued message as a chip', () => {
    expect(
      chipFromRef({ rel: '.crew-attachments/x/a.png', name: 'a.png', size: 5, image: true }, 'c1'),
    ).toEqual({
      id: 'c1',
      name: 'a.png',
      size: 5,
      image: true,
      key: 'ref:.crew-attachments/x/a.png',
    });
  });
});
