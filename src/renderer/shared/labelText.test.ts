import { describe, expect, it } from 'vitest';
import {
  helperCountText,
  isBareState,
  labelStatus,
  shortTitle,
  tidyName,
  withoutHelperClause,
} from './labelText';

describe('isBareState (a status that only says the state)', () => {
  it('is true for the state word alone, with or without the ellipsis', () => {
    for (const text of ['Thinking…', 'thinking', 'Working.', 'Done', 'Finished', 'Idle', 'Ready…']) {
      expect(isBareState(text), text).toBe(true);
    }
  });
  it('is false once there is something to read', () => {
    for (const text of ['Reading settings.ts', 'Waiting in the terminal', 'Thinking about the plan', '']) {
      expect(isBareState(text), text).toBe(false);
    }
  });
});

describe('helperCountText', () => {
  it('says one or many', () => {
    expect(helperCountText(1)).toBe('1 helper');
    expect(helperCountText(7)).toBe('7 helpers');
  });
});

describe('withoutHelperClause (the lead says its helpers once)', () => {
  it('drops a sentence that is only about the helpers', () => {
    expect(withoutHelperClause('Waiting on 7 helpers')).toBe('');
    expect(withoutHelperClause('Waiting on a helper')).toBe('');
  });
  it('keeps the rest of the sentence', () => {
    expect(withoutHelperClause('Waiting on 2 helpers and a background command')).toBe(
      'Waiting on a background command',
    );
  });
  it('leaves every other status alone', () => {
    expect(withoutHelperClause('Waiting in the terminal')).toBe('Waiting in the terminal');
    expect(withoutHelperClause('Waiting on a background command')).toBe(
      'Waiting on a background command',
    );
  });
});

describe('tidyName', () => {
  it('drops the broken last word of a name that was already cut', () => {
    expect(tidyName('Visual design pass with music refer…')).toBe('Visual design pass with music…');
  });
  it('keeps a whole name and a single long word', () => {
    expect(tidyName('release-prep')).toBe('release-prep');
    expect(tidyName('Supercalifragilisticexpiali…')).toBe('Supercalifragilisticexpiali…');
  });
});

describe('shortTitle (a task as a short name)', () => {
  it('keeps a title that fits', () => {
    expect(shortTitle('Audit the build')).toBe('Audit the build');
  });
  it('cuts at a word, never ends on a joining word, and has one ellipsis', () => {
    expect(shortTitle('T3+T4 routing cleanup and regression pass')).toBe('T3+T4 routing…');
    expect(shortTitle('Migrate settings to the new schema')).toBe('Migrate settings…');
    expect(shortTitle('Docs sweep for the API pages')).toBe('Docs sweep…');
  });
  it('cuts one very long word', () => {
    const out = shortTitle('Supercalifragilisticexpialidocious work', 12);
    expect(out.endsWith('…')).toBe(true);
    expect(out.length).toBeLessThanOrEqual(12);
  });
  it('never doubles an ellipsis the title came with', () => {
    expect(shortTitle('T3+T4 routing cleanup and…')).not.toMatch(/…….*…|…\s*…/);
    expect(shortTitle('T3+T4 routing cleanup and…').match(/…/g)?.length).toBe(1);
  });
});

describe('labelStatus (what a label says after the name)', () => {
  it('says nothing for the state alone', () => {
    expect(labelStatus('Thinking…')).toBe('');
    expect(labelStatus('Done')).toBe('');
    expect(labelStatus('')).toBe('');
  });
  it('keeps the state word for a label that needs the owner', () => {
    expect(labelStatus('Error', true)).toBe('Error');
  });
  it('keeps a short line whole, without a parenthesis', () => {
    expect(labelStatus('Editing cache.ts')).toBe('Editing cache.ts');
    expect(labelStatus('Waiting in the terminal (a prompt, or a tool still running)')).toBe(
      'Waiting in the terminal',
    );
  });
  it('cuts a long line to three words with one ellipsis', () => {
    expect(labelStatus('Running `npm run build --workspaces --if-present`')).toBe(
      'Running npm run build -…',
    );
  });
});
