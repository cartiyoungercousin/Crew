import { describe, expect, it, vi } from 'vitest';
import { applyLoginItem, LOGIN_ARG, wasOpenedAtLogin, type LoginItemApp } from './loginItem';

function fakeApp(opened = false) {
  const set = vi.fn();
  const app: LoginItemApp = {
    setLoginItemSettings: set,
    getLoginItemSettings: () => ({ wasOpenedAtLogin: opened }),
  };
  return { app, set };
}

describe('applyLoginItem', () => {
  it('is a no-op in the Store edition', () => {
    const { app, set } = fakeApp();
    expect(applyLoginItem(app, true, { store: true })).toBe(false);
    expect(set).not.toHaveBeenCalled();
  });

  it('registers the login item with the Crew argument, and removes it', () => {
    const { app, set } = fakeApp();
    expect(applyLoginItem(app, true, { store: false })).toBe(true);
    expect(set).toHaveBeenLastCalledWith({ openAtLogin: true, args: [LOGIN_ARG] });
    applyLoginItem(app, false, { store: false });
    expect(set).toHaveBeenLastCalledWith({ openAtLogin: false, args: [LOGIN_ARG] });
  });

  it('survives the system refusing', () => {
    const { app, set } = fakeApp();
    set.mockImplementation(() => {
      throw new Error('denied');
    });
    expect(applyLoginItem(app, true, { store: false })).toBe(false);
  });
});

describe('wasOpenedAtLogin', () => {
  it('sees the argument', () => {
    expect(wasOpenedAtLogin(fakeApp().app, ['Crew.exe', LOGIN_ARG])).toBe(true);
  });
  it('sees the Mac flag', () => {
    expect(wasOpenedAtLogin(fakeApp(true).app, ['Crew'])).toBe(true);
  });
  it('is false for an ordinary start', () => {
    expect(wasOpenedAtLogin(fakeApp(false).app, ['Crew.exe'])).toBe(false);
  });
});
