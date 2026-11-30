import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function listPages(port) {
  const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  return list.filter((x) => x.type === 'page');
}

// Wait for a page whose URL matches `re`, connect to it and return a small client.
export async function attach(port, re, timeoutMs = 60000) {
  const end = Date.now() + timeoutMs;
  let target = null;
  while (Date.now() < end && !target) {
    try {
      target = (await listPages(port)).find((x) => re.test(x.url)) ?? null;
    } catch {
      // not up yet
    }
    if (!target) await sleep(300);
  }
  if (!target) throw new Error(`no page matching ${re}`);
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });
  let nextId = 0;
  const pending = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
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
  const json = async (expr) =>
    JSON.parse(await ev(`(${expr}).then(v=>JSON.stringify(v===undefined?null:v))`));
  const shot = async (file, clip) => {
    const params = { format: 'png' };
    if (clip) params.clip = { ...clip, scale: 1 };
    const r = await send('Page.captureScreenshot', params);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, Buffer.from(r.result.data, 'base64'));
  };
  const keyEvent = (type, key, code, vk, modifiers = 0, text) =>
    send('Input.dispatchKeyEvent', {
      type,
      key,
      code,
      windowsVirtualKeyCode: vk,
      nativeVirtualKeyCode: vk,
      modifiers,
      ...(text ? { text } : {}),
    });
  const KEYS = {
    Enter: ['Enter', 13],
    Tab: ['Tab', 9],
    Escape: ['Escape', 27],
    ArrowDown: ['ArrowDown', 40],
    ArrowUp: ['ArrowUp', 38],
    Backspace: ['Backspace', 8],
  };
  const press = async (key, { shift = false, ctrl = false } = {}) => {
    const [code, vk] = KEYS[key] ?? [`Key${key.toUpperCase()}`, key.toUpperCase().charCodeAt(0)];
    const modifiers = (ctrl ? 2 : 0) | (shift ? 8 : 0);
    await keyEvent('rawKeyDown', key, code, vk, modifiers);
    await keyEvent('keyUp', key, code, vk, modifiers);
  };
  const type = (text) => send('Input.insertText', { text });
  return {
    id: target.id,
    url: target.url,
    send,
    ev,
    json,
    shot,
    press,
    type,
    close: () => ws.close(),
  };
}
