// Values used by more than one process live here

/** Global shortcut that shows/hides the desk-mode overlay */
export const OVERLAY_HOTKEY = 'CommandOrControl+Alt+O';

export const MUTE_HOTKEY = 'CommandOrControl+Alt+M';
export const MUTE_HOTKEY_MAC = 'CommandOrControl+Alt+Shift+M';

// Global shortcut for focus mode: dim everything except agents that need you or hit an error.
export const FOCUS_HOTKEY = 'CommandOrControl+Alt+F';
export const FOCUS_HOTKEY_MAC = 'CommandOrControl+Alt+Shift+F';
export const HOUSE_HOTKEY = 'CommandOrControl+Alt+H';
// global shortcut that opens the quick-chat bar: a small bar anywhere on the desktop to message an
// agent.
export const QUICK_CHAT_HOTKEY = 'CommandOrControl+Alt+Shift+Space';
export const NEEDS_HOTKEY = 'CommandOrControl+Alt+J';
/** On a Mac, Cmd+Option+J is the browser DevTools shortcut, so the default there adds Shift */
export const NEEDS_HOTKEY_MAC = 'CommandOrControl+Alt+Shift+J';
