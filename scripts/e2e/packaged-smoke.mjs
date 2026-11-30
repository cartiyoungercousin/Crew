import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? (args[i + 1] ?? fallback) : fallback;
};
const isMac = process.platform === 'darwin';
const HOOK_MS = 90000;
const exe = resolve(
  opt(
    'exe',
    isMac ? 'release/mac-arm64/Crew.app/Contents/MacOS/Crew' : 'release/win-unpacked/Crew.exe',
  ),
);
// <install>/resources on Windows, Crew.app/Contents/Resources on a Mac (the program is in
// Contents/MacOS).
const resourcesDir = isMac
  ? resolve(dirname(exe), '..', 'Resources')
  : join(dirname(exe), 'resources');
const port = Number(opt('port', '9851'));
const profile = resolve(opt('profile', mkdtempSync(join(tmpdir(), 'crew-smoke-'))));
const keep = args.includes('--keep');
if (!existsSync(exe)) throw new Error(`no such program: ${exe}`);
mkdirSync(profile, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const log = (...a) => console.log('[smoke]', ...a);
const check = (name, ok, detail = '') => {
  console.log(`[smoke] ${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures.push(name);
};
const waitFor = async (name, fn, timeoutMs = 45000) => {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const v = await fn();
      if (v) return v;
    } catch {
      // not yet
    }
    await sleep(300);
  }
  throw new Error(`timed out waiting for ${name}`);
};

const child = spawn(
  exe,
  [
    `--user-data-dir=${profile}`,
    `--remote-debugging-port=${port}`,
    '--disable-features=CalculateNativeWinOcclusion',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
  ],
  { stdio: 'ignore', env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined } },
);
const stop = () => {
  try {
    if (process.platform === 'win32')
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else child.kill('SIGKILL');
  } catch {
    // gone
  }
};
process.on('exit', stop);
process.on('SIGINT', () => {
  stop();
  process.exit(1);
});

async function attach(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });
  let id = 0;
  const pending = new Map();
  const events = { failed: [], bad: [], errors: [] };
  const requests = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
      return;
    }
    if (m.method === 'Network.requestWillBeSent')
      requests.set(m.params.requestId, m.params.request.url);
    if (m.method === 'Network.loadingFailed' && !m.params.canceled)
      events.failed.push(`${requests.get(m.params.requestId) ?? '?'} ${m.params.errorText}`);
    if (m.method === 'Network.responseReceived' && m.params.response.status >= 400)
      events.bad.push(`${m.params.response.status} ${m.params.response.url}`);
    if (m.method === 'Runtime.exceptionThrown')
      events.errors.push(
        m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text,
      );
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')
      events.errors.push(m.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
  };
  const send = (method, params = {}) =>
    new Promise((res) => {
      const n = ++id;
      pending.set(n, res);
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  const ev = async (expression, timeout = 60000) => {
    const r = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      timeout,
    });
    if (r.result?.exceptionDetails)
      throw new Error(r.result.exceptionDetails.exception?.description ?? 'evaluate failed');
    return r.result.result.value;
  };
  await send('Network.enable');
  await send('Runtime.enable');
  return { send, ev, events, close: () => ws.close() };
}

const targets = async () =>
  (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter((t) => t.type === 'page');

try {
  const office = await waitFor('the office page', async () => {
    const t = (await targets()).find((x) => /\/office\//.test(x.url));
    return t ?? null;
  });
  const c = await attach(office);
  // Reload once so the network listeners see every request from the start of the page
  await c.send('Page.reload');
  await waitFor('the page to be ready', () =>
    c.ev(`!!window.crew && document.readyState === 'complete'`),
  );
  check('the office page loads from the packaged app', /app\.asar/.test(office.url), office.url);

  await waitFor(
    'the welcome',
    () => c.ev(`!!document.querySelector('[data-testid="onboarding-connect"]')`),
    60000,
  );
  check('first run shows the welcome (onboarding)', true);

  const info = JSON.parse(await c.ev(`window.crew.getAppInfo().then(i => JSON.stringify(i))`));
  check('app.isPackaged', info.packaged === true);
  check(
    'productName and version',
    info.name.toLowerCase() === 'crew' && /^\d+\.\d+\.\d+/.test(info.version),
    `${info.name} ${info.version}`,
  );
  check(
    'user data is the throwaway profile',
    // realpath: a Mac's temp folder is /var/..., which the app reports as /private/var/... (the
    // same folder)
    realpathSync(info.paths.userData) === realpathSync(profile),
    info.paths.userData,
  );
  check(
    'assets folder is <install>/resources/assets',
    resolve(info.paths.assets) === join(resourcesDir, 'assets'),
    info.paths.assets,
  );
  // Reading another program's window title needs Accessibility rights on a Mac, so this one is
  // Windows only
  if (!isMac) {
    const windowTitle = spawnSync(
      'powershell',
      ['-NoProfile', '-Command', `(Get-Process -Id ${child.pid}).MainWindowTitle`],
      { encoding: 'utf8' },
    ).stdout.trim();
    check(
      'the window title carries the version and Beta',
      windowTitle === `Crew ${info.version} Beta`,
      windowTitle,
    );
  }
  log('electron', info.electron, 'chrome', info.chrome, 'cli:', info.cliSummary);

  const state = JSON.parse(
    await c.ev(
      `window.crew.getState().then(s => JSON.stringify({sqlite: s.sqlite, usage: s.usage, view: s.viewMode}))`,
    ),
  );
  check(
    'database opened, no error',
    !state.sqlite.error && state.sqlite.driver === 'better-sqlite3',
    JSON.stringify(state.sqlite),
  );
  check(
    'migrations reached version 20+',
    state.sqlite.schemaVersion >= 20,
    String(state.sqlite.schemaVersion),
  );
  check('crew.db exists in the profile', existsSync(join(profile, 'crew.db')));

  const assetsDir = join(resourcesDir, 'assets');
  const files = [];
  (function walk(dir) {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else files.push(full);
    }
  })(assetsDir);
  const rels = files.map((f) => relative(assetsDir, f).split('\\').join('/'));
  const sizes = Object.fromEntries(files.map((f, i) => [rels[i], statSync(f).size]));
  check('assets/incoming is not shipped', !rels.some((r) => r.startsWith('incoming/')));
  const bad = JSON.parse(
    await c.ev(
      `(async () => {
        const sizes = ${JSON.stringify(sizes)};
        const bad = [];
        const names = Object.keys(sizes);
        let next = 0;
        const worker = async () => {
          while (next < names.length) {
            const rel = names[next++];
            try {
              const r = await fetch('crew-asset://' + rel.split('/').map(encodeURIComponent).join('/'));
              if (!r.ok) { bad.push(rel + ' -> ' + r.status); continue; }
              const len = (await r.arrayBuffer()).byteLength;
              if (len !== sizes[rel]) bad.push(rel + ' -> ' + len + ' bytes, expected ' + sizes[rel]);
            } catch (e) { bad.push(rel + ' -> ' + e.message); }
          }
        };
        await Promise.all(Array.from({length: 8}, worker));
        return JSON.stringify(bad);
      })()`,
      280000,
    ),
  );
  check(
    `all ${rels.length} packaged files are served by crew-asset:// intact`,
    bad.length === 0,
    bad.slice(0, 5).join('; '),
  );
  const refused = await c.ev(
    `fetch('crew-asset://incoming/x.glb').then(r => r.status).catch(() => 'blocked')`,
  );
  check('crew-asset://incoming/... is refused', refused !== 200, String(refused));

  const created = JSON.parse(
    await c.ev(
      `window.crew.createAgent({name:'Smoke',role:'tester',color:'#7ec8a4',voice:null,adapter:'mock',model:null,permissionProfile:'ask'}).then(r => JSON.stringify(r))`,
    ),
  );
  check(
    'a practice agent can be hired',
    created.ok === true,
    JSON.stringify(created).slice(0, 160),
  );
  const agentId = await waitFor('the agent', async () => {
    const list = JSON.parse(
      await c.ev(`window.crew.listAgents().then(l => JSON.stringify(l.map(a => a.config.id)))`),
    );
    return list[0] ?? null;
  });
  await c.ev(`window.crew.sendMessage(${JSON.stringify(agentId)}, 'demo').then(() => 1)`);
  const demo = await waitFor(
    'the demo run',
    async () => {
      const list = JSON.parse(
        await c.ev(
          `window.crew.listAgents().then(l => JSON.stringify(l.map(a => ({busy: a.busy, pending: a.pendingApprovals.map(p => p.requestId), turns: a.transcript ? a.transcript.length : -1}))))`,
        ),
      );
      const a = list[0];
      // approve whatever the demo asks, so it can finish
      for (const requestId of a.pending)
        await c.ev(
          `window.crew.answerApproval(${JSON.stringify(agentId)}, ${JSON.stringify(requestId)}, 'allow_once').then(() => 1)`,
        );
      return !a.busy && a.pending.length === 0 ? a : null;
    },
    240000,
  ).catch(() => null);
  check('the mock agent ran "demo" to the end', demo !== null);
  const calls = JSON.parse(await c.ev(`window.crew.getState().then(s => JSON.stringify(s.usage))`));
  check('Crew made no AI call of its own', calls.appInitiatedCalls === 0, JSON.stringify(calls));

  await c.ev(`window.crew.toggleDeskMode().then(() => 1)`);
  const overlay = await waitFor(
    'the overlay page',
    async () => (await targets()).find((x) => /\/overlay\//.test(x.url)) ?? null,
    30000,
  ).catch(() => null);
  check('the overlay window opens', overlay !== null);
  if (overlay) {
    const o = await attach(overlay);
    await sleep(1500);
    const bg = JSON.parse(
      await o.ev(
        `JSON.stringify([getComputedStyle(document.documentElement).backgroundColor, getComputedStyle(document.body).backgroundColor])`,
      ),
    );
    check(
      'the overlay page is transparent',
      bg.every((x) => x === 'rgba(0, 0, 0, 0)' || x === 'transparent'),
      bg.join(' | '),
    );
    await sleep(1500);
    check(
      'the overlay page has no failed requests or script errors',
      o.events.failed.length + o.events.bad.length + o.events.errors.length === 0,
      [...o.events.failed, ...o.events.bad, ...o.events.errors].slice(0, 3).join('; '),
    );
    o.close();
    await c.ev(`window.crew.toggleDeskMode().then(() => 1)`);
  }

  await c.ev(`window.crew.setViewMode('house').then(() => 1)`);
  await waitFor(
    'house mode',
    async () => (await c.ev(`window.crew.getState().then(s => s.viewMode)`)) === 'house',
    20000,
  ).catch(() => null);
  await sleep(8000);
  const houseCanvas = await c.ev(`document.querySelectorAll('canvas').length`);
  check('the house loads (a 3D canvas is on screen)', houseCanvas >= 1, `${houseCanvas} canvas`);
  await c.ev(`window.crew.setViewMode('office').then(() => 1)`);
  await sleep(1500);

  const hookDir = join(profile, 'crew-external-hook');
  const shimFiles = existsSync(hookDir) ? readdirSync(hookDir) : [];
  const shimName = shimFiles.find((f) => /^crew-hook\.(cmd|sh)$/.test(f)) ?? shimFiles[0];
  check('the hook shim was written to the profile', shimFiles.length > 0, shimFiles.join(', '));
  if (shimName) {
    const text = readFileSync(join(hookDir, shimName), 'utf8');
    check(
      'the shim runs the unpacked hook script (app.asar.unpacked)',
      /app\.asar\.unpacked/.test(text) && !/app\.asar[\\/]out/.test(text),
      text
        .split('\n')
        .find((l) => /asar/.test(l))
        ?.trim(),
    );
    const quoted = [...text.matchAll(/"([^"]*app\.asar\.unpacked[^"]*)"/g)].map((m) => m[1]);
    for (const p of quoted)
      check(
        `the shim's path exists: ${p.split('resources')[1] ?? p}`,
        existsSync(p.replace(/%[^%]+%/g, '')) || !p.includes('%'),
      );
  }
  const preview = JSON.parse(
    await c.ev(`window.crew.externalHooksPreview().then(r => JSON.stringify(r))`),
  );
  const previewText = JSON.stringify(preview);
  check(
    'the terminal-hook preview names the unpacked shim',
    /crew-external-hook/.test(previewText),
    previewText.slice(0, 120),
  );
  const unpackedHook = join(resourcesDir, 'app.asar.unpacked', 'out', 'main', 'hook');
  for (const name of ['crewHook.js', 'externalHook.js', 'instructionsHook.js'])
    check(`unpacked hook script exists: ${name}`, existsSync(join(unpackedHook, name)));
  const probe = spawnSync(exe, [join(unpackedHook, 'externalHook.js')], {
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      CREW_ENDPOINT_FILE: join(profile, 'does-not-exist.json'),
    },
    input: '{}',
    timeout: HOOK_MS,
    encoding: 'utf8',
  });
  check(
    'the terminal hook script runs under Electron-as-Node and fails open (exit 0, no output)',
    probe.status === 0 && (probe.stdout ?? '').trim() === '',
    `exit ${probe.status} ${probe.error?.code ?? ''} ${probe.stderr ?? ''}`.slice(0, 200),
  );
  const denyProbe = spawnSync(exe, [join(unpackedHook, 'crewHook.js')], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    input: '{}',
    timeout: HOOK_MS,
    encoding: 'utf8',
  });
  check(
    'the approval hook script runs and stays out with no environment (exit 0, prints nothing)',
    denyProbe.status === 0 && (denyProbe.stdout ?? '').trim() === '',
    `exit ${denyProbe.status} ${denyProbe.error?.code ?? ''} ${denyProbe.stdout ?? ''}`.slice(
      0,
      160,
    ),
  );

  await c.send('Input.dispatchKeyEvent', {
    type: 'rawKeyDown',
    key: 'I',
    code: 'KeyI',
    windowsVirtualKeyCode: 73,
    modifiers: 10,
  });
  await c.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'I',
    code: 'KeyI',
    windowsVirtualKeyCode: 73,
    modifiers: 10,
  });
  await sleep(1500);
  const devtools = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter((t) =>
    /devtools:\/\//.test(t.url),
  );
  check('Ctrl+Shift+I opens no developer tools (packaged menu has none)', devtools.length === 0);

  const own403 = [...c.events.failed, ...c.events.bad.filter((x) => !x.includes('incoming/x.glb'))];
  check(
    'the office page had no failed requests',
    own403.length === 0,
    own403.slice(0, 5).join('; '),
  );
  check(
    'the office page had no uncaught script errors',
    c.events.errors.length === 0,
    c.events.errors.slice(0, 3).join(' | ').slice(0, 400),
  );

  const logsDir = join(profile, 'logs');
  const logFile = existsSync(logsDir) ? readdirSync(logsDir).find((f) => f.endsWith('.log')) : null;
  check('a log file was written', logFile !== null && logFile !== undefined);
  if (logFile) {
    const lines = readFileSync(join(logsDir, logFile), 'utf8').split('\n');
    const errs = lines.filter(
      (l) => /\b(error|ERROR|uncaught|failed)\b/.test(l) && !l.includes('failed to load (-3 '),
    );
    log('log lines:', lines.length, 'with error/failed:', errs.length);
    for (const l of errs.slice(0, 8)) log('  ', l.slice(0, 220));
  }
} catch (error) {
  failures.push(`crashed: ${error.message}`);
  console.error(error);
} finally {
  stop();
  await sleep(1500);
  if (!keep) {
    try {
      rmSync(profile, { recursive: true, force: true });
    } catch {
      // a lock: leave it
    }
  }
}
console.log(
  failures.length === 0
    ? '[smoke] ALL OK'
    : `[smoke] ${failures.length} FAILED: ${failures.join(' | ')}`,
);
process.exit(failures.length === 0 ? 0 : 1);
