// Creates the windows: the normal "office" window and the transparent desk-mode overlays (one per
// display)

import { app, BrowserWindow, screen } from 'electron';
import { join } from 'node:path';
import { windowTitle } from '@shared/feedback';
import { overlayBoundsFor, overlayDisplays } from '@shared/overlay';
import { QUICK_WIDTH, quickBarHeight } from '@shared/quickChat';
import {
  STRIP_MIN_HEIGHT,
  STRIP_WIDTH,
  stripPlacement,
  type Box,
  type ProStrip,
  type WindowLook,
} from '@shared/uiMode';
import { appIconPath } from './appIcon';
import { log, logError } from './log';
import { LineLimiter } from './logging/rateLimit';

type RendererName = 'office' | 'overlay' | 'quickchat' | 'strip';

function webPreferences(extra: Electron.WebPreferences = {}): Electron.WebPreferences {
  return {
    preload: join(__dirname, '../preload/index.js'),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    ...extra,
  };
}

function loadRenderer(
  win: BrowserWindow,
  name: RendererName,
  query: Record<string, string> = {},
): void {
  const devServerUrl = process.env['ELECTRON_RENDERER_URL'];
  if (!app.isPackaged && devServerUrl) {
    const q = new URLSearchParams(query).toString();
    void win.loadURL(`${devServerUrl}/${name}/index.html${q ? `?${q}` : ''}`);
  } else {
    void win.loadFile(join(__dirname, `../renderer/${name}/index.html`), { query });
  }
}

function sourceOf(event: { sourceId?: string; lineNumber?: number }): string {
  const file = (event.sourceId ?? '').split(/[?#]/)[0]?.split('/').pop() || 'unknown';
  return `${file}:${event.lineNumber ?? 0}`;
}

/** Logging + lockdown that applies to every window */
function instrument(win: BrowserWindow, name: RendererName): void {
  const contents = win.webContents;

  contents.on('did-finish-load', () => log(`${name} window loaded: ${contents.getURL()}`));
  contents.on('did-fail-load', (_e, code, description, url) =>
    logError(`${name} window failed to load (${code} ${description}): ${url}`),
  );
  const limiter = new LineLimiter();
  contents.on('console-message', (event) => {
    if (event.level === 'warning') {
      // The automatic graphics step-downs/step-ups say so in the log file too (a few lines at most:
      // they back off).
      if (event.message.startsWith('[crew:quality] ')) log(`[${name}] ${event.message}`);
      console.warn(`[crew] [${name} console warning] ${event.message}`);
    } else if (event.level === 'error') {
      const dropped = limiter.allow(Date.now());
      if (dropped === null) return;
      if (dropped > 0)
        logError(`[${name} console] ${dropped} more error line(s) were skipped (rate limit)`);
      logError(`[${name} console error] ${event.message} (${sourceOf(event)})`);
    }
  });

  // Pages may never open new windows or navigate away from our own content.
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (event) => event.preventDefault());
}

export function watchWindowHidden(
  win: BrowserWindow,
  onChange: (hidden: boolean, closed: boolean) => void,
): void {
  let last = false;
  let lastClosed = false;
  // Hidden while minimized (closed from the taskbar)
  let away = false;
  const update = () => {
    if (win.isDestroyed()) return;
    const closed = away || (!win.isMinimized() && !win.isVisible());
    const hidden = win.isMinimized() || closed;
    if (hidden === last && closed === lastClosed) return;
    last = hidden;
    lastClosed = closed;
    onChange(hidden, closed);
  };
  const moved = (hidden: boolean) => () => {
    away = hidden;
    update();
  };
  win.on('minimize', update);
  win.on('restore', moved(false));
  win.on('show', moved(false));
  win.on('hide', moved(true));
}

export function createOfficeWindow(look: WindowLook, proMode: boolean): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    icon: appIconPath(),
    title: windowTitle(app.getVersion()), // "Crew 0.1.0 Beta"
    show: false, // shown on 'ready-to-show' to avoid a white flash
    backgroundColor: look.app,
    // The office window is the only one that speaks the narration
    webPreferences: webPreferences({ backgroundThrottling: false }),
  });
  win.setMenuBarVisibility(false);
  win.setAutoHideMenuBar(proMode);
  // The page's own <title> ("Crew") must not replace the version in the title bar.
  win.on('page-title-updated', (event) => event.preventDefault());
  win.once('ready-to-show', () => win.show());
  instrument(win, 'office');
  loadRenderer(win, 'office');
  return win;
}

