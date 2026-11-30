import { beforeEach, describe, expect, it } from 'vitest';
import { QS_IPC, type QuickChatModeMessage } from '@shared/quickStart';
import {
  QUICK_REPLY_HEIGHT,
  quickBarHeight,
  type QuickReply,
  type WorkArea,
} from '@shared/quickChat';
import { QuickChatWindow, type QuickWindowLike } from './QuickChatWindow';

class FakeWindow implements QuickWindowLike {
  destroyed = false;
  visible = false;
  focusable = true;
  bounds: WorkArea = { x: 0, y: 0, width: 640, height: 300 };
  log: string[] = [];
  sent: QuickChatModeMessage[] = [];
  private isLoaded = true;
  private waiting: (() => void)[] = [];
  private listeners = new Map<string, (() => void)[]>();
  contents = {};

  isDestroyed = () => this.destroyed;
  isVisible = () => this.visible;
  getBounds = () => ({ ...this.bounds });
  setBounds = (b: WorkArea) => {
    this.bounds = { ...b };
    this.log.push('bounds');
  };
  show = () => {
    this.visible = true;
    this.log.push('show');
  };
  showInactive = () => {
    this.visible = true;
    this.log.push('showInactive');
  };
  hide = () => {
    this.visible = false;
    this.log.push('hide');
  };
  focus = () => this.log.push('focus');
  setFocusable = (f: boolean) => {
    this.focusable = f;
  };
  setAlwaysOnTop = () => undefined;
  on = (event: 'blur' | 'focus' | 'closed', listener: () => void) => {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
  };
  emit(event: string) {
    for (const l of this.listeners.get(event) ?? []) l();
  }
  send = (channel: string, message: QuickChatModeMessage) => {
    expect(channel).toBe(QS_IPC.mode);
    this.sent.push(message);
    this.log.push(`send:${message.mode}`);
  };
  loaded = () => this.isLoaded;
  onLoaded = (l: () => void) => {
    this.waiting.push(l);
  };
  owns = (c: unknown) => c === this.contents;
  setLoaded(v: boolean) {
    this.isLoaded = v;
    if (v) for (const l of this.waiting.splice(0)) l();
  }
}

const AREA: WorkArea = { x: 0, y: 0, width: 1920, height: 1040 };

let win: FakeWindow;
let created: number;
let clock: number;
let lines: string[];
function make() {
  const qc = new QuickChatWindow({
    create: () => {
      created += 1;
      return win;
    },
    workAreaAtCursor: () => AREA,
    now: () => clock,
    log: (l) => lines.push(l),
  });
  return qc;
}

beforeEach(() => {
  win = new FakeWindow();
  created = 0;
  clock = 1_000;
  lines = [];
});

describe('opening the bar', () => {
  it('is warm: the window exists before the first keypress and the keypress does not make another', () => {
    const qc = make();
    qc.warm();
    expect(created).toBe(1);
    qc.open();
    qc.close();
    qc.open();
    expect(created).toBe(1);
  });

  it('sizes and places the window, tells the page first, then shows and focuses it', () => {
    const qc = make();
    qc.warm();
    qc.open();
    expect(win.bounds.width).toBe(640);
    expect(win.bounds.height).toBe(quickBarHeight(4));
    expect(win.bounds.y).toBe(208);
    expect(win.sent).toEqual([{ mode: 'bar', openedAt: 1_000, seq: 1 }]);
    expect(win.log.slice(-3)).toEqual(['send:bar', 'show', 'focus']);
    expect(win.focusable).toBe(true);
    expect(qc.current).toBe('bar');
  });

  it('makes the window on demand when it was not warmed (the very first press), and waits for the page to load', () => {
    const qc = make();
    win.setLoaded(false);
    qc.open();
    expect(created).toBe(1);
    expect(win.sent).toEqual([]);
    win.setLoaded(true);
    expect(win.sent.map((m) => m.mode)).toEqual(['bar']);
  });

  it('the hotkey toggles: a second press closes the bar', () => {
    const qc = make();
    qc.toggle();
    expect(qc.current).toBe('bar');
    qc.toggle();
    expect(qc.current).toBe('hidden');
    expect(win.visible).toBe(false);
    qc.toggle();
    expect(qc.current).toBe('bar');
  });

  it('closing hides the window and tells the page to forget what it showed', () => {
    const qc = make();
    qc.open();
    qc.close();
    expect(win.visible).toBe(false);
    expect(win.sent.map((m) => m.mode)).toEqual(['bar', 'hidden']);
    // a second close changes nothing
    qc.close();
    expect(win.sent).toHaveLength(2);
  });

  it('closes when the window loses the keyboard, but only once it really had it', () => {
    const qc = make();
    qc.open();
    win.emit('blur'); // a blur from before it had focus is not a click elsewhere
    expect(qc.current).toBe('bar');
    win.emit('focus');
    win.emit('blur');
    expect(qc.current).toBe('hidden');
  });

  it('numbers its messages so a page can tell it missed one', () => {
    const qc = make();
    qc.open();
    qc.close();
    qc.open();
    expect(win.sent.map((m) => m.seq)).toEqual([1, 2, 3]);
  });

  it('survives its window being closed behind its back', () => {
    const qc = make();
    qc.warm();
    win.destroyed = true;
    win.emit('closed');
    win = new FakeWindow();
    qc.open();
    expect(created).toBe(2);
    expect(win.sent.map((m) => m.mode)).toEqual(['bar']);
  });
});

