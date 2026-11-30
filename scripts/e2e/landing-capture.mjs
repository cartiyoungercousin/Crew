import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { connect, launch, root, sleep } from './lib/cdp.mjs';

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? (args[i + 1] ?? fallback) : fallback;
};
const store = args.includes('--store');
const scratch = resolve(opt('scratch', join(root, store ? '.store-e2e' : '.landing-e2e')));
const raw = resolve(opt('raw', join(scratch, 'raw')));
const port = Number(opt('port', '9861'));
// The names of the crew in the store pictures
const STORE_NAMES = {
  Maya: 'Agent 1',
  Theo: 'Agent 2',
  Priya: 'Agent 3',
  Gus: 'Agent 4',
  Jonah: 'Agent 5',
  Mei: 'Agent 6',
  Biscuit: 'Agent 7',
  Miso: 'Agent 8',
};
const alias = (name) => (store ? (STORE_NAMES[name] ?? name) : name);
const only = new Set(opt('only', 'all').split(','));
const want = (n) => only.has('all') || only.has(n);
const log = (...a) => console.log('[landing]', ...a);

rmSync(scratch, { recursive: true, force: true });
rmSync(join(homedir(), 'Documents', store ? 'crew-store-e2e' : 'crew-landing-e2e'), {
  recursive: true,
  force: true,
});
const dirs = {
  profile: join(scratch, 'profile'),
  bin: join(scratch, 'bin'),
  fixtures: join(scratch, 'fixtures'),
  // outside the checkout
  parent: join(homedir(), 'Documents', store ? 'crew-store-e2e' : 'crew-landing-e2e', 'projects'),
  claudeConfig: join(scratch, 'claude-config'),
  codexHome: join(scratch, 'codex-home'),
  geminiHome: join(scratch, 'gemini-home'),
};
for (const d of [
  ...Object.values(dirs),
  raw,
  join(dirs.claudeConfig, 'projects'),
  join(dirs.geminiHome, '.gemini'),
])
  mkdirSync(d, { recursive: true });
writeFileSync(join(dirs.geminiHome, '.gemini', 'settings.json'), '{}\n');

const mockDir = join(root, 'scripts', 'e2e', 'mock-engines');
copyFileSync(join(mockDir, 'mock-claude-landing.mjs'), join(dirs.bin, 'mock-claude-landing.mjs'));
const csharp = `
using System; using System.Diagnostics; using System.IO; using System.Collections.Generic; using System.Threading;
public static class MockClaude {
  static void Pump(Stream from, Stream to, bool closeTo) {
    try { var buf = new byte[8192]; int n; while ((n = from.Read(buf, 0, buf.Length)) > 0) { to.Write(buf, 0, n); to.Flush(); } if (closeTo) to.Close(); } catch (Exception) { }
  }
  public static int Main(string[] args) {
    string script = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "mock-claude-landing.mjs");
    var psi = new ProcessStartInfo("node");
    psi.UseShellExecute = false; psi.CreateNoWindow = true;
    psi.RedirectStandardInput = true; psi.RedirectStandardOutput = true; psi.RedirectStandardError = true;
    var list = new List<string>(); list.Add("\\"" + script + "\\"");
    foreach (var a in args) list.Add("\\"" + a.Replace("\\"", "\\\\\\"") + "\\"");
    psi.Arguments = string.Join(" ", list);
    var p = Process.Start(psi);
    var tin = new Thread(() => Pump(Console.OpenStandardInput(), p.StandardInput.BaseStream, true)); tin.IsBackground = true; tin.Start();
    var tout = new Thread(() => Pump(p.StandardOutput.BaseStream, Console.OpenStandardOutput(), false)); tout.Start();
    var terr = new Thread(() => Pump(p.StandardError.BaseStream, Console.OpenStandardError(), false)); terr.Start();
    p.WaitForExit(); tout.Join(); terr.Join();
    return p.ExitCode;
  }
}`;
writeFileSync(join(scratch, 'MockClaude.cs'), csharp);
execFileSync(
  'powershell',
  [
    '-NoProfile',
    '-Command',
    `Add-Type -TypeDefinition (Get-Content -Raw '${join(scratch, 'MockClaude.cs')}') -OutputAssembly '${join(dirs.bin, 'claude.exe')}' -OutputType ConsoleApplication`,
  ],
  { stdio: 'ignore' },
);

