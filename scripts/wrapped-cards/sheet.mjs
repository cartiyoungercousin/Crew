import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(here, '..', '..');
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? (args[i + 1] ?? fallback) : fallback;
};
const out = resolve(opt('out', join(tmpdir(), 'crew-wrapped-cards')));
const only = opt('only', 'fronts,backs,angles,small,large').split(',');
const cards = opt('cards', '0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23')
  .split(',')
  .map(Number);
const themes = opt('theme', 'dark,light').split(',');
const format = opt('format', 'x');
const size = Number(opt('cell', '0')); // how wide a card is on the sheets
const across = Number(opt('cols', '0'));
const work = mkdtempSync(join(tmpdir(), 'crew-cards-'));
mkdirSync(out, { recursive: true });

await build({
  root: here,
  configFile: false,
  logLevel: 'error',
  define: { 'process.env.NODE_ENV': '"production"', __CREW_FRIENDS_BUILD__: 'false' },
  resolve: { alias: { '@shared': join(root, 'src', 'shared') } },
  build: {
    outDir: join(work, 'page'),
    emptyOutDir: true,
    assetsInlineLimit: 1e8,
    lib: {
      entry: join(here, 'page.ts'),
      name: 'page',
      formats: ['iife'],
      fileName: () => 'page.js',
      cssFileName: 'page',
    },
  },
});
writeFileSync(
  join(work, 'page', 'index.html'),
  '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="page.css"><body><script src="page.js"></script>',
);

const ask = (card, theme, extra = {}) => ({ card, theme, format, side: 'front', ...extra });
const wide = format === 'x' || format === 'linkedin';
const TURNS = [
  [5, -20],
  [-6, 16],
  [4, 34],
];
const jobs = [];
const sheet = (name, asks, cols, cell, gap = 24) =>
  jobs.push({ kind: 'sheet', name, asks, cols: across || cols, cell: size || cell, gap });
for (const theme of themes) {
  if (only.includes('fronts'))
    sheet(
      `fronts-${theme}`,
      cards.map((c) => ask(c, theme)),
      wide ? 2 : 5,
      wide ? 800 : 380,
    );
  if (only.includes('backs'))
    sheet(
      `backs-${theme}`,
      cards.map((c) => ask(c, theme, { side: 'back' })),
      wide ? 2 : 5,
      wide ? 800 : 380,
    );
  if (only.includes('angle'))
    sheet(
      `angle-${theme}`,
      cards.map((c) => ask(c, theme, { turn: TURNS[1] })),
      wide ? 2 : 5,
      wide ? 800 : 380,
      40,
    );
  if (only.includes('angles'))
    sheet(
      `angles-${theme}`,
      cards.flatMap((c) => TURNS.map((turn) => ask(c, theme, { turn }))),
      3,
      wide ? 600 : 380,
      40,
    );
  if (only.includes('small'))
    sheet(
      `small-${theme}`,
      cards.map((c) => ask(c, theme)),
      6,
      200,
      12,
    );
  if (only.includes('large'))
    for (const c of cards)
      jobs.push({ kind: 'single', name: `card-${c}-${theme}-${format}`, ask: ask(c, theme) });
  if (only.includes('large-back'))
    for (const c of cards)
      jobs.push({
        kind: 'single',
        name: `card-${c}-${theme}-${format}-back`,
        ask: ask(c, theme, { side: 'back' }),
      });
  if (only.includes('time'))
    for (const c of cards)
      jobs.push({ kind: 'time', name: `card ${c} ${theme} ${format}`, ask: ask(c, theme) });
}
writeFileSync(join(work, 'jobs.json'), JSON.stringify(jobs));

const exe = join(
  root,
  'node_modules',
  'electron',
  'dist',
  process.platform === 'win32' ? 'electron.exe' : 'electron',
);
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(
  exe,
  [
    `--user-data-dir=${join(work, 'profile')}`,
    '--mute-audio',
    join(here, 'main.mjs'),
    join(work, 'page', 'index.html'),
    join(work, 'jobs.json'),
    out,
  ],
  { stdio: 'inherit', env },
);
child.on('exit', (code) => {
  setTimeout(() => {
    try {
      rmSync(work, { recursive: true, force: true });
    } catch {
      // the profile is still being let go of: it is in the temp folder
    }
    process.exit(code ?? 0);
  }, 400);
});
