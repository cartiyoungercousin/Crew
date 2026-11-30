import { describe, expect, it } from 'vitest';
import { ManualScheduler } from '../agents/Scheduler';
import {
  isNewFileEvent,
  TranscriptWatcher,
  WATCH_DEBOUNCE_MS,
  WATCH_RETRY_MS,
  type WatchFn,
  type WatchHandle,
} from './TranscriptWatcher';

function fake() {
  const state = {
    starts: 0,
    closed: 0,
    emit: (_type: string, _name: string | null) => {},
    fail: (_e: Error) => {},
    throwOnStart: false,
  };
  const watchFn: WatchFn = (_dir, listener) => {
    state.starts++;
    if (state.throwOnStart) throw new Error('ENOENT');
    state.emit = listener;
    let onError: (e: Error) => void = () => {};
    const handle: WatchHandle = {
      close: () => void state.closed++,
      on: (_event, l) => void (onError = l),
    };
    state.fail = (e) => onError(e);
    return handle;
  };
  return { state, watchFn };
}

describe('which events mean a new chat', () => {
  it('a created or removed transcript or project folder counts; appends do not', () => {
    expect(isNewFileEvent('rename', 'C--work-app\\abc.jsonl')).toBe(true);
    expect(isNewFileEvent('rename', 'C--work-app')).toBe(true);
    expect(isNewFileEvent('rename', null)).toBe(true);
    expect(isNewFileEvent('change', 'C--work-app\\abc.jsonl')).toBe(false);
    expect(isNewFileEvent('rename', 'C--work-app\\notes.txt')).toBe(false);
  });
});

describe('TranscriptWatcher', () => {
  it('turns a burst of new files into one scan after the debounce', () => {
    const clock = new ManualScheduler();
    const { state, watchFn } = fake();
    let scans = 0;
    const w = new TranscriptWatcher({ dir: 'R', scheduler: clock, onChange: () => scans++, watchFn });
    w.start();
    expect(w.watching).toBe(true);
    state.emit('rename', 'p\\a.jsonl');
    clock.advance(300);
    state.emit('rename', 'p\\b.jsonl');
    state.emit('change', 'p\\b.jsonl');
    clock.advance(WATCH_DEBOUNCE_MS - 1);
    expect(scans).toBe(0);
    clock.advance(2);
    expect(scans).toBe(1);
    clock.advance(10_000);
    expect(scans).toBe(1);
    w.dispose();
  });

  it('ignores the constant appends of a running session', () => {
    const clock = new ManualScheduler();
    const { state, watchFn } = fake();
    let scans = 0;
    const w = new TranscriptWatcher({ dir: 'R', scheduler: clock, onChange: () => scans++, watchFn });
    w.start();
    for (let i = 0; i < 50; i++) state.emit('change', 'p\\live.jsonl');
    clock.advance(5_000);
    expect(scans).toBe(0);
    expect(clock.pending).toBe(0);
    w.dispose();
  });

  it('falls back quietly when the folder cannot be watched, and tries again later', () => {
    const clock = new ManualScheduler();
    const { state, watchFn } = fake();
    state.throwOnStart = true;
    const w = new TranscriptWatcher({ dir: 'R', scheduler: clock, onChange: () => {}, watchFn });
    expect(() => w.start()).not.toThrow();
    expect(w.watching).toBe(false);
    state.throwOnStart = false;
    clock.advance(WATCH_RETRY_MS + 1);
    expect(state.starts).toBe(2);
    expect(w.watching).toBe(true);
    w.dispose();
  });

  it('closes a watcher that errors and re-arms it', () => {
    const clock = new ManualScheduler();
    const { state, watchFn } = fake();
    const w = new TranscriptWatcher({ dir: 'R', scheduler: clock, onChange: () => {}, watchFn });
    w.start();
    state.fail(new Error('EPERM'));
    expect(state.closed).toBe(1);
    expect(w.watching).toBe(false);
    clock.advance(WATCH_RETRY_MS + 1);
    expect(w.watching).toBe(true);
    w.dispose();
  });

  it('does nothing after dispose', () => {
    const clock = new ManualScheduler();
    const { state, watchFn } = fake();
    let scans = 0;
    const w = new TranscriptWatcher({ dir: 'R', scheduler: clock, onChange: () => scans++, watchFn });
    w.start();
    state.emit('rename', 'p\\a.jsonl');
    w.dispose();
    clock.advance(10_000);
    expect(scans).toBe(0);
    expect(state.closed).toBe(1);
    expect(clock.pending).toBe(0);
  });
});