const jsonl = (rows) => rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
const codexFixture = (() => {
  const rows = [
    { type: 'thread.started', thread_id: '0199a213-81c0-7800-8aa1-bbab2a035a53' },
    { type: 'turn.started' },
    {
      type: 'item.completed',
      item: { id: 'item_0', type: 'reasoning', text: '**Reading how orders are exported**' },
    },
  ];
  const todos = (a, b, c) => [
    { text: 'Find the export entry point', completed: a },
    { text: 'Split the CSV writer out', completed: b },
    { text: 'Run the orders tests', completed: c },
  ];
  rows.push({
    type: 'item.started',
    item: { id: 'item_1', type: 'todo_list', items: todos(false, false, false) },
  });
  let n = 2;
  for (let round = 0; round < 8; round++) {
    const id = `item_${n++}`;
    rows.push({
      type: 'item.started',
      item: {
        id,
        type: 'command_execution',
        command: `bash -lc 'rg -n "exportOrders" src'`,
        aggregated_output: '',
        status: 'in_progress',
      },
    });
    rows.push({
      type: 'item.completed',
      item: {
        id,
        type: 'command_execution',
        command: `bash -lc 'rg -n "exportOrders" src'`,
        aggregated_output:
          'src/orders/export.ts:12:export function exportOrders(rows: Order[]) {\nsrc/orders/index.ts:4:export { exportOrders } from "./export";\n',
        exit_code: 0,
        status: 'completed',
      },
    });
    rows.push({
      type: 'item.updated',
      item: { id: 'item_1', type: 'todo_list', items: todos(true, round > 2, false) },
    });
    const edit = `item_${n++}`;
    rows.push({
      type: 'item.started',
      item: {
        id: edit,
        type: 'file_change',
        changes: [
          { path: round % 2 ? 'src/orders/csv.ts' : 'src/orders/export.ts', kind: 'update' },
        ],
        status: 'in_progress',
      },
    });
    rows.push({
      type: 'item.completed',
      item: {
        id: edit,
        type: 'file_change',
        changes: [
          { path: round % 2 ? 'src/orders/csv.ts' : 'src/orders/export.ts', kind: 'update' },
        ],
        status: 'completed',
      },
    });
  }
  rows.push({
    type: 'item.completed',
    item: {
      id: 'item_end',
      type: 'agent_message',
      text: 'The CSV writer now lives in `src/orders/csv.ts`, and `exportOrders` only builds the rows. The orders tests pass.',
    },
  });
  rows.push({
    type: 'turn.completed',
    usage: {
      input_tokens: 31200,
      cached_input_tokens: 28800,
      output_tokens: 540,
      reasoning_output_tokens: 120,
    },
  });
  return jsonl(rows);
})();
const geminiFixture = jsonl([
  {
    type: 'init',
    timestamp: '2026-11-23T10:00:00.000Z',
    session_id: '8f1c2d3e-4b5a-4c6d-8e9f-0a1b2c3d4e5f',
    model: 'gemini-2.5-pro',
  },
  {
    type: 'message',
    timestamp: '2026-11-23T10:00:00.010Z',
    role: 'user',
    content: 'Explain how the webhook retries work',
  },
  {
    type: 'tool_use',
    timestamp: '2026-11-23T10:00:01.000Z',
    tool_name: 'read_file',
    tool_id: 'read_file-1',
    parameters: { absolute_path: 'src/payments/webhook.ts' },
  },
  {
    type: 'tool_result',
    timestamp: '2026-11-23T10:00:01.200Z',
    tool_id: 'read_file-1',
    status: 'success',
    output: 'export async function handleWebhook(event) { ... }',
  },
  {
    type: 'message',
    timestamp: '2026-11-23T10:00:02.000Z',
    role: 'assistant',
    content: 'A failed delivery is retried up to five times. ',
    delta: true,
  },
  {
    type: 'message',
    timestamp: '2026-11-23T10:00:02.100Z',
    role: 'assistant',
    content:
      'The wait doubles each time (1s, 2s, 4s, 8s, 16s), and the event id is stored first, so a retry can never charge a customer twice.',
    delta: true,
  },
  {
    type: 'result',
    timestamp: '2026-11-23T10:00:05.100Z',
    status: 'success',
    stats: {
      total_tokens: 4321,
      input_tokens: 4000,
      output_tokens: 321,
      cached: 3200,
      input: 800,
      duration_ms: 3100,
      tool_calls: 1,
      models: {},
    },
  },
]);
for (const [engine, fixtureName, fixtureText, delay] of [
  ['codex', 'codex-exec-turn.jsonl', codexFixture, '7000'],
  ['gemini', 'gemini-stream-turn.jsonl', geminiFixture, '350'],
]) {
  const pkg = join(dirs.bin, 'node_modules', `mock-${engine}`);
  mkdirSync(join(pkg, 'fixtures'), { recursive: true });
  writeFileSync(
    join(pkg, `${engine}.mjs`),
    readFileSync(join(mockDir, 'mock-engine.mjs'), 'utf8').replace("'700'", `'${delay}'`),
  );
  writeFileSync(join(pkg, 'fixtures', fixtureName), fixtureText);
  writeFileSync(
    join(dirs.bin, `${engine}.cmd`),
    [
      '@ECHO off',
      'GOTO start',
      ':find_dp0',
      'SET dp0=%~dp0',
      'EXIT /b',
      ':start',
      'SETLOCAL',
      'CALL :find_dp0',
      'SET "_prog=node"',
      `endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\mock-${engine}\\${engine}.mjs" %*`,
      '',
    ].join('\r\n'),
  );
}

