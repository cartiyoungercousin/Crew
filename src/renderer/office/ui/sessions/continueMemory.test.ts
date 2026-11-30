// The "Continue in Crew" prompt must not come back every time the chat panel opens

import { beforeEach, describe, expect, it, vi } from 'vitest';

class FakeStorage {
  data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
}

let storage: FakeStorage;

async function freshModule() {
  vi.resetModules();
  vi.stubGlobal('window', {
    localStorage: storage,
    addEventListener: () => {},
    removeEventListener: () => {},
  });
  return import('./continueMemory');
}

beforeEach(() => {
  storage = new FakeStorage();
});

describe('continue-in-crew memory', () => {
  it('knows nothing about a session until the owner acts', async () => {
    const m = await freshModule();
    expect(m.getContinueMemory('s1')).toBeNull();
    expect(m.getContinueMemory(null)).toBeNull();
  });

  it('once continued, the notice stays gone for that session on every later open and after a restart', async () => {
    const m = await freshModule();
    m.rememberContinue('s1', 'continued');
    // the panel closing and opening again reads the same answer
    expect(m.getContinueMemory('s1')).toBe('continued');
    expect(m.getContinueMemory('s1')).toBe('continued');
    expect(m.getContinueMemory('another-session')).toBeNull();
    const restarted = await freshModule();
    expect(restarted.getContinueMemory('s1')).toBe('continued');
  });

  it('a dismissal stays dismissed, per session, across a restart', async () => {
    const m = await freshModule();
    m.rememberContinue('s2', 'dismissed');
    expect(m.getContinueMemory('s2')).toBe('dismissed');
    expect((await freshModule()).getContinueMemory('s2')).toBe('dismissed');
    expect((await freshModule()).getContinueMemory('s3')).toBeNull();
  });

  it('continuing wins over an earlier dismissal, and a dismissal never undoes a continue', async () => {
    const m = await freshModule();
    m.rememberContinue('s1', 'dismissed');
    m.rememberContinue('s1', 'continued');
    expect(m.getContinueMemory('s1')).toBe('continued');
    m.rememberContinue('s1', 'dismissed');
    expect(m.getContinueMemory('s1')).toBe('continued');
  });

  it('still works in memory when storage is unavailable or damaged', async () => {
    storage.setItem('crew.continueInCrew.v1', '{not json');
    const damaged = await freshModule();
    expect(damaged.getContinueMemory('s1')).toBeNull();
    damaged.rememberContinue('s1', 'dismissed');
    expect(damaged.getContinueMemory('s1')).toBe('dismissed');

    vi.resetModules();
    vi.stubGlobal('window', {
      get localStorage(): never {
        throw new Error('blocked');
      },
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    const blocked = await import('./continueMemory');
    expect(blocked.getContinueMemory('s1')).toBeNull();
    blocked.rememberContinue('s1', 'continued');
    expect(blocked.getContinueMemory('s1')).toBe('continued');
  });

  it('ignores junk values in storage', async () => {
    storage.setItem(
      'crew.continueInCrew.v1',
      JSON.stringify({ good: 'continued', bad: 'whatever', arr: [1] }),
    );
    const m = await freshModule();
    expect(m.getContinueMemory('good')).toBe('continued');
    expect(m.getContinueMemory('bad')).toBeNull();
  });
});