function keepOnEverySpace(win: BrowserWindow): void {
  if (process.platform !== 'darwin') return;
  try {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  } catch {
    // an older macOS without it: the window stays on its own Space
  }
}

export function createQuickChatWindow(look: WindowLook): BrowserWindow {
  const win = new BrowserWindow({
    width: QUICK_WIDTH,
    height: quickBarHeight(4),
    show: false,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: true,
    icon: appIconPath(),
    title: 'Crew quick chat',
    backgroundColor: look.panel,
    // Kept responsive while hidden: it only has to react to one message to appear at once.
    webPreferences: webPreferences({ backgroundThrottling: false }),
  });
  win.setMenuBarVisibility(false);
  keepOnEverySpace(win);
  instrument(win, 'quickchat');
  loadRenderer(win, 'quickchat');
  return win;
}

/** what identifies an overlay window's job: which display it covers and which agents live on it */
export interface OverlayLayout {
  displayId: number;
  index: number;
  count: number;
  spread: boolean;
}

function createOverlayWindow(display: Electron.Display, layout: OverlayLayout): BrowserWindow {
  const win = new BrowserWindow({
    ...overlayBoundsFor(display.workArea),
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    hasShadow: false,
    // Never takes the keyboard from the user's own app: clicking or dragging a mini only needs the
    // mouse
    focusable: false,
    // macOS: a click on a mini while another app is in front goes to the page, not only to bringing
    // Crew forward
    acceptFirstMouse: true,
    icon: appIconPath(),
    show: false,
    webPreferences: webPreferences(),
  });

  keepOnEverySpace(win);
  // 'screen-saver' is the highest level; it keeps the overlay above normal windows on Windows
  win.setAlwaysOnTop(true, 'screen-saver');

  // Click-through by default
  win.setIgnoreMouseEvents(true, { forward: true });

  instrument(win, 'overlay');
  loadRenderer(win, 'overlay', {
    d: String(layout.index),
    n: String(layout.count),
    s: layout.spread ? '1' : '0',
  });
  return win;
}

interface OverlayEntry {
  win: BrowserWindow;
  layout: OverlayLayout;
}

export class OverlayManager {
  private readonly entries = new Map<number, OverlayEntry>();
  private visible = false;
  private hiddenDisplays: ReadonlySet<number> = new Set();
  private listening = false;
  private readonly refit = () => this.sync();

  constructor(
    private readonly getSpread: () => boolean,
    private readonly getEnabled: () => boolean = () => true,
    private readonly onClose: (event: Electron.Event, win: BrowserWindow) => void = () => undefined,
  ) {}