function pdfFile(title, lines) {
  const esc = (t) => t.replace(/[\\()]/g, '\\$&');
  const content = `BT /F1 24 Tf 56 730 Td (${esc(title)}) Tj ET\nBT /F1 12 Tf 56 690 Td 20 TL ${lines.map((l) => `(${esc(l)}) Tj T*`).join(' ')} ET\n`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}endstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let body = '%PDF-1.4\n';
  const offsets = [];
  objects.forEach((o, i) => {
    offsets.push(Buffer.byteLength(body));
    body += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(body);
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}
function wavFile() {
  const rate = 22050;
  const samples = rate * 2;
  const buf = Buffer.alloc(44 + samples * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + samples * 2, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) {
    const fade = Math.min(1, i / 2000, (samples - i) / 4000);
    buf.writeInt16LE(
      Math.round(Math.sin((2 * Math.PI * (330 + i / 300) * i) / rate) * 8000 * fade),
      44 + i * 2,
    );
  }
  return buf;
}
writeFileSync(
  join(dirs.fixtures, 'q3-checkout-funnel.md'),
  `# Q3 checkout funnel

Where shoppers drop out between the cart and a confirmed order, and what to try first.

## What we found

- Half of all carts become orders (**52%**), up from 47% last quarter.
- The biggest drop is at **payment**: 13 points of shoppers leave after seeing the card form.
- [x] Shipping costs are now shown in the cart
- [ ] The card form still reloads once on a slow network

> Fewer fields beat a nicer button. Every field we removed paid for itself.

## By step

| Step | Shoppers | Share | Change |
|:-----|---------:|------:|:-------|
| Cart | 18,420 | 100% | - |
| Shipping | 13,630 | 74% | +2 pts |
| Payment | 11,240 | 61% | +4 pts |
| Confirmed | 9,580 | 52% | +5 pts |

## Next steps

1. Ship the one-page checkout behind a flag.
2. Measure for two weeks.
3. Decide on guest checkout with real numbers.
`,
);
writeFileSync(
  join(dirs.fixtures, 'refund-rates.csv'),
  'category,orders,refunds,rate\nApparel,5120,461,9.0%\nHome,3380,155,4.6%\nElectronics,2210,177,8.0%\nBooks,1870,28,1.5%\nToys,1000,50,5.0%\n',
);
writeFileSync(
  join(dirs.fixtures, 'dependency-audit.html'),
  `<!doctype html><html><head><meta charset="utf-8"><title>Dependency audit</title>
<style>body{font-family:system-ui,sans-serif;margin:32px;color:#4a3b32;background:#fffaf1}h1{font-size:22px;margin:0 0 4px}
.sub{color:#7a675a;margin:0 0 20px}table{border-collapse:collapse;width:100%}th,td{padding:8px 12px;border-bottom:1px solid #e8d7bf;text-align:left}
.ok{color:#1d7a4c}.warn{color:#8a5700}</style></head><body>
<h1>Dependency audit</h1><p class="sub">14 packages checked, 2 need a look</p>
<table><tr><th>Package</th><th>Version</th><th>Status</th></tr>
<tr><td>react</td><td>19.3.1</td><td class="ok">up to date</td></tr>
<tr><td>stripe-node</td><td>17.2.0</td><td class="ok">up to date</td></tr>
<tr><td>date-wrangler</td><td>0.4.2</td><td class="warn">unmaintained</td></tr>
<tr><td>zip-stream</td><td>2.0.0</td><td class="warn">a major version behind</td></tr></table>
</body></html>`,
);
writeFileSync(
  join(dirs.fixtures, 'checkout-redesign-plan.pdf'),
  pdfFile('Checkout redesign plan', [
    'Goal: one page from cart to confirmation.',
    '',
    'Phase 1: merge the shipping and payment steps behind a flag.',
    'Phase 2: guest checkout for returning visitors.',
    'Phase 3: remove the old three-step flow after two clean weeks.',
    '',
    `Owner: ${alias('Maya')}    Reviewer: ${alias('Biscuit')}`,
  ]),
);
writeFileSync(join(dirs.fixtures, 'standup-summary.wav'), wavFile());

const project = join(dirs.parent, store ? 'release-prep' : 'storefront');

const FLAGS = [
  '--disable-features=CalculateNativeWinOcclusion',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
];
const app = launch({
  profile: dirs.profile,
  port,
  env: {
    PATH: `${dirs.bin};${process.env.PATH}`,
    CLAUDE_CONFIG_DIR: dirs.claudeConfig,
    CODEX_HOME: dirs.codexHome,
    GEMINI_CLI_HOME: dirs.geminiHome,
    MOCK_CLAUDE_LANDING_FIXTURES: dirs.fixtures,
    MOCK_LOOP_MS: String(25 * 60_000),
    CREW_WRAPPED_DEV: '1',
  },
  args: FLAGS,
});
let c = await connect(port);
const ev = (x, t) => c.ev(x, t);
const json = async (expr) =>
  JSON.parse(await ev(`(${expr}).then(v=>JSON.stringify(v===undefined?null:v))`));
const exists = (sel) => ev(`!!document.querySelector(${JSON.stringify(sel)})`);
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
const show = async () => {
  await c.windowState('normal');
  await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await c.send('Page.bringToFront');
};
const W = store ? 1920 : 1440;
const H = store ? 1080 : 900;
const size = (width = W, height = H, dpr = store ? 1 : 2) =>
  c.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: dpr,
    mobile: false,
  });
