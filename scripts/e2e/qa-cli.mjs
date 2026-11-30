import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const argv = process.argv.slice(2);
const take = (name, fb) => {
  const i = argv.indexOf(`--${name}`);
  if (i < 0) return fb;
  const v = argv[i + 1];
  argv.splice(i, 2);
  return v;
};
const port = Number(take('port', '9741'));
const pageKind = take('page', 'office');
const outDir = resolve(take('out', join(root, 'docs', 'screenshots', 'qa-monitoring')));
const [cmd, ...rest] = argv;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function targets() {
  return (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter(
    (t) => t.type === 'page',
  );
}
function open(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let n = 0;
  const pending = new Map();
  const listeners = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
    } else if (m.method) listeners.forEach((l) => l(m));
  };
  const ready = new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });
  const send = (method, params = {}) =>
    new Promise((res) => {
      const id = ++n;
      pending.set(id, res);
      ws.send(JSON.stringify({ id, method, params }));
    });
  return { ws, ready, send, on: (l) => listeners.push(l) };
}
async function pick() {
  const list = await targets();
  const t = list.find((x) => (pageKind === 'overlay' ? /overlay/ : /office/).test(x.url));
  if (!t) throw new Error(`no ${pageKind} page`);
  const c = open(t);
  await c.ready;
  return c;
}

if (cmd === 'collect') {
  const file = resolve(rest[0]);
  mkdirSync(dirname(file), { recursive: true });
  const log = (o) => appendFileSync(file, JSON.stringify({ t: Date.now(), ...o }) + '\n');
  const seen = new Set();
  const attach = async (t) => {
    if (seen.has(t.id)) return;
    seen.add(t.id);
    const kind = /overlay/.test(t.url) ? 'overlay' : 'office';
    const c = open(t);
    await c.ready;
    c.on((m) => {
      if (m.method === 'Runtime.exceptionThrown')
        log({
          kind,
          type: 'exception',
          text: m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text,
        });
      if (m.method === 'Runtime.consoleAPICalled' && ['error', 'assert'].includes(m.params.type))
        log({
          kind,
          type: 'console.' + m.params.type,
          text: m.params.args
            .map((a) => a.value ?? a.description ?? '')
            .join(' ')
            .slice(0, 600),
        });
      if (m.method === 'Log.entryAdded' && ['error', 'warning'].includes(m.params.entry.level))
        log({
          kind,
          type: 'log.' + m.params.entry.level,
          text: m.params.entry.text + ' ' + (m.params.entry.url ?? ''),
        });
      if (m.method === 'Network.requestWillBeSent')
        log({ kind, type: 'request', url: m.params.request.url.slice(0, 200) });
      if (m.method === 'Network.loadingFailed')
        log({ kind, type: 'netfail', text: m.params.errorText });
    });
    await c.send('Runtime.enable');
    await c.send('Log.enable');
    await c.send('Network.enable');
    await c.send('Page.enable');
    log({ kind, type: 'attached', url: t.url });
  };
  for (;;) {
    try {
      for (const t of await targets()) await attach(t);
    } catch {
      // app not up or gone
    }
    await sleep(1500);
  }
}

if (cmd === 'hook') {
  // a terminal session's hook post through the local hook server: hook <profile dir> <event> '<json
  // payload>'
  const { readFileSync } = await import('node:fs');
  const [profile, event, payload] = rest;
  const { port: p, token } = JSON.parse(readFileSync(join(profile, 'endpoint.json'), 'utf8'));
  const r = await fetch(`http://127.0.0.1:${p}/external`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ event, payload: JSON.parse(payload) }),
  });
  console.log(r.status, (await r.text()).slice(0, 200));
  process.exit(0);
}

