// Checks the Microsoft Store edition's data paths on a PACKAGED Crew without installing anything

import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';

function freePort() {
  return new Promise((res, rej) => {
    const server = createServer();
    server.once('error', rej);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => res(port));
    });
  });
}

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? (args[i + 1] ?? fallback) : fallback;
};
const exe = resolve(opt('exe', 'release/win-unpacked/Crew.exe'));
// A free port, picked by the OS (another run may be using any fixed one
const port = Number(opt('port', '0')) || (await freePort());
const keep = args.includes('--keep');
if (!existsSync(exe)) throw new Error(`no such program: ${exe}`);

const sandbox = mkdtempSync(join(tmpdir(), 'crew-store-edition-'));
const home = join(sandbox, 'home');
const roaming = join(home, 'AppData', 'Roaming');
const local = join(home, 'AppData', 'Local');
for (const dir of [home, roaming, local, join(sandbox, 'temp'), join(home, '.claude')])
  mkdirSync(dir, { recursive: true });
// A fixture settings file: what the install writes into, instead of the real one
const fixtureSettings = join(home, '.claude', 'settings.json');
writeFileSync(fixtureSettings, JSON.stringify({ theme: 'dark', hooks: {} }, null, 2));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const check = (name, ok, detail = '') => {
  console.log(
    `[store] ${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `  (${String(detail).slice(0, 200)})` : ''}`,
  );
  if (!ok) failures.push(name);
};
const waitFor = async (name, fn, timeoutMs = 60000) => {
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

// Read-only guard on the real data folder
function listing(dir) {
  const out = [];
  const walk = (d, depth) => {
    let entries;
    try {
      entries = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = join(d, e.name);
      try {
        const s = statSync(p);
        void s;
        out.push(p);
      } catch {
        // vanished
      }
      if (
        e.isDirectory() &&
        depth < 3 &&
        !/^(Cache|Code Cache|GPUCache|DawnGraphiteCache|DawnWebGPUCache)$/i.test(e.name)
      )
        walk(p, depth + 1);
    }
  };
  walk(dir, 0);
  return out.sort().join('\n');
}
const realData = [join(homedir(), 'AppData', 'Roaming', 'crew'), join(homedir(), '.crew')];
const realBefore = realData.map(listing);

const env = {
  ...process.env,
  ELECTRON_RUN_AS_NODE: undefined,
  CREW_STORE_EDITION: '1',
  USERPROFILE: home,
  HOME: home,
  APPDATA: roaming,
  LOCALAPPDATA: local,
  // crew refuses to treat a temp folder as a project
  TEMP: join(sandbox, 'temp'),
  TMP: join(sandbox, 'temp'),
};
const child = spawn(
  exe,
  [
    `--remote-debugging-port=${port}`,
    '--disable-features=CalculateNativeWinOcclusion',
    '--disable-backgrounding-occluded-windows',
  ],
  { stdio: 'ignore', env },
);
const stop = () => {
  try {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } catch {
    // gone
  }
};
process.on('exit', stop);

async function attach(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });
  let id = 0;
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
      const n = ++id;
      pending.set(n, res);
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  const ev = async (expression) => {
    const r = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      timeout: 60000,
    });
    if (r.result?.exceptionDetails)
      throw new Error(r.result.exceptionDetails.exception?.description ?? 'evaluate failed');
    return r.result.result.value;
  };
  return { ev, close: () => ws.close() };
}

