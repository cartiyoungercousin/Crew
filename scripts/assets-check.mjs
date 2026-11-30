// Lists the assets the project still needs and any manifest problems

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MANIFEST_PATH, isConfigFile, validateManifest } from '../src/shared/assets/manifest.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const assetsDir = join(root, 'assets');
const manifest = JSON.parse(readFileSync(join(root, MANIFEST_PATH), 'utf8'));

function walk(dir) {
  const files = [];
  for (const name of readdirSync(dir)) {
    if (dir === assetsDir && name === 'incoming') continue; // raw drops never ship
    const full = join(dir, name);
    if (statSync(full).isDirectory()) files.push(...walk(full));
    else files.push(relative(assetsDir, full).split(sep).join('/'));
  }
  return files;
}

const problems = validateManifest(manifest);
const listed = new Set(manifest.entries.map((e) => e.path));
for (const e of manifest.entries) {
  if (e.status === 'ok' && !existsSync(join(assetsDir, e.path))) {
    problems.push(`missing file for "${e.id}": assets/${e.path}`);
  }
}
for (const file of walk(assetsDir)) {
  if (!listed.has(file) && !isConfigFile(file))
    problems.push(`no manifest entry for assets/${file}`);
}

const needed = manifest.entries.filter((e) => e.status === 'needed');
console.log(`Needed (${needed.length}):`);
for (const e of needed) console.log(`  - ${e.id} (${e.kind}) -> assets/${e.path}: ${e.title}`);
const planned = manifest.planned ?? [];
console.log(`Planned, not imported (${planned.length}):`);
for (const p of planned) console.log(`  - ${p.title} [${p.license}] ${p.sourceUrl}`);
console.log(`Imported: ${manifest.entries.filter((e) => e.status === 'ok').length}`);

if (problems.length > 0) {
  console.error(`\nProblems (${problems.length}):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log('\nManifest OK.');
