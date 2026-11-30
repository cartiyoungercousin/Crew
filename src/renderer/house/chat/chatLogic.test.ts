import { describe, expect, it } from 'vitest';
import type { BoardRow } from '../board/boardRows';
import {
  MAX_MESSAGE_CHARS,
  MESSAGE_PREVIEW_CHARS,
  THREAD_LIMIT,
  chatList,
  cleanMessage,
  composerState,
  needsYouCount,
  pickChatAgent,
  statusLine,
  stepChatAgent,
  threadMessages,
} from './chatLogic';

function row(id: string, status: BoardRow['status'], headline = 'idle', name = id): BoardRow {
  return {
    id,
    name,
    color: '#888888',
    status,
    headline,
    since: '',
    where: '',
    level: 0,
    out: null,
    request: null,
    waitMs: null,
  };
}

describe('the chat list', () => {
  it('puts whoever needs the owner first, with a dot, and keeps the board order for the rest', () => {
    const items = chatList([
      row('a', 'working', 'working: running tests'),
      row('b', 'waiting', 'waiting for you: Edit app.ts?'),
      row('c', 'idle'),
      row('d', 'waiting', 'waiting for you'),
    ]);
    expect(items.map((i) => i.id)).toEqual(['b', 'd', 'a', 'c']);
    expect(items.map((i) => i.needsYou)).toEqual([true, true, false, false]);
  });

  it('lists everybody, says who is out, and keeps a waiting agent that is out at the top', () => {
    const items = chatList([
      { ...row('a', 'idle'), out: 'cafe' },
      { ...row('b', 'idle'), out: 'walk' },
      { ...row('c', 'waiting', 'waiting for you'), out: 'cafe' },
      row('d', 'idle'),
    ]);
    expect(items.map((i) => i.id)).toEqual(['c', 'a', 'b', 'd']);
    expect(items.find((i) => i.id === 'a')?.line).toBe('Out · café');
    expect(items.find((i) => i.id === 'b')?.line).toBe('Out · walk');
    expect(items.find((i) => i.id === 'c')?.line).toBe('Needs your OK');
    expect(items.find((i) => i.id === 'c')?.out).toBe('cafe');
    expect(items.find((i) => i.id === 'd')?.out).toBeNull();
  });

  it('says what each agent is doing in a few words', () => {
    expect(statusLine(row('a', 'waiting', 'waiting for you: Edit app.ts?'))).toBe('Needs your OK');
    expect(statusLine(row('a', 'working', 'working: running the tests'))).toBe('Running the tests');
    expect(statusLine(row('a', 'working', 'working'))).toBe('Working');
    expect(statusLine(row('a', 'idle'))).toBe('Idle');
    expect(statusLine(row('a', 'error', 'ran into a problem: build failed'))).toBe(
      'Ran into a problem',
    );
    expect(statusLine(row('a', 'finished', 'finished: fix the login bug'))).toBe(
      'Finished: fix the login bug',
    );
  });

  it('cuts a long status to the width of the list', () => {
    const long = statusLine(
      row('a', 'working', `working: ${'updating the documentation '.repeat(5)}`),
    );
    expect(long.length).toBeLessThanOrEqual(34);
    expect(long.endsWith('…')).toBe(true);
  });

  it('counts the agents that need the owner', () => {
    expect(needsYouCount([row('a', 'waiting'), row('b', 'idle'), row('c', 'waiting')])).toBe(2);
    expect(needsYouCount([])).toBe(0);
  });
});

describe('who the panel opens on', () => {
  const rows = [row('a', 'idle'), row('b', 'waiting'), row('c', 'working')];
  it('the one asked for, else the one that was open, else the longest wait, else the first', () => {
    expect(pickChatAgent(rows, 'c', 'a')).toBe('c');
    expect(pickChatAgent(rows, null, 'a')).toBe('a');
    expect(pickChatAgent(rows, null, null)).toBe('b');
    expect(pickChatAgent([row('x', 'idle'), row('y', 'idle')], null, null)).toBe('x');
  });

  it('ignores an agent that is gone, and says null when nobody is home', () => {
    expect(pickChatAgent(rows, 'gone', 'also gone')).toBe('b');
    expect(pickChatAgent([], 'a', null)).toBeNull();
  });

  it('Up and Down step through the list and wrap', () => {
    const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    expect(stepChatAgent(items, 'a', 1)).toBe('b');
    expect(stepChatAgent(items, 'c', 1)).toBe('a');
    expect(stepChatAgent(items, 'a', -1)).toBe('c');
    expect(stepChatAgent(items, null, 1)).toBe('a');
    expect(stepChatAgent([], 'a', 1)).toBeNull();
  });
});

describe('the thread', () => {
  const m = (
    id: string,
    role: 'user' | 'assistant' | 'system',
    text: string,
    streaming = false,
  ) => ({
    id,
    role,
    text,
    streaming,
  });

  it('shows the owner and the agent, oldest first, and leaves system notes out', () => {
    const t = threadMessages([
      m('1', 'user', 'hi'),
      m('2', 'system', 'note'),
      m('3', 'assistant', 'hello'),
    ]);
    expect(t.map((x) => [x.id, x.role])).toEqual([
      ['1', 'user'],
      ['3', 'assistant'],
    ]);
  });

  it('keeps only the latest messages', () => {
    const many = Array.from({ length: 30 }, (_, i) => m(String(i), 'assistant', `message ${i}`));
    const t = threadMessages(many);
    expect(t).toHaveLength(THREAD_LIMIT);
    expect(t.at(-1)?.text).toBe('message 29');
    expect(threadMessages(many, 3)).toHaveLength(3);
  });

  it('clips a long message and says so, and skips empty ones (except one still streaming in)', () => {
    const long = 'word '.repeat(400);
    const [first] = threadMessages([m('1', 'assistant', long)]);
    expect(first?.clipped).toBe(true);
    expect(first?.text.length).toBeLessThanOrEqual(MESSAGE_PREVIEW_CHARS);
    expect(threadMessages([m('1', 'assistant', '   ')])).toEqual([]);
    expect(threadMessages([m('1', 'assistant', '', true)])).toHaveLength(1);
  });
});

describe('what is sent', () => {
  it('trims, refuses nothing-but-space and caps the length', () => {
    expect(cleanMessage('  hello there \n')).toBe('hello there');
    expect(cleanMessage('   \n ')).toBeNull();
    expect(cleanMessage('')).toBeNull();
    expect(cleanMessage('x'.repeat(MAX_MESSAGE_CHARS + 50))).toHaveLength(MAX_MESSAGE_CHARS);
  });

  it('a session in the owner terminal is read-only; nobody picked says so', () => {
    expect(composerState({ external: false })).toEqual({ canSend: true, note: null });
    expect(composerState({ external: true }).canSend).toBe(false);
    expect(composerState({ external: true }).note).toMatch(/terminal/);
    expect(composerState(null).canSend).toBe(false);
  });
});