const c = await pick();
if (cmd === 'ev') {
  const r = await c.send('Runtime.evaluate', {
    expression: rest.join(' '),
    awaitPromise: true,
    returnByValue: true,
    timeout: 60000,
  });
  if (r.result.exceptionDetails)
    console.log(
      'ERR',
      r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text,
    );
  else
    console.log(
      typeof r.result.result.value === 'string'
        ? r.result.result.value
        : JSON.stringify(r.result.result.value),
    );
} else if (cmd === 'shot') {
  mkdirSync(outDir, { recursive: true });
  const r = await c.send('Page.captureScreenshot', { format: 'png' });
  const f = join(outDir, `${rest[0]}.png`);
  writeFileSync(f, Buffer.from(r.result.data, 'base64'));
  console.log('saved', f);
} else if (cmd === 'click') {
  const [x, y] = rest.map(Number);
  await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  for (const type of ['mousePressed', 'mouseReleased'])
    await c.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
} else if (cmd === 'clicktext' || cmd === 'clicksel') {
  // click the centre of the first visible button / element that matches (text regex or css
  // selector)
  const expr =
    cmd === 'clicktext'
      ? `(()=>{const re=new RegExp(${JSON.stringify(rest.join(' '))},'i');const els=[...document.querySelectorAll('button,[role=button],[role=tab],[role=menuitem],a,label,summary')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&[(e.textContent||'').trim(),(e.getAttribute('aria-label')||'').trim(),(e.getAttribute('title')||'').trim()].some(s=>s&&re.test(s))});const e=els[0];if(!e)return null;const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`
      : `(()=>{const e=document.querySelector(${JSON.stringify(rest.join(' '))});if(!e)return null;const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`;
  const r = await c.send('Runtime.evaluate', { expression: expr, returnByValue: true });
  const p = r.result.result.value;
  if (!p) console.log('NOT FOUND');
  else {
    await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
    for (const type of ['mousePressed', 'mouseReleased'])
      await c.send('Input.dispatchMouseEvent', {
        type,
        x: p.x,
        y: p.y,
        button: 'left',
        clickCount: 1,
      });
    console.log('clicked', Math.round(p.x), Math.round(p.y));
  }
} else if (cmd === 'reload') {
  await c.send('Page.enable');
  await c.send('Page.reload', { ignoreCache: true });
  await sleep(500);
  await c.send('Page.handleJavaScriptDialog', { accept: true }).catch(() => undefined);
} else if (cmd === 'wheel') {
  const [x, y, dy, times] = rest.map(Number);
  for (let i = 0; i < (times || 1); i++) {
    await c.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: dy });
    await sleep(60);
  }
} else if (cmd === 'dblclick') {
  const [x, y] = rest.map(Number);
  await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  for (const [type, clickCount] of [
    ['mousePressed', 1],
    ['mouseReleased', 1],
    ['mousePressed', 2],
    ['mouseReleased', 2],
  ])
    await c.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount });
} else if (cmd === 'scan') {
  const [x0, y0, x1, y1, step] = rest.map(Number);
  const hits = [];
  for (let y = y0; y <= y1; y += step)
    for (let x = x0; x <= x1; x += step) {
      await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      const r = await c.send('Runtime.evaluate', {
        expression: 'document.documentElement.style.cursor',
        returnByValue: true,
      });
      if (r.result.result.value) hits.push(`${x},${y}:${r.result.result.value}`);
    }
  console.log(hits.join(' '));
} else if (cmd === 'rclick') {
  const [x, y] = rest.map(Number);
  await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  for (const type of ['mousePressed', 'mouseReleased'])
    await c.send('Input.dispatchMouseEvent', {
      type,
      x,
      y,
      button: 'right',
      buttons: 2,
      clickCount: 1,
    });
} else if (cmd === 'move') {
  await c.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: Number(rest[0]),
    y: Number(rest[1]),
  });
} else if (cmd === 'key') {
  const key = rest[0];
  const mods = (rest[1] ?? '').split(',');
  const modifiers =
    (mods.includes('alt') ? 1 : 0) |
    (mods.includes('ctrl') ? 2 : 0) |
    (mods.includes('shift') ? 8 : 0);
  const code = key.length === 1 ? `Key${key.toUpperCase()}` : key;
  const vk =
    key.length === 1
      ? key.toUpperCase().charCodeAt(0)
      : ({ Escape: 27, Enter: 13, Tab: 9 }[key] ?? 0);
  for (const type of ['rawKeyDown', 'keyUp'])
    await c.send('Input.dispatchKeyEvent', {
      type,
      key,
      code,
      modifiers,
      windowsVirtualKeyCode: vk,
      nativeVirtualKeyCode: vk,
    });
} else if (cmd === 'text') {
  await c.send('Input.insertText', { text: rest.join(' ') });
} else console.log('unknown command');
c.ws.close();
process.exit(0);
