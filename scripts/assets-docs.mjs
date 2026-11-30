import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ASSETS_MD_PATH,
  CREDITS_JSON_PATH,
  MANIFEST_PATH,
  renderAssetsMd,
  renderCreditsJson,
  validateManifest,
} from '../src/shared/assets/manifest.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(join(root, MANIFEST_PATH), 'utf8'));

const problems = validateManifest(manifest);
if (problems.length > 0) {
  console.error(`assets/manifest.json has ${problems.length} problem(s):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}

const outputs = [
  [ASSETS_MD_PATH, renderAssetsMd(manifest)],
  [CREDITS_JSON_PATH, renderCreditsJson(manifest)],
];
const check = process.argv.includes('--check');
let stale = false;
for (const [rel, text] of outputs) {
  const file = join(root, rel);
  const current = existsSync(file) ? readFileSync(file, 'utf8').replace(/\r\n/g, '\n') : null;
  if (check) {
    if (current !== text) {
      stale = true;
      console.error(`${rel} is out of date. Run: npm run assets:docs`);
    }
    continue;
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  console.log(`wrote ${rel}`);
}
if (stale) process.exit(1);
