// Real-input helpers for the workflow board QA (scripts/e2e/workflow-board-live.mjs)

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sleep } from './cdp.mjs';

const FIBER = `const el=document.querySelector('.wfb-surface');if(!el)return null;const k=Object.keys(el).find(k=>k.startsWith('__reactFiber'));const f0=el[k];let root=f0;while(root.return)root=root.return;let f=f0;if(root.stateNode&&root.stateNode.current){const stack=[root.stateNode.current];while(stack.length){const n=stack.pop();if(n.stateNode===el){f=n;break}if(n.sibling)stack.push(n.sibling);if(n.child)stack.push(n.child)}}while(f){if(f.memoizedProps&&f.memoizedProps.steps&&f.memoizedProps.layout){const P=f.memoizedProps;`;

export function drive(c, shotsDir) {
  mkdirSync(shotsDir, { recursive: true });
  const ev = (x, t) => c.ev(x, t);
  const json = async (x) =>
    JSON.parse(
      (await ev(
        `(async()=>{const v=await (async()=>{${x}})();return JSON.stringify(v===undefined?null:v)})()`,
      )) ?? 'null',
    );
  const btn = (type, x, y, pressed) =>
    c.send('Input.dispatchMouseEvent', {
      type,
      x,
      y,
      button: type === 'mouseMoved' && !pressed ? 'none' : 'left',
      buttons: pressed ? 1 : 0,
      clickCount: type === 'mouseMoved' ? 0 : 1,
    });
  const move = (x, y) => btn('mouseMoved', x, y, false);
  const click = async (x, y) => {
    await move(x, y);
    await btn('mousePressed', x, y, true);
    await btn('mouseReleased', x, y, false);
  };
  const rect = (sel) =>
    json(
      `const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;const r=e.getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height,cx:r.x+r.width/2,cy:r.y+r.height/2}`,
    );
  const rects = (sel) =>
    json(
      `return [...document.querySelectorAll(${JSON.stringify(sel)})].map(e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height,cx:r.x+r.width/2,cy:r.y+r.height/2,id:e.dataset.node||null,text:(e.textContent||'').trim().slice(0,60)}})`,
    );
  const clickSel = async (sel) => {
    const r = await rect(sel);
    if (!r) throw new Error(`no ${sel}`);
    await click(r.cx, r.cy);
  };
  const clickText = async (re, scope = 'button') => {
    const b = await json(
      `const b=[...document.querySelectorAll(${JSON.stringify(scope)})].find(b=>{const x=new RegExp(${JSON.stringify(re)});return x.test((b.textContent||'').trim())||x.test((b.getAttribute('aria-label')||'').trim())});if(!b)return null;const r=b.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}`,
    );
    if (!b) throw new Error(`no ${scope} ${re}`);
    await click(b.x, b.y);
  };
  const type = async (text) => {
    for (const ch of text)
      await c.send('Input.dispatchKeyEvent', { type: 'char', text: ch, key: ch });
  };
  const KEY = {
    Escape: ['Escape', 27],
    ArrowUp: ['ArrowUp', 38],
    ArrowDown: ['ArrowDown', 40],
    ArrowLeft: ['ArrowLeft', 37],
    ArrowRight: ['ArrowRight', 39],
    Enter: ['Enter', 13],
    Delete: ['Delete', 46],
  };
  const key = async (k, modifiers = 0) => {
    const [code, vk] = KEY[k] ?? [`Key${k.toUpperCase()}`, k.toUpperCase().charCodeAt(0)];
    await c.send('Input.dispatchKeyEvent', {
      type: 'rawKeyDown',
      key: k,
      code,
      windowsVirtualKeyCode: vk,
      nativeVirtualKeyCode: vk,
      modifiers,
    });
    if (k.length === 1 && modifiers === 0)
      await c.send('Input.dispatchKeyEvent', { type: 'char', text: k, key: k, modifiers });
    await c.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: k,
      code,
      windowsVirtualKeyCode: vk,
      nativeVirtualKeyCode: vk,
      modifiers,
    });
    await sleep(120);
  };
  const wheel = (x, y, dy) =>
    c.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: dy });
  const show = async () => {
    await c.windowState('normal');
    await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await c.send('Page.bringToFront');
  };
  const grab = async (name) => {
    await show();
    await sleep(450);
    const r = await c.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(shotsDir, `${name}.png`), Buffer.from(r.result.data, 'base64'));
  };

  const steps = () => json(`${FIBER}return P.steps}f=f.return}return null`);
  const flat = async () => {
    const out = [];
    const walk = (l) =>
      l.forEach((s) => {
        out.push(s);
        if (s.kind === 'condition') {
          walk(s.then);
          walk(s.else);
        }
        if (s.kind === 'loop') walk(s.body);
      });
    walk((await steps()) ?? []);
    return out;
  };
  const named = async (name) => (await flat()).find((s) => s.name === name);
  const outline = (list) =>
    (list ?? []).map((s) =>
      s.kind === 'condition'
        ? { if: s.name, then: outline(s.then), else: outline(s.else) }
        : s.kind === 'loop'
          ? { loop: s.name, body: outline(s.body) }
          : s.kind === 'gate'
            ? `${s.name}:${s.mode}`
            : s.name,
    );
  const shape = async () => JSON.stringify(outline(await steps()));
  const nodes = async () => {
    const r = await rects('.wfb-node[data-node]');
    const info = await json(
      `${FIBER}return P.layout.nodes.map(n=>({id:n.id,stepId:n.stepId,kind:n.kind}))}f=f.return}return []`,
    );
    return r.map((x) => ({ ...x, ...(info.find((n) => n.id === x.id) ?? {}) }));
  };
  const cardOf = async (stepId) =>
    (await nodes()).find((n) => n.stepId === stepId && n.kind !== 'slot');
  const slots = async () => {
    const r = await rects('.wfb-dropslot');
    const l = await json(
      `${FIBER}return P.layout.slots.map(s=>({id:s.id,a:s.address}))}f=f.return}return []`,
    );
    return r.map((x, i) => ({ ...x, ...(l[i] ?? {}), i }));
  };
  const at = (s, parentId, branch, index) =>
    s.a &&
    s.a.parentId === parentId &&
    s.a.branch === branch &&
    (index === undefined || s.a.index === index);
  const addrStr = (q) => `${q.a?.parentId ?? 'root'}/${q.a?.branch ?? '-'}/${q.a?.index}`;
  const notice = () =>
    json(
      `return (document.querySelector('[data-testid=board-notice],[data-testid=outline-notice]')?.textContent)||''`,
    );

  const dragVia = async (
    from,
    pick,
    { moves = 10, delay = 10, release = true, hold = null } = {},
  ) => {
    let px = from.x;
    let py = from.y;
    const go = async (x, y, n) => {
      for (let s = 1; s <= n; s++) {
        const t = s / n;
        await btn('mouseMoved', px + (x - px) * t, py + (y - py) * t, true);
        if (delay) await sleep(delay);
      }
      px = x;
      py = y;
    };
    // the drag has started once the ghost is there
    for (let attempt = 0; attempt < 3; attempt++) {
      px = from.x;
      py = from.y;
      await move(from.x, from.y);
      await btn('mousePressed', from.x, from.y, true);
      await sleep(30);
      await go(from.x + 14, from.y - 14, 3);
      let started = false;
      for (let i = 0; i < 12 && !started; i++) {
        await sleep(60);
        started = await json(`return !!document.querySelector('.wfb-ghost')`);
      }
      if (started) break;
      await btn('mouseReleased', px, py, false);
      await sleep(400);
    }
    await sleep(60);
    const sl = await slots();
    const dest = await pick(sl);
    let to = { x: px, y: py };
    if (dest !== null) {
      to = typeof dest === 'number' ? { x: sl[dest].cx, y: sl[dest].cy } : dest;
      await go(to.x, to.y, moves);
      await sleep(70);
      if (typeof dest === 'number') {
        // the board may have refitted while the pointer travelled: follow the slot to where it is
        // now
        const again = (await slots()).find((q) => q.id === sl[dest].id);
        if (again && Math.hypot(again.cx - to.x, again.cy - to.y) > 1.5) {
          to = { x: again.cx, y: again.cy };
          await go(to.x, to.y, 4);
          await sleep(70);
        }
      }
    }
    const state = await json(
      `return {slot:document.querySelectorAll('.wfb-dropslot[data-hover]').length,node:document.querySelectorAll('.wfb-node[data-drop]').length,ghost:!!document.querySelector('.wfb-ghost')}`,
    );
    if (hold) await hold(to);
    if (release) {
      await btn('mouseReleased', px, py, false);
      await sleep(220);
    }
    return { slots: sl, to, state };
  };

  const htmlDrag = async (from, path, { onOver = null } = {}) => {
    let intercepted = null;
    const handler = (p) => {
      intercepted = p.data;
    };
    c.on('Input.dragIntercepted', handler);
    await c.send('Input.setInterceptDrags', { enabled: true });
    await move(from.x, from.y);
    await btn('mousePressed', from.x, from.y, true);
    await sleep(40);
    for (let i = 1; i <= 5 && !intercepted; i++) {
      await btn('mouseMoved', from.x + i * 4, from.y + i * 2, true);
      await sleep(30);
    }
    if (!intercepted) {
      await btn('mouseReleased', from.x, from.y, false);
      await c.send('Input.setInterceptDrags', { enabled: false });
      return { intercepted: false };
    }
    const data = intercepted;
    let last = { x: from.x + 8, y: from.y + 4 };
    await c.send('Input.dispatchDragEvent', { type: 'dragEnter', x: last.x, y: last.y, data });
    for (const p of path) {
      for (let s = 1; s <= 6; s++) {
        const x = last.x + ((p.x - last.x) * s) / 6;
        const y = last.y + ((p.y - last.y) * s) / 6;
        await c.send('Input.dispatchDragEvent', { type: 'dragOver', x, y, data });
        await sleep(12);
      }
      last = p;
      if (onOver) await onOver(p);
    }
    await c.send('Input.dispatchDragEvent', { type: 'drop', x: last.x, y: last.y, data });
    await btn('mouseReleased', last.x, last.y, false);
    await c.send('Input.setInterceptDrags', { enabled: false });
    await sleep(250);
    return { intercepted: true };
  };

  const frameTimes = async (fn) => {
    await ev(
      `window.__ft={t:[],on:true,last:performance.now()};(function tick(now){if(!window.__ft.on)return;window.__ft.t.push(now-window.__ft.last);window.__ft.last=now;requestAnimationFrame(tick)})(performance.now());1`,
    );
    await fn();
    const t = await json(`window.__ft.on=false;return window.__ft.t.slice(2)`);
    const sorted = [...t].sort((a, b) => a - b);
    const q = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
    return {
      frames: t.length,
      p50: +q(0.5).toFixed(1),
      p95: +q(0.95).toFixed(1),
      max: +(sorted[sorted.length - 1] ?? 0).toFixed(1),
      over33: t.filter((x) => x > 33.4).length,
    };
  };

  return {
    c,
    ev,
    json,
    move,
    click,
    rect,
    rects,
    clickSel,
    clickText,
    type,
    key,
    wheel,
    show,
    grab,
    steps,
    flat,
    named,
    outline,
    shape,
    nodes,
    cardOf,
    slots,
    at,
    addrStr,
    notice,
    dragVia,
    htmlDrag,
    frameTimes,
    sleep,
  };
}
