import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const root = resolve(here, '..', '..', '..');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function throwawayHome(profile) {
  const home = `${profile}-home`;
  mkdirSync(home, { recursive: true });
  return {
    HOME: home,
    USERPROFILE: home,
    CLAUDE_CONFIG_DIR: join(home, '.claude'),
    CODEX_HOME: join(home, '.codex'),
    // Windows: the Claude desktop app's session records live under %LOCALAPPDATA% / %APPDATA%, not
    // the home folder
    LOCALAPPDATA: join(home, 'AppData', 'Local'),
    APPDATA: join(home, 'AppData', 'Roaming'),
  };
}

export function launch({ profile, port, env = {}, args = [] }) {
  mkdirSync(profile, { recursive: true });
  // (CREW_ELECTRON: a worktree without its own node_modules points at another checkout's Electron)
  const electron =
    process.env.CREW_ELECTRON ??
    join(
      root,
      'node_modules',
      'electron',
      'dist',
      process.platform === 'win32' ? 'electron.exe' : 'electron',
    );
  const child = spawn(
    electron,
    [root, `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, ...args],
    {
      cwd: root,
      stdio: 'ignore',
      env: { ...process.env, ...throwawayHome(profile), ...env },
      detached: false,
    },
  );
  let closed = false;
  const shutdown = () => {
    if (closed) return;
    closed = true;
    try {
      if (process.platform === 'win32')
        spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      else child.kill('SIGTERM');
    } catch {
      // already gone
    }
  };
  process.on('exit', shutdown);
  process.on('SIGINT', () => {
    shutdown();
    process.exit(1);
  });
  return { child, shutdown, pid: child.pid };
}

export async function connect(port, pagePattern = /office/) {
  let target = null;
  for (let i = 0; i < 80 && !target; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      target = list.find((x) => x.type === 'page' && pagePattern.test(x.url)) ?? null;
    } catch {
      // not up yet
    }
    if (!target) await sleep(500);
  }
  if (!target) throw new Error('the app did not open its debugging port');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });
  let nextId = 0;
  const pending = new Map();
  const listeners = new Map();
  // Subscribe to a protocol event (for example Tracing.dataCollected).
  const on = (method, fn) => {
    const list = listeners.get(method) ?? [];
    list.push(fn);
    listeners.set(method, list);
  };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.method) for (const fn of listeners.get(m.method) ?? []) fn(m.params);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
    }
  };
  const send = (method, params = {}) =>
    new Promise((res) => {
      const id = ++nextId;
      pending.set(id, res);
      ws.send(JSON.stringify({ id, method, params }));
    });
  const ev = async (expression, timeout = 60000) => {
    const r = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      timeout,
    });
    if (r.result.exceptionDetails)
      throw new Error(r.result.exceptionDetails.exception?.description ?? 'evaluate failed');
    return r.result.result.value;
  };

  // the window state goes through the browser target
  let windowId = null;
  let browserSend = null;
  async function browserCall(method, params = {}) {
    try {
      await ensureBrowser();
      return (await browserSend(method, params)).result ?? null;
    } catch {
      return null;
    }
  }
  async function ensureBrowser() {
    if (!browserSend) {
      {
        const info = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
        const bws = new WebSocket(info.webSocketDebuggerUrl);
        await new Promise((res, rej) => {
          bws.onopen = res;
          bws.onerror = rej;
        });
        const waiting = new Map();
        let n = 0;
        bws.onmessage = (e) => {
          const m = JSON.parse(e.data);
          if (m.id && waiting.has(m.id)) {
            waiting.get(m.id)(m);
            waiting.delete(m.id);
          }
        };
        browserSend = (method, params = {}) =>
          new Promise((res) => {
            const id = ++n;
            waiting.set(id, res);
            bws.send(JSON.stringify({ id, method, params }));
          });
      }
    }
  }
  async function windowState(state) {
    try {
      await ensureBrowser();
      if (windowId === null)
        windowId = (await browserSend('Browser.getWindowForTarget', { targetId: target.id })).result
          .windowId;
      await browserSend('Browser.setWindowBounds', { windowId, bounds: { windowState: state } });
    } catch {
      // a window manager without it: leave the window as it is
    }
  }

  async function windowBounds(bounds) {
    try {
      await windowState('normal');
      await browserSend('Browser.setWindowBounds', { windowId, bounds });
    } catch {
      // a window manager without it: leave the window as it is
    }
  }

  const KEYS = {
    w: ['KeyW', 87],
    a: ['KeyA', 65],
    s: ['KeyS', 83],
    d: ['KeyD', 68],
    e: ['KeyE', 69],
    q: ['KeyQ', 81],
    v: ['KeyV', 86],
    y: ['KeyY', 89],
    n: ['KeyN', 78],
    o: ['KeyO', 79],
    1: ['Digit1', 49],
    2: ['Digit2', 50],
    3: ['Digit3', 51],
    4: ['Digit4', 52],
    Tab: ['Tab', 9],
    Shift: ['ShiftLeft', 16],
    Escape: ['Escape', 27],
    Enter: ['Enter', 13],
    ArrowUp: ['ArrowUp', 38],
    ArrowDown: ['ArrowDown', 40],
    ' ': ['Space', 32],
  };
  const keyEvent = (type, key, shift = false) => {
    const [code, vk] = KEYS[key] ?? [`Key${key.toUpperCase()}`, key.toUpperCase().charCodeAt(0)];
    return send('Input.dispatchKeyEvent', {
      type,
      key,
      code,
      windowsVirtualKeyCode: vk,
      nativeVirtualKeyCode: vk,
      modifiers: shift ? 8 : 0,
    });
  };
  const keyDown = (key, shift = false) => keyEvent('rawKeyDown', key, shift);
  const keyUp = (key, shift = false) => keyEvent('keyUp', key, shift);
  const tap = async (key, ms = 60) => {
    await keyDown(key);
    await sleep(ms);
    await keyUp(key);
  };
  // Hold a key (and optionally shift) for `ms`.
  const press = async (key, ms, shift = false) => {
    if (shift) await keyDown('Shift', true);
    await keyDown(key, shift);
    await sleep(ms);
    await keyUp(key, shift);
    if (shift) await keyUp('Shift');
  };

  const shot = async (out, name, { region, keepWindow = false } = {}) => {
    await windowState('normal');
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await send('Page.bringToFront');
    await sleep(220);
    const params = { format: 'png' };
    if (region) params.clip = { ...region, scale: 1 };
    const r = await send('Page.captureScreenshot', params);
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, `${name}.png`), Buffer.from(r.result.data, 'base64'));
    console.log('[shot] saved', name);
    if (!keepWindow) void 0;
  };

  return {
    send,
    on,
    ev,
    shot,
    windowState,
    windowBounds,
    browserCall,
    keyDown,
    keyUp,
    tap,
    press,
    close: () => ws.close(),
  };
}
