import { HOTKEY_DEFS, type HotkeyId } from '@shared/hotkeys';
import { formatAccelerator } from './copy';
import { useAppState } from './useAppState';

export interface HotkeyLabel {
  /** The combination as the user has it bound ("Ctrl+Alt+Shift+M"), for the platform */
  text: string;
  registered: boolean;
  kbd: string | undefined;
}

const isMac = (): boolean => typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform);

export function useHotkey(id: HotkeyId): HotkeyLabel {
  const status = useAppState()?.hotkeys?.find((h) => h.id === id);
  const accelerator = status?.accelerator ?? HOTKEY_DEFS[id].defaultAccelerator;
  const registered = status ? status.registered : true;
  const text = formatAccelerator(accelerator, isMac());
  return { text, registered, kbd: registered ? text : undefined };
}
