import { afterEach, describe, expect, it } from 'vitest';
import { turnOfMessage } from './chatJump';
import {
  backToHistory,
  closeRunView,
  getRunViewState,
  openRunFromHistory,
  openRunHistory,
  openRunView,
  toggleRunHistory,
} from './runViewState';

afterEach(() => closeRunView());

describe('the Run view store', () => {
  it('opens one turn (or an agent’s latest) as a flowchart', () => {
    openRunView({ agentId: 'a1', turnId: 't7' });
    expect(getRunViewState()).toMatchObject({
      open: true,
      mode: 'run',
      agentId: 'a1',
      turnId: 't7',
      fromHistory: false,
    });
    openRunView({ agentId: 'a2' });
    expect(getRunViewState()).toMatchObject({ mode: 'run', agentId: 'a2', turnId: null });
  });

  it('opens the history, optionally narrowed to an agent', () => {
    openRunHistory();
    expect(getRunViewState()).toMatchObject({ open: true, mode: 'history', historyAgentId: null });
    openRunHistory({ agentId: 'a3' });
    expect(getRunViewState().historyAgentId).toBe('a3');
  });

  it('goes from the history into a turn and back', () => {
    openRunHistory();
    openRunFromHistory({ agentId: 'a1', turnId: 't1' });
    expect(getRunViewState()).toMatchObject({
      mode: 'run',
      fromHistory: true,
      agentId: 'a1',
      turnId: 't1',
    });
    backToHistory();
    expect(getRunViewState()).toMatchObject({
      open: true,
      mode: 'history',
      agentId: null,
      fromHistory: false,
    });
  });

  it('starts each open afresh and closes cleanly', () => {
    openRunHistory();
    const first = getRunViewState().openCount;
    openRunView({ agentId: 'a1' });
    expect(getRunViewState().openCount).toBeGreaterThan(first);
    closeRunView();
    expect(getRunViewState()).toMatchObject({ open: false, agentId: null, turnId: null });
  });

  it('toggles the history from the toolbar button', () => {
    toggleRunHistory();
    expect(getRunViewState()).toMatchObject({ open: true, mode: 'history' });
    toggleRunHistory();
    expect(getRunViewState().open).toBe(false);
  });
});

describe('turnOfMessage: which turn a chat message belongs to', () => {
  it('reads the turn out of the ids the chat gives messages', () => {
    expect(turnOfMessage('turn-lm3k-1:user')).toBe('turn-lm3k-1');
    expect(turnOfMessage('turn-lm3k-1:a42')).toBe('turn-lm3k-1');
    // a terminal session's turn ids hold colons themselves
    expect(turnOfMessage('ext-9:t3:user')).toBe('ext-9:t3');
    expect(turnOfMessage('ext-9:t3:a7')).toBe('ext-9:t3');
  });

  it('says nothing for a message that is not part of a turn', () => {
    expect(turnOfMessage('note-123')).toBeNull();
    expect(turnOfMessage('turn-1:n5')).toBeNull();
    expect(turnOfMessage(':user')).toBeNull();
    expect(turnOfMessage('')).toBeNull();
  });
});
