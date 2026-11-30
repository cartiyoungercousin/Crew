// "The user has read what Auto means"

const KEY = 'crew.chat.autoModeExplained';

export function autoWarningSeen(): boolean {
  try {
    return window.localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function rememberAutoWarning(): void {
  try {
    window.localStorage.setItem(KEY, '1');
  } catch {
    // private storage: the explanation shows again next time, which is fine
  }
}
