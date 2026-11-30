import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: {}, BrowserWindow: class {}, screen: {} }));

import { watchWindowHidden } from './windows';

/** A window as Windows reports it: hiding a minimized one leaves it minimized */
class FakeWindow extends EventEmitter {
  visible = true;
  minimized = false;
  isDestroyed = () => false;
  isMinimized = () => this.minimized;
  isVisible = () => this.visible && !this.minimized;
  minimize(): void {
    this.minimized = true;
    this.emit('minimize');
  }
  hide(): void {
    this.visible = false;
    this.emit('hide');
  }
  restore(): void {
    this.minimized = false;
    this.visible = true;
    this.emit('restore');
    this.emit('show');
  }
}

describe('watchWindowHidden', () => {
  it('says "closed" for a window closed to the tray while it was minimized, so its music stops', () => {
    const win = new FakeWindow();
    const seen: [boolean, boolean][] = [];
    watchWindowHidden(win as never, (hidden, closed) => seen.push([hidden, closed]));
    win.minimize();
    win.hide();
    win.restore();
    win.hide();
    expect(seen).toEqual([
      [true, false],
      [true, true],
      [false, false],
      [true, true],
    ]);
  });
});
