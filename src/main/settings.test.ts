import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SETTING_DEFAULTS } from '@shared/settings';
import { SettingsService } from './settings';
import { openBetterSqlite } from './storage/betterSqliteDriver';
import { runMigrations } from './storage/migrations';
import { getSetting, setSetting } from './storage/agents';
import type { Db } from './storage';

let db: Db;
beforeEach(() => {
  db = openBetterSqlite(':memory:');
  runMigrations(db);
});
afterEach(() => db.close());

describe('SettingsService', () => {
  it('a listener that throws does not fail the save or skip the others', () => {
    const service = new SettingsService(db);
    const after = vi.fn();
    service.onChange(() => {
      throw new Error('boom');
    });
    service.onChange(after);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(service.set('audio.muted', true)).toMatchObject({ ok: true });
    expect(after).toHaveBeenCalledTimes(1);
    expect(new SettingsService(db).getAll()['audio.muted']).toBe(true);
  });

  it('starts from the defaults', () => {
    expect(new SettingsService(db).getAll()).toEqual(SETTING_DEFAULTS);
  });

  it('round-trips every kind of value through the database', () => {
    const first = new SettingsService(db);
    expect(first.set('audio.music', 0.6)).toMatchObject({ ok: true });
    expect(first.set('audio.muted', true)).toMatchObject({ ok: true });
    expect(first.set('graphics.quality', 'low')).toMatchObject({ ok: true });
    expect(first.set('ui.reducedMotion', 'on')).toMatchObject({ ok: true });

    // A fresh service on the same database (an app restart) sees the stored values
    const second = new SettingsService(db).getAll();
    expect(second['audio.music']).toBe(0.6);
    expect(second['audio.muted']).toBe(true);
    expect(second['graphics.quality']).toBe('low');
    expect(second['ui.reducedMotion']).toBe('on');
    expect(second['audio.sfx']).toBe(SETTING_DEFAULTS['audio.sfx']);
    expect(getSetting(db, 'audio.music')).toBe('0.6'); // stored as JSON in the settings table
  });

  it('refuses unknown keys and bad values and stores nothing', () => {
    const service = new SettingsService(db);
    const attempts: [unknown, unknown][] = [
      ['audio.music', 3],
      ['audio.music', 'loud'],
      ['audio.muted', 'true'],
      ['graphics.quality', 'ultra'],
      ['claude_cli_path', 'C:/evil.exe'],
      ['__proto__', 1],
      [42, 1],
    ];
    for (const [key, value] of attempts) {
      expect(service.set(key, value), `${String(key)}=${String(value)}`).toMatchObject({
        ok: false,
      });
    }
    expect(service.getAll()).toEqual(SETTING_DEFAULTS);
    expect(getSetting(db, 'claude_cli_path')).toBeNull();
  });

  it('ignores corrupt or invalid stored rows and leaves unrelated settings alone', () => {
    setSetting(db, 'audio.music', 'not json {');
    setSetting(db, 'audio.sfx', '7');
    setSetting(db, 'graphics.quality', '"low"');
    setSetting(db, 'claude_cli_path', 'C:/tools/claude.exe');
    const all = new SettingsService(db).getAll();
    expect(all['audio.music']).toBe(SETTING_DEFAULTS['audio.music']);
    expect(all['audio.sfx']).toBe(SETTING_DEFAULTS['audio.sfx']);
    expect(all['graphics.quality']).toBe('low');
    expect(getSetting(db, 'claude_cli_path')).toBe('C:/tools/claude.exe');
  });

  it('notifies listeners once per real change, with every setting', () => {
    const service = new SettingsService(db);
    const listener = vi.fn();
    const off = service.onChange(listener);
    service.set('audio.sfx', 0.5);
    service.set('audio.sfx', 0.5); // same value: no notification
    service.set('audio.sfx', 99); // invalid: no notification
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0]![0]).toMatchObject({
      'audio.sfx': 0.5,
      'audio.music': SETTING_DEFAULTS['audio.music'],
    });
    off();
    service.set('audio.sfx', 0.1);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('works from memory when there is no database', () => {
    const service = new SettingsService(null);
    expect(service.set('audio.music', 0.1)).toMatchObject({ ok: true });
    expect(service.getAll()['audio.music']).toBe(0.1);
  });

  it('reports a failed save and keeps the old value', () => {
    const service = new SettingsService(db);
    db.exec('DROP TABLE settings');
    expect(service.set('audio.music', 0.9)).toMatchObject({ ok: false });
    expect(service.getAll()['audio.music']).toBe(SETTING_DEFAULTS['audio.music']);
  });
});

describe('project.testCommands', () => {
  it('stores the per-workspace map, restores it after a restart, and only notifies on a real change', () => {
    const service = new SettingsService(db);
    const listener = vi.fn();
    service.onChange(listener);
    const map = { '/ws/app': 'npm run check' };
    expect(service.set('project.testCommands', map)).toMatchObject({ ok: true });
    expect(service.set('project.testCommands', { ...map })).toMatchObject({ ok: true }); // same content
    expect(listener).toHaveBeenCalledTimes(1);
    expect(new SettingsService(db).getAll()['project.testCommands']).toEqual(map);
  });

  it('refuses a bad map and keeps the old one', () => {
    const service = new SettingsService(db);
    service.set('project.testCommands', { '/ws/app': 'make check' });
    expect(service.set('project.testCommands', { '/ws/app': 7 })).toMatchObject({ ok: false });
    expect(service.getAll()['project.testCommands']).toEqual({ '/ws/app': 'make check' });
  });
});
