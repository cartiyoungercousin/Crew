import { describe, expect, it, vi } from 'vitest';
import { appState, createStore } from './appState';

describe('createStore', () => {
  it('merges patches and notifies subscribers', () => {
    const store = createStore({ a: 1, b: 'x' });
    const listener = vi.fn();
    store.subscribe(listener);

    store.set({ a: 2 });

    expect(store.get()).toEqual({ a: 2, b: 'x' });
    expect(listener).toHaveBeenCalledWith({ a: 2, b: 'x' }, { a: 1, b: 'x' });
  });

  it('does not notify when nothing changed, or after unsubscribe', () => {
    const store = createStore({ a: 1 });
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    store.set({ a: 1 });
    expect(listener).not.toHaveBeenCalled();

    unsubscribe();
    store.set({ a: 2 });
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('appState', () => {
  it('starts in monitoring mode: Crew House is one toggle away, never the default', () => {
    expect(appState.get().viewMode).toBe('office');
  });

  it('switching the view mode notifies subscribers once and a repeat changes nothing', () => {
    const listener = vi.fn();
    const unsubscribe = appState.subscribe(listener);
    appState.set({ viewMode: 'house' });
    appState.set({ viewMode: 'house' });
    appState.set({ viewMode: 'office' });
    unsubscribe();
    expect(listener).toHaveBeenCalledTimes(2);
    expect(appState.get().viewMode).toBe('office');
  });
});
