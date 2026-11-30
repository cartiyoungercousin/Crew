// Install / uninstall Crew's hook entries in Claude Code's settings.json (UTILITY_PASS C3)

import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type {
  ExternalHooksPreview,
  ExternalHooksResult,
  ExternalHooksStatus,
} from '@shared/external';
import { fingerprint, inspectEntries, lineDiff, parseSettings } from './claudeSettings';
import { editSettingsText } from './hookSplice';

export interface InstallerFs {
  read(path: string): string | null;
  write(path: string, text: string): void;
  rename(from: string, to: string): void;
  remove(path: string): void;
  mkdirp(path: string): void;
}

export const realInstallerFs: InstallerFs = {
  read: (path) => {
    try {
      return readFileSync(path, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  },
  write: (path, text) => writeFileSync(path, text, 'utf8'),
  rename: (from, to) => renameSync(from, to),
  remove: (path) => rmSync(path, { force: true }),
  mkdirp: (path) => void mkdirSync(path, { recursive: true }),
};

export interface InstallerOptions {
  settingsPath: string;
  getCommand: () => string;
  fs?: InstallerFs;
  now?: () => Date;
}

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

export function timestamp(date: Date): string {
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-` +
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}-${pad(date.getMilliseconds(), 3)}`
  );
}

export class ExternalHooksInstaller {
  private readonly fs: InstallerFs;
  private readonly now: () => Date;

  constructor(private readonly options: InstallerOptions) {
    this.fs = options.fs ?? realInstallerFs;
    this.now = options.now ?? (() => new Date());
  }

  get settingsPath(): string {
    return this.options.settingsPath;
  }

  private base(): Pick<ExternalHooksStatus, 'settingsPath' | 'command'> {
    return { settingsPath: this.settingsPath, command: this.options.getCommand() };
  }

  status(): ExternalHooksStatus {
    const base = this.base();
    let text: string | null;
    try {
      text = this.fs.read(this.settingsPath);
    } catch (error) {
      return {
        ...base,
        state: 'invalid',
        fileExists: true,
        installedEvents: [],
        detail: `The file could not be read (${error instanceof Error ? error.message : String(error)}).`,
      };
    }
    if (text === null)
      return { ...base, state: 'not_installed', fileExists: false, installedEvents: [] };
    const parsed = parseSettings(text);
    if (!parsed.ok) {
      return {
        ...base,
        state: 'invalid',
        fileExists: true,
        installedEvents: [],
        detail: parsed.error,
      };
    }
    const inspection = inspectEntries(parsed.data, base.command);
    return {
      ...base,
      state: inspection.state,
      fileExists: true,
      installedEvents: inspection.installedEvents,
      ...(inspection.detail !== undefined ? { detail: inspection.detail } : {}),
    };
  }

  // The diff an install would produce. Never writes anything.
  preview(): ExternalHooksPreview | { error: string } {
    const planned = this.plan('install');
    if (!planned.ok) return { error: planned.error };
    const { before, after, current } = planned;
    const status = this.status();
    const summary =
      after === before
        ? 'Already installed: nothing to change.'
        : status.state === 'outdated'
          ? 'Replaces the existing Crew entries with the current ones; nothing else changes.'
          : 'Adds Crew entries for 10 hook events; nothing else in the file changes.';
    return {
      status,
      diff: before === null ? lineDiff('', after ?? '') : lineDiff(before, after ?? ''),
      summary,
      fingerprint: fingerprint(current),
      backupPath: current === null ? null : this.backupPath(),
    };
  }

  install(expectedFingerprint: string): ExternalHooksResult {
    const planned = this.plan('install');
    if (!planned.ok) return planned;
    if (fingerprint(planned.current) !== expectedFingerprint) {
      return {
        ok: false,
        error: 'The settings file changed since the preview. Review the preview again.',
      };
    }
    return this.commit(planned.current, planned.after);
  }

  uninstall(): ExternalHooksResult {
    const planned = this.plan('uninstall');
    if (!planned.ok) return planned;
    return this.commit(planned.current, planned.after);
  }

  private plan(
    mode: 'install' | 'uninstall',
  ):
    | { ok: true; current: string | null; before: string | null; after: string | null }
    | { ok: false; error: string } {
    let current: string | null;
    try {
      current = this.fs.read(this.settingsPath);
    } catch (error) {
      return {
        ok: false,
        error: `The settings file could not be read (${error instanceof Error ? error.message : String(error)}).`,
      };
    }
    const parsed = parseSettings(current ?? '');
    if (!parsed.ok)
      return { ok: false, error: `${parsed.error} Crew will not change it. Fix the file first.` };

    const command = this.options.getCommand();
    // Idempotent: when exactly the current entries are already there, the file is left byte for
    // byte.
    if (mode === 'install' && inspectEntries(parsed.data, command).state === 'installed') {
      return { ok: true, current, before: current, after: current };
    }
    // Only the spans that change are edited, so the user's own formatting survives (hookSplice.ts).
    const edited = editSettingsText(current, mode, command);
    if (!edited.ok) return edited;
    return { ok: true, current, before: current, after: edited.text };
  }

  private backupPath(): string {
    return `${this.settingsPath}.crew-backup-${timestamp(this.now())}`;
  }

  private commit(current: string | null, after: string | null): ExternalHooksResult {
    if (after === null || after === current) {
      return { ok: true, status: this.status(), backupPath: null, changed: false };
    }
    const path = this.settingsPath;
    const temp = `${path}.crew-tmp-${process.pid}`;
    let backupPath: string | null = null;
    try {
      this.fs.mkdirp(dirname(path));
      if (current !== null) {
        backupPath = this.backupPath();
        this.fs.write(backupPath, current);
      }
      this.fs.write(temp, after);
      this.fs.rename(temp, path);
    } catch (error) {
      try {
        this.fs.remove(temp);
      } catch {
        // nothing more to clean up
      }
      return {
        ok: false,
        error: `Could not write the settings file (${error instanceof Error ? error.message : String(error)}). Nothing was changed.`,
      };
    }
    return { ok: true, status: this.status(), backupPath, changed: true };
  }
}