  sync(): void {
    const all = screen.getAllDisplays();
    const primaryId = screen.getPrimaryDisplay().id;
    const spread = this.getSpread();
    const displays = this.getEnabled()
      ? overlayDisplays(
          all.map((d) => ({ id: d.id, primary: d.id === primaryId, workArea: d.workArea })),
          spread,
        )
      : [];
    const wanted = new Set(displays.map((d) => d.id));
    for (const [id, entry] of [...this.entries]) {
      if (wanted.has(id)) continue;
      if (!entry.win.isDestroyed()) entry.win.destroy();
      this.entries.delete(id);
    }
    displays.forEach((info, index) => {
      const display = all.find((d) => d.id === info.id);
      if (!display) return;
      const layout: OverlayLayout = { displayId: info.id, index, count: displays.length, spread };
      const existing = this.entries.get(info.id);
      if (existing && !existing.win.isDestroyed()) {
        const same =
          existing.layout.index === layout.index &&
          existing.layout.count === layout.count &&
          existing.layout.spread === layout.spread;
        if (same) {
          const bounds = overlayBoundsFor(display.workArea);
          const now = existing.win.getBounds();
          if (
            now.x !== bounds.x ||
            now.y !== bounds.y ||
            now.width !== bounds.width ||
            now.height !== bounds.height
          ) {
            existing.win.setBounds(bounds);
          }
          return;
        }
        existing.win.destroy(); // a different job: start the page again with the new layout
      }
      const win = createOverlayWindow(display, layout);
      log(
        `overlay window for display ${info.id}: ${JSON.stringify(win.getBounds())} (work area ${JSON.stringify(display.workArea)})`,
      );
      this.entries.set(info.id, { win, layout });
      win.on('close', (event) => this.onClose(event, win));
      win.on('closed', () => {
        if (this.entries.get(info.id)?.win === win) this.entries.delete(info.id);
      });
    });
    this.apply();
  }

  // Follow display changes (a monitor plugged in, a taskbar moved) from now on.
  watchDisplays(): void {
    if (this.listening) return;
    this.listening = true;
    screen.on('display-metrics-changed', this.refit);
    screen.on('display-added', this.refit);
    screen.on('display-removed', this.refit);
  }

  windows(): BrowserWindow[] {
    return [...this.entries.values()].map((e) => e.win).filter((w) => !w.isDestroyed());
  }

  // The windows with their bounds, for the cursor feed (key = display id).
  targets(): { key: number; bounds: Electron.Rectangle; win: BrowserWindow }[] {
    return [...this.entries.entries()]
      .filter(([, e]) => !e.win.isDestroyed())
      .map(([key, e]) => ({ key, bounds: e.win.getBounds(), win: e.win }));
  }

  byWebContents(contents: Electron.WebContents): BrowserWindow | null {
    for (const e of this.entries.values()) {
      if (!e.win.isDestroyed() && e.win.webContents === contents) return e.win;
    }
    return null;
  }

  // The overlay window of a display, or null.
  byDisplay(displayId: number): BrowserWindow | null {
    const e = this.entries.get(displayId);
    return e && !e.win.isDestroyed() ? e.win : null;
  }

  setVisible(visible: boolean, hiddenDisplays: ReadonlySet<number> = new Set()): void {
    this.visible = visible;
    this.hiddenDisplays = hiddenDisplays;
    this.apply();
  }

  private apply(): void {
    for (const [id, entry] of this.entries) {
      if (entry.win.isDestroyed()) continue;
      setOverlayVisible(entry.win, this.visible && !this.hiddenDisplays.has(id));
    }
  }

  dispose(): void {
    screen.removeListener('display-metrics-changed', this.refit);
    screen.removeListener('display-added', this.refit);
    screen.removeListener('display-removed', this.refit);
    for (const e of this.entries.values()) if (!e.win.isDestroyed()) e.win.destroy();
    this.entries.clear();
  }
}

export class StripManager {
  private win: BrowserWindow | null = null;
  private visible = false;
  private hiddenDisplays: ReadonlySet<number> = new Set();
  private height = STRIP_MIN_HEIGHT;
  private listening = false;
  private moveTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly refit = () => this.place();

  constructor(
    private readonly deps: {
      saved: () => ProStrip;
      look: () => WindowLook;
      onMoved: (x: number, y: number) => void;
      onClose?: (event: Electron.Event, win: BrowserWindow) => void;
    },
  ) {}

