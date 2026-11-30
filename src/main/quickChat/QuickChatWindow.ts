import { QS_IPC, type QuickChatModeMessage, type QuickChatStats } from '@shared/quickStart';
import {
  placeQuickBar,
  placeReplyPanel,
  quickBarHeight,
  type QuickReply,
  type WorkArea,
} from '@shared/quickChat';

// The part of an Electron BrowserWindow this needs (so the behaviour is tested with a stand-in).
export interface QuickWindowLike {
  isDestroyed(): boolean;
  isVisible(): boolean;
  getBounds(): WorkArea;
  setBounds(bounds: WorkArea): void;
  show(): void;
  showInactive(): void;
  hide(): void;
  focus(): void;
  setFocusable(focusable: boolean): void;
  setAlwaysOnTop(flag: boolean, level?: 'pop-up-menu' | 'screen-saver'): void;
  on(event: 'blur' | 'focus' | 'closed', listener: () => void): void;
  send(channel: string, message: QuickChatModeMessage): void;
  loaded(): boolean;
  onLoaded(listener: () => void): void;
  owns(contents: unknown): boolean;
}

export interface QuickChatWindowOptions {
  create: () => QuickWindowLike;
  workAreaAtCursor: () => WorkArea;
  now?: () => number;
  log?: (line: string) => void;
}

const FIRST_ROWS = 4;
const MAX_STATS = 50;

export class QuickChatWindow {
  private win: QuickWindowLike | null = null;
  private mode: QuickChatModeMessage['mode'] = 'hidden';
  private seq = 0;
  private rows = FIRST_ROWS;
  /** Blur only closes the bar once it really had the keyboard */
  private focusedOnce = false;
  private pendingReply: QuickReply | null = null;
  private readonly opens: number[] = [];
  private readonly now: () => number;

  constructor(private readonly options: QuickChatWindowOptions) {
    this.now = options.now ?? Date.now;
  }

  warm(): void {
    this.ensure();
  }

  private ensure(): QuickWindowLike {
    if (this.win && !this.win.isDestroyed()) return this.win;
    const win = this.options.create();
    this.win = win;
    win.on('focus', () => {
      if (this.mode === 'bar') this.focusedOnce = true;
    });
    win.on('blur', () => {
      if (this.mode === 'bar' && this.focusedOnce) this.close();
    });
    win.on('closed', () => {
      if (this.win === win) this.win = null;
      this.mode = 'hidden';
    });
    return win;
  }

  get current(): QuickChatModeMessage['mode'] {
    return this.mode;
  }

  owns(contents: unknown): boolean {
    return this.win !== null && !this.win.isDestroyed() && this.win.owns(contents);
  }

  toggle(): void {
    if (this.mode === 'bar' && this.win?.isVisible()) this.close();
    else this.open();
  }

  open(): void {
    const openedAt = this.now();
    const win = this.ensure();
    this.mode = 'bar';
    this.focusedOnce = false;
    const area = this.options.workAreaAtCursor();
    win.setBounds(placeQuickBar(area, quickBarHeight(this.rows)));
    win.setFocusable(true);
    win.setAlwaysOnTop(true, 'pop-up-menu');
    // the page first (so the first painted frame is the right one), then the window
    this.tell(win, { mode: 'bar', openedAt });
    win.show();
    win.focus();
  }

  close(): void {
    const win = this.win;
    if (!win || win.isDestroyed()) return;
    if (this.mode === 'hidden' && !win.isVisible()) return;
    this.mode = 'hidden';
    win.hide();
    this.tell(win, { mode: 'hidden', openedAt: this.now() });
    const pending = this.pendingReply;
    this.pendingReply = null;
    if (pending) this.showReply(pending);
  }

  /** The page lists this many rows: make the window as tall as that needs (the bar only) */
  resize(rows: number): void {
    const win = this.win;
    if (!win || win.isDestroyed() || this.mode !== 'bar') return;
    const count = Number.isFinite(rows) ? Math.max(0, Math.min(50, Math.round(rows))) : 0;
    this.rows = count;
    const now = win.getBounds();
    const height = quickBarHeight(count);
    if (now.height !== height) win.setBounds({ ...now, height });
  }

  showReply(reply: QuickReply): void {
    const win = this.ensure();
    if (this.mode === 'bar') {
      this.pendingReply = reply;
      return;
    }
    this.mode = 'reply';
    win.setFocusable(false);
    win.setAlwaysOnTop(true, 'pop-up-menu');
    win.setBounds(placeReplyPanel(this.options.workAreaAtCursor()));
    this.tell(win, { mode: 'reply', reply, openedAt: this.now() });
    win.showInactive();
  }

  reportShown(openedAt: number, shownAt: number): void {
    if (!Number.isFinite(openedAt) || !Number.isFinite(shownAt) || shownAt < openedAt) return;
    const ms = Math.round((shownAt - openedAt) * 10) / 10;
    this.opens.push(ms);
    if (this.opens.length > MAX_STATS) this.opens.shift();
    this.options.log?.(`quick chat opened in ${ms} ms`);
  }

  stats(): QuickChatStats {
    return { opens: [...this.opens] };
  }

  private tell(win: QuickWindowLike, message: Omit<QuickChatModeMessage, 'seq'>): void {
    const full: QuickChatModeMessage = { ...message, seq: ++this.seq };
    if (win.loaded()) win.send(QS_IPC.mode, full);
    else win.onLoaded(() => win.send(QS_IPC.mode, full));
  }

  dispose(): void {
    this.win = null;
  }
}
