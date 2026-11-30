import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? (args[i + 1] ?? fallback) : fallback;
};
const out = resolve(opt('out', join(root, 'docs', 'store', 'screenshots')));
const raw = resolve(opt('raw', join(root, '.store-e2e', 'raw')));

const SHOTS = [
  ['office-day', '01-office-agents-at-their-desks'],
  ['chat-maya-running', '02-chat-with-an-agent'],
  ['board', '03-board-who-needs-you'],
  ['deliverables', '04-deliverables-gallery'],
  ['dashboard-modules', '05-dashboard'],
  ['office-night', '06-office-at-night'],
];

const freePort = () =>
  new Promise((res, rej) => {
    const server = createServer();
    server.once('error', rej);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => res(port));
    });
  });

if (!args.includes('--no-capture')) {
  const port = String(opt('port', String(await freePort())));
  const result = spawnSync(
    process.execPath,
    [
      join(root, 'scripts', 'e2e', 'landing-capture.mjs'),
      '--store',
      '--only',
      'office,chat,views,night',
      '--raw',
      raw,
      '--port',
      port,
    ],
    { cwd: root, stdio: 'inherit' },
  );
  if (result.status !== 0) throw new Error(`the capture failed (exit ${result.status})`);
}

mkdirSync(out, { recursive: true });
for (const [captured, name] of SHOTS) {
  const from = join(raw, `${captured}.png`);
  if (!existsSync(from)) throw new Error(`missing ${from}`);
  const bytes = readFileSync(from);
  const w = bytes.readUInt32BE(16);
  const h = bytes.readUInt32BE(20);
  if (w !== 1920 || h !== 1080) throw new Error(`${captured}.png is ${w} x ${h}, not 1920 x 1080`);
  const to = join(out, `${name}.png`);
  rmSync(to, { force: true });
  copyFileSync(from, to);
  console.log(`[store-shots] ${to} (${Math.round(bytes.length / 1024)} KB)`);
}