try {
  const dataDir = join(home, '.crew', 'data');
  const page = await waitFor('the office page', async () => {
    const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    return list.find((t) => t.type === 'page' && /office/.test(t.url));
  });
  const c = await attach(page);
  await waitFor('the app to be ready', () => c.ev(`typeof window.crew?.getAppInfo === 'function'`));
  const info = JSON.parse(await c.ev(`window.crew.getAppInfo().then(i => JSON.stringify(i))`));

  check('the app is packaged', info.packaged === true);
  check(
    'userData is <profile>\\.crew\\data, outside AppData',
    resolve(info.paths.userData) === dataDir,
    info.paths.userData,
  );
  check('logs are under it', resolve(info.paths.logs).startsWith(dataDir), info.paths.logs);
  check(
    'crash dumps are under it',
    resolve(info.paths.crashDumps).startsWith(dataDir),
    info.paths.crashDumps,
  );

  await waitFor('endpoint.json', () => existsSync(join(dataDir, 'endpoint.json')));
  const endpoint = JSON.parse(readFileSync(join(dataDir, 'endpoint.json'), 'utf8'));
  check(
    'endpoint.json has a port, a token and the app pid',
    endpoint.port > 0 && !!endpoint.token && endpoint.pid > 0,
    JSON.stringify({ ...endpoint, token: '...' }),
  );
  check('crew.db is in the data folder', existsSync(join(dataDir, 'crew.db')));
  const shim = join(dataDir, 'crew-external-hook', 'hook.cmd');
  check('the hook shim is in the data folder', existsSync(shim));
  const shimText = existsSync(shim) ? readFileSync(shim, 'utf8') : '';
  check(
    'the shim points at endpoint.json in the same folder',
    shimText.includes(join(dataDir, 'endpoint.json')),
  );
  check(
    "the shim runs this app folder's Crew.exe and its unpacked hook script",
    shimText.includes(exe) && /app\.asar\.unpacked/.test(shimText),
  );
  const fakeCrew = join(roaming, 'crew');
  const fakeCrewFiles = existsSync(fakeCrew) ? readdirSync(fakeCrew) : [];
  check(
    'nothing was written under AppData\\Roaming\\crew (the virtualized place)',
    fakeCrewFiles.length === 0,
    fakeCrewFiles.join(', '),
  );

  // The hook command the user's Claude Code would run, and installing it into the FIXTURE settings
  // file
  const preview = JSON.parse(
    await c.ev(`window.crew.externalHooksPreview().then(r => JSON.stringify(r))`),
  );
  check(
    'the hook preview targets the fixture settings.json',
    preview.status && resolve(preview.status.settingsPath) === fixtureSettings,
    preview.status?.settingsPath,
  );
  check(
    'the hook command is the shim in the data folder (forward slashes)',
    preview.status && preview.status.command.replace(/"/g, '') === shim.replace(/\\/g, '/'),
    preview.status?.command,
  );
  const installed = JSON.parse(
    await c.ev(
      `window.crew.externalHooksInstall(${JSON.stringify(preview.fingerprint)}).then(r => JSON.stringify(r))`,
    ),
  );
  check(
    'installing the hooks into the fixture file works',
    installed.ok === true,
    JSON.stringify(installed).slice(0, 160),
  );
  const settings = JSON.parse(readFileSync(fixtureSettings, 'utf8'));
  const commands = Object.values(settings.hooks ?? {}).flatMap((groups) =>
    groups.flatMap((g) => g.hooks.map((h) => h.command)),
  );
  check(
    'settings.json now has 10 Crew entries that all name the shim',
    commands.length === 10 &&
      commands.every((cmd) => cmd.includes('.crew/data/crew-external-hook/hook.cmd')),
    `${commands.length} entries`,
  );
  check("the file kept the owner's own key", settings.theme === 'dark');
  const uninstalled = JSON.parse(
    await c.ev(`window.crew.externalHooksUninstall().then(r => JSON.stringify(r))`),
  );
  check(
    'uninstalling removes them again',
    uninstalled.ok === true &&
      !Object.keys(JSON.parse(readFileSync(fixtureSettings, 'utf8')).hooks ?? {}).length,
    JSON.stringify(uninstalled).slice(0, 120),
  );

  // Run the shim the way Claude Code does
  const cleanEnv = {
    SystemRoot: process.env.SystemRoot,
    ComSpec: process.env.ComSpec,
    PATH: `${process.env.SystemRoot}\\System32`,
    USERPROFILE: home,
    APPDATA: roaming,
    LOCALAPPDATA: local,
    TEMP: join(sandbox, 'temp'),
    TMP: join(sandbox, 'temp'),
  };
  const projectDir = join(sandbox, 'project');
  mkdirSync(projectDir, { recursive: true });
  const event = JSON.stringify({
    hook_event_name: 'SessionStart',
    session_id: '11111111-2222-3333-4444-555555555555',
    cwd: projectDir,
    transcript_path: join(home, '.claude', 'projects', 'x', 'y.jsonl'),
    source: 'startup',
  });
  const started = Date.now();
  const run = spawnSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/c', shim], {
    env: cleanEnv,
    input: event,
    timeout: 30000,
    encoding: 'utf8',
  });
  check(
    'the shim exits 0 (fail-open) and prints nothing for a status event',
    run.status === 0 && (run.stdout ?? '').trim() === '',
    `exit ${run.status} ${run.stderr ?? ''} in ${Date.now() - started} ms`,
  );
  await sleep(1500);
  const seen = JSON.parse(
    await c.ev(
      `window.crew.listAgents().then(l => JSON.stringify(l.map(a => ({n: a.config.name, ext: a.config.adapter}))))`,
    ),
  );
  console.log('[store] agents after the shim delivered a SessionStart:', JSON.stringify(seen));
  check(
    'Crew received the event (an external session is now shown)',
    seen.some((a) => a.ext === 'external') || seen.length > 1,
  );

  // With Crew not running the shim must exit 0 at once and never start Electron.
  const missing = spawnSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/c', shim], {
    env: { ...cleanEnv, CREW_ENDPOINT_FILE: join(sandbox, 'no-such-endpoint.json') },
    input: event,
    timeout: 30000,
    encoding: 'utf8',
  });
  check(
    'without an endpoint file the shim exits 0 immediately',
    missing.status === 0 && (missing.stdout ?? '') === '',
  );
  c.close();
} catch (error) {
  check('the run completed', false, error instanceof Error ? error.message : String(error));
} finally {
  stop();
  await sleep(1500);
}

realData.forEach((dir, i) => {
  const before = new Set(realBefore[i].split('\n'));
  const added = listing(dir)
    .split('\n')
    .filter((p) => p && !before.has(p));
  check(`no new file appeared in your real ${dir}`, added.length === 0, added.join(', '));
});
if (!keep) rmSync(sandbox, { recursive: true, force: true });
else console.log(`[store] kept ${sandbox}`);
console.log(failures.length ? `[store] FAILED: ${failures.join('; ')}` : '[store] ALL OK');
process.exit(failures.length ? 1 : 0);
