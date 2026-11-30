import { describe, expect, it } from 'vitest';
import {
  PROMPT_SHOW_MS,
  PROMPT_STALE_MS,
  PromptQueue,
  PromptWatcher,
  finishedText,
  needsText,
  type PromptAgent,
  type PromptEvent,
} from './prompts';

function agent(
  id: string,
  visual = 'idle',
  requestId: string | null = null,
  task = '',
): PromptAgent {
  return { id, name: id[0]!.toUpperCase() + id.slice(1), visual, requestId, taskTitle: task };
}

function event(key: string, kind: 'needs' | 'finished', at: number, agentId = 'maya'): PromptEvent {
  return {
    key,
    kind,
    agentId,
    name: agentId,
    text: key,
    requestId: kind === 'needs' ? key : null,
    at,
  };
}

describe('the prompt words', () => {
  it('says who needs the owner and who finished what', () => {
    expect(needsText('Maya')).toBe('Maya needs your OK');
    expect(finishedText('Theo', 'fix the login bug')).toBe('Theo finished: fix the login bug');
    expect(finishedText('Theo', '')).toBe('Theo finished a task');
  });

  it('cuts a long task title and keeps only its first line', () => {
    const text = finishedText(
      'Theo',
      `${'refactor the settings screen and its tests '.repeat(3)}\nsecond line`,
    );
    expect(text.startsWith('Theo finished: refactor the settings')).toBe(true);
    expect(text.endsWith('…')).toBe(true);
    expect(text).not.toMatch(/second line/);
    expect(text.length).toBeLessThan(60);
  });
});

describe('the watcher (events from the state stream)', () => {
  it('announces nothing that was already true when it first looked', () => {
    const w = new PromptWatcher();
    expect(w.observe([agent('maya', 'needs_approval', 'r1'), agent('theo', 'done')], 0)).toEqual(
      [],
    );
    expect(w.observe([agent('maya', 'needs_approval', 'r1'), agent('theo', 'done')], 1)).toEqual(
      [],
    );
  });

  it('a new approval request is a needs-you event, once', () => {
    const w = new PromptWatcher();
    w.observe([agent('maya', 'working')], 0);
    const first = w.observe([agent('maya', 'needs_approval', 'r1')], 1);
    expect(first.map((e) => [e.kind, e.key, e.text])).toEqual([
      ['needs', 'needs:maya:r1', 'Maya needs your OK'],
    ]);
    expect(w.observe([agent('maya', 'needs_approval', 'r1')], 2)).toEqual([]);
    // the next request is a new event
    expect(w.observe([agent('maya', 'needs_approval', 'r2')], 3).map((e) => e.key)).toEqual([
      'needs:maya:r2',
    ]);
  });

  it('an agent that goes from working to done is a finished event, with the task title', () => {
    const w = new PromptWatcher();
    w.observe([agent('theo', 'editing', null, 'fix the login bug')], 0);
    const out = w.observe([agent('theo', 'done', null, 'fix the login bug')], 1);
    expect(out.map((e) => [e.kind, e.text])).toEqual([
      ['finished', 'Theo finished: fix the login bug'],
    ]);
    // still done: nothing new; a second finish later is a second event
    expect(w.observe([agent('theo', 'done', null, 'fix the login bug')], 2)).toEqual([]);
    w.observe([agent('theo', 'thinking', null, 'next')], 3);
    expect(w.observe([agent('theo', 'done', null, 'next')], 4).map((e) => e.key)).toEqual([
      'finished:theo:2',
    ]);
  });

  it('an agent that appears already done does not announce a finish', () => {
    const w = new PromptWatcher();
    w.observe([agent('maya')], 0);
    expect(w.observe([agent('maya'), agent('new', 'done')], 1)).toEqual([]);
  });
});

describe('the queue', () => {
  it('shows one prompt at a time and hides it after eight seconds', () => {
    const q = new PromptQueue();
    q.offer(event('a', 'finished', 0));
    q.offer(event('b', 'finished', 100));
    expect(q.tick(0)?.key).toBe('a');
    expect(q.tick(PROMPT_SHOW_MS - 1)?.key).toBe('a');
    expect(q.tick(PROMPT_SHOW_MS)?.key).toBe('b');
    expect(q.tick(PROMPT_SHOW_MS * 2 + 1)).toBeNull();
  });

  it('does not announce the same event twice', () => {
    const q = new PromptQueue();
    expect(q.offer(event('a', 'needs', 0))).toBe(true);
    expect(q.offer(event('a', 'needs', 5))).toBe(false);
    q.tick(0);
    q.tick(PROMPT_SHOW_MS + 1);
    expect(q.offer(event('a', 'needs', 20000))).toBe(false);
    expect(q.tick(20000)).toBeNull();
  });

  it('puts a needs-you before a finished, and a needs-you replaces a finished that is showing', () => {
    const q = new PromptQueue();
    q.offer(event('f1', 'finished', 0));
    q.offer(event('n1', 'needs', 10));
    expect(q.tick(10)?.key).toBe('n1');
    const q2 = new PromptQueue();
    q2.offer(event('f1', 'finished', 0));
    expect(q2.tick(0)?.key).toBe('f1');
    q2.offer(event('n1', 'needs', 1000));
    expect(q2.tick(1000)?.key).toBe('n1');
    // a needs-you showing is not replaced by another needs-you: it finishes its eight seconds first
    q2.offer(event('n2', 'needs', 2000));
    expect(q2.tick(2000)?.key).toBe('n1');
    expect(q2.tick(1000 + PROMPT_SHOW_MS)?.key).toBe('n2');
  });

  it('drops an event that waited too long, and one that no longer matters', () => {
    const q = new PromptQueue();
    q.offer(event('old', 'finished', 0));
    q.offer(event('answered', 'needs', 0));
    expect(q.tick(PROMPT_STALE_MS + 1)).toBeNull();
    const q2 = new PromptQueue();
    q2.offer(event('answered', 'needs', 0));
    expect(q2.tick(1000, (e) => e.key !== 'answered')).toBeNull();
    // a showing prompt goes away the moment it is answered
    const q3 = new PromptQueue();
    q3.offer(event('n', 'needs', 0));
    expect(q3.tick(0)?.key).toBe('n');
    expect(q3.tick(1000, () => false)).toBeNull();
  });

  it('F takes the prompt that shows and nothing else', () => {
    const q = new PromptQueue();
    expect(q.accept()).toBeNull();
    q.offer(event('a', 'needs', 0));
    q.offer(event('b', 'finished', 0));
    q.tick(0);
    expect(q.accept()?.key).toBe('a');
    expect(q.current).toBeNull();
    // the next one comes up on the next tick
    expect(q.tick(100)?.key).toBe('b');
  });

  it('clear drops what is waiting and showing but still remembers what was announced', () => {
    const q = new PromptQueue();
    q.offer(event('a', 'needs', 0));
    q.tick(0);
    q.clear();
    expect(q.current).toBeNull();
    expect(q.waiting).toBe(0);
    expect(q.offer(event('a', 'needs', 10))).toBe(false);
  });
});