describe('resizing', () => {
  it('follows the number of rows, only while the bar is up, and only when the height changes', () => {
    const qc = make();
    qc.resize(2);
    expect(win.log).not.toContain('bounds');
    qc.open();
    win.log.length = 0;
    qc.resize(2);
    expect(win.bounds.height).toBe(quickBarHeight(2));
    expect(win.bounds.y).toBe(208);
    win.log.length = 0;
    qc.resize(2);
    expect(win.log).toEqual([]);
    qc.resize(99);
    expect(win.bounds.height).toBe(quickBarHeight(6));
    qc.resize(Number.NaN);
    expect(win.bounds.height).toBe(quickBarHeight(0));
  });

  it('remembers the last size for the next open, so the bar does not jump', () => {
    const qc = make();
    qc.open();
    qc.resize(1);
    qc.close();
    qc.open();
    expect(win.bounds.height).toBe(quickBarHeight(1));
  });
});

describe('the reply panel (the overlay is hidden)', () => {
  const reply: QuickReply = {
    agentId: 'a1',
    agentName: 'Nova',
    kind: 'reply',
    text: 'Done.',
    ts: 1,
  };

  it('shows in the bottom-right corner without taking the keyboard', () => {
    const qc = make();
    qc.showReply(reply);
    expect(qc.current).toBe('reply');
    expect(win.focusable).toBe(false);
    expect(win.log.at(-1)).toBe('showInactive');
    expect(win.log).not.toContain('focus');
    expect(win.bounds.height).toBe(QUICK_REPLY_HEIGHT);
    expect(win.bounds.x + win.bounds.width).toBe(1920 - 16);
    expect(win.sent.at(-1)).toMatchObject({ mode: 'reply', reply });
  });

  it('waits while the bar is open and shows when it closes', () => {
    const qc = make();
    qc.open();
    qc.showReply(reply);
    expect(qc.current).toBe('bar');
    expect(win.sent.map((m) => m.mode)).toEqual(['bar']);
    qc.close();
    expect(qc.current).toBe('reply');
    expect(win.sent.map((m) => m.mode)).toEqual(['bar', 'hidden', 'reply']);
  });

  it('the bar can open over a reply panel and takes the keyboard again', () => {
    const qc = make();
    qc.showReply(reply);
    qc.open();
    expect(qc.current).toBe('bar');
    expect(win.focusable).toBe(true);
    expect(win.log.slice(-2)).toEqual(['show', 'focus']);
  });

  it('dismissing it hides the window', () => {
    const qc = make();
    qc.showReply(reply);
    qc.close();
    expect(win.visible).toBe(false);
    expect(qc.current).toBe('hidden');
  });
});

describe('who may call it', () => {
  it('only its own page', () => {
    const qc = make();
    qc.warm();
    expect(qc.owns(win.contents)).toBe(true);
    expect(qc.owns({})).toBe(false);
    expect(qc.owns(undefined)).toBe(false);
  });

  it('nobody before the window exists', () => {
    expect(make().owns({})).toBe(false);
  });
});

describe('the open latency', () => {
  it('keeps what the page reports, logs it, and ignores nonsense', () => {
    const qc = make();
    qc.reportShown(1000, 1042.4);
    qc.reportShown(2000, 2031);
    qc.reportShown(3000, 2999); // before it started: ignored
    qc.reportShown(Number.NaN, 5);
    expect(qc.stats().opens).toEqual([42.4, 31]);
    expect(lines).toEqual(['quick chat opened in 42.4 ms', 'quick chat opened in 31 ms']);
  });

  it('keeps the last fifty', () => {
    const qc = make();
    for (let i = 0; i < 60; i++) qc.reportShown(0, i);
    expect(qc.stats().opens).toHaveLength(50);
    expect(qc.stats().opens[0]).toBe(10);
  });
});