const setSetting = (k, v) =>
  ev(`window.crew.setSetting(${JSON.stringify(k)}, ${JSON.stringify(v)}).then(()=>1)`);
const dismissNoise = () =>
  ev(`(() => {
    [...document.querySelectorAll('button')].filter((b) => ['Dismiss', 'Keep as is', 'Not now', 'Later'].includes(b.textContent.trim())).forEach((b) => b.click());
    for (const el of document.querySelectorAll('.collision-stack, .bt-host, [data-testid="dv-toast"], .toast, .notice-card')) el.style.setProperty('display', 'none', 'important');
    return 1;
  })()`);
const grab = async (name, { clip, mouse = [2, 2], pause = 700 } = {}) => {
  await show();
  await dismissNoise();
  if (mouse)
    await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: mouse[0], y: mouse[1] });
  await sleep(pause);
  await dismissNoise();
  await sleep(150);
  const params = { format: 'png' };
  if (clip) params.clip = { ...clip, scale: 1 };
  const r = await c.send('Page.captureScreenshot', params);
  writeFileSync(join(raw, `${name}.png`), Buffer.from(r.result.data, 'base64'));
  log('saved', name);
};
const rect = async (sel) =>
  JSON.parse(
    await ev(
      `JSON.stringify((()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;const r=e.getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height}})())`,
    ),
  );
const click = async (x, y) => {
  await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  for (const type of ['mousePressed', 'mouseReleased'])
    await c.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
};
const clickSel = async (sel) => {
  const r = await rect(sel);
  if (!r) throw new Error(`no ${sel}`);
  await click(r.x + r.w / 2, r.y + r.h / 2);
  await sleep(400);
};
const pickView = (label) =>
  ev(
    `(()=>{const i=[...document.querySelectorAll('input[name="monitor-view"]')].find(i=>i.getAttribute('aria-label')===${JSON.stringify(label)});if(!i)return false;i.click();return true})()`,
  );
const agentsNow = () => json('window.crew.listAgents()');
const byName = async (name) => (await agentsNow()).find((a) => a.config.name === alias(name));
const send = async (name, message) => {
  const a = await byName(name);
  const r = await json(
    `window.crew.sendMessage(${JSON.stringify(a.config.id)}, ${JSON.stringify(message)})`,
  );
  if (!r?.ok) throw new Error(`send to ${name}: ${JSON.stringify(r)}`);
};
const idleOf = (name, timeoutMs = 120000) =>
  waitFor(`${name} to finish`, async () => (await byName(name))?.busy === false, timeoutMs);
const OFF = 'window.__office';

// An user who answers the approvals of everybody except the agents held back (they stay "needs
// you").
const held = new Set();
let approving = true;
async function approver() {
  const done = new Set();
  while (approving) {
    try {
      for (const a of await agentsNow())
        for (const p of a.pendingApprovals ?? [])
          if (!held.has(a.config.name) && !done.has(p.requestId)) {
            done.add(p.requestId);
            await ev(
              `window.crew.answerApproval(${JSON.stringify(a.config.id)}, ${JSON.stringify(p.requestId)}, 'allow_once').then(()=>1)`,
            );
          }
    } catch {
      // the page is reloading
    }
    await sleep(350);
  }
}

const CREW = [
  {
    name: 'Maya',
    role: 'Frontend builder',
    color: '#f28b82',
    adapter: 'claude-cli',
    model: 'sonnet',
    effort: 'high',
    permissionProfile: 'ask',
    characterId: 'maya',
  },
  {
    name: 'Theo',
    role: 'Backend builder',
    color: '#74b9e8',
    adapter: 'claude-cli',
    model: 'opus',
    effort: 'high',
    permissionProfile: 'ask',
    characterId: 'theo',
  },
  {
    name: 'Priya',
    role: 'Refactoring',
    color: '#8e9bea',
    adapter: 'codex-cli',
    model: null,
    effort: null,
    permissionProfile: 'ask',
    characterId: 'priya',
  },
  {
    name: 'Gus',
    role: 'Researcher',
    color: '#7cc9a2',
    adapter: 'claude-cli',
    model: 'sonnet',
    effort: 'medium',
    permissionProfile: 'ask',
    characterId: 'gus',
  },
  {
    name: 'Jonah',
    role: 'Data and migrations',
    color: '#f6b26b',
    adapter: 'claude-cli',
    model: 'sonnet',
    effort: 'medium',
    permissionProfile: 'ask',
    characterId: 'jonah',
  },
  {
    name: 'Mei',
    role: 'Explains code',
    color: '#ee8fb8',
    adapter: 'gemini-cli',
    model: null,
    effort: null,
    permissionProfile: 'read_only',
    characterId: 'mei',
  },
  {
    name: 'Biscuit',
    role: 'Reviewer',
    color: '#e8c547',
    adapter: 'claude-cli',
    model: 'sonnet',
    effort: 'medium',
    permissionProfile: 'ask',
    characterId: 'pug',
  },
  {
    name: 'Miso',
    role: 'Tester',
    color: '#c19be0',
    adapter: 'claude-cli',
    model: 'haiku',
    effort: 'low',
    permissionProfile: 'ask',
    characterId: 'cat',
  },
];