  setEnabled(enabled: boolean): void {
    if (!enabled) {
      this.dispose();
      return;
    }
    if (this.win && !this.win.isDestroyed()) return;
    const bounds = this.bounds();
    const win = new BrowserWindow({
      ...bounds,
      frame: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      movable: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      hasShadow: false,
      // Never takes the keyboard from the user's own app: a click on a row only needs the mouse
      focusable: false,
      acceptFirstMouse: true,
      icon: appIconPath(),
      title: 'Crew status strip',
      backgroundColor: this.deps.look().panel,
      show: false,
      webPreferences: webPreferences(),
    });
    keepOnEverySpace(win);
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setMenuBarVisibility(false);
    instrument(win, 'strip');
    loadRenderer(win, 'strip');
    win.on('move', () => {
      if (this.moveTimer) clearTimeout(this.moveTimer);
      this.moveTimer = setTimeout(() => {
        this.moveTimer = null;
        if (win.isDestroyed()) return;
        const b = win.getBounds();
        this.deps.onMoved(b.x, b.y);
      }, 350);
    });
    win.on('close', (event) => this.deps.onClose?.(event, win));
    win.on('closed', () => {
      if (this.win === win) this.win = null;
    });
    this.win = win;
    this.watchDisplays();
    this.apply();
  }

  private bounds(): Box {
    const primary = screen.getPrimaryDisplay().workArea;
    const size = { width: STRIP_WIDTH, height: this.height };
    const at = stripPlacement(
      this.deps.saved(),
      size,
      screen.getAllDisplays().map((d) => d.workArea),
      primary,
    );
    return { ...at, ...size };
  }

  place(): void {
    if (this.win && !this.win.isDestroyed()) this.win.setBounds(this.bounds());
  }

  follow(): void {
    const w = this.window();
    if (!w || this.moveTimer !== null) return;
    const want = this.bounds();
    const now = w.getBounds();
    if (Math.abs(want.x - now.x) > 2 || Math.abs(want.y - now.y) > 2) w.setBounds(want);
  }

  private watchDisplays(): void {
    if (this.listening) return;
    this.listening = true;
    screen.on('display-metrics-changed', this.refit);
    screen.on('display-added', this.refit);
    screen.on('display-removed', this.refit);
  }

  resize(contentHeight: number): void {
    if (!this.win || this.win.isDestroyed()) return;
    const height = Math.max(STRIP_MIN_HEIGHT, Math.min(640, Math.round(contentHeight)));
    if (height === this.height) return;
    this.height = height;
    const b = this.win.getBounds();
    this.win.setBounds({ x: b.x, y: b.y, width: STRIP_WIDTH, height });
  }

  window(): BrowserWindow | null {
    return this.win && !this.win.isDestroyed() ? this.win : null;
  }

  byWebContents(contents: Electron.WebContents): BrowserWindow | null {
    const w = this.window();
    return w && w.webContents === contents ? w : null;
  }

  setVisible(visible: boolean, hiddenDisplays: ReadonlySet<number> = new Set()): void {
    this.visible = visible;
    this.hiddenDisplays = hiddenDisplays;
    this.apply();
  }

  private apply(): void {
    const w = this.window();
    if (!w) return;
    const display = screen.getDisplayMatching(w.getBounds()).id;
    setOverlayVisible(w, this.visible && !this.hiddenDisplays.has(display));
  }

  dispose(): void {
    if (this.moveTimer) clearTimeout(this.moveTimer);
    this.moveTimer = null;
    if (this.listening) {
      screen.removeListener('display-metrics-changed', this.refit);
      screen.removeListener('display-added', this.refit);
      screen.removeListener('display-removed', this.refit);
      this.listening = false;
    }
    const w = this.window();
    this.win = null;
    if (w) w.destroy();
  }
}

export function setOverlayFocus(win: BrowserWindow, open: boolean): void {
  if (win.isDestroyed()) return;
  if (open) {
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setFocusable(true);
    win.focus();
  } else {
    win.setFocusable(false);
  }
}

export function setOverlayVisible(win: BrowserWindow, visible: boolean): void {
  if (win.isDestroyed()) return;
  if (visible) {
    win.setAlwaysOnTop(true, 'screen-saver');
    if (!win.isVisible()) {
      win.showInactive();
      log(`overlay shown: ${JSON.stringify(win.getBounds())}`);
    }
  } else if (win.isVisible()) {
    win.hide();
  }
}

export function focusWindow(win: BrowserWindow | null): void {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}
