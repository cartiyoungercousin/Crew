import { globalShortcut } from 'electron';
import {
  ACTIVE_HOTKEY_IDS,
  HOTKEY_DEFS,
  HOTKEY_IDS,
  alternativesFor,
  normalizeAccelerator,
  sameAccelerator,
  type HotkeyId,
  type HotkeyStatus,
} from '@shared/hotkeys';
import type { SettingsValues } from '@shared/settings';
import { log, logError } from './log';

/** The part of SettingsService the mute hotkey needs */
export interface MuteSettings {
  getAll(): Pick<SettingsValues, 'audio.muted'>;
  set(key: 'audio.muted', value: boolean): unknown;
}

export function toggleMute(settings: MuteSettings): boolean {
  const muted = !settings.getAll()['audio.muted'];
  settings.set('audio.muted', muted);
  return muted;
}

export interface HotkeySettings {
  getAll(): Pick<SettingsValues, 'hotkeys.bindings'>;
  set(key: 'hotkeys.bindings', value: SettingsValues['hotkeys.bindings']): unknown;
}

export type RebindResult = { ok: true } | { ok: false; error: string };

export class HotkeyManager {
  private readonly accelerators = new Map<HotkeyId, string>();
  private readonly registered = new Map<HotkeyId, boolean>();
  private readonly logged = new Map<HotkeyId, string>();

  constructor(
    private readonly settings: HotkeySettings,
    private readonly actions: Readonly<Record<HotkeyId, () => void>>,
    private readonly onChange: (statuses: HotkeyStatus[]) => void,
  ) {
    const saved = settings.getAll()['hotkeys.bindings'];
    for (const id of HOTKEY_IDS)
      this.accelerators.set(id, saved[id] ?? HOTKEY_DEFS[id].defaultAccelerator);
  }

  registerAll(): void {
    for (const id of ACTIVE_HOTKEY_IDS)
      this.registered.set(id, this.tryRegister(id, this.accelerators.get(id)!));
    this.publish();
  }

  statuses(): HotkeyStatus[] {
    const bound = [...this.accelerators.values()];
    return ACTIVE_HOTKEY_IDS.map((id) => {
      const accelerator = this.accelerators.get(id)!;
      return {
        id,
        accelerator,
        registered: this.registered.get(id) ?? false,
        defaultAccelerator: HOTKEY_DEFS[id].defaultAccelerator,
        alternatives: alternativesFor(accelerator, bound),
      };
    });
  }

  retry(): void {
    let changed = false;
    for (const id of ACTIVE_HOTKEY_IDS) {
      if (this.registered.get(id)) continue;
      const ok = this.tryRegister(id, this.accelerators.get(id)!);
      if (ok) {
        this.registered.set(id, true);
        changed = true;
      }
    }
    if (changed) this.publish();
  }

  rebind(id: HotkeyId, requested: string | null): RebindResult {
    if (!ACTIVE_HOTKEY_IDS.includes(id))
      return { ok: false, error: 'That shortcut is not in use.' };
    const next =
      requested === null ? HOTKEY_DEFS[id].defaultAccelerator : normalizeAccelerator(requested);
    if (next === null)
      return { ok: false, error: 'That is not a shortcut. Use Ctrl, Alt or ⌘ with a key.' };
    for (const other of ACTIVE_HOTKEY_IDS) {
      if (other !== id && sameAccelerator(this.accelerators.get(other)!, next))
        return { ok: false, error: `${HOTKEY_DEFS[other].label} already uses that.` };
    }
    const current = this.accelerators.get(id)!;
    if (sameAccelerator(current, next)) {
      // the same combination: this is a retry
      if (!this.registered.get(id) && this.tryRegister(id, next)) {
        this.registered.set(id, true);
        this.publish();
        return { ok: true };
      }
      return this.registered.get(id)
        ? { ok: true }
        : { ok: false, error: 'Another app is still using that combination.' };
    }
    if (!this.tryRegister(id, next))
      return { ok: false, error: 'Another app is using that combination.' };
    if (this.registered.get(id)) this.unregister(current);
    this.accelerators.set(id, next);
    this.registered.set(id, true);
    this.save();
    this.publish();
    return { ok: true };
  }

  private tryRegister(id: HotkeyId, accelerator: string): boolean {
    let ok = false;
    try {
      ok = globalShortcut.register(accelerator, this.actions[id]);
    } catch (error) {
      logError(`hotkey ${accelerator}: registration threw:`, error);
    }
    const line = `hotkey ${accelerator} ${ok ? 'registered' : 'is taken by another app (shown in Settings)'}`;
    if (this.logged.get(id) !== line) {
      this.logged.set(id, line);
      log(line);
    }
    return ok;
  }

  private unregister(accelerator: string): void {
    try {
      globalShortcut.unregister(accelerator);
    } catch {
      // already gone
    }
  }

  private save(): void {
    const bindings: SettingsValues['hotkeys.bindings'] = {};
    for (const id of HOTKEY_IDS) {
      const accelerator = this.accelerators.get(id)!;
      if (!sameAccelerator(accelerator, HOTKEY_DEFS[id].defaultAccelerator))
        bindings[id] = accelerator;
    }
    this.settings.set('hotkeys.bindings', bindings);
  }

  private publish(): void {
    this.onChange(this.statuses());
  }
}

export function unregisterAllHotkeys(): void {
  globalShortcut.unregisterAll();
}
