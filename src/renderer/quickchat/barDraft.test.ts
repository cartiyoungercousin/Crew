import { beforeEach, describe, expect, it } from 'vitest';
import { barDraft } from './barDraft';

beforeEach(() => barDraft.reset());

describe('the quick-chat bar keeps a half-typed message', () => {
  it('is still there when the bar opens again', () => {
    barDraft.typed('look at the failing test and');
    expect(barDraft.read()).toEqual({ text: 'look at the failing test and', error: null });
  });

  it('is empty again once the message went', () => {
    barDraft.typed('run the tests');
    barDraft.sending('run the tests');
    expect(barDraft.read().text).toBe('');
  });

  it('keeps what was typed after the send began', () => {
    barDraft.typed('run the tests');
    barDraft.sending('run the tests');
    barDraft.typed('and then');
    barDraft.failed('run the tests', 'The agent is busy.');
    expect(barDraft.read()).toEqual({ text: 'and then', error: 'The agent is busy.' });
  });

  it('a send that failed after the bar was closed brings its words and the reason back', () => {
    barDraft.typed('run the tests');
    barDraft.sending('run the tests');
    barDraft.failed('run the tests', 'The agent is busy.');
    expect(barDraft.read()).toEqual({ text: 'run the tests', error: 'The agent is busy.' });
    barDraft.clearError();
    expect(barDraft.read().error).toBeNull();
  });
});