try {
  await sleep(6000);
  await c.windowState('minimized');
  await setSetting('onboarding.completed', true);
  await setSetting('audio.onboarded', true);
  await setSetting('audio.musicEnabled', false).catch(() => undefined);
  for (const k of [
    'attention',
    'dangerApproval',
    'slowApproval',
    'usageLimit',
    'toolFailures',
    'collision',
    'guardBlock',
    'testsRed',
    'sessionEnded',
  ])
    await setSetting(`calls.${k}`, false).catch(() => undefined);
  await ev(`localStorage.setItem('crew.dev','1'); 1`);
  await c.send('Page.reload', { ignoreCache: true });
  await sleep(6500);
  await size();
  await show();
  await dismissNoise();

  // the room: an ordinary folder with a few stub files, opened as a project
  for (const f of [
    'src/cart/total.ts',
    'src/cart/CartSummary.tsx',
    'src/checkout/CheckoutPage.tsx',
    'src/payments/webhook.ts',
    'db/migrations/0041_orders.sql',
    'e2e/checkout.spec.ts',
    'reports/.keep',
    'output/.keep',
  ]) {
    mkdirSync(join(project, ...f.split('/').slice(0, -1)), { recursive: true });
    writeFileSync(join(project, ...f.split('/')), `// ${f}\n`);
  }
  writeFileSync(
    join(project, 'package.json'),
    `{ "name": "${store ? 'release-prep' : 'storefront'}", "version": "1.4.0", "private": true }
`,
  );
  writeFileSync(join(project, 'README.md'), '# Storefront\n\nThe shop front end.\n');
  const gitIn = (...a) =>
    execFileSync(
      'git',
      ['-C', project, '-c', 'user.name=Crew', '-c', 'user.email=crew@example.invalid', ...a],
      { stdio: 'ignore' },
    );
  gitIn('init', '-b', 'main');
  gitIn('add', '-A');
  gitIn('commit', '-m', 'Initial commit');
  const made = await json(
    `window.crew.openFolderAsRoom(${JSON.stringify(project)}).then(r=>r.ok?{ok:true,room:r.room.id,folder:${JSON.stringify(project)}}:r)`,
  );
  if (!made.ok) throw new Error('project: ' + JSON.stringify(made));
  log('room', made.room, made.folder);
  await setSetting('rooms.current', made.room);
  await ev(`window.crew.recheckCli().catch(()=>null).then(()=>1)`);
  let state = null;
  for (let i = 0; i < 40; i++) {
    state = await json('window.crew.getState()');
    if (
      state.engines?.['codex-cli']?.installed &&
      state.engines['gemini-cli']?.installed &&
      state.cliStatus?.installed
    )
      break;
    await sleep(500);
  }
  if (!String(state.cliStatus?.path).toLowerCase().startsWith(dirs.bin.toLowerCase()))
    throw new Error(
      `refusing to go on: Claude Code is not the mock (${JSON.stringify(state.cliStatus)})`,
    );

  await show();
  const chart = await ev(`(async()=>{
    await document.fonts.load('700 40px "Figtree Variable"').catch(()=>{});
    const Wd=1200,Hd=675,cv=document.createElement('canvas');cv.width=Wd;cv.height=Hd;const g=cv.getContext('2d');
    g.fillStyle='#fffaf1';g.fillRect(0,0,Wd,Hd);
    const ink='#4a3b32',soft='#7a675a';
    g.textAlign='center';g.fillStyle=ink;g.font='700 44px "Figtree Variable", sans-serif';g.fillText('Checkout funnel, Q3',600,96);
    g.fillStyle=soft;g.font='500 24px "Figtree Variable", sans-serif';g.fillText('Share of shoppers who reach each step',600,138);g.textAlign='left';
    const steps=[['Cart',100,'#e8c9a4'],['Shipping',74,'#f0a679'],['Payment',61,'#ea8153'],['Confirmed',52,'#c9623a']];
    steps.forEach(([label,pct,col],i)=>{
      const y=190+i*104,w=(pct/100)*700;
      g.fillStyle=col;g.beginPath();g.roundRect(250,y,w,76,14);g.fill();
      g.fillStyle=ink;g.font='600 26px "Figtree Variable", sans-serif';g.textAlign='right';g.fillText(label,232,y+49);g.textAlign='left';
      g.font='700 30px "Figtree Variable", sans-serif';g.fillStyle=pct>60?'#3f3029':ink;g.fillText(pct+'%',270,y+50);
    });
    return cv.toDataURL('image/png').split(',')[1];
  })()`);
  writeFileSync(join(dirs.fixtures, 'checkout-funnel.png'), Buffer.from(chart, 'base64'));
  const video = await ev(
    `(async()=>{
      const types=['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'];
      const type=types.find(t=>MediaRecorder.isTypeSupported(t));
      if(!type) return JSON.stringify({type:null});
      const cv=document.createElement('canvas');cv.width=640;cv.height=360;const g=cv.getContext('2d');
      const stream=cv.captureStream(0);const track=stream.getVideoTracks()[0];
      const rec=new MediaRecorder(stream,{mimeType:type,videoBitsPerSecond:900_000});
      const chunks=[];rec.ondataavailable=e=>chunks.push(e.data);
      const stopped=new Promise(r=>rec.onstop=r);
      rec.start(200);
      const frames=48;
      for(let i=0;i<frames;i++){
        const t=i/frames;
        g.fillStyle='#fffaf1';g.fillRect(0,0,640,360);
        g.fillStyle='#4a3b32';g.font='700 26px sans-serif';g.textAlign='center';g.fillText('Checkout walkthrough',320,52);g.textAlign='left';
        [['Cart',1],['Shipping',.74],['Payment',.61],['Done',.52]].forEach(([l,p],k)=>{
          const w=Math.min(1,Math.max(0,t*2.2-k*.35))*p*380;
          g.fillStyle=['#e8c9a4','#f0a679','#ea8153','#c9623a'][k];g.fillRect(170,92+k*58,w,40);
          g.fillStyle='#4a3b32';g.font='600 18px sans-serif';g.fillText(l,70,120+k*58);
        });
        track.requestFrame();
        await new Promise(r=>setTimeout(r,50));
      }
      rec.stop();await stopped;
      const buf=new Uint8Array(await new Blob(chunks,{type}).arrayBuffer());
      let s='';for(let i=0;i<buf.length;i+=0x8000)s+=String.fromCharCode(...buf.subarray(i,i+0x8000));
      return JSON.stringify({type,b64:btoa(s)});
    })()`,
    120000,
  ).then((v) => JSON.parse(v));
  if (video.type)
    writeFileSync(
      join(dirs.fixtures, 'checkout-walkthrough.webm'),
      Buffer.from(video.b64, 'base64'),
    );
  else writeFileSync(join(dirs.fixtures, 'checkout-walkthrough.webm'), Buffer.alloc(0));

  const ids = {};
  for (const m of CREW) {
    const r = await json(
      `window.crew.createAgent(${JSON.stringify({ voice: null, workspacePath: made.folder, roomId: made.room, ...m, name: alias(m.name) })}).then(r=>r.ok?{ok:true,id:r.agent.config.id}:r)`,
    );
    if (!r.ok) throw new Error(`hire ${m.name}: ${JSON.stringify(r)}`);
    ids[m.name] = r.id;
  }
  log('hired', Object.keys(ids).join(', '));
  await c.send('Page.reload', { ignoreCache: true });
  await sleep(7500);
  await size();
  await show();
  await waitFor(
    'actors',
    () =>
      ev(
        `(()=>{const o=${OFF};return o?.actors?.size>=8&&[...o.actors.values()].every(a=>a.isShown)})()`,
      ),
    120000,
  );
  await sleep(2500);
  await ev(`${OFF}.scene.setHourOverride(14); 1`);
  void approver();

  await Promise.all([
    send('Biscuit', 'Write the Q3 funnel report and the refund table'),
    send('Miso', 'Draw the funnel chart and the dependency audit'),
    send('Gus', 'Put the redesign plan and a walkthrough video in reports'),
    send('Theo', 'Record the standup summary'),
  ]);
  await sleep(1200);
  for (const n of ['Biscuit', 'Miso', 'Gus', 'Theo']) await idleOf(n);
  log('deliverables', (await json('window.crew.deliverables.list()')).items.length);

  await send('Mei', 'Explain how the webhook retries work');
  await send('Maya', 'The cart total is off by one cent for some carts. Can you find out why?');
  await idleOf('Mei');
  await idleOf('Maya');
  await send('Biscuit', 'Review the cart fix Maya just made');
  await idleOf('Biscuit');

  // ---- 3. the working day
  held.add(alias('Jonah'));
  held.add(alias('Miso'));
  await send('Jonah', 'Add the refund migration, then run it');
  await send('Miso', 'Fix the flaky e2e checkout test');
  await send('Maya', 'Thanks. Now build the checkout page, using the cart summary we already have');
  await send('Theo', 'Make the payment webhook retry on failure');
  await send('Gus', 'Survey the old checkout flow and audit the dependencies');
  await send('Priya', 'Refactor the order export so the CSV writer is separate');
  await sleep(2500);
  const queue = (name, t) =>
    byName(name).then((a) =>
      json(`window.crew.queue.enqueue(${JSON.stringify({ agentId: a.config.id, text: t })})`),
    );
  await queue('Maya', 'Then add a test for the empty cart');
  await queue('Maya', 'Update the changelog for the new checkout');
  await queue('Theo', 'Write the runbook for replaying a failed webhook');
  await waitFor(
    'two approvals and helpers',
    async () => {
      const list = await agentsNow();
      const need = list
        .filter((a) => (a.pendingApprovals ?? []).length > 0)
        .map((a) => a.config.name);
      return need.includes(alias('Jonah')) && need.includes(alias('Miso'));
    },
    90000,
  );
  log(
    'states',
    JSON.stringify(
      (await agentsNow()).map((a) => [
        a.config.name,
        a.state ?? a.status ?? (a.busy ? 'busy' : 'idle'),
      ]),
    ),
  );
  // history for the Dashboard (a dev seed, the same one the repo's own checks use)
  await json(`window.crew.wrapped.devSeed('rich')`).catch(() => null);
  await sleep(9000);

  const home = async () => {
    await pickView('Office');
    await sleep(900);
    await ev(`${OFF}.scene.resetView(true); 1`);
    await sleep(1800);
  };
  if (want('office')) {
    await home();
    await grab('office-day');
    // a close-up of the helpers Gus sent out
    const focused =
      await ev(`(()=>{const o=${OFF};const a=o.actors.get(${JSON.stringify(ids.Gus)});const list=[...a.subagents.values()];
      if(!list.length) return JSON.stringify(null);
      const v=list[0].group.position.clone();
      v.set(list.reduce((s,m)=>s+m.group.position.x,0)/list.length, list.reduce((s,m)=>s+m.group.position.y,0)/list.length, list.reduce((s,m)=>s+m.group.position.z,0)/list.length);
      o.scene.focusOn(v, 4.6);
      return JSON.stringify({n:list.length,p:[v.x,v.y,v.z],phases:list.map(m=>m.phase)})})()`).then(
        JSON.parse,
      );
    log('helpers', JSON.stringify(focused));
    if (focused) {
      await sleep(3200);
      await grab('office-closeup-helpers', { clip: { x: 160, y: 120, width: 1120, height: 700 } });
    }
    await home();
  }

  if (want('chat')) {
    const openChat = async (name) => {
      await ev(`window.crew.focusAgentInOffice(${JSON.stringify(ids[name])}).then(()=>1)`);
      await waitFor('the chat panel', () => exists('aside.chat'), 15000);
      await sleep(1500);
    };
    const closeChat = async () => {
      await ev(
        `(()=>{const b=document.querySelector('.chat-header button[aria-label="Close chat"]');if(b)b.click();return 1})()`,
      );
      await sleep(700);
    };
    const esc = () =>
      ev(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); 1`);
    // a working agent: the plan, the running command, the queue behind it
    await openChat('Maya');
    await grab('chat-maya-running');
    await closeChat();
    // an idle one: the composer with its model, effort and mode chips, and their menus
    await openChat('Biscuit');
    await grab('chat-biscuit');
    for (const picker of ['mode', 'effort', 'model']) {
      await clickSel(`aside.chat .pick-chip[data-picker="${picker}"]`).catch(() => undefined);
      await sleep(500);
      await grab(`chat-biscuit-${picker}`, { mouse: null });
      await esc();
      await sleep(300);
    }
    await ev(
      `(()=>{const t=document.querySelector('aside.chat .composer-box textarea');if(!t)return 0;t.focus();return 1})()`,
    );
    await c.send('Input.insertText', { text: '/' });
    await sleep(700);
    await grab('chat-biscuit-slash', { mouse: null });
    await ev(
      `(()=>{const t=document.querySelector('aside.chat .composer-box textarea');if(t){const set=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set;set.call(t,'');t.dispatchEvent(new Event('input',{bubbles:true}))}return 1})()`,
    );
    await closeChat();
  }

  if (want('views')) {
    await pickView('Board');
    await waitFor('the board', () => exists('[data-testid="board"] .wb-col'), 20000);
    await sleep(1500);
    await grab('board');
    await pickView('Chats');
    await sleep(2500);
    await grab('chats');
    await pickView('Deliverables');
    await sleep(2500);
    await grab('deliverables');
    await pickView('Dashboard');
    await sleep(2500);
    await setSetting('ui.dashboardModules', {
      view: 'list',
      period: 'week',
      scheme: 'light',
      hidden: [],
      wide: [],
      order: [],
    });
    await sleep(1500);
    await grab('dashboard-list');
    await setSetting('ui.dashboardModules', {
      view: 'modules',
      period: 'week',
      scheme: 'light',
      hidden: [],
      wide: [],
      order: [],
      cost: false,
    });
    await waitFor('the Modules view', () => exists('[data-testid="modules-grid"]'), 25000).catch(
      () => undefined,
    );
    await sleep(2500);
    await grab('dashboard-modules');
    await setSetting('ui.dashboardModules', {
      view: 'modules',
      period: 'week',
      scheme: 'dark',
      hidden: [],
      wide: [],
      order: [],
      cost: false,
    });
    await sleep(2000);
    await grab('dashboard-modules-dark');
    await setSetting('ui.dashboardModules', {
      view: 'list',
      period: 'week',
      scheme: 'light',
      hidden: [],
      wide: [],
      order: [],
    });
    await home();
  }

  if (want('hire')) {
    await home();
    await ev(
      `(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='New agent');if(b)b.click();return 1})()`,
    );
    await waitFor('the hire dialog', () => exists('[role="dialog"]'), 10000).catch(() => undefined);
    await sleep(1200);
    await grab('hire-dialog');
    await ev(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); 1`);
    await sleep(600);
  }

  if (want('night')) {
    await ev(`${OFF}.scene.setHourOverride(21); 1`);
    await sleep(6000);
    await grab('office-night');
    await ev(`${OFF}.scene.setHourOverride(14); 1`);
    await sleep(6000);
  }

  if (want('video')) {
    // short loops of the office, by day and by night
    let current = null;
    c.on('Page.screencastFrame', (p) => {
      if (current) {
        writeFileSync(
          join(current.dir, `f${String(current.times.length).padStart(4, '0')}.jpg`),
          Buffer.from(p.data, 'base64'),
        );
        current.times.push(p.metadata.timestamp);
      }
      c.send('Page.screencastFrameAck', { sessionId: p.sessionId });
    });
    const record = async (name, hour) => {
      const dir = join(scratch, name === 'day' ? 'frames' : `frames-${name}`);
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(dir, { recursive: true });
      await size();
      await ev(`${OFF}.scene.setHourOverride(${hour}); 1`);
      await sleep(6000); // the lighting cross-fades over a few seconds
      await home();
      await show();
      await size(1280, 800, 1);
      await sleep(1500);
      current = { dir, times: [] };
      await c.send('Page.startScreencast', {
        format: 'jpeg',
        quality: 82,
        maxWidth: 1280,
        maxHeight: 800,
        everyNthFrame: 1,
      });
      await sleep(9000);
      await c.send('Page.stopScreencast');
      const { times } = current;
      current = null;
      writeFileSync(
        join(scratch, name === 'day' ? 'frames.json' : `frames-${name}.json`),
        JSON.stringify(times),
      );
      log('screencast frames', name, times.length);
      await size();
    };
    await record('day', 14);
    await record('night', 21);
    await ev(`${OFF}.scene.setHourOverride(14); 1`);
    await sleep(3000);
  }

  if (want('pro')) {
    await setSetting('ui.mode', 'pro').catch(() => undefined);
    await sleep(1500);
    c.close();
    c = await connect(port);
    await sleep(3500);
    await size(1680, 1050, 2);
    await show();
    await waitFor(
      'the pro console',
      () => ev(`document.documentElement.dataset.mode==='pro'`),
      20000,
    );
    await sleep(2000);
    // the console's own tabs (BOARD, CHATS, DELIVERABLES, DASHBOARD...)
    const proNav = (label) =>
      ev(`(()=>{const want=${JSON.stringify(label)}.toLowerCase();
        const el=[...document.querySelectorAll('button, a, [role="tab"], label, input[name="monitor-view"]')].find(e=>{
          const r=e.getBoundingClientRect(); if(r.top>70||r.width===0) return false;
          const t=((e.getAttribute('aria-label')||'')+' '+(e.innerText||'')).trim().toLowerCase().replace(/\\s*\\d+$/,'');
          return t===want;});
        if(!el) return false; el.click(); return true})()`);
    log('pro nav board', await proNav('Board'));
    await sleep(2200);
    await grab('pro-board-dark');
    log('pro nav dashboard', await proNav('Dashboard'));
    await sleep(2500);
    await grab('pro-dashboard-dark');
    log('pro nav chats', await proNav('Chats'));
    await sleep(2200);
    await grab('pro-chats-dark');
    log('pro nav deliverables', await proNav('Deliverables'));
    await sleep(2200);
    await grab('pro-deliverables-dark');
  }

  log('done; pictures in', raw);
} catch (error) {
  console.error('[landing] FAILED', error);
  process.exitCode = 1;
  try {
    await show();
    const r = await c.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(raw, 'zz-failure.png'), Buffer.from(r.result.data, 'base64'));
  } catch {
    // nothing to save
  }
} finally {
  approving = false;
  c.close();
  app.shutdown();
}
