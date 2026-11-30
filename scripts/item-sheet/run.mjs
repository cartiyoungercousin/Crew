import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? (args[i + 1] ?? fallback) : fallback;
};
const ids = opt('ids', 'all');
const family = opt('family', 'all');
const FAMILIES = { plants: 'PLANTS', lighting: 'LIGHTING', wallArt: 'WALLART', furniture: 'FURNITURE', tech: 'TECH', petsSeasonal: 'PETSSEASONAL' };
const out = resolve(opt('out', join(tmpdir(), 'item-sheet.png')));
const params = new URLSearchParams({
  ids,
  mode: opt('mode', 'day'),
  cols: opt('cols', '5'),
  cell: opt('cell', '260'),
  t: opt('t', '0'),
  turn: opt('turn', '0'),
});
if (opt('look', null)) params.set('look', opt('look', ''));

const work = mkdtempSync(join(tmpdir(), 'crew-item-sheet-'));
// the module the page imports its rows and builders from
const items = join(root, 'src', 'renderer', 'office', 'scene', 'decor', 'items').replace(/\\/g, '/');
const catalog = join(root, 'src', 'shared', 'roomStyle', 'catalog').replace(/\\/g, '/');
const source = join(work, 'source.ts');
if (family === 'all') {
  writeFileSync(
    source,
    `import { OFFICE_ITEMS } from '${join(root, 'src', 'shared', 'roomStyle', 'shop').replace(/\\/g, '/')}';
import { PROCEDURAL_BUILDERS } from '${items}/index';
export const ROWS = OFFICE_ITEMS;
export const BUILDERS = PROCEDURAL_BUILDERS;`,
  );
} else {
  const key = FAMILIES[family];
  if (!key) throw new Error('--family is one of: all, ' + Object.keys(FAMILIES).join(', '));
  writeFileSync(
    source,
    `import { ${key}_ITEMS } from '${catalog}/${family}';
import { ${key}_BUILDERS } from '${items}/${family}';
export const ROWS = ${key}_ITEMS;
export const BUILDERS = ${key}_BUILDERS;`,
  );
}
await build({
  configFile: false,
  root,
  logLevel: 'error',
  resolve: { alias: { '@shared': join(root, 'src', 'shared'), 'item-sheet-source': source } },
  build: {
    outDir: work,
    emptyOutDir: false,
    minify: false,
    sourcemap: false,
    lib: { entry: join(here, 'entry.ts'), formats: ['iife'], name: 'ItemSheet', fileName: () => 'sheet.js' },
  },
});
writeFileSync(
  join(work, 'index.html'),
  '<!doctype html><meta charset="utf-8"><body><script src="sheet.js"></script></body>',
);
// the Electron side: a hidden window, wait for the page to publish its picture, write it, quit
writeFileSync(
  join(work, 'main.cjs'),
  `const { app, BrowserWindow } = require('electron');
const fs = require('fs');
app.disableHardwareAcceleration && void 0;
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1200, height: 900, webPreferences: { offscreen: false, backgroundThrottling: false } });
  win.webContents.on('console-message', (_e, level, message) => { if (level >= 2) console.error('[page]', message); });
  await win.loadFile(${JSON.stringify(join(work, 'index.html'))}, { search: ${JSON.stringify(params.toString())} });
  for (let i = 0; i < 200; i++) {
    const done = await win.webContents.executeJavaScript('!!window.__sheet');
    if (done) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  const sheet = await win.webContents.executeJavaScript('window.__sheet');
  if (!sheet) { console.error('no sheet'); app.exit(2); return; }
  fs.writeFileSync(${JSON.stringify(out)}, Buffer.from(sheet.png.split(',')[1], 'base64'));
  fs.writeFileSync(${JSON.stringify(out.replace(/\.png$/, '') + '.json')}, JSON.stringify(sheet.reports, null, 2));
  app.exit(0);
});
`,
);
mkdirSync(dirname(out), { recursive: true });
const electron = join(root, 'node_modules', 'electron', 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
const child = spawn(electron, [join(work, 'main.cjs'), `--user-data-dir=${join(work, 'profile')}`], {
  stdio: ['ignore', 'inherit', 'inherit'],
  env: { ...process.env },
});
const code = await new Promise((r) => child.on('exit', r));
if (code !== 0) {
  console.error('item sheet failed', code);
  process.exit(1);
}
const reports = JSON.parse(readFileSync(out.replace(/\.png$/, '') + '.json', 'utf8'));
for (const r of reports)
  console.log(`${r.skipped ? 'SKIP' : r.issues.length ? 'FAIL' : ' ok '}  ${r.id}${r.issues.length ? '  ' + r.issues.join('; ') : ''}${r.skipped ? '  ' + r.skipped : ''}`);
console.log(`wrote ${out}`);
