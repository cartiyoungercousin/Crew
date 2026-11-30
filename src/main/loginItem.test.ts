import { describe, expect, it, vi } from 'vitest';
import {
  applyLoginItem,
  followLoginSetting,
  LOGIN_ARG,
  wasOpenedAtLogin,
  type LoginItemApp,
} from './loginItem';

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

describe('followLoginSetting', () => {
  function fakeSettings(on: boolean) {
    let listener: (all: { 'ui.openAtLogin': boolean }) => void = () => undefined;
    return {
      getAll: () => ({ 'ui.openAtLogin': on }),
      onChange: (l: typeof listener) => {
        listener = l;
      },
      change: (next: boolean) => listener({ 'ui.openAtLogin': next }),
    };
  }

  it.each([true, false])('writes nothing at start (setting %s)', (on) => {
    const { app, set } = fakeApp();
    followLoginSetting(app, fakeSettings(on), { store: false });
    expect(set).not.toHaveBeenCalled();
  });

  it('writes once for each change the owner makes, and not when another setting changes', () => {
    const { app, set } = fakeApp();
    const settings = fakeSettings(true);
    followLoginSetting(app, settings, { store: false });
    settings.change(true); // some other setting changed
    expect(set).not.toHaveBeenCalled();
    settings.change(false);
    expect(set).toHaveBeenLastCalledWith({ openAtLogin: false, args: [LOGIN_ARG] });
    settings.change(true);
    expect(set).toHaveBeenLastCalledWith({ openAtLogin: true, args: [LOGIN_ARG] });
    expect(set).toHaveBeenCalledTimes(2);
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
