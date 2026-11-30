import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  builderOverrides,
  identityProblems,
  mergeIdentity,
  TEST_IDENTITY,
} from './storeIdentity.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const value = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const fail = (message) => {
  console.error(`\n[dist:store] ${message}\n`);
  process.exit(1);
};

if (process.platform !== 'win32') fail('The Store package can only be built on Windows.');

const test = flag('test');
let identity;
if (test) {
  identity = { ...TEST_IDENTITY };
} else {
  const file = resolve(root, value('identity') ?? 'store-identity.json');
  let fromFile = {};
  if (existsSync(file)) {
    try {
      fromFile = JSON.parse(readFileSync(file, 'utf8'));
    } catch (error) {
      fail(`${file} is not valid JSON: ${error.message}`);
    }
  }
  identity = mergeIdentity(fromFile, process.env);
  const problems = identityProblems(identity);
  if (!existsSync(file) && problems.length > 0)
    problems.unshift(
      `There is no ${file}. Copy store-identity.example.json to store-identity.json and fill it in (docs/store/SUBMIT.md, step 3).`,
    );
  if (problems.length > 0) fail(`The Store identity is not ready:\n  - ${problems.join('\n  - ')}`);
}

const env = { ...process.env };
let outDir = join(root, 'release');
if (test) {
  outDir = join(root, '.store-test', 'out');
}
// The Store signs the real package. Signing variables meant for the installer must not leak into
// it.
for (const key of Object.keys(env)) {
  if (/^(CSC_|WIN_CSC_)/.test(key)) delete env[key];
}
env.CSC_IDENTITY_AUTO_DISCOVERY = 'false';
if (test && value('pfx')) {
  const pfx = resolve(value('pfx'));
  if (!existsSync(pfx)) fail(`No such certificate file: ${pfx}`);
  env.CSC_LINK = pfx;
  env.CSC_KEY_PASSWORD = value('pfx-password') ?? '';
  delete env.CSC_IDENTITY_AUTO_DISCOVERY;
}

// use the Windows SDK that is already installed (makeappx, makepri, signtool), so nothing has to be
// downloaded
if (!env.ELECTRON_BUILDER_WINDOWS_KITS_PATH) {
  const base = join(
    process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)',
    'Windows Kits',
    '10',
    'bin',
  );
  if (existsSync(base)) {
    const versions = readdirSync(base)
      .filter((v) => /^10\.0\.\d+\.\d+$/.test(v))
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    for (const version of versions) {
      const kit = join(base, version, 'x64');
      if (['makeappx.exe', 'makepri.exe', 'signtool.exe'].every((f) => existsSync(join(kit, f)))) {
        env.ELECTRON_BUILDER_WINDOWS_KITS_PATH = kit;
        console.log(`[dist:store] using the installed Windows SDK tools: ${kit}`);
        break;
      }
    }
  }
}

const run = (label, command, commandArgs) => {
  console.log(`\n[dist:store] ${label}`);
  const result = spawnSync(command, commandArgs, { cwd: root, env, stdio: 'inherit' });
  if (result.status !== 0) fail(`${label} failed (exit ${result.status ?? result.signal}).`);
};

if (!flag('skip-build')) {
  run('building the app (electron-vite build)', process.execPath, [
    join(root, 'node_modules', 'electron-vite', 'bin', 'electron-vite.js'),
    'build',
  ]);
}
run(
  `packaging for the Store (${test ? 'TEST identity' : identity.identityName})`,
  process.execPath,
  [
    join(root, 'node_modules', 'electron-builder', 'cli.js'),
    '--win',
    flag('dir') ? 'dir' : 'appx',
    '--x64',
    '--publish',
    'never',
    `-c.directories.output=${outDir}`,
    ...builderOverrides(identity),
  ],
);

if (!flag('dir')) {
  const appx = readdirSync(outDir).find((f) => f.endsWith('.appx'));
  console.log(
    appx
      ? `\n[dist:store] done: ${join(outDir, appx)}${test ? '  (TEST build: not for upload)' : '\n  Upload this file in Partner Center > Packages. See docs/store/SUBMIT.md.'}`
      : '\n[dist:store] finished, but no .appx file was found in ' + outDir,
  );
}
